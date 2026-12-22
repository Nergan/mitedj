#!/usr/bin/env python3
"""Delete the Render project mitedj on or after 2027-01-01 (UTC+7).

The project delete endpoint returns 409 while an environment still contains
services or other resources, so this script empties the project first.
DRY_RUN=1 lists the same resources and does not send DELETE.
"""

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone

API = "https://api.render.com/v1"
PROJECT_ID = "prj-dc8oo68m7kps73e151eg"
PROJECT_NAME = "mitedj"
OWNER_ID = "tea-d920sscvikkc73bjatj0"
DELETE_ON = date(2027, 1, 1)
BANGKOK = timezone(timedelta(hours=7))
GONE = {404, 410}


def fail(message):
    print(message, file=sys.stderr)
    sys.exit(1)


def request(method, path, query=None):
    url = API + path
    if query:
        url += "?" + urllib.parse.urlencode(query, doseq=True)
    req = urllib.request.Request(
        url,
        method=method,
        headers={
            "Authorization": "Bearer " + os.environ["RENDER_API_KEY"],
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = resp.read().decode("utf-8", "replace")
            return resp.status, body
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", "replace")
        return err.code, body


def request_json(method, path, query=None):
    status, body = request(method, path, query)
    if status in GONE:
        return status, None
    if status < 200 or status >= 300:
        fail(f"{method} {path} failed with HTTP {status}: {body[:300]}")
    if not body:
        return status, None
    return status, json.loads(body)


def list_all(path, query):
    items = []
    cursor = None
    while True:
        page_query = dict(query)
        page_query["limit"] = 100
        if cursor:
            page_query["cursor"] = cursor
        status, page = request_json("GET", path, page_query)
        if status in GONE or not page:
            return items
        if not isinstance(page, list):
            fail(f"GET {path} returned an unexpected body.")
        items.extend(page)
        if len(page) < 100:
            return items
        cursor = page[-1].get("cursor")
        if not cursor:
            return items


def delete_resource(kind, path, dry_run):
    if dry_run:
        print(f"Would delete {kind} {path}.")
        return
    status, body = request("DELETE", path)
    if status in (204, 200) or status in GONE:
        print(f"Deleted {kind} {path} (HTTP {status}).")
        return
    fail(f"DELETE {path} failed with HTTP {status}: {body[:300]}")


def wait_gone(path, label):
    for _ in range(36):
        status, _ = request("GET", path)
        if status in GONE:
            return
        if status != 200:
            fail(f"GET {path} failed with HTTP {status} while waiting for {label}.")
        time.sleep(5)
    fail(f"{label} was still present after waiting.")


def environment_ids(project):
    ids = project.get("environmentIds") or []
    if not ids:
        fail("Project mitedj has no environments listed.")
    return ids


def load_environment(environment_id):
    status, environment = request_json("GET", f"/environments/{environment_id}")
    if status in GONE or environment is None:
        return None
    if environment.get("projectId") != PROJECT_ID:
        fail(f"Environment {environment_id} does not belong to project mitedj.")
    return environment


def service_ids_for(environment_id, environment):
    ids = set(environment.get("serviceIds") or [])
    for item in list_all("/services", {"environmentId": environment_id}):
        service = item.get("service") or item
        service_id = service.get("id")
        if service_id:
            ids.add(service_id)
    return sorted(ids)


def disk_ids_for(service_id):
    ids = []
    for item in list_all("/disks", {"serviceId": service_id}):
        disk = item.get("disk") or item
        disk_id = disk.get("id")
        if disk_id:
            ids.append(disk_id)
    return ids


def confirm_service(service_id, allowed_environments):
    status, service = request_json("GET", f"/services/{service_id}")
    if status in GONE or service is None:
        return None
    if service.get("environmentId") not in allowed_environments:
        fail(f"Service {service_id} is outside project mitedj.")
    if service.get("ownerId") != OWNER_ID:
        fail(f"Service {service_id} belongs to another owner.")
    return service


def confirm_owned(path, resource_id, allowed_environments, field):
    status, resource = request_json("GET", path)
    if status in GONE or resource is None:
        return None
    environment_id = resource.get(field)
    if environment_id and environment_id not in allowed_environments:
        fail(f"{resource_id} is outside project mitedj.")
    owner = resource.get("owner") or {}
    owner_id = resource.get("ownerId") or owner.get("id")
    if owner_id and owner_id != OWNER_ID:
        fail(f"{resource_id} belongs to another owner.")
    return resource


def empty_project(project, dry_run):
    allowed = set(environment_ids(project))
    for environment_id in sorted(allowed):
        environment = load_environment(environment_id)
        if environment is None:
            continue
        for service_id in service_ids_for(environment_id, environment):
            service = confirm_service(service_id, allowed)
            if service is None:
                continue
            print(f"Service {service.get('name')} ({service_id}).")
            for disk_id in disk_ids_for(service_id):
                delete_resource("disk", f"/disks/{disk_id}", dry_run)
                if not dry_run:
                    wait_gone(f"/disks/{disk_id}", f"disk {disk_id}")
            delete_resource("service", f"/services/{service_id}", dry_run)
            if not dry_run:
                wait_gone(f"/services/{service_id}", f"service {service_id}")
        for postgres_id in environment.get("databasesIds") or []:
            if confirm_owned(f"/postgres/{postgres_id}", postgres_id, allowed, "environmentId") is None:
                continue
            delete_resource("postgres", f"/postgres/{postgres_id}", dry_run)
            if not dry_run:
                wait_gone(f"/postgres/{postgres_id}", f"postgres {postgres_id}")
        for redis_id in environment.get("redisIds") or []:
            if confirm_owned(f"/key-value/{redis_id}", redis_id, allowed, "environmentId") is None:
                continue
            delete_resource("key-value", f"/key-value/{redis_id}", dry_run)
            if not dry_run:
                wait_gone(f"/key-value/{redis_id}", f"key-value {redis_id}")
        for group_id in environment.get("envGroupIds") or []:
            if confirm_owned(f"/env-groups/{group_id}", group_id, allowed, "environmentId") is None:
                continue
            delete_resource("environment group", f"/env-groups/{group_id}", dry_run)
            if not dry_run:
                wait_gone(f"/env-groups/{group_id}", f"environment group {group_id}")


def project_is_empty(project):
    for environment_id in environment_ids(project):
        environment = load_environment(environment_id)
        if environment is None:
            continue
        if environment.get("serviceIds") or environment.get("databasesIds") or environment.get("redisIds") or environment.get("envGroupIds"):
            return False
        if service_ids_for(environment_id, environment):
            return False
    return True


def main():
    if not os.environ.get("RENDER_API_KEY"):
        fail("RENDER_API_KEY is missing.")
    dry_run = os.environ.get("DRY_RUN") == "1"
    today = datetime.now(BANGKOK).date()
    if today < DELETE_ON and not dry_run:
        print(f"Deletion is scheduled for {DELETE_ON.isoformat()} (UTC+7). Today is {today.isoformat()}.")
        return
    if today < DELETE_ON and dry_run:
        print(f"Dry run before {DELETE_ON.isoformat()} (UTC+7). Today is {today.isoformat()}. Nothing will be deleted.")

    status, project = request_json("GET", f"/projects/{PROJECT_ID}")
    if status in GONE or project is None:
        print("Project mitedj is already gone.")
        return
    if project.get("id") != PROJECT_ID or project.get("name") != PROJECT_NAME:
        fail("The Render project id no longer names mitedj. Refusing to delete.")
    owner = project.get("owner") or {}
    if owner.get("id") != OWNER_ID:
        fail("Project mitedj belongs to another owner. Refusing to delete.")

    print(f"Project {project.get('name')} ({PROJECT_ID}).")
    for attempt in range(1, 4):
        empty_project(project, dry_run)
        if dry_run:
            print("Dry run finished. No delete request was sent.")
            return
        if not project_is_empty(project):
            print(f"Project mitedj is still not empty after pass {attempt}.")
            time.sleep(5)
            continue
        status, body = request("DELETE", f"/projects/{PROJECT_ID}")
        if status in (204, 200) or status in GONE:
            print(f"Deleted project mitedj (HTTP {status}).")
            return
        if status == 409:
            print(f"Render refused to delete the project because it is not empty (attempt {attempt}).")
            time.sleep(5)
            continue
        fail(f"DELETE /projects/{PROJECT_ID} failed with HTTP {status}: {body[:300]}")
    fail("Project mitedj could not be deleted.")


if __name__ == "__main__":
    main()

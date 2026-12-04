(function () {
  var VIDEO = /^[a-zA-Z0-9_-]{11}$/;
  var TRASH = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M9 3h6l1 2h5v2H3V5h5zm-2 6h14l-1.2 12H8.2z"/><path class="bin-slot" fill="#1c1612" d="M10 11h1.6v7H10zm4.4 0H16v7h-1.6z"/></svg>';
  var REPEAT = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  var OPEN = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M8.636 3.5a.5.5 0 0 0-.5-.5H1.5A1.5 1.5 0 0 0 0 4.5v10A1.5 1.5 0 0 0 1.5 16h10a1.5 1.5 0 0 0 1.5-1.5V7.864a.5.5 0 0 0-1 0V14.5a.5.5 0 0 1-.5.5h-10a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5h6.636a.5.5 0 0 0 .5-.5z"/><path fill="currentColor" fill-rule="evenodd" d="M16 .5a.5.5 0 0 0-.5-.5h-5a.5.5 0 0 0 0 1h3.793L6.146 9.146a.5.5 0 1 0 .708.708L15 1.707V5.5a.5.5 0 0 0 1 0z"/></svg>';
  var orderMessages = {
    duplicate: 'That video is already in the queue.',
    frozen: 'The queue is paused.',
    full: 'The queue is full.',
    invalid: 'Paste a YouTube video link. A playlist link counts only when it points at one video.',
    rate: 'Too many orders. Wait a moment.',
    missing: 'This room is gone.',
    down: 'The room store is down. Try again in a moment.',
    origin: 'Reload the page and try again.',
    owner: 'Enter this room from the home page with its password.',
  };

  var slug = document.body.dataset.slug || '';
  var list = document.getElementById('list');
  var stage = document.getElementById('stage');
  var orderForm = document.getElementById('order');
  var urlInput = orderForm.elements.url;
  var noteInput = orderForm.elements.note;
  var orderBtn = orderForm.querySelector('button');
  var errorEl = document.getElementById('order-error');
  var paused = document.getElementById('paused');
  var ownerBar = document.getElementById('owner');
  var freezeBtn = document.getElementById('freeze');
  var clearBtn = document.getElementById('clear-queue');
  var deleteBtn = document.getElementById('delete-room');
  var hideBtn = document.getElementById('hide');
  var showBtn = document.getElementById('show');
  var resizer = document.getElementById('resizer');
  var items = [];
  var rendered = '';
  var currentId = '';
  var currentIndex = 0;
  var owner = false;
  var frozen = false;
  var player = null;
  var ready = false;
  var mounting = false;
  var apiFailed = false;
  var apiRequested = false;
  var playedAt = 0;
  var durations = {};
  var stopped = false;
  var draggingId = '';
  var dragPoint = null;
  var ghost = null;
  var suppressClick = false;
  var heardPlay = false;
  var started = false;
  var pendingWatch = {};

  function storageGet(key) {
    try { return localStorage.getItem(key) || ''; } catch (err) { return ''; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (err) {}
  }

  noteInput.value = storageGet('mitedj:note:' + slug);
  noteInput.addEventListener('input', function () {
    storageSet('mitedj:note:' + slug, noteInput.value);
  });

  function setSidebar(hidden) {
    document.documentElement.classList.toggle('noside', hidden);
    storageSet('mitedj:sidebar:' + slug, hidden ? '0' : '1');
    hideBtn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
    showBtn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
  }
  hideBtn.addEventListener('click', function () { setSidebar(true); });
  showBtn.addEventListener('click', function () { setSidebar(false); });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'h' && event.key !== 'H') return;
    var tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    setSidebar(!document.documentElement.classList.contains('noside'));
  });
  setSidebar(document.documentElement.classList.contains('noside'));

  resizer.addEventListener('pointerdown', function (event) {
    if (event.button !== 0) return;
    event.preventDefault();
    var left = resizer.parentElement.getBoundingClientRect().left;
    resizer.classList.add('drag');
    document.body.classList.add('resizing');
    resizer.setPointerCapture(event.pointerId);
    function width(clientX) {
      var max = Math.min(560, window.innerWidth - 160);
      return Math.round(Math.min(Math.max(clientX - left, 200), max));
    }
    function move(ev) {
      document.documentElement.style.setProperty('--side', width(ev.clientX) + 'px');
    }
    function up(ev) {
      resizer.classList.remove('drag');
      document.body.classList.remove('resizing');
      resizer.removeEventListener('pointermove', move);
      storageSet('mitedj:sidewidth', String(width(ev.clientX)));
    }
    move(event);
    resizer.addEventListener('pointermove', move);
    resizer.addEventListener('pointerup', up, { once: true });
    resizer.addEventListener('pointercancel', up, { once: true });
  });

  var tip = document.createElement('div');
  tip.id = 'tip';
  tip.hidden = true;
  document.body.appendChild(tip);

  function dropGhost() {
    if (!ghost) return;
    ghost.remove();
    ghost = null;
  }

  function liftGhost(row, event) {
    dropGhost();
    var rect = row.getBoundingClientRect();
    ghost = row.cloneNode(true);
    ghost.classList.remove('on', 'dragging', 'enter', 'leave');
    ghost.classList.add('drag-ghost');
    Array.prototype.forEach.call(ghost.querySelectorAll('button, a'), function (node) { node.remove(); });
    ghost.style.width = rect.width + 'px';
    ghost.dataset.dx = String(event.clientX - rect.left);
    ghost.dataset.dy = String(event.clientY - rect.top);
    document.body.appendChild(ghost);
    moveGhost(event);
  }

  function moveGhost(event) {
    if (!ghost) return;
    ghost.style.left = (event.clientX - Number(ghost.dataset.dx)) + 'px';
    ghost.style.top = (event.clientY - Number(ghost.dataset.dy)) + 'px';
  }

  function clearSlot() {
    var slot = list.querySelector('.slot');
    if (slot) slot.remove();
  }

  function placeSlot(row, after) {
    var slot = list.querySelector('.slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.className = 'slot';
      slot.setAttribute('aria-hidden', 'true');
    }
    if (after) {
      var next = row.nextElementSibling;
      if (next === slot) return;
      if (next) list.insertBefore(slot, next);
      else list.appendChild(slot);
    } else if (row.previousElementSibling !== slot) {
      list.insertBefore(slot, row);
    }
  }

  function slotIndex(id) {
    var slot = list.querySelector('.slot');
    if (!slot) return -1;
    var to = 0;
    var child = slot.previousElementSibling;
    while (child) {
      if (child.classList.contains('item') && child.dataset.id !== id) to += 1;
      child = child.previousElementSibling;
    }
    return to;
  }

  function placeFromPoint(x, y) {
    if (!draggingId) return;
    dragPoint = { x: x, y: y };
    var rows = list.querySelectorAll('.item');
    var target = null;
    var after = false;
    for (var i = 0; i < rows.length; i += 1) {
      var row = rows[i];
      if (row.dataset.id === draggingId) continue;
      var rect = row.getBoundingClientRect();
      if (y < rect.top + rect.height / 2) {
        target = row;
        after = false;
        break;
      }
      target = row;
      after = true;
    }
    if (target) placeSlot(target, after);
  }

  list.addEventListener('wheel', function (event) {
    if (!draggingId) return;
    var delta = event.deltaY;
    if (event.deltaMode === 1) delta *= 16;
    if (event.deltaMode === 2) delta *= list.clientHeight;
    list.scrollTop += delta;
    event.preventDefault();
    if (dragPoint) placeFromPoint(dragPoint.x, dragPoint.y);
  }, { passive: false });

  function tipText(target) {
    if (!target || !target.closest || draggingId) return '';
    var control = target.closest('button, .resizer, .repeat, .open-video');
    if (control) return control.getAttribute('data-tip') || '';
    var row = target.closest('.item');
    if (row && list.contains(row)) return row.dataset.title || '';
    return '';
  }

  function placeTip(event, text) {
    if (!text) {
      tip.hidden = true;
      return;
    }
    tip.textContent = text;
    tip.hidden = false;
    var x = event.clientX + 14;
    var y = event.clientY + 18;
    tip.style.left = '0px';
    tip.style.top = '0px';
    var width = tip.offsetWidth;
    var height = tip.offsetHeight;
    if (x + width > window.innerWidth - 8) x = event.clientX - width - 14;
    if (y + height > window.innerHeight - 8) y = event.clientY - height - 12;
    tip.style.left = Math.max(8, x) + 'px';
    tip.style.top = Math.max(8, y) + 'px';
  }

  document.addEventListener('mousemove', function (event) {
    placeTip(event, tipText(event.target));
  });
  document.addEventListener('mouseout', function (event) {
    if (!event.relatedTarget) tip.hidden = true;
  });
  list.addEventListener('scroll', function () { tip.hidden = true; });

  function post(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body || {}),
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { ok: response.ok, data: data };
      });
    });
  }

  function markCurrent() {
    var index = items.findIndex(function (item) { return item.videoId === currentId; });
    if (index >= 0) currentIndex = index;
    var rows = list.children;
    for (var i = 0; i < rows.length; i += 1) rows[i].classList.toggle('on', rows[i].dataset.id === currentId);
  }

  function formatClock(seconds) {
    seconds = Math.round(Number(seconds));
    if (!seconds || seconds < 1 || seconds > 86400) return '';
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = seconds % 60;
    var ss = (s < 10 ? '0' : '') + s;
    if (h) return h + ':' + (m < 10 ? '0' : '') + m + ':' + ss;
    return m + ':' + ss;
  }

  function rememberDuration(id, seconds) {
    var label = formatClock(seconds);
    if (!id || !label || durations[id] === label) return;
    durations[id] = label;
    var rows = list.children;
    for (var i = 0; i < rows.length; i += 1) {
      if (rows[i].dataset.id !== id) continue;
      for (var j = 0; j < items.length; j += 1) {
        if (items[j].videoId === id) fill(rows[i], items[j]);
      }
    }
  }

  function readMainDuration() {
    var id = currentId;
    var tries = 0;
    function tick() {
      if (!id || currentId !== id || durations[id]) return;
      var seconds = 0;
      try { if (player && player.getDuration) seconds = player.getDuration(); } catch (err) {}
      if (seconds > 1 && seconds < 86400) {
        rememberDuration(id, seconds);
        return;
      }
      tries += 1;
      if (tries < 8) setTimeout(tick, 500);
    }
    tick();
  }

  function plain(id) {
    apiFailed = true;
    mounting = false;
    ready = false;
    player = null;
    var iframe = document.createElement('iframe');
    iframe.src = 'https://www.youtube.com/embed/' + id + '?rel=0&controls=1&fs=1';
    iframe.title = 'YouTube';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    stage.replaceChildren(iframe);
  }

  function onReady() {
    ready = true;
    mounting = false;
    playedAt = Date.now();
    readMainDuration();
    var playing = '';
    try { playing = player.getVideoData().video_id || ''; } catch (err) {}
    if (currentId && playing && playing !== currentId && typeof player.cueVideoById === 'function') player.cueVideoById(currentId);
  }

  function onState(event) {
    if (event.data === 1) {
      heardPlay = true;
      playedAt = Date.now();
      readMainDuration();
    }
    if (event.data !== 0 || Date.now() - playedAt < 1500) return;
    var index = items.findIndex(function (item) { return item.videoId === currentId; });
    var next = items[index + 1];
    if (next) show(next.videoId);
    else if (heardPlay) {
      heardPlay = false;
      markWatched(currentId);
    }
  }

  function mount() {
    if (mounting) return;
    mounting = true;
    ready = false;
    stage.replaceChildren();
    var holder = document.createElement('div');
    holder.id = 'yt';
    stage.appendChild(holder);
    var start = function () {
      if (!window.YT || !YT.Player || !currentId) return;
      player = new YT.Player('yt', {
        host: 'https://www.youtube.com',
        videoId: currentId,
        width: '100%',
        height: '100%',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, controls: 1, fs: 1, autoplay: 0, origin: location.origin },
        events: { onReady: onReady, onStateChange: onState },
      });
    };
    if (window.YT && YT.Player) {
      start();
      return;
    }
    window.onYouTubeIframeAPIReady = start;
    if (!apiRequested) {
      apiRequested = true;
      var script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.onerror = function () {
        mounting = false;
        apiFailed = true;
        if (currentId) plain(currentId);
      };
      document.head.appendChild(script);
    }
  }

  function show(id) {
    if (!id) {
      currentId = '';
      heardPlay = false;
      mounting = false;
      ready = false;
      player = null;
      var empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'Nothing queued';
      stage.replaceChildren(empty);
      markCurrent();
      return;
    }
    if (id === currentId && (mounting || ready || stage.querySelector('iframe'))) {
      markCurrent();
      return;
    }
    if (currentId && id !== currentId && heardPlay) {
      var leaving = currentId;
      heardPlay = false;
      markWatched(leaving);
    }
    heardPlay = false;
    playedAt = Date.now();
    currentId = id;
    markCurrent();
    if (apiFailed) {
      plain(id);
      return;
    }
    if (player && ready && typeof player.cueVideoById === 'function') {
      player.cueVideoById(id);
      return;
    }
    mount();
  }

  function setFreeze(value) {
    freezeBtn.setAttribute('aria-pressed', value ? 'true' : 'false');
    var label = value ? 'Resume the queue' : 'Pause the queue';
    freezeBtn.setAttribute('aria-label', label);
    freezeBtn.setAttribute('data-tip', label);
  }

  function positions() {
    var map = new Map();
    Array.prototype.forEach.call(list.children, function (row) {
      if (!row.classList.contains('item') || row.classList.contains('leave')) return;
      map.set(row, row.getBoundingClientRect());
    });
    return map;
  }

  function playFlip(before) {
    Array.prototype.forEach.call(list.children, function (row) {
      var start = before.get(row);
      if (!start) return;
      var dy = start.top - row.getBoundingClientRect().top;
      if (!dy) return;
      row.style.transition = 'none';
      row.style.transform = 'translateY(' + dy + 'px)';
      requestAnimationFrame(function () {
        row.style.transition = 'transform .18s ease';
        row.style.transform = '';
      });
    });
  }

  function fill(row, item) {
    row.classList.toggle('on', item.videoId === currentId);
    var title = row.querySelector('.title');
    row.dataset.title = item.title || item.videoId;
    title.textContent = item.title || item.videoId;
    var titleRow = row.querySelector('.title-row');
    var mark = titleRow.querySelector('.repeat');
    if (item.repeat || item.watched) {
      var want = owner ? 'BUTTON' : 'SPAN';
      if (mark && mark.tagName !== want) {
        mark.remove();
        mark = null;
      }
      if (!mark) {
        mark = document.createElement(owner ? 'button' : 'span');
        mark.className = 'repeat';
        mark.innerHTML = REPEAT;
        if (owner) {
          mark.type = 'button';
          mark.addEventListener('click', function (event) {
            event.preventDefault();
            event.stopPropagation();
            clearRepeat(item.videoId);
          });
        }
        titleRow.appendChild(mark);
      }
      var label = item.watched
        ? (owner ? 'Watched. Click to clear.' : 'Watched.')
        : (owner ? 'Ordered before. Click to clear.' : 'Ordered before.');
      mark.setAttribute('data-tip', label);
      mark.setAttribute('aria-label', label);
    } else if (mark) {
      mark.remove();
    }
    var sub = row.querySelector('.sub');
    if (!item.author && !item.note) {
      if (sub) sub.remove();
    } else {
      if (!sub) {
        sub = document.createElement('div');
        sub.className = 'sub';
        row.querySelector('.meta').appendChild(sub);
      }
      sub.textContent = '';
      if (item.author) sub.appendChild(document.createTextNode(item.author));
      if (item.author && item.note) sub.appendChild(document.createTextNode(' — '));
      if (item.note) {
        var note = document.createElement('em');
        note.className = 'note';
        note.textContent = item.note;
        sub.appendChild(note);
      }
    }
    var trash = row.querySelector('.trash');
    if (owner && !trash) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'trash';
      button.setAttribute('aria-label', 'Remove from queue');
      button.setAttribute('data-tip', 'Remove from queue');
      button.innerHTML = TRASH;
      button.addEventListener('click', function (event) { removeItem(item.videoId, event); });
      row.querySelector('.thumb-wrap').appendChild(button);
    } else if (!owner && trash) {
      trash.remove();
    }
    var time = row.querySelector('.time');
    var label = durations[item.videoId] || '';
    if (label) {
      if (!time) {
        time = document.createElement('span');
        time.className = 'time';
        row.querySelector('.thumb-wrap').appendChild(time);
      }
      time.textContent = label;
    } else if (time) {
      time.remove();
    }
  }

  function buildRow(item) {
    var row = document.createElement('div');
    row.className = 'item';
    row.dataset.id = item.videoId;
    row.addEventListener('click', function () {
      if (suppressClick) { suppressClick = false; return; }
      show(item.videoId);
    });
    row.addEventListener('pointerdown', function (event) {
      if (!owner || event.button !== 0) return;
      if (event.target.closest && event.target.closest('button, .repeat, a')) return;
      var startY = event.clientY;
      var moved = false;
      row.setPointerCapture(event.pointerId);
      function move(ev) {
        if (ev.pointerId !== event.pointerId) return;
        if (!moved && Math.abs(ev.clientY - startY) < 4) return;
        if (!moved) {
          moved = true;
          draggingId = item.videoId;
          liftGhost(row, ev);
          row.classList.add('dragging');
        }
        placeFromPoint(ev.clientX, ev.clientY);
        moveGhost(ev);
      }
      function end(ev) {
        if (ev.pointerId !== event.pointerId) return;
        row.removeEventListener('pointermove', move);
        row.removeEventListener('pointerup', end);
        row.removeEventListener('pointercancel', end);
        dropGhost();
        if (!moved) return;
        var id = draggingId;
        var to = slotIndex(id);
        draggingId = '';
        dragPoint = null;
        row.classList.remove('dragging');
        clearSlot();
        suppressClick = true;
        tip.hidden = true;
        if (to >= 0) moveTo(id, to);
      }
      row.addEventListener('pointermove', move);
      row.addEventListener('pointerup', end);
      row.addEventListener('pointercancel', end);
    });
    var wrap = document.createElement('div');
    wrap.className = 'thumb-wrap';
    var img = document.createElement('img');
    img.className = 'thumb';
    img.alt = '';
    img.draggable = false;
    img.src = 'https://i.ytimg.com/vi/' + item.videoId + '/mqdefault.jpg';
    wrap.appendChild(img);
    var open = document.createElement('a');
    open.className = 'open-video';
    open.href = 'https://www.youtube.com/watch?v=' + item.videoId;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.draggable = false;
    open.setAttribute('data-tip', 'Open on YouTube');
    open.setAttribute('aria-label', 'Open on YouTube');
    open.innerHTML = OPEN;
    open.addEventListener('click', function (event) { event.stopPropagation(); });
    var meta = document.createElement('div');
    meta.className = 'meta';
    var titleRow = document.createElement('div');
    titleRow.className = 'title-row';
    var title = document.createElement('div');
    title.className = 'title';
    titleRow.appendChild(title);
    meta.appendChild(titleRow);
    row.append(wrap, meta, open);
    fill(row, item);
    return row;
  }

  function renderList() {
    var key = JSON.stringify(items) + (owner ? ':owner' : ':view');
    if (key === rendered) {
      markCurrent();
      return;
    }
    rendered = key;
    var before = positions();
    var scroll = list.scrollTop;
    var existing = {};
    Array.prototype.forEach.call(list.children, function (row) {
      if (row.dataset.id) existing[row.dataset.id] = row;
    });
    var seen = {};
    items.forEach(function (item) {
      seen[item.videoId] = true;
      var row = existing[item.videoId];
      if (!row) {
        row = buildRow(item);
        row.classList.add('enter');
      } else {
        row.classList.remove('leave');
        fill(row, item);
      }
      list.appendChild(row);
    });
    Object.keys(existing).forEach(function (id) {
      if (seen[id]) return;
      var row = existing[id];
      if (row.classList.contains('leave')) return;
      row.classList.add('leave');
      row.addEventListener('animationend', function (event) {
        if (event.target !== row) return;
        row.remove();
      });
    });
    list.scrollTop = scroll;
    playFlip(before);
    markCurrent();
  }

  function videoAfterLastWatched() {
    var last = -1;
    for (var i = 0; i < items.length; i += 1) {
      if (items[i].watched || items[i].repeat) last = i;
    }
    if (last < 0) return '';
    return (items[last + 1] || items[last]).videoId;
  }

  function syncPlayback() {
    if (!items.length) {
      show('');
      return;
    }
    if (!started) {
      started = true;
      show(videoAfterLastWatched() || items[0].videoId);
      return;
    }
    if (currentId && items.some(function (item) { return item.videoId === currentId; })) {
      markCurrent();
      return;
    }
    show(items[Math.min(currentIndex, items.length - 1)].videoId);
  }

  function markWatched(id) {
    if (!id || !owner || pendingWatch[id]) return;
    var found = items.find(function (item) { return item.videoId === id; });
    if (!found || found.watched) return;
    found.watched = true;
    pendingWatch[id] = true;
    rendered = '';
    renderList();
    post('/api/rooms/' + encodeURIComponent(slug) + '/queue/' + encodeURIComponent(id) + '/watch', {}).then(function (result) {
      if (result.ok) return;
      delete pendingWatch[id];
      found.watched = false;
      rendered = '';
      renderList();
    }).catch(function () {
      delete pendingWatch[id];
      found.watched = false;
      rendered = '';
      renderList();
    });
  }

  function clearRepeat(id) {
    var found = items.find(function (item) { return item.videoId === id; });
    if (found) {
      found.repeat = false;
      found.watched = false;
    }
    delete pendingWatch[id];
    rendered = '';
    renderList();
    post('/api/rooms/' + encodeURIComponent(slug) + '/queue/' + encodeURIComponent(id) + '/forget', {}).then(function (result) {
      if (!result.ok) {
        errorEl.textContent = orderMessages[result.data.error] || 'Could not clear that mark.';
        return poll();
      }
      return poll();
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  }

  function removeItem(id, event) {
    event.stopPropagation();
    post('/api/rooms/' + encodeURIComponent(slug) + '/queue/' + encodeURIComponent(id) + '/delete').then(function (result) {
      if (!result.ok) {
        errorEl.textContent = orderMessages[result.data.error] || 'Could not remove that video.';
        return;
      }
      return poll();
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  }

  function moveTo(id, index) {
    var from = items.findIndex(function (item) { return item.videoId === id; });
    if (from < 0 || from === index) return;
    var copy = items.slice();
    var moved = copy.splice(from, 1)[0];
    copy.splice(index, 0, moved);
    items = copy;
    rendered = '';
    renderList();
    post('/api/rooms/' + encodeURIComponent(slug) + '/queue/' + encodeURIComponent(id) + '/move', { index: index }).then(function (result) {
      if (!result.ok) errorEl.textContent = orderMessages[result.data.error] || 'Could not move that video.';
      return poll();
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  }

  function poll() {
    return fetch('/' + encodeURIComponent(slug) + '/state.json', { cache: 'no-store', credentials: 'same-origin' }).then(function (response) {
      if (response.status === 404) {
        stopped = true;
        location.replace(location.pathname);
        return;
      }
      return response.json().catch(function () { return null; }).then(function (data) {
        if (!response.ok || !data) return;
        frozen = !!data.frozen;
        owner = !!data.owner;
        document.body.classList.toggle('owner', owner);
        document.body.classList.toggle('queue-paused', frozen);
        paused.hidden = !frozen;
        ownerBar.hidden = !owner;
        setFreeze(frozen);
        urlInput.disabled = frozen;
        noteInput.disabled = frozen;
        orderBtn.disabled = frozen;
        items = (data.items || []).filter(function (item) { return item && VIDEO.test(item.videoId || ''); }).map(function (item) {
          if (item.watched) delete pendingWatch[item.videoId];
          else if (pendingWatch[item.videoId]) item.watched = true;
          return item;
        });
        renderList();
        syncPlayback();
      });
    });
  }

  function loop() {
    if (stopped) return;
    poll().catch(function () {}).then(function () {
      if (!stopped) setTimeout(loop, 3000);
    });
  }

  orderForm.addEventListener('submit', function (event) {
    event.preventDefault();
    errorEl.textContent = '';
    post('/api/rooms/' + encodeURIComponent(slug) + '/order', {
      url: urlInput.value,
      note: noteInput.value,
    }).then(function (result) {
      if (!result.ok) {
        errorEl.textContent = orderMessages[result.data.error] || 'Could not order that video.';
        return;
      }
      urlInput.value = '';
      return poll();
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  });

  freezeBtn.addEventListener('click', function () {
    var next = freezeBtn.getAttribute('aria-pressed') !== 'true';
    errorEl.textContent = '';
    document.body.classList.toggle('queue-paused', next);
    setFreeze(next);
    post('/api/rooms/' + encodeURIComponent(slug) + '/freeze', { frozen: next }).then(function (result) {
      if (!result.ok) {
        document.body.classList.toggle('queue-paused', frozen);
        setFreeze(frozen);
        errorEl.textContent = orderMessages[result.data.error] || 'Could not change the queue.';
        return;
      }
      return poll();
    }).catch(function () {
      document.body.classList.toggle('queue-paused', frozen);
      setFreeze(frozen);
      errorEl.textContent = orderMessages.down;
    });
  });

  clearBtn.addEventListener('click', function () {
    if (!window.confirm('Clear the whole queue? This cannot be undone.')) return;
    errorEl.textContent = '';
    post('/api/rooms/' + encodeURIComponent(slug) + '/clear', {}).then(function (result) {
      if (!result.ok) {
        errorEl.textContent = orderMessages[result.data.error] || 'Could not clear the queue.';
        return;
      }
      return poll();
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  });

  deleteBtn.addEventListener('click', function () {
    if (!window.confirm('Delete this room and its queue? This cannot be undone.')) return;
    post('/api/rooms/' + encodeURIComponent(slug) + '/delete', {}).then(function (result) {
      if (result.ok) location.replace('/');
      else errorEl.textContent = orderMessages[result.data.error] || 'Could not delete the room.';
    }).catch(function () {
      errorEl.textContent = orderMessages.down;
    });
  });

  setTimeout(function () {
    if (ready || !apiRequested || stage.querySelector('iframe')) return;
    apiFailed = true;
    mounting = false;
    if (currentId) plain(currentId);
  }, 8000);

  if (slug) loop();
})();

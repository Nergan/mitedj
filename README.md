# MiteDJ

A shared YouTube queue for a stream. Viewers open `/room-name` and order videos. The owner plays them.

The page is plain HTML and CSS, in English, on a warm dark background. Hide the list when the capture should be only the video.

The queue runs as a Cloudflare Worker. The main site publishes it at `/mitedj`, and `https://mitedj.pages.dev` embeds that page. `https://mitedj.onrender.com` says that MiteDJ has moved and how many days remain until that address is deleted on 1 January 2027. The MongoDB database `mitedj` and the `rooms` collection stay in place.

## Rooms

The home page creates a room or enters one. The room name is a UUID unless you replace it. The link is `/that-name`.

The password is shown once, blurred, and copied. The server stores a scrypt hash. The browser keeps an HttpOnly session cookie, which JavaScript cannot read. The password is not written to the database, the address bar, or page storage. It cannot be recovered. Losing it means the owner controls are gone unless the browser still has the session.

A room deletes itself six months after the owner last opened it. The database keeps the live queue, the ids of videos that were ordered before, and the ids the owner has marked watched. It does not keep request logs or the message from a video that has left the queue.

A video already in the queue is rejected, whatever link shape was pasted. Ordering it again after it has left is allowed and marked `repeat`. A watched video stays watched until the owner clicks the eye. Playlist links count only for the one video they point at.

The player uses the normal YouTube embed, so an age check can appear on the video itself. Pause orders freezes new orders and leaves the current queue playable. Only the owner can remove a video, clear the queue, or delete the room.

## Ordering without the page

`POST /api/rooms/<room>/orders` with `Content-Type: application/json`:

```json
{ "url": "https://www.youtube.com/watch?v=xxxxxxxxxxx", "note": "name or message" }
```

`note` is optional and at most 80 characters. The request does not need the room password and cannot pause, remove, or delete anything. It follows the same queue rules as the page. A new order answers `{ "ok": true, "repeat": false }`. `repeat` is true when that video was ordered in this room before. Other answers are `{ "error": "invalid" }`, `duplicate`, `full`, `frozen`, `missing`, `rate`, or `down`.

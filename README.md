# MiteDJ

A shared YouTube queue for a stream. Viewers open `/room-name` and order videos. The owner plays them.

The page is plain HTML and CSS, in English, on a warm dark background. Hide the list when the capture should be only the video.

## Rooms

The home page creates a room or enters one. The room name is a UUID unless you replace it. The link is `/that-name`.

The password is shown once, blurred, and copied. The server stores a scrypt hash. The browser keeps an HttpOnly session cookie, which JavaScript cannot read. The password is not written to the database, the address bar, or page storage. It cannot be recovered. Losing it means the owner controls are gone unless the browser still has the session.

A room deletes itself six months after the owner last opened it. The database keeps the live queue and the ids of videos that were ordered before. It does not keep request logs or the message from a video that has left the queue.

A video already in the queue is rejected, whatever link shape was pasted. Ordering it again after it has left is allowed and marked `repeat`. Playlist links count only for the one video they point at.

The player uses the normal YouTube embed, so an age check can appear on the video itself. Pause orders freezes new orders and leaves the current queue playable. Only the owner can remove a video or delete the room.

## Run

Set `MONGO_URI` and `SESSION_SECRET`, then `npm start`. The process listens on `PORT` or 10000. Tests do not need a database: `npm test`.

## Deploy

The Render project `mitedj` serves `https://mitedj.onrender.com`. `MONGO_URI` and `SESSION_SECRET` live in the Render environment, not in git.

A push to `main` does not reach Render by itself. This repository has no Render GitHub webhook, and auto-deploy on the service is off, so a later GitHub connection cannot start a second build. `.github/workflows/sync-to-render.yml` deploys that commit through the Render API. The key is the GitHub secret `RENDER_API_KEY`.

GitHub Actions also mirrors the public repository to GitLab `naragan/mitedj`, Codeberg `nargan/mitedj`, and Tangled `nargan.tngl.sh/mitedj`. `TANGLED_SSH_KEY` has to be the private key.

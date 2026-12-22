# MiteDJ

The queue is the Cloudflare Worker `mitedj`. It reads and writes the MongoDB database `mitedj`, collection `rooms`. Do not drop that database or collection.

`https://mitedj.onrender.com` shows the move notice and how many days remain until that address is deleted on 1 January 2027. `node server.js` does that when `RENDER=true`. Local `node server.js` still starts the app. The main site serves the queue at `/mitedj` by proxying this Worker. `https://mitedj.pages.dev` embeds that page. The GitHub workflow `Delete Render project` removes the Render project `mitedj` on or after that date. It uses the repository secret `RENDER_API_KEY` and does not delete any other Render project.

`MONGO_URI` and `SESSION_SECRET` are Worker secrets. Do not commit them.

# MiteDJ

The queue is the Cloudflare Worker `mitedj`. It reads and writes the MongoDB database `mitedj`, collection `rooms`. Do not drop that database or collection.

`https://mitedj.onrender.com` only shows the move notice. `node server.js` does that when `RENDER=true`. Local `node server.js` still starts the app. The main site serves the queue at `/mitedj` by proxying this Worker. `https://mitedj.pages.dev` embeds that page.

`MONGO_URI` and `SESSION_SECRET` are Worker secrets. Do not commit them.

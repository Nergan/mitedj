import app from "../server.js";

export default {
  async fetch(request, env) {
    return app.handleFetch(request, env);
  },
};

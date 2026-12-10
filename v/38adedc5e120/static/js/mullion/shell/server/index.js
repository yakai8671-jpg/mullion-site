import { backend, connect, hasService, fetch, fetchJSON, qs, settings } from "./server.js";
import { serverGrants } from "./grants.js";

export default {
  setup(ctx) {
    connect(ctx.emitter(), ctx.slot("problem"), ctx.use("preload"));
    return { fetchJSON, fetch, qs, settings, backend, hasService, serverGrants };
  },
};

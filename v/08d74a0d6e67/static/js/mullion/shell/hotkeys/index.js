import { connect } from "./deps.js";
import * as all from "./hotkeys.js";
import { hotkeysGrants } from "./grants.js";

const { connectEvents, ...api } = all;

export default {
  setup(ctx) {
    connect({ items: ctx.use("items"), layout: ctx.use("layout"), apps: ctx.use("apps"), bays: ctx.use("bays"), registry: ctx.use("registry"), operations: ctx.use("operations") });
    connectEvents(ctx.emitter());
    // What hotkeys asks of others is a slot each, filled by render (or boot); until then the default answers.
    for (const kind of ["order", "screenActions"]) all.hotkeysHooks[kind] = ctx.slot(kind, all.hotkeysHooks[kind]);
    return { ...api, hotkeysGrants };
  },
};

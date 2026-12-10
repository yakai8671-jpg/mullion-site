import { connect } from "./deps.js";
import * as main from "./mount.js";
import meta from "./module.json" with { type: "json" };

const all = { ...main };
const { connectEvents } = all;
// What other modules, plugins and the page use (module.json api); the rest of mount.js is its own.
const api = Object.fromEntries(meta.api.map((name) => [name, all[name]]));

export default {
  setup(ctx) {
    connect({ apps: ctx.use("apps"), bays: ctx.use("bays"), items: ctx.use("items"), layout: ctx.use("layout"), registry: ctx.use("registry") });
    connectEvents(ctx.emitter(), (module, event, fn) => ctx.on(module, event, fn));
    for (const kind of ["mounted", "mountedAll", "refreshAll", "makeElement"]) all.drawn[kind] = ctx.slot(kind, all.drawn[kind]);
    return { ...api };
  },
};

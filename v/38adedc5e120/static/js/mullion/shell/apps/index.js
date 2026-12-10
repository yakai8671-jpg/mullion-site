import { connect } from "./deps.js";
import * as main from "./apps.js";
import * as launch from "./launch.js";
import * as links from "./links.js";
import * as home from "./home.js";
import * as grants from "./grants.js";
import meta from "./module.json" with { type: "json" };

const all = { ...main, ...launch, ...links, ...home, ...grants };
const { connectEvents } = all;
// What other modules and plugins use (module.json api); the rest of apps.js is its own.
const api = Object.fromEntries(meta.api.map((name) => [name, all[name]]));

export default {
  setup(ctx) {
    connect({ values: ctx.use("values"), server: ctx.use("server"), layout: ctx.use("layout"), items: ctx.use("items"), ports: ctx.use("ports"), shares: ctx.use("shares"), bays: ctx.use("bays"), registry: ctx.use("registry"), library: ctx.use("library"), i18n: ctx.use("i18n") });
    connectEvents(ctx.emitter());
    // What apps asks of others is a slot each, filled by render (or boot); until then the default answers.
    for (const kind of ["coerceHotkeys", "workingFrame", "ready"]) all.appsHooks[kind] = ctx.slot(kind, all.appsHooks[kind]);
    // A window with nothing of its own left shows what its group would (layout.repairPaths).
    ctx.fill("layout.defaultLeafBeside", all.defaultLeafBeside);
    // A bay whose frame is an app is called by the app's name.
    ctx.fill("bays.name", (frame) => (frame.app && all.appDef(frame.app)?.name) || "");
    // Its part of a layout file (the apps inside apps), and an app put into an app kept as part of it.
    all.registerWithOthers();
    return { ...api };
  },
};

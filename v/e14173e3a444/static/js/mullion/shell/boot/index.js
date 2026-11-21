import { connect } from "./deps.js";
import * as boot from "./boot.js";
import * as startup from "./startup.js";
import * as profilequery from "./profilequery.js";

export default {
  setup(ctx) {
    connect({ values: ctx.use("values"), env: ctx.use("env"), server: ctx.use("server"), registry: ctx.use("registry"), layout: ctx.use("layout"), mount: ctx.use("mount"), render: ctx.use("render"), items: ctx.use("items"), apps: ctx.use("apps"), bays: ctx.use("bays"), ports: ctx.use("ports"), shares: ctx.use("shares"), hotkeys: ctx.use("hotkeys"), operations: ctx.use("operations"), grants: ctx.use("grants"), library: ctx.use("library"), permissions: ctx.use("permissions") });
    boot.connectEvents((module, event, fn) => ctx.on(module, event, fn));
    ctx.fill("items.actionHost", () => boot.actionHost);
    // apps asks whether the layout has been read (operations), and has its hotkeys checked (hotkeys).
    ctx.fill("apps.ready", () => ctx.use("operations").operationsReady());
    ctx.fill("apps.coerceHotkeys", (value) => ctx.use("hotkeys").coerceHotkeys(value));
    boot.install();
    return {
      init: boot.init,
      resetLayout: boot.resetLayout,
      layoutFileName: boot.layoutFileName,
      ...Object.fromEntries(Object.entries(startup)),
      ...Object.fromEntries(Object.entries(profilequery)),
    };
  },
};

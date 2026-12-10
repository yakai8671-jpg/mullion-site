import { connect } from "./deps.js";
import * as f0 from "./plugins.js";
import * as f1 from "./grants.js";

const files = [f0, f1];

export default {
  setup(ctx) {
    connect({ server: ctx.use("server"), i18n: ctx.use("i18n"), grants: ctx.use("grants"), media: ctx.use("media"), history: ctx.use("history"), library: ctx.use("library"), registry: ctx.use("registry"), files: ctx.use("files"), build: ctx.use("build"), items: ctx.use("items"), layout: ctx.use("layout"), ports: ctx.use("ports"), bays: ctx.use("bays"), apps: ctx.use("apps"), operations: ctx.use("operations"), hotkeys: ctx.use("hotkeys"), mount: ctx.use("mount"), properties: ctx.use("properties"), values: ctx.use("values"), sources: ctx.use("sources"), shares: ctx.use("shares"), carry: ctx.use("carry"), render: ctx.use("render"), presentation: ctx.use("presentation") });
    for (const file of files) if (file.install) file.install();
    const api = {};
    for (const file of files) for (const [name, value] of Object.entries(file)) if (name !== "install") api[name] = value;
    return api;
  },
};

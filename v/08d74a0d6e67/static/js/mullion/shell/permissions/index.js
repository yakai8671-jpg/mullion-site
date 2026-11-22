import { connect } from "./deps.js";
import * as f0 from "./permissions.js";

const files = [f0];

export default {
  setup(ctx) {
    connect({ interaction: ctx.use("interaction"), presentation: ctx.use("presentation"), clipboard: ctx.use("clipboard"), properties: ctx.use("properties"), values: ctx.use("values"), server: ctx.use("server"), library: ctx.use("library"), grants: ctx.use("grants"), items: ctx.use("items"), layout: ctx.use("layout"), registry: ctx.use("registry"), files: ctx.use("files"), apps: ctx.use("apps"), bays: ctx.use("bays"), ports: ctx.use("ports"), shares: ctx.use("shares"), mount: ctx.use("mount"), render: ctx.use("render"), operations: ctx.use("operations"), hotkeys: ctx.use("hotkeys"), plugins: ctx.use("plugins") });
    for (const file of files) if (file.install) file.install();
    const api = {};
    for (const file of files) for (const [name, value] of Object.entries(file)) if (name !== "install") api[name] = value;
    return api;
  },
};

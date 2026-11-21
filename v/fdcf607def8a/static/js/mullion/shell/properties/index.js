import { connect } from "./deps.js";
import * as f0 from "./properties.js";
import * as f1 from "./listmove.js";

const files = [f0, f1];

export default {
  setup(ctx) {
    connect({ values: ctx.use("values"), server: ctx.use("server"), registry: ctx.use("registry"), items: ctx.use("items"), ports: ctx.use("ports"), i18n: ctx.use("i18n"), media: ctx.use("media"), library: ctx.use("library"), carry: ctx.use("carry") });
    for (const file of files) if (file.install) file.install();
    const api = {};
    for (const file of files) for (const [name, value] of Object.entries(file)) if (name !== "install") api[name] = value;
    return api;
  },
};

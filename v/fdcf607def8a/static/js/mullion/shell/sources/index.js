import * as all from "./sources.js";

const { connect, ...api } = all;

export default {
  setup(ctx) {
    connect({ registry: ctx.use("registry"), values: ctx.use("values"), say: ctx.slot("say", (message) => (message && typeof message === "object" ? message.key : String(message ?? ""))), emit: ctx.emitter(), on: ctx.on });
    return { ...api };
  },
};

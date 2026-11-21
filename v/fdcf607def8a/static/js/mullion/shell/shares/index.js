import { connect } from "./deps.js";
import * as all from "./shares.js";

const { connectEvents, registerWithOthers, ...api } = all;

export default {
  setup(ctx) {
    connect({ registry: ctx.use("registry"), layout: ctx.use("layout"), items: ctx.use("items"), ports: ctx.use("ports"), carry: ctx.use("carry") });
    connectEvents(ctx.emitter());
    registerWithOthers();
    return { ...api };
  },
};

import { connect } from "./deps.js";
import * as all from "./bays.js";
import { baysGrants } from "./grants.js";

const { connectEvents, registerWithOthers, ...api } = all;

export default {
  setup(ctx) {
    connect({ values: ctx.use("values"), layout: ctx.use("layout"), items: ctx.use("items") });
    connectEvents(ctx.emitter());
    // What bays asks of others is a slot each, filled by render (or boot); until then the default answers.
    for (const kind of ["label", "collapsed", "stepping", "name"]) all.baysHooks[kind] = ctx.slot(kind, all.baysHooks[kind]);
    registerWithOthers();
    return { ...api, baysGrants };
  },
};

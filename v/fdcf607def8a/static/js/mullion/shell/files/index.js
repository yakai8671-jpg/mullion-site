import { connect } from "./deps.js";
import * as files from "./files.js";

const { connectSlots, ...all } = files;

export default {
  setup(ctx) {
    connect({ layout: ctx.use("layout"), operations: ctx.use("operations") });
    connectSlots({ saveFile: ctx.slot("saveFile"), openFile: ctx.slot("openFile"), notice: ctx.slot("notice") });
    return { ...all };
  },
};

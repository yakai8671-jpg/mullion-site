import { connect } from "./deps.js";
import { available, writeText } from "./clipboard.js";
import { clipboardGrants } from "./grants.js";

export default {
  setup(ctx) {
    connect({ env: ctx.use("env") });
    return { available, writeText, clipboardGrants };
  },
};

import { connect } from "./deps.js";
import * as library from "./library.js";
import { libraryGrants } from "./grants.js";

const api = { ...library, libraryGrants };

export default {
  setup(ctx) {
    connect({ values: ctx.use("values"), server: ctx.use("server"), media: ctx.use("media") });
    return { ...api };
  },
};

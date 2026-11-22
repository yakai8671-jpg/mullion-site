// What a plugin is handed under clipboard:write (permissions hands it out).
import { writeText } from "./clipboard.js";

export const clipboardGrants = {
  // The system clipboard: writeText resolves true or false.
  "clipboard:write": () => ({ writeText }),
};

/* files: saving the layout to a file and opening one, without the DOM
 * (docs/single-dom-module-proposal.md, stage 3 step 5; moved from pickers). What
 * the file holds and what is done with what was read is the layout's and
 * operations' (layoutText, loadLayoutText); the browser's side -- its file
 * pickers, and a download or a file input where it has none -- is render's, which
 * fills this module's slots (saveFile, openFile, notice). */
import { currentFileName, layoutRoot, layoutText, loadLayoutText, operationsHalted, rememberFile } from "./deps.js";

export const FILE_TYPES = [{ description: "Window layout (JSON)", accept: { "application/json": [".json"] } }];

// The slots render fills:
//   saveFile(name, text, types)  -> the name it was saved under, or "" when it was not
//   openFile(types)              -> { name, text } of the file chosen, or null (also
//                                   when the choice is read later, by a file input)
//   notice(message)              -> says something went wrong (a text, or { key, args })
let environment = { saveFile: async () => "", openFile: async () => null, notice: () => {} };
export function connectSlots(slots) {
  environment = slots;
}

export const suggestedName = () => currentFileName() || "layout.json";

export async function saveLayoutFile() {
  if (operationsHalted() || !layoutRoot()) return;
  try {
    const name = await environment.saveFile(suggestedName(), layoutText(), FILE_TYPES);
    if (name) rememberFile(name);
  } catch (error) {
    if (error && error.name === "AbortError") return;
    environment.notice({ key: "mu.status.saveFailed", args: { error: String((error && error.message) || error) } });
  }
}

export async function openLayoutFile() {
  try {
    const file = await environment.openFile(FILE_TYPES);
    if (file) await loadLayoutText(file.text, file.name);
  } catch (error) {
    if (error && error.name === "AbortError") return;
    environment.notice({ key: "mu.status.openFailed", args: { error: String((error && error.message) || error) } });
  }
}

// What a plugin is handed under history:read and history:write (permissions hands it out).
// The names in an entry's targets are messages: a plugin is handed them said.
import { historyState, undoOperation, redoOperation, restoreOperation } from "./operations.js";

const NAMES = ["windowName", "itemName", "propertyName", "controlName"];
const saidState = (say) => {
  const state = historyState();
  return {
    ...state,
    entries: state.entries.map((entry) => ({
      ...entry,
      targets: (entry.targets || []).map((target) => ({ ...target, ...Object.fromEntries(NAMES.map((name) => [name, say(target[name])])) })),
    })),
  };
};

export const operationsGrants = {
  "history:read": (_ctx, { say }) => ({ state: () => saidState(say) }),
  "history:write": () => ({ undo: undoOperation, redo: redoOperation, restore: restoreOperation }),
};

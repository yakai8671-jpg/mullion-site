// What a plugin is handed under hotkeys:read and hotkeys:write (permissions hands it out,
// with what render adds: picking a target goes through the guides on screen). The keys
// the person bound to things on screen: the shell runs them, and these are how an app
// lists and edits the bindings. Layout-wide, like placing: a binding can point at any window.
// `say` turns a message (an action's name) into the words of the screen.
import { HOTKEY_KEYS, addHotkey, hotkeyActions, hotkeyList, removeHotkey, setHotkey } from "./hotkeys.js";

export const hotkeysGrants = {
  "hotkeys:read": (_ctx, { say }) => ({
    list: () => hotkeyList().map((one) => ({ ...one, actionLabel: say({ key: one.actionLabel }) })),
    // Every key a binding may use, and which binding has it now.
    // The list is built once: building it resolves every app, and doing that
    // per key made each redraw of the hotkey manager take hundreds of ms.
    keys: () => {
      const list = hotkeyList();
      return HOTKEY_KEYS.map((key) => ({ key, usedBy: (list.find((one) => one.key === key) || {}).id || "" }));
    },
    actions: () => Object.entries(hotkeyActions()).map(([key, spec]) => ({ key, label: say({ key: spec.label }) })),
  }),
  "hotkeys:write": () => ({
    add: (binding) => addHotkey(binding),
    set: (id, patch) => setHotkey(id, patch),
    remove: (id) => removeHotkey(id),
  }),
};

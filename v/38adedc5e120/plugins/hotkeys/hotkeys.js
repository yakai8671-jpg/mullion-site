/* Hotkeys -- what its declarations (items/manager.json) cannot say.
 *
 * The keys are the shell's own: it keeps the bindings with the layout and
 * runs them whichever window has focus. This app holds nothing of its own --
 * the list is what hotkeys:read says now (`derived`), the way the file
 * manager's listing is what the disk says -- and every change goes through
 * hotkeys:write (`actions`).
 *
 * A binding is made in three steps: add a row, choose its key from the
 * dropdown, then click the thing on screen it should act on (the shell lays a
 * guide over every control the key can stand in for).
 */

// ---- the values the manager reads ------------------------------------------
export const derived = {
  "hotkeys.views": (_api, _item, { read, t }) => {
    const keys = read("keys") || [];
    const picking = read("picking") || "";
    // The rows are kept by their list as { id, value } (each named by its binding's id); so are these.
    return (read("rows") || []).map(({ value: binding }) => {
      // Waiting only while a pick of this page is up: a `picking` kept in the layout from a page that is
      // gone (reloaded mid-pick) waits for nothing.
      const active = picking === binding.id && picks.has(binding.id);
      const placed = Boolean(binding.app);
      const text = active ? t("hotkeys.target.picking") : binding.missing ? t("hotkeys.target.missing", { id: `${binding.appName} · ${binding.at}` }) : binding.offScreen ? t("hotkeys.target.offScreen", { app: binding.appName, at: binding.at }) : placed ? `${binding.actionLabel} · ${binding.appName} › ${binding.targetLabel}` : t("hotkeys.target.choose");
      const groups = GROUPS.map(([label, test]) => ({ label: t(label), options: keys.filter(one => test(one.key)).map(one => ({ value: one.key, label: one.usedBy && one.usedBy !== binding.id ? t("hotkeys.key.taken", { key: one.key }) : one.key })) })).filter(group => group.options.length);
      return { id: binding.id, value: { ...binding, groups, choicePlaceholder: t("hotkeys.key.choose"), targetText: text, targetIcon: placed ? binding.icon : "hand-index", targetTitle: placed ? t("hotkeys.target.title") : "", active, empty: !placed || binding.missing } };
    });
  },
};

// Values from outside every item, carried into the item's properties by its app (shell/sources).
export const sources = {
  // The bindings, each with the title its card shows: the key, and what it
  // acts on -- the app it is kept in first, since a key is an app's.
  "hotkeys.rows": (api, { t }) =>
    api.hotkeys.list().map((binding) => ({
      id: binding.id,
      value: {
        ...binding,
        title: [binding.key || t("hotkeys.key.none"), binding.app ? `${binding.appName} › ${binding.targetLabel}` : ""]
          .filter(Boolean)
          .join(" · "),
      },
    })),
  // Every key a binding may use, and which binding holds it now.
  "hotkeys.keys": (api) => api.hotkeys.keys(),
};

// ---- what it does ----------------------------------------------------------
// Waiting for the click on screen that says what a binding acts on. Which row
// is waiting is the item's `picking` while it lasts.
const picks = new Set(); // the rows whose pick is up on this page

async function pickTarget(api, id, write) {
  picks.add(id);
  write({ picking: id });
  try {
    const answer = await api.hotkeys.pick();
    // The row may have been removed while the guides were up.
    if (answer && api.hotkeys.list().some((one) => one.id === id)) {
      await api.hotkeys.set(id, { action: answer.action, target: answer.target });
    }
  } catch (error) {
    // A pick that fails is over too: the row is not left waiting for a click (`picking` is saved).
    write({ picking: "" });
    throw error;
  } finally {
    picks.delete(id);
  }
  return { picking: "" };
}

export const actions = {
  "hotkeys.add": {
    async run(_inputs, { api }) {
      api.hotkeys.add();
      return {};
    },
  },
  "hotkeys.remove": {
    async run({ id }, { api }) {
      api.hotkeys.remove(id);
      return {};
    },
  },
  // A key chosen: and, straight away, the next step for a key with nothing to
  // act on yet.
  "hotkeys.key": {
    async run({ id, key }, { api, write }) {
      api.hotkeys.set(id, { key });
      const binding = api.hotkeys.list().find((one) => one.id === id);
      if (key && binding && (!binding.app || binding.missing)) return pickTarget(api, id, write);
      return { picking: "" };
    },
  },
  "hotkeys.pick": {
    async run({ id }, { api, write }) {
      return pickTarget(api, id, write);
    },
  },
};

// ---- one binding's row: its key and what it acts on ---------------------------
const GROUPS = [
  ["hotkeys.group.single", (key) => /^[A-Z0-9]$/.test(key)],
  ["hotkeys.group.function", (key) => /^F\d+$/.test(key)],
  ["hotkeys.group.alt", (key) => /^Alt\+\d$/.test(key)],
  ["hotkeys.group.ctrlAltDigit", (key) => /^Ctrl\+Alt\+\d$/.test(key)],
  ["hotkeys.group.ctrlAltLetter", (key) => /^Ctrl\+Alt\+[A-Z]$/.test(key)],
];

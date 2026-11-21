/* The hooks of the shell's own value types that a declaration cannot say.
 * Moved from shell/builtins; docs/builtins-inventory.md. */

// What the types read of the apps when no item is at hand (the plugin's own grant).
let APPS = null;
export function initialize({ granted }) {
  APPS = granted("apps:read");
}

export const types = {
  // An app as a value: {type, name, icon, accent, autoSave, layout, props}, plus the
  // app's `id` when the value is one that exists -- carried by a grip from the app
  // list, that id is how the app editor knows which app it was handed rather than a
  // copy of one. A person's own apps are saved values of this type.
  app: ({ core }) => ({
    defaultValue: () => core.coerceApp({}),
    coerce: (value) => ({
      ...core.coerceApp(value),
      ...(value && typeof value.id === "string" && value.id ? { id: value.id } : {}),
    }),
    format: (value) => (value && value.name) || core.t("mu.vtype.app"),
  }),
  // A launch layout, saved: the app it is for (an item type) and the layout; said by the app's name.
  launchlayout: ({ core }) => ({
    format: (value) => {
      const type = value && value.app;
      return type && core.ITEM_TYPES[type] ? core.t(core.ITEM_TYPES[type].label) : core.t("mu.vtype.launchlayout");
    },
  }),
  // Home Editor: an app in a group, carried out as the app itself (its value is
  // worked out with the entry), put in order only among its own group's apps.
  "home.entry": {
    portRead: (one) => (one && one.value) || {},
    portGroup: (one) => one && one.group,
  },
  // An app by its id, chosen in the preset picker: every app there is, built-in
  // and your own -- none of them kept as a preset of this.
  homeapp: {
    offers: () => APPS.list().map((app) => ({ id: `app:${app.id}`, name: app.name, value: app.id })),
    format: (value) => (APPS.get(value) || {}).name || String(value || ""),
  },
};

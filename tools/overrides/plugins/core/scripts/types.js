/* The hooks of the shell's own value types that a declaration cannot say.
 * Moved from shell/builtins; docs/builtins-inventory.md. */

// What the types read of the apps when no item is at hand (the plugin's own grant).
let APPS = null;
export function initialize({ granted }) {
  APPS = granted("apps:read");
}

// The name of a kind of value: the type carried as it ("list:x" a list of x's, "text" a text). "" where none says.
export function kindName(core, kind) {
  const VT = core.VALUE_TYPES || {};
  const named = (def) => (def && def.label ? core.t(def.label) : "");
  if (typeof kind !== "string" || !kind) return "";
  // A property ID that says what it points at ("propertyid:list:number").
  if (kind.startsWith("propertyid:")) {
    const target = kindName(core, kind.slice("propertyid:".length));
    return target ? core.t("mu.vtype.propertyidOf", { name: target }) : named(VT.propertyid);
  }
  if (kind.startsWith("list:")) {
    const element = kindName(core, kind.slice("list:".length));
    return element ? core.t("mu.vtype.listOf", { name: element }) : named(VT.list);
  }
  if (kind === "text") return named(VT.string);
  // (A list's "picture" is an image, as a Variable Group's list:picture holds them.)
  if (kind === "picture" && VT.image) return named(VT.image);
  return named(VT[kind] && (!VT[kind].port || VT[kind].port === kind) ? VT[kind] : Object.values(VT).find((one) => one && one.port === kind));
}

export const types = {
  // A property ID: a property ({item, key}) and a place in it (`path`: the ids of elements and nodes, the names of
  // fields, as a port's address), with the item's type (`itemType`: an id given to another item later is not
  // followed) and the kind of the value there when it was made (`kind`: "list:picture" -- a variable's, what it
  // holds), which says its type where nothing can be followed. Null points at nothing. Said by what it points at
  // where an item can read that (the control); here, with no item at hand, by the type of the value there, the key
  // and the place.
  propertyid: ({ core }) => {
    const coerce = (value) => {
      if (!value || typeof value !== "object" || typeof value.item !== "string" || !value.item || typeof value.key !== "string" || !value.key) return null;
      const path = (Array.isArray(value.path) ? value.path : []).filter((step) => typeof step === "string" || (Number.isInteger(step) && step >= 0));
      return {
        item: value.item,
        key: value.key,
        path,
        ...(typeof value.itemType === "string" && value.itemType ? { itemType: value.itemType } : {}),
        ...(typeof value.kind === "string" && value.kind ? { kind: value.kind } : {}),
      };
    };
    return {
      defaultValue: () => null,
      coerce,
      format: (value) => {
        const one = coerce(value);
        if (!one) return core.t("mu.value.dash");
        return [kindName(core, one.kind), [one.key, ...one.path].join(" · ")].filter(Boolean).join(" · ");
      },
    };
  },
  // A colour: "#rrggbb", "#rrggbbaa" when it is not fully opaque (alpha 00 clear to ff solid), or "" for the
  // theme's own. Offered as its presets: white and black, then the colours an app could only be before (the
  // shell's tints). (Changed for the Pages site by tools/slim.mjs: alpha, and white and black in the place
  // of the theme's own.)
  color: ({ core }) => ({
    // A property's own `default` ("#ffffff" for a paper) is kept; else the theme's.
    defaultValue: (p) => (p && typeof p.default === "string" ? p.default : ""),
    coerce: (value) => {
      let s = typeof value === "string" ? value.trim().toLowerCase() : "";
      if (s && !s.startsWith("#")) s = `#${s}`;
      if (/^#[0-9a-f]{3,4}$/.test(s)) s = `#${[...s.slice(1)].map((c) => c + c).join("")}`;
      if (/^#[0-9a-f]{8}$/.test(s) && s.endsWith("ff")) s = s.slice(0, 7);
      return /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(s) ? s : "";
    },
    format: (value) => value || core.t("mu.tint.default"),
    offers: () => [
      { id: "tint:white", name: core.t("mu.tint.white"), value: "#ffffff" },
      { id: "tint:black", name: core.t("mu.tint.black"), value: "#000000" },
      ...core.TINTS.filter((one) => one.value).map((one) => ({ id: `tint:${one.key}`, name: core.t(`mu.tint.${one.key}`), value: one.value })),
    ],
  }),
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
    // Each built-in app as its type gives it, read only (no row of the library): loaded into that app it puts
    // the app back to its defaults (App settings). Carries the app's id, which is how it is told from the rest.
    offers: () =>
      (APPS ? APPS.list() : [])
        .filter((app) => app.builtin)
        .map((app) => {
          const value = APPS.defaultOf(app.id);
          return value ? { id: `default:${app.id}`, name: core.t("mu.app.defaultOf", { name: app.name }), value: { ...value, id: app.id } } : null;
        })
        .filter(Boolean),
  }),
  // A launch layout, saved: the app it is for (an item type) and the layout; said by the app's name.
  launchlayout: ({ core }) => ({
    format: (value) => {
      const type = value && value.app;
      return type && core.ITEM_TYPES[type] ? core.t(core.ITEM_TYPES[type].label) : core.t("mu.vtype.launchlayout");
    },
  }),
  // An item's values kept as a preset (the shell gives every item one, render/pickers.js): which item type it is
  // for, and its properties' values. Said and grouped by the item type's name, so the chooser opens on this item's.
  itempreset: ({ core }) => {
    const name = (value) => {
      const type = value && value.item;
      return type && core.ITEM_TYPES[type] ? core.t(core.ITEM_TYPES[type].label) : "";
    };
    return {
      format: (value) => name(value) || core.t("mu.vtype.itempreset"),
      groups: { of: name },
      // Chosen for an item: what it starts with when its app is reset, read only (no row of the library).
      offers: ({ itemId } = {}) => {
        const value = itemId ? core.itemDefaultPreset(itemId) : null;
        return value ? [{ id: `default:${value.item}`, name: core.t("mu.value.itemDefault"), value }] : [];
      },
    };
  },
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

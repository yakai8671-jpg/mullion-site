/* What the shell's own declared items read and do: the values they show
 * (`derived`, read when drawn with the item's own API) and the actions their
 * buttons run. Moved from shell/builtins; docs/builtins-inventory.md. */

// What of the shell the derived values read besides the item's API (plugins.js CORE_OPEN).
let CORE = null;
export function initialize({ core }) {
  CORE = core;
}

const dash = (t) => t("mu.value.dash");

const ICONS_SHOWN = 600;
const iconsFound = (read) => {
  const needle = String(read("search") || "").trim().toLowerCase();
  return (read("names") || []).filter((name) => !needle || name.includes(needle));
};
const joined = (list, t, empty = "mu.value.dash") => (list && list.length ? list.join(", ") : t(empty));
// A list a source or a derived value makes is kept as { id, value }: the id is what the source names each by
// (a type's name, a plugin's id), and the value is what it says of it. Read back, the values.
const keyed = (list, key) => list.map((one) => ({ id: String(one[key]), value: one }));
const isEntry = (one) => Boolean(one) && typeof one === "object" && typeof one.id === "string" && Object.hasOwn(one, "value") && Object.keys(one).every((k) => k === "id" || k === "value");
const valuesOf = (list) => (Array.isArray(list) ? list : []).map((one) => (isEntry(one) ? one.value : one));

// The developer tools, in the order they are most wanted: the shape of what
// exists, then what is alive, then the place to try a value. The overlay shows
// the same things on the screen itself, so it follows the list of what is alive.
const DEV_SCREENS = ["catalog", "pluginstatus", "propcatalog", "controlcatalog", "inventory", "overlay", "input"];

export const derived = {
  // Missing Item: what was parked when its type was not here (layout's validateItems).
  "core.missing.type": (_api, item) => (item.missing && item.missing.type) || "?",
  "core.missing.kept": (_api, item) =>
    keyed(
      Object.entries((item.missing && item.missing.props) || {}).map(([key, value]) => ({
        key,
        value: typeof value === "object" ? JSON.stringify(value) : String(value),
      })),
      "key"
    ),







  // Home: the apps, set out in the groups the Home Editor made, or -- as Home
  // comes -- in the default ones. An app in none of them (one that came after
  // the groups were made, or was left out) is still an app: it is shown after
  // them, so a new app is never nowhere to be found.
  "core.home.groups": (_api, _item, { t, read }) => {
    const needle = String(read("search") || "").trim().toLowerCase();
    const all = valuesOf(read("apps"));
    const known = new Map(all.map((app) => [app.id, app]));
    const found = (app) => !needle || app.name.toLowerCase().includes(needle) || app.type.toLowerCase().includes(needle);
    const groups = valuesOf(read("homeGroups"));
    const grouped = new Set(groups.flatMap((group) => group.apps || []));
    const leftOut = all.filter((app) => !grouped.has(app.id)).map((app) => app.id);
    const sections = leftOut.length ? [...groups, { id: "left-out", name: t("mu.home.leftOut"), apps: leftOut }] : groups;
    const shown = sections
      .map((group, index) => {
        const tiles = (group.apps || []).map((id) => known.get(id)).filter(Boolean).filter(found).map((app) => ({
          value: app.id,
          label: app.name,
          icon: app.icon || "window",
          // Its colour on the icon; the tile itself lit in it only while the app is open.
          tint: app.accent || "",
          lit: Boolean(app.running),
          title: t("mu.action.launchTitle", { type: app.name }),
        }));
        return {
          id: group.id || `group-${index}`,
          title: `${group.name || t("mu.home.unnamed")} (${tiles.length})`,
          empty: tiles.length === 0,
          apps: tiles,
        };
      })
      .filter((group) => !needle || !group.empty);
    return keyed(shown, "id");
  },
  // Presets: every type a value can be kept of. One that holds item ids would
  // only point back into this layout, so it says it is not storable and is
  // left out. Those with something saved come first: they are the ones being used.
  "core.presetlist.types": (_api, _item, { t, read }) => {
    const needle = String(read("search") || "").trim().toLowerCase();
    const counts = new Map((read("counts") || []).map((one) => [one.type, one.count]));
    const types = (read("valueTypes") || [])
      .filter((type) => !needle || type.label.toLowerCase().includes(needle) || type.name.toLowerCase().includes(needle))
      .sort((a, b) => (counts.get(b.name) || 0) - (counts.get(a.name) || 0) || a.label.localeCompare(b.label))
      .map((type) => {
        const n = counts.get(type.name) || 0;
        return { value: type.name, label: n ? `${type.label} (${n})` : type.label, icon: type.icon || CORE.ICONS.preset, title: `${type.name} · ${t("mu.value.entries", { n })}` };
      });
    return keyed(types, "value");
  },

  // Icon picker: every icon there is, narrowed by the search; drawn at most
  // SHOWN at once -- the whole set is two thousand tiles, and a search
  // narrows it to what is wanted far sooner than scrolling would.
  "core.icons.shown": (_api, _item, { read }) => iconsFound(read).slice(0, ICONS_SHOWN).map((name) => ({ id: name, value: { value: name, label: name, icon: name, title: name } })),
  "core.icons.more": (_api, _item, { read }) => Math.max(0, iconsFound(read).length - ICONS_SHOWN),
  "core.icons.hasMore": (_api, _item, { read }) => iconsFound(read).length > ICONS_SHOWN,
  "core.icons.current": (api) => {
    const target = api.grant.target();
    return target && typeof target.value === "string" ? target.value : "";
  },

  // Bay slot: what the bay it stands in is called, and its active sash.
  "core.bayslot.title": (api, item, { t }) => {
    const bay = api.bays.get(item.props.bay);
    const sash = bay && bay.sashes.find((one) => one.active);
    return bay ? t("mu.bay.slotAt", { bay: bay.name, sash: sash ? sash.name : "—" }) : t("mu.item.bayslot");
  },
};

// Values from outside every item, carried into the item's properties by its app (shell/sources).
export const sources = {
  // Icon picker: every icon there is.
  "core.icons.names": () => CORE.iconNames(),
  // Presets: the value types a value can be kept of, and how many are kept of each.
  "core.presetlist.valuetypes": (api) =>
    api.props.types().filter((type) => type.storable).map((type) => ({ name: type.name, label: type.label, icon: type.icon || "" })),
  "core.presetlist.counts": (api) => api.store.types().map((one) => ({ type: one.type, count: one.count })),
  // Home: every app there is, and whether it is open now.
  "core.home.apps": (api) => {
    const running = new Set(api.apps.running());
    return keyed(api.apps.list().map((app) => ({ id: app.id, name: app.name, type: app.type, icon: app.icon || "", accent: app.accent || "", running: running.has(app.id) })), "id");
  },
  // Home: the groups the Home Editor made, or the ones Home comes with.
  "core.home.groups": (api) => keyed(api.apps.homeGroups() || api.apps.defaultHomeGroups(), "id"),
  // Item Catalog: every item type, one card each.
  "core.catalog.types": (api, { t }) =>
    keyed(api.items.types().map((type) => ({
      name: type.name,
      label: type.label,
      icon: type.icon || "box-seam",
      source: type.source,
      standalone: Boolean(type.standalone),
      standaloneText: t(type.standalone ? "mu.value.yes" : "mu.value.no"),
      properties: type.properties.map((prop) => `${prop.key}: ${prop.type}`).join(", ") || dash(t),
      permissions: joined(type.permissions, t, "mu.value.none"),
      hooks: joined(type.hooks, t),
    })), "name"),
  // Property Catalog: every value type a person can meet (not the old list shapes).
  "core.propcatalog.types": (api, { t }) =>
    keyed(api.props
      .types()
      .filter((type) => !type.legacy)
      .map((type) => ({
        name: type.name,
        label: type.label,
        source: type.source,
        params: joined(type.params, t),
        control: type.defaultControl || dash(t),
        controls: joined(type.controls, t),
        sampleParams:
          Object.entries(type.sample || {})
            .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
            .join(", ") || dash(t),
        sampleValue: type.sampleText,
        usedBy: joined(type.usedBy, t, "mu.value.nothingYet"),
      })), "name"),
  // Plugin Status: every plugin installed, and whether it loaded.
  "core.plugins": (api, { t }) =>
    keyed(api.plugins.list().map((plugin) => {
      const status =
        plugin.status === "loaded" ? t("mu.value.pluginLoaded")
        : plugin.status === "disabled" ? t("mu.value.pluginDisabled")
        : plugin.status === "unavailable" ? t("mu.value.pluginUnavailable")
        : plugin.status;
      // One that never loaded cannot be switched; nor can the shell's own (core).
      const switchable = !plugin.core && !["invalid", "unmet", "failed"].includes(plugin.status);
      return {
        id: plugin.id,
        title: `${plugin.name} ${plugin.version}`.trim(),
        name: plugin.name,
        status,
        error: plugin.error || "",
        hasError: Boolean(plugin.error),
        requires: joined(plugin.requires, t),
        requiredBy: joined(plugin.requiredBy, t),
        permissions: joined(plugin.permissions, t),
        enabled: plugin.enabled,
        switchable,
        // The switch's verb (its name and icon are the shell's).
        switchVerb: plugin.enabled ? "disable" : "enable",
        switchTitle: t(plugin.enabled ? "mu.plugin.offHint" : "mu.plugin.onHint"),
        icon: plugin.enabled ? "plug" : "plug-fill",
      };
    }), "id"),
  // Developer Tools: the screens there are (a plugin may be off).
  "core.devtools.screens": (api) => {
    const types = new Map(api.items.types().map((type) => [type.name, type]));
    return DEV_SCREENS.filter((type) => types.has(type)).map((type) => ({ id: type, value: { value: type, label: types.get(type).label, icon: types.get(type).icon || "tools", title: type } }));
  },
  // Item Inventory: every live item, what it is, where it is shown and what it holds.
  "core.inventory.items": (api, { t }) =>
    keyed(api.items.list().map((entry) => ({
      id: entry.id,
      type: entry.type,
      windows: entry.windows.join(", ") || t("mu.value.unused"),
      shown: entry.windows.length > 0,
      // What an item holds, as one line: the properties with something in them.
      // A row each drew a thousand rows for a layout of a few dozen items, and
      // that was seconds; one line is what is looked for in a list anyway.
      values:
        entry.properties
          // What it holds: a value worked out when drawn (a catalog's list) is not held.
          .filter((desc) => typeof desc.params.read !== "function")
          .map((desc) => [desc.key, String(CORE.formatValue(desc) ?? "")])
          .filter(([, text]) => text && text !== "—")
          .map(([key, text]) => `${key}: ${text.length > 40 ? `${text.slice(0, 40)}…` : text}`)
          .join(", ") || dash(t),
    })), "id"),
  // Operation history, newest first. What it shows is the history itself: its
  // own edits are left out of it.
  "core.history.entries": (api, { t }) => {
    const { entries } = api.history.state();
    const named = (name, id) => [name, id].filter(Boolean).join(" · ");
    const all = (entry, take) => (entry.targets || []).map(take).filter(Boolean).join(", ");
    return keyed(entries
      .slice()
      .reverse()
      .map((entry) => {
        const def = CORE.ITEM_TYPES[entry.type];
        const spec = def?.properties?.[entry.key];
        const one = {
          id: String(entry.id),
          label: t(`mu.history.${entry.kind}`, { name: def ? t(def.label) : entry.type || "", key: spec ? t(spec.label || entry.key) : entry.key || "" }),
          time: new Date(entry.time).toLocaleTimeString(),
          state: t(entry.current ? "mu.history.current" : entry.future ? "mu.history.future" : "mu.history.done"),
          current: Boolean(entry.current),
          window: all(entry, (target) => target.windowId && named(target.windowName, target.windowId)),
          app: all(entry, (target) => target.appId && named(target.appName, target.appId)),
          item: all(entry, (target) => target.itemId && named(target.itemName, target.itemId)),
          property: all(entry, (target) => target.propertyKey && named(target.propertyName, target.propertyKey)),
          control: all(entry, (target) => (target.controlName || target.controlType) && named(target.controlName, target.controlType)),
        };
        for (const key of ["window", "app", "item", "property", "control"]) one[`has${key[0].toUpperCase()}${key.slice(1)}`] = Boolean(one[key]);
        return one;
      }), "id");
  },
};

export const actions = {
  // Item Catalog: open a type on its own, as an app not yet kept.
  "core.catalog.open": {
    async run({ name }, { api }) {
      api.layout.startAlone(name);
      return {};
    },
  },
  // Item Catalog: put a new item of the type in this window.
  "core.catalog.apply": {
    async run({ name }, { api }) {
      api.window.setItem(api.items.create(name));
      return {};
    },
  },
  // Item Inventory: bring forward the window that shows an item.
  "core.reveal": {
    async run({ id }, { api }) {
      api.layout.reveal(id);
      return {};
    },
  },
  // Operation history: make an entry the current state.
  "core.history.restore": {
    async run({ id }, { api }) {
      api.history.restore(Number.isNaN(Number(id)) ? id : Number(id));
      return {};
    },
  },
  // A screen of the shell's own, one step along this window's path; `prop`
  // and `value`, when given, are one property it opens with (the chooser on
  // a value type, the control catalog on one).
  "core.screen": {
    async run({ type, prop, value }, { api }) {
      api.window.openScreen(type, prop ? { [prop]: value } : {});
      return {};
    },
  },
  // Home: an app opened as itself, where a guide is clicked.
  "core.launch": {
    async run({ id }, { api }) {
      api.layout.startApp(id);
      return {};
    },
  },
  // Icon picker: the icon chosen is written through the grant, and the picker steps back.
  "core.icon.take": {
    async run({ name }, { api }) {
      if (api.grant.set(name)) api.window.back();
      return {};
    },
  },
  // Plugin Status: switch a plugin on or off for this profile. Others that have to
  // change with it are named, and the person cancels or does them all together; the
  // plugins are loaded once, so the page is read again to take it up.
  "core.plugins.switch": {
    async run({ id, name, enabled }, { api, confirm, status }) {
      const enable = !enabled;
      const ask = (together) => api.plugins.setEnabled(id, enable, together);
      try {
        await ask(false);
      } catch (error) {
        if (!error.conflict) {
          status(String((error && error.message) || error));
          return {};
        }
        const others = error.conflict.others.map((one) => one.name).join(", ");
        const dependents = error.conflict.needs === "dependents";
        const ok = await confirm(dependents ? "mu.plugin.offBody" : "mu.plugin.onBody", { name, others }, {
          title: dependents ? "mu.plugin.offTitle" : "mu.plugin.onTitle",
          danger: dependents,
        });
        if (!ok) return {};
        try {
          await ask(true);
        } catch (again) {
          status(String((again && again.message) || again));
          return {};
        }
      }
      window.location.reload();
      return {};
    },
  },
};

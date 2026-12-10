/* apps: moved out of core.js (docs/wiki/migration.md). */
import { APPS, BAY_SLIDES, DEFAULT_ITEM_TYPE, ITEM_TYPES, MAX_NESTING, ROOT_DEFAULT_ITEM, ROOT_ID, SKINS, addBayRecord, allBays, allLinks, bayName, bayRecord, sashName, bindProperty, canLink, canShare, commit, setShareReach, contentNode, createGroupNode, createItem, createWindowNode, currentItemId, defaultFor, deleteValue, derivesFrom, dropLinksAmong, eachGroup, eachLeaf, eachStashedGroup, eachStashedLeaf, findLeaf, getItem, groupContent, groupOf, isContainer, isPlainObject, isSlotLeaf, isStandalone, knownType, layoutRoot, leafIds, newWindowId, nextBayId, nextNumber, oneWindowLayout, placeLink, portAddress, registerLayoutHook, registerPart, removeWindow, saveValue, savedOfType, savedValue, screensOf, singleLayout, slotOnly, t, takeContent, settings, languages } from "./deps.js";
import { LAUNCH_KEY, captureFrameLayout, launchNode, launchSpecValid, toArrangement } from "./launch.js";
import { AUTO_LAYOUT_KEY, linkSlotsOf, linkedIds } from "./links.js";

// What apps asks of others (their slots, filled by render and boot):
//   coerceHotkeys(value)  -- an app value's hotkeys made whole (hotkeys)
//   workingFrame()        -- the app frame being worked in, by the focus (frames)
//   ready()               -- whether a layout has been adopted yet (operations)
// and what it says: { redraw: "all" | "items" } after an app, its
// links or a setting changed, { settings } after app settings were written
// (the language may have changed), as its event "change".
const appsHooks = {
  coerceHotkeys: (value) => value,
  workingFrame: () => null,
  ready: () => false,
};


let appsChanged = () => {};
// For the other files of apps (launch.js, links.js): appsChanged is set when apps connects.
const announceAppsChange = (change) => appsChanged(change);
export function connectEvents(emit) {
  appsChanged = (change) => emit("change", change);
}

// Settings that belong to the whole shell rather than to one item:
// they live in the server-side profile (/api/settings), so they are shared
// by every tab and survive a restart. Everything reachable through the
// app:* permissions is declared here -- an item cannot touch a profile key
// that is not in this table.
const THEMES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "solarized", label: "Solarized" },
  { value: "nord", label: "Nord" },
  { value: "prompt", label: "Prompt Violet" },
];

const APP_SETTINGS = {
  theme: {
    label: "mu.prop.theme",
    type: "enum",
    default: "dark",
    // One per palette in the stylesheets.
    options: () => THEMES,
  },
  skin: {
    label: "mu.prop.skin",
    type: "enum",
    default: "prompt",
    // Shape and density, independent of the palette above: any skin works
    // with any theme, because one sets colours and the other does not.
    options: () =>
      Object.values(SKINS).map((skin) => ({ value: skin.name, label: t(skin.label) })),
  },
  language: {
    label: "mu.prop.language",
    type: "enum",
    default: "en",
    // One source for the list: i18n.js, whose labels are endonyms and so
    // are the same in every language.
    options: () => languages(),
  },
  // Where the servers a workflow runs on are. The relay reads these from the
  // profile rather than taking a destination from whoever asks.
  // `shownIn`: edited in that app (Connected Software, by each program's card),
  // not among Mullion Settings' rows.
  comfyuiUrl: {
    label: "mu.prop.comfyuiUrl",
    shownIn: "services",
    type: "string",
    default: "http://127.0.0.1:8188",
  },
  ollamaUrl: {
    label: "mu.prop.ollamaUrl",
    shownIn: "services",
    type: "string",
    default: "http://127.0.0.1:11434",
  },
  // The voice engines (plugins/speech), relayed the same way.
  voicevoxUrl: {
    label: "mu.prop.voicevoxUrl",
    shownIn: "services",
    type: "string",
    default: "http://127.0.0.1:50021",
  },
  irodoriUrl: {
    label: "mu.prop.irodoriUrl",
    shownIn: "services",
    type: "string",
    default: "http://127.0.0.1:8081",
  },
  koboldcppUrl: {
    label: "mu.prop.koboldcppUrl",
    shownIn: "services",
    type: "string",
    default: "http://127.0.0.1:5001",
  },
  // How long folding, opening and sliding a bay's sash take; 0 is none.
  motionMs: {
    label: "mu.prop.motionMs",
    type: "number",
    default: 200,
    min: 0,
    max: 2000,
  },
  // The run history (plugins/workflow keeps it; whether and how much is the shell's to say).
  historyEnabled: {
    label: "mu.prop.historyEnabled",
    type: "boolean",
    default: true,
  },
  historyMax: {
    label: "mu.prop.historyMax",
    type: "number",
    default: 500,
    min: 1,
    max: 5000,
    step: 1,
  },
};

// The layout's tree. The items are the items module's (allItems).





// The layout's own: a window's path, a frame's screens, and an app's frame,
// which holds the app whether or not its dashboard is one of the windows on
// screen (closing the dashboard is not closing the app).

// For a window landing beside `id`: what the nearest group around it asks.
function defaultItemFor(id) {
  let group = groupOf(id);
  for (let depth = 0; group && depth <= MAX_NESTING; depth += 1) {
    if (knownType(group.defaultItem)) return group.defaultItem;
    group = groupOf(group.id);
  }
  return knownType(ROOT_DEFAULT_ITEM) || DEFAULT_ITEM_TYPE;
}

// For a window landing inside `group` itself.
function defaultItemIn(group) {
  return knownType(group.defaultItem) || defaultItemFor(group.id);
}

// A group launched as an app is that app -- not that kind of app, that one.
// `appItem` is the instance it was launched for, so a window split off
// inside it shows the same dashboard rather than minting a second app with
// an id of its own and none of the first one's windows. Answered only while
// the instance is still there and still the type the group asks for.
function appItemOf(group) {
  if (!group || !group.appItem) return null;
  const item = getItem(group.appItem);
  return item && item.type === knownType(group.defaultItem) ? item.id : null;
}

// The group whose default decides a new window beside `id`.
function decidingGroupFor(id) {
  let group = groupOf(id);
  for (let depth = 0; group && depth <= MAX_NESTING; depth += 1) {
    if (knownType(group.defaultItem)) return group;
    group = groupOf(group.id);
  }
  return null;
}

// A new window's leaf, for a default taken from `group`: the app's own
// instance when the group is an app, a fresh item of the type otherwise.
function defaultLeafFrom(group, type) {
  const own = group && group.defaultItem === type ? appItemOf(group) : null;
  return own ? { type: "leaf", id: newWindowId(), path: [own] } : createWindowNode(null, type);
}

// A new window beside `id`, or inside the group `id` names.
function defaultLeafBeside(id) {
  return defaultLeafFrom(decidingGroupFor(id), defaultItemFor(id));
}

function defaultLeafIn(group) {
  return knownType(group.defaultItem) ? defaultLeafFrom(group, group.defaultItem) : defaultLeafBeside(group.id);
}

// null clears it, and the group goes back to deferring outward. A name no
// type answers to is refused rather than stored: a stale one read from a
// file is kept (its plugin may come back), but nobody should be able to
// choose one.
function setGroupDefault(groupId, type) {
  const group = findLeaf(groupId);
  if (!group || group.type !== "group") return false;
  if (type === null || type === undefined || type === "") delete group.defaultItem;
  else if (knownType(type)) group.defaultItem = type;
  else throw new Error(`unknown item type: ${type}`);
  commit();
  return true;
}



// ---- launching ----------------------------------------------------------
// Opening a type on its own -- from a dashboard, a split, the API -- gives
// one window, unless its app says it arrives as more than that. An app is a
// preset of windows and an item, so it is registered apart from the type
// (`registerApp`, registry.js); its `layout` is a content spec for a group,
// where "self" is the instance being opened and { owned: key } is the item it
// holds in that property:
//
//   registerApp("t2i.app", {
//     layout: { dir: "row", ratio: 0.6, children: [{ owned: "preview" }, "self"] },
//     defaultItem: "t2i.app",
//   })
//
// Owned rather than made alongside, so the pieces are one instance's --
// the preview is *that* runner's preview, and goes when it goes.
//
// `props` are values for the new instance's own properties, set through
// the property's accessor so they are coerced as any edit would be. That is
// how a shortcut opens a tool already loaded -- a runner with a template in
// it -- rather than opening it empty and leaving the loading to the person.
// ---- settings that belong to a type, not an instance ---------------------
// Some of what an app is set to is about the app rather than the window it
// is in -- its colour, how much history it keeps. An instance is made fresh
// every time the app is opened, so kept on the instance those would be gone
// the moment the app was closed. They are kept in the profile instead, per
// type, and a property reads them through `read`/`write` like any other
// property that lives elsewhere.
//
// Flat values per type, so the profile's key-by-key merge is exactly right:
// setting one leaves the others alone.
const TYPE_SETTINGS_KEY = "typeSettings";

function typeSettingValue(type, key, fallback) {
  const all = settings.get(TYPE_SETTINGS_KEY, {}) || {};
  const mine = all[type];
  return mine && Object.prototype.hasOwnProperty.call(mine, key) ? mine[key] : fallback;
}

function setTypeSetting(type, key, value) {
  if (!ITEM_TYPES[type]) throw new Error(`unknown item type: ${type}`);
  // Into the cache first, so the redraw that follows this write already
  // reads the new value instead of waiting for the server to answer.
  const cache = settings.cache;
  cache[TYPE_SETTINGS_KEY] = { ...(cache[TYPE_SETTINGS_KEY] || {}) };
  cache[TYPE_SETTINGS_KEY][type] = { ...(cache[TYPE_SETTINGS_KEY][type] || {}), [key]: value };
  return settings.update({ [TYPE_SETTINGS_KEY]: { [type]: { [key]: value } } })
    .then(() => appsChanged({ redraw: "items" }))
    .catch((error) => console.error("[mullion] setting was not saved:", error.message || error));
}

// What a type offers to be set, per type: specs in the property
// vocabulary, under `settings` in the type's definition, kept through the
// two functions above. A window's settings draw them for the item in the
// window and for every item that owns it, and the type reads them back with
// typeSettingValue(). Every app has one more, given by the shell: the colour
// its windows wear (see tintOf).
//
// The colours, picked to read as an accent on both themes and to carry white
// text when a button is filled with them. Empty is the theme's own accent.
const TINTS = [
  { value: "", key: "default" },
  { value: "#3b82f6", key: "blue" },
  { value: "#0d9488", key: "teal" },
  { value: "#16a34a", key: "green" },
  { value: "#d97706", key: "amber" },
  { value: "#ea580c", key: "orange" },
  { value: "#dc2626", key: "red" },
  { value: "#db2777", key: "pink" },
  { value: "#7c3aed", key: "purple" },
];

const ACCENT_KEY = "accent";

function typeSettingsOf(type) {
  const def = ITEM_TYPES[type];
  if (!def) return {};
  // The colour an app wears is the app's now (see apps), not the type's.
  return { ...(def.settings || {}) };
}

// ---- app-wide settings -----------------------------------------------
function appSettingSpec(key) {
  const spec = APP_SETTINGS[key];
  if (!spec) throw new Error(`unknown app setting: ${key}`);
  return spec;
}

// The enum choices for an app setting. properties.js has a general version
// of this, but core must not import it: properties.js imports core, and one
// small resolver is cheaper than a cycle.
function appSettingOptions(spec) {
  const raw = typeof spec.options === "function" ? spec.options() : spec.options || [];
  return raw.map((option) =>
    typeof option === "object" ? option : { value: option, label: String(option) }
  );
}

function appSettingValue(key) {
  const spec = appSettingSpec(key);
  const value = settings.get(key, spec.default);
  // A profile outlives the things it names: a skin gets renamed, a plugin
  // that brought one is uninstalled. Fall back rather than hand out a value
  // nothing can render -- the same rule pickedType() applies to item types.
  if (spec.type === "enum" && !appSettingOptions(spec).some((o) => o.value === value)) {
    return spec.default;
  }
  return value;
}

function setAppSetting(key, value) {
  const spec = appSettingSpec(key);
  if (spec.type === "enum" && !appSettingOptions(spec).some((option) => option.value === value)) {
    throw new Error(`${key} cannot be "${value}"`);
  }
  // The profile is the source of truth, so apply and redraw once the write
  // has landed rather than guessing. settings pushes the change to every
  // other open tab too (see the mullion-settings-changed listener below).
  settings.update({ [key]: value })
    .then(() => appsChanged({ settings: true }))
    .catch(() => {});
}

// Whether a link slot takes an item of this type: `itemType` is a name, a
// list of names, or a function of a type name.
function linkFits(spec, type) {
  return typeof spec.itemType === "function" ? Boolean(spec.itemType(type)) : [].concat(spec.itemType).includes(type);
}


// Whether `holderId` has `targetId` linked in (see the app links below). An item
// may drive what it is linked to -- a chain runs the apps it was given -- which is
// wider than its own only in that direction: the linked app gets no say over the
// chain.
function linksInto(holderId, targetId) {
  const holder = getItem(holderId);
  if (!holder || !targetId) return false;
  for (const [key, spec] of linkSlotsOf(holder)) {
    if (linkedIds(holder, key, spec).some((id) => id === targetId && getItem(id))) return true;
  }
  return false;
}

// ---- apps -------------------------------------------------------------
// An app is a value: what a launcher offers and what a frame on screen is
// an instance of. Its name and icon, the colour its windows wear, where its
// windows go (a launch layout, links included), whether that is kept from
// the frame as it is moved about, and the values its main item starts with.
//
//   {type, name, icon, accent, autoSave, layout, props, hotkeys}
//
// `type` is the item type of the app's main item ("self" in the layout).
//
// Two kinds, one shape. Built-in apps are the item types of kind "app" --
// core's and every plugin's -- read from the type every time, so a plugin
// that changes its default layout reaches everyone; what a person changes
// in one is kept beside it as an override in the profile ("appOverrides",
// JSON text per app), and taking that away is "back to the default". A
// person's own apps are saved values of type "app" in the library (id
// "u<library id>"), made from another app or from a window, and fixed from
// then on: they do not follow the app they were made from.
//
// On screen an app is a frame -- a group, or the one window of an app that
// opens as one -- carrying `app: <id>`. Its name, icon and colour are read
// from the app whenever the frames are drawn, so a change to them shows at
// once; its layout is where the windows of the next one opened go.
const APP_TYPE = "app";

const APP_OVERRIDES_KEY = "appOverrides";

const USER_APP_ID = /^u(\d+)$/;

const APP_KEYS = ["type", "name", "icon", "accent", "autoSave", "excludeHistory", "layout", "props", "hotkeys"];
// What of a built-in app can be changed: its colour and where its windows
// go (and its hotkeys, kept with it). Its name, icon and starting values
// are its type's.
const BUILTIN_APP_KEYS = ["accent", "autoSave", "excludeHistory", "layout", "hotkeys"];

const copyValue = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function coerceApp(value) {
  const v = isPlainObject(value) ? value : {};
  return {
    type: typeof v.type === "string" ? v.type : "",
    name: typeof v.name === "string" ? v.name : "",
    icon: typeof v.icon === "string" ? v.icon : "",
    accent: typeof v.accent === "string" ? v.accent : "",
    autoSave: v.autoSave !== false,
    excludeHistory: typeof v.excludeHistory === "boolean" ? v.excludeHistory : Boolean(APPS[v.type]?.excludeHistory),
    layout: launchSpecValid(v.layout) ? v.layout : "self",
    props: isPlainObject(v.props) ? v.props : {},
    hotkeys: appsHooks.coerceHotkeys(v.hotkeys),
  };
}

// A built-in app is a type that can be opened on its own (`standalone`): its
// id is the type's, and what it opens with is the type's `launch`. A type
// that opens as a group is not also offered as its window alone -- that is
// opened from the Item Catalog, as an app that has not been kept.

// A built-in app as its type says it is.
function builtinApp(id) {
  const def = ITEM_TYPES[id];
  const reg = APPS[id];
  if (!reg || !isStandalone(def)) return null;
  return {
    type: id,
    name: t(reg.name || def.label),
    icon: reg.icon || def.icon || "window",
    accent: "",
    autoSave: true,
    excludeHistory: Boolean(reg.excludeHistory),
    layout: reg.layout ? reg.layout : "self",
    props: reg.props || {},
    hotkeys: [],
  };
}

// What the profile said about a type before apps were values -- its chosen
// launch layout, its colour, whether its layout was kept -- read as the
// override it now is, until one is written.
function legacyOverride(type) {
  const out = {};
  const all = settings.get(LAUNCH_KEY, {}) || {};
  if (typeof all[type] === "string" && all[type]) {
    try {
      const spec = JSON.parse(all[type]);
      if (launchSpecValid(spec)) out.layout = spec;
    } catch {
      /* not a layout any more */
    }
  }
  const accent = typeSettingValue(type, ACCENT_KEY, "");
  if (typeof accent === "string" && accent) out.accent = accent;
  if (typeSettingValue(type, AUTO_LAYOUT_KEY, true) === false) out.autoSave = false;
  return Object.keys(out).length ? out : null;
}

function appOverride(id) {
  const all = settings.get(APP_OVERRIDES_KEY, {}) || {};
  if (typeof all[id] !== "string") return legacyOverride(id);
  if (!all[id]) return null;
  try {
    const value = JSON.parse(all[id]);
    if (!isPlainObject(value)) return null;
    const kept = Object.fromEntries(Object.entries(value).filter(([key]) => BUILTIN_APP_KEYS.includes(key)));
    return Object.keys(kept).length ? kept : null;
  } catch {
    return null;
  }
}

// An app by its id, resolved: {...the value, id, builtin, overridden}.
function appDef(id) {
  if (typeof id !== "string" || !id) return null;
  if (EMBEDDED_ID.test(id)) {
    const entry = embedded.get(id);
    if (!entry) return null;
    const value = coerceApp(entry.value);
    // Called by the name it was given, else by where it is (embeddedAddress); the name its value
    // holds is `ownName` (empty: none given).
    return { ...value, name: value.name || embeddedAddress(id), ownName: value.name, id, builtin: false, overridden: false, embedded: true, keepKey: entry.keepKey || null, oneWindow: oneWindowLayout(value.layout) };
  }
  const user = USER_APP_ID.exec(id);
  if (user) {
    const saved = savedValue(Number(user[1]));
    if (!saved || saved.type !== APP_TYPE) return null;
    const value = coerceApp(saved.value);
    return { ...value, name: saved.name || value.name, id, builtin: false, overridden: false, oneWindow: oneWindowLayout(value.layout) };
  }
  const base = builtinApp(id);
  if (!base) return null;
  const over = appOverride(id);
  const value = over ? coerceApp({ ...base, ...over, type: base.type }) : base;
  return {
    ...value,
    id,
    builtin: true,
    overridden: Boolean(over),
    layoutChanged: Boolean(over && "layout" in over),
    oneWindow: oneWindowLayout(value.layout),
  };
}

// ---- apps inside an app --------------------------------------------------
// An app inside another is part of it: not a link to an app kept elsewhere
// but a value of its own, kept on screen under an id of its own ("@3", in the
// layout file's part "embeddedApps") and, when the app around it is saved,
// written into that app's layout as it is ({app: {...value}, tag}). Its
// settings are edited the way any app's are, and change only it. An app put
// into an app (by hand, or launched there from an id) is taken in as a copy:
// the app it came from stays as it was.
const EMBEDDED_ID = /^@\d+$/;
let embedded = new Map(); // id -> { value, keepKey }

function isEmbedded(id) {
  return typeof id === "string" && EMBEDDED_ID.test(id);
}

// An app's own value (no id, no facts about where it is kept; an app inside
// an app's own name, not the address it is called by).
function appValueOf(def) {
  const value = Object.fromEntries(APP_KEYS.filter((key) => def[key] !== undefined).map((key) => [key, copyValue(def[key])]));
  if (def.embedded) value.name = def.ownName || "";
  return value;
}

// What an app inside an app is called: where it is, from the app round it
// down -- "Image Generation・Bay 2・Sash 1・App 1". The apps inside one app
// (or one sash of a bay) are numbered in the order they stand.
function embeddedAddress(id) {
  const say = (message) => (typeof message === "string" ? message : message && message.key ? t(message.key, message.args) : "");
  const known = (app) => (isEmbedded(app) ? embedded.has(app) : Boolean(app && appDef(app)));
  let found = null;
  const walk = (node, parts, counter) => {
    if (!node || found) return;
    let here = parts;
    let count = counter;
    if (node.app && known(node.app)) {
      if (isEmbedded(node.app)) {
        counter.n += 1;
        here = [...parts, t("mu.app.innerN", { n: counter.n })];
        if (node.app === id) {
          found = here;
          return;
        }
      } else here = [appDef(node.app).name];
      count = { n: 0 };
    }
    if (node.bay && bayRecord(node.bay)) {
      const record = bayRecord(node.bay);
      // A bay that is not the app's own frame is a step of its own.
      const base = node.app && known(node.app) ? here : [...here, say(bayName(record))];
      record.sashes.forEach((sash) => {
        const content = sash.id === record.active ? groupContent(node) : sash.content;
        walk(content, [...base, say(sashName(sash))], { n: 0 });
      });
      return;
    }
    if (isContainer(node)) node.children.forEach((child) => walk(child, here, count));
  };
  walk(layoutRoot(), [], { n: 0 });
  return (found || [t("mu.app.innerN", { n: 1 })]).filter(Boolean).join(t("mu.app.addressJoin"));
}

// A copy of another app, taken into an app: under the name it had (one
// left without a name is called by where it is).
function embedCopy(def, keepKey = null) {
  return embedApp(appValueOf(def), keepKey);
}

// `keepKey`: what the values it is closed with are kept under -- the app
// around it and its tag there ("u12/b1"); null: they are not kept.
function embedApp(value, keepKey = null) {
  let n = 1;
  while (embedded.has(`@${n}`)) n += 1;
  const id = `@${n}`;
  embedded.set(id, { value: coerceApp(value), keepKey: keepKey || null });
  return id;
}

// The app frames around a node, itself left out: the nearest one.
function appFrameAround(node) {
  for (let up = node ? groupOf(node.id) : null; up; up = groupOf(up.id)) {
    if (up.app && appDef(up.app)) return up;
  }
  return null;
}

// What the values of an app's frame are kept under when it closes: the app's
// id, or for an app inside one, the outer app's id and the tags on the way
// in ("u12/b1/b2"). null when a tag is missing on the way.
function keepKeyOf(node) {
  const names = [];
  for (let at = node; at; at = appFrameAround(at)) {
    if (!isEmbedded(at.app)) return names.length ? [at.app, ...names].join("/") : at.app;
    if (!at.tag) return null;
    names.unshift(at.tag);
  }
  return null;
}

// Every app frame inside another that still names an app kept elsewhere
// (a layout from before apps inside apps were part of them): taken in.
function embedInnerApps() {
  const take = (node, inApp) => {
    if (!node) return;
    const def = node.app && appDef(node.app);
    if (def && inApp && !def.embedded) {
      node.app = embedCopy(def);
      embedded.get(node.app).keepKey = keepKeyOf(node);
    }
    if (isContainer(node)) node.children.forEach((child) => take(child, inApp || Boolean(def)));
  };
  take(layoutRoot(), false);
  for (const record of allBays()) {
    const frame = eachBayFrame(record.id);
    const inApp = Boolean(frame && (frame.app ? appDef(frame.app) : appFrameAround(frame)));
    for (const sash of record.sashes) take(sash.content, inApp);
  }
}

function eachBayFrame(bayId) {
  let found = null;
  eachGroup(layoutRoot(), (group) => {
    if (!found && group.bay === bayId) found = group;
  });
  return found;
}

// The apps inside apps on screen (a sash kept aside included), as appDef has them.
function embeddedApps() {
  return [...runningApps()].filter(isEmbedded).map(appDef).filter(Boolean);
}

// A window or group inside an app made an app of its own: part of that app.
function embedAt(node, value, host) {
  const id = embedApp({ ...value, name: typeof value.name === "string" ? value.name : "" }, null);
  node.app = id;
  if (node.type === "group" && !node.appItem) {
    const main = captureMain(node);
    if (main && main.type === value.type) Object.assign(node, { appItem: main.id, defaultItem: main.type });
  }
  if (!node.tag) node.tag = freeTag(host, "b");
  commit();
  appsChanged({ redraw: "all" });
  return id;
}

// apps: its part of a layout file, and what it does when something is put into an app.
function registerWithOthers() {
  // A property ID is followed only to an item connected to the one holding it (shares, through a property ID).
  setShareReach(linksInto);
  registerPart("embeddedApps", {
    save: () => {
      const used = runningApps();
      return Object.fromEntries(
        [...embedded].filter(([id]) => used.has(id)).map(([id, entry]) => [id, { value: copyValue(entry.value), named: true, ...(entry.keepKey ? { keepKey: entry.keepKey } : {}) }])
      );
    },
    // Read into what is kept, not over it: the operation history leaves this part out (a change to
    // an app is not undone, as a built-in or a person's own app's is not), so a window it brings
    // back still finds its app here.
    load(saved) {
      for (const [id, entry] of Object.entries(isPlainObject(saved) ? saved : {})) {
        if (!EMBEDDED_ID.test(id) || !isPlainObject(entry)) continue;
        // Kept before an inner app could be given a name (`named` missing): the name it holds is the
        // one it was copied with, and it is called by where it is.
        const value = coerceApp(entry.named ? entry.value : { ...entry.value, name: "" });
        embedded.set(id, { value, keepKey: typeof entry.keepKey === "string" && entry.keepKey ? entry.keepKey : null });
      }
      embedInnerApps();
    },
  });
  // An app put into an app stays an app, as a part of it.
  registerLayoutHook("inApp", (node) => {
    const def = node.app && appDef(node.app);
    if (!def) return false;
    if (!def.embedded) node.app = embedCopy(def);
    return true;
  });
}

// Every app: the built-in ones by name, then a person's own. The types that
// are a window of a larger app (`partOf`) are apps too -- the workflow app's
// own window, its standalone runner -- and are listed with the rest: Home
// shows only what a person put in its groups, so listing them here costs it
// nothing, and the App List is where every app can be found.
function appList() {
  const ids = Object.keys(APPS).filter((type) => isStandalone(ITEM_TYPES[type]));
  const builtins = ids
    .map(appDef)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
  const own = savedOfType(APP_TYPE)
    .map((one) => appDef(`u${one.id}`))
    .filter(Boolean);
  return [...builtins, ...own];
}

function writeOverride(id, value) {
  const text = value ? JSON.stringify(value) : "";
  // Into the cache first, so what is drawn next already reads it.
  const cache = settings.cache;
  cache[APP_OVERRIDES_KEY] = { ...(cache[APP_OVERRIDES_KEY] || {}), [id]: text };
  return settings.update({ [APP_OVERRIDES_KEY]: { [id]: text } }).catch((error) =>
    console.error("[mullion] app was not saved:", error.message || error)
  );
}

// ---- the values an app is closed with -------------------------------------
// Closing an app keeps what its main item (and the items it owns) was set
// to, and the next one opened starts from that. Kept in the profile beside
// the app, not in the app: it is not a change to the app's definition (so a
// built-in app is not "changed" by being used, and a person's own app stays
// the snapshot it was made as). A caller's values still come over it, and
// "back to default" on an app takes it away.
const APP_VALUES_KEY = "appValues";
// What is never kept: what the last run made, and how it was being looked at.
const UNKEPT_KEYS = new Set(["results", "views"]);
// A value this large is a picture or the like, and the profile is no place
// for it (it is still in the layout while the window is open).
const KEPT_VALUE_MAX = 64 * 1024;

// `key`: the app's id, or for an app inside one where it is kept (keepKeyOf);
// `type`: its main item's type, when the key is no app's id.
function keptAppValues(key, type = null) {
  if (typeof key !== "string" || !key) return {};
  const all = settings.get(APP_VALUES_KEY, {}) || {};
  if (typeof all[key] !== "string" || !all[key]) return {};
  try {
    const value = JSON.parse(all[key]);
    const of = type || (appDef(key) || {}).type;
    return isPlainObject(value) && of ? fitValues(of, value) : {};
  } catch {
    return {};
  }
}

// The part of some values a type still has a place for: a property that is
// gone, or is read through now, is left out.
function fitValues(type, values) {
  const specs = (ITEM_TYPES[type] || {}).properties || {};
  const out = {};
  for (const [key, value] of Object.entries(values)) {
    const spec = specs[key];
    if (!spec || spec.read) continue;
    out[key] = value;
  }
  return out;
}

// What an item holds that is worth starting from again: its own values that
// differ from the type's default or from what the app opens with (`base`).
function closingValues(item, base = {}) {
  const def = ITEM_TYPES[item.type];
  if (!def) return {};
  const out = {};
  const dropped = [];
  for (const [key, spec] of Object.entries(def.properties || {})) {
    if (spec.read || spec.readonly || UNKEPT_KEYS.has(key)) continue;
    // A reference to another item names one of this session's, which is gone
    // when the app is opened again; a port's value is what a link carried
    // in, and is carried again by the link.
    if (spec.type === "ref" || spec.type === "portvalue") continue;
    const value = item.props[key];
    if (value === undefined) continue;
    const text = JSON.stringify(value);
    if (text === undefined) continue;
    if (text.length > KEPT_VALUE_MAX) {
      dropped.push(key);
      continue;
    }
    if (key in base || text !== JSON.stringify(defaultFor(spec))) out[key] = copyValue(value);
  }
  // A picture's name without the picture would say a file is there.
  for (const key of dropped) delete out[`${key}Name`];
  return out;
}

// An app being closed: its values are kept for the next one opened. `node`
// is the app's frame, or its window where it is one window.
function keepAppValues(node) {
  if (!node || !node.app) return;
  const app = appDef(node.app);
  if (!app) return;
  const item = getItem(node.type === "group" ? appItemOf(node) : node.path && node.path[0]);
  if (!item || item.type !== app.type) return;
  // An app inside one: under the app around it and its tag there (none: not kept).
  const key = keepKeyOf(node);
  if (!key) return;
  const values = closingValues(item, app.props || {});
  const text = Object.keys(values).length ? JSON.stringify(values) : "";
  const all = settings.get(APP_VALUES_KEY, {}) || {};
  if ((typeof all[key] === "string" ? all[key] : "") === text) return;
  // Into the cache first, so what is opened next already reads it.
  settings.cache[APP_VALUES_KEY] = { ...(settings.cache[APP_VALUES_KEY] || {}), [key]: text };
  settings.update({ [APP_VALUES_KEY]: { [key]: text } }, { quiet: true }).catch((error) =>
    console.error("[mullion] app values were not kept:", error.message || error)
  );
}

// A window closed by the person: every app that goes with it keeps its values
// first -- the ones inside it, and the frames it was the last window of.
// (Moving a window is a removal too, and is not this.)
function closeWindow(id) {
  const node = findLeaf(id);
  if (!node) return false;
  const going = [];
  const note = (one) => going.push(one);
  if (node.type === "group") eachGroup(node, note);
  eachLeaf(node, note);
  for (let up = groupOf(id); up && up !== layoutRoot() && !up.bay && leafIds(up).length === leafIds(node).length; up = groupOf(up.id)) {
    going.push(up);
  }
  going.forEach(keepAppValues);
  return removeWindow(id);
}

// Change an app. A key set to null takes a built-in app's override of it
// away. Its name, icon and colour reach every frame of it at once (they
// are read as the frames are drawn); its layout is for the frames opened
// from now on.
function setApp(id, patch = {}) {
  const def = appDef(id);
  if (!def) throw new Error(`unknown app: ${id}`);
  const clean = {};
  for (const [key, value] of Object.entries(isPlainObject(patch) ? patch : {})) {
    if (!APP_KEYS.includes(key)) continue;
    if (def.builtin && !BUILTIN_APP_KEYS.includes(key)) continue;
    if (key === "type") {
      if (value === def.type) continue;
      if (def.builtin) throw new Error("a built-in app's type is its own");
      if (!ITEM_TYPES[value]) throw new Error(`unknown item type: ${value}`);
    }
    if (key === "layout" && value !== null && !launchSpecValid(value)) throw new Error("not a launch layout");
    if (key === "props" && value !== null && !isPlainObject(value)) throw new Error("props must be an object");
    if (key === "hotkeys" && value !== null && !Array.isArray(value)) throw new Error("hotkeys must be a list");
    if (key === "excludeHistory" && value !== null && typeof value !== "boolean") throw new Error("excludeHistory must be a boolean");
    clean[key] = copyValue(value);
  }
  let saving;
  let next;
  if (def.builtin) {
    const over = { ...(appOverride(id) || {}) };
    for (const [key, value] of Object.entries(clean)) {
      if (value === null) delete over[key];
      else over[key] = value;
    }
    saving = writeOverride(id, Object.keys(over).length ? over : null);
    next = appDef(id);
  } else if (def.embedded) {
    // Part of the app around it: kept on screen, and in that app when it is saved.
    const { id: _id, builtin: _builtin, overridden: _overridden, embedded: _embedded, keepKey: _keepKey, oneWindow: _one, ownName, ...current } = def;
    current.name = ownName || "";
    const fields = Object.fromEntries(Object.entries(clean).filter(([, value]) => value !== null));
    embedded.get(id).value = coerceApp({ ...current, ...fields });
  } else {
    const { id: _id, builtin: _builtin, overridden: _overridden, ...current } = def;
    const fields = Object.fromEntries(Object.entries(clean).filter(([, value]) => value !== null));
    const value = coerceApp({ ...current, ...fields });
    next = { ...value, id, builtin: false, overridden: false };
    saving = saveValue({ id: Number(USER_APP_ID.exec(id)[1]), type: APP_TYPE, name: value.name, value }).catch(nameTaken(value.name));
  }
  // What the frames show is read from the app as they are drawn; where
  // their windows go is not -- a layout is how the next one opens. An app inside an app is
  // saved with the layout and the app around it (`embedded`), not by a change of the layout:
  // that would draw its settings again under the field being typed in.
  appsChanged({ redraw: "all", ...(def.embedded ? { embedded: true } : {}) });
  return Promise.resolve(saving).then(() => true);
}

// ---- changing apps (reset, add, copy, remove), the running ones, capturing and launching one ----

// A built-in app back as its type has it.
function resetApp(id) {
  const def = appDef(id);
  if (!def || !def.builtin) throw new Error(`${id} is not a built-in app`);
  const saving = writeOverride(id, null);
  // The values it was closed with are part of what it was changed to.
  const all = settings.cache[APP_VALUES_KEY] || {};
  if (all[id]) {
    settings.cache[APP_VALUES_KEY] = { ...all, [id]: "" };
    settings.update({ [APP_VALUES_KEY]: { [id]: "" } }, { quiet: true }).catch(() => {});
  }
  appsChanged({ redraw: "all" });
  return Promise.resolve(saving).then(() => true);
}

// An app's frame opened again, in the same place, as the app is now: its windows are replaced by a new
// launch of the app (its layout and the values it starts with -- after a reset, the defaults). What the old
// windows held is not kept: this is what a reset is for, so the values they have are not written down as
// the ones the app was closed with (see keepAppValues, which closing a window does).

// The store refuses a second app of one name (409): said in the person's language.
const nameTaken = (name) => (error) => {
  throw error && error.status === 409 ? new Error(t("mu.status.appNameTaken", { name })) : error;
};

// A person's own app, from a value: resolves to its id.
// `windowId`: the window it was made of becomes a frame of it (the same frame captureApp takes).
// A window or group inside an app (not one itself) becomes an app inside that
// app instead -- kept with it, not with the person's apps. One that is an app
// inside an app already is copied to the person's apps and stays as it is.
function addApp(value, windowId = null) {
  const app = coerceApp(value);
  if (!ITEM_TYPES[app.type]) return Promise.reject(new Error(`unknown item type: ${app.type}`));
  const asked = windowId ? findLeaf(windowId) : null;
  const host = asked && !asked.app ? appFrameAround(asked) : null;
  if (host) return Promise.resolve(embedAt(asked, app, host));
  if (asked && isEmbedded(asked.app)) windowId = null;
  // A person's apps are kept by name: one already taken gets a number, "Notepad (2)".
  const taken = new Set(savedOfType(APP_TYPE).map((one) => one.name));
  const base = app.name || t(ITEM_TYPES[app.type].label);
  let name = base;
  for (let n = 2; taken.has(name); n += 1) name = `${base} (${n})`;
  return saveValue({ type: APP_TYPE, name, value: { ...app, name } }).then((saved) => {
    const id = `u${saved.id}`;
    const frame = windowId ? captureFrame(windowId) : null;
    if (frame) {
      frame.app = id;
      // A bay's main item stays the one it was made with, whichever sash is shown when it is saved again.
      const main = frame.bay && !frame.appItem ? captureMain(frame) : null;
      if (main && main.type === app.type) Object.assign(frame, { appItem: main.id, defaultItem: main.type });
      commit();
      appsChanged({ redraw: "all" });
    }
    return id;
  }, nameTaken(name));
}

function duplicateApp(id) {
  const def = appDef(id);
  if (!def) return Promise.reject(new Error(`unknown app: ${id}`));
  const { id: _id, builtin: _builtin, overridden: _overridden, ...value } = def;
  return addApp({ ...copyValue(value), name: t("mu.app.copyOf", { name: def.name }) });
}

// A person's own app gone. Its frames stay, as plain frames.
function removeApp(id) {
  const user = USER_APP_ID.exec(String(id || ""));
  if (!user) return Promise.reject(new Error(`${id} is not a person's own app`));
  appFrames(id).forEach((node) => delete node.app);
  return deleteValue(Number(user[1])).then(() => {
    commit();
    return true;
  });
}

// The frames on screen that are an app's.
function appFrames(id) {
  const out = [];
  (function walk(node) {
    if (!node) return;
    if (node.app === id) out.push(node);
    if (isContainer(node)) node.children.forEach(walk);
  })(layoutRoot());
  return out;
}

// The app a window is part of: the nearest frame around it (itself
// included) that is one.
function appOfWindow(id) {
  for (let node = id ? findLeaf(id) : null; node; node = groupOf(node.id)) {
    if (node.app) return appDef(node.app);
  }
  return null;
}

// The ids of the apps that have a window open: a frame of the app on
// screen, or one a sash keeps aside.
function runningApps() {
  const out = new Set();
  const note = (node) => {
    if (node.app) out.add(node.app);
  };
  eachGroup(layoutRoot(), note);
  eachLeaf(layoutRoot(), note);
  eachStashedLeaf(note);
  eachStashedGroup(note);
  return out;
}



// A bay of a launch layout, made new for the app being opened: its sashes
// from what the layout says each held (`resolve` turns one into the
// windows), the one it says shown in its frame and the rest kept aside.
function bayFromSpec(spec, resolve) {
  const record = {
    id: nextBayId(allBays(), "b"),
    name: typeof spec.name === "string" ? spec.name : "",
    n: nextNumber(allBays()),
    active: "",
    slide: BAY_SLIDES.includes(spec.slide) ? spec.slide : "auto",
    sashes: [],
  };
  addBayRecord(record);
  (Array.isArray(spec.sashes) ? spec.sashes : []).forEach((one, index) => {
    const arranged = one ? resolve(one) : null;
    record.sashes.push({
      id: `s${index + 1}`,
      name: "",
      n: index + 1,
      content: arranged ? contentNode(toArrangement(arranged)) : null,
    });
  });
  const shown = record.sashes[Math.min(Math.max(0, Number(spec.active) || 0), record.sashes.length - 1)];
  if (shown) record.active = shown.id;
  return { type: "group", id: newWindowId(), bay: record.id, children: [takeContent(record)] };
}

// A new instance of an app, as the node to put on screen.
function launchAppNode(id) {
  const def = appDef(id);
  if (!def) throw new Error(`unknown app: ${id}`);
  if (!ITEM_TYPES[def.type]) throw new Error(`unknown item type: ${def.type}`);
  return launchNode(def.type, {}, id);
}

// Ask where an app goes, and open it there.

// The values an app's main item starts with that it keeps: those its type
// says matter at launch (its app's `keep`, else the keys of its props)
// and that differ from the type's default.
function launchValues(item) {
  const def = ITEM_TYPES[item.type];
  if (!def) return {};
  const reg = APPS[item.type] || {};
  const given = reg.props || {};
  const keys = Array.isArray(reg.keep) ? reg.keep : Object.keys(given);
  const differs = (value, spec) => JSON.stringify(value) !== JSON.stringify(defaultFor(spec));
  const out = {};
  for (const key of keys) {
    const spec = (def.properties || {})[key];
    if (!spec || spec.read) continue;
    if (differs(item.props[key], spec)) out[key] = copyValue(item.props[key]);
  }
  return out;
}

// A window on screen as an app: the app frame it is in (itself included)
// with its layout and links, or the window -- or plain frame -- as it is,
// its first window's item the main one. What the main item starts with
// comes along (launchValues); name, icon and colour are the app's it was
// part of, or its item's.
// The frame a window is taken as an app by: the app frame it is in, a group with an app item, or itself.
function captureFrame(windowId) {
  const node = findLeaf(windowId);
  if (!node) return null;
  for (let at = node; at; at = groupOf(at.id)) {
    if (at.app || (at.type === "group" && appItemOf(at))) return at;
  }
  return node;
}

// The main item of a frame taken as an app: the group's own, else its first
// window's that can be opened on its own -- in a bay, one another sash holds
// when the one shown is empty.
function captureMain(target) {
  let appItem = null;
  const usable = (leaf) => {
    const item = getItem(leaf.path[0]);
    return item && !isSlotLeaf(leaf) && isStandalone(ITEM_TYPES[item.type]) ? item : null;
  };
  if (target.type === "group") {
    appItem = getItem(target.appItem);
    if (!appItem) eachLeaf(target, (leaf) => appItem || (appItem = usable(leaf)));
    // A bay showing an empty sash: the first window another sash holds.
    if (!appItem && target.bay && bayRecord(target.bay)) {
      for (const sash of bayRecord(target.bay).sashes) eachLeaf(sash.content, (leaf) => appItem || (appItem = usable(leaf)));
    }
  } else {
    appItem = getItem(target.path[0]);
  }
  return appItem;
}

// `own`: the window (or group) itself, where it is inside an app and no app
// of its own -- what it would be as an app inside that one. Not the window of
// the app's own main item: that is the app around it.
function captureApp(windowId, { own = false } = {}) {
  const asked = findLeaf(windowId);
  const host = own && asked && !asked.app ? appFrameAround(asked) : null;
  const target = host ? asked : captureFrame(windowId);
  if (!target) return null;
  const bound = target.app ? appDef(target.app) : null;
  const appItem = captureMain(target);
  if (!appItem) return null;
  if (host && appItem.id === appItemOf(host)) return null;
  const typeDef = ITEM_TYPES[appItem.type];
  if (!typeDef || !isStandalone(typeDef)) return null;
  const layout = target.type === "group" ? captureFrameLayout(target, appItem) || "self" : "self";
  const bay = target.bay ? bayRecord(target.bay) : null;
  return coerceApp({
    type: appItem.type,
    // A bay is called what it was: its name, else its number ("Bay 2").
    name: bound ? bound.name : bay ? bay.name || t("mu.bay.nameN", { n: bay.n }) : t(typeDef.label),
    icon: bound ? bound.icon : typeDef.icon || "window",
    accent: bound ? bound.accent : "",
    autoSave: bound ? bound.autoSave : true,
    layout,
    props: launchValues(appItem),
  });
}

// An app's layout as the layout preview draws one, by the types its
// windows are -- for an app with no instance to name them by.
function appLayoutTree(def) {
  if (!def) return null;
  const typeAt = (path) => {
    let type = def.type;
    for (const key of path.split(".")) {
      const spec = ((ITEM_TYPES[type] || {}).properties || {})[key];
      type = spec && spec.itemType;
      if (!type) return null;
    }
    return type;
  };
  const pane = (type, collapsed) => {
    const typeDef = type && ITEM_TYPES[type];
    return typeDef
      ? { label: t(typeDef.label), icon: typeDef.icon || "window", collapsed }
      : { label: type || "?", icon: "question-square", missing: true, collapsed };
  };
  const count = { n: 0 };
  const walk = (one, counter = count) => {
    const collapsed = Boolean(isPlainObject(one) && one.collapsed);
    if (one === "self" || (isPlainObject(one) && one.self === true)) return pane(def.type, collapsed);
    if (isPlainObject(one) && typeof one.owned === "string") return pane(typeAt(one.owned), collapsed);
    if (isPlainObject(one) && typeof one.add === "string") return pane(one.add, collapsed);
    if (isPlainObject(one) && typeof one.app === "string") {
      const inner = appDef(one.app);
      return inner ? { label: inner.name, icon: inner.icon || "window", collapsed } : pane(null, collapsed);
    }
    // An app inside, as its value.
    // Called by where it is: numbered in order, afresh in each sash of a bay.
    if (isPlainObject(one) && isPlainObject(one.app)) {
      const typeDef = ITEM_TYPES[one.app.type];
      counter.n += 1;
      const label = t("mu.app.innerN", { n: counter.n });
      return typeDef ? { label, icon: one.app.icon || typeDef.icon || "window", collapsed } : { label, icon: "question-square", missing: true, collapsed };
    }
    // A bay: its name, and a line per sash -- what the sash holds, its
    // windows' names joined.
    if (isPlainObject(one) && isPlainObject(one.bay)) {
      const lines = (Array.isArray(one.bay.sashes) ? one.bay.sashes : [])
        .map((sash) => (sash ? walk(sash, { n: 0 }) : null))
        .filter(Boolean)
        .map((tree) => {
          const panes = [];
          (function collect(node) {
            if (node.children) node.children.forEach(collect);
            else panes.push(node);
          })(tree);
          return { label: panes.map((pane) => pane.label).join(" · "), icon: panes[0].icon, missing: panes.some((pane) => pane.missing) };
        });
      return { bay: { label: one.bay.name || t("mu.item.bayslot"), items: lines }, collapsed };
    }
    if (isPlainObject(one) && Array.isArray(one.children)) {
      const kids = one.children.map((child) => walk(child, counter)).filter(Boolean);
      if (!kids.length) return null;
      // More than two is right-leaning, as the shell builds it.
      const fold = (list, dir, ratio) =>
        list.length === 1
          ? list[0]
          : { dir, ratio: list.length === 2 && ratio ? ratio : 1 / list.length, children: [list[0], fold(list.slice(1), dir)] };
      return fold(kids, one.dir === "col" ? "col" : "row", Number(one.ratio) || 0);
    }
    return null;
  };
  return walk(def.layout);
}

// Names, icons and colours of the app frames on screen, from their apps:
// read at every refresh, so a renamed app shows renamed without the
// layout being drawn again (which would take the caret out of the field
// the name is being typed into).

// What is inside an app frame and its, not a nested app's: walked without
// going into the app frames inside it.
function eachOwnNode(frame, fn) {
  (function walk(node) {
    fn(node);
    if (node !== frame && node.app && appDef(node.app)) return;
    if (isContainer(node)) node.children.forEach(walk);
  })(frame);
}

function freeTag(frame, prefix) {
  const used = new Set();
  eachOwnNode(frame, (node) => {
    if (node.tag) used.add(node.tag);
    // What a bay in it keeps aside counts too: it is the app's as well.
    const record = node.bay && bayRecord(node.bay);
    if (record) {
      for (const sash of record.sashes) {
        (function walk(one) {
          if (!one) return;
          if (one.tag) used.add(one.tag);
          if (isContainer(one) && !(one.app && appDef(one.app))) one.children.forEach(walk);
        })(sash.content);
      }
    }
  });
  let n = 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

// Where an item is under an app's main item: "self" when it is the main one itself.



export {
  appsHooks,
  APP_SETTINGS,
  defaultItemFor,
  defaultItemIn,
  appItemOf,
  decidingGroupFor,
  defaultLeafFrom,
  defaultLeafBeside,
  defaultLeafIn,
  setGroupDefault,
  TYPE_SETTINGS_KEY,
  typeSettingValue,
  setTypeSetting,
  TINTS,
  ACCENT_KEY,
  typeSettingsOf,
  appSettingSpec,
  appSettingOptions,
  appSettingValue,
  setAppSetting,
  linkFits,
  linksInto,
  APP_TYPE,
  APP_OVERRIDES_KEY,
  USER_APP_ID,
  APP_KEYS,
  BUILTIN_APP_KEYS,
  copyValue,
  coerceApp,
  builtinApp,
  legacyOverride,
  appOverride,
  appDef,
  appList,
  writeOverride,
  APP_VALUES_KEY,
  UNKEPT_KEYS,
  KEPT_VALUE_MAX,
  keptAppValues,
  fitValues,
  closingValues,
  keepAppValues,
  closeWindow,
  setApp,
  resetApp,
  addApp,
  duplicateApp,
  removeApp,
  appFrames,
  appOfWindow,
  captureFrame,
  runningApps,
  bayFromSpec,
  launchAppNode,
  launchValues,
  captureApp,
  appLayoutTree,
  eachOwnNode,
  freeTag,
  announceAppsChange,
  isEmbedded,
  appValueOf,
  embedApp,
  embedCopy,
  embeddedApps,
  embedInnerApps,
  keepKeyOf,
  registerWithOthers,
};

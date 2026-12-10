/* Mullion -- the registration surface.
 *
 * Everything the shell can be extended with lands here: item types,
 * value types and permission namespaces. A plugin never imports the
 * engine's internals; it is handed these functions and registers against
 * them, which is what keeps the boundary between core and plugin real.
 */

// Set while a plugin's register() runs, so every type it adds is attributed
// to it. "core" is what the shell's own registrations get.
// i18n, handed in by setup (index.js): the translation tables the checks read.
let i18n = null;
// What a property does with a value is the values module's (it depends on
// this one, so it fills these slots rather than being asked for): write a live
// item's value, a type's default, a value as text.
let slots = null;
export function connect(translations, valueSlots) {
  i18n = translations;
  slots = valueSlots;
}

let registrationSource = null;

export function setRegistrationSource(id) {
  registrationSource = id;
}

export const ITEM_TYPES = {};
export const ITEM_FACTORIES = new Map();
// Live data providers report plain state; the core control owns the row.
export const LIVE_PROVIDERS = new Map();
export function registerLiveProvider(name, build) {
  if (typeof build !== "function" || LIVE_PROVIDERS.has(name)) throw new Error(`invalid or duplicate live provider "${name}"`);
  LIVE_PROVIDERS.set(name, { source: registrationSource || "core", build });
}


export function registerItemFactory(name, build) {
  if (typeof build !== "function" || ITEM_FACTORIES.has(name)) throw new Error(`invalid or duplicate item factory "${name}"`);
  ITEM_FACTORIES.set(name, { source: registrationSource || "core", build });
}
// The built-in apps, by the item type each is the app of: what is opened with
// it (a layout, starting values) and how it is told apart. An app is a preset
// of windows and an item, so it is said here and not on the item type.
export const APPS = {};
export const VALUE_TYPES = {};
export const CONTROLS = {};
export const ACTIONS = {};
export const PERMISSIONS = {};
export const SKINS = {};

export function registerAction(name, def) {
  if (!name || typeof name !== "string") throw new Error("action needs a name");
  if (ACTIONS[name]) throw new Error(`action "${name}" is already registered`);
  if (!def || typeof def.run !== "function") throw new Error(`action "${name}" needs a run() function`);
  ACTIONS[name] = {
    ...def,
    name,
    source: registrationSource || "core",
  };
  return ACTIONS[name];
}

// Sources: where a value comes from outside every item (the server's profiles,
// say), by name. An item never reads one: a link carries its value into a
// property, as from another item's port (shell/sources). `read(api, { t })` may
// return a promise; `type`/`each` say what it gives; `permissions`, the API it
// reads with.
export const SOURCES = {};

export function registerSource(name, def) {
  if (!name || typeof name !== "string") throw new Error("source needs a name");
  if (SOURCES[name]) throw new Error(`source "${name}" is already registered`);
  if (!def || typeof def.read !== "function" || typeof def.type !== "string") throw new Error(`source "${name}" needs a type and a read() function`);
  SOURCES[name] = { permissions: [], ...def, name, source: registrationSource || "core" };
  return SOURCES[name];
}

// What a button can do, each with the one name and the one icon it is shown with: a button names a verb
// (`verb`), never a label or an icon of its own, so the same doing looks the same in every app
// (docs/button-verbs-proposal.md). A doing not here is added here, not in a plugin.
export const VERBS = Object.freeze({
  // `busy`: what the button becomes while what it started runs, when that can be stopped.
  run: Object.freeze({ label: "mu.verb.run", icon: "play-fill", busy: "cancel" }),
  cancel: Object.freeze({ label: "mu.verb.cancel", icon: "stop-fill" }),
  play: Object.freeze({ label: "mu.verb.play", icon: "play-circle", busy: "stop" }),
  pause: Object.freeze({ label: "mu.verb.pause", icon: "pause-circle" }),
  stop: Object.freeze({ label: "mu.verb.stop", icon: "stop-circle" }),
  start: Object.freeze({ label: "mu.verb.start", icon: "power" }),
  quit: Object.freeze({ label: "mu.verb.quit", icon: "box-arrow-right" }),
  unload: Object.freeze({ label: "mu.verb.unload", icon: "eject" }),
  add: Object.freeze({ label: "mu.verb.add", icon: "plus-lg" }),
  create: Object.freeze({ label: "mu.verb.create", icon: "plus-square" }),
  delete: Object.freeze({ label: "mu.verb.delete", icon: "trash" }),
  release: Object.freeze({ label: "mu.verb.release", icon: "x-lg" }),
  clear: Object.freeze({ label: "mu.verb.clear", icon: "eraser" }),
  rename: Object.freeze({ label: "mu.verb.rename", icon: "pencil" }),
  edit: Object.freeze({ label: "mu.verb.edit", icon: "pencil-square" }),
  copy: Object.freeze({ label: "mu.verb.copy", icon: "clipboard" }),
  cut: Object.freeze({ label: "mu.verb.cut", icon: "scissors" }),
  moveUp: Object.freeze({ label: "mu.verb.moveUp", icon: "arrow-up" }),
  moveDown: Object.freeze({ label: "mu.verb.moveDown", icon: "arrow-down" }),
  undo: Object.freeze({ label: "mu.verb.undo", icon: "arrow-counterclockwise" }),
  redo: Object.freeze({ label: "mu.verb.redo", icon: "arrow-clockwise" }),
  reset: Object.freeze({ label: "mu.verb.reset", icon: "bootstrap-reboot" }),
  refresh: Object.freeze({ label: "mu.verb.refresh", icon: "arrow-repeat" }),
  restart: Object.freeze({ label: "mu.verb.restart", icon: "repeat" }),
  check: Object.freeze({ label: "mu.verb.check", icon: "clipboard-check" }),
  upload: Object.freeze({ label: "mu.verb.upload", icon: "upload" }),
  save: Object.freeze({ label: "mu.verb.save", icon: "download" }),
  load: Object.freeze({ label: "mu.verb.load", icon: "box-arrow-in-down" }),
  apply: Object.freeze({ label: "mu.verb.apply", icon: "check2" }),
  open: Object.freeze({ label: "mu.verb.open", icon: "window" }),
  external: Object.freeze({ label: "mu.verb.external", icon: "box-arrow-up-right" }),
  show: Object.freeze({ label: "mu.verb.show", icon: "eye" }),
  choose: Object.freeze({ label: "mu.verb.choose", icon: "hand-index" }),
  // `rtl`: the icon where things run right to left (a vertical book); a button says `"rtl": true`.
  first: Object.freeze({ label: "mu.verb.first", icon: "chevron-bar-left", rtl: "chevron-bar-right" }),
  prev: Object.freeze({ label: "mu.verb.prev", icon: "chevron-left", rtl: "chevron-right" }),
  next: Object.freeze({ label: "mu.verb.next", icon: "chevron-right", rtl: "chevron-left" }),
  last: Object.freeze({ label: "mu.verb.last", icon: "chevron-bar-right", rtl: "chevron-bar-left" }),
  // A larger step than prev / next, beside them (a song's parts beside its bars).
  prevSection: Object.freeze({ label: "mu.verb.prevSection", icon: "skip-backward-fill", rtl: "skip-forward-fill" }),
  nextSection: Object.freeze({ label: "mu.verb.nextSection", icon: "skip-forward-fill", rtl: "skip-backward-fill" }),
  back: Object.freeze({ label: "mu.verb.back", icon: "arrow-left" }),
  done: Object.freeze({ label: "mu.verb.done", icon: "check-lg" }),
  more: Object.freeze({ label: "mu.verb.more", icon: "chevron-double-down" }),
  zoomIn: Object.freeze({ label: "mu.verb.zoomIn", icon: "zoom-in" }),
  zoomOut: Object.freeze({ label: "mu.verb.zoomOut", icon: "zoom-out" }),
  fit: Object.freeze({ label: "mu.verb.fit", icon: "aspect-ratio" }),
  settings: Object.freeze({ label: "mu.verb.settings", icon: "gear" }),
  info: Object.freeze({ label: "mu.verb.info", icon: "info-circle" }),
  log: Object.freeze({ label: "mu.verb.log", icon: "journal-text" }),
  enable: Object.freeze({ label: "mu.verb.enable", icon: "toggle-off" }),
  disable: Object.freeze({ label: "mu.verb.disable", icon: "toggle-on" }),
  favorite: Object.freeze({ label: "mu.verb.favorite", icon: "star" }),
  convert: Object.freeze({ label: "mu.verb.convert", icon: "arrow-left-right" }),
  format: Object.freeze({ label: "mu.verb.format", icon: "text-indent-left" }),
  minify: Object.freeze({ label: "mu.verb.minify", icon: "arrows-collapse" }),
  translate: Object.freeze({ label: "mu.verb.translate", icon: "translate" }),
  merge: Object.freeze({ label: "mu.verb.merge", icon: "union" }),
  split: Object.freeze({ label: "mu.verb.split", icon: "distribute-vertical" }),
  register: Object.freeze({ label: "mu.verb.register", icon: "bookmark-plus" }),
  overwrite: Object.freeze({ label: "mu.verb.overwrite", icon: "floppy" }),
  // The saved values: the same bookmark as ICONS.preset, which marks a value that came from one.
  presets: Object.freeze({ label: "mu.verb.presets", icon: "bookmarks" }),
  download: Object.freeze({ label: "mu.verb.download", icon: "cloud-arrow-down" }),
  view: Object.freeze({ label: "mu.verb.view", icon: "layout-text-window" }),
});

// The verb a button names, or null when there is no such verb.
export const verbOf = (id) => (typeof id === "string" && Object.hasOwn(VERBS, id) ? VERBS[id] : null);

// role -> Bootstrap Icons name. A type may also name a Bootstrap icon
// directly; roles exist for the handful the shell itself draws, so that a
// set can be swapped without editing the shell.
export const ICONS = {
  split: "layout-split",
  close: "x",
  // Named for the bar they leave behind: a horizontal one (the arrows close
  // vertically onto it) or a vertical one.
  collapse: "arrows-collapse",
  collapseVertical: "arrows-collapse-vertical",
  expand: "arrows-expand",
  // A card control that fills its window, and the way back (see `expand` in core).
  expandCard: "arrows-angle-expand",
  contractCard: "arrows-angle-contract",
  expandVertical: "arrows-expand-vertical",
  // Expanding into the space beside it, which the windows there give up.
  expandUp: "arrow-bar-up",
  expandDown: "arrow-bar-down",
  expandLeft: "arrow-bar-left",
  expandRight: "arrow-bar-right",
  drag: "grip-vertical",
  // Holding a window to its size, and the window held.
  pin: "pin-angle",
  pinned: "pin-angle-fill",
  // A bay's way to its next sash, and a bay itself.
  nextSash: "skip-forward",
  prevSash: "skip-backward",
  bay: "window-stack",
  // The way back out of a screen opened inside another one.
  back: "arrow-left-short",
  // A row of things that folds away, and the same row folded.
  foldUp: "chevron-up",
  foldDown: "chevron-down",
  // Narrowing a list by name.
  search: "search",
  // Taking what is on top of a window out into a window of its own.
  detach: "box-arrow-up-right",
  // Everything a bar cannot fit, in one button.
  menu: "list",
  settings: "gear",
  detail: "card-heading",
  swap: "arrow-left-right",
  // Windows in one slot, taking turns: the guide that forms a group, and
  // what a group wears wherever one is named.
  group: "window-stack",
  // The outermost frame, which is the stage itself.
  stage: "window-desktop",
  // Saved values, wherever they are reached from: the button beside a
  // property's label and the one in a prompt's header open the same
  // chooser onto the same library, so they wear the same thing. A button
  // that puts a value *in* wears the same bookmark with a small plus in its
  // corner -- the one mark that separates keeping from opening.
  preset: "bookmarks",
  presetSave: "plus",
  app: "window",
  tool: "wrench-adjustable",
  system: "question-square",
  value: "tag",
};

export function registerIcon(role, icon) {
  ICONS[role] = String(icon);
  return ICONS[role];
}

// Told by the shell which property a property of an item shares, if it does:
// `resolve(binding)` -> {get, set} of the one it is, or null. A property
// inside another's value (a field, an element) never shares.
let shareResolver = null;
export function setShareResolver(resolve) {
  shareResolver = resolve;
}

// Every property gets these unless it defines its own. `get`/`set` are the
// single door to a value: the item's code and the user's control both go
// through them, so a property can never be changed two different ways.
const BASE_METHODS = {
  // A read-through value is handed its item as well as its API: a value
  // worked out from the item's own children (the prompt editor's result)
  // has to know whose children, and the API alone does not say.
  get: (p) => {
    // A property that shares another (see core's sharePort) is that one.
    if (shareResolver && !p.params.read) {
      const shared = shareResolver(p);
      if (shared) return shared.get();
    }
    return p.params.read ? p.params.read(p.api || selfApi(p.item), p.item) : p.item.props[p.key];
  },
  set: (p, value) => {
    const coerced = p.def.coerce ? p.def.coerce(value, p.params) : value;
    if (shareResolver && !p.params.read) {
      const shared = shareResolver(p);
      // What is written goes to what is shared; a read-only one takes nothing.
      if (shared) {
        if (shared.set) shared.set(coerced);
        return coerced;
      }
    }
    // A spec may redirect the write elsewhere (app settings) or record a
    // consequence of it (a document becoming unsaved).
    if (p.params.write) p.params.write(p.api || selfApi(p.item), coerced, p.item);
    else slots.write(p.item, p.key, coerced, { by: "property" });
    return coerced;
  },
  format: (p) => slots.format({ type: p.params.type, params: p.params, value: p.get() }),

  // A property inside this one's value. The value type declares them:
  //
  //   fields: { name: { type: "string" }, tags: { type: "list", each: {...} } }
  //
  // and a field is a property like any other -- it has a type, a control, a
  // port -- except that its owner is the value and not an item, and it keeps
  // nothing of its own: reading takes the field out of the owner's value,
  // writing puts it back through the owner's set(), which is where the whole
  // value is coerced. The fields of a value are flat. There is no section
  // here; to group fields, make the group a value and the field its property.
  fields: (p) => Object.keys(p.def.fields || {}),
  field: (p, name) => {
    const spec = p.def.fields && p.def.fields[name];
    if (!spec) throw new Error(`value type "${p.params.type}" has no field "${name}"`);
    const own = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
    return bindWithin(p, name, spec, {
      read: () => {
        const value = own(p.get())[name];
        return value === undefined ? slots.defaultOf(spec) : value;
      },
      write: (value) => p.set({ ...own(p.get()), [name]: value }),
    });
  },
  // Where this property is: the steps from the item's property down to it,
  // a field's name or a list element's position. Empty for an item's own.
  // (The value of an element a list keeps as { id, value } is where the
  // element is: no step of its own.)
  steps: (p) => (p.owner ? [...p.owner.steps(), ...(p.step === null ? [] : [p.step])] : []),
};

// The accessor for a property that lives inside another one's value: a
// field, or an element of a list. `read`/`write` are the same hook a spec
// already has for a value kept elsewhere, pointed at the owner. They reach
// for the value when called rather than closing over a copy (see describe()),
// and the key says where the property is, so it changes when an element's
// position does.
function bindWithin(owner, step, spec, { read, write }) {
  return bindSpec(
    { ...spec, read: () => read(), write: (_api, value) => write(value) },
    { item: owner.item, key: `${owner.key}.${step}`, api: owner.api, owner, step }
  );
}

// The accessor of a list's element, by position. Lists use this for the
// `each` spec; a list type without one has no element to bind.
//
// A write puts the element back into the list's value and hands the whole
// list to `commit` -- the list's own set() unless a control, which has more
// to do when its value changes than store it, says otherwise.
//
// `items` is where the entries are read from -- the list's own value unless
// the one asking wants them as the list's type reads them (see core's ports).
export function bindElement(list, index, commit = (next) => list.set(next), items = () => list.items()) {
  if (!list.params.each) throw new Error(`"${list.key}" has no element type (each)`);
  return bindWithin(list, index, elementSpec(list.params), {
    read: () => items()[index],
    write: (value) => {
      const next = [...items()];
      next[index] = value;
      return commit(next);
    },
  });
}

export function elementId(value) {
  const id = value?.id;
  if (typeof id === "string") return id || null;
  return typeof id === "number" && Number.isFinite(id) ? String(id) : null;
}

// What an element of a list is bound as: an element the list keeps as { id, value } is that entry, the list's
// bookkeeping (data: its value is reached through bindEntryValue); any other is of the element's own type.
const elementSpec = (params) => (keepsEntries(params) ? { type: "data" } : params.each);

// An edit handler may outlive the order in which it was drawn. Resolve the
// id again on every access and refuse an ambiguous or removed entry.
export function bindElementById(list, id, readonly = false) {
  const find = (items) => {
    const index = items.findIndex((one) => elementId(one) === id);
    return index >= 0 && !items.slice(index + 1).some((one) => elementId(one) === id) ? index : -1;
  };
  return bindWithin(list, id, elementSpec(list.params), {
    read: () => {
      const items = list.items();
      return items[find(items)];
    },
    write: (value) => {
      if (readonly || !value || typeof value !== "object" || Array.isArray(value)) return;
      const items = list.items();
      const index = find(items);
      if (index < 0) return;
      const next = [...items];
      next[index] = { ...value, id: items[index].id };
      return list.set(next);
    },
  });
}

// A value type says what a value *is*: how it defaults, how it reads back
// as text, and what an item can ask it to do (its methods). It draws nothing.
// A type may be written from scratch, or derived from one already
// registered with `base`. Deriving copies the implementation -- the
// methods, the coercion, the default control -- and gives it a new name,
// which is the whole point: a height and a weight are both numbers, and
// nothing but a name can keep them from being offered to each other.
//
// It is not subclassing. Two things are deliberately left out:
//
//   Nothing dispatches through the lineage. The implementation is flattened
//   here, at registration, so a derived type is a complete independent type
//   the moment it exists and changing a base later cannot reach into it.
//
//   The lineage is still recorded, because one question needs it: what a
//   picker may offer. That is directional -- a height is usable wherever a
//   plain number is wanted, since the target has no meaning to violate,
//   while a plain number is not usable where a height is wanted, because
//   that would assert a meaning nobody recorded. See derivesFrom().
//
// `defaults` is where a derived type fixes parameters (a height is 0..300).
// They are defaults, not limits: a property may narrow them further, and
// bindSpec merges the two with the property winning.
export function registerValueType(name, def) {
  if (VALUE_TYPES[name]) throw new Error(`value type "${name}" is already registered`);
  commonMethodNames = null;
  claimedControls = null;

  const base = def.base ? VALUE_TYPES[def.base] : null;
  if (def.base && !base) {
    // Order matters, and saying so beats copying half a type: a plugin
    // deriving from another plugin's type says so in its manifest's
    // `requires`, which is what decides load order.
    throw new Error(
      `value type "${name}" derives from "${def.base}", which is not registered yet`
    );
  }

  const merged = base
    ? {
        ...base,
        ...def,
        // Accumulated rather than replaced: a refinement adds to what the
        // base accepted and fixed, it does not start over.
        params: def.params || base.params,
        defaults: { ...(base.defaults || {}), ...(def.defaults || {}) },
        methods: { ...base.methods, ...(def.methods || {}) },
        ancestors: [def.base, ...(base.ancestors || [])],
      }
    : { icon: ICONS.value, ...def, ancestors: [] };

  // Checked after merging, because a derived type inherits both of these.
  if (typeof merged.defaultValue !== "function") {
    throw new Error(`value type "${name}" needs a defaultValue()`);
  }
  if (!merged.defaultControl) throw new Error(`value type "${name}" needs a defaultControl`);
  // Which shape its values are in (shell/values: versionOf, upgradeValue).
  if (merged.version !== undefined && !(Number.isInteger(merged.version) && merged.version >= 1)) {
    throw new Error(`value type "${name}": version must be a whole number from 1`);
  }
  if (merged.version > 1 && typeof merged.migrate !== "function") {
    throw new Error(`value type "${name}" is at version ${merged.version} and needs a migrate(value, from, params)`);
  }

  VALUE_TYPES[name] = {
    icon: ICONS.value,
    ...merged,
    methods: { ...BASE_METHODS, ...(merged.methods || {}) },
    source: registrationSource || "core",
  };
  for (const spec of Object.values(merged.fields || {})) noteListed(spec);
  return VALUE_TYPES[name];
}

// A list keeps each of its elements as { id, value }: the id is the list's, so that the element is told apart
// when it moves (a link to it, its card folded, the one picked), and the value is the element's type's, with no
// id in it (docs/list-ids-proposal.md). `keptOf(name)` is `name` when a list of it keeps its elements so -- every
// value type but a list (a list does not hold lists: a tree of values is a layer) -- and null otherwise. What an
// action is handed of such a list, and what it gives back, are the values (items/action-runtime).
let elementSequence = 0;
const newElementId = () => `e${Date.now().toString(36)}${(elementSequence++).toString(36)}`;
export const keptOf = (name) => {
  const def = typeof name === "string" ? VALUE_TYPES[name] : null;
  return def && name !== "list" && !(def.ancestors || []).includes("list") ? name : null;
};
// A list spec whose elements the list keeps as { id, value } (not a list of the items it links to).
export const keepsEntries = (spec) => Boolean(spec && spec.each && keptOf(spec.each.type) && !(spec.link === true && spec.itemType));
// An entry a list keeps: { id, value }, and nothing else.
const isEntry = (one) =>
  Boolean(one) && typeof one === "object" && !Array.isArray(one) && typeof one.id === "string" && Object.hasOwn(one, "value") &&
  Object.keys(one).every((key) => key === "id" || key === "value");
// One element as the list keeps it: an entry keeps its id, anything else (a plain value: a default, a preset,
// what an action gives) becomes a new entry; the value made whole by its type.
function coerceEntry(each, one) {
  const def = VALUE_TYPES[each.type];
  const record = isEntry(one);
  const value = record ? one.value : one;
  return { id: record && one.id ? one.id : newElementId(), value: typeof def?.coerce === "function" ? def.coerce(value, each) : value };
}
// The whole list: each one an entry, no id twice -- and the values as the value's type keeps a list of them (a
// named value's default names), where it says so.
export function coerceEntries(each, list) {
  const seen = new Set();
  const entries = (Array.isArray(list) ? list : []).map((one) => {
    const entry = coerceEntry(each, one);
    if (seen.has(entry.id)) entry.id = newElementId();
    seen.add(entry.id);
    return entry;
  });
  const def = VALUE_TYPES[each.type];
  if (typeof def?.coerceList !== "function") return entries;
  const values = def.coerceList(entries.map((one) => one.value), each);
  return Array.isArray(values) && values.length === entries.length ? entries.map((one, i) => ({ id: one.id, value: values[i] })) : entries;
}

// What an action is handed of a list of plain values: the values. And back: the values it gives,
// kept as entries -- an entry keeps its id while its value is still there (the first one not yet
// taken), a new value is a new entry.
export function plainValues(spec, value) {
  if (!keepsEntries(spec) || !Array.isArray(value)) return value;
  return value.map((one) => (isEntry(one) ? one.value : one));
}
export function plainEntries(spec, value, current) {
  if (!keepsEntries(spec) || !Array.isArray(value)) return value;
  const free = (Array.isArray(current) ? current : []).filter((one) => one && typeof one.id === "string");
  return value.map((one) => {
    if (isEntry(one)) return one;
    const at = free.findIndex((entry) => sameValue(entry.value, one));
    if (at < 0) return { id: newElementId(), value: one };
    const [kept] = free.splice(at, 1);
    return { id: kept.id, value: one };
  });
}

// Two values alike (a record handed out and given back is a copy).
const sameValue = (a, b) => a === b || (a !== null && b !== null && typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

// The value an entry of a list keeps, bound as a property of the value's own type: what a path, a card or a field
// reaches through the entry, which is the list's bookkeeping and not part of the value. Any other element as it is.
export function bindEntryValue(entry) {
  const list = entry?.owner;
  if (!list || entry.params?.type !== "data" || !keepsEntries(list.params)) return entry;
  // No step of its own (steps): a path goes from the element's id straight into its value.
  return bindSpec(
    {
      ...paramsFor(list.params.each),
      read: () => entry.get()?.value,
      write: (_api, value) => {
        const held = entry.get();
        if (held && typeof held === "object") return entry.set({ ...held, value });
      },
    },
    { item: entry.item, key: `${entry.key}.value`, api: entry.api, owner: entry, step: null }
  );
}

// Whether `name` is `ancestor`, or was derived from it however indirectly.
// The one place the lineage is consulted: deciding what a picker may offer.
export function derivesFrom(name, ancestor) {
  if (!name || !ancestor) return false;
  if (name === ancestor) return true;
  const def = VALUE_TYPES[name];
  return Boolean(def && (def.ancestors || []).includes(ancestor));
}

// The names of the arguments a control takes, whether its `params` is a list of
// names or a table keyed by them (typed: see the declarative design, where a
// control used from a declaration must have the table).
export function paramNames(control) {
  const params = control && control.params;
  return Array.isArray(params) ? params : Object.keys(params || {});
}

// A control is UI over some property. It never decides what a value means;
// it declares the methods it needs and is matched against properties that
// implement them.
export function registerControl(name, def) {
  if (CONTROLS[name]) throw new Error(`control "${name}" is already registered`);
  // Said of itself, never taken from what it extends or guessed from `needs`: some controls write without asking for a
  // method that does (a choice calls the `onChange` it is handed).
  if (typeof def.writes !== "boolean") {
    throw new Error(`control "${name}" does not say \`writes\`: true when a person can change the value with it, false when it only shows it`);
  }
  if (def.extends) def = extendControl(name, def);
  if (typeof def.render !== "function" && typeof def.mount !== "function") {
    throw new Error(`control "${name}" needs render() or mount()`);
  }
  // A control is one that writes the value (it asks for a way to change it) or one that only shows it; it is not
  // both. A `readonly` param would be the third thing: one control drawn two ways by whoever draws it, so where the
  // value cannot be written the same control is chosen and draws something else. Where it cannot be written, the
  // controls offered are the ones that only show it (controlsFor); to show it and write it, two controls are made.
  if (def.params && Object.prototype.hasOwnProperty.call(def.params, "readonly")) {
    throw new Error(`control "${name}" takes a \`readonly\` param: a control either writes the value or only shows it, so make two controls`);
  }
  if (!def.writes && writesValue(def)) {
    throw new Error(`control "${name}" says \`writes: false\` and needs a method that writes (${def.needs.join(", ")})`);
  }
  // As given, kept for what extends it: the guarded drawing is this control's, not a writing child's.
  const drawing = def.drawing || Object.fromEntries(DRAWING.filter((key) => typeof def[key] === "function").map((key) => [key, def[key]]));
  CONTROLS[name] = {
    needs: [],
    requiresParams: [],
    ...def,
    ...(def.writes ? {} : showingOnly(name, drawing)),
    drawing,
    name,
    source: registrationSource || "core",
  };
  // A plugin's own control is a decision to draw something the shell's cards
  // do not: it says why (`why`), or it is listed once the plugins are loaded
  // (see unexplainedControls), so the next one of these starts as a question.
  if (registrationSource && typeof def.why !== "string") {
    (UNEXPLAINED[registrationSource] = UNEXPLAINED[registrationSource] || []).push(name);
  }
  return CONTROLS[name];
}

// A control made from another (`extends: name`) takes what the other declares
// rather than copying it, so a derived card cannot fall behind its base -- the
// text cards built on `texteditor` had each copied its declaration and lost a
// part of it. The child's own keys win; `params`, `needs` and `requiresParams`
// are joined, never shortened (what the base takes, its child takes too). How it
// is drawn is all or nothing: a child that says none of render / update / mount /
// unmount draws as its base does; one that says any of them says all it needs,
// since half of one control's drawing over half of another's is a bug waiting.
// Its `why` is its own: a reason is not inherited.
const DRAWING = ["render", "update", "mount", "unmount"];

// The drawing of a control that only shows: it is handed no way to change the value. Its `onChange` refuses, and the
// property it reads takes no write (what writes through a field or an element of it comes to the same `set`), so one
// registered `writes: false` that does write is found the first time it is used. What an item passes it as an action
// (clear, run) is the item's own and goes as it is.
function showingOnly(name, drawing) {
  const refuse = () => console.error(`control "${name}" is registered \`writes: false\` and tried to change its value`);
  const shown = (desc) => {
    const property = desc && desc.property;
    if (!property || !property.def) return desc;
    // The same accessor, but for the one door a value is written through; methods are bound to it as they are asked for.
    const view = Object.assign(Object.create(Object.getPrototypeOf(property)), property);
    view.set = () => {
      refuse();
      return view.get();
    };
    return { ...desc, property: view };
  };
  const guarded = {};
  if (drawing.render) guarded.render = function (desc) { return drawing.render.call(this, shown(desc), refuse); };
  if (drawing.mount) guarded.mount = function (host, desc) { return drawing.mount.call(this, host, shown(desc), refuse); };
  if (drawing.update) guarded.update = function (el, desc, ...rest) { return drawing.update.call(this, el, shown(desc), ...rest); };
  return guarded;
}

export function extendControl(name, def, base = CONTROLS[def.extends]) {
  if (!base) {
    // As with a value type's base: the order is the manifest's `requires`.
    throw new Error(`control "${name}" extends "${def.extends}", which is not registered yet`);
  }
  const { name: _name, source: _source, why: _why, writes: _writes, drawing: _drawing, ...inherited } = base;
  const own = DRAWING.some((key) => typeof def[key] === "function");
  if (own) for (const key of DRAWING) delete inherited[key];
  else Object.assign(inherited, base.drawing);
  const join = (key) => [...new Set([...(base[key] || []), ...(def[key] || [])])];
  const params =
    Array.isArray(base.params) && (def.params === undefined || Array.isArray(def.params))
      ? join("params")
      : !Array.isArray(base.params) && (def.params === undefined || !Array.isArray(def.params))
        ? { ...(base.params || {}), ...(def.params || {}) }
        : null;
  if (!params) throw new Error(`control "${name}" lists its params in another shape than "${def.extends}", which it extends`);
  return {
    ...inherited,
    ...def,
    params,
    needs: join("needs"),
    requiresParams: join("requiresParams"),
    ancestors: [def.extends, ...(base.ancestors || [])],
  };
}

// Plugin -> the controls of its own that did not say why the shell's would
// not do.
const UNEXPLAINED = {};
export function unexplainedControls() {
  return Object.fromEntries(Object.entries(UNEXPLAINED).map(([id, names]) => [id, [...names]]));
}

// The accessor an item is handed: the property's methods, bound to one
// instance and one key. Created on demand -- instances stay plain data.
export function bindProperty(item, key, api) {
  return bindSpec(ITEM_TYPES[item.type].properties[key], { item, key, api });
}

// The same accessor over a spec that is not one of an item's own properties:
// an element of a list, an entry being edited in the library. `read`/`write`
// on the spec are what redirect it -- the same hook the settings item uses
// to put its values in the profile instead of in the item.
export function bindSpec(spec, { item = null, key = "", api = null, owner = null, step = null } = {}) {
  const def = valueTypeFor(spec);
  if (!def) throw new Error(`property "${key}" has unknown type "${spec.type}"`);
  // The methods are found on the type's own prototype, bound to this
  // accessor the first time each is asked for: most accessors are made to
  // read one value and never touch the rest, and a closure for every method
  // of every property of every item, on every redraw, was what an app's body
  // spent half its time on.
  const binding = Object.create(methodsOf(def));
  binding.item = item;
  binding.key = key;
  binding.params = paramsFor(spec);
  binding.api = api;
  binding.def = def;
  // Set for a property inside another's value (a field, a list element).
  binding.owner = owner;
  binding.step = step;
  return binding;
}

// A list can take its whole-list behavior from its element type.  The base
// definition remains `list`; the element only supplies behavior that needs
// to see the collection as a whole (for example, a text port for lyrics).
// Keep a stable definition for methodProtos' per-definition cache.
const listDefinitions = new WeakMap();
// The kind a list of an element type is carried as: always made from the
// element type's name, never declared (docs/drag-and-ports-proposal.md 4.2).
export const listKindOf = (elementType) => `list:${elementType}`;

export function valueTypeFor(spec) {
  const base = spec && VALUE_TYPES[spec.type];
  if (!base || spec.type !== "list") return base;
  noteListed(spec);
  const element = spec.each && VALUE_TYPES[spec.each.type];
  if (!element) return base;
  let result = listDefinitions.get(element);
  if (!result) {
    // What names the list as a preset (label, icon, sample, each) is not the
    // list's own: a generic list stays a list. A list keeping its elements as { id, value } is the list of the
    // value's type (its control, its preview, its add button).
    const { label, icon, sample, each, ...own } = element.list || {};
    result = { ...base, ...own, port: listKindOf(spec.each.type), methods: { ...base.methods, ...(own.methods || {}) } };
    listDefinitions.set(element, result);
  }
  return result;
}

// The list a port kind carries, as the spec of a plain list: `list:<element type>` is
// the list of that element, so nothing else has to be registered to tell which list it
// is. Null for any other kind.
export function listOfPortKind(kind) {
  if (typeof kind !== "string" || !kind.startsWith("list:")) return null;
  const name = kind.slice("list:".length);
  const def = VALUE_TYPES[name];
  // A list does not hold lists (a tree of values is a layer).
  if (!def || name === "list" || (def.ancestors || []).includes("list")) return null;
  return { ...(VALUE_TYPES.list?.defaults || {}), type: "list", each: { type: name, ...((def.list && def.list.each) || {}) } };
}

// The value types a port kind can lead to, as `[type name, definition]`: the registered ones,
// then the list of each element type that declares a `list` -- named "list", with the
// element in its `defaults`, so that it describes as a plain list of that element.
export function portTypes() {
  const out = Object.entries(VALUE_TYPES);
  for (const [name, def] of Object.entries(VALUE_TYPES)) {
    if (!def.list) continue;
    const spec = listOfPortKind(listKindOf(name));
    if (!spec || spec.each.type !== name) continue;
    out.push(["list", { ...valueTypeFor(spec), defaults: spec }]);
  }
  return out;
}

// A saved value is filed under the name of its type, and a saved list under "list:" and the
// type of what it is a list of. That is all a list preset needs to be found by: there is no
// value type of its own to register for it.
const LIST_PRESET = /^list:(.+)$/;
export const listPresetKey = (element) => `list:${element}`;

// What the list of an element type is called and shown as when it is kept as a preset (the
// element's `preset.list`: { label, icon }), or null when a list of it cannot be kept as one.
// A type says it in `preset.list`; any other a list keeps (keptOf) is called by the type's own label and icon.
export const listPresetOf = (def) => {
  if (!def) return null;
  if (def.preset && def.preset.list && def.preset.list.label) return def.preset.list;
  const kept = def.label && !(def.ancestors || []).includes("list") && VALUE_TYPES.list !== def;
  return kept ? { label: def.label, icon: def.icon } : null;
};
// The types some list is of (a property, a field, a list bound): the lists offered as presets (presetTypes) are
// theirs and those whose type says how its list is called.
const LISTED = new WeakSet();
const noteListed = (spec) => {
  const def = spec && spec.each && VALUE_TYPES[spec.each.type];
  if (def) LISTED.add(def);
};

// What a type key stands for as a spec: the type itself, or for a list preset the plain list of
// its element. Null for a key that is neither (a list whose element does not say it can be
// kept as a list, `preset.list`, is not one).
export function presetSpecOf(key) {
  if (typeof key !== "string" || !key) return null;
  if (VALUE_TYPES[key]) return { type: key };
  const named = LIST_PRESET.exec(key)?.[1];
  const element = named;
  const def = element && VALUE_TYPES[element];
  if (!listPresetOf(def)) return null;
  return { type: "list", each: { type: element, ...((def.list && def.list.each) || {}) } };
}

// The definition behind a type key: the registered type, or for a list preset the list as its
// element describes it, with the label and icon the element gives its list as a preset.
const listPresetDefs = new WeakMap();
export function presetTypeDef(key) {
  if (VALUE_TYPES[key]) return VALUE_TYPES[key];
  const spec = presetSpecOf(key);
  if (!spec) return undefined;
  const element = VALUE_TYPES[spec.each.type];
  let def = listPresetDefs.get(element);
  if (!def) {
    const own = element.list || {};
    const named = listPresetOf(element);
    const base = VALUE_TYPES.list || {};
    def = {
      ...valueTypeFor(spec),
      name: key,
      label: named.label,
      icon: named.icon || base.icon,
      sample: own.sample || { default: [] },
      defaults: { ...(base.defaults || {}), each: spec.each },
      ancestors: ["list", ...(base.ancestors || [])],
      listOf: spec.each.type,
    };
    listPresetDefs.set(element, def);
  }
  return def;
}

// Every type a value can be saved as: the registered ones, and the list of each element that
// can be kept as a list. `[key, definition]`, like Object.entries(VALUE_TYPES).
export function presetTypes() {
  const out = Object.entries(VALUE_TYPES);
  for (const [name, def] of Object.entries(VALUE_TYPES)) {
    if ((def.preset?.list?.label || LISTED.has(def)) && listPresetOf(def)) out.push([listPresetKey(name), presetTypeDef(listPresetKey(name))]);
  }
  return out;
}

// What a property is saved as: the type, or for a list of something that can be kept as a
// list, that list's key.
export function presetTypeFor(spec) {
  if (spec && spec.type === "list" && spec.each?.type && listPresetOf(VALUE_TYPES[spec.each.type])) {
    return listPresetKey(spec.each.type);
  }
  return (spec && spec.type) || "";
}

const methodProtos = new WeakMap();
function methodsOf(def) {
  let proto = methodProtos.get(def);
  if (!proto) {
    proto = {};
    for (const [method, fn] of Object.entries(def.methods)) {
      Object.defineProperty(proto, method, {
        configurable: true,
        get() {
          const bound = (...args) => fn(this, ...args);
          Object.defineProperty(this, method, { value: bound, configurable: true, writable: true });
          return bound;
        },
        // Assigned over, as a plain property would be.
        set(value) {
          Object.defineProperty(this, method, { value, configurable: true, writable: true });
        },
      });
    }
    methodProtos.set(def, proto);
  }
  return proto;
}

// A descriptor for such a spec: what every control is handed, whether the
// value belongs to an item, to a list, or to a row in the database.
//
// Two rules for a spec built on the fly, both of them consequences of the
// same thing -- a control keeps the descriptor it was rendered with, and
// only re-reads through it:
//
//   `read`/`write` must reach for the value when they are called rather
//   than close over a copy of it, or an edit will be computed from
//   whatever the value was when the control was first drawn;
//
//   `key` must change when the descriptor starts pointing somewhere else
//   (a different element of a list, a different row), because the renderer
//   reuses the DOM for an unchanged key and the old handlers with it.
//
// An item's own properties need neither: their binding is (item, key) and
// reads live, and their key is the property name.
export function describe(spec, { item = null, key = "", api = null, label = "" } = {}) {
  const property = bindSpec(spec, { item, key, api });
  return {
    key,
    label,
    type: spec.type,
    params: spec,
    value: property.get(),
    property,
    control: controlFor(spec),
    readonly: Boolean(spec.readonly),
    api,
  };
}

// The descriptor of a property that is already bound -- a field or a list
// element, which come from their owner (`field`, `element`) and not from a
// spec to be bound afresh. Its params are the property's, type defaults
// included.
export function describeProperty(property, { key = property.key, label = "", params: extra = null } = {}) {
  // `extra` is what the place that draws it adds to the property's own
  // params: a control's settings that only that place knows.
  const params = extra ? { ...property.params, ...extra } : property.params;
  return {
    key,
    label,
    type: params.type,
    params,
    value: property.get(),
    property,
    control: controlFor(params),
    readonly: Boolean(params.readonly),
    api: property.api,
  };
}

// Which control a spec ends up using: its own choice, or the type's default.
export function controlFor(spec) {
  const def = valueTypeFor(spec);
  return CONTROLS[spec.control || (def && def.defaultControl)] || null;
}

// ---- which controls can show a value ------------------------------------------------------------------------
// What is asked of the registry is "which controls can show a value of this spec": the controls it names as its own and
// the ones whose needs its methods answer. The answer is worked out from what the types and the controls declare, so a
// control a plugin registers is found without anyone listing it. The two tables below are kept until a type is
// registered again.
let commonMethodNames = null;
let claimedControls = null;

// The methods every value type has (get, set, ...): a control that asks only for them fits anything, so it says
// nothing about this value (a preset picker, say) and is not offered.
function commonMethods() {
  if (commonMethodNames) return commonMethodNames;
  const all = Object.values(VALUE_TYPES).map((def) => Object.keys(def.methods || {}));
  commonMethodNames = new Set(all.length ? all.reduce((acc, names) => acc.filter((one) => names.includes(one))) : []);
  return commonMethodNames;
}

// Which types name a control as their own: its preview's, its default control, and for a list of them the list's. A
// control another type has made for itself (a picture list's tiles, a tag list's badges) is that type's, not offered
// for a value of any other.
function claimedBy() {
  if (claimedControls) return claimedControls;
  claimedControls = new Map();
  const claim = (control, owner) => control && (claimedControls.get(control) || claimedControls.set(control, new Set()).get(control)).add(owner);
  for (const [name, def] of Object.entries(VALUE_TYPES)) {
    claim(def.preview && def.preview.control, name);
    claim(def.preview && def.preview.edit, name);
    claim(def.defaultControl, name);
    claim(def.list && def.list.defaultControl, `list:${name}`);
    claim(def.list && def.list.preview && def.list.preview.control, `list:${name}`);
  }
  return claimedControls;
}

// A control that writes the value: it asks for a way to change it.
const WRITING_METHOD = /^(set|toggle|append|clear|remove|move)/;
const writesValue = (control) => (control.needs || []).some((method) => WRITING_METHOD.test(method));

// The shell's own list card, whose entries use their element type's control: what any list can be shown with.
const LIST_CONTROL = "listof";

// The controls a value type names as its own: its preview's, its default control, those of what it derives from, and
// for a list the ones its element names for its list.
export function ownControlsOf(spec) {
  const def = valueTypeFor(spec);
  if (!def) return [];
  const element = spec.each ? VALUE_TYPES[spec.each.type] : null;
  return [
    def.preview && def.preview.control,
    def.preview && def.preview.edit,
    def.defaultControl,
    ...(def.ancestors || []).map((one) => VALUE_TYPES[one]?.defaultControl),
    element && element.list && element.list.defaultControl,
    element && element.list && element.list.preview && element.list.preview.control,
  ].filter(Boolean);
}

// The names of the controls that can show a value of this spec (its `type`, and for a list its `each`): those it names
// as its own (and for a list the shell's list card), and any of the shell's whose needs its methods answer beyond what
// every type answers -- unless another type has made that control for itself. A value with a structure (a list, a
// layer, a record of fields) is shown only by what it names, since every list or layer answers the same methods.
// `writable: false`: where the value cannot be written, none that writes it.
export function controlsFor(spec, { writable = true } = {}) {
  const def = valueTypeFor(spec);
  if (!def) return [];
  const methods = def.methods || {};
  const base = commonMethods();
  const own = ownControlsOf(spec);
  const isList = spec.type === "list";
  const fits = (name) => {
    const control = CONTROLS[name];
    // A standalone control is for the type that names it (its preview, its default), never for another.
    if (!control || (control.standalone && !own.includes(name))) return false;
    if (!(control.needs || []).every((method) => typeof methods[method] === "function")) return false;
    if ((control.requiresParams || []).some((param) => spec[param] === undefined)) return false;
    return writable || !control.writes;
  };
  const structured = isList || Boolean(def.fields) || [spec.type, ...(def.ancestors || [])].some((one) => one === "layer" || one === "list");
  const matched = structured
    ? (isList ? [LIST_CONTROL] : [])
    : Object.entries(CONTROLS)
        // A plugin's own control (a JSON document, a score) is offered only where its type names it.
        .filter(([name, control]) => (control.source || "core") === "core" && (control.needs || []).some((method) => !base.has(method)) && !claimedBy().has(name))
        .map(([name]) => name);
  return [...new Set([...own, ...matched])].filter((name) => name && fits(name));
}

// The control a value is drawn with where nothing names one (docs/media-cards-split-proposal.md 4.2): what the place
// prefers (`prefer`: a preview's, in order) and the type's default first, the first of them that fits; else, of the
// rest that fit, in the order of their names (never the order they were registered in, so a plugin added changes no
// screen), one that writes where the value can be written; where it cannot, only one that shows fits. A
// spec that names its control (`control`) is drawn with it. `locked`: no control that shows fits, so the one that
// writes is drawn and the shell keeps it from writing (a text, a number), as before.
export function chooseControl(spec, { writable = true, prefer = [] } = {}) {
  if (spec && spec.control && CONTROLS[spec.control]) return { name: spec.control, locked: !writable && CONTROLS[spec.control].writes };
  const def = valueTypeFor(spec);
  if (!def) return { name: "", locked: false };
  const preferred = [...new Set([...prefer, def.defaultControl].filter((name) => name && CONTROLS[name]))];
  const fits = controlsFor(spec, { writable });
  const others = fits.filter((name) => !preferred.includes(name)).sort();
  const picked = preferred.find((name) => fits.includes(name)) || (writable && others.find((name) => CONTROLS[name].writes)) || others[0];
  if (picked) return { name: picked, locked: false };
  return { name: preferred[0] || "", locked: !writable && Boolean(preferred[0] && CONTROLS[preferred[0]].writes) };
}

// A skin is a name and a label. The look is a [data-skin="<name>"] block in
// a stylesheet -- the shell's skins.css, or a plugin's own -- so there is
// nothing to register but the fact that the name exists and what to call it
// in the settings.
export function registerSkin(name, def = {}) {
  if (SKINS[name]) throw new Error(`skin "${name}" is already registered`);
  if (!def.label) throw new Error(`skin "${name}" needs a label`);
  SKINS[name] = { ...def, name, source: registrationSource || "core" };
  return SKINS[name];
}

// `needs`: the backend services the permission's functions reach (the names
// server.hasService answers for: "comfy", "fs", ...). A plugin that asks for
// a permission whose service is not there is not loaded (plugins.loadPlugins).
const PERMISSION_NEEDS = new Map();
export function registerPermission(name, factory, { needs = [] } = {}) {
  if (!/^[a-z]+:[a-z]+$/.test(name)) {
    throw new Error(`permission "${name}" must look like "namespace:verb"`);
  }
  if (PERMISSIONS[name]) throw new Error(`permission "${name}" is already registered`);
  if (!Array.isArray(needs) || needs.some((one) => typeof one !== "string")) throw new Error(`permission "${name}": needs must be a list of service names`);
  PERMISSIONS[name] = factory;
  PERMISSION_NEEDS.set(name, Object.freeze([...needs]));
  return factory;
}

/** The services a registered permission needs, or null for one not registered (yet). */
export const permissionNeeds = (name) => PERMISSION_NEEDS.get(name) ?? null;

// Whether a type can be opened on its own: as a window of its own, with
// nothing else around it to hand it what it needs. Nothing can be worked out
// from an item's shape -- the clock declares no permissions and one property,
// and can be opened; core.missing declares plenty and cannot -- so the type
// says so: `standalone: true`. One that says nothing is a screen or a part
// of another item (a picker, an owned editor), reached from what it belongs
// to. Every standalone type is an app of its own (see "apps" in core), unless
// it says `app: false`: it is then openable on its own, but not listed as an app.
export const isStandalone = (def) => Boolean(def && def.standalone === true);

// Only what is intrinsic to the definition is checked here. Anything that
// points at another type is checked by validateRegistry() instead: whoever
// registers first must not be punished for it, since a plugin may own a
// type that another plugin registers later.
export function registerItemType(name, def) {
  if (ITEM_TYPES[name]) throw new Error(`item type "${name}" is already registered`);
  if (typeof def.body !== "function") throw new Error(`item type "${name}" has no body()`);
  for (const [key, spec] of Object.entries(def.properties || {})) {
    if (!spec || !spec.type) throw new Error(`item type "${name}" property "${key}" has no type`);
    noteListed(spec);
  }
  ITEM_TYPES[name] = {
    permissions: [],
    properties: {},
    // What it looks like in a window's title bar and in a launcher. A type
    // that says nothing gets the plain window, so every item has one.
    icon: ICONS.app,
    ...def,
    source: registrationSource || "core",
  };
  return ITEM_TYPES[name];
}

// The built-in app of a type, with what it is opened with:
//   name        what it is called, when that is not the type's label
//   icon        when it is not the type's
//   layout      a launch spec: where its windows go ("self" is the type's
//               item, { owned: key } one it holds, { add: type, tag } another)
//   props       values for the item's own properties at launch
//   defaultItem the type new windows of the frame are
//   keep        the item's properties the app keeps between launches
//   excludeHistory  its edits are left out of the operation history
// Only what is declared is an app: a type that can be opened on its own
// (`standalone`, from the Item Catalog, as an app that has not been kept) is
// none until an app is declared for it. A plugin declares its apps as data in
// its manifest (`apps`); what a plugin builds in code, and the shell's own
// types, register them here.
export function registerApp(type, def = {}) {
  if (typeof type !== "string" || !type) throw new Error("an app needs the item type it is the app of");
  if (APPS[type]) throw new Error(`app "${type}" is already registered`);
  APPS[type] = { ...def, type, source: registrationSource || "core" };
  return APPS[type];
}

// Run once every registration has happened. Returns the problems it found
// rather than throwing on the first one, so a broken type can be reported
// (and later disabled) without taking the shell down with it.
export function registryProblems() {
  const problems = [];
  const found = (source, message) => problems.push({ source: source || "core", message });
  // What a value type says about itself has to hold together: the control it
  // is drawn with exists and can be asked what it asks, a field's and an
  // element's types and controls are real, and a port is a kind or nothing.
  const controlFits = (source, where, control, typeName) => {
    const found2 = (message) => found(source, message);
    const type = VALUE_TYPES[typeName];
    if (!type) return;
    const wanted = CONTROLS[control];
    if (!wanted) return found2(`${where} wants unknown control "${control}"`);
    const missing = (wanted.needs || []).filter((method) => typeof type.methods[method] !== "function");
    if (missing.length) found2(`${where}: control "${control}" needs ${missing.join(", ")}, which value type "${typeName}" does not implement`);
  };
  // The fields of a value are a flat list of properties (see BASE_METHODS):
  // a field that names a section, or one whose type is nobody's, has no way
  // to be shown or carried.
  // A port kind can have at most one value type that declares `preview`:
  // shared kinds (such as "text") do not declare one.
  const previewByKind = new Map();
  for (const [name, def] of Object.entries(VALUE_TYPES)) {
    // The list keeps the ids of its elements: a type does not name a key of its own.
    if ("identity" in def) found(def.source, `value type "${name}" declares an identity; a list keeps its elements' ids`);
    // How an entry is carried is said by the type of the element (port,
    // portKindOf, portRead, portGroup...), never by the list around it.
    if ("entryPort" in def) {
      found(def.source, `value type "${name}" declares entryPort; say how an entry is carried on the type of the element`);
    }
    if ("portControl" in def) {
      found(def.source, `value type "${name}" declares portControl; use preview`);
    }
    if (def.preview !== undefined) {
      if (typeof def.port !== "string" || !def.port) {
        found(def.source, `value type "${name}" declares preview without a port kind`);
      } else if (previewByKind.has(def.port)) {
        found(def.source, `value type "${name}" declares preview for port kind "${def.port}", which "${previewByKind.get(def.port)}" already previews`);
      } else {
        previewByKind.set(def.port, name);
      }
      if (!def.preview || typeof def.preview !== "object" || Array.isArray(def.preview)) {
        found(def.source, `value type "${name}" has an invalid preview`);
      } else if (typeof def.preview.control === "string") {
        controlFits(def.source, `value type "${name}" preview`, def.preview.control, name);
        // `edit`: the control that draws it where it may be written. The preview's control only shows the value
        // and this one writes it (a control is one or the other), so the two are different controls.
        if (def.preview.edit !== undefined) {
          controlFits(def.source, `value type "${name}" preview.edit`, def.preview.edit, name);
          if (CONTROLS[def.preview.control] && CONTROLS[def.preview.control].writes) found(def.source, `value type "${name}": preview control "${def.preview.control}" writes the value; it only shows it, and \`edit\` is the one that writes`);
          if (CONTROLS[def.preview.edit] && !CONTROLS[def.preview.edit].writes) found(def.source, `value type "${name}": preview.edit "${def.preview.edit}" does not write the value (\`writes: false\`)`);
        }
      } else if (!Array.isArray(def.preview.layout) && typeof def.preview.build !== "function") {
        found(def.source, `value type "${name}" preview needs a control or layout`);
      }
    }
    for (const [field, spec] of Object.entries(def.fields || {})) {
      if (!spec || !VALUE_TYPES[spec.type]) {
        found(def.source, `value type "${name}" field "${field}" has no registered type`);
      }
      for (const banned of ["section", "sections", "group"]) {
        if (spec && banned in spec) {
          found(def.source, `value type "${name}" field "${field}" names a ${banned}; the fields of a value are flat`);
        }
      }
    }
  }
  // The list of an element is checked as the type it is: its preview needs the kind it is
  // carried as, a kind is previewed by one type only, and the control it is drawn with can be
  // asked what it asks.
  for (const [name, def] of Object.entries(VALUE_TYPES)) {
    const own = def.list;
    if (!own) continue;
    const where = `the list of value type "${name}"`;
    const listDef = valueTypeFor({ type: "list", each: { type: name } });
    if (own.preview !== undefined) {
      const kind = listKindOf(name);
      if (previewByKind.has(kind)) {
        found(def.source, `${where} declares preview for port kind "${kind}", which "${previewByKind.get(kind)}" already previews`);
      } else {
        previewByKind.set(kind, `the list of ${name}`);
      }
      if (!own.preview || typeof own.preview !== "object" || Array.isArray(own.preview)) {
        found(def.source, `${where} has an invalid preview`);
      } else if (typeof own.preview.control === "string") {
        const wanted = CONTROLS[own.preview.control];
        if (!wanted) found(def.source, `${where} preview wants unknown control "${own.preview.control}"`);
      } else if (!Array.isArray(own.preview.layout) && typeof own.preview.build !== "function") {
        found(def.source, `${where} preview needs a control or layout`);
      }
    }
    if (own.port !== undefined) {
      found(def.source, `${where} declares a port; the kind of a list is made from its element (list:${name})`);
    }
    const wantedControl = CONTROLS[listDef.defaultControl];
    if (!wantedControl) {
      found(def.source, `${where} wants unknown control "${listDef.defaultControl}"`);
    } else {
      const missing = (wantedControl.needs || []).filter((method) => typeof listDef.methods[method] !== "function");
      if (missing.length) found(def.source, `${where}: control "${listDef.defaultControl}" needs ${missing.join(", ")}, which a list does not implement`);
    }
  }
  // A list is a list of values, each addressable: the list keeps each as { id, value } (keptOf); a list of
  // links is told by the items. A property that holds an array nobody addresses -- a list of lists, a list of
  // nothing said -- is not a list but data (the `data` type).
  const addressable = (spec) => {
    const type = VALUE_TYPES[spec.type];
    if (!type || (spec.type !== "list" && !derivesFrom(spec.type, "list"))) return true;
    // A list of the items it links to: each is told apart by the item it is.
    if (spec.link === true && spec.itemType) return true;
    const each = paramsFor(spec).each;
    // A list type of its own that holds whatever list it is given (list.any) says what it is by its name.
    if (!each && spec.type !== "list") return true;
    return Boolean(each && keptOf(each.type));
  };
  for (const [name, def] of Object.entries(VALUE_TYPES)) {
    for (const [field, spec] of Object.entries(def.fields || {})) {
      if (!addressable(spec)) {
        found(def.source, `value type "${name}" field "${field}" is a list whose elements a list cannot keep; use the data type`);
      }
    }
  }
  for (const [name, def] of Object.entries(ITEM_TYPES)) {
    for (const [key, spec] of Object.entries(def.properties || {})) {
      if (!addressable(spec)) {
        found(def.source, `item type "${name}" property "${key}" is a list whose elements a list cannot keep; use the data type`);
      }
    }
    for (const permission of def.permissions) {
      if (!(permission in PERMISSIONS)) {
        found(def.source, `item type "${name}" wants unknown permission "${permission}"`);
      }
    }
    // One window of a larger app names the dashboard that is that app's
    // body -- which has to exist, or the type is listed nowhere at all.
    if (def.partOf !== undefined && !ITEM_TYPES[def.partOf]) {
      found(def.source, `item type "${name}" is part of unknown app "${def.partOf}"`);
    }
    for (const [key, spec] of Object.entries(def.properties)) {
      const type = valueTypeFor(spec);
      if (!type) {
        found(def.source, `item type "${name}" property "${key}" has unknown type "${spec.type}"`);
        continue;
      }
      // A ref is a link and says so (`link: true`): it names an item that exists on its
      // own. A readonly ref only shows where something points; it relates nothing.
      if (derivesFrom(spec.type, "ref") && !spec.readonly && spec.link !== true) {
        found(def.source, `item type "${name}" property "${key}" is a ref that does not link (link: true)`);
      }
      // A slot an app is linked into (see core, app links): a ref to an
      // app of a named type.
      if (spec.link === true) {
        if (!(derivesFrom(spec.type, "ref") || derivesFrom(spec.type, "list")) || !spec.itemType) {
          found(def.source, `item type "${name}" property "${key}" is a link but not a ref or list with an itemType`);
        }
        for (const held of typeof spec.itemType === "function" ? [] : [].concat(spec.itemType || [])) {
          if (!ITEM_TYPES[held]) found(def.source, `item type "${name}" property "${key}" links to unknown type "${held}"`);
        }
      }
      // What was once a child of its owner is not any more: say so at start-up.
      if (spec.owns || spec.linkedToOwner || derivesFrom(spec.type, "children")) {
        found(def.source, `item type "${name}" property "${key}" is owned or owner-linked: nothing is owned by another item now (use link: true and a window of its own)`);
      }

      // Control fit, checked by method set rather than by type name: a
      // control works with any property that can answer what it asks.
      const wanted = spec.control || type.defaultControl;
      const control = CONTROLS[wanted];
      if (!control) {
        found(def.source, `item type "${name}" property "${key}" wants unknown control "${wanted}"`);
        continue;
      }
      const missing = control.needs.filter((method) => typeof type.methods[method] !== "function");
      if (missing.length) {
        found(def.source, 
          `control "${wanted}" needs ${missing.join(", ")}, which value type "${spec.type}" does not implement`
        );
      }
      const withDefaults = paramsFor(spec);
      const absent = control.requiresParams.filter((param) => withDefaults[param] === undefined);
      if (absent.length) {
        found(def.source, 
          `item type "${name}" property "${key}" uses "${wanted}", which needs ${absent.join(", ")}`
        );
      }
    }
  }

  for (const [name, def] of Object.entries(VALUE_TYPES)) {
    controlFits(def.source, `value type "${name}"`, def.defaultControl, name);
    // The control an element of a list of it is drawn with, where the list names none.
    if (def.elementControl) controlFits(def.source, `value type "${name}" as an element`, def.elementControl, name);
    if (def.port !== undefined && def.port !== false && typeof def.port !== "string") {
      found(def.source, `value type "${name}" has a port that is neither a kind nor false`);
    }
    for (const [field, spec] of Object.entries(def.fields || {})) {
      if (spec && VALUE_TYPES[spec.type]) {
        controlFits(def.source, `value type "${name}" field "${field}"`, spec.control || VALUE_TYPES[spec.type].defaultControl, spec.type);
      }
    }
    const each = (def.defaults || {}).each;
    if (each) {
      if (!VALUE_TYPES[each.type]) found(def.source, `value type "${name}" holds elements of unknown type "${each.type}"`);
      else controlFits(def.source, `value type "${name}" element`, each.control || VALUE_TYPES[each.type].defaultControl, each.type);
    }
  }
  // What is shown has words, in every language the shell speaks: a label with
  // no translation reads as its own key.
  const tables = i18n ? i18n.translationTables() : null;
  if (tables) {
    const languages = ["ja", "en"];
    // Check every registered string, including ones used only by scripts or
    // dynamic controls, not just the labels exposed by the registry.
    const keys = new Set(languages.flatMap((lang) => Object.keys(tables[lang] || {})));
    for (const key of keys) {
      const lacking = languages.filter((lang) => typeof (tables[lang] || {})[key] !== "string" || !(tables[lang] || {})[key].trim());
      if (lacking.length) found("translations", `translation "${key}" is missing in ${lacking.join(", ")}`);
    }
    const labelled = (source, where, key) => {
      if (typeof key !== "string" || !key) return;
      const lacking = languages.filter((lang) => !(tables[lang] || {})[key]);
      if (lacking.length) found(source, `${where} has the label "${key}", which has no translation in ${lacking.join(", ")}`);
    };
    for (const [name, def] of Object.entries(ITEM_TYPES)) {
      labelled(def.source, `item type "${name}"`, def.label);
      for (const [key, spec] of Object.entries(def.properties || {})) labelled(def.source, `item type "${name}" property "${key}"`, spec.label);
    }
    for (const [name, def] of Object.entries(VALUE_TYPES)) labelled(def.source, `value type "${name}"`, def.label);
    for (const [name, def] of Object.entries(VALUE_TYPES)) if (def.preset && def.preset.list) labelled(def.source, `the preset list of value type "${name}"`, def.preset.list.label);
    for (const [name, def] of Object.entries(CONTROLS)) labelled(def.source, `control "${name}"`, def.label);
  }
  return problems;
}

// The same, as sentences.
export const validateRegistry = () => registryProblems().map((one) => one.message);

// An item is handed exactly the namespaces its type declared, and nothing
// else -- an item without window:write has no method to edit the layout.
// What every item has, whatever it declared: what its connections give it (the
// items the user -- or the app's layout -- connected to it). Namespace -> factory,
// registered once by the shell; a permission with the same namespace is merged
// over it, so `items:read` widens `items.get` from what is connected to every item.
const BASE_APIS = [];
export function registerBaseApi(namespace, factory) {
  BASE_APIS.push([namespace, factory]);
}

export function grantApi(def, ctx) {
  const api = {};
  for (const [namespace, factory] of BASE_APIS) api[namespace] = Object.assign(api[namespace] || {}, factory(ctx));
  for (const permission of def.permissions || []) {
    const factory = PERMISSIONS[permission];
    const [namespace] = permission.split(":");
    api[namespace] = Object.assign(api[namespace] || {}, factory(ctx));
  }
  return api;
}

// The api of an item as its own code has it, for a read-through value that is
// read from outside the item (a port, a link) and so has no api of its own to
// be handed: a value worked out from what the item is connected to reads it
// through the item's connections, as the item's body would.
const selfApis = new WeakMap();
export function selfApi(item) {
  const def = item && ITEM_TYPES[item.type];
  if (!def) return null;
  if (!selfApis.has(item)) selfApis.set(item, grantApi(def, { windowId: null, itemId: item.id }));
  return selfApis.get(item);
}

// What a spec amounts to once the type has had its say: a derived type's
// fixed parameters, with the property's own on top. One place, so a value
// is coerced, defaulted and formatted under the same parameters wherever it
// is read.
export function paramsFor(spec) {
  const def = VALUE_TYPES[spec.type];
  const given = !def || !def.defaults ? spec : { ...def.defaults, ...spec };
  // A list says what it is a list of, and the element says what its entries are given when
  // they are listed (`list.each`: a placeholder, say).
  const extra = spec.type === "list" && spec.each ? VALUE_TYPES[spec.each.type]?.list?.each : null;
  return extra ? { ...given, each: { ...extra, ...spec.each } } : given;
}

// defaultFor and formatValue are the values module's (shell/values).


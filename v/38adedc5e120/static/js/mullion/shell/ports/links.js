/* ports: moved out of core.js (docs/wiki/migration.md). */
import { ITEM_TYPES, VALUE_TYPES, bindElement, bindEntryValue, keepsEntries, bindProperty, bindSpec, describe, derivesFrom, grantApi, listOfPortKind, valueTypeFor, MAX_NESTING, registerPart, getItem, itemLabel, registerReceiver } from "./deps.js";

// What ports says: "change" after a link or a value written through a port
// ({ links }: whether the links themselves changed).
let portsChanged = () => {};
export function connectEvents(emit) {
  portsChanged = (change) => emit("change", change);
}

// What ports asks of shares (the shares module hands it in: it stands on ports,
// so ports cannot ask for it by name). A property that shares another is that
// one (sharedFrom, underShare); a link put into it ends the share.
let shareLookup = { sharedFrom: () => null, underShare: (port) => port, releaseShareAt: () => {} };
export function setShareLookup(lookup) {
  shareLookup = { ...shareLookup, ...lookup };
}

// What ports puts into others: its part of a layout file, and what it offers where
// a port is put down.
export function registerWithOthers() {
  registerReceiver("ports", { carries: "port", order: 20, offer: offerPort });
  // ports: which properties follow which. Only links between items still here;
  // read as written otherwise (syncLinks drops one that cannot be followed).
  registerPart("links", {
    save: () =>
      links
        .filter((one) => getItem(one.to.item) && fromHere(one.from))
        .map((one) => ({ to: portAddress(one.to), from: portAddress(one.from), ...(one.group ? { group: portAddress(one.group) } : {}) })),
    load(saved) {
      // A link from a source (`from: { source }`, before sources were named by properties) is dropped here;
      // so is a share kept among the links (`share: true`, before shares had their own part).
      const port = (value) =>
        value && typeof value.item === "string" && typeof value.key === "string"
          ? portAddress({ item: value.item, key: value.key, path: value.path })
          : null;
      links = (Array.isArray(saved) ? saved : [])
        .filter((one) => !(one && one.share))
        .map((one) => ({ to: port(one && one.to), from: port(one && one.from), ...(port(one && one.group) ? { group: port(one.group) } : {}) }))
        .filter((one) => one.to && one.from && getItem(one.to.item) && fromHere(one.from));
    },
  });
  registerPart("presets", {
    save: () => presetOrigins.filter((one) => getItem(one.to.item)).map((one) => ({ to: portAddress(one.to), id: one.id, type: one.type })),
    load(saved) {
      const known = (one) => one && one.to && typeof one.to.item === "string" && typeof one.to.key === "string" && Number.isFinite(one.id) && typeof one.type === "string" && getItem(one.to.item);
      presetOrigins = (Array.isArray(saved) ? saved : []).filter(known).map((one) => ({ to: portAddress(one.to), id: one.id, type: one.type }));
    },
  });
}

// ---- the preset a property was loaded from -------------------------------
// Which saved value a port's value was taken from: { to, id, type }. Not a link -- the value is the
// item's own and stays so as it is edited -- only what "overwrite" would overwrite. It goes when the
// value stops being that preset's (another put there, a link or a share made, emptied, released).
// `key` may be ROOT_PRESET, which is no property: the presets of an item as a whole (an app's).
let presetOrigins = [];
export const ROOT_PRESET = "@preset";

export function presetOrigin(port) {
  const at = port && shareLookup.underShare(port);
  const found = at && presetOrigins.find((one) => samePort(one.to, at));
  return found ? { id: found.id, type: found.type } : null;
}

// `from` is { id, type }, or null: the value there now is no preset's. The presets of an item as a
// whole write its properties, so what those were loaded from is forgotten with it.
export function setPresetOrigin(port, from) {
  const at = shareLookup.underShare(port);
  if (!dropOriginAt(at) && !from) return false;
  if (from) {
    if (at.key === ROOT_PRESET) presetOrigins = presetOrigins.filter((one) => one.to.item !== at.item);
    presetOrigins.push({ to: portAddress(at), id: from.id, type: from.type });
  }
  portsChanged({ links: false });
  return true;
}

function dropOriginAt(to) {
  const before = presetOrigins.length;
  presetOrigins = presetOrigins.filter((one) => !samePort(one.to, to));
  return presetOrigins.length !== before;
}

// Emptied, or gone with the entry it was: nothing of the preset is left there.
function pruneOrigins() {
  presetOrigins = presetOrigins.filter((one) => {
    if (!getItem(one.to.item)) return false;
    if (one.to.key === ROOT_PRESET) return true;
    const found = portSpec(one.to);
    if (!found) return false;
    const value = found.property ? found.property.get() : found.read();
    return !(value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length));
  });
}

// Whether what a link comes from is still here.
const fromHere = (from) => Boolean(from && getItem(from.item));

export function portIsEntry(address) {
  const node = address && address.item ? portSpec(address) : null;
  return Boolean(node && node.element);
}

// ---- ports: one property's value, carried to another --------------------
// A control showing a value worth taking somewhere else -- a prompt, the
// text an editor puts together -- carries a grip. Taking hold of it is
// property move mode: every other control on screen that could take the
// value offers guides, the way every window offers its own while one is
// being dragged. Two of them, because there are two things to want. Paste
// puts the value there once, and nothing joins the two afterwards. Link
// makes the one follow the other from then on: the detailed work is done in
// an app made for it, and the place that uses the result only holds a link.
//
// A port is a property, addressed as (item, key) -- the one address that
// still means something after the layout is reloaded -- and, to go inside
// its value, a path of steps: {item, key, path: [step, ...]}. A step is an
// element of a list, by the id the list keeps it under ({ id, value }), or a
// field of a value, by name (`fields`); which one it is, is for the type
// where the walk stands to say. A path that does not lead anywhere is not a
// port. What a port carries is its value, read the way any reader reads it,
// so a read-through property (the prompt editor's result) is as good a
// source as a stored one. What may receive is narrower: a stored property
// that is not read-only. An output preview is something to take from,
// never to put into.
//
// What a value is, for carrying, is its kind: "text" for anything derived
// from string, or whatever a type or spec names (`port`). A target takes
// its own kind and any it lists in `portAccepts`; between kinds a plugin
// may register a conversion -- a list of prompts read as text is the
// prompt it adds up to. A kind with no way across is not offered a guide.
//
// The way a value of a type is carried is said by the type, wherever the
// value stands -- on an item, in a field, as an element of a list
// (docs/drag-and-ports-proposal.md 4.4):
//   port                  the kind it is carried as
//   portKindOf(value)     the kind, when it depends on the value
//   portAccepts           every kind it takes (default: its own kind); [] for
//                         one that is only taken from, "*" for any kind
//   portRead(value, item) what it carries (default: itself); the item for an
//                         entry that brings things kept beside it
//   portUnwrap(value)     {kind, value} it holds: carried as that where its own
//                         kind is not taken, and taking that kind too
//   portWrite(value, kind, entry, fromKind)  the stored value, made from what
//                         is carried to it; `entry` is the entry it goes into
//                         when the value is a list's element (default: the
//                         value as the type reads it, with its
//                         `portKeep` kept; the list keeps the id)
//   portKeep: [key]       what belongs to an entry's place, not to its value
//   fields                a field with a kind of its own is a port of its own
// and, for the type of a list's element:
//   portGroup(entry)      which entries may trade places by the move guide:
//                         only those that give the same answer
//
// A list says nothing about how its entries are carried: the type of its
// element does (a list type that still declares `entryPort` is refused at
// start-up, see registryProblems).
//
// A type that holds whatever is carried to it -- a preview -- takes every
// kind (`portAccepts: "*"`) and keeps the kind with the value: `portWrite`
// makes the stored value from (value, kind), `portRead` gives back what is
// carried out again, and `portKindOf` says, from the stored value, what
// kind that is.
let links = []; // [{to: {item, key, path?}, from: {item, key, path?}}]

// Links set without saying so (a launch layout puts its links in place, and
// the launch redraws once at the end): those between the given items go,
// one link put in, all of them gone.
export function dropLinksAmong(itemIds) {
  links = links.filter((one) => !(itemIds.has(one.to.item) && itemIds.has(one.from.item)));
}

export function placeLink(to, from) {
  links = links.filter((other) => !samePort(other.to, to));
  links.push({ to: portAddress(to), from: portAddress(from) });
}

// What ports offers where a port is put down (carry): paste, and link -- shown but
// not usable when it would make a value follow itself.
function offerPort(to, carried) {
  const from = carried.address;
  // A group: what in it fits may be followed (a group link), beside taking the group as it is.
  // Not where the group itself is taken (a Preview), nor in where it is.
  const target = portSpec(to);
  const source = portSpec(from);
  const takesWhole = Boolean(target && source) && (acceptsAt(target).includes("*") || acceptsAt(target).includes(kindAt(source)));
  const grouped = !takesWhole && !within(to, from) && groupPlan(to, from).length
    ? [{ guide: "grouplink", icon: "collection", effect: "link", run: (held) => groupLinkPort(to, held.address) }]
    : [];
  // A list: what is carried, made into one of its elements by the element's type, added at its end ("add", over the
  // list's add button). Whoever shows the list may take the element its own way (the add's `put`).
  // A list of them carried (a tag list to a tag list, or what converts into one): all of them, at its end.
  if (!within(to, from) && elementsFrom(to, from) !== null) {
    grouped.push({ guide: "add", icon: "plus-lg", effect: "copy", place: "add", make: (held) => elementsFrom(to, held.address) || [], run: (held) => addToList(to, ...(elementsFrom(to, held.address) || [])) });
  }
  // A list of named values: a new one, added at its end and group-linked (its name the group's, its value a variable).
  if (!grouped.length && !within(to, from) && namedList(to) && groupMembers(from).length) {
    grouped.push({ guide: "grouplinkadd", icon: "plus-square", effect: "link", place: "add", run: (held) => groupLinkNew(to, held.address) });
  }
  // A layer: what is carried goes in as a new node -- on the layer itself at the end of its top (「Xとして追加」, X
  // the node's type, over the layer's add button: the layer's nodes keep their own guides); on a node, below it
  // (下に) or under it where it holds others (中に), as a copy (追加) or following what is carried (リンク).
  if (!within(to, from) && source) {
    const kind = kindAt(source);
    const top = insideOf(to, kind, "top");
    if (top) {
      const def = VALUE_TYPES[top.type];
      grouped.push({ guide: "addtop", icon: "plus-lg", effect: "copy", place: "add", as: def && def.label ? def.label : top.type, run: (held) => addInside(to, held.address, "top") });
    }
    for (const [how, icon] of [["below", "arrow-down"], ["inside", "arrow-return-right"]]) {
      const there = insideOf(to, kind, how);
      if (!there) continue;
      grouped.push({ guide: `add${how}`, icon, effect: "copy", run: (held) => addInside(to, held.address, how) });
      grouped.push({ guide: `link${how}`, icon: "link-45deg", effect: "link", run: (held) => addInside(to, held.address, how, { link: true }) });
    }
  }
  if (!routeBetween(to, from)) return grouped;
  return [
    ...grouped,
    { guide: "paste", icon: "clipboard-plus", effect: "copy", run: (held) => pastePort(to, held.address) },
    { guide: "link", icon: "link-45deg", effect: "link", disabled: !canLink(to, from), title: "mu.port.loops", run: (held) => linkPort(to, held.address) },
  ];
}

// For shares: a share made into a property that followed a link ends the link.
export function releaseLinkAt(to) {
  links = links.filter((other) => !samePort(other.to, to));
  dropOriginAt(to);
}

export function clearLinks() {
  links = [];
  presetOrigins = [];
}

export const PORT_CONVERSIONS = {}; // from kind -> to kind -> fn(value)

export function registerPortConversion(from, to, fn) {
  if (typeof fn !== "function") throw new Error(`conversion ${from} -> ${to} needs a function`);
  (PORT_CONVERSIONS[from] || (PORT_CONVERSIONS[from] = {}))[to] = fn;
}

export const stepsOf = (path) => (Array.isArray(path) ? path.filter((one) => typeof one === "string" && one) : []);

export const portAddress = (port) => {
  const out = { item: port.item, key: port.key };
  const path = stepsOf(port.path);
  if (path.length) out.path = path;
  return out;
};

export const samePath = (a, b) => {
  const x = stepsOf(a);
  const y = stepsOf(b);
  return x.length === y.length && x.every((step, i) => step === y[i]);
};

// A key that says where a port is, for what is remembered about the card it
// is drawn on (its size, whether it is folded). Two steps are always spelled
// out, empty or not, so what was kept under an address with an entry and a
// part is found again.
export function portKey(port, prefix = "") {
  const path = stepsOf(port && port.path);
  const head = [port.item, port.key || "", path[0] || "", path[1] || "", ...path.slice(2)];
  return (prefix ? [prefix, ...head] : head).join(":");
}

export const samePort = (a, b) =>
  Boolean(a && b) && a.item === b.item && a.key === b.key && samePath(a.path, b.path);

// Two addresses in the same property.
export const sameProperty = (a, b) => Boolean(a && b) && a.item === b.item && a.key === b.key;

// One address is the other's, or lies inside it: a list and one of its
// entries, an entry and a piece of it. A link between them would feed itself.
export const within = (a, b) => {
  if (!sameProperty(a, b)) return false;
  const x = stepsOf(a.path);
  const y = stepsOf(b.path);
  return x.slice(0, Math.min(x.length, y.length)).every((step, i) => step === y[i]);
};

// What sort of value a port carries. A spec may say `port: false` to keep
// out of it altogether.
export function portKind(spec) {
  if (!spec || spec.port === false) return null;
  if (typeof spec.port === "string") return spec.port;
  const def = valueTypeFor(spec);
  if (def && typeof def.port === "string") return def.port;
  return derivesFrom(spec.type, "string") ? "text" : null;
}

// The kind a value of a type is carried as, now: a type whose kind depends on
// the value answers for it.
export const kindOfValue = (def, spec, value) =>
  def && def.portKindOf ? def.portKindOf(value) || null : portKind(spec);

// Every kind a port takes, from the property's or the type's `portAccepts`.
export function acceptsOf(def, spec, kind) {
  const said = spec && spec.portAccepts !== undefined ? spec.portAccepts : def && def.portAccepts;
  if (said === "*") return ["*"];
  if (Array.isArray(said)) return said;
  return kind ? [kind] : [];
}

// A list as its type reads it: each element an entry with an id (one the stored value left
// without one is given one), so a path can name it.
// Read as often as a port into the list is looked at (each card of a long list, every redraw), so the
// coerced entries are kept per stored array: the same array reads as the same entries.
const coercedLists = new WeakMap();
export function entriesOf(list) {
  const own = list.def || {};
  const raw = list.get();
  if (!own.coerce) return Array.isArray(raw) ? raw : [];
  const known = raw && typeof raw === "object" ? coercedLists.get(raw) : null;
  if (known && known.def === own && known.params === list.params) return known.entries;
  const value = own.coerce(raw, list.params);
  const entries = Array.isArray(value) ? value : [];
  if (raw && typeof raw === "object") coercedLists.set(raw, { def: own, params: list.params, entries });
  return entries;
}

export function propertyNode(base) {
  const { property, item } = base;
  const own = valueTypeFor(property.params) || {};
  const node = {
    ...base,
    own,
    type: property.params.type,
    kind: () => kindOfValue(own, property.params, property.get()),
    // A type whose kind depends on the value (and that names no kinds it takes) takes the kind it holds now.
    accepts: () => {
      const said = property.params.portAccepts !== undefined || own.portAccepts !== undefined;
      const kind = own.portKindOf && !said ? kindOfValue(own, property.params, property.get()) : portKind(property.params);
      const kinds = acceptsOf(own, property.params, kind);
      // One that holds a value of another kind takes that kind too (what comes becomes what it holds).
      // So does one held in what it holds (a layer's content: a variable, and the variable's text).
      return [...kinds, ...node.heldKinds().filter((one) => !kinds.includes(one))];
    },
    // The kinds it takes only into what it holds (none for a value that holds nothing).
    heldKinds: () => {
      const inner = own.portUnwrap ? own.portUnwrap(property.get()) : null;
      if (!inner || !inner.kind) return [];
      const held = [inner, ...heldLevels(inner.kind, inner.value)].map((one) => one.kind);
      // Not a kind its own type takes by no guide (a picture: taken in by its card's own drop).
      const byGuide = (kind) => !Object.values(VALUE_TYPES).some((def) => def && def.port === kind && Array.isArray(def.portAccepts) && !def.portAccepts.length);
      return held.filter((one, i) => held.indexOf(one) === i && byGuide(one));
    },
    read: () => {
      const value = property.get();
      return own.portRead ? own.portRead(value, item) : value;
    },
    put: (carried, kind, fromKind) => {
      // An element: what is carried to it is made with what it holds now (its type's portWrite, its portKeep
      // kept). Of a list kept as { id, value }, the property is the value's, and the list keeps the id.
      if (base.element) {
        const entry = property.get();
        const keep = Object.fromEntries((own.portKeep || []).map((key) => [key, entry && entry[key]]));
        const made = own.coerce ? own.coerce(carried, property.params) : carried;
        const next = own.portWrite
          ? own.portWrite(carried, kind, entry, fromKind)
          : made && typeof made === "object" && !Array.isArray(made) ? { ...made, ...keep } : made;
        property.set(next);
        return;
      }
      // A layer's node is an entry too: what it holds now goes with what is carried to it.
      // So is a value that holds another (what comes as what it holds goes into it).
      const entry = base.layerNode || own.portUnwrap ? property.get() : undefined;
      property.set(own.portWrite ? own.portWrite(carried, kind, entry, fromKind) : carried);
    },
  };
  return node;
}

// The node one step inside `node`, or null where the path does not go.
export function descend(node, step) {
  const common = {
    item: node.item,
    def: node.def,
    spec: node.spec,
    key: node.key,
    steps: [...node.steps, step],
    parent: node,
  };
  if (!node.property) return null;
  const own = node.own;
  const isList = derivesFrom(node.type, "list");
  if (isList) {
    // Each element is an entry the list keeps ({ id, value }): the step is its id and reaches its value, of the
    // value's own type (the id is the list's), so a path goes on into the value's fields as it would into a field.
    if (!keepsEntries(node.property.params)) return null;
    const index = entriesOf(node.property).findIndex((one) => one && String(one.id) === step);
    if (index < 0) return null;
    const property = bindElement(node.property, index, undefined, () => entriesOf(node.property));
    return propertyNode({ ...common, property: bindEntryValue(property), element: { index, kept: true } });
  }
  // A node of a layer, by its id: the node's value, of the node's own type.
  if (derivesFrom(node.type, "layer")) {
    const layer = node.property;
    const found = typeof layer.find === "function" ? layer.find(step) : null;
    // (A type that is not there -- its plugin is off, or it is no more -- leads nowhere.)
    if (!found || !VALUE_TYPES[found.node.type]) return null;
    const property = bindSpec(
      // A node provided by whoever reads the layer is read-only: carried out of it, never written.
      { type: found.node.type, ...(typeof layer.fixed === "function" && layer.fixed(step) ? { readonly: true } : {}), read: () => layer.valueOf(step), write: (_api, value) => layer.replace(step, value) },
      { item: layer.item, key: `${layer.key}.${step}`, api: layer.api, owner: layer, step }
    );
    return propertyNode({ ...common, property, layerNode: step });
  }
  if (own.fields && step in own.fields) {
    const field = node.property.field(step);
    // A field whose type depends on the value (a variable's value: of the variable's kind) says so (`fieldSpec`).
    const said = typeof own.fieldSpec === "function" ? own.fieldSpec(node.property.get(), step) : null;
    if (said && said.type && VALUE_TYPES[said.type]) {
      const typed = bindSpec(
        { ...said, read: () => field.get(), write: (_api, value) => field.set(value) },
        { item: field.item, key: field.key, api: field.api, owner: node.property, step }
      );
      return propertyNode({ ...common, property: typed, field: step });
    }
    return propertyNode({ ...common, property: field, field: step });
  }
  // A key of a value its type says nothing of (a chain block's arguments, kept as they come): its type read off
  // what is there -- a value said with its type ({type, value}) is of that type, else a text, a number, a yes/no.
  const held = node.property.get();
  if (!own.fields && held && typeof held === "object" && !Array.isArray(held) && step in held) {
    const inner = held[step];
    // A value said with its type ({type, value}, a layer block's) is a layer's content.
    const said = inner && typeof inner === "object" && !Array.isArray(inner) && typeof inner.type === "string" && VALUE_TYPES[inner.type] && "value" in inner;
    // A carried value ({kind, value}, what a Preview holds): its value is of the type that kind is carried as,
    // so a step further in is read by that type (its fields, its `fieldSpec`) and not guessed from what is there.
    const carriedAs = step === "value" && typeof held.kind === "string" && held.kind
      ? (VALUE_TYPES[held.kind] && (VALUE_TYPES[held.kind].port || held.kind) === held.kind ? held.kind
        : Object.keys(VALUE_TYPES).find((name) => VALUE_TYPES[name].port === held.kind) || "")
      : "";
    const type =
      said && VALUE_TYPES.layercontent ? "layercontent"
      : step === "value" && typeof held.type === "string" && VALUE_TYPES[held.type] ? held.type
      : carriedAs && inner !== null && inner !== undefined ? carriedAs
      : typeof inner === "string" ? "string"
      : typeof inner === "number" ? "number"
      : typeof inner === "boolean" ? "boolean"
      : "data";
    // A carried list ({kind: "list:<element>", value: [...]}, a chain set block's value for a list of prompts): the
    // list of that element, so its elements and their fields are ports as they are in the list it was taken from.
    const carriedList = step === "value" && Array.isArray(inner) && !said ? listOfPortKind(held.kind) : null;
    const outer = node.property;
    const property = bindSpec(
      { ...(carriedList || { type }), read: () => { const now = outer.get(); return now && typeof now === "object" ? now[step] : undefined; }, write: (_api, value) => outer.set({ ...(outer.get() || {}), [step]: value }) },
      { item: outer.item, key: `${outer.key}.${step}`, api: outer.api, owner: outer, step }
    );
    return propertyNode({ ...common, property, field: step });
  }
  return null;
}

// The api of an item as its own code has it, for what a value type draws from
// the item it is in. Kept per item: asking for it is as often as a port is
// looked at.
export const itemApis = new WeakMap();

export function itemApi(item) {
  const def = ITEM_TYPES[item.type];
  if (!def) return null;
  if (!itemApis.has(item)) itemApis.set(item, grantApi(def, { windowId: null, itemId: item.id }));
  return itemApis.get(item);
}

export function portSpec(port) {
  const item = port && getItem(port.item);
  const def = item && ITEM_TYPES[item.type];
  const spec = def && (def.properties || {})[port.key];
  if (!spec) return null;
  let node = propertyNode({ item, def, spec, key: port.key, steps: [], parent: null, property: bindProperty(item, port.key, null) });
  for (const step of stepsOf(port.path)) {
    node = descend(node, step);
    if (!node) return null;
  }
  return node;
}

// An entry's kind may depend on the entry: a scratch board holds text next
// to prompt lists, each entry saying which it is.
export const kindAt = (found) => (found ? found.kind() : null);

export const acceptsAt = (found) => (found ? found.accepts() : []);

// How a value of one kind gets into a port taking `accepted`: as it is, or
// through one registered conversion. Null when there is no way.
// Given the value, a kind whose type holds a value of another kind (`portUnwrap(value)` -> {kind, value}) may go
// as what it holds. In this order: as what it holds, where the port names that kind (a variable to a variable:
// its value, the name there kept); as itself (a port taking any kind takes it whole); as itself converted; as
// what it holds converted. Going as it is comes before any conversion.
export function routeFor(fromKind, accepted, value) {
  if (!fromKind) return null;
  // A kind taken as it is: the same kind, or a property ID that says what it points at where any property ID is.
  const takes = (kind) => accepted.includes(kind) || (typeof kind === "string" && kind.startsWith("propertyid:") && accepted.includes("propertyid"));
  // What it holds, level by level (a layer's content holds a variable, which holds a text): nearest first.
  const levels = value === undefined ? [] : heldLevels(fromKind, value);
  const at = (one, depth) => {
    let kind = fromKind;
    for (let i = 0; i <= depth; i += 1) {
      const inner = unwrapped(kind, one);
      if (!inner) return undefined;
      kind = inner.kind;
      one = inner.value;
    }
    return one;
  };
  const asHeld = (route, depth) => ({ kind: route.kind, from: levels[depth].kind, convert: (one) => route.convert(at(one, depth)) });
  // A place that takes the kind carried itself takes it whole (a named value with its name), before anything it holds.
  if (takes(fromKind)) return { kind: fromKind, convert: (value) => value };
  for (let depth = 0; depth < levels.length; depth += 1) {
    if (takes(levels[depth].kind)) return asHeld({ kind: levels[depth].kind, convert: (one) => one }, depth);
  }
  if (accepted.includes(fromKind) || accepted.includes("*")) return { kind: fromKind, convert: (value) => value };
  const converted = (kind) => {
    for (const to of accepted) {
      const fn = (PORT_CONVERSIONS[kind] || {})[to];
      if (fn) return { kind: to, convert: fn };
    }
    return null;
  };
  const own = converted(fromKind);
  if (own) return own;
  for (let depth = 0; depth < levels.length; depth += 1) {
    const other = converted(levels[depth].kind);
    if (other) return asHeld(other, depth);
  }
  return null;
}

// The values a value of a kind holds, one inside the other ([{kind, value}], nearest first; a few levels at most).
export function heldLevels(kind, value) {
  const out = [];
  const seen = new Set([kind]);
  let inner = unwrapped(kind, value);
  while (inner && !seen.has(inner.kind) && out.length < 4) {
    out.push(inner);
    seen.add(inner.kind);
    inner = unwrapped(inner.kind, inner.value);
  }
  return out;
}

// What a value of a kind holds, by its type's `portUnwrap`, or null.
function unwrapped(kind, value) {
  const def = Object.values(VALUE_TYPES).find((one) => one && one.port === kind && typeof one.portUnwrap === "function");
  const inner = def ? def.portUnwrap(value) : null;
  return inner && typeof inner.kind === "string" && inner.kind ? inner : null;
}

// Read with no API, as items:read reads every property: a read-through
// value has to make do with its item.
export const readPort = (found) => found.read();

export function portValue(port) {
  const found = portSpec(port);
  return found ? found.read() : undefined;
}

// What a port is, for a caller that must not know how a path is walked: the
// kind it is carried as, the value it holds now, the value type of the
// property (a list type, when the port holds a list -- found by its kind when
// the property is a holder of any kind, like a preview's), the parameters of
// that type, and how a value is put in. Null where the address leads nowhere.
export function portInfo(port, depth = 0) {
  // A property that shares another is that one, whatever its own type says.
  const shared = depth < MAX_NESTING ? shareLookup.sharedFrom(port) : null;
  if (shared) return portInfo(shared, depth + 1);
  const found = portSpec(port);
  if (!found) return null;
  const kind = found.kind();
  let type = found.type || "";
  let params = found.property ? found.property.params : {};
  // Only a port that holds whatever it is given (a preview's) or is no
  // property at all (a result a type draws) is told by its kind: a text is no
  // list because some list type is carried as text too.
  const byKind = !type || Boolean(VALUE_TYPES[type] && VALUE_TYPES[type].portKindOf);
  if (byKind && !derivesFrom(type, "list") && kind) {
    // The list whose elements say they are carried as this kind.
    const plain = listOfPortKind(kind);
    if (plain) {
      type = "list";
      params = plain;
    }
  }
  const isList = Boolean(type) && derivesFrom(type, "list");
  return {
    address: portAddress(port),
    kind,
    type,
    params,
    isList,
    // The type of what a list holds, when it says.
    elementType: isList && params.each ? params.each.type : "",
    elementParams: isList && params.each ? params.each : null,
    writesLater: Boolean(found.own && found.own.writesLater),
    read: () => found.read(),
    // Whether a value of its own kind can be put in: stored, not read-only, and
    // taking what it carries (a result drawn for an app's output takes nothing).
    writable: writable(found) && Boolean(routeFor(kind, acceptsAt(found))),
    // Put a whole value in, as the kind it is; whether it changed.
    write: (value, fromKind = kind) => {
      const changed = writePort(portAddress(port), value, fromKind);
      portsChanged({ links: false });
      return changed;
    },
    label: portLabel(port),
  };
}

// Whether anything may be put here at all: stored, and not read-only.
export function writable(found) {
  // (And not a piece of it said read-only: a provided node of a layer.)
  return Boolean(found && !found.spec.readonly && (!found.spec.read || found.spec.write) && !(found.property && found.property.params && found.property.params.readonly && found.steps && found.steps.length));
}

// Whether the property is fed by a link from another property: what is
// written to it is overwritten at the next refresh.
export function isLinkedInto(itemId, key) {
  return links.some((one) => one.to.item === itemId && one.to.key === key);
}

// The link a port follows: a copy that is kept up to date. A share is another
// thing (the shares module) and is not asked for here.
export function linkOf(port) {
  return links.find((one) => samePort(one.to, port)) || null;
}

// Whatever a port takes its value from, copied or shared.
export function upstreamOf(port) {
  const link = linkOf(port);
  if (link) return link;
  const shared = shareLookup.sharedFrom(port);
  return shared ? { to: portAddress(port), from: shared } : null;
}

// Where a property that follows a link takes its value from, or null. A link
// is a copy and goes one way only: what is written to the follower stays in
// it (and is overwritten at the next refresh). Whoever wants to put something
// where the follower reads from writes to that property itself.
export function linkSource(port) {
  const one = linkOf(port);
  return one ? one.from : null;
}

// Whether what is at a port may be written from where it is shown: it can be written at all (writable), and neither it
// nor what holds it follows a link (a link is a copy and goes one way: what is written into it is overwritten at the
// next refresh). A port that shares another is that other, so what the other follows decides. This is the one answer
// to "is this value read-only here": the property's own `readonly` is one part of it (writable), a link is the other,
// and whoever draws a value at an address asks this rather than working it out again.
export function portEditable(port) {
  const info = port ? portInfo(port) : null;
  if (!info || !info.writable) return false;
  const at = shareLookup.underShare(port);
  const steps = stepsOf(at.path);
  return !links.some((one) => {
    if (!sameProperty(one.to, at)) return false;
    const held = stepsOf(one.to.path);
    return held.length <= steps.length && held.every((step, i) => step === steps[i]);
  });
}

// Whether `to` is already upstream of `from` -- linking them would make a
// value follow itself round in a circle.
export function linkLoops(to, from) {
  if (within(to, from)) return true;
  let at = from;
  for (let hops = 0; at && hops < MAX_NESTING; hops++) {
    if (samePort(at, to)) return true;
    const up = upstreamOf(at);
    at = up ? up.from : null;
  }
  return false;
}

// The way from one port into another, if there is one, writable or not.
export function routeBetween(to, from) {
  const source = portSpec(from);
  const target = portSpec(to);
  if (!source || !target || samePort(to, from)) return null;
  return routeFor(kindAt(source), acceptsAt(target), source.read());
}

export const canPaste = (to, from) => writable(portSpec(to)) && Boolean(routeBetween(to, from));

export const canLink = (to, from) => canPaste(to, from) && !linkLoops(to, from);

// ---- group links ---------------------------------------------------------
// A group (a value whose type says `groupMembers(value)` -> [{id, path, name, kind, section}] and `groupName()`, the
// steps to its name) carried to a property that takes no group: the property follows one variable of the group --
// one with a way into it -- and may be turned to another of them (its badge). It is a link like any other, which
// keeps where the group is (`group`), so another variable can be chosen, and one gone is followed by the next.
// Carried to a named value (fields `name` and `value`), its name follows the group's name and its value a
// variable, or, a value with fields of its own (a profile: a text and a sound), each field one.

// The group at an address: its variables ({id, name, kind, section, address}) and where its name is (or null).
// A group is a value whose type says so (`groupMembers`, `groupName`) -- wherever it stands, a node of a layer
// too (a group in a Variable Group) -- or such a value a holder carries (a Preview's {kind, value}).
export function groupAt(address) {
  const found = address && portSpec(address);
  if (!found) return null;
  const typed = (def, base) => ({
    members: () => (def.groupMembers(portSpec(base).property.get()) || []).map((one) => ({ ...one, address: { ...base, path: [...stepsOf(base.path), ...one.path] } })),
    name: typeof def.groupName === "function" ? { ...base, path: [...stepsOf(base.path), ...def.groupName()] } : null,
  });
  if (found.own && typeof found.own.groupMembers === "function") return typed(found.own, portAddress(address));
  const kind = found.kind();
  const def = kind && Object.values(VALUE_TYPES).find((one) => one && one.port === kind && typeof one.groupMembers === "function");
  if (!def) return null;
  const base = { ...portAddress(address), path: [...stepsOf(address.path), "value"] };
  const inner = portSpec(base);
  return inner && inner.own === def ? typed(def, base) : null;
}

// Its variables, each with its address.
export function groupMembers(group) {
  const at = groupAt(group);
  return at ? at.members() : [];
}

// Those that can go into `to`.
export function groupChoices(to, group) {
  return groupMembers(group).filter((one) => routeBetween(to, one.address));
}

// What carrying a group to `to` links: [{to, from, group?}] -- empty where nothing of it fits. A named value: its
// name to the group's name, its value as any other. A value no variable goes into, but with fields: each field.
function groupPlan(to, group, depth = 0) {
  const at = groupAt(group);
  const target = portSpec(to);
  if (!at || !target || depth > 3 || !writable(target)) return [];
  const fields = target.own && target.own.fields;
  const inside = (step) => ({ ...portAddress(to), path: [...stepsOf(to.path), step] });
  if (fields && fields.name && fields.value) {
    const plan = groupPlan(inside("value"), group, depth + 1);
    if (plan.length && at.name) plan.unshift({ to: inside("name"), from: at.name });
    return plan;
  }
  const choices = groupChoices(to, group);
  if (choices.length) return [{ to: portAddress(to), from: choices[0].address, group: portAddress(group) }];
  if (!fields) return [];
  return Object.keys(fields).flatMap((step) => (portSpec(inside(step)) ? groupPlan(inside(step), group, depth + 1) : []));
}

// Carry a group to `to`: every link it makes, put in; whether any was.
export function groupLinkPort(to, group) {
  const plan = groupPlan(to, group).filter((one) => !linkLoops(one.to, one.from));
  if (!plan.length) return false;
  for (const one of plan) {
    links = links.filter((other) => !samePort(other.to, one.to));
    links.push({ to: portAddress(one.to), from: portAddress(one.from), ...(one.group ? { group: portAddress(one.group) } : {}) });
    shareLookup.releaseShareAt(one.to);
    dropOriginAt(one.to);
  }
  portsChanged({ links: true });
  return true;
}

// Where a value of `kind` would go in a layer, as what: {layer, place, type, make(value)}, or null. `how`: "top"
// (`to` is the layer itself: a new node at the end of its top), "below" (`to` is a node: a new node after it, beside
// it) or "inside" (`to` is a node that holds others, no provided one: a new node at the end of its own). A type that
// may stand there takes the kind: one carried as that kind takes it as it is; else one that takes any kind or that
// kind, made by its portWrite (a variable of it). The new node may as well follow what is carried (a link into it
// puts the value there the same way).
function insideOf(to, kind, how = "inside") {
  const found = portSpec(to);
  if (!kind || !found) return null;
  const top = how === "top";
  const layer = top ? found.property : found.layerNode && found.parent && found.parent.property;
  if (!layer || typeof layer.typesAt !== "function" || (top && found.layerNode)) return null;
  if (!writable(top ? found : found.parent)) return null;
  const step = top ? null : found.layerNode;
  if (!top) {
    const at = layer.find(step);
    if (!at) return null;
    if (how === "inside" && (layer.fixed(step) || !layer.holds(at.node))) return null;
    if (how === "below" && at.parent && layer.fixed(at.parent.id)) return null;
  }
  const place = layer.placeAt(step, how === "inside" ? "child" : "after");
  const types = layer.typesAt(place.depth, { room: true, parent: place.parent || "" });
  const same = types.find((type) => VALUE_TYPES[type] && VALUE_TYPES[type].port === kind);
  if (same) return { layer, place, type: same, make: (value) => value };
  const taking = types.find((type) => {
    const def = VALUE_TYPES[type];
    return def && typeof def.portWrite === "function" && Boolean(routeFor(kind, acceptsOf(def, {}, def.port)));
  });
  if (!taking) return null;
  const def = VALUE_TYPES[taking];
  return { layer, place, type: taking, make: (value) => def.portWrite(value, kind, undefined, kind) };
}

// What is at `from`, as a new node of the layer at `to` (see insideOf for `how`); with `link`, the new node follows
// `from`. Whether it went in.
export function addInside(to, from, how = "inside", { link = false } = {}) {
  const source = portSpec(from);
  const there = source ? insideOf(to, kindAt(source), how) : null;
  if (!there) return false;
  const value = there.make(JSON.parse(JSON.stringify(source.read() ?? null)));
  if (typeof there.layer.fits === "function" && !there.layer.fits(there.type, value)) return false;
  const node = there.layer.blank(there.type, value);
  const done = there.layer.insert(there.place, node) !== false;
  if (done && link) {
    // A node's address is the layer's and its id (a path into a layer names a node by its id, at any depth).
    const own = portAddress(to);
    const base = how === "top" ? own : { ...own, path: stepsOf(own.path).slice(0, -1) };
    const at = { ...base, path: [...(base.path || []), node.id] };
    if (canLink(at, from)) return linkPort(at, from);
  }
  portsChanged({ links: false });
  return done;
}

// ---- adding to a list ------------------------------------------------------
// A list takes what is carried as one more element when the element's type takes it: as it is (an element of the same
// type, kept under a fresh id), or by a way into the type -- for a named value, a value of a kind it holds (or of a
// kind that a type it holds takes: a sound into a profile), named after nothing yet (or after the named value
// carried); for any other type, what routeFor finds into the kinds it takes, made by its portWrite.
// (A list shown read-only may still take one by its own action -- the add's `put` -- so that is not asked here.)
function listOf(to) {
  const found = portSpec(to);
  if (!found || !derivesFrom(found.type, "list")) return null;
  const each = found.property.params.each;
  // An entry the list keeps ({ id, value }) is made of a value of the value's own type.
  const def = each && VALUE_TYPES[each.type];
  return def ? { found, def, each, kept: keepsEntries(found.property.params) } : null;
}
// The whole list as it keeps its elements (each an entry, no id twice).
const keptList = (property, all) => VALUE_TYPES.list.coerce(all, property.params);
const freshId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
// A new element of the list: a value the list keeps as an entry of its own.
const asElement = (list, value) => (list.kept ? { id: freshId(), value } : value);

function elementOf(def, each, kind, value) {
  if (!kind) return null;
  const copy = (one) => (one === undefined ? null : JSON.parse(JSON.stringify(one)));
  if (def.port === kind && value !== undefined) return copy(value);
  const named = Boolean(def.fields && def.fields.name && def.fields.value && def.fields.kind);
  if (named) {
    const accepts = def.defaults && Array.isArray(def.defaults.accepts) && def.defaults.accepts.length ? def.defaults.accepts : null;
    // Carried as a named value of another type: its name goes with it.
    const name = value && typeof value === "object" && typeof value.name === "string" && "kind" in value ? value.name : "";
    const direct = routeFor(kind, accepts || ["*"], value);
    if (direct && direct.kind !== "*") return { name, kind: direct.kind, value: copy(direct.convert(value)) };
    for (const held of accepts || []) {
      const type = Object.values(VALUE_TYPES).find((one) => one && one.port === held);
      const takes = type && Array.isArray(type.portAccepts) ? type.portAccepts : null;
      const way = takes ? routeFor(kind, takes, value) : null;
      if (!way || typeof type.portWrite !== "function") continue;
      const blank = type.defaultValue ? type.defaultValue({}) : null;
      return { name, kind: held, value: copy(type.portWrite(way.convert(value), way.kind, blank, kind)) };
    }
    return null;
  }
  const way = routeFor(kind, acceptsOf(def, {}, def.port), value);
  if (!way || way.kind === "*") return null;
  const made = def.portWrite ? def.portWrite(way.convert(value), way.kind, undefined, kind) : def.coerce ? def.coerce(way.convert(value), each) : way.convert(value);
  return made === undefined ? null : copy(made);
}

// What `from` comes to as a new element of the list `to` (an entry under a fresh id), or null.
export function elementFrom(to, from) {
  const list = listOf(to);
  const source = list ? portSpec(from) : null;
  if (!source) return null;
  const made = elementOf(list.def, list.each, kindAt(source), source.read());
  return made === null ? null : asElement(list, made);
}

// What `from` comes to as new elements at the end of the list `to`: one element, or -- carried as a whole value
// the list takes (another list of them, a text that converts to one) -- each of its elements, every one with a
// fresh id. Null when neither, or when there is nothing in it.
export function elementsFrom(to, from) {
  const one = elementFrom(to, from);
  if (one !== null) return [one];
  const list = listOf(to);
  const source = list ? portSpec(from) : null;
  if (!source) return null;
  const value = source.read();
  const way = routeFor(kindAt(source), acceptsAt(list.found), value);
  if (!way || way.kind === "*") return null;
  const all = way.convert(value);
  if (!Array.isArray(all) || !all.length) return null;
  // What the conversion gives is values (of a list kept as entries, the entries' values).
  return JSON.parse(JSON.stringify(all)).map((element) =>
    asElement(list, list.kept && element && typeof element === "object" && Object.hasOwn(element, "value") && Object.hasOwn(element, "id") ? element.value : element)
  );
}

// Elements more at the end of the list (named as its type names a new one).
export function addToList(to, ...elements) {
  const list = listOf(to);
  const adding = elements.filter((one) => one !== null && one !== undefined);
  if (!list || !writable(list.found) || !adding.length) return false;
  const now = list.found.property.get();
  const all = [...(Array.isArray(now) ? now : []), ...adding];
  list.found.property.set(keptList(list.found.property, all));
  portsChanged({ links: false });
  return true;
}

// A writable list of named values (its elements' type has the fields name and value), or null.
function namedList(to) {
  const found = portSpec(to);
  if (!found || !writable(found)) return null;
  const list = listOf(to);
  const { def } = list || {};
  return def && list.kept && def.fields && def.fields.name && def.fields.value ? list : null;
}

// A new named value at the end of the list `to`, group-linked to `group`; nothing added when nothing of the
// group goes into it. Whether it was.
export function groupLinkNew(to, group) {
  const list = namedList(to);
  if (!list) return false;
  const { def, each } = list;
  const property = portSpec(to).property;
  const before = property.get();
  const fresh = asElement(list, def.coerce ? def.coerce(def.defaultValue ? def.defaultValue(each) : {}, each) : {});
  const id = fresh.id;
  const all = [...(Array.isArray(before) ? before : []), fresh];
  property.set(keptList(property, all));
  const entry = { ...portAddress(to), path: [...stepsOf(to.path), id] };
  if (groupLinkPort(entry, group)) return true;
  property.set(before);
  return false;
}

// Turn a group link to another variable of its group (by the variable's id).
export function regroupLink(to, id) {
  const link = linkOf(to);
  const member = link && link.group ? groupChoices(to, link.group).find((one) => one.id === id) : null;
  if (!member || linkLoops(to, member.address)) return false;
  links = links.map((one) => (one === link ? { ...one, from: portAddress(member.address) } : one));
  portsChanged({ links: true });
  return true;
}

// What the badge offers of one group link: the variables it may follow, the one it does, and the way to turn it.
function groupChoice(link) {
  const choices = groupChoices(link.to, link.group).map((one) => ({ id: one.id, label: one.section ? `${one.section} / ${one.name}` : one.name }));
  const current = groupMembers(link.group).find((one) => samePort(one.address, link.from));
  return { choices, current: current ? current.id : "", choose: (id) => regroupLink(link.to, id) };
}

// A named value (fields name and value): what a group carried to it links is inside it.
function isNamed(port) {
  const found = portSpec(port);
  const fields = found && found.own && found.own.fields;
  return Boolean(fields && fields.name && fields.value);
}
const linksInside = (port) => links.filter((one) => within(port, one.to) && stepsOf(one.to.path).length > stepsOf(port.path).length);

// The name of the last field of an address (a profile's "Text"), or "" -- a message part.
function fieldLabel(address) {
  const found = portSpec(address);
  const label = found && found.property && found.property.params && found.property.params.label;
  return label ? { key: label } : "";
}

// A group link whose variable is gone: the first other one of the group that fits, else as it is (it waits).
function regrouped(link) {
  const next = groupChoices(link.to, link.group)[0];
  return next ? { ...link, from: portAddress(next.address) } : link;
}

// Put a value into a port, converting it on the way. Returns whether what
// the port holds changed.
export function writePort(to, value, fromKind) {
  const found = portSpec(to);
  if (!writable(found)) return false;
  const route = routeFor(fromKind, acceptsAt(found), value);
  if (!route) return false;
  const before = JSON.stringify(found.read());
  found.put(route.convert(value), route.kind, route.from || fromKind);
  const after = portSpec(to);
  return Boolean(after) && JSON.stringify(after.read()) !== before;
}

export function linkPort(to, from) {
  if (!canLink(to, from)) return false;
  links = links.filter((one) => !samePort(one.to, to));
  links.push({ to: portAddress(to), from: portAddress(from) });
  shareLookup.releaseShareAt(to);
  dropOriginAt(to);
  // Part of how an app is set out: kept with its layout like a move.
  portsChanged({ links: true });
  return true;
}

// Let go of the link a port follows -- on the port itself, or on the property
// it shares (where its value is).
export function unlinkPort(to) {
  const before = links.length;
  const under = shareLookup.underShare(to);
  // On a named value, what a group carried to it linked inside it goes too.
  const inside = isNamed(to) ? new Set(linksInside(to)) : new Set();
  links = links.filter((one) => !inside.has(one) && !samePort(one.to, to) && !(under !== to && samePort(one.to, under)));
  if (links.length !== before) portsChanged({ links: true });
}

// The value, once. A paste onto a linked port is a decision to stop
// following, so the link goes with it.
export function pastePort(to, from) {
  if (!canPaste(to, from)) return false;
  const value = portValue(from);
  if (value === undefined) return false;
  // A paste onto a link stops following; onto a share it is written to what is
  // shared, so the share stays.
  links = links.filter((one) => !samePort(one.to, to));
  dropOriginAt(shareLookup.underShare(to));
  writePort(to, value, kindAt(portSpec(from)));
  portsChanged({ links: false });
  return true;
}

// A value from outside the shell (a file dropped from the desktop), carried as `kind`: whether a port
// takes it, and putting it there once -- as a paste does (a link there is let go, a share kept).
// Only a port that names the kind itself: not one that takes any kind ("*", a Preview), whose value it would
// be is not said, nor one that takes it only converted (a picture list would be replaced by the one picture).
export function canPutKind(to, kind) {
  const found = to && to.item ? portSpec(to) : null;
  return Boolean(found) && writable(found) && acceptsAt(found).includes(kind);
}

export function putValue(to, value, kind) {
  if (!canPutKind(to, kind)) return false;
  links = links.filter((one) => !samePort(one.to, to));
  dropOriginAt(shareLookup.underShare(to));
  writePort(to, value, kind);
  portsChanged({ links: false });
  return true;
}

// Every link brought up to date. Run before every redraw, so whatever
// changed a source -- an edit, a child's edit under a read-through value,
// a preset loaded -- reaches what follows it in the same pass that shows
// it. A chain settles in as many rounds as it is long. A link that keeps
// changing its target round after round is feeding itself by a way no
// link shows (an entry following the text its own list adds up to), and
// is let go rather than left to grow the value on every redraw.
export const LINK_WRITES = 3;

// Not again from inside itself: a write it makes may reach code that settles the links (an item's own write asking
// for a redraw), and the round it is in brings that write's effects up to date anyway.
let syncing = false;

export function syncLinks() {
  if (syncing) return;
  syncing = true;
  try {
    syncRounds();
  } finally {
    syncing = false;
  }
}

function syncRounds() {
  pruneOrigins();
  links = links
    .map((one) => (one.group && !portSpec(one.from) ? regrouped(one) : one))
    .filter((one) => (portSpec(one.from) || (one.group && groupAt(one.group))) && writable(portSpec(one.to)));
  const writes = new Map();
  for (let round = 0; round < MAX_NESTING; round++) {
    let moved = false;
    for (const one of [...links]) {
      const from = portSpec(one.from);
      if (!from || !portSpec(one.to)) continue;
      if (!writePort(one.to, readPort(from, one.from), kindAt(from))) continue;
      moved = true;
      const count = (writes.get(one) || 0) + 1;
      writes.set(one, count);
      if (count >= LINK_WRITES) {
        console.warn("Mullion: a link that feeds itself was removed", one);
        links = links.filter((other) => other !== one);
      }
    }
    if (!moved) break;
  }
}

// What a port is called where somebody reads it: the app it belongs to and
// the property's own name -- "Prompt Editor · Result", and for an entry,
// which one -- "… · Prompt list 2". A message (a list of parts, labels as
// { key }): presentation says it (presentPortLabel, presentMessage).
export function portLabel(port) {
  const found = portSpec(port);
  if (!found) return { key: "mu.value.dash" };
  const top = found.item;
  const own = found.spec.label ? { key: found.spec.label } : port.key;
  const places = [];
  for (let at = found; at; at = at.parent) if (at.element) places.unshift(at.element.index + 1);
  // A field of a value (a property group's entries) is named after its own label; a node of a layer after its type.
  const inside = [];
  for (let at = found; at; at = at.parent) {
    if (at.field && !at.element) inside.unshift(at.property && at.property.params.label ? { key: at.property.params.label } : at.field);
    else if (at.layerNode) inside.unshift(VALUE_TYPES[at.type] && VALUE_TYPES[at.type].label ? { key: VALUE_TYPES[at.type].label } : at.layerNode);
  }
  // (A field named as what holds it -- a node of pictures, its pictures -- is said once.)
  const said = (one) => (one && typeof one === "object" ? one.key : one);
  const named = inside.filter((one, i) => !i || said(one) !== said(inside[i - 1]));
  return [itemLabel(top.id), " · ", own, ...places.map((n) => ` ${n}`), ...named.flatMap((one) => [" · ", one])];
}

// For a control: where its port's value comes from, if it follows one -- on the
// port itself, or on the one it shares.
export function portLink(port) {
  const link = port && (linkOf(port) || linkOf(shareLookup.underShare(port)));
  if (link && !link.group) return { from: link.from, label: portLabel(link.from) };
  // A group link: which of the group's variables it follows, the others it may follow instead, and the way to turn
  // it. A named value a group was carried to says it of the links inside it (its value's, or each field's).
  const grouped = link ? [link] : port && isNamed(port) ? linksInside(port).filter((one) => one.group) : [];
  if (!grouped.length) return null;
  return {
    from: grouped[0].from,
    label: portLabel(grouped[0].group),
    group: groupChoice(grouped[0]),
    groups: grouped.map((one) => ({ ...groupChoice(one), label: fieldLabel(one.to) })),
  };
}

// A value of one kind read as another, for showing it: text from a prompt
// list, say. Null when there is no way.
export function portConvert(value, fromKind, toKind) {
  const route = routeFor(fromKind, [toKind]);
  return route ? route.convert(value) : null;
}

export function canConvertPort(fromKind, toKind) {
  return Boolean(routeFor(fromKind, [toKind]));
}

/** The links as they are now (the list is replaced, not changed, so it is read through this). */
export const allLinks = () => links;

// The rows that edit a value's fields where it is (`port`, the address of the value): one row to each field its
// type has (or those named in `only`), each read and written through its own address and a port of its own --
// what is dropped or linked on a row goes into that field. A field said read-only, or a value that cannot be
// written, is drawn so. `prefix` keys the rows; `labels` may name a field otherwise than its type does, and
// `specs` add to a field's spec (its control, when it commits).
export function fieldRows(port, { api = null, prefix = "fields", only = null, labels = {}, specs = {}, t = (key) => key } = {}) {
  const found = port && port.item ? portSpec(port) : null;
  const def = found ? VALUE_TYPES[found.type] : null;
  if (!def || !def.fields) return [];
  const base = portAddress(port);
  const canWrite = writable(found);
  return Object.entries(def.fields)
    .filter(([field, spec]) => spec && (!only || only.includes(field)) && (only || !spec.readonly))
    .map(([field, spec]) => {
      const address = { ...base, path: [...(base.path || []), field] };
      const at = () => portSpec(address);
      const readonly = !canWrite || Boolean(spec.readonly);
      const desc = describe(
        {
          ...spec,
          ...(specs[field] || {}),
          readonly,
          read: () => {
            const one = at();
            return one ? one.property.get() : undefined;
          },
          write: (_api, value) => {
            const one = at();
            if (one) one.property.set(value);
          },
        },
        { api, key: `${prefix}-${field}`, label: labels[field] !== undefined ? labels[field] : spec.label ? t(spec.label) : field }
      );
      if (!readonly) desc.rowPort = address;
      return desc;
    });
}

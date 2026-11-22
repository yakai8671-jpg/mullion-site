/* ports: moved out of core.js (docs/wiki/migration.md). */
import { ITEM_TYPES, VALUE_TYPES, bindElement, bindProperty, bindSpec, derivesFrom, grantApi, listOfPortKind, valueTypeFor, MAX_NESTING, registerPart, getItem, itemLabel, registerReceiver } from "./deps.js";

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
        .map((one) => ({ to: portAddress(one.to), from: portAddress(one.from) })),
    load(saved) {
      // A link from a source (`from: { source }`, before sources were named by properties) is dropped here;
      // so is a share kept among the links (`share: true`, before shares had their own part).
      const port = (value) =>
        value && typeof value.item === "string" && typeof value.key === "string"
          ? portAddress({ item: value.item, key: value.key, path: value.path })
          : null;
      links = (Array.isArray(saved) ? saved : [])
        .filter((one) => !(one && one.share))
        .map((one) => ({ to: port(one && one.to), from: port(one && one.from) }))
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
// element of a list, by the identity its type declares (`identity`), or a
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
//   portWrite(value, kind, entry, fromKind)  the stored value, made from what
//                         is carried to it; `entry` is the entry it goes into
//                         when the value is a list's element (default: the
//                         value as the type reads it, with the entry's
//                         identity and `portKeep` kept)
//   portKeep: [key]       what belongs to an entry's place, not to its value
//   fields                a field with a kind of its own is a port of its own
// and, for the type of a list's element (one with an `identity`):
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
  if (!routeBetween(to, from)) return [];
  return [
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

// A list as its type reads it: an entry the stored value left without an
// identity has the one the type gives it, so a path can name it.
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
    accepts: () => {
      return acceptsOf(own, property.params, portKind(property.params));
    },
    read: () => {
      const value = property.get();
      return own.portRead ? own.portRead(value, item) : value;
    },
    put: (carried, kind, fromKind) => {
      if (base.element) {
        const entry = property.get();
        const keep = Object.fromEntries((own.portKeep || []).map((key) => [key, entry && entry[key]]));
        const next = own.portWrite
          ? own.portWrite(carried, kind, entry, fromKind)
          : { ...(own.coerce ? own.coerce(carried, property.params) : carried), [base.element.identity]: entry[base.element.identity], ...keep };
        property.set(next);
        return;
      }
      property.set(own.portWrite ? own.portWrite(carried, kind, undefined, fromKind) : carried);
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
    const each = node.property.params.each;
    const element = each && VALUE_TYPES[each.type];
    const identity = element && element.identity;
    if (!identity) return null;
    const index = entriesOf(node.property).findIndex((one) => one && String(one[identity]) === step);
    if (index < 0) return null;
    const property = bindElement(node.property, index, undefined, () => entriesOf(node.property));
    return propertyNode({ ...common, property, element: { index, identity } });
  }
  // A node of a layer, by its id: the node's value, of the node's own type.
  if (derivesFrom(node.type, "layer")) {
    const layer = node.property;
    const found = typeof layer.find === "function" ? layer.find(step) : null;
    if (!found) return null;
    const property = bindSpec(
      { type: found.node.type, read: () => layer.valueOf(step), write: (_api, value) => layer.replace(step, value) },
      { item: layer.item, key: `${layer.key}.${step}`, api: layer.api, owner: layer, step }
    );
    return propertyNode({ ...common, property, layerNode: step });
  }
  if (own.fields && step in own.fields) {
    return propertyNode({ ...common, property: node.property.field(step), field: step });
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
export function routeFor(fromKind, accepted) {
  if (!fromKind) return null;
  if (accepted.includes(fromKind) || accepted.includes("*")) return { kind: fromKind, convert: (value) => value };
  for (const kind of accepted) {
    const fn = (PORT_CONVERSIONS[fromKind] || {})[kind];
    if (fn) return { kind, convert: fn };
  }
  return null;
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
  return Boolean(found && !found.spec.readonly && (!found.spec.read || found.spec.write));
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
  return routeFor(kindAt(source), acceptsAt(target));
}

export const canPaste = (to, from) => writable(portSpec(to)) && Boolean(routeBetween(to, from));

export const canLink = (to, from) => canPaste(to, from) && !linkLoops(to, from);

// Put a value into a port, converting it on the way. Returns whether what
// the port holds changed.
export function writePort(to, value, fromKind) {
  const found = portSpec(to);
  if (!writable(found)) return false;
  const route = routeFor(fromKind, acceptsAt(found));
  if (!route) return false;
  const before = JSON.stringify(found.read());
  found.put(route.convert(value), route.kind, fromKind);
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
  links = links.filter((one) => !samePort(one.to, to) && !(under !== to && samePort(one.to, under)));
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

// Every link brought up to date. Run before every redraw, so whatever
// changed a source -- an edit, a child's edit under a read-through value,
// a preset loaded -- reaches what follows it in the same pass that shows
// it. A chain settles in as many rounds as it is long. A link that keeps
// changing its target round after round is feeding itself by a way no
// link shows (an entry following the text its own list adds up to), and
// is let go rather than left to grow the value on every redraw.
export const LINK_WRITES = 3;

export function syncLinks() {
  pruneOrigins();
  links = links.filter((one) => portSpec(one.from) && writable(portSpec(one.to)));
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
  // A field of a value (a property group's entries) is named after its own label.
  const inside = [];
  for (let at = found; at; at = at.parent) {
    if (at.field && !at.element) inside.unshift(at.property && at.property.params.label ? { key: at.property.params.label } : at.field);
  }
  return [itemLabel(top.id), " · ", own, ...places.map((n) => ` ${n}`), ...inside.flatMap((one) => [" · ", one])];
}

// For a control: where its port's value comes from, if it follows one -- on the
// port itself, or on the one it shares.
export function portLink(port) {
  const link = port && (linkOf(port) || linkOf(shareLookup.underShare(port)));
  return link ? { from: link.from, label: portLabel(link.from) } : null;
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

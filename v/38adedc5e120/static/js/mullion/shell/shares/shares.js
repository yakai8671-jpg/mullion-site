/* shares: one property made the same as another (docs/drag-and-ports-proposal.md,
 * stage 2). A share is not a value carried from one place to another -- that is
 * a link, and ports' -- but which property an item's property is: reading it reads
 * the other one, writing it writes the other one. So it is the binding's: the
 * registry asks this module, for every get and set of an item's property, whether
 * the property is another one (setShareResolver).
 *
 * The way in stays the grip: a share is offered as a guide when a port is dragged
 * (mount/portdrag.js), and made here. */
import { VALUE_TYPES, derivesFrom, getItem, registerReceiver, linkLoops, portAddress, portInfo, portLabel, portSpec, registerPart, releaseLinkAt, samePort, setShareLookup, setShareResolver, stepsOf, writable } from "./deps.js";

// What this module says: "change" after a share is made or let go of
// ({ links: true }, the same news a link gives: how an app is set out changed).
let sharesChanged = () => {};
export function connectEvents(emit) {
  sharesChanged = (change) => emit("change", change);
}

let shares = []; // [{to: {item, key}, from: {item, key, path?}, through?: true}]

// Whether what a share comes from is still here.
const fromHere = (from) => Boolean(from && getItem(from.item));

// ---- sharing through a property ID ---------------------------------------
// A share `through` a property ID (docs/property-id-proposal.md §4.2): `from` holds a property ID, and what `to`
// is the same property as is what that ID points at now -- read again at every read and write, so when the ID
// changes (a chain's layer add block, at each turn) the share follows. It leads nowhere while the ID points at
// nothing, at an item not connected to the one holding the ID (nor that item itself), at an item of another type
// than it was picked on, or at `to` itself.
let reaches = () => false;
// Whether `holder` may follow a property ID to `target` (apps: connected to it). Filled by apps.
export function setShareReach(fn) {
  reaches = typeof fn === "function" ? fn : () => false;
}
const PROPERTY_ID = "propertyid";
let following = 0;
function pointedAt(holder, value) {
  if (!value || typeof value !== "object" || typeof value.item !== "string" || typeof value.key !== "string") return null;
  const item = getItem(value.item);
  if (!item || (value.itemType && item.type !== value.itemType)) return null;
  if (value.item !== holder && !reaches(holder, value.item)) return null;
  return portAddress({ item: value.item, key: value.key, path: Array.isArray(value.path) ? value.path : [] });
}
// What a share is the same property as now: its `from`, or (through a property ID) what the ID points at.
function targetOf(one) {
  if (!one.through) return one.from;
  if (following > MAX_FOLLOW) return null;
  following += 1;
  try {
    const held = portSpec(one.from);
    const at = held ? pointedAt(one.from.item, idIn(held.read())) : null;
    if (!at || (at.item === one.to.item && at.key === one.to.key)) return null;
    return at;
  } finally {
    following -= 1;
  }
}
const MAX_FOLLOW = 8;
// The property ID in a value: itself, or what a named value of that kind holds (a Variable Group's variable).
// (A property ID's kind may say what it points at: "propertyid:list:number".)
const isIdKind = (kind) => kind === PROPERTY_ID || (typeof kind === "string" && kind.startsWith(`${PROPERTY_ID}:`));
const idIn = (value) => (value && typeof value === "object" && isIdKind(value.kind) && "value" in value ? value.value : value);
// Whether a port holds a property ID (or a variable of one).
const holdsPropertyId = (port) => {
  const info = portInfo(port);
  if (!info) return false;
  if (isIdKind(info.kind)) return true;
  try {
    const value = info.read();
    return Boolean(value && typeof value === "object" && isIdKind(value.kind));
  } catch (error) {
    return false;
  }
};

// What this module puts into others: its part of a layout file, how a property
// finds what it is (the registry's resolver), and what ports asks of shares.
export function registerWithOthers() {
  registerPart("shares", {
    save: () => shares.filter((one) => getItem(one.to.item) && fromHere(one.from)).map((one) => ({ to: portAddress(one.to), from: portAddress(one.from), ...(one.through ? { through: true } : {}) })),
    load(saved) {
      const port = (value) =>
        value && typeof value.item === "string" && typeof value.key === "string" ? portAddress({ item: value.item, key: value.key, path: value.path }) : null;
      shares = (Array.isArray(saved) ? saved : [])
        .map((one) => ({ to: port(one && one.to), from: port(one && one.from), ...(one && one.through ? { through: true } : {}) }))
        .filter((one) => one.to && one.from && getItem(one.to.item) && fromHere(one.from));
    },
  });
  setShareResolver(resolveShare);
  setShareLookup({ sharedFrom, underShare, releaseShareAt });
  registerReceiver("shares", {
    carries: "port",
    order: 30,
    offer: (to, carried) => [
      ...(canShare(to, carried.address) ? [{ guide: "share", icon: "share", effect: "link", run: (held) => sharePort(to, held.address) }] : []),
      ...(canShareThrough(to, carried.address) ? [{ guide: "shareThrough", icon: "crosshair", effect: "link", run: (held) => sharePort(to, held.address, { through: true }) }] : []),
    ],
  });
}

// Whether `to` may be made the same property as `from`: an item's own property
// that takes a value (not one worked out from others), and a source whose type
// is the target's or one derived from it -- a list of any kind for a `list`
// -- so that the one is never given what it has no meaning for. A source that
// is read-only (a chain's result) is shared read-only.
export function canShare(to, from) {
  if (!to || !from || !to.item || !from.item || samePort(to, from) || stepsOf(to.path).length) return false;
  const target = portSpec(to);
  if (!target || !target.property || !writable(target)) return false;
  return shareFits(target, from) && !linkLoops(to, from);
}

// Whether `to` may share what a property ID at `from` points at: a property of its own that takes a value, and
// what the ID points at now (if anything) one it could share. A property that holds property IDs itself shares the
// ID, as any value (canShare).
function canShareThrough(to, from) {
  if (!to || !from || !to.item || !from.item || samePort(to, from) || stepsOf(to.path).length) return false;
  if (!holdsPropertyId(from)) return false;
  const target = portSpec(to);
  if (!target || !target.property || !writable(target) || target.type === PROPERTY_ID) return false;
  const at = targetOf({ to: portAddress(to), from: portAddress(from), through: true });
  return !at || (shareFits(target, at) && !linkLoops(to, at));
}

// Whether what is at `from` is of a type `target` (a property's node) may be the same property as.
function shareFits(target, from) {
  const source = portInfo(from);
  if (!source || !source.type) return false;
  // A port value (Preview's input) holds a value of any kind: it shares whatever is carried as one.
  const anyKind = derivesFrom(target.type, "portvalue") && Boolean(source.kind);
  // A port value shared by a typed property: it holds that property's kind (or nothing yet).
  const typedFromAny = !derivesFrom(target.type, "portvalue") && derivesFrom(source.type, "portvalue") &&
    (!source.kind || source.kind === (VALUE_TYPES[target.type]?.port || target.type));
  if (!anyKind && !typedFromAny && !derivesFrom(source.type, target.own.shareFrom || target.type)) return false;
  if (!anyKind && !typedFromAny && !sameElements(kindOfList(target.kind()), kindOfList(source.kind))) return false;
  return true;
}

// A list shares only a list of the same elements (or of a type made from them): a list of tags is no list of
// prompts. A list that names no element type (a plain `list`) takes, and is taken by, any list.
const kindOfList = (kind) => (typeof kind === "string" && kind.startsWith("list:") ? kind.slice(5) : null);
const sameElements = (target, source) => !target || !source || target === source || derivesFrom(source, target);

// Put in place without asking or saying so (a launch layout puts its shares in
// place, and the launch redraws once at the end).
export function placeShare(to, from, { through = false } = {}) {
  shares = shares.filter((other) => !samePort(other.to, to));
  shares.push({ to: portAddress(to), from: portAddress(from), ...(through ? { through: true } : {}) });
}

// `to` becomes the same property as `from`: reading it reads that one, writing
// it writes that one. What `to` held itself is put away, and is there again
// when the share is let go of (or what it shared is gone). A link into `to` is
// let go of: the property is the other one now, nothing is copied into it.
export function sharePort(to, from, { through = false } = {}) {
  if (!(through ? canShareThrough(to, from) : canShare(to, from))) return false;
  releaseLinkAt(to);
  placeShare(to, from, { through });
  sharesChanged({ links: true });
  return true;
}

// Let go of the share of `to`; whether there was one.
export function unsharePort(to) {
  const before = shares.length;
  shares = shares.filter((one) => !samePort(one.to, to));
  if (shares.length === before) return false;
  sharesChanged({ links: true });
  return true;
}

// For ports: a link put into a property that shared another ends the share
// (said by the link's own news).
export function releaseShareAt(to) {
  shares = shares.filter((one) => !samePort(one.to, to));
}

// Those between the given items go (a launch layout putting its own in place).
export function dropSharesAmong(itemIds) {
  shares = shares.filter((one) => !(itemIds.has(one.to.item) && itemIds.has(one.from.item)));
}

export function clearShares() {
  shares = [];
}

/** The shares as they are now (the list is replaced, not changed, so it is read through this). */
export const allShares = () => shares;

// What a property shares, as an address, or null.
export function sharedFrom(port) {
  const found = port && shares.find((one) => samePort(one.to, port));
  return found ? targetOf(found) : null;
}

// What an item's own property shares, as the item may know it: what it is
// (its type, the elements of a list, whether it can be written to, what it is
// called) and how to read and write it -- not where it is. Null when it shares
// nothing. For the item's own `props:share`; nothing else is given the answer.
export function sharedInfo(itemId, key) {
  const from = sharedFrom({ item: itemId, key });
  const info = from && portInfo(from);
  if (!info) return null;
  const { address: _address, ...rest } = info;
  return rest;
}

// For a control: what its port shares, with the name it is called.
// `others` are the other properties that share the same one: a change made here reaches them too.
// Through a property ID, it is named after the ID's place (what it points at changes), and says so (`through`) --
// also while the ID points at nothing.
export function portShare(port) {
  const found = port && shares.find((one) => samePort(one.to, port));
  if (!found) return null;
  const from = targetOf(found);
  if (found.through) {
    if (!portSpec(found.from)) return null;
    return { from: from || found.from, label: portLabel(found.from), share: true, through: true, others: [] };
  }
  if (!from || !portSpec(from)) return null;
  const others = shares.filter((one) => !one.through && samePort(one.from, from) && !samePort(one.to, port) && getItem(one.to.item) && portSpec(one.to)).map((one) => portLabel(one.to));
  return { from, label: portLabel(from), share: true, others };
}

// A port of a property that shares another one (a screen onto an item's list) is
// that one's: the same place under the sharer's name. Itself when it shares nothing.
export function underShare(port) {
  if (!port) return port;
  const share = shares.find((one) => one.to.item === port.item && one.to.key === port.key && !(one.to.path && one.to.path.length));
  const from = share && targetOf(share);
  if (!from) return port;
  const path = [...(from.path || []), ...(port.path || [])];
  return { ...from, ...(path.length ? { path } : {}) };
}

// Whether a property of type `toType` may read and write what is at `from` (the type part of shareFits, asked at
// every read: a Preview's input takes any kind).
function typeFits(toType, from) {
  if (!toType) return false;
  if (derivesFrom(toType, "portvalue")) return true;
  const source = portInfo(from);
  return Boolean(source && source.type && derivesFrom(source.type, toType));
}

// The shares by the property that shares, read for every get and set of an
// item's property: kept until the shares change.
let shareIndex = { shares: null, map: new Map() };

export function resolveShare(property) {
  if (!property.item || property.owner || !shares.length) return null;
  if (shareIndex.shares !== shares) {
    const map = new Map();
    for (const one of shares) map.set(`${one.to.item}|${one.to.key}`, one);
    shareIndex = { shares, map };
  }
  const one = shareIndex.map.get(`${property.item.id}|${property.key}`);
  if (!one) return null;
  const from = targetOf(one);
  const node = from && portSpec(from);
  // Through a property ID that leads nowhere now (or to what it cannot be): the type's empty value, read-only.
  if (one.through && (!node || !typeFits(property.params && property.params.type, from))) {
    const def = VALUE_TYPES[property.params && property.params.type];
    return { get: () => (def ? def.defaultValue(property.params || {}) : undefined), set: null };
  }
  if (!node) return null;
  if (!node.property) return { get: () => node.read(), set: null };
  const params = node.property.params;
  const readOnly = Boolean(params.readonly || (params.read && !params.write));
  // A port value (Preview's input) sharing what is no port value: it reads as one of the source's kind, and
  // what is written back of that kind is the source's value.
  const toType = property.params && property.params.type;
  if (toType && derivesFrom(toType, "portvalue") && !derivesFrom(node.type || "", "portvalue")) {
    const kind = portInfo(from)?.kind || node.type;
    return {
      get: () => ({ kind, value: node.property.get() }),
      set: readOnly ? null : (carried) => carried && carried.kind === kind && node.property.set(carried.value),
    };
  }
  // The other way: a typed property sharing a port value (an editor sharing the Preview beside it). It reads what
  // the port value holds when that is of its own kind (nothing else: its default), and what it writes is held there
  // as a value of its kind.
  if (toType && !derivesFrom(toType, "portvalue") && derivesFrom(node.type || "", "portvalue")) {
    const kind = VALUE_TYPES[toType]?.port || toType;
    return {
      get: () => {
        const held = node.property.get();
        return held && held.kind === kind ? held.value : undefined;
      },
      set: readOnly ? null : (value) => node.property.set({ kind, value }),
    };
  }
  return { get: () => node.property.get(), set: readOnly ? null : (value) => node.property.set(value) };
}

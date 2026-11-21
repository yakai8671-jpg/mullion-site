/* shares: one property made the same as another (docs/drag-and-ports-proposal.md,
 * stage 2). A share is not a value carried from one place to another -- that is
 * a link, and ports' -- but which property an item's property is: reading it reads
 * the other one, writing it writes the other one. So it is the binding's: the
 * registry asks this module, for every get and set of an item's property, whether
 * the property is another one (setShareResolver).
 *
 * The way in stays the grip: a share is offered as a guide when a port is dragged
 * (mount/portdrag.js), and made here. */
import { derivesFrom, getItem, registerReceiver, linkLoops, portAddress, portInfo, portLabel, portSpec, registerPart, releaseLinkAt, samePort, setShareLookup, setShareResolver, stepsOf, writable } from "./deps.js";

// What this module says: "change" after a share is made or let go of
// ({ links: true }, the same news a link gives: how an app is set out changed).
let sharesChanged = () => {};
export function connectEvents(emit) {
  sharesChanged = (change) => emit("change", change);
}

let shares = []; // [{to: {item, key}, from: {item, key, path?}}]

// Whether what a share comes from is still here.
const fromHere = (from) => Boolean(from && getItem(from.item));

// What this module puts into others: its part of a layout file, how a property
// finds what it is (the registry's resolver), and what ports asks of shares.
export function registerWithOthers() {
  registerPart("shares", {
    save: () => shares.filter((one) => getItem(one.to.item) && fromHere(one.from)).map((one) => ({ to: portAddress(one.to), from: portAddress(one.from) })),
    load(saved) {
      const port = (value) =>
        value && typeof value.item === "string" && typeof value.key === "string" ? portAddress({ item: value.item, key: value.key, path: value.path }) : null;
      shares = (Array.isArray(saved) ? saved : [])
        .map((one) => ({ to: port(one && one.to), from: port(one && one.from) }))
        .filter((one) => one.to && one.from && getItem(one.to.item) && fromHere(one.from));
    },
  });
  setShareResolver(resolveShare);
  setShareLookup({ sharedFrom, underShare, releaseShareAt });
  registerReceiver("shares", {
    carries: "port",
    order: 30,
    offer: (to, carried) => (canShare(to, carried.address) ? [{ guide: "share", icon: "share", effect: "link", run: (held) => sharePort(to, held.address) }] : []),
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
  const source = portInfo(from);
  if (!source || !source.type || !derivesFrom(source.type, target.own.shareFrom || target.type)) return false;
  return !linkLoops(to, from);
}

// Put in place without asking or saying so (a launch layout puts its shares in
// place, and the launch redraws once at the end).
export function placeShare(to, from) {
  shares = shares.filter((other) => !samePort(other.to, to));
  shares.push({ to: portAddress(to), from: portAddress(from) });
}

// `to` becomes the same property as `from`: reading it reads that one, writing
// it writes that one. What `to` held itself is put away, and is there again
// when the share is let go of (or what it shared is gone). A link into `to` is
// let go of: the property is the other one now, nothing is copied into it.
export function sharePort(to, from) {
  if (!canShare(to, from)) return false;
  releaseLinkAt(to);
  placeShare(to, from);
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
  return found ? found.from : null;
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
export function portShare(port) {
  const from = sharedFrom(port);
  return from && portSpec(from) ? { from, label: portLabel(from), share: true } : null;
}

// A port of a property that shares another one (a screen onto an item's list) is
// that one's: the same place under the sharer's name. Itself when it shares nothing.
export function underShare(port) {
  if (!port) return port;
  const share = shares.find((one) => one.to.item === port.item && one.to.key === port.key && !(one.to.path && one.to.path.length));
  if (!share) return port;
  const path = [...(share.from.path || []), ...(port.path || [])];
  return { ...share.from, ...(path.length ? { path } : {}) };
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
  const node = one && portSpec(one.from);
  if (!node) return null;
  if (!node.property) return { get: () => node.read(), set: null };
  const params = node.property.params;
  const readOnly = Boolean(params.readonly || (params.read && !params.write));
  return { get: () => node.property.get(), set: readOnly ? null : (value) => node.property.set(value) };
}

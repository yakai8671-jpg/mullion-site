/* A list's own edit: one entry put where another is, in the same list. Not a
 * value carried from one place to another (that is ports'), so it was taken out of
 * ports (docs/drag-and-ports-proposal.md, stage 3) and offered through carry as the
 * "move" guide a row of a list offers its neighbours, the way a window offers to
 * trade places.
 *
 * Entries are found by the address their port has ({ item, key, path }, the last
 * step the entry's identity), so that a list inside an entry (a shot's lines inside
 * a scene) is walked the same way. */
import { entriesOf, portSpec, registerReceiver, samePath, samePort, sameProperty, stepsOf, writable } from "./deps.js";

// Whether two entries of one list may trade places: a list whose entries fall
// into groups (a shot's lines, kept in one list for the whole video) says which
// with its element type's `portGroup(entry)`, and only entries of the same group
// are put in order against each other.
function sameGroup(target, source) {
  const group = target.own && typeof target.own.portGroup === "function" ? target.own.portGroup : null;
  return !group || group(target.property.get()) === group(source.property.get());
}

// Both are entries of the one list, which may be put in order.
export function canMoveEntry(to, from) {
  const target = portSpec(to);
  const source = portSpec(from);
  if (!target || !source || !target.element || !source.element || samePort(to, from)) return false;
  if (!sameProperty(to, from) || !samePath(stepsOf(to.path).slice(0, -1), stepsOf(from.path).slice(0, -1))) return false;
  return sameGroup(target, source) && writable(target);
}

// The entry at `from` put where the entry at `to` is; whether it moved.
export function moveEntry(to, from) {
  if (!canMoveEntry(to, from)) return false;
  const target = portSpec(to);
  const source = portSpec(from);
  const list = target.parent;
  const next = [...entriesOf(list.property)];
  const [taken] = next.splice(source.element.index, 1);
  next.splice(target.element.index, 0, taken);
  list.property.set(next);
  return true;
}

export function install() {
  registerReceiver("list.move", {
    carries: "port",
    order: 10,
    offer: (to, carried) =>
      canMoveEntry(to, carried.address) ? [{ guide: "move", icon: "arrow-down-up", effect: "move", run: (held) => moveEntry(to, held.address) }] : [],
  });
}

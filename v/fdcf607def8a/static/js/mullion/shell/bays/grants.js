// What a plugin is handed under bays:read and bays:write (permissions hands it out, with
// what render adds: placing a bay goes through the place guides). Bays are places on
// screen whose windows are swapped by the sash; the shell keeps them with the layout,
// and these are how an app lists and edits them. Layout-wide, like placing.
// `say` turns a message (a bay's name) into the words of the screen.
import { activateSash, addBay, addSash, bayList, nextSash, orderSashes, prevSash, removeBay, removeSash, renameBay, renameSash, setBaySlide, unplaceBay, unregisterFromSash } from "./bays.js";

// A sash's preview tree names its windows by message too (items' itemLabel).
const saidTree = (tree, say) => (!tree ? tree : tree.children ? { ...tree, children: tree.children.map((one) => saidTree(one, say)) } : { ...tree, label: say(tree.label) });
const saidBays = (say) => bayList().map((bay) => ({ ...bay, name: say(bay.name), sashes: bay.sashes.map((sash) => ({ ...sash, name: say(sash.name), tree: saidTree(sash.tree, say) })) }));

export const baysGrants = {
  "bays:read": (_ctx, { say }) => ({
    // [{id, name, placed, active, sashes: [{id, name, active, windows, tree, items}]}]
    // -- `tree` is the sash's arrangement as the layout preview draws one.
    // `items`: the ids of every item the sash shows (its windows', its groups' apps).
    list: () => saidBays(say),
    get: (id) => saidBays(say).find((one) => one.id === id) || null,
  }),
  "bays:write": () => ({
    add: (name) => addBay(name),
    rename: (id, name) => renameBay(id, name),
    // Which way the sashes slide: auto, left, right, up or down (where the next one comes in from).
    setSlide: (id, mode) => setBaySlide(id, mode),
    remove: (id) => removeBay(id),
    // A new sash, active at once: {id, placed} -- not placed means the bay
    // is not on screen yet, which is what place() is for.
    addSash: (bayId, name) => addSash(bayId, name),
    renameSash: (bayId, sashId, name) => renameSash(bayId, sashId, name),
    removeSash: (bayId, sashId) => removeSash(bayId, sashId),
    activate: (bayId, sashId) => activateSash(bayId, sashId),
    next: (bayId) => nextSash(bayId),
    prev: (bayId) => prevSash(bayId),
    unplace: (bayId) => unplaceBay(bayId),
    // A window (or group) the sash holds, out of it and onto the screen
    // beside the bay. `windowId` is a pane's `id` in the list's `tree`.
    unregister: (bayId, sashId, windowId) => unregisterFromSash(bayId, sashId, windowId),
    // The sashes in another order (their ids, first to last).
    order: (bayId, sashIds) => orderSashes(bayId, sashIds),
  }),
};

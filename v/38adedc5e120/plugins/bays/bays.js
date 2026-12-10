/* Bays -- what the Sash List's declaration (items/sashlist.json) cannot say.
 *
 * A bay is one place on screen; its sashes are sets of windows, one of them
 * in that place at a time. The bays are the shell's own, kept with the
 * layout while they are on screen and with the apps they are part of: this app
 * holds nothing of its own -- what it shows is what bays:read says now
 * (`derived`) -- and every change goes through bays:write (`actions`). A new
 * bay comes from the Bay app (the shell's), and its settings are in the app
 * settings ("Bay settings" in the menu of a window in it).
 *
 * The sash list is about the bay holding the item it is linked to. It chooses
 * a sash (a tile brings it in) or, switched by its mode, edits them: a card per
 * sash to put in order or remove, and an add button at the end. Adding a sash
 * makes it the shown one, empty -- the bay's placeholder, for windows to be
 * dropped on. Removing the last sash removes the bay.
 */

// ---- the bays, as the manager reads them -----------------------------------
// The bay a sash list is about: the one it was opened for (`bay`), else the one holding the item it is
// linked to (dragged onto its title bar).
const linkedBay = (api, item) => {
  const all = api.bays.list();
  if (item.props.bay) return all.find((one) => one.id === item.props.bay) || null;
  const target = item.props.target;
  return target ? all.find((one) => one.sashes.some((sash) => (sash.items || []).includes(target))) || null : null;
};

// One tile per sash -- a sash holds one thing, a window or a group -- named and drawn as what it
// holds (an empty one as an empty sash).
const tilesOf = (bay, t) =>
  bay.sashes.map((sash) => {
    let first = sash.tree;
    while (first && first.children) first = first.children[0];
    return {
      value: `${bay.id}/${sash.id}`,
      label: sash.label || (sash.tree ? sash.name : t("bays.value.emptySash")),
      icon: sash.tree ? (sash.tree.children ? "window-stack" : first?.icon || "window") : "window-dash",
      title: sash.name,
    };
  });

const sashesOf = (bay, t) =>
  bay.sashes.map((sash, index) => ({
    id: sash.id,
    bay: bay.id,
    // As its tile shows it: the icon of what it holds, and the name of that (its app's, or the sash's own).
    icon: tilesOf(bay, t)[index].icon,
    name: tilesOf(bay, t)[index].label,
    title: sash.label || (sash.tree ? sash.name : t("bays.value.emptySash")),
    tree: sash.tree || null,
    hasTree: Boolean(sash.tree),
    windows: sash.windows || 0,
  }));

export const derived = {
  // The bay a sash added here goes into (the one opened for, or the linked one).
  "bays.linkedId": {
    read: (api, item) => linkedBay(api, item)?.id || "",
  },
  "bays.linkedName": {
    read: (api, item) => linkedBay(api, item)?.name || "",
  },
  // The sash shown now, as its tile's value (that tile is drawn chosen).
  "bays.shownSash": {
    read: (api, item) => {
      const bay = linkedBay(api, item);
      return bay && bay.active ? `${bay.id}/${bay.active}` : "";
    },
  },
  // Choosing: pressing a tile brings that sash in.
  "bays.sashTiles": {
    read: (api, item, { t }) => {
      const bay = linkedBay(api, item);
      // Kept by the list as { id, value }: each named by its tile's value.
      return bay ? tilesOf(bay, t).map((one) => ({ id: one.value, value: one })) : [];
    },
  },
  // Editing: the sashes as cards, put in order by their grips.
  "bays.sashEntries": {
    read: (api, item, { t }) => {
      const bay = linkedBay(api, item);
      // Kept by the list as { id, value }: each named by the sash's id.
      return bay ? sashesOf(bay, t).map(({ id, ...sash }) => ({ id, value: sash })) : [];
    },
    write: (api, value, item) => {
      const bay = linkedBay(api, item);
      if (bay) api.bays.order(bay.id, (Array.isArray(value) ? value : []).map((sash) => sash.id));
    },
  },
  // Which of the two the sash list shows: its tiles (choosing) or its sash cards (editing).
  "bays.selecting": {
    read: (_api, item) => item.props.mode !== "edit",
  },
  "bays.editing": {
    read: (_api, item) => item.props.mode === "edit",
  },
};

// ---- what it does ----------------------------------------------------------
export const actions = {
  "bays.addSash": {
    async run({ id }, { api }) {
      if (id) api.bays.addSash(id);
      return {};
    },
  },
  // The last sash is the bay: removing it removes the bay, and that is asked first.
  "bays.removeSash": {
    async run({ bay, id, title, windows }, { api, confirm }) {
      const last = (api.bays.get(bay)?.sashes || []).length === 1;
      if (last) {
        const name = api.bays.get(bay)?.name || "";
        if (!(await confirm("bays.confirm.removeBay", { name }, { title: name, danger: true }))) return {};
      } else if (windows && !(await confirm("bays.confirm.removeSash", { name: title, n: windows }, { title, danger: true }))) return {};
      api.bays.removeSash(bay, id);
      return {};
    },
  },
  "bays.jump": {
    async run({ value }, { api }) {
      const [bay, sash] = String(value || "").split("/");
      if (bay && sash) api.bays.activate(bay, sash);
      return {};
    },
  },
};

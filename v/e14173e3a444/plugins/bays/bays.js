/* Bays -- what its declarations (items/manager.json) cannot say.
 *
 * A bay is one place on screen; its sashes are sets of windows, one of them
 * in that place at a time. The bays are the shell's own, kept with the
 * layout: this app holds nothing of its own -- the list is what bays:read says
 * now (`derived`) -- and every change goes through bays:write (`actions`).
 *
 * The manager is a card per bay: its name, the way its sashes slide in, and
 * its sashes as tiles, whose primary button opens the sash list for that bay.
 * The sash list chooses a sash (a tile brings it in) or, switched by its card
 * bar's button, edits them: a card per sash to put in order or remove, and an
 * add button at the end. Adding a sash makes it the shown one, empty -- the
 * bay's placeholder, for windows to be dropped on -- and if the bay is not on
 * screen yet, the place guides come up to say where it goes.
 */

const SLIDES = ["auto", "left", "right", "up", "down"];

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
  bay.sashes.map((sash) => ({
    id: sash.id,
    bay: bay.id,
    title: sash.label || t("bays.value.emptySash"),
    tree: sash.tree || null,
    hasTree: Boolean(sash.tree),
    windows: sash.windows || 0,
  }));

export const derived = {
  // Each bay: its name, the way its sashes slide in, and its sashes as tiles (edited in the sash list).
  "bays.list": {
    read: (api, _item, { t }) =>
      api.bays.list().map((bay) => ({
        id: bay.id,
        name: bay.name,
        title: `${bay.name}${bay.placed ? "" : ` · ${t("bays.value.offScreen")}`}`,
        slide: SLIDES.includes(bay.slide) ? bay.slide : "auto",
        sashTiles: tilesOf(bay, t),
        sashes: sashesOf(bay, t),
      })),
    write: (api, value) => {
      for (const bay of Array.isArray(value) ? value : []) {
        api.bays.order(bay.id, (bay.sashes || []).map((sash) => sash.id));
      }
    },
  },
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
      return bay ? tilesOf(bay, t) : [];
    },
  },
  // Editing: the sashes as cards, put in order by their grips.
  "bays.sashEntries": {
    read: (api, item, { t }) => {
      const bay = linkedBay(api, item);
      return bay ? sashesOf(bay, t) : [];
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
const place = (api, id, status) => {
  api.bays.place(id);
  status("bays.status.place");
};

export const actions = {
  "bays.add": { async run(_inputs, { api }) { api.bays.add(); return {}; } },
  "bays.remove": {
    async run({ id, name }, { api, confirm }) {
      if (await confirm("bays.confirm.removeBay", { name }, { title: name, danger: true })) api.bays.remove(id);
      return {};
    },
  },
  // Left empty, the bay is called by its number again.
  "bays.setName": {
    async run({ id, value }, { api }) {
      api.bays.rename(id, String(value ?? "").trim());
      return {};
    },
  },
  "bays.setSlide": {
    async run({ id, value }, { api }) {
      api.bays.setSlide(id, SLIDES.includes(value) ? value : "auto");
      return {};
    },
  },
  "bays.place": { async run({ id }, { api, status }) { place(api, id, status); return {}; } },
  "bays.addSash": {
    async run({ id }, { api, status }) {
      if (!id) return {};
      const made = api.bays.addSash(id);
      if (!made.placed) place(api, id, status);
      return {};
    },
  },
  "bays.removeSash": {
    async run({ bay, id, title, windows }, { api, confirm }) {
      if (windows && !(await confirm("bays.confirm.removeSash", { name: title, n: windows }, { title, danger: true }))) return {};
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

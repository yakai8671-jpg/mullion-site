// What the apps say to the screen, by id (render deps, apps reads): the colour a window or a
// group wears, where a window stands in the tree (the facts the overlay shows), and the links an
// item follows. Read off apps, items and the layout; render asks here instead.
export function createAppFacts({ resolve, settingsType: windowSettingsType, inferredAppOf, layoutRoot, groupOf, ratioOf, describeNode, currentItemId, appDef, appOfWindow, appItemOf, defaultItemFor, linksOf, getItem, itemTypes, isStandalone }) {
  // The colour an app has chosen for its windows, or "": the app the window is part of first (the
  // nearest frame around it that is an app), then the app it was launched as, then -- out of any
  // app's frame, a preview opened on its own -- the item's own app. A window's settings
  // (`settingsType`) wear the colour of the window they set up.
  function tint(item, windowId = null, settingsType = windowSettingsType) {
    const forSettings = item && settingsType && item.type === settingsType;
    const at = forSettings ? item.props.frame : windowId;
    for (let up = at ? groupOf(at) : null; up; up = groupOf(up.id)) {
      const own = up.app ? appDef(up.app) : null;
      if (own) return own.accent || "";
    }
    const framed = appOfWindow(at);
    if (framed) return framed.accent || "";
    const current = forSettings ? getItem(item.props.target) : item;
    const def = current && itemTypes[current.type];
    if (def && isStandalone(def)) {
      const own = appDef(current.type);
      if (own && own.accent) return own.accent;
    }
    return "";
  }
  return {
    presentTint: tint,
    // A group's colour: its app's, or the app it stands for (mount's guess for a group with no
    // app of its own), or the colour of the item it was launched from.
    presentGroupTint(target) {
      const group = resolve(target);
      if (!group) return "";
      const own = group.app ? appDef(group.app) : inferredAppOf(group);
      if (own) return own.accent || "";
      const app = appItemOf(group) ? getItem(group.appItem) : null;
      return app ? tint(app) : "";
    },
    // Where a window stands in the tree, for the overlay: its item and path, its place as
    // indices, what it is beside, the frame it is in, what a new window in it would be, and its
    // share of the stage. null for no such window.
    presentWindowFacts(id) {
      let hit = null;
      (function walk(node, parent, index, path, share) {
        if (hit || !node) return;
        if (node.type === "leaf") {
          if (node.id === id) hit = { node, parent, index, path, share };
          return;
        }
        // A frame divides nothing: what it holds has the whole of its slot.
        if (node.type === "group") {
          walk(node.children[0], node, 0, [...path, 0], share);
          return;
        }
        const ratio = ratioOf(node);
        walk(node.children[0], node, 0, [...path, 0], share * ratio);
        walk(node.children[1], node, 1, [...path, 1], share * (1 - ratio));
      })(layoutRoot(), null, -1, [], 1);
      if (!hit) return null;
      return {
        id,
        itemId: currentItemId(hit.node),
        itemPath: [...hit.node.path],
        path: hit.path.length ? hit.path.join(" › ") : "root",
        depth: hit.path.length,
        parent: hit.parent ? describeNode(hit.parent) : "root",
        group: (groupOf(id) || {}).id || "",
        newItem: defaultItemFor(id),
        // Only a split has a window beside it; a frame holds one thing.
        sibling: hit.parent && hit.parent.type === "split" ? describeNode(hit.parent.children[1 - hit.index]) : "—",
        share: hit.share,
      };
    },
    // The links an item follows (each { key, spec, to }).
    presentItemLinks: (item) => linksOf(item),
  };
}

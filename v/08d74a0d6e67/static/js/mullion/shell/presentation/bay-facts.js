// What a bay and the app frames say to the screen, by id (render deps, after step 4): a bay's
// name and where it is on screen, which bay a window is in or stands in for, what a window is
// called (also one a bay's other sash keeps aside), whether a window is part of an app and
// which app frame holds it. Read off bays, hotkeys and the layout; render asks here instead.
export function createBayFacts({ said, bayName, bayRecord, bayFrame, bayOf, isSlotLeaf, findLeaf, leafIds, currentItemId, stashedNode, outerAppFrame, groupOf, appDef, groupName, itemLabel }) {
  return {
    // null for no such bay; else { id, name, frameId (null while it is not on screen), firstWindow,
    // inApp (its frame is inside an app: an app frame round the bay's own frame, which is where a
    // hotkey of the bay is kept -- a bay frame that is an app itself has no app to name it in) }.
    presentBay(bayId) {
      const record = bayId ? bayRecord(bayId) : null;
      if (!record) return null;
      const frame = bayFrame(bayId);
      return {
        id: bayId,
        name: said(bayName(record)),
        frameId: frame ? frame.id : null,
        firstWindow: frame ? leafIds(frame)[0] || null : null,
        inApp: Boolean(frame && groupOf(frame.id) && outerAppFrame(groupOf(frame.id).id)),
      };
    },
    // { frameId, bayId } of the bay frame a window is inside (nulls when none), and whether the
    // window is that bay's placeholder (`slot`).
    presentWindowBay(windowId) {
      const frame = bayOf(windowId);
      const leaf = findLeaf(windowId);
      return { frameId: frame ? frame.id : null, bayId: frame ? frame.bay : null, slot: Boolean(leaf && isSlotLeaf(leaf)) };
    },
    // What a window or a group is called, on screen or kept aside by a bay's other sash.
    presentWindowName(id) {
      const node = id && (findLeaf(id) || stashedNode(id));
      if (!node) return "";
      return node.type === "group" ? groupName(node) : itemLabel(currentItemId(node));
    },
    presentWindowExists: (id) => Boolean(id && (findLeaf(id) || stashedNode(id))),
    // A window or a named group inside an app (what an app's hotkeys can point at).
    presentInApp(id) {
      const node = id && findLeaf(id);
      return Boolean(node && outerAppFrame(node.id) && (node.type === "leaf" || (node.app && appDef(node.app))));
    },
    // The id of the outermost app frame a window is in, or null.
    presentAppFrameOf: (id) => (outerAppFrame(id) || {}).id || null,
  };
}

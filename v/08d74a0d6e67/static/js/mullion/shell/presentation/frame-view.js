// What a node of the window tree shows, read off the layout, its bay and its app in one place
// (docs/single-dom-module-proposal.md, render deps step 3b): render draws from this and does not
// ask the layout, the bays or the apps itself. Every node is named by its id (a split by the one
// the layout gives it while the shell runs), and names what it holds by theirs: a split its two
// children, a group what is drawn inside it.
export function frameView(node, { toward = [] } = {}, d) {
  const { layoutRoot, groupOf, findParent, screensOf, knownType, ROOT_DEFAULT_ITEM, bayRecord, bayOf, activeSash, isSlotLeaf, BAY_SLIDES, appDef, itemTypes, t, said, bayName, sashName, frameTitleInfo, groupTitleInfo, baySlotInfo, nodeId, ratioOf, groupContent, seamSegments, leafIds, currentItemId } = d;
  if (node.type === "split") {
    return { id: nodeId(node), type: "split", dir: node.dir, ratio: ratioOf(node), children: node.children.map(nodeId), segments: seamSegments(node), windowIds: leafIds(node) };
  }
  const isGroup = node.type === "group";
  const slot = !isGroup && isSlotLeaf(node);
  // Registered in a bay -- framed by it directly, not inside something that is (an app's
  // windows) and not its placeholder: the way to its next sash.
  const frame = node.bay ? null : groupOf(node.id);
  const record = frame && frame.bay && !slot ? bayRecord(frame.bay) : null;
  const bay = record ? { id: record.id, sashes: record.sashes, name: said(bayName(record)) } : null;
  const slide = bay ? bayAxisOf(frame, d) : { axis: "horizontal", reverse: false };
  const view = {
    id: node.id,
    type: node.type,
    isRoot: node === layoutRoot(),
    isBay: Boolean(node.bay),
    bayId: node.bay || null,
    // The app the frame was launched as, as its bar names it.
    app: node.app && appDef(node.app) ? { name: appDef(node.app).name, icon: appDef(node.app).icon } : null,
    collapsed: Boolean(node.collapsed),
    expanded: !node.detailed,
    pinned: Boolean(node.pinned),
    slot,
    title: frameTitleInfo(node, { t, toward, bay, slide }),
    // The item it shows, the windows in it (itself, for a window), and its steps back: a
    // window's path, or a group (null) and its screens.
    shownItem: currentItemId(node) || null,
    windowIds: leafIds(node),
    steps: isGroup ? [null, ...screensOf(node)] : [...(node.path || [])],
  };
  if (slot) {
    const held = bayOf(node.id);
    const sash = held && activeSash(bayRecord(held.bay));
    view.slotWords = baySlotInfo(sash ? said(sashName(sash)) : "", t);
  }
  if (isGroup) {
    // A group launched as an app is that app; a frame that holds nothing in particular (the
    // stage, two windows dropped together) is named after nothing.
    view.held = node.defaultItem === ROOT_DEFAULT_ITEM ? null : knownType(node.defaultItem);
    view.hasScreens = screensOf(node).length > 0;
    view.content = nodeId(groupContent(node));
    view.groupTitle = groupTitleInfo(view.held, node.app ? appDef(node.app) : null, { itemTypes, t });
    // Two windows dropped together: a new group, by the group icon, till it is made an app.
    if (!view.groupTitle && !node.bay && node !== layoutRoot()) view.groupTitle = { icon: "group", label: t("mu.value.groupFrame") };
  }
  return view;
}

// Which way a bay's sashes slide: as it was set, or along the split it stands in.
export function bayAxisOf(bayFrame, { bayRecord, BAY_SLIDES, findParent }) {
  const record = bayFrame && bayFrame.bay ? bayRecord(bayFrame.bay) : null;
  const mode = record && BAY_SLIDES.includes(record.slide) ? record.slide : "auto";
  // `left`: the next sash comes in from the left, so forward moves right.
  if (mode !== "auto") return { axis: mode === "left" || mode === "right" ? "horizontal" : "vertical", reverse: mode === "left" || mode === "up" };
  const found = bayFrame && findParent(bayFrame.id);
  return { axis: found && found[0] && found[0].type === "split" && found[0].dir === "col" ? "vertical" : "horizontal", reverse: false };
}

// The stage as a whole: its id, every window, every group, and the frames launched as an app.
// null while nothing is open.
export function stageView({ layoutRoot, nodeId, leafIds, eachGroup }) {
  const root = layoutRoot();
  if (!root) return null;
  const groupIds = [];
  const appFrameIds = [];
  eachGroup(root, (group) => groupIds.push(group.id));
  (function walk(node) {
    if (!node) return;
    if (node.app) appFrameIds.push(node.id);
    if (node.children) node.children.forEach(walk);
  })(root);
  return { id: nodeId(root), windowIds: leafIds(root), groupIds, appFrameIds };
}

// What a part of the tree is, as one string: the same windows showing the same paths in the same
// places, the same groups with the same bays, apps and screens. Two drawings of the same shape
// differ only in what can be changed where it stands (folds, sizes, buttons).
export function shapeOf(node, { screensOf }) {
  if (!node) return "";
  if (node.type === "leaf") return `L${node.id}:${node.path.join(">")}:${node.app || ""}`;
  if (node.type === "group") {
    return `G${node.id}:${node.bay || ""}:${node.app || ""}:${node.appItem || ""}:${node.defaultItem || ""}:${screensOf(node).join(">")}(${node.children.map((child) => shapeOf(child, { screensOf })).join(",")})`;
  }
  return `S${node.dir}(${node.children.map((child) => shapeOf(child, { screensOf })).join(",")})`;
}

// A node of the tree as plain facts, cheap to make (no words): what render holds instead of the
// layout's node. `view: true` tells presentation and interaction to look the node up again by
// its id. Children are named by id.
export function nodeView(node, { nodeId, ratioOf, layoutRoot, groupContent }) {
  if (!node) return null;
  const view = {
    view: true,
    id: nodeId(node),
    type: node.type,
    isRoot: node === layoutRoot(),
    collapsed: node.collapsed === true,
    expanded: !node.detailed,
    pinned: node.pinned && typeof node.pinned === "object" ? { ...node.pinned } : null,
    // Absent is the default set (see hiddenToolsOf), not "none hidden".
    hiddenTools: Array.isArray(node.hiddenTools) ? [...node.hiddenTools] : undefined,
    bay: node.bay || null,
    app: node.app || null,
    appItem: node.appItem || null,
    defaultItem: node.defaultItem || null,
    path: Array.isArray(node.path) ? [...node.path] : [],
  };
  if (node.children) view.children = node.children.map(nodeId);
  if (node.type === "group") view.content = nodeId(groupContent(node));
  if (node.type === "split") {
    view.dir = node.dir;
    view.ratio = ratioOf(node);
  }
  return view;
}

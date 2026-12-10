// Window operations use IDs and plain data; they never receive page elements.
export const TITLE_TOOLS = ["close", "collapse", "pin", "nextSash", "prevSash", "presets", "detail", "settings", "unsash", "addSash"];

// Tools in the menu until a window is set to wear them, whatever else its settings say (they came after
// many windows had their settings saved): a "+tool" in the saved list wears it.
const OFF_UNTIL_SHOWN = ["unsash", "addSash", "presets"];

export function hiddenToolsOf(node) {
  // A window nobody has set up wears only collapse/expand; the rest are in its menu.
  const saved = Array.isArray(node?.hiddenTools) ? node.hiddenTools : TITLE_TOOLS.filter(tool => tool !== "collapse");
  const wanted = saved.flatMap(tool => tool === "sash" ? ["prevSash", "nextSash"] : [tool]);
  return TITLE_TOOLS.filter(tool => (OFF_UNTIL_SHOWN.includes(tool) ? !saved.includes(`+${tool}`) : wanted.includes(tool)));
}

export function createWindowActions({ findLeaf, layoutRoot, closeWindow, commit, setWindowExpanded, setWindowPinned, setWindowHiddenTools, setWindowCollapsed, groupOf, groupContent, moveWindow, groupWindow, swapWindows, registerInBay, bayOf, isSlotLeaf, DIRECTIONS, appDef, launchAppNode, swapNode, setSplitRatio }) {
  const allCollapsedWith = (node, folded) => {
    if (!node) return false;
    if (node === folded) return true;
    if (node.bay) return allCollapsedWith(groupContent(node), folded);
    if (node.type !== "split") return node.collapsed === true || node === folded;
    return node.children.every(child => allCollapsedWith(child, folded));
  };
  const targetOf = node => {
    const group = groupOf(node.id);
    if (!group || group === layoutRoot() || group.collapsed) return node;
    if (!allCollapsedWith(groupContent(group), node)) return node;
    // A bay has no bar to fold to: the frame around it folds, if everything
    // there is folded with it; otherwise the window folds on its own.
    if (group.bay) {
      const up = targetOf(group);
      return up === group ? node : up;
    }
    return targetOf(group);
  };
  const saveInPlace = () => commit({ keep: true, inPlace: true });
  return id => ({
    close() {
      const node = findLeaf(id);
      if (!node || node === layoutRoot()) return false;
      if (!closeWindow(id)) return false;
      commit();
      return true;
    },
    reopen() {
      const frame = findLeaf(id);
      if (!frame?.app || !appDef(frame.app)) return false;
      const fresh = launchAppNode(frame.app);
      if (!fresh || !swapNode(frame, fresh)) return false;
      commit();
      return true;
    },
    moveTo(targetId, where) {
      if (!id || !targetId || id === targetId || !findLeaf(id) || !findLeaf(targetId)) return false;
      if (where === "register") return registerInBay(id, targetId);
      if (where === "swap") {
        if (!swapWindows(id, targetId)) return false;
        commit();
        return true;
      }
      if (where === "group") return groupWindow(id, targetId);
      if (!Object.hasOwn(DIRECTIONS, where)) return false;
      const target = findLeaf(targetId);
      const bay = isSlotLeaf(target) ? bayOf(targetId) : null;
      return moveWindow(id, bay ? bay.id : targetId, where);
    },
    collapseTarget(collapsed) {
      const node = findLeaf(id);
      if (!node || (collapsed && node === layoutRoot())) return null;
      return (collapsed ? targetOf(node) : node).id;
    },
    collapse(collapsed) {
      const node = findLeaf(id);
      if (!node || (collapsed && node === layoutRoot()) || !setWindowCollapsed(id, collapsed)) return false;
      saveInPlace();
      return true;
    },
    // Seams set at once ([{ path, ratio }], paths from the layout root), after a fold that should leave
    // the other windows where they were.
    setRatios(list) {
      let changed = false;
      for (const { path, ratio } of list || []) {
        const node = Array.isArray(path) ? path.reduce((one, index) => one?.children?.[index], layoutRoot()) : null;
        if (node?.type === "split" && Number.isFinite(ratio) && setSplitRatio(node, Math.min(0.95, Math.max(0.05, ratio)))) changed = true;
      }
      if (changed) saveInPlace();
      return changed;
    },
    expand(on) {
      if (!findLeaf(id) || !setWindowExpanded(id, on)) return false;
      saveInPlace();
      return true;
    },
    pin(size) {
      const node = findLeaf(id);
      if (!node || node === layoutRoot() || (size && node.collapsed)) return false;
      if (!setWindowPinned(id, size)) return false;
      saveInPlace();
      return true;
    },
    showTool(tool, shown) {
      const node = findLeaf(id);
      if (!node || !TITLE_TOOLS.includes(tool)) return false;
      const hidden = new Set(hiddenToolsOf(node));
      if (shown) hidden.delete(tool);
      else hidden.add(tool);
      const list = [...TITLE_TOOLS.filter(one => hidden.has(one) && !OFF_UNTIL_SHOWN.includes(one)), ...OFF_UNTIL_SHOWN.filter(one => !hidden.has(one)).map(one => `+${one}`)];
      if (!setWindowHiddenTools(id, list)) return false;
      saveInPlace();
      return true;
    },
  });
}

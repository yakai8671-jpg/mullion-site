// The screen supplies measurements; layout choices and mutations stay here.
export function createDirectionalExpand({ findLeaf, findParent, findNodeParent, groupContent, DIRECTIONS, setWindowCollapsed, setSplitRatio, commit }) {
  const allCollapsed = node => {
    if (!node) return false;
    if (node.bay) return allCollapsed(groupContent(node));
    return node.type === "split" ? node.children.every(allCollapsed) : node.collapsed === true;
  };
  const neighbourSide = (id, direction) => {
    const spec = DIRECTIONS[direction];
    if (!spec) return null;
    let found = findParent(id);
    // A bay has no bar of its own: what its sash shows sits where the bay does.
    while (found?.[0]?.bay) found = findParent(found[0].id);
    while (found?.[0]?.type === "split") {
      const [parent, index] = found;
      if (parent.dir === spec.dir && index === (spec.first ? 1 : 0))
        return { split: parent, index, beside: parent.children[spec.first ? 0 : 1] };
      const up = findNodeParent(parent);
      found = up ? [up.parent, up.index] : null;
    }
    return null;
  };
  const openAtEdge = (node, dir, near) => {
    if (!node || allCollapsed(node)) return [];
    if (node.type !== "split") return [node];
    if (node.dir !== dir) return node.children.flatMap(child => openAtEdge(child, dir, near));
    const nearest = openAtEdge(node.children[near], dir, near);
    return nearest.length ? nearest : openAtEdge(node.children[1 - near], dir, near);
  };
  const fold = node => {
    if (node.type === "split") node.children.forEach(fold);
    else if (node.bay) { const content = groupContent(node); if (content) fold(content); }
    else setWindowCollapsed(node.id, true);
  };
  const describe = (id, direction) => {
    if (!findLeaf(id)) return null;
    const side = neighbourSide(id, direction);
    if (!side) return null;
    const { dir, first } = DIRECTIONS[direction];
    const targets = openAtEdge(side.beside, dir, first ? 1 : 0);
    return targets.length ? { ...side, targets, dir } : null;
  };
  return id => ({
    plan(direction) {
      const found = describe(id, direction);
      return found ? { targetIds: found.targets.map(node => node.id), axis: found.dir, index: found.index } : null;
    },
    // `inner`: the splits inside what is beside, along the same axis, each with the ratio that keeps its
    // open windows at the size they had -- the folded frame's room goes to the one opening, not to them.
    apply(direction, plan, { gain, total, besideSize, inner = [] }) {
      const found = describe(id, direction);
      if (!found || !plan || found.dir !== plan.axis || found.index !== plan.index ||
          found.targets.length !== plan.targetIds.length || found.targets.some((node, i) => node.id !== plan.targetIds[i])) return false;
      if (![gain, total, besideSize].every(Number.isFinite)) return false;
      setWindowCollapsed(id, false);
      found.targets.forEach(fold);
      if (total > 0 && gain > 0 && !allCollapsed(found.beside)) {
        const share = (besideSize - gain) / total;
        const first = found.index === 1 ? share : 1 - share;
        setSplitRatio(found.split, Math.min(0.95, Math.max(0.05, first)));
      }
      for (const { node, ratio } of inner) {
        if (Number.isFinite(ratio) && !node.children.some(allCollapsed)) setSplitRatio(node, Math.min(0.95, Math.max(0.05, ratio)));
      }
      commit({ keep: true, inPlace: true });
      return true;
    },
  });
}

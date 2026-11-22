// A split has no ID. Resolve its path once and reject a changed tree at commit.
// The session also turns where the pointer is (px along the split, measured by render) into the
// ratio: `geom` is { seam, inner } (the seam's thickness, the room the two sides divide).
export function createResizeSession({ layoutRoot, setSplitRatio, commit, ratioOf, ratioAt, snapRatio }) {
  const resolve = path => {
    let node = layoutRoot();
    for (const index of path) {
      if (!Number.isInteger(index) || index < 0 || !Array.isArray(node?.children)) return null;
      node = node.children[index];
    }
    return node?.type === "split" ? node : null;
  };
  return path => {
    if (!Array.isArray(path)) return null;
    const address = [...path];
    const split = resolve(address);
    if (!split) return null;
    let changed = false, finished = false;
    const startRatio = ratioOf(split);
    return {
      // The ratio the split had when the drag began.
      startRatio,
      // A place along the split as a ratio.
      ratioAt: (pos, geom) => ratioAt(pos, geom),
      // Where the seam goes for the pointer at `pos`: followed from where it began (`from`, a
      // relayed drag) or put where the pointer is, then drawn to the nearest target in reach.
      follow(pos, geom, { from = null, targets = [], snapDistance, minPane, maxPane }) {
        const at = from === null
          ? ratioAt(pos, geom)
          : Math.min(0.98, Math.max(0.02, startRatio + ratioAt(pos, geom) - from));
        return snapRatio(at, geom.inner, targets, { snapDistance, minPane, maxPane });
      },
      apply(ratio) {
        if (finished || resolve(address) !== split || !Number.isFinite(ratio)) return false;
        changed = Boolean(setSplitRatio(split, ratio));
        return changed;
      },
      commit() {
        if (finished) return false;
        finished = true;
        if (!changed || resolve(address) !== split) return false;
        commit({ keep: true, inPlace: true });
        return true;
      },
    };
  };
}

// Balance measured space around a folding bar. Paths identify splits without
// handing mutable layout nodes to the screen's operation.
export function createBalanceSession({ layoutRoot, groupContent, setSplitRatio, scheduleSave, scheduleLaunchKeep }) {
  const resolve = path => {
    let node = layoutRoot();
    for (const index of path) {
      if (!Number.isInteger(index) || index < 0 || !Array.isArray(node?.children)) return null;
      node = node.children[index];
    }
    return node?.type === "split" ? node : null;
  };
  const allCollapsed = node => {
    if (!node) return false;
    if (node.bay) return allCollapsed(groupContent(node));
    return node.type === "split" ? node.children.every(allCollapsed) : node.collapsed === true;
  };
  return ({ sides, bar, current, remembered }) => {
    if (!Array.isArray(sides) || sides.length !== 2 || ![bar, current].every(Number.isFinite) ||
        (remembered != null && !Number.isFinite(remembered))) return null;
    const need = (remembered || current) - bar;
    if (Math.abs(need) < 2) return null;
    if (sides.some(side => !Array.isArray(side.path) || !Number.isFinite(side.size) || ![0, 1].includes(side.index))) return null;
    // Each side gives half; one that would go below the least it may be (`least`) gives only down to it
    // and the other gives the rest -- so opening never squeezes a neighbour into folding.
    const room = sides.map(side => need > 0 ? Math.max(0, side.size - Math.max(48, side.least || 0)) : Infinity);
    let gives = [need / 2, need / 2];
    if (need > 0) {
      const short = [0, 1].map(i => Math.max(0, gives[i] - room[i]));
      gives = [Math.min(room[0], gives[0] + short[1]), Math.min(room[1], gives[1] + short[0])];
      if (gives[0] + gives[1] < 2) return null;
    }
    const held = sides.map(side => ({ ...side, path: [...side.path], node: resolve(side.path) }));
    if (held.some(side => !side.node)) return null;
    let finished = false;
    const adjusted = new Set();
    return {
      adjust(i, total) {
        const side = held[i];
        if (finished || !side || adjusted.has(i) || resolve(side.path) !== side.node) return null;
        if (allCollapsed(side.node.children[side.index])) { adjusted.add(i); return { skipped: true }; }
        if (!Number.isFinite(total) || total <= 0) return null;
        const wanted = side.size - gives[i];
        const first = side.index === 1 ? wanted : total - wanted;
        const ratio = Math.min(.95, Math.max(.05, first / total));
        if (!setSplitRatio(side.node, ratio)) return null;
        adjusted.add(i);
        return { ratio };
      },
      // A split between the two sides keeps the part not holding the bar at `size`, so only the
      // neighbours give room to it (the rest of the row is left as it was).
      hold(path, index, size, total) {
        const node = finished ? null : resolve(path);
        if (!node || ![0, 1].includes(index) || !Number.isFinite(size) || !Number.isFinite(total) || total <= 0) return null;
        if (node.children.some(allCollapsed)) return { skipped: true };
        const first = index === 1 ? total - size : size;
        const ratio = Math.min(.95, Math.max(.05, first / total));
        return setSplitRatio(node, ratio) ? { ratio } : null;
      },
      finish() {
        if (finished || adjusted.size !== held.length || held.some(side => resolve(side.path) !== side.node)) return false;
        finished = true;
        scheduleSave();
        scheduleLaunchKeep();
        return true;
      },
    };
  };
}

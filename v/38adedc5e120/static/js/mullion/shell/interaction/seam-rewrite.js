// Rewrite a split by path; return the path of the new seam to be dragged.
export function createSeamRewrite({ layoutRoot, splitAt, isolateSegment, swapNode }) {
  const resolve = path => {
    let node = layoutRoot();
    for (const index of path) {
      if (!Number.isInteger(index) || index < 0 || !Array.isArray(node?.children)) return null;
      node = node.children[index];
    }
    return node?.type === "split" ? node : null;
  };
  const pathTo = (node, target, path = []) => {
    if (node === target) return path;
    if (!Array.isArray(node?.children)) return null;
    for (let i = 0; i < node.children.length; i++) {
      const found = pathTo(node.children[i], target, [...path, i]);
      if (found) return found;
    }
    return null;
  };
  return ({ path, mode, direction, position, from, to }) => {
    if (!Array.isArray(path)) return null;
    const original = resolve(path);
    if (!original) return null;
    let replacement, target;
    if (mode === "line") {
      if (!["row", "col"].includes(direction) || !Number.isFinite(position) || position <= 0 || position >= 1) return null;
      replacement = { type: "split", dir: direction, ratio: position, children: splitAt(original, direction, position) };
      target = replacement;
    } else if (mode === "band") {
      if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > 1 || from >= to) return null;
      ({ replacement, target } = isolateSegment(original, from, to));
    } else return null;
    const relative = pathTo(replacement, target);
    if (!relative || !swapNode(original, replacement)) return null;
    return [...path, ...relative];
  };
}

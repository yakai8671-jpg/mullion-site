// Plan which measured pieces surround a seam, then rebuild without DOM access.
export function createMeasuredSeam({ layoutRoot, groupContent, swapNode }) {
  const resolve = path => path.reduce((node, i) => node?.children?.[i], layoutRoot());
  const allCollapsed = node => {
    if (!node) return false;
    if (node.bay) return allCollapsed(groupContent(node));
    return node.type === "split" ? node.children.every(allCollapsed) : node.collapsed === true;
  };
  const flatten = (node, path, dir) => node.type === "split" && node.dir === dir
    ? node.children.flatMap((child, i) => flatten(child, [...path, i], dir)) : [{ node, path }];
  const relativePath = (node, target, path = []) => {
    if (node === target) return path;
    for (let i = 0; i < (node.children || []).length; i++) {
      const found = relativePath(node.children[i], target, [...path, i]);
      if (found) return found;
    }
    return null;
  };
  return path => {
    if (!Array.isArray(path) || path.some(i => !Number.isInteger(i) || i < 0)) return null;
    const split = resolve(path);
    if (!split || split.type !== "split") return null;
    const dir = split.dir;
    const left = flatten(split.children[0], [...path, 0], dir);
    const right = flatten(split.children[1], [...path, 1], dir);
    const pairPieces = [...left, ...right];
    const pair = left.length === 1 && right.length === 1 || pairPieces.some(one => allCollapsed(one.node))
      ? null : { pieces: pairPieces, k: left.length - 1, base: [...path], original: split };
    let topPath = [...path];
    while (topPath.length) {
      const parentPath = topPath.slice(0, -1), parent = resolve(parentPath);
      if (!parent || parent.type !== "split" || parent.dir !== dir) break;
      topPath = parentPath;
    }
    const top = resolve(topPath), pieces = flatten(top, topPath, dir);
    let across = null;
    if (pieces.some(one => allCollapsed(one.node))) {
      const start = pieces.findIndex(one => one.node === left[0].node);
      if (start >= 0) {
        const k = start + left.length - 1;
        let a = k, b = k + 1;
        while (a >= 0 && allCollapsed(pieces[a].node)) a--;
        while (b < pieces.length && allCollapsed(pieces[b].node)) b++;
        if (a < 0 || b >= pieces.length) across = { refuse: true };
        else if (!(left.length === k - a + 1 && left[0].node === pieces[a].node && right.length === b - k && right[right.length - 1].node === pieces[b].node))
          across = { pieces, k, a, b, base: topPath, original: top };
      }
    }
    const publicPlan = plan => !plan ? null : plan.refuse ? { refuse: true } : { paths: plan.pieces.map(one => [...one.path]) };
    return {
      direction: dir,
      pair: publicPlan(pair),
      across: publicPlan(across),
      apply(mode, sizes, seam) {
        const plan = mode === "pair" ? pair : mode === "across" ? across : null;
        if (!plan || plan.refuse || resolve(plan.base) !== plan.original || resolve(path) !== split ||
            plan.pieces.some(one => resolve(one.path) !== one.node) || !Array.isArray(sizes) || sizes.length !== plan.pieces.length ||
            sizes.some(n => !Number.isFinite(n) || n <= 0) || !Number.isFinite(seam) || seam < 0) return null;
        const items = plan.pieces.map((one, i) => ({ node: one.node, size: sizes[i] }));
        const join = (a, b) => ({ node: { type: "split", dir, ratio: Math.min(.98, Math.max(.02, a.size / (a.size + b.size))), children: [a.node, b.node] }, size: a.size + seam + b.size });
        let target;
        if (mode === "pair") target = join(items[plan.k], items[plan.k + 1]);
        else {
          const run = (from, to) => { let result = items[to]; for (let i = to - 1; i >= from; i--) result = join(items[i], result); return result; };
          target = join(run(plan.a, plan.k), run(plan.k + 1, plan.b));
        }
        let built = target;
        const first = mode === "pair" ? plan.k : plan.a;
        const last = mode === "pair" ? plan.k + 1 : plan.b;
        for (let i = first - 1; i >= 0; i--) built = join(items[i], built);
        for (let i = last + 1; i < items.length; i++) built = join(built, items[i]);
        const targetPath = relativePath(built.node, target.node);
        if (!targetPath || !swapNode(plan.original, built.node)) return null;
        return [...plan.base, ...targetPath];
      },
    };
  };
}

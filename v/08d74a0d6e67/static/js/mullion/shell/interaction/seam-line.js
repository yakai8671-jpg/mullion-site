// Which seam a drag takes: the whole line a split's seam belongs to (the outermost split whose
// own cut it lines up with), and whether a band of a seam runs edge to edge. Positions come
// measured from render; the tree is read here.
export function createSeamLine({ ancestorsOf, fullCuts, CUT_EPS, findNode }) {
  // A split handed in as a view made by presentNode is looked up again by its id.
  const resolve = (x) => (x && x.view ? findNode(x.id) : x);
  return {
    // `line`: where the seam's centre is on the page; `measure(split)` -> { start, size } of a
    // split on the page, or null where it is not drawn. { node, pos } of the outermost split
    // the seam runs on through, or null. `bands`: how many bands this seam is in.
    lineThrough(target, line, measure, bands) {
      const split = resolve(target);
      let best = null;
      const trail = ancestorsOf(split) || [];
      for (let i = trail.length - 1; i >= 0; i -= 1) {
        const outer = trail[i];
        // A frame is where a line ends: what is outside it is another layout.
        if (outer.type !== "split") break;
        const box = measure(outer);
        if (!box || box.size <= 0) break;
        const at = (line - box.start) / box.size;
        const cut = fullCuts(outer, split.dir).find((one) => Math.abs(one - at) * box.size <= 4);
        if (cut === undefined) break;
        best = { node: outer, pos: cut };
      }
      if (best) return best;
      return bands > 1 ? { node: split, pos: null } : null;
    },
    // Whether the band from..to (fractions along the seam) is the whole seam.
    wholeBand: (from, to) => from <= CUT_EPS && to >= 1 - CUT_EPS,
  };
}

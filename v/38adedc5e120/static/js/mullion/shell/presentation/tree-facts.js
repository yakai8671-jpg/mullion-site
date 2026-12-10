// What the window tree says about how it is drawn, read off the layout alone: whether a part of
// it is all folded, which way a folded frame's bar lies (the context a split hands its children),
// where a folded frame can open into, which seam a bar stands in front of, and which bands of a
// seam have an open frame beside them. Moved from render's frames (render deps step 3c, 2026-11-14).
export function createTreeFacts({ layoutRoot, findParent, findNodeParent, groupContent, ancestorsOf, edgeFrames, DIRECTIONS }) {
  // ---- collapsing ------------------------------------------------------
  // Whether everything under a node is collapsed. A split with one open child
  // is not: it still has to divide its space.
  function allCollapsed(node) {
    if (!node) return false;
    // A bay has no bar of its own: it is as folded as what it shows, and
    // gives up its room the way that would.
    if (node.bay) return allCollapsed(groupContent(node));
    // A group collapses as one frame, the way a window does -- its tabs have
    // no bar of their own to be reduced to.
    if (node.type !== "split") return node.collapsed === true;
    return node.children.every(allCollapsed);
  }

  // Whether the splits in an arrangement run both ways: a row somewhere inside
  // a column, or a column inside a row.
  function mixedAxes(node) {
    return Boolean(node) && node.type === "split" && node.children.some((child) => child.type === "split" && (child.dir !== node.dir || mixedAxes(child)));
  }

  // The first seam met walking outward from `split` towards `side` (0: where
  // children[0] is, 1: children[1]) with only bars in between, or null.
  function seamBeyond(split, side) {
    const trail = ancestorsOf(split) || [];
    let cur = split;
    for (let i = trail.length - 1; i >= 0; i -= 1) {
      const parent = trail[i];
      if (parent.type !== "split" || parent.dir !== split.dir) return null;
      const at = parent.children.indexOf(cur);
      // Bars on the near side of the seam lead outward only through the
      // parent's seam on that same side. A parent that has this split on the
      // bars' side of its own seam has only what lies behind it to offer: its
      // seam is not beyond the bars, but the walk goes on outward past it --
      // Z | (W | bar) | bar | W is the same as W | bar | bar | W.
      if (at === 1 - side && !allCollapsed(parent.children[side])) return parent;
      cur = parent;
    }
    return null;
  }

  // A seam with a bar on one side has nothing of its own to divide. But
  // between two open windows --  A | bar | B  -- it is B's edge, and moving it
  // is moving B's edge: the bar keeps its width, so what B gives up goes to
  // A. Whether there is such a seam beyond the bars is what this answers (a
  // seam with no open window past its bars is not offered); the drag itself is
  // the seam's own (see the measured seam operation). Found by walking outward along the
  // same axis while there are only bars in between; a frame, a turn of axis or
  // running out of layout ends the walk with nothing.
  function seamRelay(split) {
    if (!split || split.type !== "split") return null;
    const shut = split.children.map(allCollapsed);
    if (!shut.some(Boolean) || shut.every(Boolean)) return null;
    // The bars are on this side of the seam; the seam wanted is beyond them.
    return seamBeyond(split, shut[0] ? 0 : 1);
  }

  // Whether a band of a split's seam divides anything: a seam is drawn where an
  // open window is beside it. Between two bars there is nothing to divide -- a
  // bar is its own size -- and no line is drawn there, nor can it be taken hold of.
  function seamBandShown(node, from, to) {
    const beside = [
      ...edgeFrames(node.children[0], node.dir, "end", from, to),
      ...edgeFrames(node.children[1], node.dir, "start", from, to),
    ];
    return beside.some((frame) => !allCollapsed(frame));
  }

  // What lies beside a frame in one direction: the other side of the nearest
  // split, walking up, that divides along that axis with the frame on the
  // near side. Only inside the frame's own group -- the group's edge is as
  // far as its windows can grow. null when nothing is there.
  function neighbourSide(id, direction) {
    const { dir, first } = DIRECTIONS[direction];
    let found = findParent(id);
    // A bay has no bar of its own: what its sash shows sits where the bay does.
    while (found && found[0] && found[0].bay) found = findParent(found[0].id);
    while (found && found[0] && found[0].type === "split") {
      const [parent, index] = found;
      // `first` is the newcomer's side for a guide: up/left is child 0, so
      // what is above or to the left of this side is child 0 too.
      if (parent.dir === dir && index === (first ? 1 : 0)) {
        return { split: parent, index, beside: parent.children[first ? 0 : 1] };
      }
      found = findNodeParent(parent);
      found = found ? [found.parent, found.index] : null;
    }
    return null;
  }

  function neighbourToward(id, direction) {
    const side = neighbourSide(id, direction);
    return side ? side.beside : null;
  }

  // The directions a collapsed frame can open into by taking the room of
  // what is there: only along the row or column it is in (the split it sits
  // in divides that way -- left and right in a row, up and down in a
  // column), only where something is, and only where it is not all bars
  // already -- there plain expanding gives the same room.
  function expandDirections(node) {
    let found = findParent(node.id);
    while (found && found[0] && found[0].bay) found = findParent(found[0].id);
    const parent = found && found[0];
    const axis = parent && parent.type === "split" ? parent.dir : null;
    return Object.keys(DIRECTIONS).filter((d) => {
      if (DIRECTIONS[d].dir !== axis) return false;
      const beside = neighbourToward(node.id, d);
      return beside && !allCollapsed(beside);
    });
  }

  // A path is plain data; interaction resolves it against the current layout.
  function splitPath(node) {
    const ancestors = ancestorsOf(node);
    return ancestors && ancestors.map((parent, index) => parent.children.indexOf(ancestors[index + 1] || node));
  }

  function splitAtPath(path) {
    return path.reduce((node, index) => node?.children?.[index], layoutRoot());
  }

  // The same for a split, found by identity (splits have no id).
  function contextOfSplit(split) {
    const trail = ancestorsOf(split) || [];
    const parent = trail[trail.length - 1];
    if (!parent) return null;
    if (parent.type === "group") return parent.bay ? contextFor(parent) : stageContext(parent);
    const index = parent.children.indexOf(split);
    return splitChildContext(parent, contextOfSplit(parent), parent.children.map(allCollapsed), index);
  }

  // What buildNode was handed for a node when the layout was drawn: the
  // axis of the split it sits in and whether the other side still wants
  // room -- worked out again from the tree, for drawing one frame anew.
  function contextFor(node) {
    const found = findParent(node.id);
    const parent = found && found[0];
    if (!parent) return null;
    if (parent.type === "group") return parent.bay ? contextFor(parent) : stageContext(parent);
    const index = found[1];
    return splitChildContext(parent, contextOfSplit(parent), parent.children.map(allCollapsed), index);
  }

  // An arrangement with every window in it minimised, and the splits among
  // them running both ways (one above two, say): bars drawn the wide way
  // round each took a share of the room and stood in a screen of nothing. So
  // they lie sideways, as the bars of an open window's neighbours do, in a
  // block as wide as they are: the lower two are columns side by side and the
  // upper is as wide as both. `inherit` tells every bar in it, however the
  // splits run (see splitChildContext, which starts it at any such split);
  // `compact` is for the stage's own content, which would otherwise be as
  // wide as the stage. Other arrangements are drawn as before.
  function stageContext(node) {
    if (node !== layoutRoot()) {
      // A group window with everything in it minimised, beside an open window in a row: its bars make room
      // for that window as a column of them would (splitChildContext), standing sideways at its start.
      const content = groupContent(node);
      if (!content || !allCollapsed(content)) return null;
      const outer = contextFor(node);
      return outer && outer.dir === "row" && outer.siblingOpen ? { dir: "row", siblingOpen: false, inherit: true, compact: true } : null;
    }
    const content = groupContent(node);
    return content && mixedAxes(content) && allCollapsed(content) ? { dir: "row", siblingOpen: false, inherit: true, compact: true } : null;
  }

  // The context a split hands to its child `i`: the axis it divides, whether
  // the other side still wants room (or something beyond the split does, along
  // the same axis), and what was inherited.
  function splitChildContext(node, context, shut, i) {
    const outerOpen = Boolean(context && context.dir === node.dir && context.siblingOpen);
    const out = { dir: node.dir, siblingOpen: !shut[1 - i] || outerOpen };
    // Everything here minimised and the splits running both ways: the bars lie sideways (see stageContext).
    if ((context && context.inherit) || (mixedAxes(node) && allCollapsed(node))) out.inherit = true;
    // Everything here minimised, beside an open window in a row: a column of bars making room for it, so
    // they lie sideways too, stacked in a narrow column -- drawn flat they each kept the column's width,
    // tall boxes with a bar along the top (a flat bar no longer turns on its side for want of width).
    if (context && context.dir === "row" && context.siblingOpen && allCollapsed(node)) out.inherit = true;
    return out;
  }

  return { allCollapsed, mixedAxes, seamBeyond, seamRelay, seamBandShown, neighbourSide, neighbourToward, expandDirections, splitPath, splitAtPath, contextOfSplit, contextFor, stageContext, splitChildContext };
}

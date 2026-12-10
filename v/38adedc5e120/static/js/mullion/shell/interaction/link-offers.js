// Where a window being dragged can be linked: what it stands for (its item, then the apps around
// it), and for every other window on screen that is not a bay's placeholder, the links its item
// would take from it. The guides and the drop are render's; choosing one is chooseLink.
export function createLinkOffers({ droppedOf, linkOptionsFor, eachLeaf, layoutRoot, getItem, currentItemId, isSlotLeaf }) {
  return {
    windowLinkOffers(draggedWindowId) {
      // A group stands for the items in its windows too (droppedOf).
      const standsFor = droppedOf(draggedWindowId);
      if (!standsFor) return null;
      const windows = [];
      eachLeaf(layoutRoot(), (leaf) => {
        if (leaf.id === draggedWindowId || isSlotLeaf(leaf)) return;
        const item = getItem(currentItemId(leaf));
        if (!item) return;
        const options = linkOptionsFor(item, standsFor);
        if (options.length) windows.push({ windowId: leaf.id, item, options });
      });
      return { standsFor, windows };
    },
  };
}

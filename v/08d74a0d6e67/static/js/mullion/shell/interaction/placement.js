// Describe what is to be placed up front; create it only after a destination is chosen.
export function createPlacement({ checkContent, defaultItemType, itemTypes, isStandalone, appDef, needBay, bayFrame, bayRecord, takeContent, newWindowId, findLeaf, DIRECTIONS, isSlotLeaf, bayOf, defaultItemFor, defaultItemIn, fitLaunched, placedNode, launchAppNode, launchNode, putInSlot, groupWindows, splitWindow, commit }) {
  return (kind, given) => {
    const value = kind === "content" && given === undefined ? defaultItemType : given;
    if (kind === "content") checkContent(value);
    else if (kind === "app") { if (!appDef(value)) throw new Error(`unknown app: ${value}`); }
    else if (kind === "alone") { if (!isStandalone(itemTypes[value])) throw new Error(`${value} cannot be opened on its own`); }
    else if (kind === "bay") needBay(value);
    else throw new Error(`unknown placement kind: ${kind}`);
    return {
      placeAt(targetId, direction) {
        const target = findLeaf(targetId);
        if (!target || !(direction === "group" || direction === "register" || Object.hasOwn(DIRECTIONS, direction))) return false;
        let node;
        if (kind === "content") {
          const host = direction === "group" && target.type === "group" ? defaultItemIn(target) : defaultItemFor(targetId);
          node = fitLaunched(placedNode(value), host);
        } else if (kind === "app") node = launchAppNode(value);
        else if (kind === "alone") node = launchNode(value, {}, null, { alone: true });
        else {
          const record = bayRecord(value);
          if (!record || bayFrame(value)) return false;
          node = { type: "group", id: newWindowId(), bay: value, children: [takeContent(record)] };
        }
        if (!node) return false;
        if (direction === "register") putInSlot(targetId, node);
        else if (direction === "group") groupWindows(targetId, node);
        else {
          const bay = isSlotLeaf(target) ? bayOf(targetId) : null;
          splitWindow(bay ? bay.id : targetId, direction, node);
        }
        commit();
        return true;
      },
    };
  };
}

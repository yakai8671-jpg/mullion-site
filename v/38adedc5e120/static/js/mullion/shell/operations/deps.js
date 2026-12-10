/* What this module uses of other modules, handed in by setup (index.js). */
export let CONTROLS;
export let ITEM_TYPES;
export let OperationHistory;
export let adopt;
export let announceRestore;
export let appDef;
export let appList;
export let embeddedApps;
export let applyHistorySnapshot;
export let claimItemIds;
export let claimWindowIds;
export let commit;
export let controlFor;
export let isStandalone;
export let layoutRoot;
export let layoutText;
export let nodeIds;
export let pruneItems;
export let partitionHistory;
export let reservedItemIds;
export let reservedWindowIds;
export let serialize;

export let settings;

export function connect(apis) {
  ({ settings } = apis.server);
  ({ adopt, announceRestore, claimWindowIds, commit, layoutRoot, layoutText, nodeIds, pruneItems, reservedWindowIds, serialize } = apis.layout);
  ({ claimItemIds, reservedItemIds } = apis.items);
  ({ appDef, appList, embeddedApps } = apis.apps);
  ({ OperationHistory, applyHistorySnapshot, partitionHistory } = apis.history);
  ({ CONTROLS, ITEM_TYPES, controlFor, isStandalone } = apis.registry);
}

// What operations tells the person (a layout file that would not load): the
// screen's to show, through the slot operations.notice that view fills.
export let notice = () => {};
export function connectNotice(slot) {
  notice = slot;
}

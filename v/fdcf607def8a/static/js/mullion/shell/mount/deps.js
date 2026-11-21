/* What this module uses of other modules, handed in by setup (index.js). */
export let ITEM_TYPES;
export let ROOT_ID;
export let VALUE_TYPES;
export let appDef;
export let appOfWindow;
export let bindProperty;
export let currentItemId;
export let derivesFrom;
export let eachLeaf;
export let getItem;
export let grantApi;
export let isSlotLeaf;
export let isStandalone;
export let valueTypeFor;

export function connect(apis) {
  ({ appDef, appOfWindow } = apis.apps);
  ({ isSlotLeaf } = apis.bays);
  ({ getItem } = apis.items);
  ({ ROOT_ID, currentItemId, eachLeaf } = apis.layout);
  ({ ITEM_TYPES, VALUE_TYPES, bindProperty, derivesFrom, grantApi, isStandalone, valueTypeFor } = apis.registry);
}

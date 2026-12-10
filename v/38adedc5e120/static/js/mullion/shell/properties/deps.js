/* What this module uses of other modules, handed in by setup (index.js). */
export let ITEM_TYPES;
export let VALUE_TYPES;
export let bindElement;
export let bindEntryValue;
export let keepsEntries;
export let coerceEntries;
export let bindProperty;
export let defaultFor;
export let derivesFrom;
export let formatValue;
export let getItem;
export let locate;
export let mediaOfName;
export let paramsFor;
export let presetSpecOf;
export let presetTypeDef;
export let presetTypeFor;
export let presetTypes;
export let registerPortConversion;
export let entriesOf;
export let portSpec;
export let samePath;
export let samePort;
export let sameProperty;
export let stepsOf;
export let writable;
export let registerReceiver;
export let registerValueType;
export let saved;
export let savedValue;
export let t;
export let valueTypeFor;

export let fetch;

export let language;

export function connect(apis) {
  ({ defaultFor, formatValue } = apis.values);
  ({ fetch } = apis.server);
  ({ ITEM_TYPES, VALUE_TYPES, bindElement, bindEntryValue, keepsEntries, coerceEntries, bindProperty, derivesFrom, paramsFor, presetSpecOf, presetTypeDef, presetTypeFor, presetTypes, registerValueType, valueTypeFor } = apis.registry);
  ({ getItem } = apis.items);
  ({ registerPortConversion, entriesOf, portSpec, samePath, samePort, sameProperty, stepsOf, writable } = apis.ports);
  ({ registerReceiver } = apis.carry);
  ({ t, language } = apis.i18n);
  ({ locate, mediaOfName } = apis.media);
  ({ saved, savedValue } = apis.library);
}

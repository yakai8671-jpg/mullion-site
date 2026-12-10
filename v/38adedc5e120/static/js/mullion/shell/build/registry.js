/* What build uses of the registry module, handed in by setup (index.js).
 * Live bindings: the compile files import these names as before. */
export let APPS;
export let ITEM_TYPES;
export let isStandalone;
export let extendControl;
export let ICONS;
export let VERBS;
export let verbOf;
export let paramNames;
export let ACTIONS;
export let SOURCES;
export let ITEM_FACTORIES;
export let bindElementById;
export let bindProperty;
export let bindSpec;
export let defaultFor;
export let describe;
export let describeProperty;
export let elementId;
export let bindEntryValue;
export let keptOf;

export let VALUE_ADAPTERS;

export function connect(registry, values) {
  ({ defaultFor, VALUE_ADAPTERS } = values);
  ({ APPS, ITEM_TYPES, isStandalone, extendControl, ICONS, VERBS, verbOf, paramNames, ACTIONS, SOURCES, ITEM_FACTORIES, bindElementById, bindProperty, bindSpec, describe, describeProperty, elementId, bindEntryValue, keptOf } = registry);
}

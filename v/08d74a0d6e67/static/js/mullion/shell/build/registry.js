/* What build uses of the registry module, handed in by setup (index.js).
 * Live bindings: the compile files import these names as before. */
export let APPS;
export let ITEM_TYPES;
export let isStandalone;
export let extendControl;
export let ICONS;
export let paramNames;
export let ACTIONS;
export let SOURCES;
export let ITEM_FACTORIES;
export let bindElementByIdentity;
export let bindProperty;
export let bindSpec;
export let defaultFor;
export let describe;
export let describeProperty;
export let elementIdentity;

export let VALUE_ADAPTERS;

export function connect(registry, values) {
  ({ defaultFor, VALUE_ADAPTERS } = values);
  ({ APPS, ITEM_TYPES, isStandalone, extendControl, ICONS, paramNames, ACTIONS, SOURCES, ITEM_FACTORIES, bindElementByIdentity, bindProperty, bindSpec, describe, describeProperty, elementIdentity } = registry);
}

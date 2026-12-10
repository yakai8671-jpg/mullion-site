// Build translated breadcrumb data without touching the page.
export function itemCrumb(itemId, { getItem, itemTypes, itemIcon, t }) {
  const item = getItem(itemId);
  const def = item && itemTypes[item.type];
  const label = !item ? "missing" : def ? t(def.label) : item.type;
  return { icon: itemIcon(item), label, title: `${label} · ${itemId}` };
}

export function windowBreadcrumbs(leaf, deps) {
  const { appDef } = deps;
  return leaf.path.map((itemId, index, path) => {
    const crumb = itemCrumb(itemId, deps);
    const app = index === 0 && leaf.app ? appDef(leaf.app) : null;
    return {
      icon: app ? app.icon || "window" : crumb.icon,
      label: app ? app.name : crumb.label,
      title: crumb.title,
      current: index === path.length - 1,
    };
  });
}

export function groupName(group, { appDef, knownType, rootDefaultItem, itemTypes, t }) {
  const app = group && group.app ? appDef(group.app) : null;
  if (app) return app.name;
  const held = group && group.defaultItem !== rootDefaultItem ? knownType(group.defaultItem) : null;
  return held ? t(itemTypes[held].label) : t("mu.value.groupFrame");
}

export function groupBreadcrumbs(group, held, { screensOf, groupLabel, itemTypes, ...deps }) {
  const screens = screensOf(group);
  const label = groupLabel(group);
  return [
    { icon: held ? itemTypes[held].icon || "group" : "group", label, title: `${label} · ${group.id}`, current: !screens.length },
    ...screens.map((itemId, index) => ({
      ...itemCrumb(itemId, { ...deps, itemTypes }), current: index === screens.length - 1,
    })),
  ];
}

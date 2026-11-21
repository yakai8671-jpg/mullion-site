// Window facts are measured by frames; convert them to translated descriptors here.
export function windowPropertyInfo(w, t) {
  if (!w) return [];
  const field = (key, type, value) => ({ key, label: t(`mu.winprop.${key}`), type, params: {}, value, readonly: true });
  return [
    field("id", "string", w.id),
    field("item", "string", w.itemId),
    field("itemPath", "string", w.itemPath.join(" › ")),
    field("path", "string", w.path),
    field("depth", "number", w.depth),
    field("parent", "string", w.parent),
    field("group", "string", w.group || t("mu.value.dash")),
    field("newItem", "string", w.newItem),
    field("sibling", "string", w.sibling),
    field("share", "percent", w.share),
    field("size", "string", `${w.width} × ${w.height}`),
    field("mode", "string", w.mode),
    field("focused", "boolean", w.focused),
  ];
}

export function frameMessage(kind, params, t) {
  if (kind === "resize") return t(params.direction === "row" ? "mu.win.resizeRow" : "mu.win.resizeCol");
  if (kind === "settings") return t("mu.win.settings");
  if (kind === "detail") return t("mu.win.detail");
  if (kind === "full") return t("mu.win.full");
  if (kind === "removeBay") return t("mu.bay.confirmRemove", { name: params.name, n: params.count });
  throw new Error(`unknown frame message: ${kind}`);
}

// Registry uses shown in the value type's details.
export function propertyUsers(typeName, itemTypes, appSettings) {
  const users = [];
  for (const [name, def] of Object.entries(itemTypes)) {
    for (const [key, spec] of Object.entries(def.properties || {})) {
      if (spec.type === typeName) users.push(`${name}.${key}`);
    }
  }
  for (const [key, spec] of Object.entries(appSettings)) {
    if (spec.type === typeName) users.push(`app.${key}`);
  }
  return users;
}

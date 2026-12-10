// These values describe what the user sees; no DOM or input state is used.
export const isVideoSource = (src, locate) => Boolean(locate(src)?.media === "video");
export const staticValue = (descriptor, formatValue) => formatValue(descriptor);
export const backLabel = (previous, groupLabel, itemLabel, t) =>
  t("mu.action.backTo", { name: previous === null ? groupLabel : itemLabel(previous) });
export function linkSummary(links, itemLabel, t) {
  const signature = links.map(one => `${one.key}:${one.to}:${itemLabel(one.to)}`).join("|");
  return { signature, name: t("mu.link.state"), text: links.length === 1 ? itemLabel(links[0].to) : t("mu.link.count", { n: links.length }), lamp: "ok" };
}

export const boundProperty = (item, api, key, itemProperties) => itemProperties(item, api).find(desc => desc.key === key);
export const ownPropertyRows = (item, api, itemProperties) => itemProperties(item, api)
  .filter(desc => !desc.params.placed)
  .map(desc => ({ ...desc, rowPort: { item: item.id, key: desc.key } }));

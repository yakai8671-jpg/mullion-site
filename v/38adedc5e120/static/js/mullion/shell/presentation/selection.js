// Assemble labels for link guides and selection overlays without DOM access.
export function linkGuideInfo(sourceName, name, t) {
  return { title: t("mu.link.guideTitle", { app: sourceName, name }), label: t("mu.link.guide", { name }) };
}

export function selectionPrompt(kind, t) {
  return kind === "hotkey"
    ? { banner: t("mu.hotkey.pickBanner"), none: t("mu.hotkey.pickNone") }
    : { banner: t("mu.pick.window"), none: t("mu.pick.noWindow") };
}

export function windowPickInfo(id, label) {
  return { label, title: `${label} · ${id}`, answer: id };
}

export function bayPickInfo(id, name, t) {
  const label = `${name} · ${t("mu.item.bayslot")}`;
  return { label, title: label, answer: id, tagAbove: true };
}

export function hotkeyPickInfo(action, target, label, actionLabel, t) {
  return { label, title: `${t(actionLabel)} · ${label}`, answer: { action, target } };
}

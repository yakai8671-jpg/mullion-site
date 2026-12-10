// Translate the title-bar information before rendering its DOM.
export function frameTitleInfo(node, { t, toward = [], bay = null, slide = null }) {
  const text = (key, args) => t(key, args);
  return {
    drag: text("mu.win.drag"),
    contract: text("mu.win.contract"),
    presets: text("mu.win.presets"),
    menu: text("mu.win.menu"),
    settings: text("mu.win.settings"),
    detail: text("mu.win.detail"),
    full: text("mu.win.full"),
    expand: text("mu.win.expand"),
    directions: toward.map((direction) => ({
      direction,
      title: text("mu.win.expandToward", { dir: text(`mu.dir.${direction}`) }),
    })),
    pin: text(node.pinned ? "mu.win.unpin" : "mu.win.pin"),
    collapse: text("mu.win.collapse"),
    close: text(node.type === "group" ? "mu.win.closeGroup" : "mu.win.close"),
    sashTools: { unsash: text("mu.sash.unsash"), add: text("mu.sash.add"), remove: text("mu.sash.remove"), settings: text("mu.bay.settings") },
    bay: bay ? {
      id: bay.id,
      axis: slide.axis,
      reverse: slide.reverse,
      disabled: bay.sashes.length < 2,
      previous: text("mu.bay.prev", { name: bay.name }),
      next: text("mu.bay.next", { name: bay.name }),
    } : null,
  };
}

export function groupTitleInfo(held, app, { itemTypes, t }) {
  if (!held && !app) return null;
  return {
    icon: app ? app.icon || "window" : itemTypes[held].icon || "group",
    label: app ? app.name : t(itemTypes[held].label),
  };
}

// Labels for updating an existing frame, without constructing its DOM.
export function framePatchInfo(pinned, directions, t) {
  return {
    pin: t(pinned ? "mu.win.unpin" : "mu.win.pin"),
    directions: directions.map((direction) => ({
      direction,
      title: t("mu.win.expandToward", { dir: t(`mu.dir.${direction}`) }),
    })),
  };
}

export function baySlotInfo(sashName, t) {
  return { remove: t("mu.bay.remove"), register: t("mu.bay.register", { sash: sashName || "" }) };
}

// Labels and direction markers for placement guides, in the declared order.
export function placementGuidesInfo(directions, t) {
  return {
    directions: Object.entries(directions).map(([direction, spec]) => ({
      direction, marker: spec.label, icon: `arrow-${direction}`, title: t("mu.win.guide", { dir: t(`mu.dir.${direction}`) }),
    })),
    group: t("mu.win.group"),
    swap: t("mu.win.swap"),
    inside: t("mu.win.inside"),
    // The middle guides' own words, short enough to sit under their icons.
    groupLabel: t("mu.win.groupShort"),
    swapLabel: t("mu.win.swapShort"),
    insideLabel: t("mu.win.insideShort"),
  };
}

// Turn an interaction state into the text shown by window facts.
export function windowModeText(mode, params, t) {
  if (mode === "drop") return t("mu.wmode.drop", { dir: t(`mu.dir.${params.direction}`) });
  if (mode === "link") return t("mu.wmode.link", { name: params.name });
  return t(`mu.wmode.${mode}`);
}

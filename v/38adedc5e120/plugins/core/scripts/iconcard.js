/* iconcard: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * An icon, as a card: the icon and its name, and "choose" -- the icon
 * picker, one step along the window, writes the one chosen back here.
 * Its header runs across its top: the grip and "choose" as its primary
 * button; what the icon is for is said outside it, by the row it sits in.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let ICONS, openIconPicker, t;

function iconcard({ core, card: cards }) {
  ({ ICONS, openIconPicker, t } = core);
  const hooks = {
    render(desc) {
      // The shell's top-headed card: its grip (nothing to carry), "choose" as its primary button, the icon and its name in the body.
      const card = cards.frame("mu-iconcard");
      const choose = cards.button({ verb: "choose", title: t("mu.action.choose"), primary: true });
      const parts = cards.buildHead("mu-iconcard", { lead: [choose] });
      parts.grip.disabled = true;
      const body = Object.assign(document.createElement("div"), { className: "mu-iconcard-body" });
      const face = Object.assign(document.createElement("span"), { className: "mu-iconcard-face" });
      face.append(Object.assign(document.createElement("i"), { className: "bi" }), Object.assign(document.createElement("span"), { className: "mu-iconcard-name" }));
      body.append(face);
      card.append(parts.head, body);
      card.__parts = { ...parts, choose, face };
      choose.addEventListener("click", (event) => {
        event.stopPropagation();
        openIconPicker(card.__desc, choose);
      });
      hooks.update(card, desc);
      return card;
    },
    update(card, desc) {
      card.__desc = desc;
      const { choose, face } = card.__parts;
      cards.syncHead(card, card.__parts, { port: null, name: "", sizeKey: `icon:${desc.place || desc.key}`, presets: null });
      choose.title = t("mu.action.choose");
      choose.setAttribute("aria-label", desc.label ? `${desc.label} · ${t("mu.action.choose")}` : t("mu.action.choose"));
      const value = typeof desc.value === "string" ? desc.value : "";
      const glyph = `bi bi-${ICONS[value] || value || "question-square"}`;
      if (face.firstElementChild.className !== glyph) face.firstElementChild.className = glyph;
      face.lastElementChild.textContent = value || t("mu.value.noIcon");
    },
  };
  return hooks;
}

export const controls = { iconcard };

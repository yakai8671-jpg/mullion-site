/* iconcard: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * An icon, as a card: the icon and its name, and "choose" -- the icon
 * picker, one step along the window, writes the one chosen back here.
 * Its header runs down its left side, the grip and "choose", which is
 * only ever its icon there; what the icon is for is said outside it, by
 * the row it sits in.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let ICONS, openIconPicker, t;

function iconcard({ core, card: cards }) {
  ({ ICONS, openIconPicker, t } = core);
  const hooks = {
    render(desc) {
      // The shell's side-headed card: its grip (nothing to carry), "choose" under it, the icon and its name in the body.
      const { card, head, grip, body } = cards.buildSide("mu-iconcard");
      grip.disabled = true;
      const choose = cards.button({ icon: "hand-index", primary: true });
      head.append(choose);
      const face = Object.assign(document.createElement("span"), { className: "mu-iconcard-face" });
      face.append(Object.assign(document.createElement("i"), { className: "bi" }), Object.assign(document.createElement("span"), { className: "mu-iconcard-name" }));
      body.append(face);
      card.__parts = { head, choose, face };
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

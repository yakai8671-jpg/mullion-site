/* toolcards: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * A set of switches, each a card: an icon, a name and the switch itself,
 * in a grid, in the order given. For a handful of things that are on or
 * off and are told apart by what they look like -- a window's title bar
 * buttons -- where a table of checkboxes would say nothing about which is
 * which.
 *
 * items: [{key, icon, label, title?, on, set(value)}]
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let ICONS, diffChildren;

function toolcards({ core }) {
  ({ ICONS, diffChildren } = core);
  const hooks = {
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-toolcards";
      hooks.update(el, desc);
      return el;
    },
    update(el, desc) {
      diffChildren(el, desc.params.items || [], (spec) => spec.key, {
        create: () => {
          const card = document.createElement("div");
          card.className = "mu-toolcard";
          const label = document.createElement("span");
          label.className = "mu-toolcard-label";
          const toggle = document.createElement("button");
          toggle.type = "button";
          toggle.className = "mu-toolcard-switch";
          toggle.setAttribute("role", "switch");
          card.append(document.createElement("i"), label, toggle);
          return card;
        },
        update: (card, spec) => {
          const [icon, label, toggle] = card.children;
          const glyph = `bi bi-${ICONS[spec.icon] || spec.icon || ICONS.value}`;
          if (icon.className !== glyph) icon.className = glyph;
          if (label.textContent !== spec.label) label.textContent = spec.label;
          card.title = spec.title || spec.label || "";
          card.classList.toggle("is-on", Boolean(spec.on));
          toggle.setAttribute("aria-checked", String(Boolean(spec.on)));
          toggle.setAttribute("aria-label", spec.label || "");
          // Replaced rather than added: body() hands over a fresh closure
          // each pass.
          toggle.onclick = (event) => {
            event.stopPropagation();
            spec.set(!spec.on);
          };
        },
      });
    },
  };
  return hooks;
}

export const controls = { toolcards };

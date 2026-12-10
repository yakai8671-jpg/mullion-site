/* swatches: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * A choice of colour, as the colours. The option with no value is the
 * theme's own accent, drawn with a slash so it reads as "none chosen".
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let diffChildren, t, look;

function swatches({ core }) {
  ({ diffChildren, t, look } = core);
  const hooks = {
    render(desc, onChange) {
      const el = document.createElement("div");
      el.className = "mu-swatches";
      el.__onChange = onChange;
      hooks.update(el, desc);
      return el;
    },
    update(el, desc) {
      const current = desc.value || "";
      diffChildren(el, desc.property.options(), (option) => option.value || "default", {
        create: () => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "mu-swatch";
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            el.__onChange(button.__value);
          });
          return button;
        },
        update: (button, option) => {
          const label = t(option.label);
          button.__value = option.value;
          button.title = label;
          button.setAttribute("aria-label", label);
          button.classList.toggle("is-default", !option.value);
          look.set(button, { "--swatch": option.value || "var(--accent)" });
          button.classList.toggle("is-active", option.value === current);
          button.setAttribute("aria-pressed", String(option.value === current));
        },
      });
    },
  };
  return hooks;
}

export const controls = { swatches };

/* searchbox: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * A text field that says what it is for with an icon instead of a word.
 * The placeholder was "part of a name", which is the only thing anyone
 * ever types into a search box -- a magnifier says it in no language and
 * leaves the field its full width.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let ICONS, setValue, t;

function searchbox({ core }) {
  ({ ICONS, setValue, t } = core);
  const hooks = {
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-searchbox";
      const icon = document.createElement("i");
      icon.className = `bi bi-${ICONS.search}`;
      icon.setAttribute("aria-hidden", "true");
      const input = document.createElement("input");
      input.type = "search";
      input.className = "input mu-prop-input";
      // Named for what it does, since there is no visible label to read.
      input.setAttribute("aria-label", t("mu.prop.search"));
      input.addEventListener("input", () => onChange(input.value));
      wrap.append(icon, input);
      hooks.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      const input = el.lastElementChild;
      if (desc.params.placeholder) {
        const placeholder = t(desc.params.placeholder);
        if (input.placeholder !== placeholder) input.placeholder = placeholder;
      }
      setValue(input, desc.value ?? "");
      // The magnifier is this field's label, and a label is read before the
      // field is used: once there is something typed the field says what it
      // is for by what is in it, so the icon goes and gives back the room
      // it was holding.
      el.classList.toggle("is-filled", Boolean(input.value));
    },
  };
  return hooks;
}

export const controls = { searchbox };

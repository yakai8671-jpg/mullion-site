/* textarea: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.

 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let setValue, t;

function textarea({ core }) {
  ({ setValue, t } = core);
  const hooks = {
    render(desc, onChange) {
      const area = document.createElement("textarea");
      area.className = "input mu-prop-note";
      // `fill` is a presentation choice, so it belongs to the control: the
      // same string is a one-line field here and a whole editor there.
      if (desc.params.fill) area.classList.add("is-filling");
      area.rows = desc.params.rows || 2;
      if (desc.params.placeholder) area.placeholder = t(desc.params.placeholder);
      area.value = desc.value ?? "";
      area.spellcheck = false;
      area.addEventListener("input", () => onChange(area.value));
      return area;
    },
    update(el, desc) {
      setValue(el, desc.value ?? "");
    },
  };
  return hooks;
}

export const controls = { textarea };

/* pathbox: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * A path and what the file holds, on one line: the type first, because it
 * is what decides whether a path means anything. With `of` narrowing it to
 * one type there is nothing to choose, and the dropdown says so by being
 * disabled rather than by disappearing.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let setValue, t;

// An <option> (what `new Option(label, value)` makes), from the page's document.
function optionEl(label, value) {
  const el = document.createElement("option");
  el.textContent = label;
  el.value = value;
  return el;
}

function pathbox({ core }) {
  ({ setValue, t } = core);
  const hooks = {
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-pathbox";
      const select = document.createElement("select");
      select.className = "select mu-pathbox-type";
      const input = document.createElement("input");
      input.type = "text";
      input.className = "input mu-prop-input mu-pathbox-path";
      input.placeholder = t(desc.params.placeholder || "mu.placeholder.path");
      // Both halves are read off the DOM when either changes, so an edit is
      // never computed from the value as it was when this was drawn.
      const write = () => onChange({ type: select.value, path: input.value });
      select.addEventListener("change", write);
      input.addEventListener("input", write);
      wrap.append(select, input);
      hooks.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      const [select, input] = el.children;
      const options = desc.property.typeOptions();
      const value = desc.value || {};
      const wanted = options.map((option) => `${option.value}\u0000${option.label}`).join("\u0001");
      if (select.dataset.options !== wanted) {
        select.dataset.options = wanted;
        select.replaceChildren(
          ...options.map((option) => optionEl(option.label, option.value))
        );
      }
      // A type that is not offered (its plugin is gone) is still shown as
      // what the value says, rather than silently as the first option.
      if (value.type && !options.some((option) => option.value === value.type)) {
        select.append(optionEl(value.type, value.type));
        select.dataset.options = "";
      }
      setValue(select, value.type || "");
      select.disabled = options.length < 2;
      setValue(input, value.path || "");
    },
  };
  return hooks;
}

export const controls = { pathbox };

/* swatch: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.

 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let setValue;

function swatch({ core }) {
  ({ setValue } = core);
  const hooks = {
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-prop-inline";
      const input = document.createElement("input");
      input.type = "color";
      input.className = "mu-prop-color";
      input.value = desc.value;
      const readout = document.createElement("span");
      readout.className = "mu-prop-readout";
      readout.textContent = desc.value;
      input.addEventListener("input", () => {
        readout.textContent = input.value;
        onChange(input.value);
      });
      wrap.append(input, readout);
      return wrap;
    },
    update(el, desc) {
      setValue(el.querySelector("input"), desc.value);
      el.querySelector(".mu-prop-readout").textContent = String(desc.value);
    },
  };
  return hooks;
}

export const controls = { swatch };

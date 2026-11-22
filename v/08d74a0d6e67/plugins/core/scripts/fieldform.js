/* fieldform: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * Choices, text and readouts in one frame, set apart by dividers as a
 * vector's axes are. Nothing stands beside a cell to name it: a drop-down
 * names itself in the list it opens (its heading), a text field in its
 * placeholder, a readout in its title -- so what the form shows is only
 * values. `fields` is [{key, label, kind, value, options, onChange}]: kind
 * is "select" (the default; `options` is [[value, text]]), "text" or
 * "readout" (a value shown, not changed). `readonly` fixes the whole form.
 * `layout` is "row" (the default: side by side) or "stack": one cell above the
 * next, for values that read top to bottom (an edge's outer and inner space).
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let diffChildren, setValue;

// One cell of a field form. The field it shows is kept on the cell, so that
// the listeners (made once) always speak for the latest.
function createFieldCell(field) {
  const kind = field.kind || "select";
  const cell = document.createElement("label");
  cell.className = `mu-fieldform-cell is-${kind}`;
  if (kind === "readout") {
    cell.append(Object.assign(document.createElement("span"), { className: "mu-fieldform-readout" }));
  } else if (kind === "text") {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "mu-fieldform-input";
    input.addEventListener("input", () => cell.__field.onChange && cell.__field.onChange(input.value));
    cell.append(input);
  } else {
    const select = document.createElement("select");
    select.className = "mu-fieldform-select";
    select.addEventListener("change", () => cell.__field.onChange && cell.__field.onChange(select.value));
    cell.append(select);
  }
  return cell;
}

function updateFieldCell(cell, field, readonly) {
  cell.__field = field;
  const kind = field.kind || "select";
  const control = cell.firstElementChild;
  cell.title = field.label || "";
  if (kind === "readout") {
    const text = String(field.value ?? "");
    if (control.textContent !== text) control.textContent = text;
    return;
  }
  control.disabled = readonly;
  control.setAttribute("aria-label", field.label || "");
  if (kind === "text") {
    control.placeholder = field.label || "";
    setValue(control, field.value ?? "");
    return;
  }
  // The label is the heading of the list the drop-down opens.
  const options = field.options || [];
  const signature = JSON.stringify([field.label, options]);
  if (control.__signature !== signature) {
    control.__signature = signature;
    const group = document.createElement("optgroup");
    group.label = field.label || "";
    for (const [value, text] of options) group.append(Object.assign(document.createElement("option"), { value: String(value), textContent: text }));
    control.replaceChildren(group);
  }
  if (control.value !== String(field.value)) control.value = String(field.value);
}

function fieldform({ core }) {
  ({ diffChildren, setValue } = core);
  const hooks = {
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-fieldform";
      hooks.update(el, desc);
      return el;
    },
    update(el, desc) {
      const readonly = Boolean(desc.params.readonly);
      el.classList.toggle("is-readonly", readonly);
      el.classList.toggle("is-stack", desc.params.layout === "stack");
      // A cell of another kind is another cell: the kind is part of its key.
      diffChildren(el, desc.params.fields || [], (field) => `${field.key}:${field.kind || "select"}`, {
        create: createFieldCell,
        update: (cell, field) => updateFieldCell(cell, field, readonly),
      });
    },
  };
  return hooks;
}

export const controls = { fieldform };

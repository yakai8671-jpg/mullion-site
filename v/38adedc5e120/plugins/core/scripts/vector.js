/* vector: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * Several numbers on one line. Each axis is a label and a value until it
 * is picked; then it becomes a stepper and the others fold back to their
 * label. Nothing is rebuilt when that happens -- both halves of every
 * axis exist from the start and one of them is hidden -- so a value can
 * be typed into without the row moving under the caret.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let formatAxis, setValue, stepperButton;

// The vector as it stands on screen, with one axis replaced. Read off the
// DOM rather than off a captured descriptor, for the same reason the
// stepper does: a click may come many refreshes after the render.
// `ordered` (the wrap's data-ordered): the axes run low to high (a min and a max), so the edited one taken
// past another brings that one along -- a min raised over the max raises the max to it, and the other way.
function vectorWith(wrap, index, value) {
  const all = Array.from(wrap.children).map((axis, i) =>
    i === index ? value : Number(axis.querySelector(".mu-stepper-input").value) || 0
  );
  if (!wrap.dataset.ordered || !Number.isFinite(Number(value))) return all;
  const edited = Number(value);
  return all.map((one, i) => (i < index ? Math.min(one, edited) : i > index ? Math.max(one, edited) : one));
}

function setActiveAxis(wrap, index) {
  if (index === null) delete wrap.dataset.active;
  else wrap.dataset.active = String(index);
  wrap.classList.toggle("has-active", index !== null);
  Array.from(wrap.children).forEach((axis, i) => {
    const isActive = i === index;
    axis.classList.toggle("is-active", isActive);
    axis.lastElementChild.hidden = !isActive;
  });
  if (index !== null) wrap.children[index].querySelector(".mu-stepper-input").focus();
}

function vector({ core }) {
  ({ formatAxis, setValue, stepperButton } = core);
  const hooks = {
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-vector";

      desc.property.axes().forEach((name, index) => {
        const axis = document.createElement("div");
        axis.className = "mu-vector-axis";
        axis.dataset.axis = String(index);

        const label = document.createElement("span");
        label.className = "mu-vector-label";
        label.textContent = name;

        const value = document.createElement("span");
        value.className = "mu-vector-value";

        const stepper = document.createElement("div");
        stepper.className = "mu-stepper";
        stepper.hidden = true;
        const input = document.createElement("input");
        input.type = "number";
        input.className = "input mu-stepper-input";

        const write = (next) => onChange(vectorWith(wrap, index, next));
        // A number being typed is written as it stands, the others left alone (half typed, "1" on the way to
        // "12", it would move them); the order is put right when the field is left.
        const writeTyped = (next) =>
          onChange(Array.from(wrap.children).map((axis, i) => (i === index ? next : Number(axis.querySelector(".mu-stepper-input").value) || 0)));
        // A press steps from the value as it stands, not from the field: with `change` the value is written
        // by an action that answers later, so the field may still show what it was. Only a number just typed
        // (`typed`) is stepped from as it reads.
        const bump = (direction) => {
          const step = Number(wrap.dataset.step) || 1;
          const from = input.dataset.typed ? Number(input.value) || 0 : Number(desc.property.axisValue(index)) || 0;
          delete input.dataset.typed;
          write(Number((Math.round((from + direction * step) / step) * step).toPrecision(12)));
          // See the stepper: the field has focus, so nothing else will
          // write it, and a second press would otherwise repeat the first.
          input.value = desc.property.axisValue(index);
        };
        input.addEventListener("input", () => {
          input.dataset.typed = "1";
          writeTyped(input.value);
        });
        // Leaving the field closes the axis: the open one is only ever the
        // one being edited.
        // A typed number done with (the field left, or Enter): the others put in order with it.
        const settle = () => {
          const typed = input.dataset.typed;
          delete input.dataset.typed;
          if (!typed || !wrap.dataset.ordered) return;
          const now = vectorWith(wrap, index, Number(input.value) || 0);
          if (now.some((one, i) => one !== (Number(wrap.children[i].querySelector(".mu-stepper-input").value) || 0))) onChange(now);
        };
        input.addEventListener("blur", () => {
          settle();
          setActiveAxis(wrap, null);
        });
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") settle();
          if (event.key === "Escape" || event.key === "Enter") input.blur();
        });

        stepper.append(
          stepperButton("\u2212", "mu.action.stepDown", () => bump(-1)),
          input,
          stepperButton("+", "mu.action.stepUp", () => bump(1))
        );
        axis.append(label, value, stepper);
        axis.addEventListener("mousedown", (event) => {
          if (axis.classList.contains("is-locked")) return; // shown, not edited
          if (Number(wrap.dataset.active) === index) return; // already open
          event.preventDefault(); // do not put the caret where the label was
          setActiveAxis(wrap, index);
        });
        wrap.append(axis);
      });

      hooks.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      el.dataset.step = String(desc.params.step ?? 1);
      if (desc.params.ordered) el.dataset.ordered = "1";
      else delete el.dataset.ordered;
      // `locked`: the axes (by index) that are only shown -- kept as they are, not opened to be edited.
      const locked = new Set((Array.isArray(desc.params.locked) ? desc.params.locked : []).map(Number));
      let active = el.dataset.active === undefined ? null : Number(el.dataset.active);
      if (active !== null && locked.has(active)) {
        setActiveAxis(el, null);
        active = null;
      }
      Array.from(el.children).forEach((axis, index) => {
        const isActive = index === active;
        axis.classList.toggle("is-active", isActive);
        axis.classList.toggle("is-locked", locked.has(index));
        const [, value, stepper] = axis.children;
        const number = desc.property.axisValue(index);
        value.textContent = formatAxis(number, desc.params);
        stepper.hidden = !isActive;
        const input = stepper.querySelector(".mu-stepper-input");
        input.step = desc.params.step ?? "any";
        setValue(input, number);
        // The open field after a press: the action's answer shows (setValue leaves a focused field alone,
        // which is for the caret while typing).
        if (!input.dataset.typed && document.activeElement === input && input.value !== String(number)) input.value = number;
      });
      el.classList.toggle("has-active", active !== null);
    },
  };
  return hooks;
}

export const controls = { vector };

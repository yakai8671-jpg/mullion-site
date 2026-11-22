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
function vectorWith(wrap, index, value) {
  return Array.from(wrap.children).map((axis, i) =>
    i === index ? value : Number(axis.querySelector(".mu-stepper-input").value) || 0
  );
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
        const bump = (direction) => {
          const step = Number(wrap.dataset.step) || 1;
          const from = Number(input.value) || 0;
          write(Number((Math.round((from + direction * step) / step) * step).toPrecision(12)));
          // See the stepper: the field has focus, so nothing else will
          // write it, and a second press would otherwise repeat the first.
          input.value = desc.property.axisValue(index);
        };
        input.addEventListener("input", () => write(input.value));
        // Leaving the field closes the axis: the open one is only ever the
        // one being edited.
        input.addEventListener("blur", () => setActiveAxis(wrap, null));
        input.addEventListener("keydown", (event) => {
          if (event.key === "Escape") input.blur();
        });

        stepper.append(
          stepperButton("\u2212", "mu.action.stepDown", () => bump(-1)),
          input,
          stepperButton("+", "mu.action.stepUp", () => bump(1))
        );
        axis.append(label, value, stepper);
        axis.addEventListener("mousedown", (event) => {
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
      const active = el.dataset.active === undefined ? null : Number(el.dataset.active);
      Array.from(el.children).forEach((axis, index) => {
        const isActive = index === active;
        axis.classList.toggle("is-active", isActive);
        const [, value, stepper] = axis.children;
        const number = desc.property.axisValue(index);
        value.textContent = formatAxis(number, desc.params);
        stepper.hidden = !isActive;
        const input = stepper.querySelector(".mu-stepper-input");
        input.step = desc.params.step ?? "any";
        setValue(input, number);
      });
      el.classList.toggle("has-active", active !== null);
    },
  };
  return hooks;
}

export const controls = { vector };

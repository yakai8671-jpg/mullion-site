/* preset: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * How the library reaches an ordinary property. The property is an
 * ordinary one -- a vector, a string -- and keeps its own value; this
 * wraps its normal control with a way into the chooser, and what comes
 * back is a copy. After that the value is the item's and diverges freely.
 * There is no linking alternative: a copy is the only thing the library
 * hands out, which is why deleting a saved value never breaks anything.
 *
 * `inner` names the control to wrap, because the type's default is this
 * one as soon as a spec asks for it.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let CONTROLS, ICONS, VALUE_TYPES, fitCardHead, openValuePicker, t, CARD;

// The way from a property into the chooser, for the preset control: one
// button, and it opens the screen of saved values. It used to be a dropdown
// crammed into the row -- too small to see what a value holds before taking
// it, and hopeless once more than a handful are saved.
function presetButton(desc) {
  // The library's own icon, because that is what the button opens. Plain:
  // opening the library is what the bookmark means on its own, and it is
  // the button that puts a value *in* that carries the mark.
  const open = CARD.button({ icon: ICONS.preset, className: "mu-preset-open" });
  // Never take focus: on a skin that folds a row's controls away when
  // something inside has focus, a button that focused itself would move out
  // from under the pointer.
  open.addEventListener("mousedown", (event) => event.preventDefault());
  open.addEventListener("click", (event) => {
    event.stopPropagation();
    openValuePicker(desc, open);
  });
  // Named by the type, which is what the presets are of. A property whose
  // saved values deserve a word of their own gets it by being a type of its
  // own -- see prompt.template -- rather than by borrowing its label here.
  open.title = t("mu.action.presets", {
    type: t(VALUE_TYPES[desc.type] ? VALUE_TYPES[desc.type].label : desc.type),
  });
  return open;
}

// The control the preset control wraps: whatever the spec named, or the
// type's own default -- never the preset control itself, which is what the
// spec asked for.
function innerName(spec) {
  const params = spec.params || spec;
  if (params.inner) return params.inner;
  const def = VALUE_TYPES[spec.type || params.type];
  return def ? def.defaultControl : "textbox";
}

function innerControl(desc) {
  const name = innerName(desc);
  if (name === "none") return null;
  const control = CONTROLS[name];
  if (!control) throw new Error(`the saved-value control wraps unknown control "${name}"`);
  return control;
}

function preset({ core, card }) {
  ({ CONTROLS, ICONS, VALUE_TYPES, fitCardHead, openValuePicker, t } = core);
  CARD = card;
  const hooks = {
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-preset";
      // `inner: "none"` is for a property whose value is drawn elsewhere --
      // a list with its own editor below it, say. The row is then the label
      // and the way in, and nothing else.
      const inner = innerControl(desc);
      wrap.dataset.inner = inner ? inner.name : "none";
      if (inner) wrap.append(inner.render(desc, onChange));

      // The button that opens the chooser. In a property row it is the
      // row's accessory instead, beside the label (see accessory below):
      // next to the name of what it loads, rather than at the far end of
      // the value, where it read as part of the value. Only a preset placed
      // on its own, with no label to sit beside, carries it here.
      if (!desc.inRow) {
        const open = presetButton(desc);
        // A card has a header of buttons of its own, and the way into its
        // presets is one of them: beside the card the button stood outside
        // its width, narrowing it against every card around it.
        const head = inner && wrap.firstElementChild ? wrap.firstElementChild.querySelector(":scope > .mu-card-bar") : null;
        if (head) {
          head.append(open);
          fitCardHead(head);
        } else wrap.append(open);
      }

      hooks.update(wrap, desc);
      return wrap;
    },
    accessory(desc) {
      return presetButton(desc);
    },
    update(el, desc) {
      const inner = innerControl(desc);
      if (inner) inner.update(el.firstElementChild, desc);
      // No count on the button. What is saved is a fact about the library,
      // not about this property, and reading it here meant scanning a
      // number that changes for reasons the row has nothing to do with.
    },
  };
  return hooks;
}

export const controls = { preset };

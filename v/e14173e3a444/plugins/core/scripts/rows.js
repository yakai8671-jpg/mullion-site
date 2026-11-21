/* rows: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * Picking a saved value: a list of what is in the drawer, and a readout
 * of the one chosen. The value itself is not edited here -- it belongs to
 * the library, and editing it here would edit it for everything else that
 * points at it without saying so. The Library item is where that happens.
 * A list, one row per element, each drawn by the element type's own
 * control. The rows are keyed by position, so the DOM (and anything being
 * typed into it) survives a value change; a reorder moves the values
 * through the existing rows rather than rebuilding them.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let describeProperty, diffChildren, emptyGuide, t;

function rowButton(glyph, titleKey, run) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mu-row-btn";
  button.tabIndex = -1;
  button.textContent = glyph;
  button.title = t(titleKey);
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", (event) => run(event.currentTarget.closest(".mu-row")));
  return button;
}

function rows({ core }) {
  ({ describeProperty, diffChildren, emptyGuide, t } = core);
  const hooks = {
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-rows";
      wrap.__onChange = onChange;

      const list = document.createElement("div");
      list.className = "mu-rows-list";
      const add = document.createElement("div");
      add.className = "mu-item-actions";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mu-item-button";
      button.textContent = t("mu.action.addRow");
      button.title = t("mu.action.addRowTitle");
      button.addEventListener("click", () => {
        const property = wrap.__desc.property;
        onChange([...property.items(), property.blank()]);
      });
      add.append(button);
      wrap.append(list, emptyGuide(), add);

      hooks.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      // The descriptor is kept because a button pressed later needs the
      // list as it is then, not as it was when the row was built.
      el.__desc = desc;
      const items = desc.property.items();
      el.querySelector(":scope > .mu-empty").hidden = items.length > 0;
      const write = (next) => el.__onChange(next);
      const move = (index, by) => {
        const next = [...desc.property.items()];
        const to = index + by;
        if (to < 0 || to >= next.length) return;
        [next[index], next[to]] = [next[to], next[index]];
        write(next);
      };
      const remove = (index) => {
        const next = [...desc.property.items()];
        next.splice(index, 1);
        write(next);
      };

      diffChildren(
        el.firstElementChild,
        items.map((value, index) => ({ index, value })),
        (entry) => entry.index,
        {
          create: () => {
            const row = document.createElement("div");
            row.className = "mu-row";
            const slot = document.createElement("div");
            slot.className = "mu-row-slot";
            const tools = document.createElement("div");
            tools.className = "mu-row-tools";
            tools.append(
              rowButton("\u2191", "mu.action.rowUp", (row2) => move(Number(row2.dataset.nodeKey), -1)),
              rowButton("\u2193", "mu.action.rowDown", (row2) => move(Number(row2.dataset.nodeKey), 1)),
              rowButton("\u00d7", "mu.action.rowRemove", (row2) => remove(Number(row2.dataset.nodeKey)))
            );
            row.append(slot, tools);
            return row;
          },
          update: (row, entry) => {
            // The element is a property of the list, reached by position, so
            // the element's control never learns it is in one.
            const inner = describeProperty(desc.property.element(entry.index, write), {
              key: `${desc.key}.${entry.index}`,
              label: String(entry.index + 1),
            });
            const slot = row.firstElementChild;
            const control = inner.control;
            if (!control) return;
            if (row.dataset.control !== control.name) {
              row.dataset.control = control.name;
              // Through the element's own set(), not straight to write():
              // that is where the element type coerces, and skipping it
              // would put a select's string where a number belongs.
              slot.replaceChildren(
                control.render(inner, (value) => inner.property.set(value))
              );
            } else {
              control.update(slot.firstElementChild, inner);
            }
          },
        }
      );
    },
  };
  return hooks;
}

export const controls = { rows };

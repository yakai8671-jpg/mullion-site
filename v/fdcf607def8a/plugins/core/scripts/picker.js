/* picker: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * Selecting from a list is an edit like any other: the chosen id goes
 * through the property's set(), not straight into props.
 * A list to choose one from. Always in a card -- a list is a card, like every
 * other list control (see listCard) -- so it folds, has the grip of one, and
 * is not a bare run of rows among a window's properties.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let diffChildren, emptyGuide, listCard;

function picker({ core }) {
  ({ diffChildren, emptyGuide, listCard } = core);
  const hooks = {
    cardName: (desc) => (desc && desc.params && desc.params.bare ? "bare" : ""),
    render(desc, onChange) {
      const list = document.createElement("div");
      list.className = "mu-list";
      const wrap = desc.params.bare ? Object.assign(list, { __list: list }) : listCard(list, { key: `picker:${desc.key || ""}` });
      // Said under the rows, in the card: only a card that holds nothing else has room for it.
      if (!desc.params.bare) list.after(emptyGuide());
      wrap.__onChange = onChange;
      hooks.update(wrap, desc);
      return wrap;
    },
    update(wrap, desc) {
      const el = wrap.__list;
      el.__onChange = wrap.__onChange;
      const entries = desc.params.entries || [];
      const guide = el.nextElementSibling;
      if (guide && guide.classList.contains("mu-empty")) guide.hidden = entries.length > 0;
      if (!entries.length) {
        el.replaceChildren();
        return;
      }
      diffChildren(el, entries, (entry) => entry.id, {
        create: () => {
          const row = document.createElement("button");
          row.type = "button";
          row.className = "mu-list-row";
          row.append(
            Object.assign(document.createElement("span"), { className: "mu-list-primary" }),
            Object.assign(document.createElement("span"), { className: "mu-list-secondary" })
          );
          row.addEventListener("click", (event) => {
            event.stopPropagation();
            el.__onChange(desc.params.toggle && row.classList.contains("is-selected") ? "" : row.dataset.nodeKey);
          });
          return row;
        },
        update: (row, entry) => {
          row.firstElementChild.textContent = entry.primary;
          row.lastElementChild.textContent = entry.secondary || "";
          row.classList.toggle("is-selected", entry.id === desc.params.selected);
        },
      });
    },
  };
  return hooks;
}

export const controls = { picker };

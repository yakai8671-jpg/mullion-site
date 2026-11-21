/* log: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * An append-only view of a list of rows: {id?, kind, text}. The rows live
 * in the property, so a transcript survives a reload; the scroll position
 * does not, because it is not part of the value.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let diffChildren;

function log({ core }) {
  ({ diffChildren } = core);
  const hooks = {
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-log";
      hooks.update(el, desc);
      return el;
    },
    update(el, desc) {
      const rows = desc.property.items();
      // Follow the tail only if the reader was already at it -- scrolling
      // back to read something must not be undone by the next line.
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;

      if (!rows.length) {
        el.replaceChildren();
        return;
      }

      diffChildren(el, rows, (row, index) => row.id ?? index, {
        create: () => {
          const line = document.createElement("div");
          line.className = "mu-log-row";
          return line;
        },
        update: (line, row) => {
          const kind = row.kind || "stdout";
          if (line.dataset.kind !== kind) line.dataset.kind = kind;
          if (line.textContent !== row.text) line.textContent = row.text;
        },
      });

      if (atBottom || desc.params.follow !== false) el.scrollTop = el.scrollHeight;
    },
  };
  return hooks;
}

export const controls = { log };

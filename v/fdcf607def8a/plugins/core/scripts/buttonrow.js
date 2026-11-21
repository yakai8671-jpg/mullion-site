/* buttonrow: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.

 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let applyButton, diffChildren, paintCardTools;

function buttonrow({ core }) {
  ({ applyButton, diffChildren } = core);
  const hooks = {
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-item-actions";
      hooks.update(el, desc);
      return el;
    },
    update(el, desc) {
      diffChildren(el, desc.params.buttons || [], (spec) => spec.key, {
        create: () => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "mu-item-button";
          return button;
        },
        update: applyButton,
      });
    },
  };
  return hooks;
}

// Icon buttons as a card's header has its tools (the same drawing, paintCardTools): what a bar
// holds where a row of worded buttons (buttonrow) would be too much.
function toolbuttons({ core }) {
  ({ paintCardTools } = core);
  return {
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-card-tools";
      paintCardTools(el, desc.params.buttons || []);
      return el;
    },
    update(el, desc) {
      paintCardTools(el, desc.params.buttons || []);
    },
  };
}

export const controls = { buttonrow, toolbuttons };

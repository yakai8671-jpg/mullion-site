/* commandline: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * A single line that submits. The text is an ordinary string property;
 * what makes it a command line is that the node hands it something to do
 * on Enter, and optionally a history to walk with the arrow keys.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let setValue, t;

function commandline({ core }) {
  ({ setValue, t } = core);
  const hooks = {
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-commandline";

      const prompt = document.createElement("span");
      prompt.className = "mu-commandline-prompt";
      const input = document.createElement("input");
      input.type = "text";
      input.className = "input mu-commandline-input";
      input.spellcheck = false;
      wrap.append(prompt, input);
      wrap.__cursor = null; // where we are in the history, if anywhere

      input.addEventListener("input", () => {
        wrap.__cursor = null;
        onChange(input.value);
      });
      input.addEventListener("keydown", (event) => {
        const history = wrap.__history || [];
        if (event.key === "Enter") {
          event.preventDefault();
          wrap.__cursor = null;
          if (wrap.__onSubmit) wrap.__onSubmit();
          return;
        }
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        if (!history.length) return;
        event.preventDefault();
        const at = wrap.__cursor === null ? history.length : wrap.__cursor;
        const next = event.key === "ArrowUp"
          ? Math.max(0, at - 1)
          : Math.min(history.length, at + 1);
        wrap.__cursor = next;
        input.value = next === history.length ? "" : history[next];
        onChange(input.value);
      });

      hooks.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      el.__onSubmit = desc.params.onSubmit;
      el.__history = desc.params.history || [];
      el.setAttribute("aria-busy", String(desc.params.status?.state === "busy"));
      const input = el.lastElementChild;
      el.firstElementChild.textContent = desc.params.prompt || "\u276f";
      if (desc.params.placeholder) input.placeholder = t(desc.params.placeholder);
      setValue(input, desc.value ?? "");
    },
  };
  return hooks;
}

export const controls = { commandline };

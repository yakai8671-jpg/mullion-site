// A word (a string), from a dropdown of those in use (`choices`). "Create new" among them turns the field into a
// text box for a new one; the dropdown's own button stays, so another can still be chosen instead.
const CREATE = "\u0000create";

function wordpick({ core }) {
  const { t } = core;
  const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className, ...props });
  const wordOf = (desc) => String(desc.value ?? "");
  function update(host, desc) {
    host.__desc = desc;
    const { select, input } = host.__parts;
    const p = desc.params;
    const word = wordOf(desc);
    const words = [...new Set([...(p.choices || []).map(String), word])].filter(Boolean).sort((a, b) => a.localeCompare(b));
    const options = [["", p.none ? t(p.none) : ""], ...words.map((one) => [one, one]), ...(desc.readonly ? [] : [[CREATE, p.create ? t(p.create) : "+"]])];
    const signature = JSON.stringify(options);
    if (host.__signature !== signature) {
      host.__signature = signature;
      select.replaceChildren(...options.map(([value, label]) => make("option", "", { value, textContent: label })));
    }
    select.disabled = Boolean(desc.readonly);
    input.placeholder = p.placeholder ? t(p.placeholder) : "";
    // While one is typed the list stands on "create", so that choosing any other is a change.
    const chosen = host.__typing ? CREATE : word;
    if (select.value !== chosen) select.value = chosen;
    input.hidden = !host.__typing;
  }
  return {
    render(desc, onChange) {
      const host = make("div", "mu-wordpick");
      const select = make("select", "select mu-prop-select");
      const input = make("input", "input mu-prop-input mu-wordpick-input", { type: "text", hidden: true });
      const caret = make("i", "bi bi-chevron-down mu-wordpick-caret");
      caret.setAttribute("aria-hidden", "true");
      const stop = (word) => {
        if (!host.__typing) return;
        host.__typing = false;
        if (word && word !== wordOf(host.__desc)) onChange(word);
        else update(host, host.__desc);
      };
      select.addEventListener("change", () => {
        if (select.value === CREATE) {
          host.__typing = true;
          input.value = "";
          update(host, host.__desc);
          input.focus();
          return;
        }
        host.__typing = false;
        onChange(select.value);
      });
      input.addEventListener("keydown", (event) => {
        if (event.isComposing) return;
        if (event.key === "Enter") stop(input.value.trim());
        else if (event.key === "Escape") stop("");
        else return;
        event.preventDefault();
        event.stopPropagation();
      });
      input.addEventListener("blur", (event) => {
        // To the dropdown: it is still to be seen what is chosen there.
        if (event.relatedTarget === select) return;
        stop(input.value.trim());
      });
      host.append(select, input, caret);
      host.__parts = { select, input };
      update(host, desc);
      return host;
    },
    update,
  };
}
export const controls = { wordpick };

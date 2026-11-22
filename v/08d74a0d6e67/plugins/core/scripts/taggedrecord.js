// A name and an editable set of tags.
function taggedrecord({ core }) {
  const { t } = core;
  const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className, ...props });
  const update = (host, desc) => {
    host.__desc = desc;
    const p = { ...desc.property.params, ...desc.params };
    const { name, chips, add } = host.__parts;
    name.placeholder = p.namePlaceholder ? t(p.namePlaceholder) : "";
    add.placeholder = p.tagPlaceholder ? t(p.tagPlaceholder) : "";
    for (const input of [name, add]) input.readOnly = Boolean(desc.readonly);
    if (document.activeElement !== name) name.value = desc.property.name();
    const existing = new Map([...chips.children].map(chip => [chip.dataset.tag, chip]));
    chips.replaceChildren(...desc.property.tags().map(tag => {
      let chip = existing.get(tag);
      if (!chip) {
        chip = make("span", "mu-taggedrecord-chip");
        chip.dataset.tag = tag;
        const remove = make("button", "mu-taggedrecord-remove", { type: "button", textContent: "×" });
        remove.addEventListener("mousedown", event => event.preventDefault());
        remove.addEventListener("click", event => { event.stopPropagation(); const current = host.__desc; current.property.setTags(current.property.tags().filter(one => one !== tag)); });
        chip.append(make("span", "", { textContent: tag }), remove);
      }
      chip.lastElementChild.disabled = Boolean(desc.readonly);
      chip.lastElementChild.title = p.removeLabel ? t(p.removeLabel) : "";
      return chip;
    }));
  };
  const commit = (host, text) => {
    const current = host.__desc;
    const tags = [...current.property.tags()];
    for (const tag of String(text).split(",").map(one => one.trim()).filter(Boolean)) if (!tags.includes(tag)) tags.push(tag);
    current.property.setTags(tags);
  };
  return {
    render(desc) {
      const host = make("div", "mu-taggedrecord");
      const name = make("input", "input mu-taggedrecord-name", { type: "text" });
      const chips = make("div", "mu-taggedrecord-chips");
      const add = make("input", "input mu-taggedrecord-add", { type: "text" });
      name.addEventListener("input", () => host.__desc.property.setName(name.value));
      add.addEventListener("keydown", event => { if (event.key !== "Enter") return; event.preventDefault(); commit(host, add.value); add.value = ""; });
      add.addEventListener("input", () => { if (!add.value.includes(",")) return; commit(host, add.value); add.value = ""; });
      host.append(name, chips, add);
      host.__parts = { name, chips, add };
      update(host, desc);
      return host;
    }, update,
  };
}
export const controls = { taggedrecord };

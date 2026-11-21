// An editable media value. The value type supplies its presentation and operations.
function mediacard({ core, card, describe }) {
  const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
  const icon = name => el("i", `bi bi-${core.ICONS[name] || name}`);
  const button = (cls, name) => card.button({ icon: name, className: cls });
  const take = async (host, file) => {
    if (!file || !/^(image|video)\//.test(file.type) || host.__desc.readonly) return;
    const data = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => resolve(""); reader.readAsDataURL(file); });
    if (!data) return;
    const store = host.__desc.api?.store;
    const kept = store?.keepFile ? await store.keepFile(data).catch(() => data) : data;
    host.__desc.property.mediaEditor().setFile(kept);
  };
  const hooks = {
    render(desc) {
      const host = card.frame("mu-imagecard mu-mediacard");
      const main = card.button({ icon: "upload", primary: true });
      const character = button("", "person-badge");
      const presets = button("", "preset");
      const parts = card.buildHead("mu-imagecard", { lead: [main], tools: [character, presets] });
      const body = el("div", "mu-mediacard-body");
      const shown = el("div", "mu-mediacard-shown");
      const row = el("label", "mu-mediacard-action");
      const label = el("span", ""); const select = el("select", "select mu-prop-select"); row.append(label, select);
      body.append(shown, row);
      const file = el("input", "", { type: "file", accept: "image/*,video/*", hidden: true });
      host.append(parts.head, body, file);
      const editor = () => host.__desc.property.mediaEditor();
      const release = () => { if (host.__port && core.portLink(host.__port) && host.__desc.api) host.__desc.api.props.release(host.__port); };
      main.addEventListener("click", event => { event.stopPropagation(); if (editor().view(host.__desc.params.allowCharacter !== false).filled) { release(); editor().clear(); } else file.click(); });
      file.addEventListener("change", () => { take(host, file.files?.[0]); file.value = ""; });
      shown.addEventListener("click", event => { event.stopPropagation(); if (!host.__desc.readonly && !editor().view(host.__desc.params.allowCharacter !== false).filled) file.click(); });
      shown.addEventListener("dragover", event => { if (!host.__desc.readonly && event.dataTransfer && [...event.dataTransfer.types].includes("Files")) event.preventDefault(); });
      shown.addEventListener("drop", event => { const f = event.dataTransfer?.files?.[0]; if (!f || host.__desc.readonly) return; event.preventDefault(); take(host, f); });
      const pick = (kind, anchor) => { const choice = editor().picker(kind); const target = describe(choice.spec, { api: host.__desc.api, key: `${host.__desc.key}-${kind}`, label: choice.label }); core.openValuePicker(target, anchor); };
      character.addEventListener("click", event => { event.stopPropagation(); pick("character", character); });
      presets.addEventListener("click", event => { event.stopPropagation(); pick("image", presets); });
      select.addEventListener("click", event => event.stopPropagation());
      select.addEventListener("change", () => editor().setAction(select.value));
      host.__parts = { ...parts, main, character, presets, shown, row, label, select };
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      const { main, character, presets, shown, row, label, select } = host.__parts;
      const view = desc.property.mediaEditor().view(desc.params.allowCharacter !== false);
      const readonly = Boolean(desc.readonly);
      host.__port = card.portOf(desc); card.syncHead(host, host.__parts, { port: host.__port });
      main.hidden = readonly;
      main.firstElementChild.className = `bi bi-${core.ICONS[view.filled ? "close" : "upload"] || (view.filled ? "x" : "upload")}`;
      main.lastElementChild.textContent = view.filled ? view.remove : view.upload;
      main.title = view.filled ? view.remove : view.uploadTitle;
      character.hidden = readonly || desc.params.allowCharacter === false; character.title = view.characterTitle;
      presets.hidden = readonly; presets.title = view.presetTitle;
      const key = JSON.stringify([view.kind, view.src, view.empty]);
      if (shown.__key !== key) {
        shown.__key = key;
        if (!view.src) shown.replaceChildren(el("span", "mu-mediacard-empty", { textContent: view.empty }));
        else if (view.kind === "video") shown.replaceChildren(el("video", "", { src: view.src, muted: true, loop: true, autoplay: true, playsInline: true, preload: "metadata" }));
        else shown.replaceChildren(el("img", "", { src: view.src, alt: "", draggable: false }));
      }
      shown.classList.toggle("is-empty", !view.src);
      row.hidden = !view.actions.length; label.textContent = view.actionLabel;
      const options = JSON.stringify(view.actions);
      if (select.__options !== options) { select.__options = options; select.replaceChildren(...view.actions.map(option => el("option", "", { value: option.value, textContent: option.label }))); }
      select.value = view.selected; select.disabled = readonly;
      core.fitCardHead(host.__parts.head);
    },
  };
  return hooks;
}
export const controls = { mediacard };

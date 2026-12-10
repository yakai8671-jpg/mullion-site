// An editable media value. The value type supplies its presentation and operations.
function mediacard({ core, card, describe }) {
  const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
  const icon = name => el("i", `bi bi-${core.ICONS[name] || name}`);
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
      const main = card.button({ verb: "upload", primary: true });
      const parts = card.buildHead("mu-imagecard", { lead: [main] });
      const body = el("div", "mu-mediacard-body");
      const shown = el("div", "mu-mediacard-shown");
      body.append(shown);
      const file = el("input", "", { type: "file", accept: "image/*,video/*", hidden: true });
      host.append(parts.head, body, file);
      const editor = () => host.__desc.property.mediaEditor();
      const release = () => { if (host.__port && core.portLink(host.__port) && host.__desc.api) host.__desc.api.props.release(host.__port); };
      main.addEventListener("click", event => { event.stopPropagation(); if (editor().view().filled) { release(); editor().clear(); } else file.click(); });
      file.addEventListener("change", () => { take(host, file.files?.[0]); file.value = ""; });
      shown.addEventListener("click", event => { event.stopPropagation(); if (!host.__desc.readonly && !editor().view().filled) file.click(); });
      shown.addEventListener("dragover", event => { if (!host.__desc.readonly && event.dataTransfer && [...event.dataTransfer.types].includes("Files")) event.preventDefault(); });
      shown.addEventListener("drop", event => { const f = event.dataTransfer?.files?.[0]; if (!f || host.__desc.readonly) return; event.preventDefault(); take(host, f); });
      const pick = (kind, anchor) => { const choice = editor().picker(kind); const target = describe(choice.spec, { api: host.__desc.api, key: `${host.__desc.key}-${kind}`, label: choice.label }); core.openValuePicker(target, anchor); };
      host.__parts = { ...parts, main, shown };
      host.__pick = pick;
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      const { main, shown } = host.__parts;
      const view = desc.property.mediaEditor().view();
      const readonly = Boolean(desc.readonly);
      host.__port = card.portOf(desc); card.syncHead(host, host.__parts, { port: host.__port, place: desc.place, presets: readonly ? null : anchor => host.__pick("image", anchor) });
      main.hidden = readonly;
      // Filled: the shell's "Remove" (releaseTool); the type says what is let go of in the title.
      const release = core.releaseTool(null, { title: view.remove });
      main.firstElementChild.className = `bi bi-${view.filled ? release.icon : core.ICONS.upload || "upload"}`;
      main.lastElementChild.textContent = view.filled ? release.label : view.upload;
      main.title = view.filled ? release.title : view.uploadTitle;
      const key = JSON.stringify([view.kind, view.src, view.empty]);
      if (shown.__key !== key) {
        shown.__key = key;
        if (!view.src) shown.replaceChildren(el("span", "mu-mediacard-empty", { textContent: view.empty }));
        else if (view.kind === "video") shown.replaceChildren(el("video", "", { src: view.src, muted: true, loop: true, autoplay: true, playsInline: true, preload: "metadata" }));
        else shown.replaceChildren(el("img", "", { src: view.src, alt: "", draggable: false }));
      }
      shown.classList.toggle("is-empty", !view.src);
      core.fitCardHead(host.__parts.head);
    },
  };
  return hooks;
}
export const controls = { mediacard };

// A read-only text output with run, copy, keep and clear tools.
function outputtext({ core, card }) {
  const { t, ICONS } = core;
  const makeButton = (icon, className) => card.button({ icon, className });
  const hooks = {
    render(desc) {
      const run = card.button({ icon: "play-fill", primary: true, label: t("mu.action.run") });
      const copy = makeButton("clipboard", "");
      const keep = card.button({ icon: "preset", badge: ICONS.presetSave || "plus" });
      const clear = makeButton("close", "action-delete");
      const parts = card.buildHead("mu-outputtext", { lead: [run], tools: [copy, keep, clear] });
      const host = card.frame("mu-outputtext");
      const body = Object.assign(document.createElement("div"), { className: "mu-outputtext-body" });
      host.append(parts.head, body);
      host.__parts = { ...parts, run, copy, keep, clear, body };
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      const p = desc.params;
      const { head, run, copy, keep, clear, body } = host.__parts;
      const text = p.text || "";
      run.hidden = !p.onRun;
      run.disabled = Boolean(p.running);
      run.title = p.runTitle || t("mu.action.run");
      run.onclick = event => { event.stopPropagation(); p.onRun?.(); };
      copy.title = t("mu.action.copy");
      copy.disabled = !text;
      copy.onclick = event => { event.stopPropagation(); p.onCopy?.(text); };
      keep.hidden = !p.onKeep;
      keep.disabled = !text;
      keep.title = p.onKeep?.title || "";
      keep.onclick = event => { event.stopPropagation(); p.onKeep?.run(); };
      clear.title = t("mu.action.clearOutput");
      clear.hidden = !p.onClear;
      clear.disabled = !text;
      clear.onclick = event => { event.stopPropagation(); p.onClear?.(); };
      const full = p.full !== false;
      card.syncHead(host, host.__parts, { port: p.port && typeof p.port === "object" ? p.port : null, name: "", size: { full, title: t(full ? "mu.action.shrinkCard" : "mu.action.growCard"), toggle: () => p.onFull?.(!full) } });
      core.fitCardHead(head);
      const shrunk = !full;
      if (body.classList.contains("is-shrunk") !== shrunk) core.animateCardResize(host, () => body.classList.toggle("is-shrunk", shrunk));
      body.classList.toggle("is-empty", !text);
      body.textContent = text || p.empty || "";
    },
  };
  return hooks;
}
export const controls = { outputtext };

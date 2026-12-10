// A read-only text output with run, copy and clear tools.
function outputtext({ core, card }) {
  const { t } = core;
  const hooks = {
    render(desc) {
      const run = card.button({ verb: "run", primary: true });
      const copy = card.button({ verb: "copy" });
      const clear = card.button({ verb: "release", className: "action-delete" });
      const parts = card.buildHead("mu-outputtext", { lead: [run], tools: [copy, clear] });
      const host = card.frame("mu-outputtext");
      const body = Object.assign(document.createElement("div"), { className: "mu-outputtext-body" });
      host.append(parts.head, body);
      host.__parts = { ...parts, run, copy, clear, body };
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      const p = desc.params;
      const { head, run, copy, clear, body } = host.__parts;
      const text = p.text || "";
      run.hidden = !p.onRun;
      run.disabled = Boolean(p.running);
      run.title = p.runTitle || t("mu.verb.run");
      run.onclick = event => { event.stopPropagation(); p.onRun?.(); };
      copy.title = t("mu.action.copy");
      copy.disabled = !text;
      copy.onclick = event => { event.stopPropagation(); p.onCopy?.(text); };
      clear.title = t("mu.action.clearOutput");
      clear.hidden = !p.onClear;
      clear.disabled = !text;
      clear.onclick = event => { event.stopPropagation(); p.onClear?.(); };
      const full = p.full !== false;
      card.syncHead(host, host.__parts, { port: p.port && typeof p.port === "object" ? p.port : null, name: "", presetsReadonly: true, presets: text ? p.onPresets || undefined : null, size: { full, title: t(full ? "mu.action.shrinkCard" : "mu.action.growCard"), toggle: () => p.onFull?.(!full) } });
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

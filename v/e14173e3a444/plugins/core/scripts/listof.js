// A list card whose entries are drawn with their value type's own control.
function listof({ core, card, describe }) {
  const update = (host, desc) => {
    host.__desc = desc;
    if (!desc.renderNodes) return;
    const p = desc.params;
    const list = desc.property.items();
    const item = desc.property.item;
    const port = p.port || (item ? { item: item.id, key: desc.property.key } : null);
    const fixed = Boolean(desc.readonly || (port && core.portLink(port)));
    const write = next => host.__onChange(next);
    const append = value => write([...desc.property.items(), value]);
    const nodes = list.map((one, index) => {
      const property = desc.property.element(index);
      const id = one?.id || String(index);
      const entryPort = p.rowPorts === false || !port ? null : { ...port, path: [...(port.path || []), id] };
      const entry = core.describeProperty(property, { key: `${desc.key}:${id}`, label: "" });
      const discard = fixed ? null : () => write(desc.property.items().filter((_, at) => at !== index));
      // A control that draws a card of its own (it takes onDiscard) is the entry's card; any other (a description's
      // name and text, say) goes in one of the shell's, which carries the entry and lets it go.
      const control = core.CONTROLS?.[entry.control?.name || entry.control];
      const params = control ? (Array.isArray(control.params) ? control.params : Object.keys(control.params || {})) : [];
      if (control && !params.includes("onDiscard")) {
        return core.NODES.card(`entry-${id}`, "", [core.NODES.control(`entry-${id}-value`, { desc: entry, readonly: fixed })], [], { port: entryPort, onDiscard: discard });
      }
      return core.NODES.control(`entry-${id}`, { desc: entry, port: entryPort, readonly: fixed, onDiscard: discard });
    });
    const tools = [];
    // The card's presets button is the shell's; this is only how it loads them.
    const presets = p.onLoad || p.load ? anchor => {
      if (p.onLoad) return p.onLoad(anchor);
      const target = describe({ type: "list", each: desc.property.params.each, control: "preset", inner: "none", read: () => desc.property.items(), write: (_api, value) => write(value) }, { api: desc.api, key: `preset-${p.itemId || desc.key || ""}`, label: desc.label });
      core.openValuePicker(target, anchor);
    } : null;
    if (p.onKeep) tools.push({ key: "keep", icon: "preset", badge: "presetSave", title: core.t("mu.action.keepAsPreset"), run: p.onKeep });
    const add = fixed ? null : { label: core.t(desc.property.addLabel?.() || "mu.action.addRow"), run: () => append(desc.property.blank()), accepts: desc.property.dropKinds?.() || [], put: (value, kind) => { const entry = desc.property.dropEntry?.(value, kind); if (entry) append(entry); } };
    desc.renderNodes(host, [core.NODES.listCard("list", nodes, { port, tools, ...(presets ? { presets } : {}), empty: p.empty || "", onDiscard: p.onDiscard || null, add })]);
  };
  return { render(desc, onChange) { const host = document.createElement("div"); host.className = "mu-listof"; host.__onChange = onChange; return host; }, update };
}
export const controls = { listof };

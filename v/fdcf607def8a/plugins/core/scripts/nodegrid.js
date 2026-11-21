// A grid that lets the shell draw and update its cards.
function nodegrid() {
  const update = (host, desc) => {
    if (!desc.renderNodes) return;
    const nodes = desc.params.nodes || [];
    host.__empty.hidden = nodes.length > 0;
    host.__empty.textContent = desc.params.empty || "";
    desc.renderNodes(host.__grid, nodes);
  };
  return {
    render() {
      const host = Object.assign(document.createElement("div"), { className: "mu-nodegrid" });
      host.__grid = Object.assign(document.createElement("div"), { className: "mu-nodegrid-items" });
      host.__empty = Object.assign(document.createElement("div"), { className: "mu-nodegrid-empty" });
      host.append(host.__empty, host.__grid);
      return host;
    }, update,
  };
}
export const controls = { nodegrid };

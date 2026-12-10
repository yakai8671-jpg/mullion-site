// A record's declared fields, drawn through the shell's property rows.
function recordform({ core }) {
  const update = (host, desc) => {
    if (!desc.renderNodes) return;
    const fields = desc.property.fields().map(name => {
      const property = desc.property.field(name);
      // A field given an empty label is unnamed (a list's number entry: the value alone).
      const label = property.params.label === "" ? "" : property.params.label ? core.t(property.params.label) : name;
      return core.describeProperty(property, { key: `${desc.key}-${name}`, label });
    });
    desc.renderNodes(host, [core.NODES.props("fields", fields)]);
  };
  return { render() { return document.createElement("div"); }, update };
}
export const controls = { recordform };

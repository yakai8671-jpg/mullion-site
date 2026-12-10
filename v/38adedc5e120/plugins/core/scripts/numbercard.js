// A number as one element of a list: a side-headed card (the grip that carries the element, the close that lets it
// go) with the number's stepper as its body -- one row, where a card with a header over it would take two.
export const nodes = {
  numbercard: (fw) => (desc) => {
    const core = fw?.core || {};
    const { NODES } = core;
    if (!NODES || !desc.property) return [];
    const p = desc.params || {};
    const value = core.describeProperty(desc.property, { key: `${desc.key}:value`, label: "", params: { control: "stepper" } });
    return [NODES.card("number", "", [NODES.control("value", { desc: value, readonly: desc.readonly })], [], { side: true, port: p.port || null, onDiscard: p.onDiscard || null })];
  },
};

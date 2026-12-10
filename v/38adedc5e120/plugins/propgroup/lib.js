/* What the screens and the actions of Property Group share: how a group and its entries are read and told apart. */
export const TYPE_ID = "propgroup";
const TYPE = TYPE_ID;
const LISTS = ["list:propgroup.item", "list:propgroup.groupname"];
// The lists a variable can hold: of texts, numbers, pictures (a kind "list:<kind of the element>").
export const LIST_KINDS = ["list:text", "list:number", "list:picture"];

let seq = 0;
export const newId = () => `g${Date.now().toString(36)}${(seq++).toString(36)}`;
export const copy = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

// A group's entries are a layer: 区分 (sections: a name, nodes under it) and entries (a named value of a kind).
// What older groups held -- a flat list of entries {id, kind, name, value} -- is read as entries at the top, and so
// is such an entry put into the tree (appended, say).
export const ITEM = `${TYPE}.item`;
// A group (区分) in a group is a group: a node of the layer of the group type, its variables the nodes under it.
export const SECTION = TYPE;
// A group's own description (内容説明): what it is for, said where it is picked -- and given to a model that writes
// into it (the novel's settings). Kept only when there is one.
export const withAbout = (value, from) => {
  const about = from && typeof from.description === "string" ? from.description.trim() : "";
  return about ? { ...value, description: about } : value;
};
export const coerceTree = (value) => {
  const list = Array.isArray(value) ? value : value && Array.isArray(value.entries) ? value.entries : [];
  const seen = new Set();
  const idOf = (one, index) => {
    let id = typeof one.id === "string" && one.id ? one.id : `g${index}`;
    while (seen.has(id)) id = newId();
    seen.add(id);
    return id;
  };
  const walk = (nodes) =>
    nodes
      .filter((one) => one && typeof one === "object")
      .map((one, index) => {
        if (one.type === SECTION) {
          const node = { id: idOf(one, index), type: SECTION, value: withAbout({ name: String((one.value && one.value.name) ?? "") }, one.value), children: walk(Array.isArray(one.children) ? one.children : []) };
          if (one.collapsed) node.collapsed = true;
          return node;
        }
        const held = one.type === ITEM ? one.value || {} : one;
        if (typeof held.kind !== "string" || !held.kind || held.kind === TYPE) return null;
        return {
          id: idOf(one, index),
          type: ITEM,
          value: { name: typeof held.name === "string" ? held.name : "", kind: held.kind, value: held.value === undefined ? null : held.value },
          children: [],
        };
      })
      .filter(Boolean);
  return walk(list);
};

// Every entry of a tree, flat, as {id, kind, name, value, section}: what reads a group's values (`section` is the
// name of the 区分 it is in, "" at the top).
export const coerceEntries = (value) => {
  const out = [];
  const walk = (nodes, section) => {
    for (const node of nodes) {
      if (node.type === SECTION) walk(node.children, node.value.name);
      else out.push({ id: node.id, kind: node.value.kind, name: node.value.name, value: node.value.value, section });
    }
  };
  walk(coerceTree(value), "");
  return out;
};

// The tree with the entry `id` changed (`patch` of {name, value}) or taken out (`patch` null).
export const changeEntry = (tree, id, patch) =>
  coerceTree(tree)
    .filter((node) => patch !== null || node.id !== id)
    .map((node) =>
      node.type === SECTION
        ? { ...node, children: changeEntry(node.children, id, patch) }
        : node.id === id && patch
          ? { ...node, value: { ...node.value, ...patch } }
          : node
    );

// Every entry of the tree given to `fn(entry)` -> entry ({name, kind, value}), waited for.
export const mapEntries = async (tree, fn) =>
  Promise.all(
    coerceTree(tree).map(async (node) =>
      node.type === SECTION ? { ...node, children: await mapEntries(node.children, fn) } : { ...node, value: await fn(node.value) }
    )
  );

// The top of a collection is groups (区分), the variables in them: variables left at the top (what older groups held
// flat) go into one group of their own, first.
const LOOSE = "g-loose";
const groupsOnTop = (nodes) => {
  const loose = nodes.filter((node) => node.type !== SECTION);
  if (!loose.length) return nodes;
  const t = (CORE && CORE.t) || ((key) => key);
  const own = nodes.find((node) => node.id === LOOSE && node.type === SECTION);
  const holder = own ? { ...own, children: [...own.children, ...loose] } : { id: LOOSE, type: SECTION, value: { name: t("propgroup.value.looseGroup") }, children: loose };
  return [holder, ...nodes.filter((node) => node.type === SECTION && node.id !== LOOSE)];
};

export const coerceGroup = (value) => withAbout({
  name: value && typeof value === "object" && typeof value.name === "string" ? value.name : "",
  entries: groupsOnTop(coerceTree(value)),
}, value && typeof value === "object" ? value : null);

// A group, or null for none: a group with no name is no group (what an empty `propgroup` property holds).
export const groupOr = (value) => {
  const group = value && typeof value === "object" && !Array.isArray(value) ? coerceGroup(value) : null;
  return group && group.name ? group : null;
};
// What a property of the type holds when it holds no group.
export const noGroup = () => coerceGroup(null);

// What a value of a kind is, as a property spec: the type that carries it, or a list of those.
export const specOfKind = (kind, valueTypes = VALUE_TYPES()) => {
  // A property ID that says what it points at is a property ID.
  if (typeof kind === "string" && kind.startsWith("propertyid:")) return { type: "propertyid" };
  if (typeof kind === "string" && kind.startsWith("list:")) {
    // The element is named by its kind (text, a picture) or by the type that holds it (prompt.tag: what the
    // shell calls the kind of a list property it reads off an app).
    const each = kind === "list:picture" ? "picture" : valueTypes[kind.slice(5)] ? kind.slice(5) : shownAs(kind.slice(5), valueTypes);
    return each ? { type: "list", each: { type: each } } : null;
  }
  const type = shownAs(kind, valueTypes);
  return type ? { type } : null;
};

export const shownAs = (kind, valueTypes = VALUE_TYPES()) => {
  const types = Object.entries(valueTypes);
  const found = types.find(([, def]) => def.stash === kind) || types.find(([, def]) => def.port === kind);
  return found ? found[0] : kind === "number" || kind === "boolean" ? kind : null;
};

export const kindsHeld = (valueTypes = VALUE_TYPES()) => [
  ...new Set([
    "number",
    "boolean",
    ...LIST_KINDS,
    ...Object.values(valueTypes)
      .flatMap((def) => [def.stash, def.port])
      .filter((one) => typeof one === "string" && one !== TYPE && one !== `${TYPE}.item` && !LISTS.includes(one)),
  ]),
];

export const kindLabel = (kind, valueTypes = VALUE_TYPES()) => {
  if (typeof kind === "string" && kind.startsWith("propertyid:")) {
    const t = (CORE && CORE.t) || ((k) => k);
    return t("mu.vtype.propertyidOf", { name: kindLabel(kind.slice("propertyid:".length), valueTypes) });
  }
  if (typeof kind === "string" && kind.startsWith("list:")) {
    const t = (CORE && CORE.t) || ((k) => k);
    const element = kind.slice(5);
    const own = element !== "picture" && valueTypes[element] && valueTypes[element].label ? t(valueTypes[element].label) : null;
    return t("propgroup.value.listOf", { type: own || kindLabel(kind === "list:picture" ? "image" : element, valueTypes) });
  }
  const type = shownAs(kind, valueTypes);
  const def = type ? valueTypes[type] : null;
  const t = (CORE && CORE.t) || ((k) => k);
  return def && def.label ? t(def.label) : kind;
};

export const nameOf = (entry) => entry?.name || kindLabel(entry?.kind);


let CORE;
let TYPES;
const VALUE_TYPES = () => TYPES;
// The plugin a kind's type comes from (its value type's `source`): what offers it, for a list of them by provider.
export const kindSource = (kind, valueTypes = VALUE_TYPES()) => {
  const spec = specOfKind(kind, valueTypes);
  const type = spec ? (spec.each ? spec.each.type : spec.type) : "";
  return (type && valueTypes[type] && valueTypes[type].source) || "";
};
export function setup(core, valueTypes) {
  CORE = core;
  TYPES = valueTypes;
}

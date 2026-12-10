/* Variable Group: a group of variables (a layer of 区分 and variables) the app holds, and the variable picked in it,
 * shown in a window of its own (shared both ways, so it is edited there). */
import { ITEM, SECTION, TYPE_ID as TYPE, changeEntry, coerceEntries, coerceTree, coerceGroup, copy, kindsHeld, kindLabel, kindSource, nameOf, setup, specOfKind, withAbout } from "./lib.js";

export { coerceEntries, coerceGroup, copy, kindsHeld, kindLabel, nameOf };

let core;
let describe;
// Whether a control draws a card of its own (it takes `onDiscard`, as the card controls do).
const paramsOf = (control) => (!control ? [] : Array.isArray(control.params) ? control.params : Object.keys(control.params || {}));
const isCardControl = (control) => paramsOf(control).includes("onDiscard");
export function initialize(api) {
  core = api.core;
  describe = api.describe;
  setup(api.core, api.valueTypes);
  try {
    core.registerPortConversion?.(TYPE, "text", (value) =>
      coerceEntries(value)
        .map((entry) => `${nameOf(entry)}: ${typeof entry.value === "string" ? entry.value : core.portConvert?.(entry.value, entry.kind, "text") ?? ""}`)
        .join("\n")
    );
  } catch {
    // Already registered.
  }
}

// A variable drawn: its name, and its value with its own type's control -- to be edited where `set` is given, else shown.
function entryNodes({ api, value, set, prefix, port = null }) {
  const { NODES, t } = core;
  const entry = value && typeof value === "object" ? value : { kind: "", name: "", value: null };
  // A group: its name (the app's own may be renamed), where it comes from, the kinds it holds, how many variables.
  if (entry.group) {
    const said = (key, label, text) => describe({ type: "string", readonly: true, read: () => text }, { api, key: `${prefix}-${key}`, label: t(label) });
    const name = describe(
      { type: "string", control: "textbox", commit: "blur", readonly: !set || entry.provided, read: () => entry.name, write: (_api, next) => set && set({ ...entry, name: String(next || "").trim() }) },
      { api, key: `${prefix}-groupname`, label: t("propgroup.field.groupName") }
    );
    const about = describe(
      { type: "string", control: "texteditor", lines: 2, readonly: !set || entry.provided, read: () => entry.description || "", write: (_api, next) => set && set({ ...entry, description: String(next || "") }) },
      { api, key: `${prefix}-groupabout`, label: t("propgroup.field.description") }
    );
    return [NODES.props(`${prefix}-group`, [
      name,
      about,
      said("source", "propgroup.field.source", entry.group.source),
      said("types", "propgroup.field.types", entry.group.types),
      said("count", "propgroup.field.count", String(entry.group.count)),
    ])];
  }
  // Nothing picked: the card says so.
  if (!entry.kind) return [NODES.card(`${prefix}-none`, t("propgroup.vtype.entry"), [], [], { icon: "braces", empty: t("propgroup.value.nonePicked") })];
  const spec = specOfKind(entry.kind);
  // A variable given to read from (the shell's, a connected app's) is shown, not edited.
  if (entry.provided) set = null;
  const put = (patch) => set && set({ ...entry, ...patch });
  // Where the entry is (its value beside its type, at `port`), the shell's row of its name: written where it is,
  // and a port of its own (a text dropped or linked on it is the name). Else a row of its own.
  const [atPort] = port && port.item && set && core.fieldRows
    ? core.fieldRows({ ...port, path: [...(port.path || []), "value"] }, { api, prefix, only: ["name"], specs: { name: { control: "textbox", commit: "blur" } } })
    : [];
  const name = atPort || describe(
    { type: "string", control: "textbox", commit: "blur", readonly: !set, read: () => entry.name, write: (_api, next) => put({ name: String(next || "").trim() }) },
    { api, key: `${prefix}-name`, label: t("propgroup.field.name") }
  );
  if (!spec) return [NODES.props(`${prefix}-rows`, [name]), NODES.card(`${prefix}-unknown`, nameOf(entry), [], [], { empty: t("propgroup.value.unknown", { kind: entry.kind }) })];
  // The value in its type's own editing card (a text in a text card, a picture in a picture card), as a Preview
  // shows a value of that kind; a kind with no card of its own is edited by its control (a list in a list card).
  const drawn = core.kindNodes
    ? core.kindNodes({
        kind: entry.kind,
        // A text not written yet is empty, not "null".
        value: entry.value === null || entry.value === undefined ? (spec.type === "string" ? "" : null) : entry.value,
        set: set ? (next) => put({ value: copy(next) }) : null,
        // Where the value is (the entry's value field), so its card is a port of it -- carried out of where it cannot be
        // written too (a variable a connected app makes: its layer node is provided, never written).
        ...(port && port.item ? { port: { item: port.item, key: port.key, path: [...(port.path || []), "value", "value"] } } : {}),
        api, prefix: `${prefix}-value`, label: kindLabel(entry.kind), compact: true,
        // Only a card of the kind's own: a number or a list of numbers is edited by its control below.
        own: true,
      })
    : [];
  if (drawn && drawn.length) return [NODES.props(`${prefix}-rows`, [name]), ...drawn];
  const held = describe(
    { ...spec, ...(spec.type === "list" ? { control: "listof" } : {}), readonly: !set, read: () => (entry.value === null || entry.value === undefined ? (spec.type === "list" ? [] : undefined) : entry.value), write: (_api, next) => put({ value: copy(next) }) },
    { api, key: `${prefix}-value`, label: kindLabel(entry.kind) }
  );
  // Its card is a port of the entry's value (a list's elements are ports of the elements in it), as the kind's own
  // card is above: carried out of, and taken in where it can be written.
  const valuePort = port && port.item ? { item: port.item, key: port.key, path: [...(port.path || []), "value", "value"] } : null;
  return isCardControl(held.control)
    ? [NODES.props(`${prefix}-rows`, [name]), NODES.control(`${prefix}-value`, { desc: held, ...(valuePort && paramsOf(held.control).includes("port") ? { port: valuePort } : {}) })]
    : [NODES.props(`${prefix}-rows`, [name, held])];
}

// The controls that draw it, declared on the variable's type (types/entry.json): `preview.control` shows it (nothing
// is written from it) and `preview.edit` writes it. Where the variable is (`port`), so its name and its value are
// ports of it.
export const nodes = {
  "propgroup.entry": () => (desc) =>
    entryNodes({ api: desc.api, value: desc.property.get(), set: null, prefix: desc.key, port: desc.params.port || null }),
  "propgroup.entryeditor": () => (desc) =>
    entryNodes({ api: desc.api, value: desc.property.get(), set: (next) => desc.property.set(next), prefix: desc.key, port: desc.params.port || null }),
};

export const types = {
  "propgroup.item": {
    // A named value (core `named`, any kind): its name, kind and value, how it is carried and written, are the
    // shell's. What is its own: no entry until a kind is chosen (the layer offers one to a kind), and a group shown
    // in its place (in the picked variable's window) is not carried as a value.
    defaultValue: () => null,
    portUnwrap: (entry) => (entry && !entry.group && typeof entry.kind === "string" && entry.kind ? { kind: entry.kind, value: entry.value } : null),
    // The value card shows the whole entry (its kind and its value) and writes it back whole.
    methods: { heldValue: (p) => p.get() },
    // In a group's layer: a leaf, its kind as the badge and its name as the words.
    layerHolds: () => false,
    layerLabel: (value) => (value && value.kind ? kindLabel(value.kind) : ""),
    layerText: (value) => (value && value.name) || "",
    // One to a kind, for the layer's add screen: an entry of that kind with nothing in it yet.
    // `from`: the plugin the kind's type comes from, so a list of them can be grouped by it.
    offers: () => kindsHeld().map((kind) => ({ id: `kind:${kind}`, name: kindLabel(kind), value: { kind, name: "", value: null }, ...(kindSource(kind) ? { from: kindSource(kind) } : {}) })),
  },
  propgroup: {
    // A group for a group link (ports): its variables, each by the steps to it, and the steps to its name.
    groupMembers: (value) => coerceEntries(value).map((one) => ({ id: one.id, path: ["entries", one.id], name: nameOf(one), kind: one.kind, section: one.section })),
    groupName: () => ["name"],
    // A node of a layer (a group in a group): its name kept in the node, its variables the nodes under it; read
    // whole as a group ({name, entries}), and a group put there parted again.
    // (Its variables as they stand: a group's own top puts loose variables into a group of their own, a node's does not.)
    layerValue: (node) => withAbout({ name: String((node && node.value && node.value.name) ?? ""), entries: coerceTree((node && node.children) || []) }, node && node.value),
    layerNode: (value) => {
      const group = { name: String((value && value.name) ?? ""), entries: coerceTree(value && value.entries) };
      return { value: withAbout({ name: group.name }, value), children: group.entries };
    },
    layerText: (value) => (value && value.name) || "",
    defaultValue: (p) => coerceGroup(p?.default),
    coerce: (value) => coerceGroup(value),
    format: (value) => {
      const t = core.t || ((k, vars) => `${vars?.n || 0}`);
      return t("propgroup.value.count", { n: coerceEntries(value).length });
    },
    portText: (value) => {
      const group = coerceGroup(value);
      const lines = coerceEntries(group).map((entry) => `${nameOf(entry)}: ${typeof entry.value === "string" ? entry.value : core.portConvert?.(entry.value, entry.kind, "text") ?? ""}`);
      return [group.name, ...lines].filter(Boolean).join("\n");
    },
  },
};

// ---- what the windows read ----------------------------------------------------------------------
// The variable of the group that the layer has picked: read and written in the tree.
const findNode = (nodes, id) => {
  for (const node of nodes) {
    if (node.id === id) return node;
    const deeper = findNode(node.children || [], id);
    if (deeper) return deeper;
  }
  return null;
};
// The groups given to read from before the app's own (never saved, read-only): the shell's (the date and time), and
// one to each item connected to the app -- what it makes, a variable to an output.
// Kept while one piece of work runs (a redraw: the layer and the picked variable read it many times, and asking each
// connected app what it makes is not cheap), and asked again after: a chain's repeat changes its turn between two
// blocks, and a block linked to it reads the turn of now.
const PROVIDED = new Map();
const provided = (api, item) => {
  const key = JSON.stringify(item.props.apps || []);
  const kept = PROVIDED.get(item.id);
  if (kept && kept.key === key) return kept.nodes;
  const nodes = makeProvided(api, item);
  PROVIDED.set(item.id, { key, nodes });
  queueMicrotask(() => PROVIDED.delete(item.id));
  return nodes;
};
const makeProvided = (api, item) => {
  const { t } = core;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const variable = (group, key, kind, value, name = key) => ({ id: `p-${group}-${key}`, type: ITEM, value: { name, kind, value: value === undefined ? null : value }, provided: true, children: [] });
  const group = (id, name, children) => ({ id: `p-${id}`, type: SECTION, value: { name }, provided: true, children });
  const out = [group("shell", t("propgroup.provided.shell"), [variable("shell", "date", "text", date), variable("shell", "time", "text", time), variable("shell", "datetime", "text", `${date}-${time}`)])];
  for (const id of Array.isArray(item.props.apps) ? item.props.apps : []) {
    const entry = api && api.items && api.items.get(id);
    if (!entry) continue;
    // Read from its properties as the connection gives them -- not its surface, which draws the app's whole window
    // (a chain's took a second, on every redraw of a window that shows this group).
    let props = [];
    try {
      props = (entry.properties || []).filter((one) => one && one.kind && !(one.params && one.params.link));
    } catch (error) {
      props = [];
    }
    // An app that offers groups of variables (a chain: one to each block) says by them what its variables are: its
    // other outputs (its state) are not.
    const groups = props.filter((one) => one.kind === "propgroup");
    // What it makes: read-only or read through, or a value of a kind of its own (a picture) -- not a text typed in.
    const made = (one) => Boolean(one.params && (one.params.readonly || one.params.read)) || one.kind !== "text";
    const outputs = groups.length ? [] : props.filter((one) => kindsHeld().includes(one.kind) && made(one));
    const read = (one) => {
      try {
        return copy(one.value);
      } catch (error) {
        return null;
      }
    };
    // What the app offers as groups of its own (a chain: a group to each block), inside its group, read-only too.
    const fixed = (nodes) => (Array.isArray(nodes) ? nodes : []).map((node) => ({ ...node, id: `p-${id}-${node.id}`, provided: true, children: fixed(node.children) }));
    const nested = groups.flatMap((one) => fixed(coerceGroup(read(one)).entries));
    out.push(group(id, entry.label, [...outputs.map((one) => variable(id, one.key, one.kind, read(one), typeof one.label === "string" ? one.label : one.key)), ...nested]));
  }
  return out;
};
const pickedNode = (item, api = null, type = ITEM) => {
  const nodes = [...(api ? provided(api, item) : []), ...coerceGroup(item.props.shown).entries];
  const node = item.props.picked ? findNode(nodes, item.props.picked) : null;
  return node && node.type === type ? node : null;
};

// What the picked window says of a group: where it comes from, the kinds it holds, how many variables.
const groupInfo = (api, node) => {
  const { t } = core;
  const id = String(node.id || "");
  const app = id.startsWith("p-") && id !== "p-shell" ? id.slice(2) : "";
  const entry = app && api && api.items ? api.items.get(app) : null;
  const source = !node.provided ? t("propgroup.value.ownGroup") : id === "p-shell" ? t("propgroup.provided.shell") : (entry && entry.label) || app;
  const items = (node.children || []).filter((one) => one.type === ITEM);
  const kinds = [...new Set(items.map((one) => one.value && one.value.kind).filter(Boolean))];
  const types = node.provided ? kinds.map((kind) => kindLabel(kind)).join(", ") || "—" : t("propgroup.value.anyType");
  return { source, types, count: items.length };
};

export const derived = {
  // The layer: the groups given to read from, then the app's own; what is written is the app's own (the layer leaves
  // out what is provided).
  groupLayer: {
    read: (api, item) => [...provided(api, item), ...coerceGroup(item.props.shown).entries],
    write: (api, value, item) => {
      // What is provided is never the app's (a preset of the whole layer carries it too).
      const own = (Array.isArray(value) ? value : []).filter((node) => node && !node.provided && !String(node.id || "").startsWith("p-"));
      const shown = coerceGroup({ ...coerceGroup(item.props.shown), entries: own });
      if (api && api.items) api.items.set(item.id, "shown", shown);
      else {
        item.props.shown = shown;
        core.refreshAll();
      }
    },
  },
  pickedEntry: {
    // A provided variable is shown too (it cannot be written: it is no part of the app's own groups).
    read: (api, item) => {
      // Carried as a value of the variable's own kind, so that a Preview shows it (and edits it) as the type draws it.
      const held = (value) => ({ kind: "propgroup.item", value });
      const node = pickedNode(item, api);
      if (node) return held({ ...node.value, ...(node.provided ? { provided: true } : {}) });
      // A group picked: what it is, said in the same window.
      const holder = pickedNode(item, api, SECTION);
      if (holder) return held({ kind: "", name: holder.value.name, description: holder.value.description || "", value: null, group: groupInfo(api, holder), ...(holder.provided ? { provided: true } : {}) });
      return { kind: "", value: null };
    },
    write: (api, carried, item) => {
      const value = carried && carried.kind === "propgroup.item" ? carried.value : null;
      if (!value) return;
      const group = coerceGroup(item.props.shown);
      let entries;
      if (pickedNode(item)) {
        const next = { name: String((value && value.name) ?? ""), value: copy(value && value.value) };
        entries = changeEntry(group.entries, item.props.picked, next);
      } else if (pickedNode(item, null, SECTION)) {
        // A group of the app's own: its name and description (found anywhere in the tree: a group may be in a group).
        const rename = (nodes) => nodes.map((node) =>
          node.id === item.props.picked
            ? { ...node, value: withAbout({ name: String((value && value.name) ?? "") }, value) }
            : node.type === SECTION ? { ...node, children: rename(node.children) } : node);
        entries = rename(group.entries);
      } else return;
      const shown = coerceGroup({ ...group, entries });
      // Reached through a share (the picked variable's window) there is no api: the app's own value is written.
      if (api && api.items) api.items.set(item.id, "shown", shown);
      else {
        item.props.shown = shown;
        core.refreshAll();
      }
    },
  },
};

export const actions = {
  "propgroup.pick": {
    run: ({ value }) => ({ picked: String(value || "") }),
  },
  // A chain's block: one of the group's own variables, found by the names on the way to it ("group/name", or the
  // name alone), given a value -- typed as words, read as the variable's kind holds it.
  "propgroup.setVariable": {
    run: ({ shown, path, value }) => {
      const { t } = core;
      const group = coerceGroup(shown);
      const steps = String(path || "").split("/").map((one) => one.trim()).filter(Boolean);
      const name = (node) => String((node.value && node.value.name) || "").trim();
      let found = null;
      const walk = (nodes, rest) => {
        for (const node of nodes || []) {
          if (found) return;
          if (node.type === SECTION && rest.length > 1 && name(node) === rest[0]) walk(node.children, rest.slice(1));
          else if (node.type === ITEM && rest.length === 1 && name(node) === rest[0]) found = node;
          else if (node.type === SECTION && steps.length === 1) walk(node.children, rest);
        }
      };
      walk(group.entries, steps);
      if (!found) throw new Error(t("propgroup.block.noVariable", { path: String(path || "") }));
      const kind = found.value.kind;
      const text = String(value ?? "");
      let next = text;
      if (kind === "number") next = Number(text) || 0;
      else if (kind === "boolean") next = /^(1|true|on|yes)$/i.test(text.trim());
      else if (kind !== "text" && /^[\[{"]/.test(text.trim())) {
        try {
          next = JSON.parse(text);
        } catch (error) {
          next = text;
        }
      }
      return { shown: coerceGroup({ ...group, entries: changeEntry(group.entries, found.id, { value: next }) }) };
    },
  },
};

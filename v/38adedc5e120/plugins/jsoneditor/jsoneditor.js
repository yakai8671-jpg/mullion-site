/* JSON Editor -- a JSON document as the text of the shell's text card, and as layers.
 *
 * The document is always the text. Its blocks view is the shell's layer control over a tree made from
 * the text (derived `tree`): a node is one JSON value, `jsoneditor.value` = { key, kind, text } (the key it
 * has in the object it is in, which of the six kinds it is, and a scalar as text), with the values in it as
 * its children. Every change to the tree -- a node moved, added, copied, cut, deleted, edited in the card
 * for the picked one -- is written back as text at once, so a grip, a link or a paste moves the same
 * thing in either view. The tree made from a text is kept while the text is the one it was written as, so
 * the nodes keep their ids (what is picked, what is folded) across edits.
 *
 * The top of the tree is what is in the document's object or array (a document that is one plain value is
 * that one node). Text that does not parse has no tree: the card says why, and the blocks are empty.
 */

const KINDS = ["object", "array", "string", "number", "boolean", "null"];
const ICONS = { object: "braces", array: "list-ul", string: "quote", number: "hash", boolean: "toggle-on", null: "slash-circle" };
const TYPE = "jsoneditor.value";

const kindOf = (value) => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "object" ? "object" : typeof value);
const holds = (kind) => kind === "object" || kind === "array";

export function parse(text) {
  if (!String(text || "").trim()) return { empty: true };
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    return { error: String(error.message || error) };
  }
}

// ---- the value of a node ------------------------------------------------------------------------------
export const coerceValue = (value) => {
  const from = value && typeof value === "object" ? value : {};
  const kind = KINDS.includes(from.kind) ? from.kind : "string";
  return { key: typeof from.key === "string" ? from.key : "", kind, text: holds(kind) || kind === "null" ? "" : String(from.text ?? "") };
};

// What a node's scalar is, as JSON.
const scalarOf = ({ kind, text }) => {
  if (kind === "number") {
    const n = Number(text);
    return Number.isFinite(n) ? n : 0;
  }
  if (kind === "boolean") return String(text).trim() === "true";
  if (kind === "null") return null;
  return String(text);
};
const textOfScalar = (value) => (value === null ? "" : typeof value === "string" ? value : String(value));

// ---- text <-> tree --------------------------------------------------------------------------------------
let seq = 0;
const newId = () => `j${Date.now().toString(36)}${(seq++).toString(36)}`;

function nodeOf(value, key) {
  const kind = kindOf(value);
  const children = kind === "object" ? Object.entries(value).map(([k, v]) => nodeOf(v, k))
    : kind === "array" ? value.map((v) => nodeOf(v, ""))
    : [];
  return { id: newId(), type: TYPE, value: { key, kind, text: holds(kind) ? "" : textOfScalar(value) }, children };
}

function valueOf(node) {
  const v = coerceValue(node.value);
  const kids = Array.isArray(node.children) ? node.children : [];
  if (v.kind === "object") {
    const out = {};
    for (const child of kids) out[coerceValue(child.value).key] = valueOf(child);
    return out;
  }
  if (v.kind === "array") return kids.map(valueOf);
  return scalarOf(v);
}

// The tree a text was last made into (or written from), by item: kept while the text is that text.
const TREES = new Map();

export function treeOf(itemId, text) {
  const held = TREES.get(itemId);
  if (held && held.text === text) return held;
  const parsed = parse(text);
  let made;
  if (parsed.error) made = { text, root: "object", nodes: [], bad: true };
  else if (parsed.empty) made = { text, root: "object", nodes: [] };
  else {
    const kind = kindOf(parsed.value);
    made = holds(kind) ? { text, root: kind, nodes: nodeOf(parsed.value, "").children } : { text, root: "value", nodes: [nodeOf(parsed.value, "")] };
  }
  TREES.set(itemId, made);
  return made;
}

export function textOf(root, nodes) {
  let value;
  if (root === "array") value = nodes.map(valueOf);
  else if (root === "value" && nodes.length === 1) value = valueOf(nodes[0]);
  else if (root === "value") value = nodes.map(valueOf);
  else value = valueOf({ value: { kind: "object" }, children: nodes });
  return `${JSON.stringify(value, null, 2)}\n`;
}

// Where in the text a parse error is, in the words a person counts by.
function whereIs(error, text, t) {
  if (/line \d+/i.test(error)) return "";
  const match = error.match(/position\s+(\d+)/i);
  if (!match) return "";
  const before = text.slice(0, Number(match[1])).split("\n");
  return ` (${t("jsoneditor.at", { line: before.length, col: before.at(-1).length + 1 })})`;
}

const findIn = (nodes, id) => {
  for (const node of nodes) {
    if (node.id === id) return node;
    const deeper = findIn(node.children || [], id);
    if (deeper) return deeper;
  }
  return null;
};
const mapIn = (nodes, id, fn) => nodes.map((node) => (node.id === id ? fn(node) : { ...node, children: mapIn(node.children || [], id, fn) }));

// A write of the item's text through its API, so what reads it is drawn again.
const setText = (api, item, text) => {
  if (api?.items?.set) api.items.set(item.id, "text", text);
  else item.props.text = text;
};

let t = (key) => key;
export function initialize({ core }) {
  t = core.t;
}

export const types = {
  [TYPE]: {
    coerce: coerceValue,
    defaultValue: () => ({ key: "", kind: "string", text: "" }),
    // The badge of a node in the layers: its kind.
    layerLabel: (value) => t(`jsoneditor.typeShort.${coerceValue(value).kind}`),
    // Only an object or an array has values in it.
    layerHolds: (value) => holds(coerceValue(value).kind),
    format: (value) => {
      const v = coerceValue(value);
      const said = v.kind === "object" ? "{ }" : v.kind === "array" ? "[ ]" : v.kind === "null" ? "null" : v.kind === "string" ? JSON.stringify(v.text) : v.text;
      return v.key ? `${v.key}: ${said}` : said;
    },
    // What the add screen offers: one of each kind.
    offers: () => KINDS.map((kind) => ({ id: `kind:${kind}`, name: t(`jsoneditor.type.${kind}`), value: { key: "", kind, text: kind === "number" ? "0" : kind === "boolean" ? "true" : "" } })),
  },
};

export const derived = {
  // The document as layers: read from the text, written back as text.
  "jsoneditor.tree": {
    read: (_api, item) => treeOf(item.id, String(item.props?.text ?? "")).nodes,
    write: (api, value, item) => {
      const held = treeOf(item.id, String(item.props?.text ?? ""));
      if (held.bad) return;
      const nodes = Array.isArray(value) ? value : [];
      const text = textOf(held.root, nodes);
      TREES.set(item.id, { text, root: held.root, nodes });
      setText(api, item, text);
    },
  },
  // The picked node's value, edited in its card.
  "jsoneditor.picked": {
    read: (_api, item) => {
      const node = findIn(treeOf(item.id, String(item.props?.text ?? "")).nodes, item.props?.picked || "");
      return node ? coerceValue(node.value) : null;
    },
    write: (api, value, item) => {
      const held = treeOf(item.id, String(item.props?.text ?? ""));
      const id = item.props?.picked || "";
      if (held.bad || !findIn(held.nodes, id)) return;
      const next = coerceValue(value);
      // A value that holds none drops what was in it.
      const nodes = mapIn(held.nodes, id, (node) => ({ ...node, value: next, children: holds(next.kind) ? node.children || [] : [] }));
      const text = textOf(held.root, nodes);
      TREES.set(item.id, { text, root: held.root, nodes });
      setText(api, item, text);
    },
  },
  "jsoneditor.problem": (_api, item) => {
    const text = String(item.props?.text ?? "");
    const parsed = parse(text);
    return parsed.error ? `${parsed.error}${whereIs(parsed.error, text, t)}` : "";
  },
  "jsoneditor.bad": (_api, item) => Boolean(parse(String(item.props?.text ?? "")).error),
};

// The document rewritten in one go: indented, or on one line.
const reshape = (text, space) => {
  const parsed = parse(text);
  return parsed.error || parsed.empty ? text : JSON.stringify(parsed.value, null, space) + (space ? "\n" : "");
};
const unshaped = ({ text }) => {
  const parsed = parse(text);
  return parsed.error ? ["jsoneditor.mode.fix"] : parsed.empty ? ["jsoneditor.status.empty"] : [];
};

export const actions = {
  "jsoneditor.format": { ready: unshaped, run: ({ text }) => ({ text: reshape(text, "  ") }) },
  "jsoneditor.minify": { ready: unshaped, run: ({ text }) => ({ text: reshape(text, "") }) },
  "jsoneditor.pick": { run: ({ value }) => ({ picked: String(value || "") }) },
};

export { ICONS };

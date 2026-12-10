/* BsEditor scripts */
import { DECORATIONS, ICON_DECORATION } from "./textcard.js";
import { useMarkup } from "./html.js";
import createTextcard from "./textcard.js";
import { createScreens } from "./screens.js";
import * as S from "./state.js";
import * as ops from "./ops.js";

const countOf = (cells) => (Array.isArray(cells) ? cells.reduce((n, c) => n + 1 + countOf(c.children), 0) : 0);

const VIEWS = ["preview", "html", "json"];
const dataViews = new Map();

function dataNodes({ api, key, doc, view, setView, onPick = null }) {
  // The plugin's own: the api handed in is the preview's, which carries no core.
  const core = CORE || api?.core;
  const NODES = core?.NODES;
  const t = (k, vars) => (core?.t ? core.t(`bseditor.${k}`, vars) : k);
  const describe = DESCRIBE || api?.describe;
  if (!NODES || !describe) return [];

  const shown = VIEWS.includes(view) ? view : "preview";
  const switcher = describe(
    {
      type: "enum", control: "segments", labels: "all",
      options: VIEWS.map((one) => ({ value: one, label: t(`view.${one}`) })),
      read: () => shown,
      write: (_api, value) => setView(value),
    },
    { api, key: `${key}-data-view`, label: t("prop.view") }
  );
  const body = shown === "preview"
    ? NODES.control("page", {
        control: "bseditor.preview",
        page: ops.pageHtml(doc, { mark: Boolean(onPick), scripts: false }),
        active: doc.active,
        mode: onPick ? "edit" : "preview",
        onPick,
        bare: true,
        grow: true,
      })
    : NODES.control(shown, {
        desc: describe(
          { type: "string", control: "texteditor", readonly: true, read: () => (shown === "html" ? ops.pageHtml(doc) : ops.jsonOf(doc)) },
          { api, key: `${key}-data-${shown}`, label: t(`view.${shown}`) }
        ),
        grow: true,
      });
  // In the card the Preview makes (its port, its close): the switch of the view above what it shows.
  return [NODES.control("view", { desc: switcher }), body];
}

export const types = {
  "bseditor.doc": {
    defaultValue: () => ops.emptyDoc(),
    coerce: (value) => ops.storedDoc(value),
    format: (value, api) => {
      const t = (k, vars) => (api?.t ? api.t(`bseditor.${k}`, vars) : (vars?.n !== undefined ? `Count: ${vars.n}` : k));
      return t("value.count", { n: countOf(ops.coerceDoc(value).cells) });
    },
    portText: (value) => ops.jsonOf(ops.coerceDoc(value)),
  },

  "bseditor.cell": {
    defaultValue: () => null,
    coerce: (value) => ops.coerceCell(value),
    // The templates of the catalog, as cells to start from (where cells are added: the cell list's layers).
    offers: () =>
      ops.catalogTemplates().map((one) => ({ id: `template:${one.id}`, name: one.title, value: ops.templateCell(one.id) })).filter((one) => one.value),
    // A cell in a layer: the node holds the cell without its id and children; the cells it holds are the node's.
    layerNode: (value) => {
      const cell = ops.coerceCell(value);
      if (!cell) return { value, children: [] };
      return { value: ops.layerOfCells([cell])[0].value, children: ops.layerOfCells(cell.children) };
    },
    // Its card in a layer: the tag as the badge, the start of what it says as the words.
    layerLabel: (value) => {
      const one = ops.summaryOf(ops.coerceCell({ ...(value || {}), id: "x", children: [] }));
      return one ? one.tag : "";
    },
    layerText: (value) => {
      const one = ops.summaryOf(ops.coerceCell({ ...(value || {}), id: "x", children: [] }));
      return one ? one.snippet : "";
    },
    // And back: the node as the cell it is, with the cells under it (what its card carries).
    layerValue: (node) => ops.cellsOfLayer([node])[0] || null,
    format: (value) => {
      const cell = ops.coerceCell(value);
      return cell ? ops.signatureOf(cell) || cell.id : "—";
    },
    portText: (value) => {
      const cell = ops.coerceCell(value);
      return cell ? ops.bodyHtml({ ...ops.emptyDoc(), cells: [cell] }) : "";
    },
  },

  "bseditor.class": {
    defaultValue: () => ({ className: "", category: "", description: "" }),
    coerce: (value) => ({
      className: String((value && value.className) ?? ""),
      category: String((value && value.category) ?? ""),
      description: String((value && value.description) ?? ""),
    }),
    format: (value) => (value && value.className ? `.${value.className}` : "—"),
    portText: (value) => (value && value.className ? `.${value.className}` : ""),
  },

  // An entry of a cell's class list: a class group (related classes chosen together) or a class of its own.
  "bseditor.classitem": {
    defaultValue: () => ({ id: "", kind: "class", bundle: "", className: "", description: "", title: "" }),
    coerce: (value) => classItem(value),
    coerceList: (value) => (Array.isArray(value) ? value.map(classItem) : []),
    format: (value) => classItem(value).title || "—",
    variantOf: (value) => (classItem(value).kind === "group" ? "bseditor.classgroup" : "bseditor.classone"),
    offers: () => ops.classItemOffers().map((one) => { const item = classItem(one); return { id: item.id, name: item.title, value: item }; }),
    groups: { of: (value) => CORE.t(classItem(value).kind === "group" ? "bseditor.class.kind.group" : "bseditor.class.kind.single") },
  },
  "bseditor.attr": {
    defaultValue: () => ({ name: "", value: "", description: "" }),
    coerce: (value) => ({
      name: String((value && value.name) ?? ""),
      value: String((value && value.value) ?? ""),
      description: String((value && value.description) ?? ""),
    }),
    format: (value) => (value && value.name ? `${value.name}="${value.value ?? ""}"` : "—"),
    portText: (value) => (value && value.name ? `${value.name}="${value.value ?? ""}"` : ""),
  },

  "bseditor.richtext": {
    format: (value) => {
      const text = ops.richToText(value);
      return text.length > 40 ? `${text.slice(0, 40)}…` : text;
    },
    portText: (value) => ops.richToText(value),
  },

  "bseditor.run": {
    defaultValue: () => ({ id: "", text: "" }),
    coerce: (value) => ({ id: String((value && value.id) ?? ""), text: String((value && value.text) ?? "") }),
    format: (value) => ops.richToText(value && value.text).slice(0, 30) || "—",
    portRead: (value) => String((value && value.text) ?? ""),
    portWrite: (carried, _kind, entry) => (entry ? { ...entry, text: String(carried ?? "") } : carried),
    portText: (value) => ops.richToText(value && value.text),
  },
};

// The ten screens, drawn by screens.js: the body of each item.
const built = new WeakMap();
const screenOf = (id) => (fw) => {
  if (!built.has(fw)) built.set(fw, createScreens(fw));
  return built.get(fw)[id];
};

// The page as it is exported, in a frame of the shell's document: in the editing view a click on a part
// of it picks that cell (data-pick) and the picked one is outlined.
export const documents = {
  "bseditor.preview": () => ({
    view(desc) {
      const p = desc.params;
      const editing = p.mode === "edit";
      return { html: String(p.page || ""), frame: true, flush: Boolean(p.bare), picked: editing ? p.active || "" : "", pick: editing && Boolean(p.onPick) };
    },
    pick(id, desc) {
      if (desc.params.onPick) desc.params.onPick(id);
    },
  }),
};

// The text of one run: the shell's text card, its decorations as the card's marks.
export const textmarks = { "bseditor.textcard": (api) => createTextcard(api) };

export const screens = Object.fromEntries(
  ["cells", "add", "attradd", "decorcatalog"].map((name) => [`bseditor.${name}`, screenOf(`bseditor.${name}`)])
);

// The cell editor's two drawn parts: what the cell is made of, and its style form. Their ctx reads and writes the
// cell the editor holds (shared from the cell list, or its own).
const cellCtx = (api, item) => ({
  get: (key) => (key === "cell" ? S.heldCell(api, item) : key === "text" ? derived.cellText.read(api, item) : item.props[key]),
  set: (key, value) => {
    if (key === "cell") S.putCell(api, item, value);
    else if (key === "text") derived.cellText.write(api, value, item);
    else item.props[key] = value;
    CORE.refreshAll();
  },
  status: (text) => CORE.runAction(item, "say", { text }),
  settled: (fn) => () => {
    fn();
    CORE.refreshAll();
  },
});
const drawnPart = (name) => (fw) => (desc) => {
  if (!built.has(fw)) built.set(fw, createScreens(fw));
  return built.get(fw)[name](desc.api, desc.item, cellCtx(desc.api, desc.item));
};
export const nodes = {
  "bseditor.structure": drawnPart("structure"),
  "bseditor.decorations": drawnPart("decorations"),
  // The preview of a document: its page, its HTML or its JSON, by a switch kept for the place it is drawn.
  "bseditor.docview": () => (desc) =>
    dataNodes({
      api: desc.api,
      key: desc.key,
      doc: ops.coerceDoc(desc.property.get()),
      view: dataViews.get(desc.key) || "preview",
      setView: (view) => {
        dataViews.set(desc.key, view);
        CORE.refreshAll();
      },
    }),
  // The preview of a class group: its choices, on the cell the editor holds.
  "bseditor.classbundle": () => (desc) => bundleDrawn({ api: desc.api, item: desc.property?.item || desc.item, value: desc.property.get() }),
  // The preview of a class: what it is for.
  "bseditor.classnote": () => (desc) => {
    const one = classItem(desc.property.get());
    return [CORE.NODES.props("about", [DESCRIBE({ type: "string", readonly: true, read: () => one.description || "" }, { key: `class-${one.id}`, label: one.title })])];
  },
};
// A class group's card: its choices, on the cell the editor holds.
const bundleDrawn = ({ api, item, value }) => {
  if (!built.has(FW)) built.set(FW, createScreens(FW));
  return built.get(FW).bundle(api, item, cellCtx(api, item), value && value.bundle);
};

let CORE;
let DESCRIBE;
let FW;
export function initialize(api) {
  FW = api;
  CORE = api.core;
  DESCRIBE = api.describe;
  useMarkup(api.core.markup);
}

// An entry of a cell's class list, named: a group by its words, a class by itself.
const isEntry = (one) => Boolean(one) && typeof one === "object" && typeof one.id === "string" && Object.hasOwn(one, "value") && Object.keys(one).every((key) => key === "id" || key === "value");
const valuesOf = (list) => (Array.isArray(list) ? list : []).map((one) => (isEntry(one) ? one.value : one));
// A run of text kept by its list: its place in the cell is the list's id.
const runsOf = (list) => (Array.isArray(list) ? list : []).map((one) => (isEntry(one) ? { id: one.id, text: one.value && one.value.text } : one));
function classItem(value) {
  const v = value && typeof value === "object" ? value : {};
  const kind = v.kind === "group" ? "group" : "class";
  const bundle = kind === "group" ? String(v.bundle || "") : "";
  const className = kind === "class" ? String(v.className || "") : "";
  const id = kind === "group" ? `g:${bundle}` : `c:${className}`;
  const title = kind === "group" ? (CORE ? CORE.t(`bseditor.class.bundle.${bundle}`) : bundle) : className ? `.${className}` : "";
  return { id, kind, bundle, className, description: String(v.description || ""), title };
}

// ---- the values the screens read, and write back ------------------------------------------------
const CHUNK = 50;
const classRecords = (props) => {
  const off = new Set(Array.isArray(props.off) ? props.off : []);
  return ops.searchClasses("", String(props.find || "")).filter((record) => !off.has(record.category));
};

// A value worked out again only when what it is made from changed (a catalog searched).
const kept = new Map();
const once = (key, from, make) => {
  const sign = JSON.stringify(from);
  const had = kept.get(key);
  if (had && had.sign === sign) return had.value;
  const value = make();
  kept.set(key, { sign, value });
  return value;
};

const htmlCheck = (text, t) => {
  if (!String(text || "").trim()) return { state: "empty", text: "" };
  const made = ops.cellsFromHtml(text);
  if (!made.length) return { state: "error", text: t("bseditor.load.none") };
  return { state: "ok", text: made.length > 1 ? t("bseditor.load.first", { n: made.length }) : t("bseditor.load.one") };
};

export const derived = {
  "bseditor.htmlMessage": (_api, item, { t }) => htmlCheck(item.props.html, t).text,
  "bseditor.htmlInvalid": (_api, item, { t }) => htmlCheck(item.props.html, t).state === "error",
  "bseditor.htmlVisible": (_api, item, { t }) => htmlCheck(item.props.html, t).state !== "empty",
  "bseditor.htmlBlocked": (_api, item, { t }) => htmlCheck(item.props.html, t).state !== "ok",
  // The picked cell. It is the document's, read out of it; written, it takes the place of that cell in the
  // document -- which is how the cell editor and the catalog, sharing it, change the page.
  // The document's cells as the layer value they are kept as; what the layer control writes (a move, a fold, a
  // cell added) goes back into the document, one step of undo.
  cellLayer: {
    read: (_api, item) => ops.storedDoc(item.props.doc).cells,
    write: (_api, value, item) => {
      const doc = ops.coerceDoc(item.props.doc);
      const cells = ops.cellsOfLayer(value);
      S.rememberFor(doc);
      item.props.doc = ops.storedDoc({ ...doc, cells, active: ops.findCell(cells, doc.active) ? doc.active : "" });
    },
  },

  pickedCell: {
    read: (_api, item) => {
      const found = ops.selectedCell(ops.coerceDoc(item.props.doc));
      return found ? JSON.parse(JSON.stringify(found)) : null;
    },
    write: (_api, value, item) => {
      const cell = ops.coerceCell(value);
      const doc = ops.coerceDoc(item.props.doc);
      // No cell is letting go of the picked one (the document keeps it).
      if (!cell) {
        if (doc.active) item.props.doc = ops.storedDoc(ops.select(doc, ""));
        return;
      }
      const out = ops.replaceCell(doc, cell);
      if (!out) return;
      S.rememberFor(doc, S.state.typing);
      // A cell of the document put here (its card carried from the cell list) is the one picked now.
      item.props.doc = ops.storedDoc(out.doc.active === cell.id ? out.doc : ops.select(out.doc, cell.id));
    },
  },

  // The classes and the attributes of the cell the editor holds, as lists of their own: read out of the cell
  // (shared, so through what it shares), and written back into it.
  // The lists of a cell are kept as { id, value }: a class by its id (g:bundle / c:className), an attribute by
  // its name, a run of text by its place in the cell. Written back, what each says.
  cellClasses: {
    read: (api, item) => {
      const cell = S.heldCell(api, item);
      return cell ? ops.classItems(cell).map(classItem).map((one) => ({ id: one.id, value: one })) : [];
    },
    write: (api, value, item) => {
      const cell = S.heldCell(api, item);
      const next = cell && ops.setClassItems(cell, valuesOf(value).map(classItem));
      if (next) S.putCell(api, item, next);
    },
  },
  // The first run of text of the cell: what the decoration composer is linked to.
  cellText: {
    read: (api, item) => {
      const cell = S.heldCell(api, item);
      const field = cell ? ops.textFields(cell)[0] : null;
      return field ? field.html : "";
    },
    write: (api, value, item) => {
      const cell = S.heldCell(api, item);
      const field = cell ? ops.textFields(cell)[0] : null;
      // A link brings its value over at every redraw: what is there already is no write.
      if (!field || field.html === String(value ?? "")) return;
      const out = ops.onCell(cell, (d) => ops.setTextField(d, cell.id, field.index, String(value ?? "")));
      if (out) S.typed(`run-${cell.id}-${field.index}`, () => S.putCell(api, item, out.cell));
    },
  },
  // The runs of text of the cell, each a decorated text.
  cellRuns: {
    read: (api, item) => {
      const cell = S.heldCell(api, item);
      return cell ? ops.textFields(cell).map((field) => ({ id: String(field.index), value: { text: field.html } })) : [];
    },
    write: (api, value, item) => {
      const cell = S.heldCell(api, item);
      if (!cell) return;
      const list = runsOf(value);
      const out = ops.onCell(cell, (d) => {
        let cur = { doc: d, note: "" };
        for (const one of list) {
          const index = Number(one && one.id);
          if (!Number.isInteger(index) || ops.runHtml(cur.doc.cells[0], index) === String(one.text ?? "")) continue;
          cur = ops.setTextField(cur.doc, cell.id, index, String(one.text ?? "")) || cur;
        }
        return cur;
      });
      if (out) S.putCell(api, item, out.cell);
    },
  },
  cellAttrs: {
    read: (api, item) => {
      const cell = S.heldCell(api, item);
      return cell ? ops.attributeEntries(cell).map((one) => ({ id: one.name, value: one })) : [];
    },
    write: (api, value, item) => {
      const cell = S.heldCell(api, item);
      const entries = valuesOf(value).filter((one) => one && one.name);
      const out = cell && ops.onCell(cell, (d) => ops.setAttributes(d, cell.id, entries));
      if (out) S.putCell(api, item, out.cell);
    },
  },
  cellHas: (api, item) => Boolean(S.heldCell(api, item)),
  // The runs after the first (the first is `text`, the one the decoration builder shares).
  cellMoreRuns: {
    read: (api, item) => {
      const cell = S.heldCell(api, item);
      return cell ? ops.textFields(cell).slice(1).map((field) => ({ id: String(field.index), value: { text: field.html } })) : [];
    },
    write: (api, value, item) => {
      const cell = S.heldCell(api, item);
      if (!cell) return;
      let out = { cell };
      for (const one of runsOf(value)) {
        const field = ops.textFields(out.cell).find((f) => String(f.index) === String(one && one.id));
        if (!field || field.html === String(one.text ?? "")) continue;
        out = ops.onCell(out.cell, (d) => ops.setTextField(d, cell.id, field.index, String(one.text ?? ""))) || out;
      }
      if (out.cell !== cell) S.putCell(api, item, out.cell);
    },
  },
};

// ---- what it does ------------------------------------------------------------------------------
export const actions = {
  // A screen of its own, one step along the window, that works on the cell this one holds (it shares it).
  "bseditor.open": { run: ({ type }, { api }) => (api.window.openScreen(type, {}, { share: { cell: "cell" } }), {}) },
  // The editor lets go of its cell (the page keeps it).
  // A class, an attribute carried here: put on the cell.
  "bseditor.classput": {
    run: ({ classes, value }) => {
      const one = classItem(value);
      const list = Array.isArray(classes) ? classes : [];
      if ((one.kind === "group" && !one.bundle) || (one.kind === "class" && !one.className)) return { classes: list };
      return { classes: list.some((other) => other && other.id === one.id) ? list : [...list, one] };
    },
  },
  "bseditor.attrput": {
    run: ({ attrs, value }) => {
      const list = (Array.isArray(attrs) ? attrs : []).filter((one) => one.name !== (value && value.name));
      return { attrs: value && value.name ? [...list, { name: value.name, value: String(value.value ?? ""), description: value.description || "" }] : list };
    },
  },
  "bseditor.importhtml": { run({ html, cell }, { api, write, status }) {
    const made = ops.cellsFromHtml(html);
    if (!made.length) return {};
    const held = ops.coerceCell(cell);
    write({ cell: held ? { ...made[0], id: held.id, slotIndex: held.slotIndex || 0, collapsed: Boolean(held.collapsed) } : made[0], html: "" });
    status(made.length > 1 ? "bseditor.load.loadedFirst" : "bseditor.load.loaded", { n: made.length - 1 });
    api.window.back();
    return {};
  } },
  // Something the screens have to say to the person.
  "bseditor.say": {
    async run({ text }, { status }) {
      status(String(text ?? ""));
      return {};
    },
  },
  // A new page: asked about first, because what is there is gone.
  "bseditor.clear": {
    async run({ doc }, { confirm }) {
      const ok = await confirm("bseditor.confirm.new", {}, { danger: true });
      if (!ok) return {};
      const held = ops.coerceDoc(doc);
      const out = ops.clearAll(held);
      if (!out || out.refused) return {};
      S.rememberFor(held, "");
      return { doc: out.doc ? out.doc : out };
    },
  },
};

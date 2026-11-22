/* mount: moved out of core.js (docs/wiki/migration.md). */
import { ITEM_TYPES, ROOT_ID, VALUE_TYPES, appDef, appOfWindow, bindProperty, currentItemId, derivesFrom, eachLeaf, getItem, grantApi, isSlotLeaf, isStandalone, valueTypeFor } from "./deps.js";



// The item a window's own settings are shown in (its screen is render's pickers).
export const WINDOW_SETTINGS_TYPE = "windowsettings";

// What mount asks of render, which stands on it (render hands these in, see
// render/items.js): the context of an item mounted in a window, and a redraw.
// What mount asks of the screen, a slot each (render fills them; index.js): an item's context in
// its window, all of them, a redraw, and an element to draw a body into. Until then (the Node
// tests, a start of some modules) nothing is drawn.
export const drawn = { mounted: () => null, mountedAll: () => [], refreshAll: () => {}, makeElement: () => null };
const mountedItems = { get: (windowId) => drawn.mounted(windowId), values: () => drawn.mountedAll() };
const refreshAll = (...args) => drawn.refreshAll(...args);

// What mount hears of others: their events, through the bridge (setup).
let on = () => () => {};
// For portdrag.js: `on` is set when mount connects.
const listen = (...args) => on(...args);
export function connectEvents(emit, listen) {
  on = listen;
}

const LAYOUT_READERS = ["window:read", "layout:read", "bays:read", "hotkeys:read"];
// (`layout:place` is no reader: it is how an app puts a window of its own on
// screen, and every workflow app has it.)
const SCREEN_READERS = [...LAYOUT_READERS, "apps:read"];

function readsLayout(ctx, wide = false) {
  const wanted = wide ? SCREEN_READERS : LAYOUT_READERS;
  return ctx.item.type === WINDOW_SETTINGS_TYPE || (ctx.def.permissions || []).some((one) => wanted.includes(one));
}

function surfaceKindOf(spec) {
  const def = valueTypeFor(spec) || {};
  if (derivesFrom(spec.type, "boolean")) return "boolean";
  if (derivesFrom(spec.type, "number")) return "number";
  if (derivesFrom(spec.type, "image")) return "image";
  if (derivesFrom(spec.type, "string") || derivesFrom(spec.type, "enum")) return "text";
  return typeof def.port === "string" ? def.port : "";
}

// The ctx an item's body is drawn with when no window shows it.
function headlessCtx(item, def) {
  const element = drawn.makeElement();
  const ctx = {
    windowId: null,
    item,
    def,
    trailKey: "",
    sig: sigOf(item),
    element,
    root: element,
    api: grantApi(def, { windowId: null, itemId: item.id }),
    refresh: () => {},
    refreshAll: () => refreshAll(),
    status: () => {},
    progress: () => {},
    // Nobody to ask: no window shows this.
    confirm: () => Promise.resolve(false),
    prompt: () => Promise.resolve(null),
    property: (key) => bindProperty(item, key, ctx.api),
    get: (key) => bindProperty(item, key, ctx.api).get(),
    set: (key, value) => {
      bindProperty(item, key, ctx.api).set(value);
      refreshAll();
    },
    onChange: (desc, value) => {
      writeOf(desc, value);
      refreshAll();
    },
  };
  return ctx;
}

// What a control's edit does: the property is written, or -- for a control told what to do when it is
// changed (`change`, an action: a value that is only read, such as a field of an element of a read-only
// list) -- the action is run with { value }.
function writeOf(desc, value) {
  if (desc.params && typeof desc.params.change === "function") desc.params.change({ value });
  else desc.property.set(value);
}

function controlSlotNodes(node) {
  const slots = node.params?.slotNodes;
  const views = node.params?.viewNodes;
  return [...(slots?.body || []), ...(slots?.bars || []).flat(), ...(views || []).flatMap((view) => view.layout || [])];
}

function surfaceButtons(nodes, found = new Map()) {
  const add = (node, one, extra = {}) => {
    if (!one || typeof one.run !== "function") return;
    const label = one.label || one.title || "";
    const key = `${node.key}:${one.key}`;
    if (found.has(key)) return;
    found.set(key, {
      key,
      label,
      primary: Boolean(one.primary || extra.primary),
      disabled: Boolean(one.disabled),
      // Where it is drawn: the node it belongs to and its own key there.
      node: node.key,
      tool: one.key,
      run: one.run,
    });
  };
  for (const node of nodes || []) {
    if (!node) continue;
    // A tool that takes the button it was pressed from opens something there
    // (a preset chooser): not a thing to press from somewhere else.
    for (const tool of (node.kind === "section" ? [] : node.tools || [])) if (typeof tool.run === "function" && tool.run.length === 0) add(node, tool);
    if (node.kind === "card" && node.add) add(node, { key: "add", label: node.add.label, run: node.add.run });
    if (node.kind === "control") {
      const params = node.params || {};
      if (node.control === "buttonrow" || node.control === "toolbuttons") for (const button of params.buttons || []) add(node, button);
      const slots = params.slotNodes;
      if (slots) {
        for (const button of [...(slots.lead || []), ...(slots.tools || [])]) add(node, button);
        surfaceButtons([...(slots.body || []), ...(slots.bars || []).flat()], found);
      }
      if (params.emptyAction) add(node, { key: "empty", ...params.emptyAction }, { primary: true });
      // The hooks a control is given by convention: run is its main act, and
      // `runLabel` is what the control calls that button (a generator says
      // "Generate"): the name here is the name on the button.
      if (typeof params.onRun === "function") add(node, { key: "run", label: params.runLabel || params.runTitle || { key: "mu.action.run" }, run: params.onRun }, { primary: true });
      if (typeof params.onClear === "function") add(node, { key: "clear", label: params.clearLabel || { key: "mu.action.clear" }, run: params.onClear });
    }
    if (node.children) surfaceButtons(node.children, found);
  }
  return found;
}

function appSurface(itemId) {
  const item = getItem(itemId);
  const def = item && ITEM_TYPES[item.type];
  if (!def) return null;
  // Drawn where it is shown, when it is: the same ctx its buttons were made with.
  let ctx = null;
  for (const mounted of mountedItems.values()) {
    if (mounted.item.id === itemId) ctx = mounted;
  }
  if (!ctx) ctx = headlessCtx(item, def);
  const extra = typeof def.appSurface === "function" ? def.appSurface(ctx.api, item, ctx) || {} : {};
  const buttons = new Map();
  const inputs = [];
  const outputs = [];
  for (const one of extra.buttons || []) buttons.set(one.key, one);
  if (!extra.exclusive) {
    try {
      for (const [key, one] of surfaceButtons(def.body(ctx.api, item, ctx))) if (!buttons.has(key)) buttons.set(key, one);
    } catch (error) {
      console.warn(`[mullion] the surface of ${item.type} could not be read:`, error);
    }
    // A type that draws several properties as one control says which control
    // is which: `surfaceNodes` (or a function of the item) by property key.
    const nodes = (typeof def.surfaceNodes === "function" ? def.surfaceNodes(item) : def.surfaceNodes) || {};
    for (const [key, spec] of Object.entries(def.properties || {})) {
      if (!spec || spec.link || derivesFrom(spec.type, "ref")) continue;
      const kind = surfaceKindOf(spec);
      if (!kind) continue;
      // A message: whoever shows it says it (render's pickers, permissions' surface).
      const label = spec.label ? { key: spec.label } : key;
      const readable = () => bindProperty(item, key, ctx.api);
      if (!spec.readonly && !spec.read) {
        const { read, write, placed, label: ignored, ...bare } = spec;
        // Drawn as a card of its own, under a heading, rather than as a field
        // in a row of label and control.
        const card = kind === "image" || kind === "list:picture" || ["texteditor", "textarea"].includes(spec.control);
        inputs.push({ key, prop: key, label, kind, spec: bare, wide: card, node: nodes[key], set: (value) => readable().set(value) });
      }
      // What an app holds that is its answer rather than its setting: a
      // value nobody types (read-only, read through), or a type that has a
      // port kind of its own (a picture, tags, a prompt).
      if (spec.readonly || spec.read || typeof (VALUE_TYPES[spec.type] || {}).port === "string") {
        const { read: ignoredRead, write: ignoredWrite, placed: ignoredPlaced, label: ignoredLabel, ...shown } = spec;
        outputs.push({ key, label, kind, spec: shown, node: nodes[key], read: () => readable().get() });
      }
    }
  }
  const merge = (own, more) => [...(more || []), ...own.filter((one) => !(more || []).some((other) => other.key === one.key))];
  return {
    itemId,
    prepare: typeof extra.prepare === "function" ? extra.prepare : null,
    buttons: [...buttons.values()].sort((a, b) => Number(b.primary) - Number(a.primary)),
    inputs: merge(inputs, extra.inputs),
    outputs: merge(outputs, extra.outputs),
  };
}

// Press one of an app's buttons and wait for it, when it has something to
// wait for.
async function pressApp(itemId, key) {
  const surface = appSurface(itemId);
  const button = surface && surface.buttons.find((one) => one.key === key);
  if (!button) throw new Error(`no button ${key} on ${itemId}`);
  return button.run(null);
}

function setAppInput(itemId, key, value, kind) {
  const surface = appSurface(itemId);
  const input = surface && surface.inputs.find((one) => one.key === key);
  if (!input) throw new Error(`no input ${key} on ${itemId}`);
  const result = input.set(value, kind);
  if (result && typeof result.then === "function") {
    return Promise.resolve(result).then((answer) => {
      refreshAll();
      return answer;
    });
  }
  refreshAll();
  return result;
}

function readAppOutput(itemId, key) {
  const surface = appSurface(itemId);
  const output = surface && surface.outputs.find((one) => one.key === key);
  return output ? output.read() : undefined;
}

// What a body was drawn from, as one string: the item's values. A body kept
// across a change of layout is drawn again only if this has changed since it was.
function sigOf(item) {
  return JSON.stringify(item.props);
}

function appIdOfLeaf(leaf) {
  if (!leaf || leaf.type === "group") return "";
  if (leaf.app && appDef(leaf.app)) return leaf.app;
  const framed = appOfWindow(leaf.id);
  if (framed) return framed.id;
  const item = getItem(currentItemId(leaf));
  const def = item && ITEM_TYPES[item.type];
  return isStandalone(def) && !def.partOf && appDef(item.type) ? item.type : "";
}

function inferredAppOf(group) {
  if (!group || group.type !== "group" || group.app || group.id === ROOT_ID) return null;
  const apps = new Set();
  eachLeaf(group, (leaf) => {
    if (isSlotLeaf(leaf)) return;
    apps.add(appIdOfLeaf(leaf));
  });
  if (apps.size !== 1) return null;
  const [only] = [...apps];
  return only ? appDef(only) : null;
}

const runTexts = new Map();

const runListeners = new Set();

const runText = (itemId, service) => runTexts.get(`${itemId}\n${service}`) || "";

const onRunText = (fn) => {
  runListeners.add(fn);
  return () => runListeners.delete(fn);
};

function setRunText(itemId, service, text) {
  const key = `${itemId}\n${service}`;
  if ((runTexts.get(key) || "") === text) return;
  if (text) runTexts.set(key, text);
  else runTexts.delete(key);
  runListeners.forEach((fn) => fn(itemId, service));
}


// explainer(type): what explains an element of that type -- a badge's
// popup text (controls.js) -- registered by whoever knows (registerExplainer,
// e.g. the tag dictionary for prompt.tag).
const EXPLAINERS = new Map();
function registerExplainer(type, fn) {
  EXPLAINERS.set(type, fn);
}
function explainer(type) {
  return EXPLAINERS.get(type) || null;
}

// serviceBlocker(service, item): why an action may not start while a program it
// needs is not there ("" when it may) -- set by whoever watches the programs
// (setServiceBlocker). Nothing sets it in the shell yet; the tests do.
let blockerOf = null;
function setServiceBlocker(fn) {
  blockerOf = typeof fn === "function" ? fn : null;
}
function serviceBlocker(service, item) {
  return (blockerOf && blockerOf(service, item)) || "";
}

export {
  writeOf,
  LAYOUT_READERS,
  SCREEN_READERS,
  readsLayout,
  surfaceKindOf,
  headlessCtx,
  controlSlotNodes,
  surfaceButtons,
  appSurface,
  pressApp,
  setAppInput,
  readAppOutput,
  sigOf,
  appIdOfLeaf,
  inferredAppOf,
  runTexts,
  runListeners,
  runText,
  onRunText,
  setRunText,
  registerExplainer,
  explainer,
  setServiceBlocker,
  serviceBlocker,
  listen,
};

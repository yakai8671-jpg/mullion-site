/* mount: moved out of core.js (docs/wiki/migration.md). */
import { CONTROLS, ITEM_TYPES, ROOT_ID, VALUE_TYPES, appDef, appOfWindow, bindProperty, currentItemId, derivesFrom, eachLeaf, getItem, grantApi, groupOf, isSlotLeaf, isStandalone, valueTypeFor, verbOf } from "./deps.js";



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
    // A button that names a verb and says nothing more is called by the verb's name (a key to translate).
    const verb = verbOf(one.verb);
    const label = one.label || one.title || (verb ? { key: verb.label } : "");
    const key = `${node.key}:${one.key}`;
    if (found.has(key)) {
      if (extra.offer) found.get(key).offer = true;
      return;
    }
    found.set(key, {
      key,
      label,
      primary: Boolean(one.primary || extra.primary),
      // One of what a card offers to be pressed (its make or its delete), drawn now or not.
      offer: Boolean(extra.offer),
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
    if (node.kind === "card" && node.add) add(node, { key: "add", verb: "add", label: node.add.label, title: node.add.title, run: node.add.run });
    // What a card offers besides what it draws (an output card's make and delete, one shown at a time): each by
    // a key of its own, so a chain that picked one presses that one whatever the card shows.
    if (node.kind === "card") for (const one of node.offers || []) add(node, one, { primary: Boolean(one.primary), offer: true });
    if (node.kind === "control") {
      const params = node.params || {};
      if (node.control === "buttonrow" || node.control === "toolbuttons") for (const button of params.buttons || []) add(node, button);
      const slots = params.slotNodes;
      if (slots) {
        for (const button of [...(slots.lead || []), ...(slots.tools || [])]) add(node, button);
        surfaceButtons([...(slots.body || []), ...(slots.bars || []).flat()], found);
      }
      if (params.emptyAction) add(node, { key: "empty", ...params.emptyAction }, { primary: true });
      // The hooks a control is given by convention: run is its main act (the verb run; `runTitle` says what
      // it does), clear empties it.
      if (typeof params.onRun === "function") add(node, { key: "run", verb: "run", title: params.runTitle, run: params.onRun }, { primary: true });
      if (typeof params.onClear === "function") add(node, { key: "clear", verb: "clear", run: params.onClear });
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
        inputs.push({ key, prop: key, label, kind, spec: bare, wide: card, node: nodes[key], set: (value) => readable().set(value), read: () => readable().get() });
      }
      // What an app holds that is its answer rather than its setting: a
      // value nobody types (read-only, read through), or a type that has a
      // port kind of its own (a picture, tags, a prompt).
      if (spec.readonly || spec.read || typeof (VALUE_TYPES[spec.type] || {}).port === "string") {
        const { read: ignoredRead, write: ignoredWrite, placed: ignoredPlaced, label: ignoredLabel, ...shown } = spec;
        outputs.push({ key, label, kind, spec: shown, node: nodes[key], read: () => readable().get() });
      }
    }
    // A card that can make what it holds (an output card with a run) holds what that run makes: its property is an
    // output of the run's button even where the property is a plain, writable one (a list of tags an action
    // writes), which the properties alone cannot tell from a setting. Said once by the card, not by each app.
    try {
      walkNodes(def.body(ctx.api, item, ctx), (node) => {
        const port = node.kind === "card" ? node.port : null;
        if (!port || port.item !== item.id || (Array.isArray(port.path) && port.path.length) || !(node.offers || []).some((one) => one && one.key === "run")) return;
        const spec = def.properties?.[port.key];
        if (!spec) return;
        // Already an output (read-only, say): the card says whose it is.
        const known = outputs.find((one) => one.key === port.key);
        if (known) {
          if (known.node === undefined) known.node = [node.key];
          return;
        }
        const kind = surfaceKindOf(spec) || (spec.type === "list" && spec.each && spec.each.type ? `list:${spec.each.type}` : "");
        if (!kind) return;
        const { read: ignoredRead, write: ignoredWrite, placed: ignoredPlaced, label: ignoredLabel, ...shown } = spec;
        outputs.push({ key: port.key, label: spec.label ? { key: spec.label } : port.key, kind, spec: shown, node: [node.key], read: () => bindProperty(item, port.key, ctx.api).get() });
      });
    } catch (error) {
      console.warn(`[mullion] what the cards of ${item.type} make could not be read:`, error);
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

// ---- blocks: what a chain may run on an app besides pressing and setting ----------------------
// An app offers blocks of its own: its item's actions that say `block` (compile-item), and the
// blocks of the controls its body draws (a control's `blocks`, done by its script), each on the
// property the control shows. A list drawn as a list card adds to itself ("add an element"): the
// shell's own block. Each is { id, from: "item" | "control", label, icon, group, fields, run(args) }.
function walkNodes(nodes, visit) {
  for (const node of nodes || []) {
    if (!node) continue;
    visit(node);
    if (node.kind === "control") {
      const slots = node.params?.slotNodes;
      if (slots) walkNodes([...(slots.body || []), ...(slots.bars || []).flat()], visit);
    }
    if (node.bar) walkNodes(node.bar, visit);
    if (node.children) walkNodes(node.children, visit);
  }
}

function ctxOf(item, def) {
  for (const mounted of mountedItems.values()) if (mounted.item.id === item.id) return mounted;
  return headlessCtx(item, def);
}

// A property's declaration as data: what reads or writes it elsewhere is not handed on.
function targetSpec(spec) {
  const out = {};
  for (const [key, value] of Object.entries(spec || {})) if (typeof value !== "function" && key !== "source") out[key] = value;
  return out;
}

function appBlocks(itemId) {
  const item = getItem(itemId);
  const def = item && ITEM_TYPES[item.type];
  if (!def) return [];
  const found = new Map();
  const itemLabel = def.label ? { key: def.label } : item.type;
  for (const [name, action] of Object.entries(def.actions || {})) {
    if (!action.block || typeof def.runBlock !== "function") continue;
    found.set(`action:${name}`, {
      id: `action:${name}`, from: "item", label: { key: action.block.label }, icon: action.block.icon || "", group: itemLabel,
      fields: action.block.fields || {},
      run: async (args) => {
        const done = await def.runBlock(item, name, args || {});
        if (done && (done.state === "error" || done.state === "blocked")) throw new Error(`${name} did not finish`);
        return done;
      },
    });
  }
  const ctx = ctxOf(item, def);
  let nodes = [];
  try {
    nodes = def.body(ctx.api, item, ctx) || [];
  } catch (error) {
    nodes = [];
  }
  walkNodes(nodes, (node) => {
    // A control bound straight to a property says which by `bind` (its key); one drawn for a field, by its port.
    const port = node.port || node.params?.port || (typeof node.bind === "string" && node.bind ? { item: item.id, key: node.bind } : null);
    // Only a whole property of the app itself: an entry or a field of one has no place to stay put.
    if (!port || port.item !== item.id || (Array.isArray(port.path) && port.path.length)) return;
    const spec = def.properties?.[port.key];
    if (!spec) return;
    const group = spec.label ? { key: spec.label } : port.key;
    const property = () => bindProperty(item, port.key, ctx.api);
    const control = node.kind === "control" ? CONTROLS[node.control] : null;
    for (const [name, block] of Object.entries((control && control.blocks) || {})) {
      if (typeof block.run !== "function") continue;
      const id = `control:${port.key}:${node.control}:${name}`;
      if (found.has(id)) continue;
      found.set(id, {
        id, from: "control", label: { key: block.label }, icon: block.icon || "", group, fields: block.fields || {},
        // What it hands on after it runs (`output`: a property ID of what it added), offered to a chain's Variable Group.
        ...(block.output && block.output.type ? { output: { ...block.output } } : {}),
        // What the block works on, as it is now: the fields that pick in it (a node of a layer) are drawn from it.
        target: { spec: targetSpec(spec), value: property().get(), item: item.id, key: port.key, itemType: item.type },
        // What the block says it did (`report`: a node it added, say) is what the run answers.
        run: async (args) => {
          const said = {};
          const next = await block.run({ value: property().get(), args: args || {}, params: node.params || {}, item, property: property(), report: (more) => Object.assign(said, more || {}) });
          if (next !== undefined) property().set(next);
          // A node it added, as the place it is now: a property ID ({item, key, path}).
          // (`kind`: the kind of its value, said by the block, to name its type where it cannot be followed.)
          if (typeof said.made === "string" && said.made) said.added = { item: item.id, key: port.key, path: [said.made], itemType: item.type, ...(typeof said.kind === "string" && said.kind ? { kind: said.kind } : {}) };
          refreshAll();
          return said;
        },
      });
    }
    if (node.kind === "card" && node.listCard && !node.readonly && !spec.readonly && !spec.read && derivesFrom(spec.type, "list") && spec.each?.type) {
      const id = `list:${port.key}:add`;
      if (found.has(id)) return;
      const each = { ...spec.each };
      found.set(id, {
        id, from: "control", label: { key: "mu.block.listAdd" }, icon: "plus-square", group, fields: { value: { ...each, label: "mu.block.element" } },
        run: async (args) => {
          const held = property().get();
          const vt = valueTypeFor(each) || {};
          const value = args && args.value !== undefined && args.value !== null ? args.value : typeof vt.defaultValue === "function" ? vt.defaultValue(each) : null;
          property().set([...(Array.isArray(held) ? held : []), value]);
          refreshAll();
        },
      });
    }
  });
  return [...found.values()];
}

async function runAppBlock(itemId, id, args) {
  const block = appBlocks(itemId).find((one) => one.id === id);
  if (!block) throw new Error(`no block ${id} on ${itemId}`);
  return block.run(args);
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

// What an app makes -- or, `of` "input", what one of its inputs holds now.
function readAppOutput(itemId, key, of = "output") {
  const surface = appSurface(itemId);
  const output = surface && (of === "input" ? surface.inputs : surface.outputs).find((one) => one.key === key && typeof one.read === "function");
  return output ? output.read() : undefined;
}

// What a body was drawn from, as one string: the item's values. A body kept
// across a change of layout is drawn again only if this has changed since it was.
function sigOf(item) {
  return JSON.stringify(item.props);
}

// The app a window inside `group` is of: its own, or an app frame round it inside the group. One that is
// part of an app round the group is of no app of its own here (the group is a part of that app, not it).
function appIdOfLeaf(leaf, group) {
  if (!leaf || leaf.type === "group") return "";
  if (leaf.app && appDef(leaf.app)) return leaf.app;
  for (let up = groupOf(leaf.id); up && up !== group; up = groupOf(up.id)) if (up.app && appDef(up.app)) return up.app;
  if (appOfWindow(group.id)) return "";
  const item = getItem(currentItemId(leaf));
  const def = item && ITEM_TYPES[item.type];
  return isStandalone(def) && !def.partOf && appDef(item.type) ? item.type : "";
}

function inferredAppOf(group) {
  if (!group || group.type !== "group" || group.app || group.id === ROOT_ID) return null;
  const apps = new Set();
  eachLeaf(group, (leaf) => {
    if (isSlotLeaf(leaf)) return;
    apps.add(appIdOfLeaf(leaf, group));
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
  appBlocks,
  runAppBlock,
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

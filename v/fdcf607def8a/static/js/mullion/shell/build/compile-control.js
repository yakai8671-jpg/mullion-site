import { extendControl } from "./registry.js";
import { slotProblem } from "./spec-type.js";
import { compileActionBindings, compileActionButtons, compileItem, compileViews, resolveValueAdapter, validFeatures } from "./compile-item.js";

const ALIAS_NAMESPACES = {
  textcompose: "compose",
  lists: "list",
};

// `minSize`: the least room the control can be used in, { width, height } in px (either may be
// left out). A window is never made smaller than what its parts need (frames, MIN_PART).
// `maxSize`: the most room it can use; a window whose parts all say so along a side is not made
// larger than they use there (frames, mostSize).
function checkMinSize(minSize, at, field = "minSize") {
  if (minSize === undefined) return;
  const ok = minSize && typeof minSize === "object" && !Array.isArray(minSize) &&
    Object.keys(minSize).every((key) => (key === "width" || key === "height") && Number.isFinite(minSize[key]) && minSize[key] > 0);
  if (!ok) at(field, "must be { width, height } in px (positive numbers, either may be left out)");
}
function checkSizes(data, at) {
  checkMinSize(data.minSize, at);
  checkMinSize(data.maxSize, at, "maxSize");
  for (const key of ["width", "height"]) {
    if (data.minSize?.[key] && data.maxSize?.[key] && data.maxSize[key] < data.minSize[key]) at(`maxSize.${key}`, "must not be less than minSize");
  }
}

// A plugin draws nothing of its own (2026-11-19): what it shows is the shell's canvas, nodes or document.
function checkDom(dom, at) {
  if (dom !== undefined) at("dom", "a plugin's control draws no DOM of its own: extend canvas, nodes or document");
}

// Build against a staging table so items can use the new control immediately,
// without publishing any of it until the whole plugin passes validation.
export function compileControls(manifest, env, problems) {
  const controls = Object.assign(Object.create(null), env.controls);
  const definitions = [];
  const provided = new Set(manifest.provides?.controls || []);
  const ns = ALIAS_NAMESPACES[manifest.id] || manifest.id;
  for (const { file, data } of manifest.declarations?.controls || []) {
    const before = problems.length;
    const at = (path, message) => problems.push(`${file}: ${path}: ${message}`);
    const { id, extends: parent, label, features, slots, views, via, valueType, actions, script, why } = data;
    // The shell's own controls (a core plugin, plugins/core) keep the bare names
    // items have always used: "texteditor", not "core.texteditor".
    const inNamespace = typeof id === "string" && (id.startsWith(`${manifest.id}.`) || id.startsWith(`${ns}.`) || (manifest.core === true && /^[a-z][a-z0-9]*$/.test(id)));
    if (!inNamespace || !provided.has(id) || Object.hasOwn(controls, id)) {
      at("id", "must be a unique control listed in provides.controls under this plugin's namespace");
      continue;
    }
    // A new leaf, not made from another control: it draws itself (`script`,
    // with a reason the shell's controls do not do), and says what it takes as
    // a typed table, so items can place it like any declared control.
    if (parent === undefined) {
      const { params = {}, needs = [], standalone, sampleParams, nestedNodes, widget, dom, requiresParams = [], deferRefresh } = data;
      for (const key of Object.keys(data)) {
        if (!["id", "label", "script", "why", "params", "needs", "standalone", "sampleParams", "nestedNodes", "widget", "dom", "requiresParams", "deferRefresh", "minSize", "maxSize"].includes(key)) at(key, "unknown field of a new leaf control");
      }
      checkDom(dom, at);
      // `requiresParams`: what it cannot draw without. `deferRefresh`: ms a redraw waits while it is typed into.
      if (!Array.isArray(requiresParams) || !requiresParams.every((one) => typeof one === "string")) at("requiresParams", "must be a list of parameter names");
      if (deferRefresh !== undefined && !(Number.isFinite(deferRefresh) && deferRefresh >= 0)) at("deferRefresh", "must be a number of milliseconds");
      checkSizes(data, at);
      // `widget`: it owns its DOM (mount/unmount), so it is drawn even when read-only.
      if (widget !== undefined && typeof widget !== "boolean") at("widget", "must be true or false");
      if (script !== true) at("script", "a control that extends nothing draws itself: script must be true");
      if (typeof why !== "string" || !why.trim()) at("why", "must explain why the control needs its own drawing");
      if (typeof label !== "string" || !label) at("label", "must be a translation key");
      const typed = params && typeof params === "object" && !Array.isArray(params) &&
        Object.values(params).every((one) => one && typeof one === "object" && typeof one.type === "string");
      if (!typed) at("params", "must be a table of { type, ... } by name");
      else {
        // A list says what it is a list of: { "type": "list", "each": { "type": element } }.
        for (const [name, one] of Object.entries(params)) {
          const wrong = one.each === undefined ? "" : slotProblem({ type: one.type, each: one.each }, env.valueTypes);
          if (wrong) at(`params.${name}`, wrong);
        }
      }
      if (!Array.isArray(needs) || !needs.every((one) => typeof one === "string")) at("needs", "must be a list of method names");
      if (standalone !== undefined && typeof standalone !== "boolean") at("standalone", "must be true or false");
      if (nestedNodes !== undefined && typeof nestedNodes !== "boolean") at("nestedNodes", "must be true or false");
      if (sampleParams !== undefined && (!sampleParams || typeof sampleParams !== "object" || Array.isArray(sampleParams))) at("sampleParams", "must be an object");
      if (before !== problems.length) continue;
      // `nestedNodes`: the control draws nodes inside itself, so the shell hands it `desc.renderNodes`.
      const def = { label, why, params, needs, ...(standalone ? { standalone: true } : {}), ...(nestedNodes ? { nestedNodes: true } : {}), ...(widget ? { widget: true } : {}), ...(sampleParams ? { sampleParams } : {}) };
      if (requiresParams.length) def.requiresParams = requiresParams;
      if (deferRefresh !== undefined) def.deferRefresh = deferRefresh;
      if (data.minSize) def.minSize = { ...data.minSize };
      if (data.maxSize) def.maxSize = { ...data.maxSize };
      controls[id] = { requiresParams: [], ...def, name: id };
      definitions.push({ id, def, script, file });
      continue;
    }
    const base = typeof parent === "string" ? controls[parent] : undefined;
    if (!base || Array.isArray(base.params)) {
      at("extends", "must name a registered or earlier declared control with typed parameters");
      continue;
    }
    // A drawing on the shell's canvas (`extends: "canvas"`) says what it is placed with, as a new leaf does; its
    // script supplies `canvases` hooks (attach, draw, pointer, detach), never DOM.
    const onCanvas = parent === "canvas" || (base.ancestors || []).includes("canvas");
    // A body of the shell's nodes (`extends: "nodes"`): its script's `nodes` hook answers what is drawn, as
    // NODES, and the shell draws them -- the plugin touches no element.
    const onNodes = parent === "nodes" || (base.ancestors || []).includes("nodes");
    // A document (`extends: "document"`): its script's `documents` hooks answer the markup, the shell shows it.
    const onDocument = parent === "document" || (base.ancestors || []).includes("document");
    // A text card with marks (`extends: "texteditor"` and a script's `textmarks`) may take parameters of its own.
    const onText = script === true && (parent === "texteditor" || (base.ancestors || []).includes("texteditor"));
    const canvasKeys = onCanvas || onNodes || onDocument ? ["params", "sampleParams", "standalone", "needs"] : onText ? ["params", "needs", "standalone"] : [];
    for (const key of Object.keys(data)) if (![...canvasKeys, "id", "extends", "label", "features", "slots", "views", "via", "valueType", "actions", "script", "why", "dom", "minSize", "maxSize"].includes(key)) at(key, "unknown control field");
    if ((onCanvas || onNodes || onDocument || onText) && data.params !== undefined && (!data.params || typeof data.params !== "object" || Array.isArray(data.params))) at("params", "must be an object of typed parameters");
    checkDom(data.dom, at);
    checkSizes(data, at);
    if (script !== undefined && script !== true) at("script", "must be true when supplying a drawing implementation");
    if (script && (typeof why !== "string" || !why.trim())) at("why", "must explain why the control needs its own drawing");
    if (why !== undefined && typeof why !== "string") at("why", "must be a string");
    if (label !== undefined && (typeof label !== "string" || !label)) at("label", "must be a translation key");
    if (features !== undefined && (!base.textcard?.features || !validFeatures(features, base.textcard.features))) {
      at("features", "must list supported text card features without duplicates");
    }
    const declarationSlots = { ...base.declarationSlots };
    const declarationAdapter = via === undefined ? base.declarationAdapter : resolveValueAdapter(via, base, env, "via", at);
    const actionValueType = valueType ?? base.declarationActionValueType ?? declarationAdapter?.to;
    if (valueType !== undefined && (typeof valueType !== "string" || !Object.hasOwn(env.valueTypes, valueType))) {
      at("valueType", "must name a registered value type");
    }
    if (base.declarationActionValueType && actionValueType !== base.declarationActionValueType) {
      at("valueType", "must preserve the base control's action value type");
    }
    const targets = Object.create(null);
    if (actionValueType) targets.value = { type: actionValueType };
    for (const [key, spec] of Object.entries(base.params || {})) {
      if (key !== "value" && Object.hasOwn(env.valueTypes, spec.type)) {
        targets[key] = { type: spec.type, ...(spec.each ? { each: spec.each } : {}), readonly: spec.bind !== "readwrite" };
      }
    }
    const ownActions = compileActionBindings(actions, targets, manifest.permissions || [], env, at);
    for (const name of Object.keys(ownActions)) {
      if (Object.hasOwn(base.declarationActions || {}, name)) at(`actions.${name}`, "cannot replace an inherited control action");
    }
    const declarationActions = Object.assign(Object.create(null), base.declarationActions, ownActions);
    const declarationActionTools = { ...base.declarationActionTools };
    const toolEnv = {
      t: env.t,
      runAction: (scope, name, payload) => scope.run(name, payload),
      cancelAction: (scope, name) => scope.cancel(name),
      actionStatus: (scope, name) => scope.status(name),
    };
    const compileSlot = (layout, path) => {
      if (!Array.isArray(layout)) {
        at(path, "must be a list of nodes");
        return () => [];
      }
      // Reusable slots are self-contained. Item bindings and actions can be
      // supplied when the control is placed in an item's layout.
      const compiled = compileItem({ id, label: label || id, layout }, { ...env, controls, nestedLayout: true });
      for (const error of compiled.problems) at(path, error);
      return (item, api) => compiled.def.body(api, item);
    };
    if (slots !== undefined) {
      if (!slots || typeof slots !== "object" || Array.isArray(slots)) at("slots", "must be an object");
      else for (const [name, layout] of Object.entries(slots)) {
        const path = `slots.${name}`;
        if (!base.declarationSlotNames?.includes(name)) at(path, `is not a slot of ${parent}`);
        else if (name === "lead" || name === "tools") {
          const buttons = compileActionButtons(layout, path, declarationActions, at, toolEnv, {
            header: true, primary: name === "lead",
            anchors: name === "tools" ? base.declarationToolAnchors : undefined,
          });
          if (name === "lead" && buttons.length > 1) at(path, "a card has at most one primary button");
          declarationActionTools[name] = buttons;
        }
        else if (name === "bars") {
          if (!Array.isArray(layout)) at(path, "must be a list of rows");
          else {
            const rows = layout.map((row, index) => compileSlot(row, `${path}[${index}]`));
            declarationSlots.bars = (item, api) => rows.map((build) => build(item, api));
          }
        } else declarationSlots.body = compileSlot(layout, path);
      }
    }
    const declarationViews = views === undefined ? base.declarationViews : compileViews(views, "views", base, at, compileSlot);
    if (before !== problems.length) continue;
    const def = {
      extends: parent,
      why: why || `Declares a reusable configuration of ${parent}.`,
      ...(label ? { label } : {}),
      ...(features !== undefined ? { textcard: { ...base.textcard, defaultFeatures: features } } : {}),
      declarationSlots,
      declarationViews,
      declarationAdapter,
      declarationActions,
      declarationActionTools,
      declarationActionValueType: actionValueType,
      ...(onNodes ? { onNodes: true } : {}),
      ...(onDocument ? { onDocument: true } : {}),
      ...(onText ? { onText: true, ...(data.params ? { params: data.params } : {}), ...(data.needs ? { needs: data.needs } : {}), ...(data.standalone ? { standalone: true } : {}) } : {}),
      ...(onCanvas || onNodes || onDocument ? { ...(onCanvas ? { onCanvas: true } : {}), ...(data.params ? { params: data.params } : {}), ...(data.needs ? { needs: data.needs } : {}), ...(data.sampleParams ? { sampleParams: data.sampleParams } : {}), ...(data.standalone ? { standalone: true } : {}) } : {}),
      // Its own least size, else the one it is made from.
      ...(data.minSize ? { minSize: { ...data.minSize } } : base.minSize ? { minSize: { ...base.minSize } } : {}),
      ...(data.maxSize ? { maxSize: { ...data.maxSize } } : base.maxSize ? { maxSize: { ...base.maxSize } } : {}),
    };
    controls[id] = extendControl(id, def, base);
    definitions.push({ id, def, script, file });
  }
  const ids = new Set(definitions.map((one) => one.id));
  for (const id of provided) if (!ids.has(id)) problems.push(`provides.controls: "${id}" has no valid declaration`);
  return { controls, definitions };
}

export function loadControlScripts(definitions, modules, surface, problems) {
  const expected = new Map(definitions.filter((one) => one.script).map((one) => [one.id, one]));
  const loaded = new Set();
  // `cardName(desc)`: the name a card drawn by it is headed with ("" for none).
  // `accessory(desc, row)`: what it puts beside a property row's label (the preset control's chooser).
  const hooks = new Set(["render", "update", "mount", "unmount", "cardName", "accessory"]);
  const canvasHooks = new Set(["attach", "draw", "pointer", "key", "detach", "lost"]);
  const api = { core: surface.core, controls: surface.controls, valueTypes: surface.valueTypes, describe: surface.describe, card: surface.card };
  for (const { file, module } of modules) {
    // Drawings on the shell's canvas: hooks, not a factory -- the shell owns the element.
    for (const [id, drawing] of Object.entries(module.canvases || {})) {
      const declaration = expected.get(id);
      if (!declaration || !declaration.def.onCanvas || loaded.has(id) || !drawing || typeof drawing !== "object" ||
          !Object.entries(drawing).every(([key, fn]) => canvasHooks.has(key) && typeof fn === "function") || typeof drawing.draw !== "function") {
        problems.push(`${file}: ${id}: expected canvas hooks (attach, draw, pointer, detach; draw at least) for a control that extends canvas`);
        continue;
      }
      loaded.add(id);
      declaration.def.canvas = drawing;
    }
    // Marks in a text card: a factory (api) => hooks (textmarks.js says which).
    for (const [id, factory] of Object.entries(module.textmarks || {})) {
      const declaration = expected.get(id);
      let hooks = null;
      try {
        hooks = declaration && declaration.def.onText && !loaded.has(id) && typeof factory === "function" ? factory(api) : null;
      } catch (error) {
        problems.push(`${file}: ${id}: ${error?.message || String(error)}`);
        continue;
      }
      if (!hooks || typeof hooks.display !== "function" || typeof hooks.store !== "function" || typeof hooks.marks !== "function") {
        problems.push(`${file}: ${id}: expected textmarks hooks (display, store, marks) for a control that extends texteditor`);
        continue;
      }
      loaded.add(id);
      declaration.def.textmarks = hooks;
    }
    // Bodies of the shell's nodes: a factory (api) => (desc) => nodes.
    for (const [id, factory] of Object.entries(module.nodes || {})) {
      const declaration = expected.get(id);
      if (!declaration || !declaration.def.onNodes || loaded.has(id) || typeof factory !== "function") {
        problems.push(`${file}: ${id}: expected one nodes factory for a control that extends nodes`);
        continue;
      }
      let answer;
      try {
        answer = factory(api);
      } catch (error) {
        problems.push(`${file}: ${id}: ${error?.message || String(error)}`);
        continue;
      }
      if (typeof answer !== "function") {
        problems.push(`${file}: ${id}: a nodes factory answers (desc) => nodes`);
        continue;
      }
      loaded.add(id);
      declaration.def.nodes = answer;
    }
    // Documents: a factory (api) => hooks (view at least; open, peek, pick).
    for (const [id, factory] of Object.entries(module.documents || {})) {
      const declaration = expected.get(id);
      let hooks = null;
      try {
        hooks = declaration && declaration.def.onDocument && !loaded.has(id) && typeof factory === "function" ? factory(api) : null;
      } catch (error) {
        problems.push(`${file}: ${id}: ${error?.message || String(error)}`);
        continue;
      }
      if (!hooks || typeof hooks.view !== "function" || !Object.entries(hooks).every(([key, fn]) => ["view", "open", "peek", "pick", "watch"].includes(key) && typeof fn === "function")) {
        problems.push(`${file}: ${id}: expected document hooks (view; open, peek, pick, watch) for a control that extends document`);
        continue;
      }
      loaded.add(id);
      declaration.def.document = hooks;
    }
    if (module.controls === undefined) continue;
    if (!module.controls || typeof module.controls !== "object" || Array.isArray(module.controls)) {
      problems.push(`${file}: controls must be an object of drawing factories`);
      continue;
    }
    for (const [id, factory] of Object.entries(module.controls)) {
      const declaration = expected.get(id);
      if (!declaration || declaration.def.onCanvas || declaration.def.onNodes || declaration.def.onDocument || declaration.def.textmarks || loaded.has(id) || typeof factory !== "function") {
        problems.push(`${file}: ${id}: expected one drawing factory for a control declared with script: true`);
        continue;
      }
      loaded.add(id);
      let drawing;
      try {
        drawing = factory(api);
      } catch (error) {
        problems.push(`${file}: ${id}: ${error?.message || String(error)}`);
        continue;
      }
      const render = typeof drawing?.render === "function";
      const mount = typeof drawing?.mount === "function";
      if (!drawing || typeof drawing !== "object" || Array.isArray(drawing) || render === mount || (drawing.unmount && !mount) ||
          !Object.entries(drawing || {}).every(([key, fn]) => hooks.has(key) && typeof fn === "function")) {
        problems.push(`${file}: ${id}: expected rendering or mounting hooks only`);
        continue;
      }
      Object.assign(declaration.def, drawing);
    }
  }
  for (const [id, { file }] of expected) {
    if (!loaded.has(id)) problems.push(`${file}: ${id}: control has no drawing factory`);
  }
}

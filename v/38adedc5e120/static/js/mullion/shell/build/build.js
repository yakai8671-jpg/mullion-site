/* Mullion -- a declarative plugin, built and registered.
 *
 * A plugin whose manifest says `"api": 1` has no entry module: the server reads
 * its files (items, apps, translations; JSONC) and hands them over with the
 * manifest (`declarations`, see backend/handlers/plugins_api.py). Here they are
 * checked and compiled (compile-item.js), and registered through the same
 * surface a plugin written in code is given (surfaceFor in plugins.js), so the
 * manifest binds them just as it binds code: only what `provides` lists, only
 * the permissions it declares.
 *
 * Every problem in every file is collected first, with the file and where in
 * it; one is enough for the plugin not to load (the shell reports it as it
 * reports a plugin whose code throws).
 *
 * Action declarations and their item bindings are checked before importing
 * action scripts. Registration happens only after both pass.
 */

import { compileApp } from "./compile-app.js";
import { compileItem } from "./compile-item.js";
import { LIST_IN_LIST, listInList } from "./spec-type.js";
import { prepareActions } from "./action-registry.js";
import { compileControls, loadControlScripts } from "./compile-control.js";
import { compileTypePreviews, compileTypes, loadTypeScripts } from "./compile-type.js";
import { ACTIONS, ITEM_TYPES, SOURCES, ITEM_FACTORIES, bindElementById, bindEntryValue, keptOf, bindProperty, bindSpec, defaultFor, describe, describeProperty, elementId, paramNames, VALUE_ADAPTERS } from "./registry.js";

export const API_VERSIONS = [1];

// What a screen may give (`export const screens`): its body, and what it does
// when a window opens and closes it, when the item goes, what it says of itself
// in Window Settings, and what a chain may press, set and read of it.
const SCREEN_HOOKS = ["body", "mount", "unmount", "destroy", "facts", "appSurface"];

// `env`: { controls, valueTypes, NODES, t } -- the registry's tables and the
// node helpers, handed in rather than imported, as compile-item.js wants.
export async function buildPlugin(manifest, surface, env) {
  env = {
    actions: ACTIONS,
    ...env,
    manifest,
    itemTypes: surface.types,
    valueAdapters: VALUE_ADAPTERS,
    bindProperty,
    bindSpec,
    defaultFor,
    describe,
    bindElementById,
    bindEntryValue,
    keptOf,
    describeProperty,
    elementId,
    paramNames,
    portConvert: env.portConvert ?? surface?.core?.portConvert,
    canConvertPort: env.canConvertPort ?? surface?.core?.canConvertPort,
    hotkeyActions: env.hotkeyActions ?? surface?.core?.hotkeyActions,
    sourceValue: env.sourceValue ?? surface?.core?.sourceValue,
    openValuePicker: env.openValuePicker ?? surface?.core?.openValuePicker,
    // Values the plugin's scripts make (`export const derived`), filled once they are imported.
    derivedScripts: new Map(),
    // What items draw their whole body with (`export const screens`), filled once they are imported.
    screenScripts: new Map(),
  };
  const declarations = manifest.declarations || {};
  const problems = [];
  const { valueTypes, definitions: typeDefinitions } = compileTypes(manifest, env, problems);
  const { registered, actions, load } = prepareActions(manifest, { ...env, valueTypes }, problems);
  const { controls, definitions } = compileControls(manifest, { ...env, valueTypes, actions }, problems);
  compileTypePreviews(typeDefinitions, valueTypes, controls, env, problems);
  if (problems.length) throw new Error(problems.join("\n"));

  const items = [];
  // Derived items with hooks are built once the scripts are imported -- and the
  // scripts only after every item declaration is checked (below).
  const deferred = [];
  const modules = [];
  const importModule = async (file) => {
    const module = await env.importScript(file);
    if (module.initialize !== undefined) {
      if (typeof module.initialize !== "function") throw new Error(`${file}: initialize must be a function`);
      await module.initialize({ core: surface.core, controls: surface.controls, valueTypes: surface.valueTypes, types: surface.types, describe: surface.describe, describeProperty: surface.describeProperty, grouping: surface.grouping, card: surface.card, registerPermission: surface.registerPermission, backend: surface.backend, granted: surface.granted });
    }
    return { file, module };
  };
  const assets = new Map((declarations.assets || []).map(({ file, data }) => [file, data]));
  const declared = new Set();
  const provided = new Set(manifest.provides?.itemTypes || []);
  const accept = (file, result) => {
    for (const one of result.problems) problems.push(`${file}: ${one}`);
    if (result.def?.permissions.some((permission) => !manifest.permissions?.includes(permission))) {
      problems.push(`${file}: permissions: item asks for a permission missing from its manifest`);
    }
    if (result.def) items.push(result);
  };
  // What an item's control needs of a type this plugin declares, asked once its scripts gave the type its methods.
  const laterNeeds = [];
  const ownTypes = new Set((declarations.types || []).map(({ data }) => data?.id).filter(Boolean));
  for (const { file, data } of declarations.items || []) {
    const name = data?.id;
    if (!provided.has(name) || declared.has(name)) problems.push(`${file}: id: expected a unique item in provides.itemTypes`);
    declared.add(name);
    if (Object.hasOwn(data, "extends") && Object.hasOwn(data, "hooks")) {
      deferred.push({ file, data });
      continue;
    }
    if (Object.hasOwn(data, "extends")) {
      accept(file, compileDerivedItem(data, manifest, surface, assets));
      continue;
    }
    // An item with slots (`{ "slot": name }` in its layout) is kept as declared, to be built again with what
    // other plugins put in them; built now, its slots are empty.
    const slots = slotsOf(data.layout);
    const itemEnv = { ...env, valueTypes, controls, actions, laterNeeds, ownTypes };
    if (slots.size) SLOT_OWNERS.set(name, { decl: structuredClone(data), env: itemEnv, manifest, slots, fills: [] });
    accept(file, compileItem(slots.size ? withFills(data, []) : data, itemEnv));
  }
  for (const name of provided) if (!declared.has(name)) problems.push(`provides.itemTypes: "${name}" has no declaration`);
  if (deferred.length) {
    if (problems.length) throw new Error(problems.join("\n"));
    for (const file of declarations.scripts || []) modules.push(await importModule(file));
    for (const { file, data } of deferred) accept(file, compileDerivedItem(data, manifest, surface, assets, modules));
  } else {
    // The scripts come before the apps either way: an app's links are checked
    // against the conversions the plugin's own `initialize` registers.
    if (problems.length) throw new Error(problems.join("\n"));
    for (const file of declarations.scripts || []) modules.push(await importModule(file));
  }
  const apps = [];
  const declaredApps = new Map();
  for (const { data } of declarations.apps || []) {
    if (data && typeof data.type === "string" && declared.has(data.type)) {
      declaredApps.set(data.type, data.type);
    }
  }
  const seenAppTypes = new Set();
  for (const { file, data } of declarations.apps || []) {
    const result = compileApp(data, { items, declared, declaredApps, valueTypes, env });
    for (const one of result.problems) problems.push(`${file}: ${one}`);
    if (result.type && seenAppTypes.has(result.type)) {
      problems.push(`${file}: type: duplicate app declaration for "${result.type}"`);
    }
    if (result.type) seenAppTypes.add(result.type);
    if (result.app) apps.push({ type: result.type, app: result.app });
  }
  if (problems.length) throw new Error(problems.join("\n"));
  load(modules);
  // The values items read from the scripts: each declared one exported once, nothing exported unread.
  // A name ending in "!" is a value declared writable: its export must be { read, write }.
  const writableNames = new Set(items.flatMap((one) => one.derivedScripts || []).filter((one) => one.endsWith("!")).map((one) => one.slice(0, -1)));
  const wanted = new Set(items.flatMap((one) => one.derivedScripts || []).map((one) => one.replace(/!$/, "")));
  for (const { file, module } of modules) {
    if (module.derived === undefined) continue;
    if (!module.derived || typeof module.derived !== "object" || Array.isArray(module.derived)) {
      problems.push(`${file}: derived must be an object of functions`);
      continue;
    }
    for (const [name, fn] of Object.entries(module.derived)) {
      const shaped = writableNames.has(name)
        ? fn && typeof fn.read === "function" && typeof fn.write === "function"
        : typeof fn === "function" || (fn && typeof fn.read === "function" && fn.write === undefined);
      if (!shaped || env.derivedScripts.has(name) || !wanted.has(name)) {
        problems.push(`${file}: derived.${name}: expected one function for a value an item declares`);
      } else env.derivedScripts.set(name, fn);
    }
  }
  for (const name of wanted) if (!env.derivedScripts.has(name)) problems.push(`derived: "${name}" is not exported by the plugin's scripts`);
  // The screens items name: each exported once as a factory that returns `{ body(screen) -> nodes, mount?(screen) }`.
  const wantedScreens = new Set(items.flatMap((one) => [one.screenScript, one.editScreen]).filter(Boolean));
  const screenApi = { core: surface.core, controls: surface.controls, valueTypes: surface.valueTypes, describe: surface.describe, card: surface.card };
  for (const { file, module } of modules) {
    if (module.screens === undefined) continue;
    if (!module.screens || typeof module.screens !== "object" || Array.isArray(module.screens)) {
      problems.push(`${file}: screens must be an object of factories`);
      continue;
    }
    for (const [name, factory] of Object.entries(module.screens)) {
      if (!wantedScreens.has(name) || env.screenScripts.has(name) || typeof factory !== "function") {
        problems.push(`${file}: screens.${name}: expected one factory for a screen an item names`);
        continue;
      }
      let drawing;
      try {
        drawing = factory(screenApi);
      } catch (error) {
        problems.push(`${file}: screens.${name}: ${error?.message || String(error)}`);
        continue;
      }
      if (!drawing || typeof drawing.body !== "function" || Object.entries(drawing).some(([key, fn]) => !SCREEN_HOOKS.includes(key) || typeof fn !== "function")) {
        problems.push(`${file}: screens.${name}: expected { body, ${SCREEN_HOOKS.slice(1).map((one) => `${one}?`).join(", ")} } only`);
        continue;
      }
      env.screenScripts.set(name, drawing);
    }
  }
  for (const name of wantedScreens) if (!env.screenScripts.has(name)) problems.push(`screen: "${name}" is not exported by the plugin's scripts`);
  // An item drawn by a screen has the screen's hooks, and only those the screen gives.
  for (const one of items) {
    const drawing = one.screenScript && env.screenScripts.get(one.screenScript);
    if (!drawing) continue;
    for (const hook of SCREEN_HOOKS.slice(1)) if (!drawing[hook] && one.def[hook]?.fromScreen) delete one.def[hook];
  }
  loadTypeScripts(typeDefinitions, modules, surface, problems);
  for (const one of laterNeeds) {
    const missing = one.needs.find((method) => typeof valueTypes[one.type]?.methods?.[method] !== "function");
    if (missing) problems.push(`${one.path}: element value type ${one.type} does not support ${missing}`);
  }
  loadControlScripts(definitions, modules, surface, problems);

  const providedFactories = new Set(manifest.provides?.itemFactories || []);
  const declaredFactories = new Map();
  for (const { file, module } of modules) {
    if (module.itemFactories === undefined) continue;
    if (!module.itemFactories || typeof module.itemFactories !== "object" || Array.isArray(module.itemFactories)) {
      problems.push(`${file}: itemFactories must be an object of builder functions`);
      continue;
    }
    for (const [name, build] of Object.entries(module.itemFactories)) {
      if (!providedFactories.has(name) || declaredFactories.has(name)) {
        problems.push(`${file}: itemFactories.${name}: expected a unique factory in provides.itemFactories`);
      } else if (typeof build !== "function") {
        problems.push(`${file}: itemFactories.${name}: expected a builder function`);
      } else {
        declaredFactories.set(name, build);
      }
    }
  }
  for (const name of providedFactories) {
    if (!declaredFactories.has(name)) problems.push(`provides.itemFactories: "${name}" is not exported by the plugin's scripts`);
  }
  const providedLive = new Set(manifest.provides?.liveProviders || []);
  const declaredLive = new Map();
  for (const { file, module } of modules) {
    if (module.liveProviders === undefined) continue;
    if (!module.liveProviders || typeof module.liveProviders !== "object" || Array.isArray(module.liveProviders)) {
      problems.push(`${file}: liveProviders must be an object of provider functions`);
      continue;
    }
    for (const [name, build] of Object.entries(module.liveProviders)) {
      if (!providedLive.has(name) || declaredLive.has(name) || typeof build !== "function")
        problems.push(`${file}: liveProviders.${name}: expected a unique provider function in provides.liveProviders`);
      else declaredLive.set(name, build);
    }
  }
  for (const name of providedLive) if (!declaredLive.has(name)) problems.push(`provides.liveProviders: "${name}" is not exported by the plugin's scripts`);
  const sources = compileSources(manifest, modules, valueTypes, problems);
  const points = compilePoints(manifest, valueTypes, problems);
  const contributed = compileContributions(manifest, points, valueTypes, problems);
  for (const [name, def] of points) sources.set(name, def);
  // A property that names a source (`source`): a source this plugin declares or one already registered,
  // giving the type the property holds.
  for (const { file, data } of declarations.items || []) {
    for (const [key, spec] of Object.entries(data && typeof data.properties === "object" && data.properties ? data.properties : {})) {
      if (!spec || typeof spec.source !== "string" || !spec.source) continue;
      const def = sources.get(spec.source) || SOURCES[spec.source];
      const at = `${file}: properties.${key}.source`;
      if (!def) problems.push(`${at}: "${spec.source}" is not a known source`);
      else if (def.type !== spec.type || (def.each?.type || "") !== (spec.each?.type || "")) {
        problems.push(`${at}: source "${spec.source}" gives ${def.type}${def.each ? `<${def.each.type}>` : ""}, not the ${spec.type}${spec.each ? `<${spec.each.type}>` : ""} the property holds`);
      }
    }
  }

  if (problems.length) throw new Error(problems.join("\n"));

  if (declarations.translations) surface.registerTranslations(declarations.translations.data);
  // Skins: a name and a label; the look is a [data-skin] block in the plugin's styles.
  for (const { id, label } of manifest.skins || []) surface.registerSkin(id, { label });
  for (const { id, def } of typeDefinitions) surface.registerValueType(id, def);
  for (const [id, def] of registered) surface.registerAction?.(id, def);
  for (const { id, def } of definitions) surface.registerControl(id, def);
  for (const [name, build] of declaredFactories) surface.registerItemFactory?.(name, build);
  for (const [name, build] of declaredLive) surface.registerLiveProvider(name, build);
  for (const { name, def } of items) surface.registerItemType(name, def);
  for (const [name, def] of sources) {
    if (points.has(name)) (surface.registerPoint || surface.registerSource)?.(name, def);
    else surface.registerSource?.(name, def);
  }
  for (const { point, entries } of contributed) POINT_ENTRIES.get(point)?.push(...entries);
  fillSlots(manifest, surface);
  for (const { type, app } of apps) surface.registerApp(type, app);
  for (const { file, module } of modules) {
    if (module.afterRegister !== undefined) {
      if (typeof module.afterRegister !== "function") throw new Error(`${file}: afterRegister must be a function`);
      await module.afterRegister();
    }
  }
}

// Extension points (`points/*.json`, docs/plugin-guide.md 9.6): a catalog an item offers and
// other plugins add entries to -- { id, label?, each: { type } }, the type a record type; each entry is
// contributed under a name (`id`, beside its fields). The point is a source (type data) whose value is every
// entry contributed so far, in the order the plugins loaded, each with `value` (its name) and `label` (translated) for a
// select's choices. A plugin that goes takes its entries with it, as nothing else keeps them.
export const POINT_ENTRIES = new Map();
const POINT_KEYS = new Set(["id", "label", "each"]);
function compilePoints(manifest, valueTypes, problems) {
  const out = new Map();
  const provided = new Set(manifest.provides?.points || []);
  for (const { file, data } of manifest.declarations?.points || []) {
    const at = (path, message) => problems.push(`${file}: ${path}: ${message}`);
    const { id, label, each } = data;
    for (const key of Object.keys(data)) if (!POINT_KEYS.has(key)) at(key, "unknown point field");
    if (typeof id !== "string" || !id.startsWith(`${manifest.id}.`) || !provided.has(id) || out.has(id)) {
      at("id", "must be a unique point listed in provides.points under this plugin's namespace");
      continue;
    }
    if (label !== undefined && (typeof label !== "string" || !label)) at("label", "must be a translation key");
    const type = each && typeof each === "object" ? valueTypes[each.type] : null;
    if (!type || !type.fields) {
      at("each", "must be { type } of a known record type");
      continue;
    }
    POINT_ENTRIES.set(id, []);
    // An entry is named by the `id` it is contributed under (beside its type's fields).
    out.set(id, {
      label, type: "data", point: true, owner: manifest.id, entries: each.type, permissions: [], refreshMs: 0,
      read: (_api, { t } = {}) => (POINT_ENTRIES.get(id) || []).map((entry) => ({
        ...entry, value: entry.id, label: typeof t === "function" && entry.label ? t(entry.label) : entry.label || entry.id,
      })),
    });
  }
  for (const name of provided) if (!out.has(name)) problems.push(`provides.points: "${name}" has no declaration in points`);
  return out;
}

// What a plugin adds to a point (`contributes: [{ point, file }]`, each file a list of entries of
// the point's type). A point of another plugin needs that plugin in `requires`, so it is built
// first; an entry's name is put in the contributing plugin's namespace, so two plugins never
// give the same one (the point's own plugin keeps its entries as written).
function compileContributions(manifest, points, valueTypes, problems) {
  const out = [];
  for (const { point, file, data } of manifest.declarations?.contributes || []) {
    const at = (message) => problems.push(`${file}: ${message}`);
    if (point.includes("#")) continue; // a slot (fillSlots)
    const own = points.get(point);
    const def = own || (SOURCES[point]?.point ? SOURCES[point] : null);
    if (!def) {
      at(`"${point}" is not a known extension point`);
      continue;
    }
    if (!own && !(manifest.requires || []).includes(def.owner)) {
      at(`contributing to "${point}" needs "${def.owner}" in requires`);
      continue;
    }
    const type = valueTypes[def.entries];
    const known = new Set(["id", ...Object.keys(type.fields)]);
    const seen = new Set((POINT_ENTRIES.get(point) || []).map((entry) => entry.id));
    const entries = [];
    data.forEach((entry, index) => {
      const where = `[${index}]`;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return at(`${where}: must be an object of ${def.entries}`);
      const unknown = Object.keys(entry).filter((key) => !known.has(key));
      if (unknown.length) return at(`${where}: ${unknown.join(", ")} not fields of ${def.entries}`);
      if (typeof entry.id !== "string" || !entry.id || entry.id.includes(".")) return at(`${where}.id: must be a name without dots`);
      const name = own ? entry.id : `${manifest.id}.${entry.id}`;
      if (seen.has(name)) return at(`${where}.id: "${name}" is given twice`);
      seen.add(name);
      const { id: _given, ...fields } = entry;
      const value = { id: name, ...(typeof type.coerce === "function" ? type.coerce(fields) : fields) };
      entries.push(value);
    });
    out.push({ point, entries });
  }
  return out;
}

// Slots (docs/plugin-guide.md 9.7): an item puts `{ "slot": name, "gives"?: [its properties] }` in its
// layout; another plugin contributes `{ properties?, actions?, layout }` to "<item type>#<name>". The
// contribution's properties and action bindings are put in the item under the contributor's namespace
// (`<plugin>_<key>`), its layout goes where the slot is, and the item type is built again from its
// declaration with every fill so far. A fill binds only its own properties; the item's own values reach
// it only as inputs of its actions, and only those the slot gives. Its actions run with their own
// permissions; the item's API is not widened.
const SLOT_OWNERS = new Map();
const FILL_KEYS = new Set(["properties", "actions", "layout"]);
function slotsOf(layout, out = new Map()) {
  if (Array.isArray(layout)) for (const one of layout) slotsOf(one, out);
  else if (layout && typeof layout === "object") {
    if (typeof layout.slot === "string" && !("control" in layout)) out.set(layout.slot, layout);
    else for (const value of Object.values(layout)) if (value && typeof value === "object") slotsOf(value, out);
  }
  return out;
}
// The declaration with each slot node replaced by the layouts put in it (nothing when none).
function withFills(decl, fills) {
  const walk = (value) => {
    if (Array.isArray(value)) {
      return value.flatMap((one) => (one && typeof one === "object" && typeof one.slot === "string" && !("control" in one)
        ? fills.filter((fill) => fill.slot === one.slot).flatMap((fill) => structuredClone(fill.layout))
        : [walk(one)]));
    }
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, walk(one)]));
    return value;
  };
  return {
    ...structuredClone(decl),
    properties: { ...structuredClone(decl.properties || {}), ...Object.assign({}, ...fills.map((fill) => fill.properties)) },
    actions: { ...structuredClone(decl.actions || {}), ...Object.assign({}, ...fills.map((fill) => fill.actions)) },
    layout: walk(decl.layout),
  };
}
// One contribution to a slot, put in the contributor's namespace.
function fillOf(manifest, owner, slot, file, data, problems) {
  const at = (message) => problems.push(`${file}: ${message}`);
  if (!data || typeof data !== "object" || Array.isArray(data)) return at("a slot takes { properties?, actions?, layout }"), null;
  const unknown = Object.keys(data).filter((key) => !FILL_KEYS.has(key));
  if (unknown.length) return at(`${unknown.join(", ")}: not a field of a slot's contribution`), null;
  if (!Array.isArray(data.layout) || !data.layout.length) return at("layout: must be a nonempty list"), null;
  const ns = (key) => `${manifest.id}_${key}`;
  const props = new Set(Object.keys(data.properties || {}));
  const acts = new Set(Object.keys(data.actions || {}));
  const gives = new Set(Array.isArray(slot.gives) ? slot.gives : []);
  const before = problems.length;
  const rename = (value, where) => {
    if (Array.isArray(value)) return value.map((one, index) => rename(one, `${where}[${index}]`));
    if (value && typeof value === "object") {
      const out = {};
      for (const [key, one] of Object.entries(value)) {
        if (key === "key" && typeof one === "string") out.key = ns(one);
        // A button's verb is the shell's word, never one of the contribution's names.
        else if (key === "verb" && typeof one === "string") out.verb = one;
        else if (key === "bind" && typeof one === "string") {
          const root = one.split(/[.[]/)[0];
          if (!props.has(root)) at(`${where}.bind: "${one}" is not a property of this contribution`);
          out.bind = ns(root) + one.slice(root.length);
        } else out[key] = rename(one, `${where}.${key}`);
      }
      return out;
    }
    return typeof value === "string" && (props.has(value) || acts.has(value)) ? ns(value) : value;
  };
  const actions = {};
  for (const [key, spec] of Object.entries(data.actions || {})) {
    // { the action's param or result: the property it is read from or written to }, the names as the item has them.
    const names = (list, out) => Object.fromEntries((Array.isArray(list) ? list.map((name) => [name, name]) : Object.entries(list || {})).map(([param, name]) => {
      if (props.has(name)) return [param, ns(name)];
      if (!out && gives.has(name)) return [param, name];
      at(`actions.${key}: "${name}" is not a property of this contribution${out ? "" : " nor one the slot gives"}`);
      return [param, name];
    }));
    if (!spec || typeof spec !== "object") {
      at(`actions.${key}: must name an action with "use"`);
      continue;
    }
    actions[ns(key)] = { ...spec, ...(spec.inputs ? { inputs: names(spec.inputs, false) } : {}), ...(spec.outputs ? { outputs: names(spec.outputs, true) } : {}) };
  }
  const properties = Object.fromEntries(Object.entries(data.properties || {}).map(([key, spec]) => {
    const one = structuredClone(spec);
    return [ns(key), one];
  }));
  const layout = rename(data.layout, "layout");
  if (problems.length !== before) return null;
  return { plugin: manifest.id, slot: slot.slot, properties, actions, layout };
}
// The slot contributions of a plugin, once its actions are registered: each owner item built again.
function fillSlots(manifest, surface) {
  const problems = [];
  const touched = new Set();
  for (const { point, file, data } of manifest.declarations?.contributes || []) {
    if (!point.includes("#")) continue;
    const [type, name] = point.split("#");
    const owner = SLOT_OWNERS.get(type);
    const slot = owner?.slots.get(name);
    if (!slot) { problems.push(`${file}: "${point}" is not a known slot`); continue; }
    if (owner.manifest.id !== manifest.id && !(manifest.requires || []).includes(owner.manifest.id)) {
      problems.push(`${file}: filling "${point}" needs "${owner.manifest.id}" in requires`);
      continue;
    }
    const fill = fillOf(manifest, owner, slot, file, data, problems);
    if (fill) owner.fills.push(fill), touched.add(type);
  }
  for (const type of touched) {
    const owner = SLOT_OWNERS.get(type);
    const decl = withFills(owner.decl, owner.fills);
    const fillPermissions = Object.values(decl.actions).map((spec) => ACTIONS[spec.use]?.permissions || []).flat();
    const permissions = [...new Set([...(owner.decl.permissions || []), ...fillPermissions])];
    const requires = [...new Set([...(owner.manifest.requires || []), ...owner.fills.map((fill) => fill.plugin)])];
    const result = compileItem({ ...decl, permissions }, { ...owner.env, actions: ACTIONS, manifest: { ...owner.manifest, requires } });
    if (result.problems.length || !result.def) {
      owner.fills = owner.fills.filter((fill) => fill.plugin !== manifest.id);
      problems.push(...result.problems.map((one) => `${type} with what ${manifest.id} puts in it: ${one}`));
      continue;
    }
    // The item's API stays the one its own declaration asks for; the fill's actions run with their own.
    result.def.permissions = owner.decl.permissions || [];
    ITEM_TYPES[type] = { ...ITEM_TYPES[type], ...result.def };
  }
  if (problems.length) throw new Error(problems.join("\n"));
}

// Sources (`sources/*.json`): where a value comes from outside every item, by
// name -- { id, label?, type, each?, permissions?, script, refreshMs? }. What it
// gives is the function the plugin's scripts export as `sources[script]`,
// handed the API of the source's own permissions (and { t }); it may return a
// promise. An item never names a source: an app's layout links one into a
// property (`from: { source }`), and shell/sources keeps what it answered.
const SOURCE_KEYS = new Set(["id", "label", "type", "each", "permissions", "script", "refreshMs"]);
function compileSources(manifest, modules, valueTypes, problems) {
  const out = new Map();
  const provided = new Set(manifest.provides?.sources || []);
  const known = (type) => typeof type === "string" && Boolean(valueTypes[type]);
  for (const { file, data } of manifest.declarations?.sources || []) {
    const at = (path, message) => problems.push(`${file}: ${path}: ${message}`);
    const { id, label, type, each, permissions = [], script, refreshMs } = data;
    for (const key of Object.keys(data)) if (!SOURCE_KEYS.has(key)) at(key, "unknown source field");
    const inNamespace = typeof id === "string" && (id.startsWith(`${manifest.id}.`) || manifest.core === true);
    if (!inNamespace || !provided.has(id) || out.has(id)) {
      at("id", "must be a unique source listed in provides.sources under this plugin's namespace");
      continue;
    }
    if (label !== undefined && (typeof label !== "string" || !label)) at("label", "must be a translation key");
    if (!known(type)) at("type", `"${type}" is not a known value type`);
    if (each !== undefined && !(each && typeof each === "object" && known(each.type))) at("each", "must be { type } of a known value type");
    else if (each !== undefined && listInList({ type, each }, valueTypes)) at("each", LIST_IN_LIST);
    if (!Array.isArray(permissions) || !permissions.every((one) => typeof one === "string" && (manifest.permissions || []).includes(one))) {
      at("permissions", "must name permissions the manifest declares");
    }
    if (refreshMs !== undefined && !(typeof refreshMs === "number" && refreshMs >= 0)) at("refreshMs", "must be a number of milliseconds");
    const found = modules.filter(({ module }) => module.sources && Object.hasOwn(module.sources, script));
    if (typeof script !== "string" || found.length !== 1 || typeof found[0].module.sources[script] !== "function") {
      at("script", `"${script}" must be exported once as sources["${script}"] (a function) by the plugin's scripts`);
      continue;
    }
    out.set(id, { label, type, ...(each ? { each } : {}), permissions, ...(refreshMs !== undefined ? { refreshMs } : {}), read: found[0].module.sources[script] });
  }
  for (const name of provided) if (!out.has(name)) problems.push(`provides.sources: "${name}" has no declaration in sources`);
  return out;
}

// A derived item: an item factory of another plugin (`extends`), given its
// `config`, a name and an icon. It may also add properties (`properties` that
// the base does not have, as full specs), ask for permissions of its own
// manifest (`permissions`), and take the hooks the factory accepts from the
// plugin's scripts (`hooks`: the key of `export const items = { key: {...} }`)
// -- what a plugin written in code passed to the factory as functions.
function compileDerivedItem(data, manifest, surface, assets, modules = []) {
  const { id: name, extends: base, label, icon, config, properties, permissions = [], hooks: hooksKey } = data;
  const failed = (message) => ({ name, def: null, problems: [message] });
  const factory = ITEM_FACTORIES.get(base);
  if (!factory || (factory.source !== "core" && !manifest.requires?.includes(factory.source))) {
    return failed(`extends: "${base}" must name an item factory from a required plugin`);
  }
  for (const key of Object.keys(data)) {
    if (!["id", "extends", "label", "icon", "config", "properties", "permissions", "hooks"].includes(key)) return failed(`${key}: cannot override a derived item field`);
  }
  if (typeof name !== "string" || !name || typeof label !== "string" || !label || (icon !== undefined && typeof icon !== "string")) {
    return failed("expected an item ID, label and optional icon");
  }
  if (!Array.isArray(permissions) || !permissions.every((one) => typeof one === "string")) return failed("permissions: expected a list of names");
  let hooks = {};
  if (hooksKey !== undefined) {
    const found = modules.filter(({ module }) => module.items && Object.hasOwn(module.items, hooksKey));
    if (typeof hooksKey !== "string" || found.length !== 1) return failed(`hooks: "${hooksKey}" must be exported once as items["${hooksKey}"] by the plugin's scripts`);
    hooks = found[0].module.items[hooksKey];
    // Given as a function, it is handed the surface (core, describe, types), as register(fw) was.
    if (typeof hooks === "function") hooks = hooks({ core: surface.core, describe: surface.describe, types: surface.types });
    if (!hooks || typeof hooks !== "object") return failed(`hooks: items["${hooksKey}"] must be an object, or a function returning one`);
  }
  // New properties (full specs) go to the factory; the base's own may only have their default changed (below).
  const added = {};
  for (const [key, spec] of Object.entries(properties && typeof properties === "object" && !Array.isArray(properties) ? properties : {})) {
    if (spec && typeof spec === "object" && typeof spec.type === "string") added[key] = spec;
  }
  try {
    const { item, app } = factory.build({ core: surface.core, describe: surface.describe, types: surface.types },
      name, { label, icon }, config, (file) => assets.get(file), { permissions, properties: added, hooks });
    const def = { ...item, properties: { ...item.properties } };
    if (properties !== undefined) {
      if (!properties || typeof properties !== "object" || Array.isArray(properties)) return failed("properties: expected an object of default overrides");
      for (const [key, override] of Object.entries(properties)) {
        if (Object.hasOwn(added, key)) continue;
        if (!Object.hasOwn(def.properties, key) || !override || Object.keys(override).length !== 1 || !Object.hasOwn(override, "default") || def.properties[key].read) {
          return failed(`properties.${key}: can only override the default of an existing stored property`);
        }
        def.properties[key] = { ...def.properties[key], default: override.default };
      }
    }
    return { name, def, app, problems: [] };
  } catch (error) {
    return failed(error.message || String(error));
  }
}

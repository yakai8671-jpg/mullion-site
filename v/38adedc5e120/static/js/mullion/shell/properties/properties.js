/* Mullion -- the built-in value types.
 *
 * A value type says what a value *is*. It never draws anything: how a
 * value is edited is a control's job (controls.js), and the two are matched
 * by the methods a control asks for. That is why `number`, `slider` and
 * `percent` are no longer three types -- they are one number with three
 * ways of showing it.
 *
 * `get`, `set` and `format` come from the registry unless a type overrides
 * them. Everything else here is a capability: a method a control can ask
 * for by name.
 */

import { ITEM_TYPES, VALUE_TYPES, bindElement, bindEntryValue, keepsEntries, coerceEntries, bindProperty, defaultFor, derivesFrom, formatValue, paramsFor, presetSpecOf, presetTypeDef, presetTypeFor, presetTypes, registerValueType, valueTypeFor, fetch } from "./deps.js";
import { getItem, registerPortConversion, language } from "./deps.js";
import { t } from "./deps.js";
import { locate, mediaOfName } from "./deps.js";
import { saved, savedValue } from "./deps.js";


// ---- layers: a tree of values (the `layer` type) ---------------------------------------
let layerSeq = 0;
const newLayerId = () => `l${Date.now().toString(36)}${(layerSeq++).toString(36)}`;

function coerceLayer(value) {
  const seen = new Set();
  const walk = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((node) => node && typeof node === "object" && typeof node.type === "string" && node.type)
      .map((node) => {
        let id = typeof node.id === "string" && node.id ? node.id : newLayerId();
        if (seen.has(id)) id = newLayerId();
        seen.add(id);
        const out = { id, type: node.type, value: node.value === undefined ? null : node.value, children: walk(node.children) };
        if (node.collapsed) out.collapsed = true;
        if (node.provided) out.provided = true;
        if (node.pinned) out.pinned = true;
        return out;
      });
  return walk(value);
}

// Nodes `pinned` are saved like any other but stay where they are (layerPinned).
// Nodes `provided` are put in by whoever reads the layer (what a connected item or the shell
// supplies): read-only, as are the nodes under them, and never written back -- every change
// writes the tree without them, and the reader puts them in again.
function withoutProvided(nodes) {
  return nodes.filter((node) => !node.provided).map((node) => ({ ...node, children: withoutProvided(node.children || []) }));
}

// Whether a node is provided, or under one: nothing is changed there, and nothing goes there.
function layerFixed(nodes, id) {
  for (let at = id ? findLayer(nodes, id) : null; at; at = at.parent ? findLayer(nodes, at.parent.id) : null) {
    if (at.node.provided) return true;
  }
  return false;
}

// Whether a node is pinned: part of the layer's fixed frame (a prompt's whole, its cast), saved with it and
// edited in place, but never removed, moved or cut. What is under it may be. A copy of it is not pinned.
function layerPinned(nodes, id) {
  const found = id ? findLayer(nodes, id) : null;
  return Boolean(found && found.node.pinned);
}
const unpinned = (node) => {
  const { pinned: _pinned, ...rest } = node;
  return rest;
};

function countLayer(nodes) {
  return nodes.reduce((n, node) => n + 1 + countLayer(node.children || []), 0);
}

function countLayerOf(nodes, type) {
  return nodes.reduce((n, node) => n + (node.type === type ? 1 : 0) + countLayerOf(node.children || [], type), 0);
}

// Whether a value of `type` is one the layer takes: what `match[type]` says of its fields.
function layerFits(params, type, value) {
  const match = params && params.match && typeof params.match === "object" ? params.match[type] : undefined;
  if (!match || typeof match !== "object") return true;
  return Object.entries(match).every(([field, allowed]) => !Array.isArray(allowed) || allowed.includes(value && typeof value === "object" ? value[field] : undefined));
}

// `parentType`: the type of the node it goes under ("" at the top). What `under[parentType]` lists goes there
// instead of what the depth takes (a layer whose branches hold different things at the same depth).
function layerTypesAt(params, depth, parentType = "") {
  const limit = Number(params && params.depth) || 0;
  if (limit && depth >= limit) return [];
  const under = params && params.under && typeof params.under === "object" ? params.under[parentType || ""] : undefined;
  if (Array.isArray(under)) return under.filter((type) => VALUE_TYPES[type]);
  const level = Array.isArray(params && params.levels) ? params.levels[depth] : undefined;
  const own = Array.isArray(level) ? level : Array.isArray(params && params.types) ? params.types : [];
  return own.length ? own.filter((type) => VALUE_TYPES[type]) : Object.keys(VALUE_TYPES).filter((type) => !VALUE_TYPES[type].derived);
}

// Whether every node of a layer value is one the layer takes where it is: its type among those of its depth
// (and of what it is under), its value one `match` allows.
function layerShapeFits(nodes, params, depth = 0, parentType = "") {
  if (!Array.isArray(nodes)) return false;
  const allowed = layerTypesAt(params, depth, params && params.under ? parentType : "");
  return nodes.every((node) => node && allowed.includes(node.type) && layerFits(params, node.type, node.value) &&
    layerShapeFits(node.children || [], params, depth + 1, node.type));
}

// {node, parent (node or null), siblings, index, depth}
function findLayer(nodes, id, parent = null, depth = 0) {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node.id === id) return { node, parent, siblings: nodes, index, depth };
    const deeper = findLayer(node.children || [], id, node, depth + 1);
    if (deeper) return deeper;
  }
  return null;
}

// "child": last under `id`; "after": next to `id`; no id: last at the top.
function layerPlace(nodes, id, how) {
  const at = id ? findLayer(nodes, id) : null;
  if (!at) return { parent: "", index: nodes.length, depth: 0 };
  if (how === "child") return { parent: at.node.id, index: (at.node.children || []).length, depth: at.depth + 1 };
  return { parent: at.parent ? at.parent.id : "", index: at.index + 1, depth: at.depth };
}

function layerInsert(nodes, place, node) {
  const next = JSON.parse(JSON.stringify(nodes));
  const holder = place.parent ? findLayer(next, place.parent) : null;
  const list = holder ? holder.node.children : next;
  if (holder) holder.node.collapsed = false;
  const index = Math.max(0, Math.min(Number(place.index) || 0, list.length));
  list.splice(index, 0, coerceLayer([node])[0]);
  return next;
}

function layerRemove(nodes, id) {
  const next = JSON.parse(JSON.stringify(nodes));
  const at = findLayer(next, id);
  if (!at) return { nodes: next, node: null };
  at.siblings.splice(at.index, 1);
  return { nodes: next, node: at.node };
}

function layerMove(nodes, id, place) {
  // Never into itself or a node under it.
  if (place.parent === id || (place.parent && findLayer([findLayer(nodes, id)?.node].filter(Boolean), place.parent))) return nodes;
  const from = findLayer(nodes, id);
  if (!from) return nodes;
  const sameList = (from.parent ? from.parent.id : "") === (place.parent || "");
  const index = sameList && from.index < place.index ? place.index - 1 : place.index;
  const { nodes: rest, node } = layerRemove(nodes, id);
  return layerInsert(rest, { ...place, index }, node);
}

function layerMap(nodes, id, change) {
  return nodes.map((node) => (node.id === id ? change(node) : { ...node, children: layerMap(node.children || [], id, change) }));
}


// The languages a multilingual text can be in: the shell's own.
export const TEXT_LANGUAGES = ["en", "ja"];
// A multilingual text, whatever it was given: a bare string is the shell's language's.
function coerceMultitext(value) {
  const from = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const out = {};
  for (const lang of TEXT_LANGUAGES) out[lang] = typeof from[lang] === "string" ? from[lang] : "";
  if (typeof value === "string") out[language() === "ja" ? "ja" : "en"] = value;
  return out;
}
// The text in the reader's language, else English, else whatever there is.
export function pickLanguage(value, lang = language()) {
  const one = coerceMultitext(value);
  return one[lang] || one.en || one.ja || "";
}

const BUILT_IN = {};

// Which saved values may be applied to a property with this spec. Two
// questions, and they are separate on purpose.
//
// The first is what the value *means*, and it is directional. A type
// derived from another is usable wherever the base is wanted -- a height is
// a fine answer to "give me a number", because the target has no meaning to
// violate -- but not the other way round: applying a bare number where a
// height is wanted would assert a meaning nobody ever recorded, and the
// number might as well have been a weight. `exact: true` on the spec
// declines even the safe direction, for a property that means the base type
// itself and nothing derived from it.
//
// The second is whether the value would *survive* being applied. A saved
// number of 99 put into a property bounded at 1 does not fail -- coercion
// quietly makes it a 1 -- so the way to tell is to coerce it and see
// whether it came back unchanged. Offering something that would be silently
// rewritten is worse than not offering it.
// `compatible`: also what saved values of other types can stand in as (see suppliedFor); without it, only
// values of the property's own type (and those it derives) and what the type itself offers.
// What a type suggests beside what is saved, for what is being searched (or, with nothing searched, what it
// would offer first): the tag dictionary's tags for a tag list. Registered by whoever knows
// (registerSuggestions(preset type, ({ query }) => [{ id, name, value }], { label }), `label` naming where they
// come from), asked only by a chooser that shows them (`suggest`), and only a few dozen at a time.
const SUGGESTIONS = new Map();
const SUGGESTED = 60;
export function registerSuggestions(type, fn, { label = "" } = {}) {
  if (typeof fn !== "function") throw new Error(`suggestions for ${type} need a function`);
  SUGGESTIONS.set(type, { fn, label });
}

// Presets a plugin holds beside the library (the tag dictionary's groups, each a tag list): always among the
// choices, marked `fixed` and with where they come from (`from`, a translation key) so the chooser shows them
// apart, and never a row of the library -- taken, they are copied in, and there is nothing to overwrite or delete.
// registerPresetSource(preset type, () => [{ id, name, value }], { label }).
const PRESET_SOURCES = new Map();
export function registerPresetSource(type, fn, { label = "" } = {}) {
  if (typeof fn !== "function") throw new Error(`presets for ${type} need a function`);
  PRESET_SOURCES.set(type, { fn, label });
}
function sourcedFor(type) {
  const source = PRESET_SOURCES.get(type);
  if (!source) return [];
  try {
    return (source.fn() || [])
      .filter((one) => one && one.name && one.value !== undefined)
      .map((one, index) => ({ id: `source:${one.id ?? index}`, type, name: String(one.name), value: one.value, fixed: true, from: source.label }));
  } catch (_error) {
    // A source that fails holds nothing.
    return [];
  }
}

export function candidatesFor(spec, { compatible = false, for: forItem = "", query = "", suggest: suggesting = false } = {}) {
  const wanted = presetTypeFor(spec);
  if (!wanted) return [];
  // A type that is never kept still has what it offers (the kinds a new chain variable can be).
  const keeps = !((spec.storable === false && !spec.keptAsPreset) || valueTypeFor(spec)?.storable === false || !storable(wanted));
  const kept = !keeps ? [] : saved().filter((one) => {
    const usable = spec.exact ? one.type === wanted : derivesFrom(one.type, wanted);
    return usable && survives(spec, one.value);
  });
  // What the type itself knows of besides what is saved -- the categories
  // prompt parts are already filed under, say. Offered after the saved
  // ones and never twice: one kept by hand wins. Their ids are the type's
  // own, never a row's, so nothing mistakes one for something to delete.
  const def = presetTypeDef(wanted);
  // Asked for an item (a list's add button), the type may offer what that item reaches (a chain: its apps' blocks).
  const offered = def && def.offers ? def.offers({ itemId: forItem }) || [] : [];
  // Found by what is searched (`searched`: matched by the suggester, not by its name).
  const suggest = suggesting && SUGGESTIONS.get(wanted);
  let suggested = [];
  if (suggest) {
    try {
      suggested = (suggest.fn({ query: String(query || "").trim() }) || []).slice(0, SUGGESTED)
        .filter((one) => one && one.name && one.value !== undefined)
        .map((one, index) => ({ id: `suggested:${one.id ?? index}`, type: wanted, name: String(one.name), value: one.value, searched: true, from: suggest.label }));
    } catch (_error) {
      // A suggester that fails suggests nothing.
    }
  }
  const extra = [...(compatible && keeps ? suppliedFor(wanted) : []), ...offered, ...sourcedFor(wanted), ...suggested];
  const out = [...kept];
  for (const one of extra) {
    if (survives(spec, one.value) && !out.some((mine) => sameValue(mine.value, one.value))) out.push(one);
  }
  return out;
}

// What saved values of *other* types can stand in as, for this one. A type
// says so with `supplies: {[wanted type]: (value) => [{name, value}]}` --
// a character, say, can be a prompt part (its tags), a sentence (its
// description) and a picture (its views) -- so wherever a value of that
// type is being chosen, each saved character is among the choices, without
// the character being saved again as each of them.
//
// What is offered is a copy made now, as any preset is: taking it puts the
// value in, and editing the character later does not reach into it. The
// ids are made up from the saved row's, and never a row's own, so nothing
// mistakes one for something to delete.
function suppliedFor(wanted) {
  const out = [];
  for (const one of saved()) {
    const def = presetTypeDef(one.type);
    const make = def && def.supplies && def.supplies[wanted];
    if (typeof make !== "function") continue;
    let made;
    try {
      made = make(one.value) || [];
    } catch (error) {
      // A value its own type cannot read supplies nothing.
      continue;
    }
    made.forEach((entry, index) => {
      if (entry && entry.name && entry.value !== undefined) {
        out.push({ id: `supplied:${one.id}:${index}`, type: wanted, name: entry.name, value: entry.value, ...(Array.isArray(entry.tags) ? { tags: entry.tags } : {}) });
      }
    });
  }
  return out;
}

// Whether a value of this type means anything outside the layout it was
// made in. An item id does not: saved, it would point at whatever happens
// to have that id wherever it is applied.
export function storable(type) {
  const def = presetTypeDef(type);
  return Boolean(def) && def.storable !== false;
}

// Whether this spec would take the value as it is. Coercion is the test
// because coercion is what would happen: if it changes the value, applying
// it would have changed it too.
// An element as a list keeps it ({ id, value } and nothing else): its value. Anything else as it is.
const valueOfEntry = (one) =>
  one && typeof one === "object" && !Array.isArray(one) && typeof one.id === "string" && Object.hasOwn(one, "value") && Object.keys(one).every((key) => key === "id" || key === "value") ? one.value : one;

function survives(spec, value) {
  const def = VALUE_TYPES[spec.type];
  if (!def || (!def.coerce && !def.presetFits)) return true;
  try {
    const params = paramsFor(spec);
    // What the property asks of the value's shape that coercing does not say (`presetFits`): a layer's
    // nodes of the types its depths take, a list's elements of its element type.
    if (def.presetFits && !def.presetFits(value, params)) return false;
    if (!def.coerce) return true;
    // A list that keeps its elements as { id, value } gives them ids of its own: the values are what must be kept.
    const coerced = def.coerce(value, params);
    return Array.isArray(coerced) && Array.isArray(value) ? sameValue(coerced.map(valueOfEntry), value.map(valueOfEntry)) : sameValue(coerced, value);
  } catch (error) {
    // A value this type cannot even read is not a candidate.
    return false;
  }
}

// Structural equality over what a value can be: JSON. Key order is not
// meaningful -- a coerced record is rebuilt field by field, and the stored
// one came back from the database -- so keys are compared as a set.
function sameValue(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    return a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => key in b && sameValue(a[key], b[key]));
}

// How a value type divides its own saved values, if it does at all.
// Most do not: a vector is just a vector, and there is nothing to group by.
// A type that does declares it --
//
//   groups: { label: "…", of: (value) => "expression" }
//
// -- and everything generic (the picker's filter, the library's listing)
// works from that, so the shell never learns what a category is. Grouping
// lives in the value, which is why the database can stay one flat table
// however many types are added.
export function groupingOf(type) {
  const def = type && presetTypeDef(type);
  return (def && def.groups) || null;
}

// Which group one value falls into. "" means ungrouped, which is also what
// a type without grouping answers for everything.
export function groupOf(type, value) {
  const grouping = groupingOf(type);
  if (!grouping) return "";
  try {
    if (typeof grouping.of === "function") return String(grouping.of(value) || "");
    if (typeof grouping.field === "string" && grouping.field) {
      return value && typeof value === "object" && !Array.isArray(value) ? String(value[grouping.field] || "") : "";
    }
    return "";
  } catch (error) {
    // A value the type cannot read is ungrouped rather than fatal: it may
    // predate the grouping, or have been written by an older version.
    return "";
  }
}

// The words saved values of a type are filed under, alphabetical.
export function tagsIn(type) {
  const found = new Set();
  saved().filter((one) => derivesFrom(one.type, type)).forEach((one) => (one.tags || []).forEach((tag) => found.add(tag)));
  return [...found].sort((a, b) => a.localeCompare(b));
}

// The groups a preset falls into: the one its type puts its value in, and its tags. [""]: none.
export function groupsOf(type, entry) {
  const found = new Set([groupOf(type, entry.value), ...(Array.isArray(entry.tags) ? entry.tags : [])].filter(Boolean));
  return found.size ? [...found] : [""];
}

// The groups this type's saved values actually fall into, in the order they
// read best -- alphabetical, with the ungrouped ones last. Derived rather
// than declared, so making a value with a new group is all it takes to
// bring that group into existence, and a group nothing is in stops being
// offered on its own.
export function groupsIn(type, { for: forItem = "" } = {}) {
  const found = new Set();
  const add = (one) => groupsOf(type, one).forEach((id) => found.add(id));
  // Derived types included, for the same reason they are offered as
  // candidates: a filter that could not name the group a candidate is in
  // would silently hide it.
  saved()
    .filter((one) => derivesFrom(one.type, type))
    .forEach(add);
  // And the groups of what other types supply, or a filter could never
  // bring those back into view.
  suppliedFor(type).forEach(add);
  // And what the type itself offers (its starting values): they are among the choices too.
  const def = presetTypeDef(type);
  (def && def.offers ? def.offers({ itemId: forItem }) || [] : []).forEach(add);
  // Nothing divides them: neither the type nor a tag.
  if (!groupingOf(type) && ![...found].some(Boolean)) return [];
  const named = [...found].filter(Boolean).sort((a, b) => a.localeCompare(b));
  const out = named.map((id) => ({ id, label: id }));
  if (found.has("")) out.push({ id: "", label: t("mu.value.ungrouped") });
  return out;
}

// An image value is the picture itself, where the library keeps it, or an
// address that serves it (one whose name does not say what it is is taken to
// be a picture: that is what it was asked for as). All three go straight into
// an <img>; whatever needs the bytes -- an upload to ComfyUI, a picture sent
// to Ollama -- asks for them by the address. What the string is is read by
// media.js.
const isImageLocation = (found) => Boolean(found) && (found.media === "image" || (found.scheme === "served" && !found.media));

function imageValue(value) {
  return isImageLocation(locate(value)) ? value : "";
}

export const isKeptImage = (value) => {
  const found = locate(value);
  return Boolean(found) && found.scheme === "kept" && found.media === "image";
};

// What an image value is, read off the string: its media type, a short
// name for it, and how many bytes it stands for -- null where nothing says
// (an address that serves it).
export function imageFacts(value) {
  const found = locate(value);
  if (!isImageLocation(found)) return null;
  return { mime: found.mime, format: found.ext.toUpperCase().replace("JPG", "JPEG").replace("X-ICON", "ICO"), bytes: found.bytes };
}

// The facts as one short line: "PNG · 12.3 KB", or the format alone where the
// size is not known.
export function describeImage(facts) {
  if (!facts) return "";
  return facts.bytes === null ? facts.format : `${facts.format} · ${formatBytes(facts.bytes)}`;
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// A file's bytes as an image data URL. The server hands files over as
// octet-stream, so the media type comes from the blob when it has a real
// one and from the file name when it does not.
export function blobToDataUrl(blob, name = "") {
  const named = mediaOfName(name);
  const fromName = named.media === "image" ? named.mime : "";
  const mime = blob.type && blob.type.startsWith("image/") ? blob.type : fromName;
  if (!mime) return Promise.reject(new Error(t("mu.value.notAnImageFile")));
  const typed = blob.type === mime ? blob : new Blob([blob], { type: mime });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(typed);
  });
}

// A path value is always {type, path}. A bare string is taken as the path.
// A type nobody has registered is kept as it is -- the plugin that owns it
// may just not be loaded -- unless `of` says what is wanted, in which case
// anything that is not that (or derived from it) becomes that.
function pathValue(value, params) {
  const from = typeof value === "string" ? { path: value } : value || {};
  let type = typeof from.type === "string" && from.type ? from.type : "";
  if (params.of && !derivesFrom(type, params.of)) type = params.of;
  if (!type) type = "string";
  return { type, path: String(from.path ?? "") };
}

// What a file holds, read as `type`. Files are JSON; a text type also takes
// a file that is not, as the text itself, because a .txt of plain words is
// exactly what a string is.
export function decodeFile(type, text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    if (!derivesFrom(type, "string")) return { value: undefined, valid: false, problem: error.message };
    parsed = text;
  }
  const def = presetTypeDef(type);
  if (!def) return { value: parsed, valid: false, problem: `unknown value type "${type}"` };
  const spec = presetSpecOf(type) || { type };
  const value = def.coerce ? def.coerce(parsed, paramsFor(spec)) : parsed;
  return { value, valid: sameValue(value, parsed), problem: "" };
}

// The axis names, which are also the count. Anything that forgets to say
// gets three, because the thing this exists for is XYZ.
export function axesOf(params) {
  const axes = params.axes;
  return Array.isArray(axes) && axes.length ? axes.map(String) : ["X", "Y", "Z"];
}

function clampAxis(value, params) {
  let n = Number(value);
  if (!Number.isFinite(n)) n = 0;
  if (params.min !== undefined) n = Math.max(n, params.min);
  if (params.max !== undefined) n = Math.min(n, params.max);
  return n;
}

// Enough digits for the step in use, and no trailing zeros: a step of 0.1
// reads as "1.2", a step of 1 as "12". `digits` says it instead, where the
// step is for the buttons and a value may still be finer (a ratio of 2.39). Exported because the vector
// control shows one axis at a time and wants the same rule.
export function formatAxis(value, params) {
  const n = Number(value) || 0;
  const step = Number(params.step) || 1;
  const digits = Number.isInteger(params.digits) ? params.digits : step >= 1 ? 0 : String(step).split(".")[1]?.length || 2;
  return String(Number(n.toFixed(digits)));
}

// Options may be a plain list, a list of {value,label}, or a function -- the
// last so a domain can depend on what is registered right now.
// An image list as the list keeps it -- each picture an entry { id, value: { src } } -- whatever it was given:
// entries, pictures ({ src }), or bare addresses, which take their place in the list as their id. Empty pictures
// are left out.
const pictureOf = (one) => {
  const held = one && typeof one === "object" && !Array.isArray(one) && typeof one.id === "string" && "value" in one && Object.keys(one).length === 2 ? one.value : one;
  return typeof held === "string" ? held : held && typeof held === "object" && typeof held.src === "string" ? held.src : "";
};
export function coerceImageList(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value
    .map((one, index) => {
      const src = pictureOf(one);
      const id = one && typeof one === "object" && typeof one.id === "string" && one.id ? one.id : String(index);
      return src ? { id, value: { src } } : null;
    })
    .filter((one) => one && !seen.has(one.id) && seen.add(one.id));
}
// The addresses of an image list's pictures, in order (an entry, a picture or a bare address each).
export const imageSrcsOf = (value) => (Array.isArray(value) ? value.map(pictureOf).filter(Boolean) : []);

export function optionsOf(params, api) {
  const raw = typeof params.options === "function" ? params.options(api) : params.options || [];
  // A label is a translation key or already a text (t() hands back what it does not know), so
  // options declared as data -- `{ value, label: "clock.opt.digital" }` -- read in the reader's language.
  return raw.map((option) =>
    typeof option === "object" ? { ...option, label: t(String(option.label ?? option.value)) } : { value: option, label: String(option) }
  );
}


// A path is text to whoever wants text, and text is a path to whoever wants a place.
// A multilingual text is carried as text in the reader's language; a text put where one is
// wanted is in the reader's language.

// What this file registers, once the modules it uses are handed in (index.js).
export function install() {
  Object.assign(BUILT_IN, {
    string: {
      label: "mu.vtype.string",
      icon: "type",
      // Text put down on its own (a scratch board) is kept as a string, in a
      // text card.
      stash: "text",
      params: ["default", "placeholder", "maxLength"],
      sample: { default: "hello" },
      defaultControl: "textbox",
      defaultValue: (p) => p.default ?? "",
      coerce: (value, p) =>
        p.maxLength ? String(value ?? "").slice(0, p.maxLength) : String(value ?? ""),
      format: (value) => (value === "" || value == null ? "—" : String(value)),
      methods: {
        text: (p) => String(p.get() ?? ""),
        setText: (p, value) => p.set(String(value ?? "")),
      },
    },

    // Where a file or a folder is, as a path on the machine the server runs on. A string
    // to read and type, and a kind of its own to carry: the File Manager hands on the
    // folder it is in and the file it has picked, and a property that wants a place
    // (where a profile is kept, a model file) takes it by paste or link. Text can be put
    // in it too (a path typed or copied is text), and it reads as text anywhere.
    filepath: {
      base: "string",
      label: "mu.vtype.filepath",
      icon: "folder2",
      port: "filepath",
      sample: { default: "C:\\Users\\you\\Documents" },
    },

    // Where a video is: what a run's output preview hands on when what it
    // made is a video. A kind of its own, so a video is never offered to
    // something that takes a picture.
    video: {
      label: "mu.vtype.video",
      icon: "film",
      port: "video",
      // Shown in the image card (whose stage plays a video too) where it stands
      // on its own; carried and taken in by the guides (paste, link) like any
      // value, a file by the card.
      preview: { control: "imagecard", edit: "videoinput", options: { value: { bind: "value" } } },
      params: ["default"],
      sample: { default: "" },
      // A row of one is its input (which takes nothing in where it cannot be written); the card shows it.
      defaultControl: "videoinput",
      defaultValue: (p) => (typeof p.default === "string" ? p.default : ""),
      coerce: (value) => (typeof value === "string" ? value : ""),
      format: (value) => (value ? String(value) : "\u2014"),
      methods: {
        text: (p) => String(p.get() ?? ""),
        setText: (p, value) => p.set(String(value ?? "")),
        src: (p) => String(p.get() ?? ""),
        setSrc: (p, value) => p.set(String(value ?? "")),
        clear: (p) => p.set(""),
      },
    },

    // A recording, held by where it is: the address of a file kept beside the
    // library (backend/blobs.py), or a data URL. A voice is megabytes, so
    // unlike an `image` it is never the value itself. Carried by its card's
    // grip as "audio"; the address needs no fetching, so it is taken in like
    // any value -- the guides offer paste and link -- and a file by the card.
    audio: {
      label: "mu.vtype.audio",
      icon: "volume-up",
      port: "audio",
      preview: { control: "audiocard", edit: "audioinput", options: { value: { bind: "value" } } },
      params: ["default"],
      sample: { default: "" },
      defaultControl: "audioinput",
      defaultValue: (p) => (typeof p.default === "string" ? p.default : ""),
      coerce: (value) => (typeof value === "string" ? value : ""),
      format: (value) => (value ? t("mu.value.audioHeld") : t("mu.value.noAudio")),
      methods: {
        src: (p) => String(p.get() ?? ""),
        setSrc: (p, value) => p.set(String(value ?? "")),
        clear: (p) => p.set(""),
      },
    },

    // A text that is in more than one language: {en, ja}. What a string is, said once for
    // each language -- a definition read in English that has also been translated. It is carried
    // as a text (in the reader's language, else English), shown in the shell's text card with a
    // choice of language in the card's bar, and is not a string: a property that wants one gets
    // the text through the port conversion, not the object.
    multitext: {
      label: "mu.vtype.multitext",
      icon: "translate",
      port: "multitext",
      preview: { control: "multitext", options: { value: { bind: "value" } } },
      params: ["default", "placeholder"],
      fields: { en: { type: "string" }, ja: { type: "string" } },
      sample: { default: { en: "A short text.", ja: "短い文章。" } },
      defaultControl: "multitext",
      defaultValue: (p) => coerceMultitext(p.default),
      coerce: (value) => coerceMultitext(value),
      format: (value) => pickLanguage(value) || "—",
      portText: (value) => pickLanguage(value),
      methods: {
        // The languages the text is in (those with something written).
        languages: (p) => TEXT_LANGUAGES.filter((lang) => coerceMultitext(p.get())[lang]),
        // Every language the text can be in, written or not.
        textLanguages: () => [...TEXT_LANGUAGES],
        text: (p, lang) => (lang ? coerceMultitext(p.get())[lang] : pickLanguage(p.get())),
        setText: (p, text, lang) => p.set({ ...coerceMultitext(p.get()), [lang || (language() === "ja" ? "ja" : "en")]: String(text ?? "") }),
      },
    },

    // A value the app keeps for itself and nobody edits, carries or points at:
    // a terminal's transcript, the results of a run. It is not a list even when
    // it holds an array, because a list is a list of values -- each one a
    // property of its own, with an identity and a place to be carried from --
    // and this has none of that. Nothing here is a port, a preset or a row;
    // the app that owns it is the only reader, and reads it whole.
    //
    // What the default is decides what it is kept as: a default that is an
    // array keeps an array (anything else is put back to one), so a reader that
    // spreads it never meets a stray value. Any other default keeps what it is
    // given.
    data: {
      label: "mu.vtype.data",
      icon: "braces",
      storable: false,
      port: false,
      presetNew: false,
      params: ["default"],
      sample: { default: null },
      defaultControl: "summary",
      defaultValue: (p) => (p.default === undefined ? null : JSON.parse(JSON.stringify(p.default))),
      coerce: (value, p) => (Array.isArray(p.default) ? (Array.isArray(value) ? value : []) : value === undefined ? null : value),
      format: (value) => (Array.isArray(value) ? t("mu.value.entries", { n: value.length }) : value == null ? "—" : typeof value),
      // What a log draws: the rows, when what it holds is a list of them.
      methods: { items: (p) => (Array.isArray(p.get()) ? p.get() : []) },
    },

    // Whatever was carried here, with what kind it is: {kind, value}. What a
    // preview holds -- it takes any kind, and shows each the way that kind
    // is shown. Carried on again as that same kind.
    portvalue: {
      label: "mu.vtype.portvalue",
      icon: "box-arrow-in-down",
      params: ["default"],
      sample: { default: { kind: "", value: null } },
      defaultControl: "summary",
      defaultValue: () => ({ kind: "", value: null }),
      coerce: (value) =>
        value && typeof value === "object" && !Array.isArray(value) && typeof value.kind === "string"
          ? { kind: value.kind, value: value.value === undefined ? null : value.value }
          : { kind: "", value: null },
      format: (value) => (value && value.kind ? value.kind : "—"),
      portAccepts: "*",
      portKindOf: (value) => (value && value.kind) || null,
      portRead: (value) => (value ? value.value : undefined),
      portWrite: (value, kind) => ({ kind, value }),
    },

    number: {
      label: "mu.vtype.number",
      icon: "123",
      // Carried as a number; it takes a text too (read as a number), and goes into a text as its digits.
      port: "number",
      params: ["default", "min", "max", "step"],
      sample: { default: 42, min: 0, max: 99, step: 1 },
      // The stepper, not the bare field: a number is usually nudged rather
      // than retyped. `control: "numberbox"` on the spec asks for the field.
      defaultControl: "stepper",
      // One element of a list: a side-headed card, one row (see listof).
      elementControl: "numbercard",
      defaultValue: (p) => p.default ?? 0,
      coerce: (value, p = {}) => {
        let n = Number(value);
        if (!Number.isFinite(n)) n = p.default ?? 0;
        if (p.min !== undefined) n = Math.max(n, p.min);
        if (p.max !== undefined) n = Math.min(n, p.max);
        return n;
      },
      // Nothing yet (a variable before the run that gives it) reads as nothing, not as "undefined".
      format: (value) => (value === "" || value == null ? "—" : String(value)),
      methods: {
        number: (p) => Number(p.get()),
        setNumber: (p, value) => p.set(Number(value)),
        min: (p) => p.params.min,
        max: (p) => p.params.max,
        step: (p) => p.params.step,
      },
    },

    // A number that means a proportion. Same capabilities as `number`, but it
    // knows its own bounds and reads back as a percentage.
    // The first derived type, and the reason `base` is worth having: this was
    // fifteen lines of number, written again, to say one thing -- a percent
    // is a number between nothing and everything. Now it says that.
    //
    // Nothing else is needed. The coercion it used to carry was number's
    // clamp with these bounds; the methods were number's methods; the default
    // was number's default. What is left is genuinely its own: what it is
    // called, how it reads, and that a proportion is usually dragged rather
    // than typed.
    //
    // It is not a number for the library's purposes, which is the point of
    // being a type at all. A saved percent may be applied to a plain number
    // property -- it is a number, and a property that only asked for a number
    // has no meaning to violate -- but a saved number may not be applied
    // here, because nothing recorded that it was ever a proportion.
    percent: {
      base: "number",
      label: "mu.vtype.percent",
      icon: "percent",
      defaults: { min: 0, max: 1 },
      sample: { default: 0.25 },
      defaultControl: "slider",
      format: (value) => `${(Number(value) * 100).toFixed(1)}%`,
    },

    boolean: {
      label: "mu.vtype.boolean",
      icon: "toggle-on",
      params: ["default"],
      sample: { default: true },
      defaultControl: "checkbox",
      defaultValue: (p) => p.default ?? false,
      coerce: (value) => Boolean(value),
      format: (value) => (value ? "true" : "false"),
      methods: {
        toggle: (p) => p.set(!p.get()),
      },
    },

    enum: {
      label: "mu.vtype.enum",
      icon: "menu-button-wide",
      params: ["default", "options"],
      sample: { options: ["alpha", "beta", "gamma"] },
      defaultControl: "select",
      defaultValue: (p) => {
        if (p.default !== undefined) return p.default;
        const [first] = optionsOf(p, null);
        return first ? first.value : "";
      },
      // The only type with a stated domain, and until now the only one that
      // did not enforce it: a value outside `options` went straight in. It
      // matters more now that a saved value can be applied from elsewhere,
      // but it was always wrong.
      //
      // A domain given as a function may need an api this has no access to.
      // Answering [] then means "cannot see the domain", which is not the
      // same as "the domain is empty", so the value is left alone rather than
      // rewritten to nothing.
      coerce: (value, p) => {
        const options = optionsOf(p, null);
        if (!options.length) return value;
        const found = options.find((option) => String(option.value) === String(value));
        if (found) return found.value;
        const fallback = options.find((option) => option.value === p.default);
        return fallback ? fallback.value : options[0].value;
      },
      // What it reads as: the label of its option (a read-only row shows that, not the stored value).
      format: (value, p) => {
        const found = p && typeof p.options !== "function" ? optionsOf(p, null).find((option) => String(option.value) === String(value)) : null;
        return found ? found.label : String(value);
      },
      methods: {
        // The domain of the value belongs to the property; a control only
        // needs to be able to ask for it.
        options: (p) => optionsOf(p.params, p.api),
      },
    },

    // A reference to another item, kept as its id and connected to it (`link: true`).
    // Neither side owns the other: each lives by its own window.
    //
    // Not storable: a saved id would only point back into one layout.
    ref: {
      label: "mu.vtype.ref",
      icon: "link-45deg",
      storable: false,
      params: ["itemType", "link"],
      sample: { itemType: "input" },
      defaultControl: "reflabel",
      defaultValue: () => null,
      format: (value) => value || "—",
      methods: {
        target: (p) => getItem(p.get()),
        setTarget: (p, item) => p.set(item ? item.id : null),
      },
    },

    // Several numbers that belong together: a position, a size, a colour in
    // some space. `axes` names them, and it is what decides how many there
    // are -- a value of the wrong length is filled or trimmed to match.
    vector: {
      label: "mu.vtype.vector",
      icon: "bounding-box",
      params: ["default", "axes", "min", "max", "step", "digits"],
      sample: { axes: ["X", "Y", "Z"], default: [0, 0, 0], step: 0.1 },
      defaultControl: "vector",
      defaultValue: (p) => axesOf(p).map((_, i) => clampAxis(p.default?.[i] ?? 0, p)),
      coerce: (value, p) => {
        const from = Array.isArray(value) ? value : [];
        return axesOf(p).map((_, i) => clampAxis(from[i], p));
      },
      format: (value, p) =>
        (Array.isArray(value) ? value : []).map((n) => formatAxis(n, p)).join(", "),
      methods: {
        // An axis name may be a message key ("gacha.axis.min"); a plain name (X) is said as it is.
        axes: (p) => axesOf(p.params).map((name) => t(name)),
        numbers: (p) => [...p.get()],
        axisValue: (p, index) => Number(p.get()[index]) || 0,
        // One axis at a time is how the control edits, and writing the whole
        // vector back through set() is what keeps the coercion in one place.
        setAxis: (p, index, value) => {
          const next = [...p.get()];
          next[index] = value;
          return p.set(next);
        },
        min: (p) => p.params.min,
        max: (p) => p.params.max,
        step: (p) => p.params.step,
      },
    },

    // A value kept in the database rather than in the item: the item stores
    // the entry's id, and reading the property resolves it. Editing the entry
    // changes every item that points at it, which is what it is for.
    //
    // Two levels, one property: `collection` is the drawer to choose from and
    // `of` is the value type its entries hold. Taking a copy instead of a
    // link is not this type at all -- that is the `preset` control over an
    // ordinary property.
    // Which groups of one type a screen is looking at. A type of its own
    // rather than a plain list of strings, for two reasons: a filter is worth
    // saving and reapplying -- "just the expressions" is reused far more often
    // than it is retyped -- and a saved filter has to agree in type with the
    // property applying it, which a bare list could not promise.
    //
    // Empty means every group. That is not the same as "none": a filter that
    // hid everything is never what was meant, and the common case -- look
    // everywhere -- should not need a decision.
    groupset: {
      label: "mu.vtype.groupset",
      icon: "funnel",
      // `of` is the type whose groups these are. Without it there is nothing
      // to offer, because groups belong to a type rather than to the library.
      params: ["default", "of", "for"],
      sample: { default: [], of: "string" },
      defaultControl: "grouppick",
      defaultValue: (p) => (Array.isArray(p.default) ? p.default.map(String) : []),
      // "" is a group too: the values in none.
      coerce: (value) => (Array.isArray(value) ? value.map(String) : []),
      format: (value, p) => {
        const ids = Array.isArray(value) ? value : [];
        if (!ids.length) return t("mu.value.everyGroup");
        const known = new Map(groupsIn(p.of, { for: p.for }).map((one) => [one.id, one.label]));
        return ids.map((id) => known.get(id) || id).join(", ");
      },
      methods: {
        picked: (p) => (Array.isArray(p.get()) ? p.get().map(String) : []),
        setPicked: (p, ids) => p.set(ids),
        // The groups this filter may name: whichever ones the type's saved
        // values actually fall into. Read live, so a group that came into
        // existence a moment ago is offered without a reload.
        offered: (p) => groupsIn(p.params.of, { for: p.params.for }),
        // What is actually showing, with the empty-means-everything rule
        // applied once, here, rather than at each call site.
        showing: (p) => {
          const chosen = p.picked().filter((id) => p.offered().some((one) => one.id === id));
          return chosen.length ? chosen : p.offered().map((one) => one.id);
        },
        // What this filter would become with one group turned on or off. It
        // computes rather than writes: a control has one way to write -- its
        // onChange, which is also what makes the screen redraw -- so a method
        // that wrote as well would be a second door to the same value.
        //
        // Turning the last one off, or the last one on, goes back to "every
        // group": both ends of the range mean the same thing.
        //
        // Clicking one while nothing is picked means "just this one", not
        // "everything except this one". Both readings are consistent with
        // the toggle, but nobody opens a filter to remove a single group from
        // everything -- they open it to get to one -- and the other reading
        // took a click per group to say that.
        toggled: (p, id) => {
          const picked = p.picked().filter((one) => p.offered().some((group) => group.id === one));
          if (!picked.length) return [id];
          const next = picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id];
          return next.length && next.length < p.offered().length ? next : [];
        },
      },
    },

    // A list of values. `each` is the spec every element is held to -- give
    // it one and the `rows` control can edit the list with the element type's
    // own control. Leave it out and the list stays opaque: still a list, but
    // only a control that understands the contents (the sketch pad) can show
    // it, which is what the default control admits by only counting them.
    list: {
      label: "mu.vtype.list",
      icon: "list-ol",
      params: ["default", "each", "itemType", "link"],
      sample: { default: [] },
      defaultControl: "listcount",
      // Given as the list keeps it: each element an entry { id, value } (a default of plain values: entries made
      // of them), no id twice (registry coerceEntries).
      defaultValue: (p) => {
        const given = Array.isArray(p.default) ? JSON.parse(JSON.stringify(p.default)) : [];
        return keepsEntries(p) ? coerceEntries(p.each, given) : given;
      },
      coerce: (value, p) => (keepsEntries(p) ? coerceEntries(p.each, value) : Array.isArray(value) ? value : []),
      // A preset of a list is its values: each as its element type would keep it.
      presetFits: (value, p) => {
        const element = p.each && VALUE_TYPES[p.each.type];
        if (!Array.isArray(value)) return false;
        if (!element || typeof element.coerceList === "function") return true;
        // Elements kept as { id, value } are judged by their value.
        return value.every((one) => survives(p.each, valueOfEntry(one)));
      },
      format: (value) => t("mu.value.entries", { n: Array.isArray(value) ? value.length : 0 }),
      methods: {
        items: (p) => (Array.isArray(p.get()) ? p.get() : []),
        length: (p) => p.items().length,
        append: (p, entry) => p.set([...p.items(), entry]),
        clear: (p) => p.set([]),
        // What an element is, and what a new one starts as. Both go through
        // the element type, so a list of anything behaves like that anything.
        each: (p) => p.params.each || null,
        blank: (p) => (p.params.each ? defaultFor(p.params.each) : null),
        // One element as a property of its own, by position: what a control
        // draws it with. It reads and writes through this list, so the
        // element's control never learns it is in one. An element the list
        // keeps as { id, value } is its value, of the value's own type.
        element: (p, index, commit) => bindEntryValue(bindElement(p, index, commit)),
      },
    },

    // Layers: values held in a tree. Each node is {id, type, value, children, collapsed}:
    // a value of any type, with nodes under it. Unlike a list, what a node may be is
    // said per depth: `types` is what every depth takes (empty: every type),
    // `levels[d]` what depth d takes instead (d = 0 is the top), and `depth` how many
    // depths there may be (0: no limit). `most[type]` is how many nodes of that type the
    // whole tree takes (none said: any number), `mostUnder[type]` how many one node (or the top) holds. `under[type]` is what goes under a node of that type, whatever
    // its depth ("" for the top): over `levels` and `types` there. `match[type]` narrows the values a node of that
    // type may hold: {field: [values]} -- the value's field must be one of them (a variable group's variables,
    // {kind: ["text"]}: text only).
    // What one node of a layer holds: the type it is of and its value ({type, value}) -- what a layer block adds or
    // puts over a node. Carried as itself where that is taken, else as its value, of its type's kind; what comes
    // to it of that kind is its new value (its type kept).
    layercontent: {
      label: "mu.vtype.layercontent",
      icon: "layers-half",
      params: ["default"],
      sample: { default: null },
      port: "layercontent",
      defaultControl: "summary",
      defaultValue: () => null,
      coerce: (value) => (value && typeof value === "object" && !Array.isArray(value) && typeof value.type === "string" && value.type ? { type: value.type, value: value.value === undefined ? null : value.value } : null),
      format: (value) => {
        const def = value && VALUE_TYPES[value.type];
        return def && def.label ? t(def.label) : "—";
      },
      portUnwrap: (value) => {
        const def = value && VALUE_TYPES[value.type];
        if (!def) return null;
        const kind = def.portKindOf ? def.portKindOf(value.value) : typeof def.port === "string" ? def.port : derivesFrom(value.type, "string") ? "text" : null;
        return kind ? { kind, value: value.value } : null;
      },
      // A value of what it holds is its new value; of what that holds, written into it by its own type.
      portWrite: (value, kind, entry, fromKind) => {
        if (kind === "layercontent" || !entry) return value;
        const def = VALUE_TYPES[entry.type];
        const holds = !def || def.port === kind || (def.portKindOf && def.portKindOf(entry.value) === kind) || (!def.port && kind === "text");
        if (!holds && def.portUnwrap && def.portWrite) return { ...entry, value: def.portWrite(value, kind, entry.value, fromKind) };
        return { ...entry, value: value === undefined ? null : value };
      },
    },

    layer: {
      label: "mu.vtype.layer",
      icon: "layers",
      params: ["default", "types", "levels", "depth", "most", "mostUnder", "under", "match"],
      sample: { default: [] },
      defaultControl: "layer",
      defaultValue: (p) => (Array.isArray(p.default) ? coerceLayer(JSON.parse(JSON.stringify(p.default))) : []),
      coerce: (value) => coerceLayer(value),
      // A preset of a layer is one whose nodes are of what its depths take (`types`, `levels`, `under`, `depth`, `match`).
      presetFits: (value, p) => layerShapeFits(coerceLayer(value), p),
      format: (value) => t("mu.value.entries", { n: countLayer(Array.isArray(value) ? value : []) }),
      methods: {
        nodes: (p) => coerceLayer(p.get()),
        find: (p, id) => findLayer(p.nodes(), id),
        // The types a node at this depth may be: [] means none may go there (too deep). `room: true` asks for a
        // node more: without the types the tree holds as many of as it takes. `parent`: the id of the node it
        // goes under ("" at the top), for a layer that says what goes `under` a type.
        typesAt: (p, depth, { room = false, parent = "" } = {}) => {
          const holder = parent ? (findLayer(p.nodes(), parent) || {}).node || null : null;
          const siblings = parent ? holder?.children || [] : p.nodes();
          return layerTypesAt(p.params, depth, p.params.under && parent ? holder?.type || "" : "").filter((type) => {
            const most = room && p.params.most ? Number(p.params.most[type]) || 0 : 0;
            const mostUnder = room && p.params.mostUnder ? Number(p.params.mostUnder[type]) || 0 : 0;
            return (!most || countLayerOf(p.nodes(), type) < most) && (!mostUnder || siblings.filter((one) => one.type === type).length < mostUnder);
          });
        },
        // Whether a node of `type` holding `value` may be in this layer (its `match`).
        fits: (p, type, value) => layerFits(p.params, type, value),
        // Whether nodes may go under this one: a type says with `layerHolds(value)` (every node may when it does not).
        holds: (p, node) => {
          const def = node && VALUE_TYPES[node.type];
          return def && typeof def.layerHolds === "function" ? Boolean(def.layerHolds(node.value)) : true;
        },
        // Where a new node would go, beside or under `id`: {parent, index, depth}.
        placeAt: (p, id, how) => layerPlace(p.nodes(), id, how),
        // A new node of `type`: its value is `value`, or the type's default. A type whose values bring
        // nodes of their own (a cell holding cells) says how with `layerNode(value)` -> {value, children}.
        blank: (p, type, value) => {
          const own = value === undefined ? defaultFor({ type }) : value;
          const made = VALUE_TYPES[type] && VALUE_TYPES[type].layerNode ? VALUE_TYPES[type].layerNode(own) : null;
          return { id: newLayerId(), type, value: made ? made.value : own, children: made ? coerceLayer(made.children) : [] };
        },
        // Whether a node is provided or under one (read-only, not saved).
        fixed: (p, id) => layerFixed(p.nodes(), id),
        // Whether a node stays where it is: provided, under what is provided, or pinned (see layerPinned).
        pinned: (p, id) => layerFixed(p.nodes(), id) || layerPinned(p.nodes(), id),
        insert: (p, place, node) => (layerFixed(p.nodes(), place.parent) ? false : p.set(withoutProvided(layerInsert(p.nodes(), place, { ...unpinned(node), provided: false })))),
        remove: (p, id) => (layerFixed(p.nodes(), id) || layerPinned(p.nodes(), id) ? false : p.set(withoutProvided(layerRemove(p.nodes(), id).nodes))),
        move: (p, id, place) => (layerFixed(p.nodes(), id) || layerPinned(p.nodes(), id) || layerFixed(p.nodes(), place.parent) ? false : p.set(withoutProvided(layerMove(p.nodes(), id, place)))),
        // A copy of the node and the nodes under it, with ids of their own, put at `place`. A value that names
        // nodes by id is told the new ones: its type's `layerCopied(value, ids)` -> value (`ids`: old -> new).
        copy: (p, id, place) => {
          const from = findLayer(p.nodes(), id);
          if (!from || layerFixed(p.nodes(), place.parent)) return false;
          const ids = {};
          // A copy of a provided node is the copier's own.
          const fresh = (node) => ({ ...unpinned(node), provided: false, id: (ids[node.id] = newLayerId()), children: (node.children || []).map(fresh) });
          const told = (node) => {
            const def = VALUE_TYPES[node.type];
            return { ...node, value: def && typeof def.layerCopied === "function" ? def.layerCopied(node.value, ids) : node.value, children: node.children.map(told) };
          };
          return p.set(withoutProvided(layerInsert(p.nodes(), place, told(fresh(JSON.parse(JSON.stringify(from.node)))))));
        },
        toggle: (p, id) => p.set(withoutProvided(layerMap(p.nodes(), id, (node) => ({ ...node, collapsed: !node.collapsed })))),
        setValue: (p, id, value) => (layerFixed(p.nodes(), id) ? false : p.set(withoutProvided(layerMap(p.nodes(), id, (node) => ({ ...node, value }))))),
        // The node's value as its type has it whole (`layerValue(node, layer)`: a cell with the cells under it; told
        // the layer, a value worked out of the whole tree and the item holding it), and that value put in its place:
        // what a port into the node reads and writes (`layerNode` parts it again).
        valueOf: (p, id) => {
          const found = findLayer(p.nodes(), id);
          if (!found) return undefined;
          const def = VALUE_TYPES[found.node.type];
          return def && typeof def.layerValue === "function" ? def.layerValue(found.node, p) : found.node.value;
        },
        replace: (p, id, value) =>
          !layerFixed(p.nodes(), id) &&
          p.set(withoutProvided(
            layerMap(p.nodes(), id, (node) => {
              const def = VALUE_TYPES[node.type];
              const made = def && typeof def.layerNode === "function" ? def.layerNode(value) : null;
              return made ? { ...node, value: made.value, children: coerceLayer(made.children) } : { ...node, value };
            })
          )),
      },
    },

    // One picture of an image list: { src } (the list keeps it as { id, value }). Carried as the picture it is
    // (its `src`), and put over by one -- the entry stays the same entry.
    picture: {
      label: "mu.vtype.picture",
      icon: "image",
      port: "image",
      presetNew: false,
      // `maxBytes`: how large a picture its image card takes in (the `image` type's default when not said).
      params: ["default", "maxBytes"],
      fields: { src: { type: "image" } },
      sample: { default: { src: "" } },
      defaultControl: "summary",
      // One of a list is drawn as an image input of its own (upload, drop, carry, take away): the list is a plain list.
      elementControl: "imageinput",
      defaultValue: () => ({ src: "" }),
      // A bare address is the picture at it.
      coerce: (value) => ({ src: typeof value === "string" ? value : value && typeof value === "object" && typeof value.src === "string" ? value.src : "" }),
      preset: { list: { label: "mu.vtype.imagelist", icon: "images" } },
      // As an image card edits one picture (see the `image` type's).
      methods: {
        src: (p) => (p.get() && p.get().src) || "",
        setSrc: (p, value) => p.set({ src: typeof value === "string" ? value : "" }),
        clear: (p) => p.set({ src: "" }),
        facts: (p) => imageFacts((p.get() && p.get().src) || ""),
        factsLine: (p) => describeImage(imageFacts((p.get() && p.get().src) || "")),
        maxBytes: (p) => p.params.maxBytes ?? 180 * 1024,
      },
      // A list of pictures is edited as a plain list, each picture its own card, and looked at one at a time
      // (the image card in pages).
      list: {
        defaultControl: "listof",
        preview: { control: "imagecard", edit: "listof", options: { value: { bind: "value" } } },
        format: (value) => t("mu.value.pictures", { n: imageSrcsOf(value).length }),
      },
      format: (value) => (value && value.src ? t("mu.vtype.picture") : "—"),
      portRead: (value) => value.src,
      portWrite: (value, _kind, held) => (held ? { src: typeof value === "string" ? value : "" } : value),
    },

    // A picture and the frame of a video it goes at: { src, frame } (a video's keyframes, MiniMax H3's). One of a
    // list is drawn as an image card whose bar holds the frame; carried as the picture it is, and put over by one
    // -- the frame stays.
    keyframe: {
      label: "mu.vtype.keyframe",
      icon: "image",
      port: "image",
      presetNew: false,
      params: ["default", "maxBytes"],
      fields: { src: { type: "image" }, frame: { type: "number" } },
      sample: { default: { src: "", frame: 24 } },
      defaultControl: "summary",
      elementControl: "imageinput",
      defaultValue: () => ({ src: "", frame: 24 }),
      coerce: (value) => {
        const one = value && typeof value === "object" ? value : { src: value };
        const at = Number(one.frame);
        return { src: typeof one.src === "string" ? one.src : "", frame: Number.isFinite(at) && at >= 0 ? Math.round(at) : 24 };
      },
      preset: { list: { label: "mu.vtype.keyframelist", icon: "images" } },
      methods: {
        src: (p) => (p.get() && p.get().src) || "",
        setSrc: (p, value) => p.set({ ...(p.get() || {}), src: typeof value === "string" ? value : "" }),
        clear: (p) => p.set({ ...(p.get() || {}), src: "" }),
        facts: (p) => imageFacts((p.get() && p.get().src) || ""),
        factsLine: (p) => describeImage(imageFacts((p.get() && p.get().src) || "")),
        maxBytes: (p) => p.params.maxBytes ?? 180 * 1024,
        // The frame it goes at, for the image card's bar.
        frame: (p) => Number((p.get() && p.get().frame) ?? 0) || 0,
        setFrame: (p, value) => {
          const at = Math.max(0, Math.round(Number(value) || 0));
          p.set({ ...(p.get() || {}), frame: at });
        },
      },
      list: {
        defaultControl: "listof",
        preview: { control: "imagecard", edit: "listof", options: { value: { bind: "value" } } },
        format: (value) => t("mu.value.pictures", { n: imageSrcsOf(value).length }),
      },
      format: (value) => (value && value.src ? t("mu.value.keyframeAt", { n: Number(value.frame) || 0 }) : "—"),
      portRead: (value) => value.src,
      portWrite: (value, _kind, held) => (held ? { ...held, src: typeof value === "string" ? value : "" } : value),
    },

    // A picture, as one string that goes straight into an <img>: the picture
    // itself (a data URL, the bytes and their media type), where the library
    // keeps it (an address named by its content, backend/blobs.py), or an
    // address that serves it (what ComfyUI hands a run's output at, a file the
    // server hands out). Which of the three it is is read off the string, never
    // stored beside it.
    //
    // A picture a person puts in -- chooses, drops -- is turned into the first
    // by the control that takes it, so a saved value does not depend on a server
    // that may be gone; a saved library value has its addresses of the third
    // kind fetched into the first (see saveValue). A program's own output may
    // hold the third as it is. A path to a file is not one of these: it is a
    // `filepath`, and becomes one by the port conversion.
    //
    // `maxBytes` is how large a picture a control will take in; the value
    // travels whole in the layout and in a saved preset, and the library
    // refuses one past 256 KB, so the default stays under that once base64
    // has had its third. It does not apply to an address.
    image: {
      label: "mu.vtype.image",
      icon: "image",
      // A picture put down on its own is kept as the picture itself (an
      // address it came as is turned into one), in the image card -- the
      // same card that takes a picture in and shows one coming out.
      stash: "image",
      preview: { control: "imagecard", edit: "imageinput", options: { value: { bind: "value" } } },
      // Carried by its card's grip as a picture, and taken by the guides of a
      // card that is its port (paste, link, share); a card that is no port
      // takes one by its own paste guide (see imagecard).
      port: "image",
      params: ["default", "maxBytes"],
      sample: { default: "" },
      defaults: { maxBytes: 180 * 1024 },
      defaultControl: "imagebox",
      // How this type is made from a file's bytes, for a path pointing at one.
      // Declared here rather than known by the path type, so a plugin's own
      // binary type can say the same.
      fromBytes: (blob, name) => blobToDataUrl(blob, name),
      defaultValue: (p) => imageValue(p.default),
      coerce: (value) => imageValue(value),
      format: (value) => describeImage(imageFacts(value)) || (value ? String(value) : t("mu.value.noImage")),
      methods: {
        src: (p) => p.get(),
        setSrc: (p, value) => p.set(value),
        clear: (p) => p.set(""),
        // The picture's media type and decoded size, without decoding it.
        facts: (p) => imageFacts(p.get()),
        // The same as one short line ("PNG · 12.3 KB").
        factsLine: (p) => describeImage(imageFacts(p.get())),
        maxBytes: (p) => p.params.maxBytes,
      },
    },

    // Where a value is kept, rather than the value: a file on disk and the
    // value type of what is in it. The file is the data; this is only the
    // way to it, so the same file can be edited elsewhere and every path
    // pointing at it reads the new contents.
    //
    // The type travels with the path because a file does not say what it
    // holds -- `42` is a number, a percent or a weight depending on who wrote
    // it -- and it is also how saved paths are grouped: "the paths to
    // vectors" is the filter worth having. `of` pins it, for a property that
    // only wants files of one type (or of something derived from it).
    //
    // Reading the file needs fs:read, which is the item's to ask for. The
    // binding only borrows it: read() on an item without that permission
    // fails, the same as any other capability it never declared.
    path: {
      label: "mu.vtype.path",
      icon: "file-earmark-code",
      params: ["default", "of"],
      sample: { default: { type: "number", path: "samples/basic/number.json" } },
      defaultControl: "pathbox",
      defaultValue: (p) => pathValue(p.default, p),
      coerce: (value, p) => pathValue(value, p),
      groups: { label: "mu.field.pointsTo", of: (value) => (value && value.type) || "" },
      format: (value) =>
        value && value.path ? `${value.type} · ${value.path}` : t("mu.value.dash"),
      methods: {
        path: (p) => p.get().path,
        pointsTo: (p) => p.get().type,
        setPath: (p, path) => p.set({ ...p.get(), path: String(path ?? "") }),
        setPointsTo: (p, type) => p.set({ ...p.get(), type }),
        // The types a path may point at: anything whose values mean something
        // outside the layout, narrowed to `of` and what derives from it.
        typeOptions: (p) =>
          presetTypes()
            .filter(([name]) => name !== "path" && storable(name))
            .filter(([name]) => !p.params.of || derivesFrom(name, p.params.of))
            .map(([name, def]) => ({ value: name, label: def.label ? t(def.label) : name })),
        // The file, read and decoded as the type it is said to hold. `valid`
        // is whether that type's coercion left it alone -- a file that says
        // "abc" where a number was promised still loads, as a zero, and saying
        // so beats pretending it was fine.
        read: async (p) => {
          const { type, path } = p.get();
          if (!path) throw new Error(t("mu.status.noPath"));
          if (!p.api || !p.api.fs) throw new Error(`"${p.key}" needs fs:read to read its file`);
          // A type made from bytes (a picture) is fetched as bytes and handed
          // to the type to turn into its value; there is no text to show.
          const def = presetTypeDef(type);
          if (def && typeof def.fromBytes === "function") {
            const response = await fetch(p.api.fs.downloadUrl(path));
            if (!response.ok) {
              const body = await response.json().catch(() => ({}));
              throw new Error(body.error || `${response.status} ${response.statusText}`);
            }
            const parsed = await def.fromBytes(await response.blob(), path);
            const value = def.coerce ? def.coerce(parsed, paramsFor(presetSpecOf(type) || { type })) : parsed;
            return { path, text: "", type, value, valid: sameValue(value, parsed) && Boolean(value), problem: "" };
          }
          const file = await p.api.fs.read(path);
          return { path: file.path, text: file.content, type, ...decodeFile(type, file.content) };
        },
      },
    },

  });
  for (const [name, def] of Object.entries(BUILT_IN)) registerValueType(name, def);
  registerPortConversion("multitext", "text", (value) => pickLanguage(value));
  registerPortConversion("text", "multitext", (value) => coerceMultitext(String(value ?? "")));
  registerPortConversion("number", "text", (value) => (value === null || value === undefined || value === "" ? "" : String(value)));
  registerPortConversion("text", "number", (value) => {
    const n = Number(String(value ?? "").trim().replace(/,/g, ""));
    return String(value ?? "").trim() && Number.isFinite(n) ? n : null;
  });
  registerPortConversion("filepath", "text", (value) => String(value ?? ""));
  registerPortConversion("text", "filepath", (value) => String(value ?? "").trim());
}

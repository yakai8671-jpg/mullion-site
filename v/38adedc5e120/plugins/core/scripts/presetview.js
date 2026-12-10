/* Preset view -- what the preset screens share: the shape a value of a type is
 * held to, its blank, and the preview card they lead with (moved from
 * shell/builtins/presetview.js). Not a script of its own: the chooser and the
 * preset maker import it, and hand it the core and `describe` (useCore).
 *
 * Taking a preset (the chooser) and making one (the preset maker) are one
 * piece of work on one value, so both open on the same thing: a card showing
 * that value with the screen's main act as the card's primary button. A type
 * may say what its value looks like with `presetPreview(value)`, returning
 * {images, text}; without it the card is the value as the type formats it.
 */

let CORE = null;
let describe = null;
let GROUPING = null;
export function useCore(core, describeFn, grouping) {
  CORE = core;
  if (describeFn) describe = describeFn;
  if (grouping) GROUPING = grouping;
}

// What a spec says about where it is drawn rather than what its value is.
// A draft is drawn here, by this screen, so none of it carries over.
const PLACEMENT = ["control", "inner", "placed", "readonly", "compact", "read", "write", "label"];

// The shape a value is held to. From a property, that property's own
// parameters; from Home there is none, so the type's catalogue sample stands in.
export function shapeOf(type, target) {
  const def = CORE.presetTypeDef(type);
  const from = target ? target.spec : (def && def.sample) || {};
  // A list kept as a preset is described as a plain list of what it holds.
  const shape = { ...from, ...(CORE.presetSpecOf(type) || { type }) };
  // The sample's value is for showing the type off, not for starting from.
  if (!target) delete shape.default;
  PLACEMENT.forEach((key) => delete shape[key]);
  return shape;
}

export function blankOf(shape) {
  const def = CORE.presetTypeDef(shape.type);
  const value = def && def.defaultValue ? def.defaultValue(shape) : null;
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

// The row of the category tag a preset is filed under: `read`/`write` the list of its tags.
export function tagsRow({ api, key, type, read, write }) {
  return describe(
    {
      type: "string",
      control: "wordpick",
      choices: type ? GROUPING.tagsIn(type) : [],
      none: "mu.opt.presetTagNone",
      create: "mu.opt.presetTagNew",
      placeholder: "mu.placeholder.presetTag",
      read: () => read()[0] || "",
      write: (_api, value) => write(String(value || "").trim() ? [String(value).trim()] : []),
    },
    { api, key, label: CORE.t("mu.prop.presetTags") }
  );
}

// The value, in a line, as its type says it.
export function formatOf(type, shape, value) {
  if (value === null || value === undefined) return "-";
  return describe({ ...(shape && shape.type ? shape : CORE.presetSpecOf(type) || { type }), read: () => value }, {}).property.format();
}

// The value itself as far as it can be seen, in the card of its type: a picture, a recording and a text in the
// shell's own cards, anything else its pictures or its words in a card named by the type.
function valueCard({ key, type, shape, value, seen, text }) {
  const { NODES, t } = CORE;
  const def = CORE.presetTypeDef(type) || {};
  const spec = { ...(shape && shape.type ? shape : CORE.presetSpecOf(type) || { type }), readonly: true, read: () => value };
  const empty = value === null || value === undefined;
  const src = !seen && typeof value === "string" ? value : "";
  if (!seen && CORE.derivesFrom(spec.type, "image")) {
    const at = empty ? "" : describe(spec, {}).property.src?.() || src;
    return NODES.control(key, { control: "imagecard", images: at ? [at] : [], showSize: false, empty: t("mu.preview.nothing"), onPresets: null });
  }
  if (!seen && (spec.type === "audio" || spec.type === "video")) {
    return NODES.control(key, { control: `${spec.type}card`, src, empty: t("mu.preview.nothing"), onPresets: null });
  }
  // A colour: its swatch and code, as a row read only.
  if (!seen && CORE.derivesFrom(spec.type, "color")) {
    return NODES.props(key, [describe({ type: "color", readonly: true, read: () => value }, { key, label: def.label ? t(def.label) : type })]);
  }
  if (!seen && CORE.derivesFrom(spec.type, "string")) {
    return NODES.control(key, { control: "texteditor", desc: describe({ type: spec.type, readonly: true, read: () => src }, { key, label: def.label ? t(def.label) : type }) });
  }
  const images = seen && Array.isArray(seen.images) ? seen.images.filter(Boolean) : [];
  return NODES.card(
    key,
    "",
    [
      ...(images.length ? [NODES.control(`${key}-picture`, { control: "imagestage", images, showSize: false })] : []),
      NODES.control(`${key}-text`, { control: "prose", text }),
    ],
    [],
    { typeName: def.label ? t(def.label) : type }
  );
}

// The preview card: `title` over what the value is, and the screen's main act
// as the primary button. `tools` are the card's other buttons. With `inCard` the value is a card of its own in
// it (valueCard), and the card itself is the preset's: `typeName` is what its header says.
export function previewCard({ key, title, type, shape, value, primary, tools = [], content = [], sink = null, onDiscard = null, showValue = true, inCard = false, typeName = "" }) {
  const { NODES, t } = CORE;
  const def = CORE.presetTypeDef(type) || {};
  const seen = value === null || value === undefined ? null : typeof def.presetPreview === "function" ? def.presetPreview(value) : null;
  const text = seen && seen.text !== undefined ? String(seen.text) : formatOf(type, shape || CORE.presetSpecOf(type) || { type }, value);
  const images = seen && Array.isArray(seen.images) ? seen.images.filter(Boolean) : [];
  const line = describe({ type: "string", readonly: true, read: () => text }, { key: `${key}-text`, label: t("mu.field.value") });
  const children = [
    ...content,
    ...(inCard ? [valueCard({ key: `${key}-value`, type, shape, value, seen, text })] : []),
    ...(images.length && !inCard ? [NODES.control(`${key}-picture`, { control: "imagestage", images, showSize: false })] : []),
    ...(!showValue || inCard ? [] : [NODES.props(`${key}-text`, [line])]),
  ];
  return NODES.card(key, title, children, [...(primary ? [{ key: primary.key || "primary", primary: true, ...primary }] : []), ...tools], {
    icon: def.icon || "",
    ...(typeName ? { typeName } : { type }),
    ...(sink ? { sink } : {}),
    ...(onDiscard ? { onDiscard } : {}),
  });
}

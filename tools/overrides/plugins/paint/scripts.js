/* Paint -- the values, what the windows read of them, and the actions.
 *
 * The picture is one layer value (the canvas's `layers`), a tree of two levels: at the top the project (one
 * only: the sheet's size and paper, and the picture exported), under it the layers (paint.layer), drawn in
 * order (the last in front). A layer is its stack of modifiers, applied from the top down to make the layer's
 * picture: "create layer" makes a new empty one (its size, filled with its background colour, put over what
 * there was with its blend -- the normal blend puts it in place of what there was), "load image" puts a
 * picture over it (the strokes are painted into one: its pixels are an address of the library's), the filters
 * change what there is so far. "Transform" places the picture on the sheet (position, scale, rotation about
 * its middle, opacity, blend), wherever it stands. None of them changes the pixels kept.
 * The canvas owns the layers and the picked node's id and answers the picked node as `held`
 * ({ id, type, value }); the layer window shares the layers and the id, the layer edit window shares `held`
 * (and the layers, to export them) and edits the project or the layer's stack through it. The tool window
 * holds the tool and its settings (shared with the canvas); the tool settings window reaches them by an item
 * link to the tool window. The canvas
 * also keeps how it is looked at (`view`), its undo steps (`history`: which layer's pixels went from what to
 * what) and which outlines it draws (`outline`), all pressed from its card's bar. canvas.js draws and paints.
 * (Changed for the Pages site by tools/slim.mjs: colours keep their alpha, the colour picker is no tool any
 * more -- it is the colour card's eyedropper --, and the tool window holds the brush type too.) */

let t = (key) => key;
export function initialize({ core }) {
  t = core.t;
}

const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const text = (value) => String(value ?? "");
const list = (value) => (Array.isArray(value) ? value : []);
export const newId = (head) => `${head}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const numberIn = (value, min, max, fallback) => {
  const n = Number(value);
  return value !== "" && value !== null && Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

export const LAYER = "paint.layer";
export const PROJECT = "paint.project";
const isNode = (node) => node && typeof node === "object" && typeof node.id === "string" && node.id;

// ---- the tree -----------------------------------------------------------------------------------------
// The project node (the first at the top), or null.
export const projectOf = (value) => list(value).find((node) => isNode(node) && node.type === PROJECT) || null;
// The layers, in drawing order: those under the project.
export const layersOf = (value) => list(projectOf(value)?.children).filter((node) => isNode(node) && node.type === LAYER);
const findNode = (nodes, id) => {
  for (const node of list(nodes)) {
    if (!isNode(node)) continue;
    if (node.id === id) return node;
    const deeper = findNode(node.children, id);
    if (deeper) return deeper;
  }
  return null;
};
const mapNode = (nodes, id, change) => list(nodes).map((node) => (!isNode(node) ? node : node.id === id ? change(node) : { ...node, children: mapNode(node.children, id, change) }));

// The sheet the project says. A project kept before its size was one value has width and height.
const SHEET = [1024, 768];
const sizeOfProject = (v) => (Array.isArray(v.size) ? v.size : [v.width, v.height]);
const clampSize = (value, fallback) => Math.round(numberIn(value, 16, 4096, fallback));
export const sheetOf = (project) => {
  const v = record(project && project.value);
  const [w, h] = sizeOfProject(v);
  return { w: clampSize(w, SHEET[0]), h: clampSize(h, SHEET[1]), paper: HEX.test(text(v.paper)) ? v.paper : "" };
};
// A colour as the colour type keeps it: "#rrggbb", or "#rrggbbaa" when it is not fully opaque.
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const blankProject = () => ({ size: [...SHEET], paper: "#ffffff", output: "" });
export const projectNode = (children = []) => ({ id: newId("p"), type: PROJECT, value: blankProject(), children });

// ---- modifiers ------------------------------------------------------------------------------------------
// Each kind of filter: the CSS filter it is, its unit, and the amount it starts at.
export const MODIFIERS = {
  brightness: { unit: "%", start: 120, filter: (a) => `brightness(${a}%)` },
  contrast: { unit: "%", start: 130, filter: (a) => `contrast(${a}%)` },
  saturate: { unit: "%", start: 150, filter: (a) => `saturate(${a}%)` },
  hue: { unit: "°", start: 90, filter: (a) => `hue-rotate(${a}deg)` },
  blur: { unit: "px", start: 4, filter: (a) => `blur(${a}px)` },
  invert: { unit: "%", start: 100, filter: (a) => `invert(${Math.min(100, a)}%)` },
  grayscale: { unit: "%", start: 100, filter: (a) => `grayscale(${Math.min(100, a)}%)` },
  sepia: { unit: "%", start: 100, filter: (a) => `sepia(${Math.min(100, a)}%)` },
  shadow: { unit: "px", start: 8, filter: (a) => `drop-shadow(${a / 2}px ${a / 2}px ${a}px rgba(0,0,0,0.6))` },
};
export const CREATE = "create";
export const IMAGE = "image";
export const TRANSFORM = "transform";
const BLENDS = ["source-over", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "difference"];
const sizeOf = (value) => {
  const size = Array.isArray(value) ? value : SHEET;
  return [0, 1].map((i) => Math.round(numberIn(size[i], 1, 4096, SHEET[i])));
};

// A filter modifier as it is kept.
const filterMod = (value) => {
  const v = record(value);
  const kind = MODIFIERS[v.kind] ? v.kind : "brightness";
  const amount = numberIn(v.amount, 0, 1000, MODIFIERS[kind].start);
  return { id: text(v.id) || newId("m"), kind, amount, on: v.on !== false };
};
// "Create layer": a new empty picture -- its name (the first one's names the layer), size, background colour
// ("" for none) and the blend it is put over what there was with.
const createMod = (value) => {
  const v = record(value);
  return {
    id: text(v.id) || newId("m"),
    kind: CREATE,
    on: v.on !== false,
    name: text(v.name),
    size: sizeOf(v.size),
    fill: HEX.test(text(v.fill)) ? text(v.fill).toLowerCase() : "",
    blend: BLENDS.includes(v.blend) ? v.blend : "source-over",
  };
};
// "Load image": a picture put over what there is (at its top left), with its blend. Strokes paint into one.
const imageMod = (value) => {
  const v = record(value);
  return {
    id: text(v.id) || newId("m"),
    kind: IMAGE,
    on: v.on !== false,
    image: typeof v.image === "string" ? v.image : "",
    blend: BLENDS.includes(v.blend) ? v.blend : "source-over",
  };
};
// "Transform": where the layer is on the sheet, how big, how turned (about its middle), how faded, and the
// blend it goes onto the sheet with. (On the Pages site the position and the scale take any number typed --
// the scale from 0 --; the sliders go over less, see reachOf.)
const transformMod = (value) => {
  const v = record(value);
  return {
    id: text(v.id) || newId("m"),
    kind: TRANSFORM,
    on: v.on !== false,
    x: numberIn(v.x, -Infinity, Infinity, 0),
    y: numberIn(v.y, -Infinity, Infinity, 0),
    scale: numberIn(v.scale, 0, Infinity, 100),
    rotation: numberIn(v.rotation, -180, 180, 0),
    opacity: numberIn(v.opacity, 0, 100, 100),
    blend: BLENDS.includes(v.blend) ? v.blend : "source-over",
  };
};
// A layer keeps its stack as a list of { id, value }: the id is the list's (a stroke and an undo step name the
// "load image" they paint by it). Read, each is the modifier with its id beside its fields; kept, the id goes
// back to the list.
const isEntry = (one) => Boolean(one) && typeof one === "object" && typeof one.id === "string" && Object.hasOwn(one, "value") && Object.keys(one).every((key) => key === "id" || key === "value");
const readMod = (one) => (isEntry(one) ? { ...record(one.value), id: one.id } : record(one));
export const keptStack = (stack) =>
  list(stack).map((one) => {
    const { id, ...value } = record(one);
    return { id: text(id) || newId("m"), value };
  });
const modOf = (one) => (one.kind === CREATE ? createMod(one) : one.kind === IMAGE ? imageMod(one) : one.kind === TRANSFORM ? transformMod(one) : filterMod(one));
// A layer's stack, in order. Kept before: a "create layer" with the pixels in it gives them to a "load image"
// after it, and its blend and opacity (the layer's onto the sheet) to the transform; a layer kept before
// there was a stack gives its own settings so.
export const stackOf = (layerValue) => {
  const v = record(layerValue);
  const mods = list(v.modifiers).map(readMod);
  const before = !mods.length && (v.name !== undefined || v.image !== undefined) ? [{ kind: CREATE, id: "c0", name: v.name, on: v.visible, opacity: v.opacity, blend: v.blend, image: text(v.image) || "-" }] : mods;
  const out = [];
  let carried = null;
  for (const one of before) {
    // (Every record has every field of the type, so only the pixels tell an old one.)
    const old = one.kind === CREATE && typeof one.image === "string" && one.image !== "";
    if (!old) {
      out.push(modOf(one));
      continue;
    }
    const made = createMod({ ...one, blend: "source-over" });
    out.push(made);
    if (one.image !== "-") out.push(imageMod({ id: `${made.id}-image`, image: one.image }));
    carried = carried || { opacity: one.opacity, blend: one.blend, id: made.id };
    if (one.on === false) out.push(transformMod({ id: `${made.id}-hidden`, opacity: 0 }));
  }
  if (carried && (Number(carried.opacity ?? 100) !== 100 || (carried.blend && carried.blend !== "source-over"))) {
    const at = out.findIndex((one) => one.kind === TRANSFORM);
    if (at >= 0) out[at] = { ...out[at], blend: out[at].blend !== "source-over" ? out[at].blend : BLENDS.includes(carried.blend) ? carried.blend : "source-over" };
    else out.push(transformMod({ id: `${carried.id}-place`, opacity: carried.opacity, blend: carried.blend }));
  }
  return out;
};
// Where a stroke on a layer with no "load image" puts the one it makes: after the last "create layer".
export const imageSlotOf = (stack) => {
  let at = 0;
  list(stack).forEach((one, i) => {
    if (one.kind === CREATE) at = i + 1;
  });
  return at;
};
// The "load image" strokes go into: the last one that is on, or none.
export const paintedOf = (stack) => [...list(stack)].reverse().find((one) => one.kind === IMAGE && one.on) || null;
// The transforms that are on, as one: moved by their sum, scaled by their product, turned by their sum; the
// last blend that is not the normal one.
const placeOf = (mods) =>
  mods
    .filter((one) => one.kind === TRANSFORM && one.on)
    .reduce(
      (all, one) => ({
        x: all.x + one.x,
        y: all.y + one.y,
        scale: all.scale * (one.scale / 100),
        rotation: all.rotation + one.rotation,
        alpha: all.alpha * (one.opacity / 100),
        blend: one.blend !== "source-over" ? one.blend : all.blend,
      }),
      { x: 0, y: 0, scale: 1, rotation: 0, alpha: 1, blend: "source-over" }
    );
// The layer's pixels onto the sheet, as a matrix [a, b, c, d, e, f] (sheet = M · layer): moved, then scaled
// and turned about the layer's middle.
export const matrixOf = (size, place) => {
  const { w, h } = size;
  const r = (place.rotation * Math.PI) / 180;
  const a = Math.cos(r) * place.scale;
  const b = Math.sin(r) * place.scale;
  const cx = place.x + w / 2;
  const cy = place.y + h / 2;
  return [a, b, -b, a, cx - a * (w / 2) + b * (h / 2), cy - b * (w / 2) - a * (h / 2)];
};
// Sheet coordinates back to the layer's.
export const invertOf = ([a, b, c, d, e, f]) => {
  const det = a * d - b * c || 1;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
};
export const apply = ([a, b, c, d, e, f], p) => ({ x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f });
// How a layer is drawn: its size (the last "create layer"'s that is on, else the sheet's), the modifiers that
// are on in order (`stack`), its opacity (0-1) and blend onto the sheet, and where it is (`place`, and as a
// `matrix`).
export const drawOf = (layerValue, sheet = null) => {
  const stack = stackOf(layerValue).filter((one) => one.on);
  const made = [...stack].reverse().find((one) => one.kind === CREATE);
  const place = placeOf(stack);
  const size = made ? { w: made.size[0], h: made.size[1] } : { w: (sheet && sheet.w) || SHEET[0], h: (sheet && sheet.h) || SHEET[1] };
  return { stack, alpha: place.alpha, blend: place.blend, size, place, matrix: matrixOf(size, place) };
};
// The filter of one filter modifier.
const filterText = (one) => MODIFIERS[one.kind].filter(filterMod(one).amount);
// The filter a list of modifiers makes ("none" without any).
export const filterOf = (modifiers) =>
  list(modifiers).map(record).filter((one) => MODIFIERS[one.kind] && one.on !== false).map(filterText).join(" ") || "none";
// The layer's picture: its stack applied from the top down onto a canvas of its size. `pictureOf(mod)` gives
// a "load image"'s picture (or null). Answers null when nothing is made or loaded.
export function layerPicture(draw, pictureOf) {
  const { w, h } = draw.size;
  const out = new OffscreenCanvas(w, h);
  const g = out.getContext("2d");
  let any = false;
  for (const one of draw.stack) {
    if (one.kind === CREATE) {
      // The normal blend puts the new picture in place of what there was; the others put it over.
      g.save();
      if (one.blend === "source-over") g.clearRect(0, 0, w, h);
      g.globalCompositeOperation = one.blend;
      if (one.fill) {
        g.fillStyle = one.fill;
        g.fillRect(0, 0, w, h);
      }
      g.restore();
      any = true;
    } else if (one.kind === IMAGE) {
      const picture = pictureOf(one);
      if (!picture) continue;
      g.save();
      g.globalCompositeOperation = one.blend;
      g.drawImage(picture, 0, 0);
      g.restore();
      any = true;
    } else if (MODIFIERS[one.kind] && any) {
      const was = new OffscreenCanvas(w, h);
      was.getContext("2d").drawImage(out, 0, 0);
      g.clearRect(0, 0, w, h);
      g.save();
      g.filter = filterText(one);
      g.drawImage(was, 0, 0);
      g.restore();
    }
  }
  return any ? out : null;
}

// A new layer: "create layer" (with its pixels in a "load image" when it has them) and a transform that
// leaves it where it is.
const layerValue = ({ image, imageId, ...base }) => ({
  modifiers: keptStack([createMod(base), ...(image !== undefined ? [imageMod({ id: imageId, image })] : []), transformMod({})]),
});
// A layer's name: its first "create layer"'s.
const layerName = (v) => text((stackOf(v).find((one) => one.kind === CREATE) || {}).name);

// ---- values -------------------------------------------------------------------------------------------
const heldOf = (value) =>
  value && typeof value === "object" && typeof value.id === "string" && value.id ? { id: value.id, type: text(value.type), value: record(value.value) } : null;

// Every field of a modifier, as the type keeps it (what an offer must be).
const WHOLE = { kind: "brightness", amount: 120, on: true, name: "", size: [...SHEET], fill: "", blend: "source-over", image: "", x: 0, y: 0, scale: 100, rotation: 0, opacity: 100, title: "", reachX: [-SHEET[0], SHEET[0]], reachY: [-SHEET[1], SHEET[1]] };

export const types = {
  "paint.project": {
    layerHolds: () => true,
    layerText: () => t("paint.vtype.project"),
    layerLabel: (v) => {
      const { w, h } = sheetOf({ value: v });
      return `${w} × ${h}`;
    },
  },
  "paint.layer": {
    layerHolds: () => false,
    layerText: (v) => layerName(v) || t("paint.layer.unnamed"),
    layerLabel: (v) => {
      const mods = stackOf(v).filter((m) => m.on && MODIFIERS[m.kind]).length;
      return mods ? t("paint.layer.mods", { n: mods }) : "";
    },
  },
  "paint.modifier": {
    format: (v) => {
      const one = record(v);
      if (one.kind === CREATE || one.kind === IMAGE || one.kind === TRANSFORM) return t(`paint.mod.${one.kind}`);
      const mod = filterMod(one);
      return `${t(`paint.mod.${mod.kind}`)} ${mod.amount}${MODIFIERS[mod.kind].unit}`;
    },
    // One to start from for each kind (the add button of the stack asks which). Each is whole (every field of the
    // type), as the type would keep it.
    offers: () =>
      [[CREATE, 0], [IMAGE, 0], [TRANSFORM, 0], ...Object.entries(MODIFIERS).map(([kind, one]) => [kind, one.start])].map(([kind, amount]) => ({
        id: `kind:${kind}`,
        name: t(`paint.mod.${kind}`),
        value: { ...WHOLE, size: [...SHEET], kind, amount },
      })),
  },
  "paint.held": {
    coerce: heldOf,
    format: (v) => {
      const held = heldOf(v);
      if (!held) return "—";
      return held.type === PROJECT ? t("paint.vtype.project") : layerName(held.value) || t("paint.layer.unnamed");
    },
  },
};

// The held node a window shares: the share is the item's api's to give, so the last one is kept for a read
// or a write that comes without it (a grip's, a link's).
const shares = new Map();
const shareOf = (api, item) => {
  if (!api || !api.props) return shares.get(item.id) || null;
  const shared = api.props.shared("held") || null;
  shares.set(item.id, shared);
  return shared;
};
const heldIn = (api, item) => {
  const shared = shareOf(api, item);
  return heldOf(shared ? shared.read() : item.props.held);
};
const putHeld = (api, item, held) => {
  const shared = shareOf(api, item);
  if (shared) shared.write(held);
  else item.props.held = held;
};
const heldLayer = (api, item) => {
  const held = heldIn(api, item);
  return held && held.type === LAYER ? held : null;
};
const heldProject = (api, item) => {
  const held = heldIn(api, item);
  return held && held.type === PROJECT ? held : null;
};

// The stack as the layer edit window lists it: each with its title, kept by the list as { id, value }. Each is
// whole (every field of the type, those of other kinds at their starting values), as the type would keep it:
// so a step kept as a preset from its card is one the type takes back (only its own kind's fields are kept
// in the layer).
// A transform's position sliders go from where the layer (at 100%, not turned) is wholly off the sheet on one
// side to where it is wholly off on the other: from minus the layer's width to the sheet's width (-W to +W
// where the layer is the sheet's size), and so for the height. Shown with each step, not kept.
const reachOf = (layerValue, sheet) => {
  const { size } = drawOf(layerValue, sheet);
  const w = sheet ? sheet.w : size.w;
  const h = sheet ? sheet.h : size.h;
  return { reachX: [-size.w, w], reachY: [-size.h, h] };
};
const shownMod = ({ id, ...one }, reach = {}) => ({ id, value: { ...WHOLE, size: [...SHEET], ...one, ...reach, title: t(`paint.mod.${one.kind}`) } });
const keptMod = (one) => {
  const { title, reachX, reachY, ...rest } = readMod(one);
  return rest;
};
// The layers the layer edit window shares with the canvas (to export them), and so the sheet.
const sheetIn = (api, item) => {
  const shared = api && api.props && typeof api.props.shared === "function" ? api.props.shared("layers") : null;
  const project = projectOf(shared ? shared.read() : item.props.layers);
  return project ? sheetOf(project) : null;
};
const projectValue = (v) => {
  const { width, height, ...rest } = { ...blankProject(), ...record(v) };
  return { ...rest, size: sizeOfProject({ size: record(v).size, width, height }).map((n, i) => clampSize(n, SHEET[i])) };
};
const historyOf = (value) => ({ past: list(record(value).past), future: list(record(value).future) });
const OUTLINES = ["picked", "all", "names"];

export const derived = {
  // The canvas: its picked node, as { id, type, value }; written by the windows that share it.
  "paint.held": {
    read: (_api, item) => {
      const node = findNode(item.props.layers, item.props.picked);
      return node ? { id: node.id, type: node.type, value: record(node.value) } : null;
    },
    write: (_api, value, item) => {
      const held = heldOf(value);
      if (!held) item.props.picked = "";
      else if (findNode(item.props.layers, held.id)) item.props.layers = mapNode(item.props.layers, held.id, (node) => ({ ...node, value: held.value }));
    },
  },
  "paint.toolTiles": () =>
    [
      ["brush", "brush"],
      ["eraser", "eraser"],
      ["fill", "paint-bucket"],
    ].map(([value, icon]) => ({ value, icon, label: t(`paint.tool.${value}`), title: t(`paint.tool.${value}`) })),
  // The layer edit window: what is held ("paint.project", "paint.layer" or "").
  "paint.heldType": (api, item) => heldIn(api, item)?.type || "",
  // The held layer's stack ("create layer" first, kept first).
  "paint.mods": {
    read: (api, item) => {
      const held = heldLayer(api, item);
      if (!held) return [];
      const reach = reachOf(held.value, sheetIn(api, item));
      return stackOf(held.value).map((one) => shownMod(one, reach));
    },
    write: (api, value, item) => {
      const held = heldLayer(api, item);
      if (held) putHeld(api, item, { ...held, value: { ...held.value, modifiers: keptStack(stackOf({ modifiers: list(value).map(keptMod) })) } });
    },
  },
  // The canvas's bar: whether there is a step to undo or redo, and the outline options as the popup ticks them.
  "paint.noUndo": (_api, item) => !historyOf(item.props.history).past.length,
  "paint.noRedo": (_api, item) => !historyOf(item.props.history).future.length,
  "paint.outlineItems": (_api, item) => {
    const on = list(item.props.outline);
    return OUTLINES.map((value) => ({ value, label: t(`paint.outline.${value}`), checked: on.includes(value) }));
  },
};
// The tool settings window: the tool and its settings are the tool window's, reached by its item link `tools`
// (unlinked, there is no tool and nothing to set).
const toolsOf = (api, item) => {
  const linked = api && api.items && item?.props?.tools ? api.items.get(item.props.tools) : null;
  return linked && linked.type === "paint.tools" ? linked : null;
};
const linkedValue = (entry, key) => {
  if (!entry) return undefined;
  if (entry.props) return entry.props[key];
  return list(entry.properties).find((one) => one.key === key)?.value;
};
const TOOL_SETTINGS = { brush: "round", color: "#202020", size: 12, tolerance: 32 };
derived["paint.linked.tool"] = (api, item) => text(linkedValue(toolsOf(api, item), "tool"));
for (const [key, fallback] of Object.entries(TOOL_SETTINGS)) {
  derived[`paint.linked.${key}`] = {
    read: (api, item) => linkedValue(toolsOf(api, item), key) ?? fallback,
    write: (api, value, item) => {
      const tools = toolsOf(api, item);
      if (tools) api.items.set(tools.id, key, value);
    },
  };
}
// The held project's settings, one each.
for (const key of ["size", "paper", "output"]) {
  derived[`paint.project.${key}`] = {
    read: (api, item) => {
      const held = heldProject(api, item);
      return (held ? projectValue(held.value) : blankProject())[key];
    },
    write: (api, value, item) => {
      const held = heldProject(api, item);
      if (held) putHeld(api, item, { ...held, value: { ...projectValue(held.value), [key]: value } });
    },
  };
}

// ---- the picture as one -------------------------------------------------------------------------------
// The layers drawn together on the sheet; `pictureOf(node, draw)` gives the picture of a layer (or null).
export function paintSheet(g, layers, sheet, pictureOf) {
  g.clearRect(0, 0, sheet.w, sheet.h);
  if (sheet.paper) {
    g.fillStyle = sheet.paper;
    g.fillRect(0, 0, sheet.w, sheet.h);
  }
  for (const node of layersOf(layers)) {
    const draw = drawOf(node.value, sheet);
    const picture = pictureOf(node, draw);
    if (!picture) continue;
    g.save();
    g.globalAlpha = draw.alpha;
    g.globalCompositeOperation = draw.blend;
    g.transform(...draw.matrix);
    g.drawImage(picture, 0, 0);
    g.restore();
  }
}
const loadPicture = async (src) => createImageBitmap(await (await fetch(src)).blob());
const asDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
async function flatten(layers) {
  const sheet = sheetOf(projectOf(layers));
  const pictures = new Map();
  for (const node of layersOf(layers)) {
    for (const one of drawOf(node.value, sheet).stack) {
      if (one.kind === IMAGE && one.image) pictures.set(`${node.id}/${one.id}`, await loadPicture(one.image).catch(() => null));
    }
  }
  const canvas = new OffscreenCanvas(sheet.w, sheet.h);
  paintSheet(canvas.getContext("2d"), layers, sheet, (node, draw) => layerPicture(draw, (one) => pictures.get(`${node.id}/${one.id}`) || null));
  return asDataUrl(await canvas.convertToBlob({ type: "image/png" }));
}

// ---- actions ------------------------------------------------------------------------------------------
const layerNode = (id, value) => ({ id, type: LAYER, value, children: [] });
const UNDO_STEPS = 30;
export const ZOOM = [0.1, 32];
export const viewOf = (value) => {
  const v = record(value);
  return { zoom: numberIn(v.zoom, ZOOM[0], ZOOM[1], 1), x: numberIn(v.x, -1e6, 1e6, 0), y: numberIn(v.y, -1e6, 1e6, 0) };
};
// The layers with the pixels of this layer's "load image" `mod` changed; one that is not there (a stroke on a
// layer without one) is put after the last "create layer".
const withPixels = (layers, id, mod, image) =>
  mapNode(layers, id, (one) => {
    const stack = stackOf(one.value);
    const modifiers = stack.some((m) => m.id === mod)
      ? stack.map((m) => (m.id === mod ? { ...m, image } : m))
      : [...stack.slice(0, imageSlotOf(stack)), imageMod({ id: mod, image }), ...stack.slice(imageSlotOf(stack))];
    return { ...one, value: { ...record(one.value), modifiers: keptStack(modifiers) } };
  });
const pixelsIn = (node, mod) => text((stackOf(node.value).find((m) => m.id === mod) || {}).image);

export const actions = {
  "paint.pick": { run: ({ value }) => ({ picked: text(value) }) },
  "paint.color": { run: ({ value }) => (HEX.test(text(value)) ? { color: text(value).toLowerCase() } : {}) },
  "paint.tool": { run: ({ value }) => (["brush", "eraser", "fill"].includes(value) ? { tool: value } : {}) },
  // A stroke ended: the new pixels of the layer's "load image" `mod` (made when the layer has none). A layer
  // the canvas painted on before there was one is made here (the sheet's size), in front (last) under the
  // project (made too when there is none), and picked. Each is kept as an undo step (the layer, the "load
  // image", its pixels before and after).
  "paint.stroke": {
    run: ({ layers, history, edit }) => {
      const { layer, mod, image, create } = record(edit);
      if (typeof layer !== "string" || !layer || typeof mod !== "string" || !mod || typeof image !== "string") return {};
      const node = findNode(layers, layer);
      const steps = historyOf(history);
      const kept = (before) => ({ past: [...steps.past, { layer, mod, before, after: image }].slice(-UNDO_STEPS), future: [] });
      if (node && node.type === LAYER) {
        // A stroke that changed nothing (off the layer's pixels) is no step.
        const before = pixelsIn(node, mod);
        return before === image ? {} : { layers: withPixels(layers, layer, mod, image), history: kept(before) };
      }
      if (node || !create) return {};
      const name = t("paint.layer.numbered", { n: layersOf(layers).length + 1 });
      const project = projectOf(layers);
      const sheet = sheetOf(project);
      const made = layerNode(layer, layerValue({ name, image, imageId: mod, size: [sheet.w, sheet.h] }));
      const next = project
        ? mapNode(layers, project.id, (one) => ({ ...one, children: [...list(one.children), made], collapsed: false }))
        : [projectNode([made]), ...list(layers)];
      return { layers: next, picked: layer, history: kept("") };
    },
  },
  // A step back (direction -1) or forward (1): the layer's pixels as they were before, or after. A step of a
  // layer that is gone is passed over.
  "paint.history": {
    run: ({ layers, history, direction }) => {
      const steps = historyOf(history);
      const [from, to] = direction > 0 ? ["future", "past"] : ["past", "future"];
      const left = [...steps[from]];
      while (left.length) {
        const one = record(left.pop());
        const node = findNode(layers, text(one.layer));
        if (!node || node.type !== LAYER) continue;
        const image = text(direction > 0 ? one.after : one.before);
        // (A step kept before a layer had "load image"s was of its "create layer"'s pixels: the one made of them.)
        const mod = text(one.mod) || `${text((stackOf(node.value).find((m) => m.kind === CREATE) || {}).id)}-image`;
        return { layers: withPixels(layers, node.id, mod, image), history: { [from]: left, [to]: [...steps[to], one] } };
      }
      return { history: { ...steps, [from]: [] } };
    },
  },
  // The view: `by` times the zoom about the middle, or (0) the sheet fitted again.
  "paint.zoom": {
    run: ({ view, by }) => {
      const v = viewOf(view);
      if (!(by > 0)) return { view: { zoom: 1, x: 0, y: 0 } };
      const zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], v.zoom * by));
      const k = zoom / v.zoom;
      return { view: { zoom, x: v.x * k, y: v.y * k } };
    },
  },
  "paint.view": { run: ({ value }) => ({ view: viewOf(value) }) },
  // The outline options as the popup ticks them; "the picked layer" and "every layer" are one or the other.
  "paint.outline": {
    run: ({ outline, value }) => {
      const was = list(outline);
      let next = list(value).filter((one) => OUTLINES.includes(one));
      if (next.includes("picked") && next.includes("all")) next = next.filter((one) => one !== (was.includes("all") ? "all" : "picked"));
      return { outline: next };
    },
  },
  // The picture as one, kept as a file: the project's picture, for any other app to take.
  "paint.export": {
    ready: ({ layers }) => (projectOf(layers) ? [] : ["paint.status.noProject"]),
    async run({ layers }, { api }) {
      const data = await flatten(layers);
      const address = api.store && api.store.keepFile ? await api.store.keepFile(data).catch(() => data) : data;
      return { output: address };
    },
  },
  "paint.mod.add": {
    ready: ({ heldType }) => (heldType === LAYER ? [] : ["paint.status.noLayer"]),
    // (A new value: the list gives it its id.)
    run: ({ mods, value }) => {
      const { id, ...made } = modOf(record(value));
      return { mods: [...list(mods), made] };
    },
  },
  // The one the list keeps under `id`, turned off or on.
  "paint.mod.toggle": {
    run: ({ mods, id }) => ({ mods: list(mods).map((one) => (isEntry(one) && one.id === id ? { id, value: { ...record(one.value), on: record(one.value).on === false } } : one)) }),
  },
};

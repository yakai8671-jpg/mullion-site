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
};
export const CREATE = "create";
export const IMAGE = "image";
export const TRANSFORM = "transform";
// (Added for the Pages site by tools/slim.mjs: "lighter" is AviUtl's add, "luminosity" its luminance; and
// AviUtl's subtract, colour difference, shadow and light-dark, which blendOnto works out pixel by pixel.)
const BLENDS = ["source-over", "lighter", "subtract", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "difference", "luminosity", "color-diff", "linear-burn", "linear-light"];
const sizeOf = (value) => {
  const size = Array.isArray(value) ? value : SHEET;
  return [0, 1].map((i) => Math.round(numberIn(size[i], 1, 4096, SHEET[i])));
};

// ---- effects with settings of their own (added for the Pages site by tools/slim.mjs) --------------------
// The filters above have one amount each. These, after AviUtl's filters, have fields of their own: each says
// how each field is read (and what it starts at), and how it changes the layer's picture so far (`apply`,
// on the canvas in place) -- or, for one that makes the picture bigger (`grow`), where the bigger picture
// stands in the layer's pixels and how it is painted from the one before (`paint`).
const num = (min, max, start) => ({ read: (v) => numberIn(v, min, max, start), start });
const whole = (min, max, start) => ({ read: (v) => Math.round(numberIn(v, min, max, start)), start });
const bool = (start) => ({ read: (v) => (typeof v === "boolean" ? v : start), start });
const hue = (start) => ({ read: (v) => (HEX.test(text(v)) ? text(v).toLowerCase() : start), start });
const pick = (options, start) => ({ read: (v) => (options.includes(v) ? v : start), start });
const canvasOf = (w, h) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
const copyOf = (c) => {
  const out = canvasOf(c.width, c.height);
  out.getContext("2d").drawImage(c, 0, 0);
  return out;
};
// A colour with its alpha times k, as CSS.
const rgba = (hex, k = 1) => {
  const n = HEX.test(text(hex)) ? hex.slice(1) : "000000";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16));
  const a = n.length === 8 ? parseInt(n.slice(6, 8), 16) / 255 : 1;
  return `rgba(${r},${g},${b},${a * k})`;
};
// AviUtl's aspect ratio (-100 to 100): above 0 narrower, below 0 lower.
export const aspectOf = (a) => [a > 0 ? 1 - a / 100 : 1, a < 0 ? 1 + a / 100 : 1];
// The most a side of a layer's picture may grow to.
const MOST = 8192;
const turn = (deg) => (deg * Math.PI) / 180;
// A shape of the mask, about (0, 0), its corners on a circle of radius r.
const figurePath = (figure, r) => {
  const path = new Path2D();
  if (figure === "circle") path.arc(0, 0, r, 0, Math.PI * 2);
  else if (figure === "rect") path.rect(-r, -r, 2 * r, 2 * r);
  else {
    const star = figure === "star";
    const n = star ? 10 : { triangle: 3, pentagon: 5, hexagon: 6 }[figure] || 3;
    for (let i = 0; i < n; i++) {
      const rr = star && i % 2 ? r * 0.382 : r;
      const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
      path[i ? "lineTo" : "moveTo"](Math.cos(a) * rr, Math.sin(a) * rr);
    }
    path.closePath();
  }
  return path;
};
export const EFFECTS = {
  // シャドー: the shadow's offset, density (%), spread and colour. (One kept before had an amount only.)
  shadow: {
    fields: { dx: num(-Infinity, Infinity, 4), dy: num(-Infinity, Infinity, 4), density: num(0, 100, 60), spread: num(0, Infinity, 8), color: hue("#000000") },
    old: (v) => (v.dx === undefined && v.amount !== undefined ? { dx: Number(v.amount) / 2 || 0, dy: Number(v.amount) / 2 || 0, spread: Number(v.amount) || 0 } : {}),
    // It makes the picture bigger by the shadow's reach (the blur reaches about one and a half times its
    // spread), as AviUtl's does.
    grow(m, r) {
      const reach = Math.ceil(m.spread * 1.5);
      const [left, right] = [Math.max(0, Math.round(reach - m.dx)), Math.max(0, Math.round(reach + m.dx))];
      const [top, bottom] = [Math.max(0, Math.round(reach - m.dy)), Math.max(0, Math.round(reach + m.dy))];
      const w = Math.min(MOST, r.w + left + right);
      const h = Math.min(MOST, r.h + top + bottom);
      return { x: r.x - Math.min(left, w - r.w), y: r.y - Math.min(top, h - r.h), w, h };
    },
    paint(g, old, m, r, next) {
      g.filter = `drop-shadow(${m.dx}px ${m.dy}px ${m.spread}px ${rgba(m.color, m.density / 100)})`;
      g.drawImage(old, r.x - next.x, r.y - next.y);
      g.filter = "none";
    },
  },
  // 単色化: the picture in one colour, keeping its lightness or not, by a strength (%).
  monochrome: {
    fields: { strength: num(0, 100, 100), color: hue("#ffffff"), keepLuma: bool(true) },
    apply(c, m) {
      const tint = canvasOf(c.width, c.height);
      const t = tint.getContext("2d");
      if (m.keepLuma) {
        t.drawImage(c, 0, 0);
        t.globalCompositeOperation = "color";
      }
      t.fillStyle = m.color;
      t.fillRect(0, 0, c.width, c.height);
      t.globalCompositeOperation = "destination-in";
      t.drawImage(c, 0, 0);
      const g = c.getContext("2d");
      g.save();
      g.globalAlpha = m.strength / 100;
      g.globalCompositeOperation = "source-atop";
      g.drawImage(tint, 0, 0);
      g.restore();
    },
  },
  // グラデーション: from one colour to another, along a line at an angle or out from a middle, over a width,
  // put on the picture with a blend, by a strength (%).
  gradient: {
    fields: {
      strength: num(0, 100, 100),
      cx: num(-Infinity, Infinity, 0),
      cy: num(-Infinity, Infinity, 0),
      angle: num(-360, 360, 0),
      band: num(0, Infinity, 100),
      form: pick(["line", "circle"], "line"),
      blend: pick(BLENDS, "source-over"),
      colorA: hue("#ffffff"),
      colorB: hue("#000000"),
    },
    apply(c, m) {
      const { width: w, height: h } = c;
      const mx = w / 2 + m.cx;
      const my = h / 2 + m.cy;
      const over = canvasOf(w, h);
      const o = over.getContext("2d");
      let grad;
      if (m.form === "circle") grad = o.createRadialGradient(mx, my, 0, mx, my, Math.max(0.5, m.band));
      else {
        const half = Math.max(0.25, m.band / 2);
        const [dx, dy] = [-Math.sin(turn(m.angle)), Math.cos(turn(m.angle))];
        grad = o.createLinearGradient(mx - dx * half, my - dy * half, mx + dx * half, my + dy * half);
      }
      grad.addColorStop(0, rgba(m.colorA));
      grad.addColorStop(1, rgba(m.colorB));
      o.fillStyle = grad;
      o.fillRect(0, 0, w, h);
      const was = copyOf(c);
      const g = c.getContext("2d");
      blendOnto(g, m.blend, (b) => {
        b.globalAlpha = m.strength / 100;
        b.drawImage(over, 0, 0);
      });
      g.save();
      g.globalCompositeOperation = "destination-in";
      g.drawImage(was, 0, 0);
      g.restore();
    },
  },
  // モザイク: squares of a size, each one colour.
  mosaic: {
    fields: { span: num(1, 4096, 12) },
    apply(c, m) {
      if (m.span <= 1) return;
      const { width: w, height: h } = c;
      const small = canvasOf(Math.ceil(w / m.span), Math.ceil(h / m.span));
      const s = small.getContext("2d");
      s.imageSmoothingQuality = "high";
      s.drawImage(c, 0, 0, w, h, 0, 0, w / m.span, h / m.span);
      const g = c.getContext("2d");
      g.save();
      g.clearRect(0, 0, w, h);
      g.imageSmoothingEnabled = false;
      g.drawImage(small, 0, 0, w / m.span, h / m.span, 0, 0, w, h);
      g.restore();
    },
  },
  // クリッピング: cut off the top, bottom, left and right.
  clip: {
    fields: { top: num(0, Infinity, 0), bottom: num(0, Infinity, 0), left: num(0, Infinity, 0), right: num(0, Infinity, 0) },
    apply(c, m) {
      const { width: w, height: h } = c;
      const g = c.getContext("2d");
      g.clearRect(0, 0, w, m.top);
      g.clearRect(0, h - m.bottom, w, m.bottom);
      g.clearRect(0, 0, m.left, h);
      g.clearRect(w - m.right, 0, m.right, h);
    },
  },
  // 斜めクリッピング: cut off one side of a line through a point at an angle (at 0 the top half), softened
  // over a width.
  slant: {
    fields: { cx: num(-Infinity, Infinity, 0), cy: num(-Infinity, Infinity, 0), angle: num(-360, 360, 0), soft: num(0, Infinity, 0) },
    apply(c, m) {
      const { width: w, height: h } = c;
      const mx = w / 2 + m.cx;
      const my = h / 2 + m.cy;
      const [nx, ny] = [Math.sin(turn(m.angle)), -Math.cos(turn(m.angle))];
      const half = Math.max(0.01, m.soft) / 2;
      const keep = canvasOf(w, h);
      const k = keep.getContext("2d");
      const grad = k.createLinearGradient(mx - nx * half, my - ny * half, mx + nx * half, my + ny * half);
      grad.addColorStop(0, "#000");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      k.fillStyle = grad;
      k.fillRect(0, 0, w, h);
      const g = c.getContext("2d");
      g.save();
      g.globalCompositeOperation = "destination-in";
      g.drawImage(keep, 0, 0);
      g.restore();
    },
  },
  // マスク: keep what is inside a shape (or, inverted, outside it): where, how turned, how big, its aspect
  // ratio and how soft its edge.
  mask: {
    fields: {
      figure: pick(["circle", "rect", "triangle", "pentagon", "hexagon", "star"], "circle"),
      cx: num(-Infinity, Infinity, 0),
      cy: num(-Infinity, Infinity, 0),
      angle: num(-360, 360, 0),
      span: num(0, Infinity, 100),
      aspect: num(-100, 100, 0),
      soft: num(0, Infinity, 0),
      maskInvert: bool(false),
    },
    apply(c, m) {
      const { width: w, height: h } = c;
      const shape = canvasOf(w, h);
      const s = shape.getContext("2d");
      if (m.soft > 0) s.filter = `blur(${m.soft}px)`;
      s.translate(w / 2 + m.cx, h / 2 + m.cy);
      s.rotate(turn(m.angle));
      s.scale(...aspectOf(m.aspect));
      s.fillStyle = "#000";
      s.fill(figurePath(m.figure, m.span / 2));
      const g = c.getContext("2d");
      g.save();
      g.globalCompositeOperation = m.maskInvert ? "destination-out" : "destination-in";
      g.drawImage(shape, 0, 0);
      g.restore();
    },
  },
  // 領域拡張: room added on each side, empty or filled with the colours at the edge.
  expand: {
    fields: { top: num(0, Infinity, 0), bottom: num(0, Infinity, 0), left: num(0, Infinity, 0), right: num(0, Infinity, 0), edgeFill: bool(false) },
    grow(m, r) {
      const [left, right] = [Math.round(m.left), Math.round(m.right)];
      const [top, bottom] = [Math.round(m.top), Math.round(m.bottom)];
      const w = Math.min(MOST, r.w + left + right);
      const h = Math.min(MOST, r.h + top + bottom);
      return { x: r.x - Math.min(left, w - r.w), y: r.y - Math.min(top, h - r.h), w, h };
    },
    paint(g, old, m, r, next) {
      const [ox, oy] = [r.x - next.x, r.y - next.y];
      const [w, h] = [old.width, old.height];
      g.drawImage(old, ox, oy);
      if (!m.edgeFill) return;
      const [right, bottom] = [next.w - ox - w, next.h - oy - h];
      const strip = (sx, sy, sw, sh, dx, dy, dw, dh) => dw > 0 && dh > 0 && g.drawImage(old, sx, sy, sw, sh, dx, dy, dw, dh);
      strip(0, 0, w, 1, ox, 0, w, oy);
      strip(0, h - 1, w, 1, ox, oy + h, w, bottom);
      strip(0, 0, 1, h, 0, oy, ox, h);
      strip(w - 1, 0, 1, h, ox + w, oy, right, h);
      strip(0, 0, 1, 1, 0, 0, ox, oy);
      strip(w - 1, 0, 1, 1, ox + w, 0, right, oy);
      strip(0, h - 1, 1, 1, 0, oy + h, ox, bottom);
      strip(w - 1, h - 1, 1, 1, ox + w, oy + h, right, bottom);
    },
  },
  // ミラー: the picture reflected on one side, how opaque (%), fading (%) away from the seam, and the seam's
  // gap (below 0, overlapping).
  mirror: {
    fields: { side: pick(["top", "bottom", "left", "right"], "bottom"), opacity: num(0, 100, 100), decay: num(0, 100, 0), gap: num(-Infinity, Infinity, 0) },
    grow(m, r) {
      const across = m.side === "left" || m.side === "right";
      const along = across ? r.w : r.h;
      const gap = Math.round(Math.max(-along, Math.min(MOST - 2 * along, m.gap)));
      const add = Math.max(0, Math.min(MOST - along, along + gap));
      if (across) return { x: m.side === "left" ? r.x - add : r.x, y: r.y, w: r.w + add, h: r.h };
      return { x: r.x, y: m.side === "top" ? r.y - add : r.y, w: r.w, h: r.h + add };
    },
    paint(g, old, m, r, next) {
      const [ox, oy] = [r.x - next.x, r.y - next.y];
      const [w, h] = [old.width, old.height];
      const across = m.side === "left" || m.side === "right";
      const add = across ? next.w - w : next.h - h;
      const gap = add - (across ? w : h);
      // The reflection, fading from the seam to its far end.
      const back = canvasOf(w, h);
      const b = back.getContext("2d");
      b.translate(across ? w : 0, across ? 0 : h);
      b.scale(across ? -1 : 1, across ? 1 : -1);
      b.drawImage(old, 0, 0);
      b.setTransform(1, 0, 0, 1, 0, 0);
      if (m.decay > 0) {
        const seam = { top: [0, h, 0, 0], bottom: [0, 0, 0, h], left: [w, 0, 0, 0], right: [0, 0, w, 0] }[m.side];
        const grad = b.createLinearGradient(...seam);
        grad.addColorStop(0, "#000");
        grad.addColorStop(1, `rgba(0,0,0,${1 - m.decay / 100})`);
        b.globalCompositeOperation = "destination-in";
        b.fillStyle = grad;
        b.fillRect(0, 0, w, h);
      }
      const at = {
        top: [ox, oy - gap - h],
        bottom: [ox, oy + h + gap],
        left: [ox - gap - w, oy],
        right: [ox + w + gap, oy],
      }[m.side];
      g.save();
      g.globalAlpha = m.opacity / 100;
      g.drawImage(back, ...at);
      g.restore();
      g.drawImage(old, ox, oy);
    },
  },
  // 画像ループ: the picture repeated across and down.
  loop: {
    fields: { nx: whole(1, 64, 2), ny: whole(1, 64, 2) },
    grow(m, r) {
      const nx = Math.max(1, Math.min(m.nx, Math.floor(MOST / Math.max(1, r.w))));
      const ny = Math.max(1, Math.min(m.ny, Math.floor(MOST / Math.max(1, r.h))));
      return { x: r.x, y: r.y, w: r.w * nx, h: r.h * ny };
    },
    paint(g, old) {
      const { width: w, height: h } = g.canvas;
      for (let y = 0; y < h; y += old.height) for (let x = 0; x < w; x += old.width) g.drawImage(old, x, y);
    },
  },
};
// ---- AviUtl's filters, second batch (added for the Pages site by tools/slim.mjs) --------------------------
// These work on the pixels one by one (on the CPU): colour keys, colour corrections, sharpening, edges,
// blurs, lights and distortions.
const pixelsOf = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height);
const putPixels = (c, img) => c.getContext("2d").putImageData(img, 0, 0);
const lumaOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const blurredOf = (c, px) => {
  const out = canvasOf(c.width, c.height);
  const g = out.getContext("2d");
  if (px > 0) g.filter = `blur(${px}px)`;
  g.drawImage(c, 0, 0);
  return out;
};
const rgbOf = (hex) => {
  const n = HEX.test(text(hex)) ? hex.slice(1) : "000000";
  return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16));
};
// Hue (0-360), saturation and value (0-1) of r, g, b (0-255), and back.
const hsvOf = (r, g, b) => {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, max ? d / max : 0, max / 255];
};
const fromHsv = (h, s, v) => {
  h = ((h % 360) + 360) % 360;
  const c = v * s * 255;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v * 255 - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m];
};
const hueApart = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
// 1 inside `inner`, falling to 0 over `soft` beyond it.
const within = (d, inner, soft) => (d <= inner ? 1 : soft > 0 && d < inner + soft ? 1 - (d - inner) / soft : 0);
// How much a pixel is of a colour's hues: its hue within keyHue° of the colour's (softened over soft°), and
// its saturation no less than the colour's less keySat %.
const hueMatch = (key, keyHue, keySat, soft) => {
  const satMin = Math.max(0, key[1] - keySat / 100);
  return (h, s) => within(hueApart(h, key[0]), keyHue, soft) * (s >= satMin ? 1 : satMin - s < 0.1 ? 1 - (satMin - s) / 0.1 : 0);
};
// The pixels with their colour times their alpha, as floats (so a blur or a move mixes them right), and back.
const premultiplied = (img) => {
  const d = img.data;
  const out = new Float32Array(d.length);
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    out[i] = d[i] * a;
    out[i + 1] = d[i + 1] * a;
    out[i + 2] = d[i + 2] * a;
    out[i + 3] = d[i + 3];
  }
  return out;
};
const unpremultiply = (p, img) => {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = p[i + 3];
    const k = a > 0 ? 255 / a : 0;
    d[i] = p[i] * k;
    d[i + 1] = p[i + 1] * k;
    d[i + 2] = p[i + 2] * k;
    d[i + 3] = a;
  }
  return img;
};
// The picture smeared: each pixel the weighted mean of the pixels at the given offsets ({ x, y, w }).
const smear = (c, taps) => {
  const img = pixelsOf(c);
  const { width: w, height: h } = img;
  const src = premultiplied(img);
  const out = new Float32Array(src.length);
  const sum = taps.reduce((n, t) => n + t.w, 0) || 1;
  for (const tap of taps) {
    const [ox, oy, k] = [Math.round(tap.x), Math.round(tap.y), tap.w / sum];
    for (let y = Math.max(0, -oy); y < Math.min(h, h - oy); y++) {
      let i = (y * w + Math.max(0, -ox)) * 4;
      let j = ((y + oy) * w + Math.max(0, -ox) + ox) * 4;
      for (let x = Math.max(0, -ox); x < Math.min(w, w - ox); x++, i += 4, j += 4) {
        out[i] += src[j] * k;
        out[i + 1] += src[j + 1] * k;
        out[i + 2] += src[j + 2] * k;
        out[i + 3] += src[j + 3] * k;
      }
    }
  }
  putPixels(c, unpremultiply(out, img));
};
// Offsets along a line through (0, 0) at an angle, `length` long, centred; one a pixel.
const lineTaps = (length, angle) => {
  const n = Math.max(1, Math.min(256, Math.round(length)));
  const [dx, dy] = [Math.cos(turn(angle)), Math.sin(turn(angle))];
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (n ? i / n : 0.5) - 0.5;
    return { x: dx * length * t, y: dy * length * t, w: 1 };
  });
};
// A pixel's colour from where `from(x, y)` says (nearest; outside the picture, clear).
const remap = (c, from) => {
  const img = pixelsOf(c);
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [sx, sy] = from(x + 0.5, y + 0.5);
      const [ix, iy] = [Math.floor(sx), Math.floor(sy)];
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
      const i = (y * w + x) * 4;
      const j = (iy * w + ix) * 4;
      out[i] = data[j];
      out[i + 1] = data[j + 1];
      out[i + 2] = data[j + 2];
      out[i + 3] = data[j + 3];
    }
  img.data.set(out);
  putPixels(c, img);
};
// The bright parts of the picture (lightness over a threshold, %), in their own colour or one colour.
const brightOf = (c, threshold, tint) => {
  const img = pixelsOf(c);
  const d = img.data;
  const th = threshold / 100;
  const color = tint ? rgbOf(tint) : null;
  for (let i = 0; i < d.length; i += 4) {
    const l = lumaOf(d[i], d[i + 1], d[i + 2]) / 255;
    const k = l <= th ? 0 : th >= 1 ? 0 : (l - th) / (1 - th);
    if (color) [d[i], d[i + 1], d[i + 2]] = color;
    d[i + 3] *= k;
  }
  const out = canvasOf(c.width, c.height);
  putPixels(out, img);
  return out;
};
// `light` added onto the picture, `times` times (more than once for more than 100%).
const addOnto = (c, light, times) => {
  const g = c.getContext("2d");
  g.save();
  g.globalCompositeOperation = "lighter";
  for (let k = times; k > 0; k -= 1) {
    g.globalAlpha = Math.min(1, k);
    g.drawImage(light, 0, 0);
  }
  g.restore();
};
// The squared distance from each pixel to the nearest one that is set (Felzenszwalb and Huttenlocher).
const distanceField = (set, w, h) => {
  const INF = 1e20;
  const f = new Float64Array(Math.max(w, h));
  const v = new Int32Array(Math.max(w, h));
  const z = new Float64Array(Math.max(w, h) + 1);
  const grid = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) grid[i] = set[i] ? 0 : INF;
  const pass = (n, get, put) => {
    for (let q = 0; q < n; q++) f[q] = get(q);
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      put(q, (q - v[k]) * (q - v[k]) + f[v[k]]);
    }
  };
  for (let x = 0; x < w; x++) pass(h, (y) => grid[y * w + x], (y, d) => (grid[y * w + x] = d));
  for (let y = 0; y < h; y++) pass(w, (x) => grid[y * w + x], (x, d) => (grid[y * w + x] = d));
  return grid;
};
// A random number (0-1) for a cell and a seed, always the same for them.
const noiseAt = (x, y, seed, ch) => {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2246822519) + Math.imul(ch, 3266489917)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
// Every pixel's colour changed by `change([r, g, b])` (alpha kept).
const eachColour = (c, change) => {
  const img = pixelsOf(c);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const [r, g, b] = change(d[i], d[i + 1], d[i + 2]);
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
  putPixels(c, img);
};
// How much of each pixel stays (its alpha times `keep(r, g, b)`).
const eachKeep = (c, keep) => {
  const img = pixelsOf(c);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]) d[i + 3] *= keep(d, i);
  putPixels(c, img);
};
// The rows (or columns) of a picture moved by `shift(i)`, into a canvas `pad` bigger on each side.
const shiftLines = (g, old, ox, oy, vertical, shift) => {
  const [w, h] = [old.width, old.height];
  if (vertical) for (let x = 0; x < w; x++) g.drawImage(old, x, 0, 1, h, ox + x, oy + shift(x), 1, h);
  else for (let y = 0; y < h; y++) g.drawImage(old, 0, y, w, 1, ox + shift(y), oy + y, w, 1);
};

Object.assign(EFFECTS, {
  // クロマキー: clear the colours of the key colour's hues (its hue range and saturation range), softened at
  // the boundary; with the colour correction, what is left loses the key colour's tint.
  chromakey: {
    fields: { color: hue("#00ff00"), keyHue: num(0, 180, 24), keySat: num(0, 100, 50), soft: num(0, 180, 8), despill: bool(true) },
    apply(c, m) {
      const key = hsvOf(...rgbOf(m.color));
      const match = hueMatch(key, m.keyHue, m.keySat, m.soft);
      const near = m.keyHue + m.soft + 30;
      const img = pixelsOf(c);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue;
        const [h, s, v] = hsvOf(d[i], d[i + 1], d[i + 2]);
        d[i + 3] *= 1 - match(h, s);
        if (m.despill && d[i + 3]) {
          const apart = hueApart(h, key[0]);
          if (apart < near) [d[i], d[i + 1], d[i + 2]] = fromHsv(h, s * (apart / near), v);
        }
      }
      putPixels(c, img);
    },
  },
  // カラーキー: clear the colours near one colour (within a range, % of the farthest), softened over more.
  colorkey: {
    fields: { color: hue("#ffffff"), keyRange: num(0, 100, 10), soft: num(0, 100, 5) },
    apply(c, m) {
      const [kr, kg, kb] = rgbOf(m.color);
      eachKeep(c, (d, i) => 1 - within((Math.hypot(d[i] - kr, d[i + 1] - kg, d[i + 2] - kb) / 441.7) * 100, m.keyRange, m.soft));
    },
  },
  // ルミナンスキー: clear what is darker (or lighter) than a lightness (%), softened over more.
  lumakey: {
    fields: { level: num(0, 100, 50), keyMode: pick(["dark", "light"], "dark"), soft: num(0, 100, 10) },
    apply(c, m) {
      eachKeep(c, (d, i) => {
        const l = (lumaOf(d[i], d[i + 1], d[i + 2]) / 255) * 100;
        return 1 - within(m.keyMode === "dark" ? Math.max(0, l - m.level) : Math.max(0, m.level - l), 0, m.soft);
      });
    },
  },
  // 色調補正: brightness, contrast, hue, lightness and saturation at once. Without "saturate", a colour that
  // would go past white or black keeps its hue (it loses saturation instead).
  tone: {
    fields: { bright: num(0, Infinity, 100), contrastPct: num(0, Infinity, 100), hueTurn: num(-360, 360, 0), luma: num(0, Infinity, 100), sat: num(0, Infinity, 100), saturateClip: bool(false) },
    apply(c, m) {
      const [kb, kc, ky, ks] = [m.bright / 100, m.contrastPct / 100, m.luma / 100, m.sat / 100];
      const [cos, sin] = [Math.cos(turn(m.hueTurn)), Math.sin(turn(m.hueTurn))];
      eachColour(c, (r, g, b) => {
        [r, g, b] = [r, g, b].map((v) => (v * kb - 128) * kc + 128);
        let y = lumaOf(r, g, b) * ky;
        const cb0 = -0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr0 = 0.5 * r - 0.418688 * g - 0.081312 * b;
        const cb = (cb0 * cos - cr0 * sin) * ks;
        const cr = (cb0 * sin + cr0 * cos) * ks;
        let out = [y + 1.402 * cr, y - 0.344136 * cb - 0.714136 * cr, y + 1.772 * cb];
        if (!m.saturateClip) {
          y = clamp255(y);
          let t = 1;
          for (const v of out) {
            if (v > 255 && v - y > 0) t = Math.min(t, (255 - y) / (v - y));
            if (v < 0 && y - v > 0) t = Math.min(t, y / (y - v));
          }
          out = out.map((v) => y + (v - y) * t);
        }
        return out.map(clamp255);
      });
    },
  },
  // 拡張色設定: red, green and blue added to (or taken from), then hue, saturation and value moved.
  extcolor: {
    fields: { red: num(-255, 255, 0), green: num(-255, 255, 0), blue: num(-255, 255, 0), hueShift: num(-360, 360, 0), satShift: num(-100, 100, 0), valShift: num(-100, 100, 0) },
    apply(c, m) {
      const hsv = m.hueShift || m.satShift || m.valShift;
      eachColour(c, (r, g, b) => {
        const rgb = [clamp255(r + m.red), clamp255(g + m.green), clamp255(b + m.blue)];
        if (!hsv) return rgb;
        const [h, s, v] = hsvOf(...rgb);
        return fromHsv(h + m.hueShift, clamp01(s + m.satShift / 100), clamp01(v + m.valShift / 100));
      });
    },
  },
  // 特定色域変換: the colours of one colour's hues (its hue range and saturation range, softened at the
  // boundary) turned to another colour's hue, saturation and value.
  colorrange: {
    fields: { fromColor: hue("#ff0000"), toColor: hue("#0000ff"), keyHue: num(0, 180, 24), keySat: num(0, 100, 50), soft: num(0, 180, 8) },
    apply(c, m) {
      const from = hsvOf(...rgbOf(m.fromColor));
      const to = hsvOf(...rgbOf(m.toColor));
      const match = hueMatch(from, m.keyHue, m.keySat, m.soft);
      let turnBy = to[0] - from[0];
      if (turnBy > 180) turnBy -= 360;
      if (turnBy < -180) turnBy += 360;
      eachColour(c, (r, g, b) => {
        const [h, s, v] = hsvOf(r, g, b);
        const k = match(h, s);
        if (!k) return [r, g, b];
        return fromHsv(h + turnBy * k, clamp01(s + (to[1] - from[1]) * k), clamp01(v + (to[2] - from[2]) * k));
      });
    },
  },
  // シャープ: the outlines made sharper, by a strength (%) over a range (px).
  sharpen: {
    fields: { power: num(0, Infinity, 100), range: num(0, Infinity, 2) },
    apply(c, m) {
      if (!m.power || !m.range) return;
      const soft = pixelsOf(blurredOf(c, m.range)).data;
      const img = pixelsOf(c);
      const d = img.data;
      const k = m.power / 100;
      for (let i = 0; i < d.length; i += 4) for (let j = i; j < i + 3; j++) d[j] = clamp255(d[j] + (d[j] - soft[j]) * k);
      putPixels(c, img);
    },
  },
  // エッジ抽出: only the outlines (of the colours and of the shape) are kept, in one colour; those weaker
  // than a threshold (%) are left out.
  edges: {
    fields: { strength: num(0, 100, 100), threshold: num(0, 100, 10), color: hue("#ffffff") },
    apply(c, m) {
      const img = pixelsOf(c);
      const { width: w, height: h, data: d } = img;
      const height = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) height[i] = (d[i * 4 + 3] / 255) * (0.5 + (0.5 * lumaOf(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])) / 255);
      const at = (x, y) => height[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
      const [r, g, b] = rgbOf(m.color);
      const alpha = parseInt((HEX.test(m.color) && m.color.length === 9 ? m.color.slice(7) : "ff"), 16) / 255;
      const gain = (m.strength / 100) * 4;
      const th = m.threshold / 100;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
          const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
          const e = Math.hypot(gx, gy) / 4;
          const i = (y * w + x) * 4;
          d[i] = r;
          d[i + 1] = g;
          d[i + 2] = b;
          d[i + 3] = e > th ? clamp01(e * gain) * 255 * alpha : 0;
        }
      putPixels(c, img);
    },
  },
  // 凸エッジ: the picture raised from its background, lit from an angle: how wide the raised edge (px) and
  // how high (%).
  emboss: {
    fields: { range: num(0, Infinity, 4), power: num(0, Infinity, 100), angle: num(-360, 360, -45) },
    apply(c, m) {
      if (!m.range || !m.power) return;
      const img = pixelsOf(c);
      const { width: w, height: h, data: d } = img;
      const height = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) height[i] = (d[i * 4 + 3] / 255) * (0.5 + (0.5 * lumaOf(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])) / 255);
      const s = Math.max(1, Math.round(m.range));
      const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : height[y * w + x]);
      const [lx, ly] = [Math.cos(turn(m.angle)), Math.sin(turn(m.angle))];
      const k = (m.power / 100) * 255;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (!d[i + 3]) continue;
          const shade = ((at(x - s, y) - at(x + s, y)) * lx + (at(x, y - s) - at(x, y + s)) * ly) * k;
          d[i] = clamp255(d[i] - shade);
          d[i + 1] = clamp255(d[i + 1] - shade);
          d[i + 2] = clamp255(d[i + 2] - shade);
        }
      putPixels(c, img);
    },
  },
  // 縁取り: a border round the picture's shape, its size, how blurred and its colour; the picture grows by it.
  border: {
    fields: { span: num(0, 1000, 3), soft: num(0, 500, 0), color: hue("#000000") },
    grow(m, r) {
      const reach = Math.ceil(m.span + m.soft * 1.5);
      const w = Math.min(MOST, r.w + 2 * reach);
      const h = Math.min(MOST, r.h + 2 * reach);
      return { x: r.x - Math.floor((w - r.w) / 2), y: r.y - Math.floor((h - r.h) / 2), w, h };
    },
    paint(g, old, m, r, next) {
      const [ox, oy] = [r.x - next.x, r.y - next.y];
      g.drawImage(old, ox, oy);
      if (m.span <= 0 && m.soft <= 0) return;
      const { width: w, height: h } = g.canvas;
      const img = g.getImageData(0, 0, w, h);
      const set = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) set[i] = img.data[i * 4 + 3] >= 128 ? 1 : 0;
      const dist = distanceField(set, w, h);
      const [cr, cg, cb] = rgbOf(m.color);
      const edge = new ImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        edge.data[i * 4] = cr;
        edge.data[i * 4 + 1] = cg;
        edge.data[i * 4 + 2] = cb;
        edge.data[i * 4 + 3] = clamp01(m.span - Math.sqrt(dist[i]) + 0.5) * 255;
      }
      const band = canvasOf(w, h);
      putPixels(band, edge);
      g.save();
      g.globalCompositeOperation = "destination-over";
      g.globalAlpha = m.color.length === 9 ? parseInt(m.color.slice(7), 16) / 255 : 1;
      g.drawImage(m.soft > 0 ? blurredOf(band, m.soft) : band, 0, 0);
      g.restore();
    },
  },
  // 境界ぼかし: the edge of the picture's shape faded inwards over a range (px); the colours stay.
  edgeblur: {
    fields: { range: num(0, Infinity, 5) },
    apply(c, m) {
      if (m.range <= 0) return;
      const soft = pixelsOf(blurredOf(c, m.range / 2)).data;
      eachKeep(c, (d, i) => soft[i + 3] / 255);
    },
  },
  // 色ずれ: two of red, green and blue moved apart (by a width, at an angle), mixed in by a strength (%).
  colorshift: {
    fields: { shift: num(0, Infinity, 5), angle: num(-360, 360, 0), strength: num(0, 100, 100), pair: pick(["rb", "rg", "gb"], "rb") },
    apply(c, m) {
      if (!m.shift || !m.strength) return;
      const img = pixelsOf(c);
      const { width: w, height: h } = img;
      const src = premultiplied(img);
      const [ox, oy] = [Math.round(Math.cos(turn(m.angle)) * m.shift), Math.round(Math.sin(turn(m.angle)) * m.shift)];
      const moves = { rb: [-1, 0, 1], rg: [-1, 1, 0], gb: [0, -1, 1] }[m.pair];
      const k = m.strength / 100;
      const out = new Float32Array(src.length);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          let alpha = 0;
          for (let ch = 0; ch < 3; ch++) {
            const [sx, sy] = [x - ox * moves[ch], y - oy * moves[ch]];
            const inside = sx >= 0 && sy >= 0 && sx < w && sy < h;
            const j = (sy * w + sx) * 4;
            out[i + ch] = inside ? src[j + ch] : 0;
            alpha = Math.max(alpha, inside ? src[j + 3] : 0);
          }
          out[i + 3] = alpha;
          for (let ch = 0; ch < 4; ch++) out[i + ch] = src[i + ch] + (out[i + ch] - src[i + ch]) * k;
        }
      putPixels(c, unpremultiply(out, img));
    },
  },
  // ノイズ: grains of a size over the colours (in colour or grey) or the alpha, by a strength (%); the same
  // seed gives the same grains.
  noise: {
    fields: { strength: num(0, 100, 30), grain: num(1, 256, 1), mono: bool(false), target: pick(["color", "alpha"], "color"), seed: whole(0, 99999, 0) },
    apply(c, m) {
      if (!m.strength) return;
      const img = pixelsOf(c);
      const { width: w, height: h, data: d } = img;
      const k = m.strength / 100;
      const g = Math.max(1, m.grain);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (!d[i + 3]) continue;
          const [cx, cy] = [Math.floor(x / g), Math.floor(y / g)];
          if (m.target === "alpha") {
            d[i + 3] *= 1 - k * noiseAt(cx, cy, m.seed, 3);
            continue;
          }
          for (let ch = 0; ch < 3; ch++) d[i + ch] = clamp255(d[i + ch] + (noiseAt(cx, cy, m.seed, m.mono ? 0 : ch) * 2 - 1) * k * 255);
        }
      putPixels(c, img);
    },
  },
  // 方向ブラー: a blur along one direction, a range (px) long at an angle; the picture grows by it unless its
  // size is kept.
  dirblur: {
    fields: { range: num(0, 512, 20), angle: num(-360, 360, 0), keepSize: bool(false) },
    grow(m, r) {
      if (m.keepSize) return r;
      const [ax, ay] = [Math.ceil(Math.abs(Math.cos(turn(m.angle))) * m.range / 2), Math.ceil(Math.abs(Math.sin(turn(m.angle))) * m.range / 2)];
      const w = Math.min(MOST, r.w + 2 * ax);
      const h = Math.min(MOST, r.h + 2 * ay);
      return { x: r.x - Math.floor((w - r.w) / 2), y: r.y - Math.floor((h - r.h) / 2), w, h };
    },
    paint(g, old, m, r, next) {
      g.drawImage(old, r.x - next.x, r.y - next.y);
      if (m.range >= 1) smear(g.canvas, lineTaps(m.range, m.angle));
    },
  },
  // 放射ブラー: a blur out from a middle, by a range (% of each pixel's distance from it).
  radialblur: {
    fields: { range: num(0, 100, 20), cx: num(-Infinity, Infinity, 0), cy: num(-Infinity, Infinity, 0) },
    apply(c, m) {
      if (!m.range) return;
      const img = pixelsOf(c);
      const { width: w, height: h } = img;
      const src = premultiplied(img);
      const out = new Float32Array(src.length);
      const [mx, my] = [w / 2 + m.cx, h / 2 + m.cy];
      const s = m.range / 100;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const [dx, dy] = [x + 0.5 - mx, y + 0.5 - my];
          const n = Math.max(1, Math.min(64, Math.ceil(Math.hypot(dx, dy) * s)));
          const i = (y * w + x) * 4;
          for (let k = 0; k < n; k++) {
            const f = 1 - (s * k) / n;
            const [sx, sy] = [Math.floor(mx + dx * f), Math.floor(my + dy * f)];
            if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
            const j = (sy * w + sx) * 4;
            out[i] += src[j] / n;
            out[i + 1] += src[j + 1] / n;
            out[i + 2] += src[j + 2] / n;
            out[i + 3] += src[j + 3] / n;
          }
        }
      putPixels(c, unpremultiply(out, img));
    },
  },
  // 発光: the bright parts (over a threshold, %) spread out (px) and added back, in their colour or one
  // colour, by a strength (%).
  glowlight: {
    fields: { power: num(0, Infinity, 100), range: num(0, Infinity, 20), threshold: num(0, 100, 50), tint: bool(false), color: hue("#ffffff") },
    apply(c, m) {
      if (!m.power) return;
      addOnto(c, blurredOf(brightOf(c, m.threshold, m.tint ? m.color : ""), m.range), m.power / 100);
    },
  },
  // 拡散光: the whole picture blurred (px) and laid over itself with a screen, by a strength (%).
  diffuse: {
    fields: { strength: num(0, 100, 50), range: num(0, Infinity, 20) },
    apply(c, m) {
      if (!m.strength) return;
      const soft = blurredOf(c, m.range);
      const g = c.getContext("2d");
      g.save();
      g.globalAlpha = m.strength / 100;
      g.globalCompositeOperation = "screen";
      g.drawImage(soft, 0, 0);
      g.restore();
    },
  },
  // グロー: the bright parts (over a threshold, %) spread as a soft glow, a cross, a star or a streak across
  // or down, over a range (px), by a strength (%).
  glow: {
    fields: { power: num(0, Infinity, 100), range: num(0, Infinity, 30), threshold: num(0, 100, 50), glowShape: pick(["soft", "cross", "star", "across", "down"], "soft"), tint: bool(false), color: hue("#ffffff") },
    apply(c, m) {
      if (!m.power) return;
      const bright = brightOf(c, m.threshold, m.tint ? m.color : "");
      if (m.glowShape === "soft") return addOnto(c, blurredOf(bright, m.range), m.power / 100);
      const angles = { cross: [0, 90], star: [0, 45, 90, 135], across: [0], down: [90] }[m.glowShape];
      const n = Math.max(1, Math.min(128, Math.round(m.range)));
      for (const angle of angles) {
        const streak = copyOf(bright);
        const [dx, dy] = [Math.cos(turn(angle)), Math.sin(turn(angle))];
        const taps = [];
        for (let i = -n; i <= n; i++) taps.push({ x: dx * i * (m.range / n), y: dy * i * (m.range / n), w: Math.exp((-3 * Math.abs(i)) / n) });
        smear(streak, taps);
        addOnto(c, streak, (m.power / 100) * 2);
      }
    },
  },
  // ライト: a light from a point (where, how far it reaches in px, its colour) brightening the picture, by a
  // strength (%).
  light: {
    fields: { power: num(0, Infinity, 100), range: num(1, Infinity, 300), cx: num(-Infinity, Infinity, 0), cy: num(-Infinity, Infinity, 0), color: hue("#ffffff") },
    apply(c, m) {
      if (!m.power) return;
      const img = pixelsOf(c);
      const { width: w, height: h, data: d } = img;
      const [mx, my] = [w / 2 + m.cx, h / 2 + m.cy];
      const tint = rgbOf(m.color).map((v) => v / 255);
      const k = m.power / 100;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (!d[i + 3]) continue;
          const fall = Math.max(0, 1 - Math.hypot(x + 0.5 - mx, y + 0.5 - my) / m.range);
          const l = k * fall * fall;
          for (let ch = 0; ch < 3; ch++) d[i + ch] = clamp255(d[i + ch] * (1 + l * tint[ch]) + 64 * l * tint[ch]);
        }
      putPixels(c, img);
    },
  },
  // ラスター: each row (or column) moved along a wave: how far (px), how long a wave (px) and where it starts
  // (°); the picture grows by it.
  raster: {
    fields: { wave: num(0, 1000, 20), period: num(1, Infinity, 100), phase: num(-360, 360, 0), vertical: bool(false) },
    grow(m, r) {
      const reach = Math.ceil(m.wave);
      if (m.vertical) return { x: r.x, y: r.y - reach, w: r.w, h: Math.min(MOST, r.h + 2 * reach) };
      return { x: r.x - reach, y: r.y, w: Math.min(MOST, r.w + 2 * reach), h: r.h };
    },
    paint(g, old, m, r, next) {
      const shift = (i) => Math.round(m.wave * Math.sin((2 * Math.PI * i) / m.period + turn(m.phase)));
      shiftLines(g, old, r.x - next.x, r.y - next.y, m.vertical, shift);
    },
  },
  // 波紋: rings spreading from a middle, how far they move the pixels (px), how far apart (px) and where the
  // wave stands (°).
  ripple: {
    fields: { wave: num(0, 1000, 10), period: num(1, Infinity, 40), phase: num(-360, 360, 0), cx: num(-Infinity, Infinity, 0), cy: num(-Infinity, Infinity, 0) },
    apply(c, m) {
      if (!m.wave) return;
      const [mx, my] = [c.width / 2 + m.cx, c.height / 2 + m.cy];
      remap(c, (x, y) => {
        const [dx, dy] = [x - mx, y - my];
        const d = Math.hypot(dx, dy);
        if (!d) return [x, y];
        const f = (d + m.wave * Math.sin((2 * Math.PI * d) / m.period - turn(m.phase))) / d;
        return [mx + dx * f, my + dy * f];
      });
    },
  },
});

// The blends AviUtl has that a canvas does not (added for the Pages site): each as what it makes of the
// colour below (d) and the one put over it (s), 0-255; the colour difference takes three at once.
const PIXEL_BLENDS = {
  subtract: (d, s) => d - s,
  "linear-burn": (d, s) => d + s - 255,
  "linear-light": (d, s) => d + 2 * s - 255,
  "color-diff": null,
};
// What `drawSrc(context)` draws, put over g's canvas with a blend: a canvas's own blend, or one of the above
// worked out pixel by pixel (the separable blend of the compositing spec, then source-over).
export function blendOnto(g, blend, drawSrc) {
  if (!Object.hasOwn(PIXEL_BLENDS, blend)) {
    g.save();
    g.globalCompositeOperation = blend;
    drawSrc(g);
    g.restore();
    return;
  }
  const { width: w, height: h } = g.canvas;
  const top = canvasOf(w, h);
  drawSrc(top.getContext("2d"));
  const below = g.getImageData(0, 0, w, h);
  const over = pixelsOf(top).data;
  const d = below.data;
  const mix = PIXEL_BLENDS[blend];
  const both = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    const as = over[i + 3] / 255;
    if (!as) continue;
    const ab = d[i + 3] / 255;
    const ao = as + ab * (1 - as);
    if (mix) for (let ch = 0; ch < 3; ch++) both[ch] = clamp255(mix(d[i + ch], over[i + ch]));
    else {
      // 色差: the colour put over, at the lightness of the one below.
      const lift = lumaOf(d[i], d[i + 1], d[i + 2]) - lumaOf(over[i], over[i + 1], over[i + 2]);
      for (let ch = 0; ch < 3; ch++) both[ch] = clamp255(over[i + ch] + lift);
    }
    for (let ch = 0; ch < 3; ch++) d[i + ch] = (as * (1 - ab) * over[i + ch] + as * ab * both[ch] + (1 - as) * ab * d[i + ch]) / ao;
    d[i + 3] = ao * 255;
  }
  g.putImageData(below, 0, 0);
}

// The kinds of filter, in the order they are offered.
export const FILTER_ORDER = ["brightness", "contrast", "saturate", "hue", "tone", "extcolor", "colorrange", "monochrome", "gradient", "invert", "grayscale", "sepia", "chromakey", "colorkey", "lumakey", "blur", "edgeblur", "dirblur", "radialblur", "mosaic", "sharpen", "edges", "emboss", "colorshift", "noise", "glowlight", "diffuse", "glow", "light", "shadow", "border", "clip", "slant", "mask", "expand", "raster", "ripple", "mirror", "loop"];
const isFilter = (kind) => Boolean(MODIFIERS[kind] || EFFECTS[kind]);

// A filter modifier as it is kept: an amount, or the effect's own fields.
const filterMod = (value) => {
  const v = record(value);
  const kind = isFilter(v.kind) ? v.kind : "brightness";
  const base = { id: text(v.id) || newId("m"), kind, on: v.on !== false };
  if (MODIFIERS[kind]) return { ...base, amount: numberIn(v.amount, 0, 1000, MODIFIERS[kind].start) };
  const fx = EFFECTS[kind];
  const from = { ...v, ...(fx.old ? fx.old(v) : {}) };
  return { ...base, ...Object.fromEntries(Object.entries(fx.fields).map(([key, field]) => [key, field.read(from[key])])) };
};
// Each effect as it starts (offered to add).
const startOf = (kind) => (EFFECTS[kind] ? Object.fromEntries(Object.entries(EFFECTS[kind].fields).map(([key, field]) => [key, field.start])) : { amount: MODIFIERS[kind].start });
// Where the layer's picture stands in its pixels after its stack: from (0, 0) at its size, made bigger by the
// effects that grow it; a "create layer" with the normal blend starts it again.
export const boundsOf = (stack, size) => {
  let r = { x: 0, y: 0, w: size.w, h: size.h };
  for (const one of stack) {
    if (one.kind === CREATE && one.blend === "source-over") r = { x: 0, y: 0, w: size.w, h: size.h };
    else if (EFFECTS[one.kind]?.grow) r = EFFECTS[one.kind].grow(filterMod(one), r);
  }
  return r;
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
    // (Added for the Pages site, after AviUtl: the aspect ratio, the middle turned and scaled about (moved
    // from the picture's), flipped across and down, and cut to the shape of the layer before it.)
    aspect: numberIn(v.aspect, -100, 100, 0),
    cx: numberIn(v.cx, -Infinity, Infinity, 0),
    cy: numberIn(v.cy, -Infinity, Infinity, 0),
    flipX: v.flipX === true,
    flipY: v.flipY === true,
    clip: v.clip === true,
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
// last blend that is not the normal one. (Pages site: the aspect ratios multiplied, the middles moved by their
// sum, the flips each undoing the one before, clipped when any says so.)
const placeOf = (mods) =>
  mods
    .filter((one) => one.kind === TRANSFORM && one.on)
    .reduce(
      (all, one) => {
        const [ax, ay] = aspectOf(one.aspect || 0);
        return {
          x: all.x + one.x,
          y: all.y + one.y,
          scale: all.scale * (one.scale / 100),
          rotation: all.rotation + one.rotation,
          alpha: all.alpha * (one.opacity / 100),
          blend: one.blend !== "source-over" ? one.blend : all.blend,
          ax: all.ax * ax,
          ay: all.ay * ay,
          cx: all.cx + (one.cx || 0),
          cy: all.cy + (one.cy || 0),
          flipX: all.flipX !== Boolean(one.flipX),
          flipY: all.flipY !== Boolean(one.flipY),
          clip: all.clip || Boolean(one.clip),
        };
      },
      { x: 0, y: 0, scale: 1, rotation: 0, alpha: 1, blend: "source-over", ax: 1, ay: 1, cx: 0, cy: 0, flipX: false, flipY: false, clip: false }
    );
// The layer's pixels onto the sheet, as a matrix [a, b, c, d, e, f] (sheet = M · layer): moved, then scaled
// (across and down by the aspect ratio, flipped) and turned about the middle of its picture (`bounds`, where
// the picture stands in the layer's pixels), moved by the transforms' middle. Unturned at 100%, the pixels
// are where they are, moved by x and y.
export const matrixOf = (bounds, place) => {
  const r = (place.rotation * Math.PI) / 180;
  const sx = place.scale * (place.ax ?? 1) * (place.flipX ? -1 : 1);
  const sy = place.scale * (place.ay ?? 1) * (place.flipY ? -1 : 1);
  const [a, b, c, d] = [Math.cos(r) * sx, Math.sin(r) * sx, -Math.sin(r) * sy, Math.cos(r) * sy];
  const px = bounds.x + bounds.w / 2 + (place.cx || 0);
  const py = bounds.y + bounds.h / 2 + (place.cy || 0);
  return [a, b, c, d, place.x + px - (a * px + c * py), place.y + py - (b * px + d * py)];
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
  const bounds = boundsOf(stack, size);
  const matrix = matrixOf(bounds, place);
  // How much a pixel of the layer is on the sheet (a brush's size is divided by it; 0: drawn at no size).
  place.factor = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
  return { stack, alpha: place.alpha, blend: place.blend, size, bounds, place, matrix };
};
// The filter of one filter modifier.
const filterText = (one) => MODIFIERS[one.kind].filter(filterMod(one).amount);
// The filter a list of modifiers makes ("none" without any).
export const filterOf = (modifiers) =>
  list(modifiers).map(record).filter((one) => MODIFIERS[one.kind] && one.on !== false).map(filterText).join(" ") || "none";
// The layer's picture: its stack applied from the top down onto a canvas of its size. `pictureOf(mod)` gives
// a "load image"'s picture (or null). Answers null when nothing is made or loaded. (Pages site: an effect that
// grows it makes the canvas bigger; the picture then stands at draw.bounds in the layer's pixels, which
// boundsOf works out the same way.)
export function layerPicture(draw, pictureOf) {
  const { w, h } = draw.size;
  let out = new OffscreenCanvas(w, h);
  let at = { x: 0, y: 0, w, h };
  let any = false;
  for (const one of draw.stack) {
    const g = out.getContext("2d");
    if (one.kind === CREATE) {
      // The normal blend puts the new picture in place of what there was; the others put it over.
      if (one.blend === "source-over" && (out.width !== w || out.height !== h)) (out = new OffscreenCanvas(w, h)), (at = { x: 0, y: 0, w, h });
      const c = out.getContext("2d");
      if (one.blend === "source-over") c.clearRect(0, 0, w, h);
      if (one.fill)
        blendOnto(c, one.blend, (b) => {
          b.fillStyle = one.fill;
          b.fillRect(0, 0, out.width, out.height);
        });
      any = true;
    } else if (one.kind === IMAGE) {
      const picture = pictureOf(one);
      if (!picture) continue;
      blendOnto(g, one.blend, (b) => b.drawImage(picture, -at.x, -at.y));
      any = true;
    } else if (EFFECTS[one.kind]?.grow) {
      const fx = EFFECTS[one.kind];
      const mod = filterMod(one);
      const next = fx.grow(mod, at);
      const bigger = new OffscreenCanvas(next.w, next.h);
      if (any) fx.paint(bigger.getContext("2d"), out, mod, at, next);
      out = bigger;
      at = next;
    } else if (MODIFIERS[one.kind] && any) {
      const was = new OffscreenCanvas(out.width, out.height);
      was.getContext("2d").drawImage(out, 0, 0);
      g.clearRect(0, 0, out.width, out.height);
      g.save();
      g.filter = filterText(one);
      g.drawImage(was, 0, 0);
      g.restore();
    } else if (EFFECTS[one.kind] && any) {
      EFFECTS[one.kind].apply(out, filterMod(one));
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

// Every field of a modifier, as the type keeps it (what an offer must be). (Pages site: and those of the
// transform's AviUtl settings and of the effects.)
const WHOLE = {
  kind: "brightness", amount: 120, on: true, name: "", size: [...SHEET], fill: "", blend: "source-over", image: "", x: 0, y: 0, scale: 100, rotation: 0, opacity: 100, title: "", reachX: [-SHEET[0], SHEET[0]], reachY: [-SHEET[1], SHEET[1]],
  aspect: 0, cx: 0, cy: 0, flipX: false, flipY: false, clip: false,
  dx: 4, dy: 4, density: 60, spread: 8, color: "#000000", strength: 100, keepLuma: true, angle: 0, band: 100, form: "line", colorA: "#ffffff", colorB: "#000000",
  span: 100, top: 0, bottom: 0, left: 0, right: 0, soft: 0, figure: "circle", maskInvert: false, edgeFill: false, side: "bottom", decay: 0, gap: 0, nx: 2, ny: 2,
  keyHue: 24, keySat: 50, despill: true, keyRange: 10, level: 50, keyMode: "dark", bright: 100, contrastPct: 100, hueTurn: 0, luma: 100, sat: 100, saturateClip: false,
  red: 0, green: 0, blue: 0, hueShift: 0, satShift: 0, valShift: 0, fromColor: "#ff0000", toColor: "#0000ff", power: 100, range: 20, threshold: 50, shift: 5, pair: "rb",
  grain: 1, mono: false, target: "color", seed: 0, keepSize: false, tint: false, glowShape: "soft", wave: 10, period: 40, phase: 0, vertical: false,
};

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
      const mods = stackOf(v).filter((m) => m.on && isFilter(m.kind)).length;
      return [record(v).hidden === true ? t("paint.layer.hidden") : "", mods ? t("paint.layer.mods", { n: mods }) : ""].filter(Boolean).join(" · ");
    },
  },
  "paint.modifier": {
    format: (v) => {
      const one = record(v);
      if (one.kind === CREATE || one.kind === IMAGE || one.kind === TRANSFORM || EFFECTS[one.kind]) return t(`paint.mod.${one.kind}`);
      const mod = filterMod(one);
      return `${t(`paint.mod.${mod.kind}`)} ${mod.amount}${MODIFIERS[mod.kind].unit}`;
    },
    // One to start from for each kind (the add button of the stack asks which). Each is whole (every field of the
    // type), as the type would keep it.
    offers: () =>
      [[CREATE, { amount: 0 }], [IMAGE, { amount: 0 }], [TRANSFORM, { amount: 0 }], ...FILTER_ORDER.map((kind) => [kind, startOf(kind)])].map(([kind, start]) => ({
        id: `kind:${kind}`,
        name: t(`paint.mod.${kind}`),
        value: { ...WHOLE, size: [...SHEET], kind, ...start },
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
  // The held layer shown or hidden (added for the Pages site by tools/slim.mjs).
  "paint.layer.visible": {
    read: (api, item) => {
      const held = heldLayer(api, item);
      return held ? held.value.hidden !== true : true;
    },
    write: (api, value, item) => {
      const held = heldLayer(api, item);
      if (held) putHeld(api, item, { ...held, value: { ...held.value, hidden: value === false } });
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
// (Pages site: a hidden layer is not drawn; a layer whose transform says so is cut to the shape of the
// layer drawn before it -- AviUtl's "clip by the object above" --, drawn alone first; the picture stands at
// draw.bounds.)
export const isHidden = (node) => record(node && node.value).hidden === true;
export function paintSheet(g, layers, sheet, pictureOf) {
  g.clearRect(0, 0, sheet.w, sheet.h);
  if (sheet.paper) {
    g.fillStyle = sheet.paper;
    g.fillRect(0, 0, sheet.w, sheet.h);
  }
  const shown = layersOf(layers).filter((node) => !isHidden(node));
  const draws = shown.map((node) => drawOf(node.value, sheet));
  // The shape of the layer before (drawn alone), for one that is cut to it; null: nothing there.
  let before = null;
  shown.forEach((node, i) => {
    const draw = draws[i];
    const clipped = draw.place.clip;
    const keep = Boolean(draws[i + 1]?.place.clip);
    const picture = clipped && !before ? null : pictureOf(node, draw);
    if (!clipped && !keep) {
      before = null;
      if (!picture) return;
      blendOnto(g, draw.blend, (b) => {
        b.globalAlpha = draw.alpha;
        b.transform(...draw.matrix);
        b.drawImage(picture, draw.bounds.x, draw.bounds.y);
      });
      return;
    }
    const alone = picture ? new OffscreenCanvas(sheet.w, sheet.h) : null;
    if (alone) {
      const a = alone.getContext("2d");
      a.globalAlpha = draw.alpha;
      a.transform(...draw.matrix);
      a.drawImage(picture, draw.bounds.x, draw.bounds.y);
      a.setTransform(1, 0, 0, 1, 0, 0);
      a.globalAlpha = 1;
      if (clipped) {
        a.globalCompositeOperation = "destination-in";
        a.drawImage(before, 0, 0);
      }
      blendOnto(g, draw.blend, (b) => b.drawImage(alone, 0, 0));
    }
    before = keep ? alone : null;
  });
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
    if (isHidden(node)) continue;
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

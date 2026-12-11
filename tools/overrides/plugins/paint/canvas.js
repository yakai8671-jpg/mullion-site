/* Paint -- the canvas (control `paint.canvas`, declared in controls/canvas.json).
 *
 * A drawing on the shell's canvas, the sheet the project layer says. The pixels of each "load image" of a
 * layer live here in a canvas of the layer's own size, loaded from its picture; each layer's picture is its
 * stack applied from the top down (layerPicture), and the layers are drawn together in their order (the last
 * in front), each placed by its transform (moved, scaled and turned about its middle) with its opacity and
 * blend, onto the sheet, and the sheet onto the screen (fitted, then zoomed and moved as the item's `view`
 * says: the wheel zooms, the middle button or ctrl + drag moves).
 * A stroke paints at once into the layer's last "load image" (one is made, after its last "create layer",
 * when it has none; the pointer is taken back through the layer's transform); when it ends the pixels are
 * kept as a file of the library's and handed back (`stroke`) as that picture. Undo and redo are the item's (its history, pressed from the card's bar or ctrl+z / ctrl+y here).
 * The outlines of the picked layer or of every layer (`outline`) are drawn dashed over the sheet, with their
 * names when asked. It touches no element of the page.
 * The colour is not a tool here: the colour card's eyedropper (or the key i) waits for a press, and a press on
 * this canvas gives it the colour of the sheet there, alpha too. A brush colour that is not solid paints the
 * whole stroke at its alpha (the stroke is drawn solid apart and laid over the layer's pixels as it was).
 * (Changed for the Pages site by tools/slim.mjs: alpha, and the colour picker moved to the colour card.) */
import { apply, CREATE, drawOf, IMAGE, imageSlotOf, invertOf, layerPicture, layersOf, newId, paintedOf, paintSheet, projectOf, sheetOf as sheetOfProject, stackOf, viewOf, ZOOM } from "./scripts.js";

let t = (key) => key;
export function initialize({ core }) {
  t = core.t;
}

const MARGIN = 16;

const stateOf = (surface) => {
  if (!surface.paint) {
    surface.paint = { cache: new Map(), doc: null, view: { zoom: 1, x: 0, y: 0 }, seenView: "", stroke: null, pan: null, pointer: null, pending: "", seq: new Map(), checker: null };
  }
  return surface.paint;
};

const sheetOf = (p) => sheetOfProject(projectOf(p.layers));

// The view the item says, taken whenever it changes there (a button of the bar); the drawing's own until then.
function viewIn(surface) {
  const state = stateOf(surface);
  const given = JSON.stringify(viewOf(surface.params.viewport));
  if (given !== state.seenView) {
    state.seenView = given;
    state.view = JSON.parse(given);
  }
  return state.view;
}
// The view the drawing moved to, handed back to the item.
function keepView(surface) {
  const state = stateOf(surface);
  state.seenView = JSON.stringify(viewOf(state.view));
  if (typeof surface.params.setView === "function") surface.params.setView({ value: viewOf(state.view) });
}

// The pixels of a "load image" (`id`: the layer's and its own), the layer's size, loaded from its picture
// when that changes.
function pixelsOf(surface, id, image, w, h) {
  const state = stateOf(surface);
  let entry = state.cache.get(id);
  if (!entry) {
    entry = { canvas: new OffscreenCanvas(w, h), src: null, token: 0 };
    state.cache.set(id, entry);
  }
  if (entry.canvas.width !== w || entry.canvas.height !== h) {
    const old = entry.canvas;
    entry.canvas = new OffscreenCanvas(w, h);
    entry.canvas.getContext("2d").drawImage(old, 0, 0);
  }
  if (image !== undefined && entry.src !== image) {
    entry.src = image;
    const token = (entry.token += 1);
    const g = entry.canvas.getContext("2d");
    if (!image) g.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
    else {
      surface
        .loadImage(image)
        .then((bitmap) => {
          if (entry.token !== token) return;
          g.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
          g.drawImage(bitmap, 0, 0);
          surface.requestDraw();
        })
        .catch(() => {});
    }
  }
  return entry;
}

// Where the sheet is on the screen.
function placeOf(surface) {
  const { w, h } = sheetOf(surface.params);
  const { width, height } = surface.size;
  const view = viewIn(surface);
  const fit = Math.max(0.01, Math.min((width - MARGIN * 2) / w, (height - MARGIN * 2) / h));
  const scale = fit * view.zoom;
  return { w, h, scale, x: (width - w * scale) / 2 + view.x, y: (height - h * scale) / 2 + view.y };
}
const toSheet = (place, x, y) => ({ x: (x - place.x) / place.scale, y: (y - place.y) / place.scale });
const toScreen = (place, p) => ({ x: place.x + p.x * place.scale, y: place.y + p.y * place.scale });

// The layers drawn together on the sheet.
function compose(surface) {
  const state = stateOf(surface);
  const p = surface.params;
  const sheet = sheetOf(p);
  if (!state.doc || state.doc.width !== sheet.w || state.doc.height !== sheet.h) state.doc = new OffscreenCanvas(sheet.w, sheet.h);
  const layers = layersOf(p.layers);
  if (state.pending && layers.some((node) => node.id === state.pending)) state.pending = "";
  // A "load image" a stroke is making stands where it will be until the layer has it.
  const made = state.made;
  if (made && layers.some((node) => node.id === made.layer && stackOf(node.value).some((one) => one.id === made.mod))) state.made = null;
  const ids = new Set();
  const g = state.doc.getContext("2d");
  paintSheet(g, p.layers, sheet, (node, draw) => {
    let stack = draw.stack;
    if (state.made && state.made.layer === node.id) {
      const at = imageSlotOf(stack);
      stack = [...stack.slice(0, at), { id: state.made.mod, kind: IMAGE, on: true, image: undefined, blend: "source-over" }, ...stack.slice(at)];
    }
    return layerPicture({ ...draw, stack }, (one) => {
      const key = `${node.id}/${one.id}`;
      ids.add(key);
      return pixelsOf(surface, key, one.image, draw.size.w, draw.size.h).canvas;
    });
  });
  const pendingKey = state.pending && state.made ? `${state.pending}/${state.made.mod}` : "";
  for (const key of state.cache.keys()) if (!ids.has(key) && key !== pendingKey) state.cache.delete(key);
  // Painted before there was a layer: in front until the layer comes back.
  if (pendingKey && state.cache.has(pendingKey)) g.drawImage(state.cache.get(pendingKey).canvas, 0, 0);
  return state.doc;
}

function checkerOf(state, g) {
  if (!state.checker) {
    const tile = new OffscreenCanvas(16, 16);
    const c = tile.getContext("2d");
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 16, 16);
    c.fillStyle = "#d8d8d8";
    c.fillRect(0, 0, 8, 8);
    c.fillRect(8, 8, 8, 8);
    state.checker = tile;
  }
  return g.createPattern(state.checker, "repeat");
}

// ---- the layer a stroke goes on -----------------------------------------------------------------------
// The picked layer (not the project), else the one in front, else a new one (made when the stroke is handed
// back), with how it is drawn (its size and its matrix) and the "load image" painted into (`mod`, made when
// there is none).
function targetOf(surface) {
  const state = stateOf(surface);
  const layers = layersOf(surface.params.layers);
  const sheet = sheetOf(surface.params);
  const picked = layers.find((node) => node.id === surface.params.picked) || layers[layers.length - 1];
  if (picked) {
    const painted = paintedOf(stackOf(picked.value));
    if (painted) return { id: picked.id, mod: painted.id, create: false, draw: drawOf(picked.value, sheet) };
    if (!state.made || state.made.layer !== picked.id) state.made = { layer: picked.id, mod: newId("m") };
    return { id: picked.id, mod: state.made.mod, create: false, draw: drawOf(picked.value, sheet) };
  }
  if (!state.pending) state.pending = newId("l");
  if (!state.made || state.made.layer !== state.pending) state.made = { layer: state.pending, mod: newId("m") };
  return { id: state.pending, mod: state.made.mod, create: true, draw: { size: { w: sheet.w, h: sheet.h }, place: { scale: 1 }, matrix: [1, 0, 0, 1, 0, 0] } };
}

const asDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// The pixels handed back as the "load image"'s picture (the last of them only, if strokes overtake each other).
async function commit(surface, id, mod, create) {
  const state = stateOf(surface);
  const key = `${id}/${mod}`;
  const entry = state.cache.get(key);
  if (!entry || typeof surface.params.stroke !== "function") return;
  const seq = (state.seq.get(key) || 0) + 1;
  state.seq.set(key, seq);
  try {
    const data = await asDataUrl(await entry.canvas.convertToBlob({ type: "image/png" }));
    const store = surface.api && surface.api.store;
    const address = store && store.keepFile ? await store.keepFile(data).catch(() => data) : data;
    if (state.seq.get(key) !== seq) return;
    entry.src = address;
    surface.params.stroke({ value: { layer: id, mod, image: address, create } });
  } catch (error) {
    surface.setStatus(String(error && error.message ? error.message : error), { error: true });
  }
}

// ---- tools --------------------------------------------------------------------------------------------
// A line in the layer's own pixels; `size` is the brush in them (the sheet's size over the layer's scale).
// A stroke of a colour that is not solid is drawn solid into its own canvas (`stroke.apart`), which is laid
// over the pixels as they were when it started at the colour's alpha, so where it crosses itself it is no
// darker.
function paintLine(surface, entry, from, to, size, stroke = null) {
  const p = surface.params;
  const apart = stroke && stroke.apart;
  const g = (apart ? apart.canvas : entry.canvas).getContext("2d");
  g.save();
  g.globalCompositeOperation = p.tool === "eraser" && !apart ? "destination-out" : "source-over";
  g.strokeStyle = g.fillStyle = apart ? apart.solid : p.color || "#000000";
  g.lineWidth = size;
  g.lineCap = "round";
  g.lineJoin = "round";
  if (from.x === to.x && from.y === to.y) {
    g.beginPath();
    g.arc(to.x, to.y, size / 2, 0, Math.PI * 2);
    g.fill();
  } else {
    g.beginPath();
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
    g.stroke();
  }
  g.restore();
  if (apart) {
    const out = entry.canvas.getContext("2d");
    out.save();
    out.globalCompositeOperation = "copy";
    out.drawImage(apart.before, 0, 0);
    out.globalCompositeOperation = "source-over";
    out.globalAlpha = apart.alpha;
    out.drawImage(apart.canvas, 0, 0);
    out.restore();
  }
}
// What a brush stroke about to start needs apart (see paintLine), or null for a solid colour or the eraser.
function apartOf(surface, entry) {
  const p = surface.params;
  const [r, g, b, a] = rgbOf(p.color || "#000000");
  if (p.tool === "eraser" || a >= 255) return null;
  const { width: w, height: h } = entry.canvas;
  const before = new OffscreenCanvas(w, h);
  before.getContext("2d").drawImage(entry.canvas, 0, 0);
  return { before, canvas: new OffscreenCanvas(w, h), solid: hexOf(r, g, b), alpha: a / 255 };
}

// "#rrggbb", and "#rrggbbaa" when the alpha is given and not 255.
const hexOf = (r, g, b, a = 255) => `#${(a < 255 ? [r, g, b, a] : [r, g, b]).map((n) => n.toString(16).padStart(2, "0")).join("")}`;
const rgbOf = (hex) => {
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(hex || ""));
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, m && m[2] ? parseInt(m[2], 16) : 255];
};

// Fills the region of like colour around the point (in the layer's pixels), as the sheet shows it there: the
// sheet is taken back through the layer's transform first.
function fill(surface, entry, at, matrix) {
  const state = stateOf(surface);
  const { width: w, height: h } = entry.canvas;
  const x0 = Math.floor(at.x);
  const y0 = Math.floor(at.y);
  if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h) return false;
  const back = new OffscreenCanvas(w, h);
  const bg = back.getContext("2d");
  bg.setTransform(...invertOf(matrix));
  bg.drawImage(compose(surface), 0, 0);
  const seen = bg.getImageData(0, 0, w, h).data;
  const g = entry.canvas.getContext("2d");
  const out = g.getImageData(0, 0, w, h);
  const [r, gr, b, a] = rgbOf(surface.params.color);
  // The colour laid over the pixel there (at its alpha, which is the whole of it when solid).
  const sa = a / 255;
  const put = (i) => {
    const d = out.data;
    const da = (d[i + 3] / 255) * (1 - sa);
    const oa = sa + da;
    if (!oa) return d.set([0, 0, 0, 0], i);
    d.set([Math.round((r * sa + d[i] * da) / oa), Math.round((gr * sa + d[i + 1] * da) / oa), Math.round((b * sa + d[i + 2] * da) / oa), Math.round(oa * 255)], i);
  };
  const start = (y0 * w + x0) * 4;
  const tol = Math.max(0, Math.min(255, Number.isFinite(Number(surface.params.tolerance)) ? Number(surface.params.tolerance) : 32));
  const like = (i) => Math.abs(seen[i] - seen[start]) <= tol && Math.abs(seen[i + 1] - seen[start + 1]) <= tol && Math.abs(seen[i + 2] - seen[start + 2]) <= tol && Math.abs(seen[i + 3] - seen[start + 3]) <= tol;
  const done = new Uint8Array(w * h);
  const stack = [x0, y0];
  while (stack.length) {
    const y = stack.pop();
    let x = stack.pop();
    while (x >= 0 && !done[y * w + x] && like((y * w + x) * 4)) x -= 1;
    x += 1;
    let up = false;
    let down = false;
    while (x < w && !done[y * w + x] && like((y * w + x) * 4)) {
      const i = y * w + x;
      done[i] = 1;
      put(i * 4);
      for (const [dy, flag] of [[-1, "up"], [1, "down"]]) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const open = !done[ny * w + x] && like((ny * w + x) * 4);
        if (open && !(flag === "up" ? up : down)) stack.push(x, ny);
        if (flag === "up") up = open;
        else down = open;
      }
      x += 1;
    }
  }
  // One pixel more around the region, so no seam is left along a smoothed edge.
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (done[i] === 1 || !((x > 0 && done[i - 1] === 1) || (x < w - 1 && done[i + 1] === 1) || (y > 0 && done[i - w] === 1) || (y < h - 1 && done[i + w] === 1))) continue;
      put(i * 4);
    }
  }
  g.putImageData(out, 0, 0);
  state.doc = null;
  return true;
}

// The colour of the sheet at a point (the layers drawn together on the paper), alpha too; null off the sheet.
function colorAt(surface, at) {
  const { w, h } = sheetOf(surface.params);
  const x = Math.floor(at.x);
  const y = Math.floor(at.y);
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  const [r, g, b, a] = compose(surface).getContext("2d").getImageData(x, y, 1, 1).data;
  return hexOf(r, g, b, a);
}
// The page's eyedropper (the colour card's), when it is waiting for a press.
const dropper = () => {
  const one = globalThis.__muEyedropper;
  return one && one.active ? one : null;
};

// The outlines asked for: the picked layer's, or every layer's, dashed; with the layer's name at its corner.
function drawOutlines(surface, g, place, theme) {
  const p = surface.params;
  const asked = Array.isArray(p.outline) ? p.outline : [];
  const all = asked.includes("all");
  if (!all && !asked.includes("picked")) return;
  const layers = layersOf(p.layers).filter((node) => all || node.id === p.picked);
  for (const node of layers) {
    const draw = drawOf(node.value, sheetOf(p));
    const { w, h } = draw.size;
    const corners = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }].map((one) => toScreen(place, apply(draw.matrix, one)));
    const picked = node.id === p.picked;
    // A light line under dashes, so the dashes are seen on a dark picture and on a light one.
    for (const [color, width, dash] of [["rgba(255,255,255,0.9)", 1.5, []], [picked ? theme.accent : "rgba(0,0,0,0.85)", 1.5, [6, 4]]]) {
      g.save();
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(dash);
      g.beginPath();
      corners.forEach((one, i) => (i ? g.lineTo(one.x, one.y) : g.moveTo(one.x, one.y)));
      g.closePath();
      g.stroke();
      g.restore();
    }
    if (!asked.includes("names")) continue;
    const name = (stackOf(node.value).find((one) => one.kind === CREATE) || {}).name || t("paint.layer.unnamed");
    g.save();
    g.font = `${theme.fontSize || 11}px ${theme.sans || "sans-serif"}`;
    g.textBaseline = "bottom";
    const pad = 3;
    const width = g.measureText(name).width + pad * 2;
    const height = (theme.fontSize || 11) + pad * 2;
    // Over the top corner (the left of two at one height), kept inside the view.
    const top = corners.reduce((best, one) => (one.y < best.y - 0.5 || (Math.abs(one.y - best.y) <= 0.5 && one.x < best.x) ? one : best));
    const at = { x: Math.max(2, Math.min(surface.size.width - width - 2, top.x)), y: Math.max(height + 2, Math.min(surface.size.height - 2, top.y)) };
    g.fillStyle = picked ? theme.accent : "rgba(0,0,0,0.65)";
    g.fillRect(at.x, at.y - height, width, height);
    g.fillStyle = "#ffffff";
    g.fillText(name, at.x + pad, at.y - pad);
    g.restore();
  }
}

const TOOL_KEYS = { b: "brush", e: "eraser", g: "fill" };
const CURSORS = { brush: "crosshair", eraser: "crosshair", fill: "cell" };

export const canvases = {
  "paint.canvas": {
    draw(surface) {
      const state = stateOf(surface);
      const p = surface.params;
      const { width, height, ratio } = surface.size;
      const g = surface.canvas.getContext("2d");
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      // The box takes the sheet's shape.
      const sheetSize = sheetOf(p);
      if (state.aspect !== sheetSize.w / sheetSize.h) {
        state.aspect = sheetSize.w / sheetSize.h;
        surface.setAspect(state.aspect);
      }
      const place = placeOf(surface);
      const sheet = compose(surface);
      const sw = place.w * place.scale;
      const sh = place.h * place.scale;
      g.save();
      g.translate(place.x, place.y);
      g.fillStyle = checkerOf(state, g);
      g.fillRect(0, 0, sw, sh);
      g.restore();
      g.imageSmoothingEnabled = place.scale < 1;
      g.drawImage(sheet, place.x, place.y, sw, sh);
      const theme = surface.theme();
      g.strokeStyle = theme.border;
      g.lineWidth = 1;
      g.strokeRect(Math.round(place.x) - 0.5, Math.round(place.y) - 0.5, Math.round(sw) + 1, Math.round(sh) + 1);
      drawOutlines(surface, g, place, theme);
      // The brush, where the pointer is.
      if (state.pointer && !state.pan && !dropper() && (p.tool === "brush" || p.tool === "eraser")) {
        const r = Math.max(1, ((Number(p.size) || 12) * place.scale) / 2);
        for (const [color, width2] of [["rgba(0,0,0,0.7)", 3], ["rgba(255,255,255,0.9)", 1]]) {
          g.strokeStyle = color;
          g.lineWidth = width2;
          g.beginPath();
          g.arc(state.pointer.x, state.pointer.y, r, 0, Math.PI * 2);
          g.stroke();
        }
      }
      surface.setCursor(state.pan ? "grabbing" : dropper() ? "crosshair" : CURSORS[p.tool] || "crosshair");
    },
    pointer(surface, e) {
      const state = stateOf(surface);
      const p = surface.params;
      const place = placeOf(surface);
      const at = toSheet(place, e.x, e.y);
      if (e.kind === "wheel") {
        const view = state.view;
        const zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], view.zoom * Math.exp(-e.deltaY * 0.0015)));
        const scale = (place.scale / view.zoom) * zoom;
        state.view = {
          zoom,
          x: e.x - at.x * scale - (surface.size.width - place.w * scale) / 2,
          y: e.y - at.y * scale - (surface.size.height - place.h * scale) / 2,
        };
        keepView(surface);
        surface.requestDraw();
        return;
      }
      if (e.kind === "leave") {
        state.pointer = null;
        surface.requestDraw();
        return;
      }
      state.pointer = { x: e.x, y: e.y };
      if (e.kind === "down") {
        if (e.button === 1 || (e.button === 0 && e.ctrlKey)) {
          state.pan = { x: e.x, y: e.y };
        } else if (e.button === 0) {
          const picking = dropper();
          if (picking) {
            const hex = colorAt(surface, at);
            if (hex) picking.take(hex);
            else picking.stop();
          } else {
            const target = targetOf(surface);
            // A layer at a scale of 0 is drawn at no size: there is nowhere on it to paint.
            if (!target.draw.place.scale) return surface.requestDraw();
            const { w, h } = target.draw.size;
            const entry = pixelsOf(surface, `${target.id}/${target.mod}`, undefined, w, h);
            const back = invertOf(target.draw.matrix);
            const here = apply(back, at);
            if (p.tool === "fill") {
              if (fill(surface, entry, here, target.draw.matrix)) commit(surface, target.id, target.mod, target.create);
            } else {
              const size = Math.max(0.5, (Number(p.size) || 12) / (target.draw.place.scale || 1));
              state.stroke = { ...target, entry, back, size, last: here, apart: apartOf(surface, entry) };
              paintLine(surface, entry, here, here, size, state.stroke);
            }
          }
        }
      } else if (e.kind === "move") {
        if (state.pan) {
          state.view = { ...state.view, x: state.view.x + e.x - state.pan.x, y: state.view.y + e.y - state.pan.y };
          state.pan = { x: e.x, y: e.y };
        } else if (state.stroke) {
          const here = apply(state.stroke.back, at);
          paintLine(surface, state.stroke.entry, state.stroke.last, here, state.stroke.size, state.stroke);
          state.stroke.last = here;
        }
      } else if (e.kind === "up" || e.kind === "cancel") {
        if (state.pan) {
          state.pan = null;
          keepView(surface);
        }
        if (state.stroke) {
          const { id, mod, create } = state.stroke;
          state.stroke = null;
          commit(surface, id, mod, create);
        }
      }
      surface.requestDraw();
    },
    key(surface, e) {
      const key = String(e.key || "").toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const p = surface.params;
      if (ctrl && key === "z" && !e.shiftKey && typeof p.undo === "function") return p.undo(), true;
      if (ctrl && (key === "y" || (key === "z" && e.shiftKey)) && typeof p.redo === "function") return p.redo(), true;
      if (!ctrl && !e.altKey && TOOL_KEYS[key] && typeof p.setTool === "function") {
        p.setTool({ value: TOOL_KEYS[key] });
        return true;
      }
      // i: the eyedropper, for the tool's colour (the next press on the sheet picks it).
      const eyedropper = globalThis.__muEyedropper;
      if (!ctrl && !e.altKey && key === "i" && eyedropper && typeof p.pick === "function") {
        eyedropper.start((hex) => p.pick({ value: hex }));
        surface.requestDraw();
        return true;
      }
      return false;
    },
    detach(surface) {
      delete surface.paint;
    },
  },
};

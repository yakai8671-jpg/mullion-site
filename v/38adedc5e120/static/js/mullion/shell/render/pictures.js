/* Pictures worked on in the page, for plugins (every item's api.pictures, permissions' BASE):
 * a plugin's scripts do not draw on a canvas of their own (docs/single-dom-module-proposal.md,
 * stage 6). Each takes a picture as a data URL or an address the page can load, and answers a
 * data URL.
 *
 *   fit(src, { maxChars, sides | shrink, type, quality, background })
 *       src itself when it is short enough; else drawn again smaller until it is: at each of
 *       `sides` (the longer side, px), or from `shrink.from` px down by `shrink.factor` for
 *       `shrink.tries` times. null when none is.
 *   scale(src, { area, step, type, quality, background })
 *       about `area` pixels, each side a multiple of `step` (and at least four of them).
 *   columns(src, count)
 *       the picture cut into `count` equal columns, left to right (PNG).
 *   resize(blob, { maxSide, type, quality })
 *       no side longer than `maxSide`, decoded from the bytes (a hidden window is never drawn,
 *       and a picture decoded through an <img> there waits for it).
 */
import { document } from "./deps.js";

const load = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not read ${String(src).slice(0, 60)}`));
    img.src = src;
  });

function draw(source, width, height, { background = null, from = null } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const g = canvas.getContext("2d");
  if (background) {
    g.fillStyle = background;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  g.imageSmoothingQuality = "high";
  if (from) g.drawImage(source, from.x, from.y, from.w, from.h, 0, 0, canvas.width, canvas.height);
  else g.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const sizeOf = (img) => ({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });

export const pictureTools = Object.freeze({
  async fit(src, { maxChars, sides = null, shrink = null, type = "image/jpeg", quality = 0.9, background = null } = {}) {
    if (!src || src.length <= maxChars) return src || "";
    let img;
    try {
      img = await load(src);
    } catch {
      return null;
    }
    const { w, h } = sizeOf(img);
    const longest = Math.max(w, h);
    const scales = sides
      ? sides.map((side) => Math.min(1, side / longest))
      : Array.from({ length: shrink.tries }, (_, k) => Math.min(1, shrink.from / longest) * shrink.factor ** k);
    for (const scale of scales) {
      const out = draw(img, w * scale, h * scale, { background }).toDataURL(type, quality);
      if (out.length <= maxChars) return out;
    }
    return null;
  },
  async scale(src, { area, step = 16, type = "image/png", quality, background = "#ffffff" } = {}) {
    const img = await load(src);
    const { w, h } = sizeOf(img);
    const s = Math.sqrt(area / (w * h));
    const width = Math.max(step * 4, Math.round((w * s) / step) * step);
    const height = Math.max(step * 4, Math.round((h * s) / step) * step);
    return draw(img, width, height, { background }).toDataURL(type, quality);
  },
  async columns(src, count) {
    const img = await load(src);
    const { w: whole, h } = sizeOf(img);
    const w = Math.floor(whole / count);
    return Array.from({ length: count }, (_, index) => draw(img, w, h, { from: { x: index * w, y: 0, w, h } }).toDataURL("image/png"));
  },
  async resize(blob, { maxSide, type = "image/jpeg", quality = 0.85 } = {}) {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const out = draw(bitmap, bitmap.width * scale, bitmap.height * scale).toDataURL(type, quality);
    bitmap.close();
    return out;
  },
});

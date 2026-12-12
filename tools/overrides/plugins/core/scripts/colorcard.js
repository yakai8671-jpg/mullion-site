/* colorcard: a colour (type `color`, "#rrggbb", "#rrggbbaa" when it is not fully opaque, or "" for the
 * theme's own), as a card.
 * The shell's card header (grip, name, presets -- where the colours that were the only
 * choices now are), and in the body: a colour circle (hue round it, strength out from the
 * middle, at the brightness the colour has), the colour as a bar with the eyedropper beside it, a slider for
 * each of red, green, blue and alpha (0 clear, 255 solid), one for its brightness (the circle's shade, 0-100),
 * and the code. Every change is the value; the card redraws from it.
 *
 * (Changed for the Pages site by tools/slim.mjs, from the build's own colorcard.js: alpha, the eyedropper
 * -- anywhere on the page, with a popup of the colour under the pointer --, and the card's least width.)
 */

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;

// "#rgb" / "#rgba" / "#rrggbb" / "#rrggbbaa" (with or without "#") -> "#rrggbb", or "#rrggbbaa" when not
// fully opaque; anything else -> null.
function normalColor(text) {
  let s = String(text || "").trim().toLowerCase();
  if (!s) return "";
  if (!s.startsWith("#")) s = `#${s}`;
  if (/^#[0-9a-f]{3,4}$/.test(s)) s = `#${[...s.slice(1)].map((c) => c + c).join("")}`;
  if (!HEX.test(s)) return null;
  return s.length === 9 && s.endsWith("ff") ? s.slice(0, 7) : s;
}

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const alphaOf = (hex) => (HEX.test(hex || "") && hex.length === 9 ? parseInt(hex.slice(7, 9), 16) : 255);
const byte = (n) => Math.max(0, Math.min(255, Math.round(n)));
const toHex = (rgb, alpha = 255) =>
  `#${rgb.map((n) => byte(n).toString(16).padStart(2, "0")).join("")}${byte(alpha) < 255 ? byte(alpha).toString(16).padStart(2, "0") : ""}`;

function rgbToHsv([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max / 255 };
}

function hsvToRgb({ h, s, v }) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

// The eyedropper, one for the page: started from a colour card's button (or a canvas's own key), it waits for
// the next press anywhere on the page and takes the colour shown there. While it waits, a small popup by the
// pointer shows the colour under it and its code. A picture that knows its own colours (paint's sheet, alpha
// too) says them through `source(element, colourAt)`; anywhere else the colour is what the page draws there,
// worked out from the elements under the pointer: their backgrounds (gradients too), borders, text and icons,
// pictures and canvases, laid over each other with their opacity. Escape, the card's button again, or a press
// of another button than the main one ends it with nothing picked. A touch or a pen takes the colour where it
// is lifted, so it can be moved with the popup showing first.
// (Added for the Pages site by tools/slim.mjs; before, only paint's canvas could be picked from.)
const DROPPER =
  globalThis.__muEyedropper ||
  (globalThis.__muEyedropper = (() => {
    let now = null;
    const sources = new WeakMap();
    const root = () => document.documentElement;
    const words = { hint: "Click to take · Esc to cancel" };

    // ---- colours of the page ----------------------------------------------------------------------------
    const scratch = (w = 1, h = 1) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c.getContext("2d", { willReadFrequently: true });
    };
    const one = scratch();
    // A pixel of an image, canvas or video as [r, g, b, a 0..1]; null where it cannot be read.
    const pixelOf = (image, sx, sy) => {
      try {
        one.clearRect(0, 0, 1, 1);
        one.drawImage(image, Math.floor(sx), Math.floor(sy), 1, 1, 0, 0, 1, 1);
        const d = one.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3] / 255];
      } catch {
        return null;
      }
    };
    // Any CSS colour as [r, g, b, a 0..1] (read back from a canvas, so every form the browser knows works).
    const parsed = new Map();
    const colorOf = (css) => {
      if (!css || css === "transparent" || css === "none") return null;
      if (parsed.has(css)) return parsed.get(css);
      let out = null;
      const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(css);
      if (m) out = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : m[5] ? m[4] / 100 : +m[4]];
      else {
        one.clearRect(0, 0, 1, 1);
        one.fillStyle = "rgba(0,0,0,0)";
        one.fillStyle = css;
        one.fillRect(0, 0, 1, 1);
        const d = one.getImageData(0, 0, 1, 1).data;
        out = d[3] ? [d[0], d[1], d[2], d[3] / 255] : null;
      }
      if (parsed.size > 500) parsed.clear();
      parsed.set(css, out);
      return out;
    };
    const px = (v) => parseFloat(v) || 0;
    // The element's own opacity times all its ancestors'.
    const opacityOf = (el, seen) => {
      if (!el || el.nodeType !== 1) return 1;
      if (seen.has(el)) return seen.get(el);
      const o = (parseFloat(getComputedStyle(el).opacity) || 0) * opacityOf(el.parentElement || (el.parentNode && el.parentNode.host), seen);
      seen.set(el, o);
      return o;
    };
    const fontOf = (s) => `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    // How much of a glyph `text` drawn in `style` with its baseline at (bx, by) covers the point (x, y), 0..1.
    // (The page puts a line's baseline on a whole pixel: callers round `by`.)
    const glyph = scratch(64, 64);
    const coverage = (text, style, bx, by, x, y) => {
      const g = glyph;
      g.font = fontOf(style);
      if ("letterSpacing" in g) g.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
      g.textBaseline = "alphabetic";
      g.clearRect(0, 0, 64, 64);
      // The point at the middle of the scratch canvas: the glyph drawn where it stands from the point.
      g.fillStyle = "#000";
      g.fillText(text, 32 + bx - x, 32 + by - y);
      return g.getImageData(32, 32, 1, 1).data[3] / 255;
    };
    // The text under the point: its element, its colour and how much of it covers the point.
    const textAt = (x, y) => {
      let node = null;
      let offset = 0;
      if (document.caretPositionFromPoint) {
        const pos = document.caretPositionFromPoint(x, y);
        if (pos) (node = pos.offsetNode), (offset = pos.offset);
      } else if (document.caretRangeFromPoint) {
        const range = document.caretRangeFromPoint(x, y);
        if (range) (node = range.startContainer), (offset = range.startOffset);
      }
      if (!node || node.nodeType !== 3 || !node.parentElement) return null;
      const text = node.data;
      const range = document.createRange();
      for (const at of [offset, offset - 1, offset + 1, offset - 2]) {
        if (at < 0 || at >= text.length) continue;
        const end = at + (text.codePointAt(at) > 0xffff ? 2 : 1);
        range.setStart(node, at);
        range.setEnd(node, end);
        for (const box of range.getClientRects()) {
          if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) continue;
          const ch = text.slice(at, end);
          if (!ch.trim()) return null;
          const style = getComputedStyle(node.parentElement);
          glyph.font = fontOf(style);
          const ascent = glyph.measureText(ch).fontBoundingBoxAscent;
          const fill = style.webkitTextFillColor && style.webkitTextFillColor !== style.color ? style.webkitTextFillColor : style.color;
          return { el: node.parentElement, color: colorOf(fill), cover: coverage(ch, style, box.left, Math.round(box.top + ascent), x, y) };
        }
      }
      return null;
    };
    // An icon or other words an element shows from its ::before (`content: "..."`), at the start of its content.
    const unescape = (s) => s.replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, "$1");
    const beforeAt = (el, style, x, y) => {
      const ps = getComputedStyle(el, "::before");
      const content = ps.content;
      if (!content || content[0] !== '"' || ps.display === "none" || ps.visibility === "hidden") return null;
      const text = unescape(content.slice(1, -1));
      if (!text.trim()) return null;
      const box = el.getBoundingClientRect();
      const left = box.left + px(style.borderLeftWidth) + px(style.paddingLeft);
      const top = box.top + px(style.borderTopWidth) + px(style.paddingTop);
      glyph.font = fontOf(style);
      const m = glyph.measureText("x");
      let base;
      if (style.display === "inline") base = top + m.fontBoundingBoxAscent;
      else {
        const lh = style.lineHeight === "normal" ? m.fontBoundingBoxAscent + m.fontBoundingBoxDescent : px(style.lineHeight);
        base = top + (lh - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
      }
      if (/px$/.test(ps.verticalAlign)) base -= px(ps.verticalAlign);
      // The page draws a box's insides from its top and left put on whole pixels.
      const cover = coverage(text, ps, Math.round(left), Math.round(Math.round(top) + base - top), x, y);
      const fill = ps.webkitTextFillColor && ps.webkitTextFillColor !== ps.color ? ps.webkitTextFillColor : ps.color;
      return cover ? { color: colorOf(fill), cover } : null;
    };
    // An image, canvas or video element: the pixel of its picture under the point (object-fit as drawn).
    const pictureAt = (el, style, x, y) => {
      const w = el.naturalWidth || el.videoWidth || el.width;
      const h = el.naturalHeight || el.videoHeight || el.height;
      if (!w || !h || (el.tagName === "IMG" && !el.complete)) return null;
      const box = el.getBoundingClientRect();
      const left = box.left + px(style.borderLeftWidth) + px(style.paddingLeft);
      const top = box.top + px(style.borderTopWidth) + px(style.paddingTop);
      const cw = box.width - px(style.borderLeftWidth) - px(style.borderRightWidth) - px(style.paddingLeft) - px(style.paddingRight);
      const ch = box.height - px(style.borderTopWidth) - px(style.borderBottomWidth) - px(style.paddingTop) - px(style.paddingBottom);
      if (cw <= 0 || ch <= 0) return null;
      let sx = cw / w;
      let sy = ch / h;
      const fit = style.objectFit || "fill";
      if (fit === "contain" || fit === "scale-down") sx = sy = Math.min(sx, sy, fit === "scale-down" ? 1 : Infinity);
      else if (fit === "cover") sx = sy = Math.max(sx, sy);
      else if (fit === "none") sx = sy = 1;
      const ix = (x - left - (cw - w * sx) / 2) / sx;
      const iy = (y - top - (ch - h * sy) / 2) / sy;
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) return null;
      return pixelOf(el, ix, iy);
    };
    // Whether a point is inside an element's border box with its rounded corners.
    const radiusOf = (v, w, h) => {
      const [a, b = a] = String(v).split(" ");
      const one = (s, whole) => (/%$/.test(s) ? (parseFloat(s) / 100) * whole : px(s));
      return [one(a, w), one(b, h)];
    };
    const insideRound = (style, box, x, y) => {
      const corners = [
        [style.borderTopLeftRadius, box.left, box.top, 1, 1],
        [style.borderTopRightRadius, box.right, box.top, -1, 1],
        [style.borderBottomRightRadius, box.right, box.bottom, -1, -1],
        [style.borderBottomLeftRadius, box.left, box.bottom, 1, -1],
      ];
      for (const [r, cx0, cy0, sx, sy] of corners) {
        const [rx, ry] = radiusOf(r, box.width, box.height);
        if (!rx || !ry) continue;
        const cx = cx0 + sx * rx;
        const cy = cy0 + sy * ry;
        if ((x - cx) * sx < 0 && (y - cy) * sy < 0 && ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 > 1) return false;
      }
      return true;
    };
    // An element's background with its border, as the browser draws it, when it has a background image (a
    // gradient): drawn once into a canvas through an SVG picture of a box with the same styles, kept until the
    // styles or the size change.
    const drawn = new WeakMap();
    const BOX = ["background-color", "background-image", "background-size", "background-position", "background-repeat", "background-origin", "background-clip",
      "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
      "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
      "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "padding-top", "padding-right", "padding-bottom", "padding-left"];
    const boxPicture = (el, style) => {
      const w = Math.max(1, Math.round(el.offsetWidth || el.getBoundingClientRect().width));
      const h = Math.max(1, Math.round(el.offsetHeight || el.getBoundingClientRect().height));
      const css = BOX.map((k) => `${k}:${style.getPropertyValue(k)}`).join(";").replace(/"/g, "'");
      const key = `${w}x${h};${css}`;
      const had = drawn.get(el);
      if (had && had.key === key) return had;
      const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">` +
        `<div xmlns="http://www.w3.org/1999/xhtml" style="box-sizing:border-box;width:${w}px;height:${h}px;${css.replace(/&/g, "&amp;").replace(/</g, "&lt;")}"></div></foreignObject></svg>`;
      const entry = { key, w, h, canvas: null, ready: null };
      entry.ready = new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const g = scratch(w, h);
          try {
            g.drawImage(img, 0, 0);
            g.getImageData(0, 0, 1, 1);
            entry.canvas = g.canvas;
          } catch {
            entry.canvas = null;
          }
          resolve();
        };
        img.onerror = () => resolve();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      });
      drawn.set(el, entry);
      return entry;
    };
    // What the element's border and background give at the point, [r, g, b, a] or null.
    const boxAt = async (el, style, x, y) => {
      const box = el.getBoundingClientRect();
      if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) return null;
      if (style.backgroundImage && style.backgroundImage !== "none" && !/url\(/.test(style.backgroundImage)) {
        const pic = boxPicture(el, style);
        await pic.ready;
        if (pic.canvas) {
          const got = pixelOf(pic.canvas, ((x - box.left) * pic.w) / box.width, ((y - box.top) * pic.h) / box.height);
          return got && got[3] ? got : null;
        }
      }
      if (!insideRound(style, box, x, y)) return null;
      const side = [
        ["Top", y - box.top],
        ["Bottom", box.bottom - y],
        ["Left", x - box.left],
        ["Right", box.right - x],
      ].find(([name, d]) => d < px(style[`border${name}Width`]) && !/none|hidden/.test(style[`border${name}Style`]));
      if (side) return colorOf(style[`border${side[0]}Color`]);
      return colorOf(style.backgroundColor);
    };
    const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan"]);
    // The colour the page shows at (x, y), as "#rrggbb" (or a source's own, alpha too).
    const pageColorAt = async (x, y) => {
      const stack = document.elementsFromPoint(x, y).filter((el) => !el.closest(".mu-eyedropper-pop"));
      const seen = new Map();
      const text = textAt(x, y);
      let [r, g, b, a] = [0, 0, 0, 0];
      const lay = (c, alpha = 1) => {
        if (!c) return;
        const k = (1 - a) * c[3] * alpha;
        r += c[0] * k;
        g += c[1] * k;
        b += c[2] * k;
        a += k;
      };
      for (const el of stack) {
        if (a > 0.998) break;
        const own = sources.get(el);
        if (own && a === 0) {
          const box = el.getBoundingClientRect();
          const hex = own(x, y, box);
          if (hex) return hex;
        }
        const opacity = opacityOf(el, seen);
        if (!opacity) continue;
        const style = getComputedStyle(el);
        if (style.visibility === "hidden") continue;
        if (text && text.el === el && text.color) lay(text.color, text.cover * opacity);
        const before = beforeAt(el, style, x, y);
        if (before && before.color) lay(before.color, before.cover * opacity);
        if (/^(CANVAS|IMG|VIDEO)$/.test(el.tagName)) lay(pictureAt(el, style, x, y), opacity);
        else if (el instanceof SVGElement && SHAPES.has(el.tagName)) {
          const fill = style.fill && !/^url|none/.test(style.fill) ? style.fill : style.stroke;
          const c = colorOf(fill);
          lay(c, opacity * (parseFloat(style.fill === fill ? style.fillOpacity : style.strokeOpacity) || 1));
        }
        if (!(el instanceof SVGElement)) lay(await boxAt(el, style, x, y), opacity);
      }
      const k = 1 - a;
      return `#${[r + 255 * k, g + 255 * k, b + 255 * k].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("")}`;
    };

    // ---- the popup ----------------------------------------------------------------------------------------
    let pop = null;
    const popup = () => {
      if (pop) return pop;
      const el = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
      pop = el("div", "mu-eyedropper-pop");
      pop.setAttribute("aria-live", "polite");
      const swatch = el("span", "mu-eyedropper-swatch");
      const fillEl = el("span", "mu-eyedropper-fill");
      swatch.append(fillEl);
      const side = el("span", "mu-eyedropper-text");
      const code = el("span", "mu-eyedropper-code");
      const rgb = el("span", "mu-eyedropper-rgb");
      const hint = el("span", "mu-eyedropper-hint");
      side.append(code, rgb, hint);
      pop.append(swatch, side);
      pop.__parts = { fillEl, code, rgb, hint };
      return pop;
    };
    const showAt = (x, y) => {
      const el = popup();
      if (!el.isConnected) document.body.append(el);
      el.hidden = false;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = x + 18 + w > innerWidth - 4 ? x - 18 - w : x + 18;
      const top = y + 18 + h > innerHeight - 4 ? y - 18 - h : y + 18;
      el.style.left = `${Math.max(4, left)}px`;
      el.style.top = `${Math.max(4, top)}px`;
    };
    const showColor = (hex) => {
      const { fillEl, code, rgb, hint } = popup().__parts;
      fillEl.style.background = hex;
      code.textContent = hex;
      const n = [1, 3, 5, 7].map((i) => parseInt(hex.slice(i, i + 2), 16));
      rgb.textContent = `R ${n[0]}  G ${n[1]}  B ${n[2]}${hex.length === 9 ? `  A ${n[3]}` : ""}`;
      hint.textContent = typeof words.hint === "function" ? words.hint() : words.hint;
    };
    const hide = () => {
      if (pop) pop.hidden = true;
    };

    // ---- waiting for the press ------------------------------------------------------------------------------
    let seq = 0;
    let shown = 0;
    let frame = 0;
    let at = null;
    const look = () => {
      frame = 0;
      if (!now || !at) return;
      const { x, y } = at;
      const mine = (seq += 1);
      pageColorAt(x, y)
        .then((hex) => {
          if (!now || mine < shown) return;
          shown = mine;
          now.last = { x, y, hex };
          showColor(hex);
        })
        .catch(() => {});
    };
    const onMove = (event) => {
      if (!now) return;
      at = { x: event.clientX, y: event.clientY };
      showAt(at.x, at.y);
      if (!frame) frame = requestAnimationFrame(look);
    };
    const onLeave = (event) => {
      if (!event.relatedTarget) hide();
    };
    // A press is the eyedropper's alone: nothing under it is pressed. The owner's button lets it through (its
    // own handler stops the eyedropper).
    const swallow = (event) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    };
    const owns = (event) => now && now.button && event.target instanceof Node && now.button.contains(event.target);
    const pick = (x, y) => {
      const was = now;
      pageColorAt(x, y)
        .then((hex) => {
          if (now === was) take(hex);
        })
        .catch(() => stop());
    };
    const onDown = (event) => {
      if (owns(event)) return;
      swallow(event);
      if (event.button !== 0) return stop();
      onMove(event);
      if (event.pointerType === "mouse") pick(event.clientX, event.clientY);
      else now.held = event.pointerId;
    };
    const onUp = (event) => {
      if (owns(event)) return;
      swallow(event);
      if (now && now.held === event.pointerId) pick(event.clientX, event.clientY);
    };
    const onCancel = (event) => {
      if (now && now.held === event.pointerId) now.held = null;
    };
    const onOther = (event) => {
      if (!owns(event)) swallow(event);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      swallow(event);
      stop();
    };
    const OTHER = ["mousedown", "mouseup", "click", "dblclick", "contextmenu", "auxclick"];
    const listen = (on) => {
      const how = on ? "addEventListener" : "removeEventListener";
      window[how]("pointermove", onMove, true);
      window[how]("pointerout", onLeave, true);
      window[how]("pointerdown", onDown, true);
      window[how]("pointerup", onUp, true);
      window[how]("pointercancel", onCancel, true);
      window[how]("keydown", onKey, true);
      for (const type of OTHER) window[how](type, onOther, true);
    };
    // The click that follows the press that picked (or ended) it is the eyedropper's too.
    const eatClick = () => {
      const eat = (event) => swallow(event);
      for (const type of ["click", "mouseup", "dblclick"]) window.addEventListener(type, eat, true);
      setTimeout(() => {
        for (const type of ["click", "mouseup", "dblclick"]) window.removeEventListener(type, eat, true);
      }, 350);
    };
    function stop() {
      if (!now) return;
      const was = now;
      now = null;
      at = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      root().classList.remove("mu-eyedropping");
      listen(false);
      eatClick();
      hide();
      if (was.done) was.done();
    }
    function take(hex) {
      if (!now) return false;
      const { put } = now;
      stop();
      put(hex);
      return true;
    }
    return {
      get active() {
        return Boolean(now);
      },
      owner: () => (now ? now.owner : null),
      // `button`: the element that started it, which may be pressed again to end it.
      start(put, { owner = null, done = null, button = null, x = null, y = null } = {}) {
        stop();
        now = { put, owner, done, button, last: null, held: null };
        root().classList.add("mu-eyedropping");
        listen(true);
        if (x !== null && y !== null) {
          at = { x, y };
          showAt(x, y);
          frame = requestAnimationFrame(look);
        }
      },
      stop,
      take,
      // A picture that knows its colours: `colourAt(x, y, box)` -> "#rrggbb", "#rrggbbaa" or null (none there).
      source(element, colourAt) {
        if (colourAt) sources.set(element, colourAt);
        else sources.delete(element);
      },
      colorAt: pageColorAt,
      words,
    };
  })());

function colorcard({ core, card }) {
  const { t } = core;
  // Looked up when shown: the words may not be loaded yet when the first card is made.
  DROPPER.words.hint = () => t("mu.colorcard.eyedropperHint");
  const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
  // What the card shows of `hex`, without a write (the circle's marker, the sliders, the code).
  function paint(host, hex) {
    const { shade, marker, sample, sliders, alpha, light, code } = host.__parts;
    const set = HEX.test(hex);
    const rgb = set ? toRgb(hex) : [0, 0, 0];
    const a = set ? alphaOf(hex) : 255;
    const hsv = rgbToHsv(rgb);
    marker.hidden = !set;
    const angle = (hsv.h * Math.PI) / 180;
    core.look.set(marker, {
      left: `${50 + Math.sin(angle) * hsv.s * 50}%`,
      top: `${50 - Math.cos(angle) * hsv.s * 50}%`,
      "--colorcard-pick": set ? toHex(rgb) : "transparent",
    });
    core.look.set(shade, { opacity: set ? String(1 - hsv.v) : "0" });
    core.look.set(sample, { "--colorcard-pick": set ? hex : "var(--accent)" });
    sample.classList.toggle("is-default", !set);
    sample.title = set ? hex : t("mu.tint.default");
    for (const one of sliders) one.slider.set(rgb["rgb".indexOf(one.key)]);
    alpha.slider.set(a);
    core.look.set(alpha.row, { "--slider-accent": set ? toHex(rgb) : "var(--accent)" });
    // Black has no hue of its own: the bar keeps the one it was darkened from.
    if (set && hsv.v > 0) host.__hs = { h: hsv.h, s: hsv.s };
    const hs = host.__hs || { h: 0, s: 0 };
    light.slider.set(Math.round(hsv.v * 100));
    core.look.set(light.row, { "--slider-accent": toHex(hsvToRgb({ ...hs, v: 1 })) });
    if (document.activeElement !== code) code.value = hex;
  }
  const hooks = {
    render(desc, onChange) {
      const host = card.frame("mu-imagecard mu-colorcard");
      // The least width the card is used in (the shell's window keeps at least it), also where a property
      // table draws the card and it is no control of its own.
      host.dataset.minWidth = "180";
      const parts = card.buildHead("mu-imagecard");
      const body = el("div", "mu-colorcard-body is-kept-shrunk");
      // The circle: hue round it, strength out from the middle; darkened to the colour's brightness.
      const wheel = el("div", "mu-colorcard-wheel");
      const shade = el("div", "mu-colorcard-shade");
      const marker = el("div", "mu-colorcard-marker");
      wheel.append(shade, marker);
      const side = el("div", "mu-colorcard-side");
      // The colour as a bar (over a checkerboard, so what alpha leaves clear shows), the eyedropper at its right.
      const sampleRow = el("div", "mu-colorcard-samplerow");
      const sample = el("div", "mu-colorcard-sample");
      const dropper = el("button", "mu-icon-button mu-colorcard-dropper", { type: "button", title: t("mu.colorcard.eyedropper") });
      dropper.setAttribute("aria-label", t("mu.colorcard.eyedropper"));
      dropper.append(el("i", "bi bi-eyedropper", { ariaHidden: "true" }));
      sampleRow.append(sample, dropper);
      const rgbaOf = () => (HEX.test(host.__value || "") ? { rgb: toRgb(host.__value), a: alphaOf(host.__value) } : { rgb: [0, 0, 0], a: 255 });
      // Each channel on the shell's slider (its number pressed takes one typed).
      const sliders = ["r", "g", "b"].map((key) => {
        const row = el("div", `mu-colorcard-slider is-${key}`);
        const name = el("span", "mu-colorcard-channel", { textContent: key.toUpperCase() });
        const slider = card.slider({
          min: 0,
          max: 255,
          step: 1,
          onInput: (n) => {
            const { rgb, a } = rgbaOf();
            rgb["rgb".indexOf(key)] = n;
            write(toHex(rgb, a));
          },
        });
        row.append(name, slider.el);
        side.append(row);
        return { key, row, slider };
      });
      // Alpha: how solid the colour is, 0 (clear) to 255 (solid).
      const alphaRow = el("div", "mu-colorcard-slider is-a");
      const alphaSlider = card.slider({
        min: 0,
        max: 255,
        step: 1,
        onInput: (n) => {
          const { rgb } = rgbaOf();
          write(toHex(rgb, n));
        },
      });
      alphaRow.append(el("span", "mu-colorcard-channel", { textContent: "A" }), alphaSlider.el);
      side.append(alphaRow);
      const alpha = { row: alphaRow, slider: alphaSlider };
      // Brightness: the colour's hue and strength kept, darker or lighter.
      const lightRow = el("div", "mu-colorcard-slider is-light");
      const lightSlider = card.slider({
        min: 0,
        max: 100,
        step: 1,
        onInput: (n) => {
          const { a } = rgbaOf();
          const now = HEX.test(host.__value || "") ? rgbToHsv(toRgb(host.__value)) : null;
          const hs = now && now.v > 0 ? { h: now.h, s: now.s } : host.__hs || { h: 0, s: 0 };
          write(toHex(hsvToRgb({ ...hs, v: n / 100 }), a));
        },
      });
      lightRow.append(el("span", "mu-colorcard-channel", { textContent: t("mu.colorcard.light") }), lightSlider.el);
      side.append(lightRow);
      const light = { row: lightRow, slider: lightSlider };
      const code = el("input", "input mu-colorcard-code", { type: "text", spellcheck: false, maxLength: 9 });
      side.prepend(sampleRow);
      side.append(code);
      body.append(wheel, side);
      host.append(parts.head, body);
      host.__parts = { ...parts, wheel, shade, marker, sample, dropper, sliders, alpha, light, code };

      const write = (hex) => {
        if (host.__desc.readonly || hex === host.__value) return;
        host.__value = hex;
        paint(host, hex);
        onChange(hex);
      };
      // The brightness the circle picks at: the colour's own, or full for none yet / black.
      const pickAt = (event) => {
        const box = wheel.getBoundingClientRect();
        const dx = event.clientX - (box.left + box.width / 2);
        const dy = event.clientY - (box.top + box.height / 2);
        const radius = box.width / 2;
        const s = Math.min(1, Math.hypot(dx, dy) / radius);
        const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
        const now = HEX.test(host.__value || "") ? rgbToHsv(toRgb(host.__value)) : null;
        const v = now && now.v > 0.05 ? now.v : 1;
        write(toHex(hsvToRgb({ h, s, v }), rgbaOf().a));
      };
      wheel.addEventListener("pointerdown", (event) => {
        if (host.__desc.readonly) return;
        event.preventDefault();
        event.stopPropagation();
        wheel.setPointerCapture(event.pointerId);
        pickAt(event);
      });
      wheel.addEventListener("pointermove", (event) => {
        if (wheel.hasPointerCapture(event.pointerId)) pickAt(event);
      });
      // The eyedropper: pressed, the next press anywhere on the page picks the colour there (on paint's sheet,
      // alpha too), with a popup by the pointer showing it first; pressed again, or Escape, it stops.
      const toggleDropper = (event = null) => {
        if (DROPPER.owner() === host) return DROPPER.stop();
        if (host.__desc.readonly) return;
        dropper.classList.add("is-active");
        DROPPER.start((hex) => write(normalColor(hex) || host.__value || ""), {
          owner: host,
          button: dropper,
          done: () => dropper.classList.remove("is-active"),
          x: event ? event.clientX : null,
          y: event ? event.clientY : null,
        });
      };
      dropper.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        toggleDropper(event);
      });
      // From the keyboard (a press of the pointer was taken above).
      dropper.addEventListener("click", (event) => {
        if (event.detail === 0) toggleDropper();
      });
      code.addEventListener("pointerdown", (event) => event.stopPropagation());
      const fromCode = () => {
        const hex = normalColor(code.value);
        if (hex === null) code.value = host.__value || "";
        else write(hex);
      };
      code.addEventListener("change", fromCode);
      code.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Enter") fromCode();
      });
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      const value = normalColor(desc.value) || "";
      host.__value = value;
      const { wheel, sliders, alpha, dropper, code } = host.__parts;
      const readonly = Boolean(desc.readonly);
      host.__port = card.portOf(desc);
      // Shrunk (the shell's size button), the card is its code only: its body stays, the CSS hides the rest.
      card.syncHead(host, host.__parts, {
        port: host.__port,
        name: desc.label || "",
        sizeKey: `color:${desc.place || desc.key}`,
        presets: readonly ? null : (anchor) => core.openValuePicker(desc, anchor),
      });
      // (Pages site) Headed by the property's own name where it has one ("Start colour", "End colour"), not
      // by the colour type's: two colour cards side by side are told apart.
      const head = host.__parts.label;
      if (head && desc.label && head.textContent !== desc.label) {
        head.textContent = desc.label;
        head.hidden = false;
        head.classList.remove("is-type");
      }
      wheel.classList.toggle("is-readonly", readonly);
      for (const one of sliders) one.slider.disable(readonly);
      alpha.slider.disable(readonly);
      host.__parts.light.slider.disable(readonly);
      dropper.hidden = readonly;
      if (readonly && DROPPER.owner() === host) DROPPER.stop();
      code.readOnly = readonly;
      code.placeholder = t("mu.tint.default");
      paint(host, value);
      core.fitCardHead(host.__parts.head);
    },
  };
  return hooks;
}

export const controls = { colorcard };

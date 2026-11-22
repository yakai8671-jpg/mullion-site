// What a plugin may do to how something looks, other than name its classes: the one way a
// plugin's code touches CSS (render owns the page's styles; a plugin's own stylesheet is
// still its own). Handed to plugins as `core.look`; tests/css-boundary.mjs keeps them to it.
//
//   set(el, styles)           inline styles: {left: "4px", "--tint": "red"}; "" or null removes one
//   read(el, ...names)        what the page has made of them now: {lineHeight: "18px", "--accent": "#..."}
//   rem()                     one rem in pixels
//   animate(el, frames, opts) an animation (the browser's); none when motion is reduced
//   lessMotion()              whether to move nothing (the person's setting, or the system's)
//   scroller(el)              the nearest box round it that scrolls, or null
import { getComputedStyle, document } from "./deps.js";
import { lessMotion } from "./view.js";

const custom = (name) => name.startsWith("--");
const cssName = (name) => (custom(name) ? name : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));

function set(el, styles) {
  if (!el || !el.style) return el;
  for (const [name, value] of Object.entries(styles)) {
    const key = cssName(name);
    if (value === null || value === undefined || value === "") el.style.removeProperty(key);
    else if (el.style.getPropertyValue(key) !== String(value)) el.style.setProperty(key, String(value));
  }
  return el;
}

function read(el, ...names) {
  const view = el.ownerDocument && el.ownerDocument.defaultView;
  const own = view && view.getComputedStyle ? view.getComputedStyle(el) : getComputedStyle(el);
  return Object.fromEntries(names.map((name) => [name, own.getPropertyValue(cssName(name)).trim()]));
}

function rem() {
  return parseFloat(read(document.documentElement, "fontSize").fontSize) || 16;
}

function animate(el, frames, options) {
  if (lessMotion() || !el.animate) return null;
  return el.animate(frames, options);
}

function scroller(el) {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = read(node, "overflowY");
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

export const look = Object.freeze({ set, read, rem, animate, lessMotion, scroller });

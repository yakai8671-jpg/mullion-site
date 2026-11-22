// Markup a plugin reads and writes as text, worked on apart from the page: an inert document of its
// own (no scripts run in it, nothing it names is loaded, nothing in it is drawn). Handed to plugins
// as `core.markup`, so that a plugin that makes or reads HTML (an exported page, a cell's markup)
// does it here and never on the page; what it makes reaches the page only as a string, through a
// shell part (the `document` control).
//
//   element(tag)     a new element of the inert document
//   parse(html)      a box (a <div> of the inert document) holding the markup, to read and change
//   escape(text)     text as markup
//   open(address)    an address out of the page, in a new tab (http and https only)
import { document, window } from "./deps.js";

let inert = null;
const doc = () => (inert ||= document.implementation.createHTMLDocument(""));

function element(tag) {
  return doc().createElement(tag);
}

function parse(html) {
  const box = element("div");
  box.innerHTML = html == null ? "" : String(html);
  return box;
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
function escape(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

function open(address) {
  if (/^https?:\/\//i.test(String(address || ""))) window.open(String(address), "_blank", "noopener,noreferrer");
}

export const markup = Object.freeze({ element, parse, escape, open });

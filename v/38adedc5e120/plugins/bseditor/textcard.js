/* bseditor.textcard -- the shell's text card holding the markup of one run of text, its decorations as the
 * card's marks (the shell's textmarks).
 *
 * The text is kept as markup (what the page is made of) and written as text: a decoration is not shown as
 * its tags but as a mark with a handle round the words it is on (the shell draws it, carries it by its
 * handle, keeps the caret out of its handle), a new line is a line break (`<br>`) with a mark at the end of
 * its line. So what the field holds (the "display") is not the markup: each decoration is a handle
 * character with its number after it (in characters that have no width), and an end character; the markup
 * is made back from it. While a range is selected, the card's tools wrap it in a decoration.
 */

import { INLINE_OPTIONS } from "./ops.js";
import * as S from "./state.js";

// The decorations the row offers, in order: tag, icon, attributes it starts with.
export const DECORATIONS = [
  ["strong", "type-bold", {}],
  ["em", "type-italic", {}],
  ["mark", "highlighter", {}],
  ["code", "code", {}],
  ["a", "link-45deg", { href: "#" }],
  ["abbr", "chat-square-text", { title: "説明" }],
  ["del", "type-strikethrough", {}],
  ["ins", "type-underline", {}],
  ["sub", "subscript", {}],
  ["sup", "superscript", {}],
  ["kbd", "keyboard", {}],
  ["span", "braces", {}],
];

// The decoration an icon is: not in the bar (it has no words to be put on), only from the catalog.
export const ICON_DECORATION = ["i", "emoji-smile", { class: "bi bi-star" }];

const OPEN = "\u2003";
const CLOSE = "\u2064";
const DIGITS = ["\u200B", "\u200C", "\u200D", "\u2062"];
const DIGIT_CLASS = "[\\u200B\\u200C\\u200D\\u2062]";
const encodeId = (n) => [...n.toString(4)].map((d) => DIGITS[Number(d)]).join("");
const decodeId = (zw) => parseInt([...zw].map((c) => DIGITS.indexOf(c)).join(""), 4);
const escapeText = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const openTag = (tag, attrs) => `<${tag}${Object.entries(attrs || {}).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join("")}>`;
const tagOf = (open) => (/^<([a-z][a-z0-9]*)/i.exec(open) || [, "span"])[1].toLowerCase();

// Tokens of a display: where each decoration opens (and how long its mark is) and closes, in
// matching pairs. A mark without its pair is only a character.
function pairsOf(display) {
  const marks = [];
  const re = new RegExp(`${OPEN}(${DIGIT_CLASS}*)|${CLOSE}`, "g");
  for (const m of display.matchAll(re)) {
    marks.push(m[0] === CLOSE ? { close: true, from: m.index, to: m.index + 1 } : { close: false, from: m.index, to: m.index + m[0].length, id: m[1] ? decodeId(m[1]) : NaN });
  }
  const stack = [];
  const pairs = [];
  for (const mark of marks) {
    if (!mark.close) stack.push(mark);
    else if (stack.length) pairs.push({ open: stack.pop(), close: mark });
  }
  return pairs;
}

// The display of some markup, its decorations numbered in `state`.
function expand(markup, state) {
  const body = new DOMParser().parseFromString(`<body>${markup || ""}</body>`, "text/html").body;
  let out = "";
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        out += child.nodeValue.replace(/\s*\n\s*/g, " ").replace(new RegExp(`[${OPEN}${CLOSE}]|${DIGIT_CLASS}`, "g"), "");
      } else if (child.nodeType === 1) {
        if (child.tagName === "BR") {
          out += "\n";
          continue;
        }
        const attrs = {};
        for (const attr of child.attributes) if (attr.name !== "data-inline-id" && !attr.name.startsWith("data-edit")) attrs[attr.name] = attr.value;
        const tag = child.tagName.toLowerCase();
        const id = state.next++;
        state.decos.set(id, { open: openTag(tag, attrs), close: `</${tag}>` });
        out += OPEN + encodeId(id);
        walk(child);
        out += CLOSE;
      }
    }
  };
  walk(body);
  // A line break at the very end of a page's text shows nothing: the last one is only the place
  // for the line that is not there yet (see toMarkup).
  return out.endsWith("\n") ? out.slice(0, -1) : out;
}

// The markup of a display: a mark without its pair, or of a number nobody knows, is let go (the
// words stay), a new line is a line break.
function toMarkup(display, state) {
  const pairs = pairsOf(display);
  const opens = new Map(pairs.map((pair) => [pair.open.from, pair]));
  const closes = new Map(pairs.map((pair) => [pair.close.from, pair]));
  let out = "";
  let at = 0;
  const text = (to) => {
    const piece = display.slice(at, to).replace(new RegExp(`[${OPEN}${CLOSE}]|${DIGIT_CLASS}`, "g"), "");
    out += piece.split("\n").map(escapeText).join("<br>");
  };
  const re = new RegExp(`${OPEN}${DIGIT_CLASS}*|${CLOSE}`, "g");
  for (const m of display.matchAll(re)) {
    text(m.index);
    at = m.index + m[0].length;
    const open = opens.get(m.index);
    const close = closes.get(m.index);
    if (open) {
      const deco = state.decos.get(open.open.id);
      if (deco) out += deco.open;
    } else if (close) {
      const deco = state.decos.get(close.open.id);
      if (deco) out += deco.close;
    }
  }
  text(display.length);
  // A new line at the very end is made to show: the browser takes the last `<br>` of a block for
  // nothing, so one more stands for the line that is waiting.
  return display.endsWith("\n") ? `${out}<br>` : out;
}

// The range a decoration may be put on: a mark's pair is not cut in two, nor is a mark in itself.
function balanced(display, from, to) {
  const pairs = pairsOf(display);
  let a = from;
  let b = to;
  for (let again = true; again; ) {
    again = false;
    for (const { open, close } of pairs) {
      if (a > open.from && a < open.to) {
        a = open.from;
        again = true;
      }
      if (b > open.from && b < open.to) {
        b = open.to;
        again = true;
      }
      const openIn = open.from >= a && open.to <= b;
      const closeIn = close.from >= a && close.to <= b;
      if (openIn && !closeIn) {
        b = close.to;
        again = true;
      } else if (closeIn && !openIn) {
        a = open.from;
        again = true;
      }
    }
  }
  return [a, b];
}


const ICON_OF = new Map(DECORATIONS.map(([tag, glyph]) => [tag, glyph]));
const LABEL_OF = new Map(INLINE_OPTIONS);
const glyphOf = (open) => {
  const named = /\bbi-([a-z0-9-]+)/.exec(open);
  return named ? named[1] : ICON_OF.get(tagOf(open)) || "braces";
};

// Each card's numbering of its decorations, and the markup it last showed (kept while it is the markup
// the field itself made, so the numbers stay): by the card's key.
const CARDS = new Map();
const cardOf = (desc) => {
  const key = desc.key || "";
  if (!CARDS.has(key)) CARDS.set(key, { state: { decos: new Map(), next: 1 }, last: { markup: null, display: "" } });
  return CARDS.get(key);
};

// A decoration put on `from..to` (the caret, where nothing is selected): its mark round the words.
function putOn(card, tag, attrs, display, from, to, emptyWords) {
  const [a, b] = balanced(display, from, to);
  const id = card.state.next++;
  card.state.decos.set(id, { open: openTag(tag, attrs), close: `</${tag}>` });
  // An icon has no words: it goes at the end of what is selected.
  if (attrs && attrs.class && /\bbi\b/.test(attrs.class)) return { from: b, to: b, text: OPEN + encodeId(id) + CLOSE };
  return { from: a, to: b, text: OPEN + encodeId(id) + (display.slice(a, b) || emptyWords) + CLOSE };
}

export default function createTextcard({ core }) {
  const { t } = core;
  return {
    breaks: true,
    display(desc) {
      const card = cardOf(desc);
      const markup = String(desc.value ?? "");
      if (card.last.markup !== markup) card.last = { markup, display: expand(markup, card.state) };
      return card.last.display;
    },
    store(display, desc) {
      const card = cardOf(desc);
      const markup = toMarkup(display, card.state);
      card.last = { markup, display };
      return markup;
    },
    // A decoration: a mark from its handle to its end, nested as the decorations are; the handle (its first
    // character) shows the decoration's icon, and the handle's number goes with it.
    marks(display, desc) {
      const card = cardOf(desc);
      return pairsOf(display).map(({ open, close }) => {
        const deco = card.state.decos.get(open.id);
        const tag = deco ? deco.open : "<span>";
        return { from: open.from, to: close.to, grip: [open.from, open.from + 1], atom: [open.from, open.to], icon: glyphOf(tag), title: LABEL_OF.get(tagOf(tag)) || tagOf(tag), tag: tagOf(tag) };
      });
    },
    copy: (desc) => String(desc.value ?? ""),
    tools(desc) {
      const card = cardOf(desc);
      return DECORATIONS.map(([tag, icon, attrs]) => ({
        key: tag,
        icon,
        title: LABEL_OF.get(tag) || tag,
        wrap: (display, from, to) => putOn(card, tag, attrs, display, from, to, t("bseditor.deco.text")),
      }));
    },
    // The catalog of decorations puts them from outside: `register({ put(tag, attrs) })`; with no register, the
    // card is its item's (the cell editor's text), which the catalog names.
    connect(desc, { wrap }) {
      const owner = desc.property?.item?.id;
      const register = typeof desc.params.register === "function" ? desc.params.register : owner ? (fns) => S.composers.set(owner, fns) : null;
      if (!register) return;
      const card = cardOf(desc);
      register({ put: (tag, attrs) => wrap((display, from, to) => putOn(card, tag, attrs, display, from, to, t("bseditor.deco.text"))) });
    },
  };
}

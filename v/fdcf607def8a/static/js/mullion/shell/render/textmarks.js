/* Mullion -- marks in a text card: runs of its characters drawn as badges or cards over the text.
 *
 * A control that extends texteditor and whose script exports `textmarks: { id: (api) => hooks }` keeps a
 * value that is not the text it shows (a variable's id where its name is shown, markup where its
 * decorations are), and has runs of characters that read as one thing. The hooks say what; the shell
 * draws and handles everything:
 *
 *   display(desc)             the text the field shows for the value
 *   store(display, desc)      the value a shown text comes to (it may also write other params: desc.set)
 *   marks(display, desc)      [{ from, to, grip: [a, b], atom: [a, b], icon, title, tag }] -- a run drawn
 *                             from `from` to `to` (runs nest), its handle over `grip` (pulled, it carries the
 *                             whole run elsewhere in the text), and `atom` the characters the caret never
 *                             stops inside and Backspace / Delete take whole (the grip when not given)
 *   copy(desc)                what copying the card takes (the shown text when not given)
 *   tools(desc)               [{ key, icon, title, wrap(display, from, to) => { from, to, text } }]: buttons in
 *                             a bar under the text while a range is selected; each replaces what it says
 *   breaks                    true: a mark at the end of every line
 *   caret(desc, offset)       told where the caret is, in the shown text
 *   connect(desc, { wrap })   handed a way to make the same edits from outside (wrap(fn) with fn as a tool's)
 *
 * Every edit the shell makes is typed into the textarea (the browser's own undo covers it), and the
 * layer lies the same characters where the textarea does, so nothing in it adds width.
 */

import { document, window } from "./deps.js";
import { listenPage, followPointer } from "./pageaccess.js";
import { look } from "./look.js";

const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className, ...props });

// What is typed in place of `from..to`, through the browser's editing so it can be undone.
function replaceRange(area, from, to, text) {
  area.focus();
  area.setSelectionRange(from, to);
  if (!document.execCommand("insertText", false, text)) {
    area.setRangeText(text, from, to, "end");
    area.dispatchEvent(new window.Event("input", { bubbles: true }));
  }
}

function* textNodes(root) {
  for (const node of root.childNodes) {
    if (node.nodeType === 3) yield node;
    else yield* textNodes(node);
  }
}

export function buildMarks(el, hooks, { slots, barRow, cardButton }) {
  const area = slots.area;
  const layer = make("div", "mu-textmarks");
  const inner = make("div", "mu-textmarks-in");
  const drop = make("div", "mu-textmarks-drop", { hidden: true });
  layer.append(inner);
  slots.body(layer, drop);
  const place = slots.mirror(layer, inner);
  const state = { key: "", desc: null, marks: [] };

  const marksOf = (value) => {
    const list = state.desc ? hooks.marks(value, state.desc) || [] : [];
    return list.map((one) => ({ ...one, grip: one.grip || [one.from, one.from], atom: one.atom || one.grip || [one.from, one.from] }))
      .sort((a, b) => a.from - b.from || b.to - a.to);
  };

  // The characters, with each run in a span of its own (nested as the runs are) and its grip in another.
  const draw = (force = false) => {
    const value = area.value;
    const key = place();
    if (!force && key === state.key) return;
    state.key = key;
    state.marks = marksOf(value);
    inner.replaceChildren();
    const stack = [{ node: inner, to: Infinity }];
    let at = 0;
    const here = () => stack[stack.length - 1].node;
    const text = (to) => {
      if (to <= at) return;
      const piece = value.slice(at, to);
      if (hooks.breaks) {
        piece.split("\n").forEach((line, index) => {
          if (index) here().append(make("span", "mu-textmarks-break"), document.createTextNode("\n"));
          if (line) here().append(document.createTextNode(line));
        });
      } else here().append(document.createTextNode(piece));
      at = to;
    };
    const close = (upTo) => {
      while (stack.length > 1 && stack[stack.length - 1].to <= upTo) {
        text(stack[stack.length - 1].to);
        stack.pop();
      }
    };
    for (const mark of state.marks) {
      close(mark.from);
      text(mark.from);
      const run = make("span", "mu-textmark");
      if (mark.tag) run.dataset.tag = mark.tag;
      here().append(run);
      stack.push({ node: run, to: mark.to });
      text(mark.grip[0]);
      const grip = make("span", "mu-textmark-grip", { title: mark.title || "" });
      if (mark.icon) grip.append(make("i", `bi bi-${mark.icon}`));
      grip.append(document.createTextNode(value.slice(mark.grip[0], mark.grip[1])));
      grip.addEventListener("pointerdown", (event) => startMove(event, mark.from));
      run.append(grip);
      at = mark.grip[1];
    }
    close(Infinity);
    text(value.length);
  };
  new window.ResizeObserver(() => draw()).observe(area);
  area.addEventListener("input", () => draw());

  // The caret never stops inside an atom: moving on goes over it, moving back before it.
  let last = 0;
  listenPage("selectionchange", () => {
    if (document.activeElement !== area || !el.isConnected) return;
    const atoms = marksOf(area.value).map((mark) => mark.atom);
    let from = area.selectionStart;
    let to = area.selectionEnd;
    const inside = (pos) => atoms.find(([a, b]) => pos > a && pos < b);
    const a = inside(from);
    const b = inside(to);
    if (from === to && a) from = to = from >= last ? a[1] : a[0];
    else {
      if (a) from = a[0];
      if (b) to = b[1];
    }
    if (from !== area.selectionStart || to !== area.selectionEnd) area.setSelectionRange(from, to, area.selectionDirection);
    last = area.selectionStart;
    if (hooks.caret && state.desc) hooks.caret(state.desc, area.selectionStart, area.value);
  });
  // Backspace after an atom, or Delete before one, takes all of it.
  area.addEventListener("keydown", (event) => {
    if ((event.key !== "Backspace" && event.key !== "Delete") || area.selectionStart !== area.selectionEnd) return;
    const at = area.selectionStart;
    const atom = marksOf(area.value).map((mark) => mark.atom).find(([a, b]) => (event.key === "Backspace" ? b === at : a === at));
    if (atom) area.setSelectionRange(atom[0], atom[1]);
  });

  // ---- a run carried by its grip ----------------------------------------------------------------------
  // Where in the text a point is, found in the layer's own copy of it (a textarea cannot say).
  const offsetAt = (x, y) => {
    layer.classList.add("is-hit");
    const point = document.caretPositionFromPoint
      ? document.caretPositionFromPoint(x, y)
      : (() => {
          const range = document.caretRangeFromPoint(x, y);
          return range ? { offsetNode: range.startContainer, offset: range.startOffset } : null;
        })();
    layer.classList.remove("is-hit");
    if (!point || !inner.contains(point.offsetNode)) return null;
    const range = document.createRange();
    range.selectNodeContents(inner);
    range.setEnd(point.offsetNode, point.offset);
    return range.toString().length;
  };
  const rectAt = (offset) => {
    let left = offset;
    for (const node of textNodes(inner)) {
      const length = node.textContent.length;
      if (left <= length) {
        const range = document.createRange();
        range.setStart(node, left);
        range.setEnd(node, left);
        const rects = range.getClientRects();
        return rects.length ? rects[0] : null;
      }
      left -= length;
    }
    return null;
  };
  // A place that is not inside an atom.
  const outside = (offset, marks) => {
    const atom = marks.map((mark) => mark.atom).find(([a, b]) => offset > a && offset < b);
    return atom ? (offset - atom[0] < atom[1] - offset ? atom[0] : atom[1]) : offset;
  };

  function startMove(event, from) {
    if (event.button !== 0 || area.readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    const marks = marksOf(area.value);
    const mark = marks.find((one) => one.from === from);
    if (!mark) return;
    let target = null;
    const box = el.getBoundingClientRect();
    const move = (e) => {
      const found = offsetAt(e.clientX, e.clientY);
      target = found === null ? null : outside(found, marks);
      const rect = target === null ? null : rectAt(target);
      drop.hidden = !rect;
      if (rect) look.set(drop, { left: `${rect.left - box.left}px`, top: `${rect.top - box.top}px`, height: `${rect.height}px` });
    };
    const done = (e) => {
      drop.hidden = true;
      if (e.type === "pointercancel" || target === null || (target >= mark.from && target <= mark.to)) return;
      const value = area.value;
      const piece = value.slice(mark.from, mark.to);
      // One edit over what lies between, so the textarea's undo takes it back whole.
      if (target > mark.to) replaceRange(area, mark.from, target, value.slice(mark.to, target) + piece);
      else replaceRange(area, target, mark.to, piece + value.slice(target, mark.from));
    };
    followPointer(move, done, { pageClass: "mu-textmarks-moving" });
    move(event);
  }

  // ---- what wraps a selected range ------------------------------------------------------------------------
  const wrap = (fn) => {
    if (area.readOnly) return;
    const edit = fn(area.value, area.selectionStart, area.selectionEnd);
    if (edit) replaceRange(area, edit.from, edit.to, edit.text);
  };
  let row = null;
  let shownTools = "";
  const paintTools = () => {
    const tools = hooks.tools && state.desc ? hooks.tools(state.desc) || [] : [];
    if (!tools.length) return;
    if (!row) {
      row = barRow(el, "marks");
      row.classList.add("mu-textmarks-tools");
      slots.body(row.parentElement);
    }
    const key = JSON.stringify(tools.map((one) => [one.key, one.icon, one.title]));
    if (key !== shownTools) {
      shownTools = key;
      row.replaceChildren(...tools.map((tool) => {
        const button = cardButton({ icon: tool.icon, title: tool.title });
        // Pressing a tool must not take the selection away from the text.
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          wrap(tool.wrap);
        });
        return button;
      }));
    }
    for (const button of row.children) button.disabled = area.readOnly;
  };
  const showTools = (on) => {
    if (!row) return;
    row.hidden = !on;
    row.parentElement.hidden = !on;
  };
  const told = () => showTools(area.selectionStart !== area.selectionEnd && !area.hidden && !area.readOnly);
  for (const name of ["select", "keyup", "mouseup", "focus", "input"]) area.addEventListener(name, told);
  area.addEventListener("blur", (event) => {
    if (!event.relatedTarget || !el.contains(event.relatedTarget)) showTools(false);
  });

  return {
    update(desc) {
      state.desc = desc;
      paintTools();
      told();
      if (hooks.connect) hooks.connect(desc, { wrap });
      draw(true);
    },
  };
}

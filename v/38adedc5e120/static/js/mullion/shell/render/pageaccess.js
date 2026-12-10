/* What a control that draws its own body (`dom` in its declaration) may do outside that body,
 * through the shell (docs/single-dom-module-proposal.md, stage 6): hear an event of the page,
 * follow the pointer for the length of a drag, and open a menu under a button. Plugins have them
 * as core.listenPage, core.followPointer and core.openMenu. */
import { document, window } from "./deps.js";
import { openPopup, closeHint } from "./view.js";

/** Hears `type` on the page (the document) until the returned function is called. */
export function listenPage(type, fn, { capture = false } = {}) {
  if (!document || typeof document.addEventListener !== "function") return () => {};
  document.addEventListener(type, fn, capture);
  return () => document.removeEventListener(type, fn, capture);
}

/** Whether a text is being typed into on the page now: a field that takes text has the focus. */
export function typingNow() {
  const el = document?.activeElement;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA") return !el.readOnly;
  return el.tagName === "INPUT" && !el.readOnly && !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset"].includes(el.type);
}

/** Calls `fn` each time the page comes back into sight (its tab chosen again), until the returned function is called. */
export function onPageShown(fn) {
  return listenPage("visibilitychange", () => document.visibilityState === "visible" && fn());
}

/** The pointer followed wherever it goes until it is let go (`done(event)`, the event's type
 * telling an up from a cancel); `pageClass` is on the page meanwhile (a cursor, say). Answers a
 * function that stops following without calling `done`. */
export function followPointer(move, done, { pageClass = "" } = {}) {
  const stop = () => {
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
    if (pageClass) document.body.classList.remove(pageClass);
  };
  const end = (event) => {
    stop();
    done(event);
  };
  if (pageClass) document.body.classList.add(pageClass);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);
  return stop;
}

/** A short note under `anchor`, as the shell's hints are: an optional title and lines ({ icon, text,
 * missing }); one at a time, closed by pressing anywhere else, the same anchor again closes it.
 * Answers the popup (null when it was closed instead). With closeInfo, a note shown while the
 * pointer is on something. */
export function openInfo(anchor, { title = "", lines = [] } = {}) {
  const box = document.createElement("div");
  if (title) box.append(Object.assign(document.createElement("div"), { className: "mu-info-title", textContent: title }));
  for (const one of lines) {
    const line = document.createElement("div");
    line.className = `mu-info-line${one.missing ? " is-missing" : ""}`;
    if (one.icon) line.append(Object.assign(document.createElement("i"), { className: `bi bi-${one.icon}` }));
    line.append(Object.assign(document.createElement("span"), { textContent: one.text || "" }));
    box.append(line);
  }
  return openPopup(anchor, box, "mu-hint-popup mu-info-popup");
}

/** The note shown for `anchor` closed (nothing when another is shown). */
export function closeInfo(anchor) {
  const open = document.querySelector(".mu-info-popup");
  if (open && open.__anchor === anchor) closeHint();
}

/** A menu under `anchor`, one entry a line ({ icon, label, run }), as the title bar's menu is: one
 * at a time, closed by a choice or by pressing anywhere else; the same anchor again closes it. */
export function openMenu(anchor, entries) {
  const list = document.createElement("div");
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mu-title-menu-item";
    button.append(
      Object.assign(document.createElement("i"), { className: `bi bi-${entry.icon || "dot"}` }),
      Object.assign(document.createElement("span"), { textContent: entry.label || "" })
    );
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      closeHint();
      entry.run();
    });
    list.append(button);
  }
  return openPopup(anchor, list, "mu-title-menu");
}

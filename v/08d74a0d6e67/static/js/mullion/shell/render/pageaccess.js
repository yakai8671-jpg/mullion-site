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

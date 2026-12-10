/* What render puts into the page and into other modules when the shell starts. */
import { Element, catchUp, document, noteControl, on, window, newLayout, openLayoutText, presentFrame } from "./deps.js";
import { registerPickersHook } from "./pickers.js";
import { stageEl, wireFrames } from "./frames.js";
import { registerViewHook } from "./view.js";
import { attachPort, attachSink, endFileMove, endPortMove, fileEntered, portDragged, wireNoDrag } from "./portdrag.js";
import { mountedItems, refreshAll, wireMount } from "./items.js";

// A text field takes a drop by the browser's own rules; while a port is carried,
// the carried card and the fields do not (the guides are the way to put it down).
const takesNativeDrop = (target) =>
  target instanceof Element &&
  Boolean(target.closest("input, textarea, [contenteditable='true']")) &&
  !target.closest(".mu-port-guides");
const nativeDropRefused = (target) =>
  target instanceof Element && (Boolean(target.closest(".is-port-source")) || takesNativeDrop(target));

// Called once by boot, after the page is there (as wireMount is).
export function wireRender() {
  // Outside a browser (the Node tests) there is no page to wire.
  if (!document || typeof document.createElement !== "function") return;
  wirePage();
  wireFrames();
  wireMount();
  // A card's grip carries its port; an element takes what is dropped on it.
  registerViewHook("noDrag", (grip, cardOf) => wireNoDrag(grip, cardOf));
  registerViewHook("attachPort", (card, grip, port) => attachPort(card, grip, port));
  registerViewHook("attachSink", (el, sink) => attachSink(el, sink));
  document.addEventListener(
    "dragover",
    (event) => {
      if (!portDragged() || !nativeDropRefused(event.target)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "none";
    },
    true
  );
  document.addEventListener(
    "drop",
    (event) => {
      if (!portDragged() || !nativeDropRefused(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true
  );
  // A file dragged in from outside: the cards whose port takes it show a paste guide until it is let go
  // or leaves the page (a dragleave toward nothing). A drop elsewhere ends it after that place took it.
  document.addEventListener("dragenter", (event) => fileEntered(event), true);
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) endFileMove();
  });
  window.addEventListener("drop", () => endFileMove());
  window.addEventListener("dragend", () => endFileMove());
  // A port move under way ends before an undo or redo.
  on("layout", "restore", ({ phase }) => {
    if (phase !== "before") return;
    endPortMove();
    endFileMove();
  });
}

// The page's own wiring (moved from boot, single-dom stage 4): the library is read again when
// the tab is looked at again, a button pressed in a window is noted for the history, the page's
// file input opens a layout where the browser has no file picker, and the empty state's add
// button starts a layout.
function wirePage() {
  if (!document || typeof document.createElement !== "function") return;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") catchUp();
  });
  window.addEventListener("focus", catchUp);
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("button");
    const frame = button?.closest(".mu-window");
    if (!frame || !stageEl().contains(frame)) return;
    const view = presentFrame(frame.dataset.id);
    if (!view) return;
    noteControl({
      windowId: frame.dataset.id, itemId: view.shownItem, propertyKey: "", propertyName: "",
      controlName: button.title || button.textContent.trim(), controlType: "button",
    });
  }, true);
  const fileInput = document.getElementById("file-input");
  if (fileInput) {
    registerPickersHook("pickFile", () => {
      fileInput.value = "";
      fileInput.click();
    });
    fileInput.addEventListener("change", async () => {
      const [file] = fileInput.files;
      if (file) await openLayoutText(await file.text(), file.name);
    });
  }
  const addBtn = document.getElementById("add-btn");
  if (addBtn) {
    addBtn.addEventListener("click", () => {
      newLayout(); // only on an empty stage: splitting is the only way to grow a live layout
    });
  }
}

// For the page's entry (static/js/mullion/boot.js), which takes nothing of the page itself:
// once the page's elements are there; a name put on the page (window.Mullion); the loading screen
// templates/index.html draws while the shell starts (none: nothing is reported).
export function whenPageReady() {
  if (!document || document.readyState !== "loading") return Promise.resolve();
  return new Promise((resolve) => document.addEventListener("DOMContentLoaded", () => resolve(), { once: true }));
}
export function showOnPage(name, value) {
  if (window) window[name] = value;
  return value;
}
export function loadingScreen() {
  return (window && window.__muLoading) || { step() {}, fail() {}, finish() {} };
}

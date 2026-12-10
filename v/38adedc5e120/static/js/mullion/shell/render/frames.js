/* frames: moved out of core.js (docs/wiki/migration.md). */
import { DEFAULT_ITEM_TYPE, ICONS, ITEM_TYPES, prepareMeasuredSeam, rewriteSeam, beginBarBalance, beginSplitResize, directionalExpand, preparePlacement, windowActions, bayActions, hiddenToolsOf, TITLE_TOOLS, getItem, ResizeObserver, document, getComputedStyle, requestAnimationFrame, window, CSS, openOnTop, settle, settleLinks, redrawLayout, keepLayout, addToRoom, revealedItem, pushScreen, openFolded, undo, redo, chooseLink, presentPickHotkey, presentPickWindow, presentPickBay, presentFrame, presentBayAxis, presentNodeId, allCollapsed, seamRelay, seamBandShown, neighbourSide, expandDirections, splitPath, splitAtPath, contextFor, stageContext, splitChildContext, lineThrough, wholeBand, presentPageLook, presentBay, presentWindowBay, presentWindowName, presentWindowExists, presentInApp, presentAppFrameOf, orderAppFrames, appHotkey, presentWindowFacts, presentTint, windowLinkOffers, presentStage, presentShape, closedAround, presentNode, presentParent, presentWorkingFrame } from "./deps.js";
import { MOTION_EASE, TITLE_GAP, closeHint, flushFits, iconEl, iconMarkup, lessMotion, motionMs, openPopup, openTitleMenu, pendingHeads, portGuide, registerViewHook, scheduleFitPropRows } from "./view.js";
import { titlebarMarkup } from "./chrome.js";
import { escapeHtml, applyTranslations } from "./pagesettings.js";
import { WINDOW_SETTINGS_TYPE, openBaySettings, openWindowSettings, registerPickersHook, setIcon } from "./pickers.js";

import { presentWindowBreadcrumbs, presentGroupBreadcrumbs, presentGroupName, presentFramePatch, presentPlacementGuides, presentWindowMode, presentLinkGuide, presentPickPrompt, presentWindowProperties, presentFrameMessage, startPresentationLanguage, presentationLanguageChanged } from "./deps.js";

// What frames hears of others: their events, through the bridge (setup).
let on = () => () => {};
export function connectEvents(emit, listen) {
  on = listen;
}


// Which window has the focus (mount reads it to ask in the right window).
function focusedWindow() {
  return focusedWindowId;
}

// The first draw: the app settings on the document, and the language the
// labels are in now.
function startFrames() {
  applyAppSettings();
  startPresentationLanguage();
}

// What a hotkey binding can do, by action name (label, icon, bay, targets, run, labelOf,
// exists): the screen's own buttons, which frames draws the guides for and presses. hotkeys asks
// for them through its slot (screenActions); made once, the first time anyone asks.
let hotkeyTable = null;
function screenHotkeyActions() {
  if (!hotkeyTable) hotkeyTable = {
    collapse: {
      label: "mu.hotkey.action.collapse",
      // Every frame on screen but the stage itself; the guide sits on the
      // button the key stands in for (whichever of fold/open is showing).
      icon: "collapse",
      // Only what is in an app: a binding is an app's (see below). A plain
      // group inside an app has no name in it, so it is not offered either.
      targets: () =>
        Array.from(stage.querySelectorAll(".mu-window:not(.is-root):not(.is-bay):not(.is-bay-slot)"))
          .filter((el) => el.getClientRects().length && el.getBoundingClientRect().width > 0)
          .filter((el) => {
            return presentInApp(el.dataset.id);
          })
          .map((el) => {
            const bar = el.querySelector(":scope > .mu-titlebar");
            const shown = (sel) => {
              const button = bar && bar.querySelector(sel);
              return button && button.getClientRects().length ? button : null;
            };
            return {
              target: el.dataset.id,
              el: shown(".action-collapse") || shown(".action-expand") || bar || el,
            };
          }),
      run: (id) => toggleCollapsed(id),
      // What the window is called. One a bay's other sash keeps aside is
      // still there, only not on screen.
      labelOf: (id) => presentWindowName(id),
      exists: (id) => presentWindowExists(id),
    },
    // A bay's next and previous sash: the buttons every window in the bay wears.
    nextSash: baySashAction("mu.hotkey.action.nextSash", "nextSash", ".action-next-sash", (bayId) => bayActions(bayId).step("next")),
    prevSash: baySashAction("mu.hotkey.action.prevSash", "prevSash", ".action-prev-sash", (bayId) => bayActions(bayId).step("previous")),
    // The rest of a window's title bar buttons. Each is offered where its
    // button is on screen; a binding keeps working when the button is switched
    // off or folded into the menu, since what it presses is the action.
    presets: windowToolAction("mu.hotkey.action.presets", "preset", ".action-presets", {
      run: (id) => {
        const view = presentFrame(id);
        const open = view && framesHooks.presetOpener(view.shownItem);
        const el = windowEl(id);
        if (!open || !el) return false;
        const button = el.querySelector(":scope > .mu-titlebar .action-presets");
        open(button && button.getClientRects().length ? button : el.querySelector(":scope > .mu-titlebar") || el);
        return true;
      },
    }),
    pin: windowToolAction("mu.hotkey.action.pin", "pinned", ".action-pin", {
      run: (id) => togglePinned(id),
    }),
    close: windowToolAction("mu.hotkey.action.close", "close", ".action-delete", {
      run: (id) => windowActions(id).close(),
    }),
    ...Object.fromEntries(
      ["up", "down", "left", "right"].map((dir) => [
        `expand${dir[0].toUpperCase()}${dir.slice(1)}`,
        windowToolAction(`mu.hotkey.action.expand${dir[0].toUpperCase()}${dir.slice(1)}`, `expand${dir[0].toUpperCase()}${dir.slice(1)}`, `.action-expand-toward[data-dir="${dir}"]`, {
          run: (id) => expandToward(id, dir),
        }),
      ])
    ),
  };
  return hotkeyTable;
}

// What frames answers in other modules' slots (render/index.js fills them as it is set up): a bay
// asks whether a frame is all folded, what to call it, and is told a step is under way (the
// focus follows the sash it goes to); apps asks for the app frame being worked in; operations
// whether a seam is being dragged; hotkeys the order of an app's frames.
export function slotFills() {
  return {
    "bays.collapsed": (frame) => allCollapsed(frame),
    "bays.label": (node) => presentWindowName(node.id),
    "bays.stepping": (bayId, step) => {
      focusAfterSash = bayId;
      try {
        return step();
      } finally {
        focusAfterSash = null;
      }
    },
    "apps.workingFrame": () => workingAppFrame(),
    "operations.resizing": () => Boolean(resizing),
    "hotkeys.order": (frames) => framesInOrder(frames),
    "hotkeys.screenActions": () => screenHotkeyActions(),
  };
}

// frames' listeners on the page, and what it puts into other modules. Called
// once, by core.js as it loads (where these statements were).
function wireFrames() {
  // frames: the windows are drawn in the stage.
  registerViewHook("stage", () => stage);
  // frames: view leaves card headers as they are while a seam is dragged.
  registerViewHook("resizing", () => Boolean(resizing));
  // frames: a placement under way ends before an undo or redo moves the layout.
  on("layout", "restore", ({ phase }) => phase === "before" && exitPlaceMode());
  // frames: what changed in the layout is drawn.
  on("layout", "change", (change) => (change.path ? drawPathChange(change.path.windowId, change.path.before) : drawLayoutChange(change.options)));
  // frames: another sash of a bay on screen slides in; a folded bay is told
  // apart; the focus follows the sash a step goes to.
  on("presentation", "invalidate", (change) => {
    // Another sash of a bay on screen slides in.
    if (change.scope === "sash") redrawBay(change.sash.frame, change.sash.ahead, change.sash.wasShut);
    // Written app settings, or the shared profile changed in another tab: the language may have
    // changed, and the whole stage is drawn again then, else the items are.
    else if (change.scope === "look") {
      applyAppSettings();
      if (!applyLanguage()) framesHooks.refresh(true);
    }
  });
  document.addEventListener("pointermove", (event) => {
    if (!resizing || event.pointerId !== resizing.pointerId) return;
    const pos = resizing.horizontal
      ? event.clientX - resizing.rect.left
      : event.clientY - resizing.rect.top;
    const { ratio, snapped } = resizing.operation.follow(pos, resizing, { from: resizing.from, targets: resizing.targets, snapDistance: SNAP_DISTANCE, minPane: resizing.least, maxPane: resizing.most });
    resizing.ratio = ratio;
    paintResize(resizing.overlay, resizing.node, ratio, snapped);
    // The line is all that moves while the windows are too many to follow it:
    // they are sized once, where the seam is let go (see pointerup).
    if (resizing.deferred) return;
    const started = performance.now();
    applyRatio(resizing.childEls, ratio, resizing.node);
    // Laid out now, to know what this costs.
    resizing.childEls[0].getBoundingClientRect();
    if (performance.now() - started > LIVE_RESIZE_MS) resizing.deferred = true;
    // The ResizeObserver only watches the stage, which doesn't change size
    // while a seam moves -- so the new geometry, and which way the bars fit,
    // are pushed by hand, once a frame.
    relayoutSoon(true);
  });

  document.addEventListener("pointerup", (event) => {
    if (!resizing || event.pointerId !== resizing.pointerId) return;
    const operation = resizing.operation;
    const changed = operation.apply(resizing.ratio);
    finishResize();
    // Commit only after the drag has ended, so history sees the final layout.
    if (changed) operation.commit();
    else render({ keep: true });
  });

  document.addEventListener("pointercancel", () => cancelResize());
  // A minimised window's bar too narrow for its name shows its icon alone: the name is said beside
  // the icon while the pointer is on it. The title takes no pointer (the bar is dragged through it),
  // so the pointer is matched against the icon's place on the bar.
  let barTip = null;
  const dropBarTip = () => {
    if (barTip && barTip.isConnected) closeHint();
    barTip = null;
  };
  document.addEventListener("pointermove", (event) => {
    const bar = event.target.closest && event.target.closest(".mu-window.is-collapsed > .mu-titlebar");
    const icon = bar && bar.querySelector(".mu-crumb-icon, .mu-group-icon");
    const label = icon && icon.nextElementSibling;
    const box = icon && icon.getBoundingClientRect();
    const on = box && label && label.textContent && !label.getClientRects().length
      && event.clientX >= box.left - 4 && event.clientX <= box.right + 4 && event.clientY >= box.top - 4 && event.clientY <= box.bottom + 4;
    if (!on) {
      if (barTip && barTip.isConnected && barTip.__anchor && barTip.__anchor.closest(".mu-titlebar")) dropBarTip();
      return;
    }
    if (barTip && barTip.isConnected && barTip.__anchor === icon) return;
    barTip = openPopup(icon, document.createTextNode(label.textContent), "mu-hint-popup");
  });
  document.addEventListener("pointerleave", dropBarTip);
  document.addEventListener("keydown", (event) => {
    const combo = comboOf(event);
    const modified = event.ctrlKey || event.altKey || event.metaKey;

    if (!event.defaultPrevented && !event.isComposing && !isTyping(event) && !resizing && !dragSourceId &&
        !event.altKey && (event.ctrlKey || event.metaKey)) {
      const key = event.key.toLowerCase();
      if (key === "z" || (key === "y" && !event.shiftKey)) {
        event.preventDefault();
        if (key === "y" || event.shiftKey) redo();
        else undo();
        return;
      }
    }

    // 0. a hotkey the person bound: theirs, so it wins over everything
    if (runHotkey(event)) {
      event.preventDefault();
      return;
    }

    // 1. the item in the focused window gets first refusal
    if (focusedWindowId && framesHooks.keys(focusedWindowId, event, combo, modified)) return;

    // 2. then the shell, which never steals a bare key from a text field
    if (isTyping(event) && !modified && combo !== "Escape") return;
    const shell = SHELL_KEYS[combo];
    if (shell && shell() !== false) event.preventDefault();
  });
  // hotkeys: picking a hotkey's target ends before an undo or redo.
  on("layout", "restore", ({ phase }) => phase === "before" && exitHotkeyPick());
  // The guides were laid over the screen as it was; one that moved under
  // them would leave them pointing at the wrong thing.
  window.addEventListener("resize", () => exitHotkeyPick());
  document.addEventListener(
    "keydown",
    (event) => {
      if (!hotkeyPick || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      exitHotkeyPick();
    },
    true
  );
  registerPickersHook("windowEl", (windowId) => windowEl(windowId));
  registerPickersHook("openInWindow", (windowId, itemId) => openInWindow(windowId, itemId));
  window.addEventListener("resize", () => relayoutSoon(false));
  new ResizeObserver(() => relayoutSoon(true)).observe(stage);
  // A title measured before its font arrived is measured again once it has.
  if (document.fonts) document.fonts.ready.then(() => fitBars());
}

// The stage the windows are drawn in, and what shows when there are none:
// found once the page is handed in (findPageElements, index.js).
let stage = null;

let emptyState = null;
export function findPageElements() {
  stage = document ? document.getElementById("stage") : null;
  emptyState = document ? document.getElementById("empty-state") : null;
}
// The stage (mount and boot look into it).
function stageEl() {
  return stage;
}

const SNAP_RATIOS = [0.25, 0.5, 0.75];

const SNAP_DISTANCE = 18; // px from a guide before the magnet takes over
// px a window may never shrink below, across and down: what its parts need.
// Each control may say the least room it can be used in (its declaration's
// `minSize`); one that does not is taken to need MIN_PART -- unless it holds
// other controls, which then speak for it. A card is as small as what is in
// it, so a card of many fields keeps its window wide and a list of tiles (the
// Sash List) can be a thin strip. Round the parts goes what the window wears
// (bar, padding, card frames), measured, and never less than LEAST_BAR: the
// narrow bar -- the handle, the item's icon and the one button they fold into.
const MIN_PART = { width: 120, height: 48 };
const LEAST_BAR = { width: 72, height: 64 };
// Down, what a body keeps round its parts (padding, a card's frame).
const BODY_ROOM = 24;

// How thick a collapsed window's bar is (--bar-height), in px.
function barThickness(el) {
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;width:var(--bar-height);height:0";
  (el.ownerDocument || document).body.appendChild(probe);
  const px = probe.getBoundingClientRect().width;
  probe.remove();
  return px || 30;
}

// The least `el` (a window or a split in the stage) may be along `axis`
// ("width" or "height"), in px.
function leastSize(el, axis) {
  if (!el || !el.getClientRects().length) return 0;
  const size = el.getBoundingClientRect()[axis];
  if (el.classList.contains("mu-split")) {
    const kids = [...el.children].filter((one) => one.classList.contains("mu-window") || one.classList.contains("mu-split"));
    if (!kids.length) return 0;
    const along = (axis === "width") === el.classList.contains("dir-row");
    if (!along) return Math.max(...kids.map((one) => leastSize(one, axis)));
    // The seams between them are room too.
    const seams = Math.max(0, size - kids.reduce((sum, one) => sum + one.getBoundingClientRect()[axis], 0));
    return kids.reduce((sum, one) => sum + leastSize(one, axis), 0) + seams;
  }
  if (!el.classList.contains("mu-window")) return 0;
  // A bar asks for its own thickness across itself (a vertical bar's width, a horizontal one's height); along
  // itself it stretches with what is beside it and asks for nothing. The thickness, not the size it has: a
  // bar stretched across by its parent (a vertical one in a column, turned on its side for want of width)
  // is as wide as the column, and asking for that held the column at its width -- no seam beside it moved.
  if (el.classList.contains("is-collapsed")) return (axis === "width") === el.classList.contains("is-vertical") ? Math.min(size, barThickness(el)) : 0;
  const floor = LEAST_BAR[axis];
  let least = floor;
  // What the window holds as layout (a group): that, with the room round it.
  el.querySelectorAll(".mu-split, .mu-window").forEach((one) => {
    // Only the outermost: a split speaks for what is inside it.
    if (one.parentElement?.closest(".mu-split, .mu-window") !== el || !one.getClientRects().length) return;
    least = Math.max(least, size - one.getBoundingClientRect()[axis] + leastSize(one, axis));
  });
  // Its parts. Down, the body scrolls, so what is round a part is the bar and
  // the body's padding, not the rest of the body.
  const body = el.querySelector(":scope > .mu-body");
  const bodyBox = body?.getBoundingClientRect();
  const across = axis === "width";
  const key = across ? "minWidth" : "minHeight";
  el.querySelectorAll("[data-control-name]").forEach((part) => {
    if (part.closest(".mu-window") !== el || !part.getClientRects().length) return;
    // In a tile lined up with others: the tile speaks for it (below).
    // In a bar row that folds what does not fit, or in a card's bar: the bar speaks for it (barLeast, below).
    if (part.closest(".mu-nodecard-body.is-lined, .mu-gallery.is-grid[data-align], .mu-action-bar-row.is-fold, .mu-card > .mu-action-bar")) return;
    const own = Number(part.dataset[key]) || 0;
    const holds = Boolean(part.querySelector("[data-control-name]"));
    const need = own || (holds ? 0 : MIN_PART[axis]);
    if (!need) return;
    const box = part.getBoundingClientRect();
    // Across, one sitting beside others in a row (a button) gives way with them: only a
    // part as wide as where it sits says how wide the window must be.
    if (across && box.width < (part.parentElement?.clientWidth || 0) * 0.9) return;
    const round = across ? size - box.width : (bodyBox ? size - bodyBox.height : 0) + BODY_ROOM;
    least = Math.max(least, round + need);
  });
  // Tiles lined up (a gallery's, or a list's cards laid out as tiles): the first one is whole, with as much room
  // after it as there is before it (across), and below it the body's room (down).
  el.querySelectorAll(".mu-gallery.is-grid[data-align] > :first-child, .mu-nodecard-body.is-lined > .mu-nodecard-items > :first-child").forEach((first) => {
    if (first.closest(".mu-window") !== el || !first.getClientRects().length) return;
    const box = first.getBoundingClientRect();
    const own = el.getBoundingClientRect();
    if (across) least = Math.max(least, 2 * (box.left - own.left) + box.width);
    else if (body && bodyBox) {
      // Below it as much room as above it, up to what stands over it in its card (the card's bar or header).
      const card = first.closest(".mu-card");
      const over = card && [...card.children].filter((one) => one.classList.contains("mu-action-bar") || one.classList.contains("mu-card-head")).filter((one) => one.getClientRects().length).pop();
      const above = over ? box.top - over.getBoundingClientRect().bottom : BODY_ROOM;
      least = Math.max(least, box.bottom + body.scrollTop - own.top + Math.max(0, above));
    }
  });
  // A card's bar is one row, whatever its width: it needs every part in it side by side -- each its
  // declared least (minSize), else as wide as it is when it does not give way, else MIN_BAR_PART.
  if (across) {
    el.querySelectorAll(".mu-card > .mu-action-bar").forEach((bar) => {
      if (bar.closest(".mu-window") !== el || !bar.getClientRects().length) return;
      least = Math.max(least, size - bar.getBoundingClientRect().width + barLeast(bar));
    });
  }
  // And whatever cannot give way at all, declared or not -- a row of buttons, a
  // segmented choice: the item squeezed to nothing, how far what is in it still
  // reaches. (Not min-content: a name that ends in "..." gives way, and min-content
  // would count it at full length.)
  if (across) {
    el.querySelectorAll(":scope > .mu-body > .mu-item").forEach((item) => {
      if (!item.getClientRects().length) return;
      const had = item.style.width;
      const box = item.getBoundingClientRect();
      item.style.width = "1px";
      const tight = item.scrollWidth;
      item.style.width = had;
      least = Math.max(least, size - box.width + tight);
    });
  }
  return Math.ceil(least);
}

// What a part of a bar that gives way (a search field) needs when it says nothing itself.
const MIN_BAR_PART = 48;

// The least width a bar row (or a box in it) can be drawn in: its parts side by side, with the gaps and
// padding round them; a row that wraps needs only its widest part.
function barLeast(box) {
  const style = getComputedStyle(box);
  const pad = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((sum, key) => sum + (parseFloat(style[key]) || 0), 0);
  const own = Number(box.dataset.minWidth) || 0;
  // An icon button with no words beside its icon is as wide as it is drawn (its width is its own, not its icon's).
  if (box.matches(".mu-icon-button") && !box.querySelector(".mu-button-label")) return Math.ceil(Math.max(own, box.getBoundingClientRect().width));
  const kids = [...box.children].filter((one) => one.getClientRects().length && getComputedStyle(one).position !== "absolute");
  const parent = box.parentElement ? getComputedStyle(box.parentElement) : null;
  const shrinks = parent && /flex|grid/.test(parent.display) ? (parseFloat(style.flexShrink) || 0) > 0 && !/^\d/.test(style.minWidth) : false;
  if (!kids.length || (box.dataset.controlName && !box.querySelector("[data-control-name]") && own)) {
    if (own) return own;
    // A part as wide as what it holds, unless it gives way.
    const natural = Math.max(box.scrollWidth, parseFloat(style.minWidth) || 0);
    return shrinks && !box.matches("button, .mu-icon-button") ? Math.min(natural, MIN_BAR_PART) : natural;
  }
  const flow = /flex|grid/.test(style.display);
  const gap = parseFloat(style.columnGap) || 0;
  // A bar in thirds whose start and end fold behind one menu button (foldBarSides): the middle and the button
  // beside it (centred where there is room for the button on both sides, off centre where there is not).
  if (box.classList.contains("is-sides") && box.classList.contains("is-thirds")) {
    const middle = box.querySelector(":scope > .mu-action-bar-middle");
    const filled = [...box.querySelectorAll(":scope > .mu-action-bar-start, :scope > .mu-action-bar-end")].some((one) => one.childElementCount);
    const menu = filled ? box.querySelector(":scope > .mu-bar-sides-more")?.getBoundingClientRect().width || 24 : 0;
    return Math.ceil(Math.max(own, (middle ? barLeast(middle) : 0) + menu + (menu ? gap : 0) + pad));
  }
  // A row that folds what does not fit (foldBarRow) needs only what cannot fold -- a field, a side card --
  // and its menu button: its buttons and toggles go into the menu.
  if (box.classList.contains("is-fold")) {
    const folds = (one) => one.classList.contains("mu-bar-more") || (!one.querySelector(".mu-card") && (one.matches("button, .mu-segments") || Boolean(one.querySelector("button, .mu-segments"))) && !one.querySelector("input, textarea, select"));
    const stays = kids.filter((one) => !folds(one)).map(barLeast);
    const menu = box.querySelector(":scope > .mu-bar-more");
    const parts = [...stays, menu ? menu.getBoundingClientRect().width || 24 : 24];
    return Math.ceil(Math.max(own, parts.reduce((sum, one) => sum + one, 0) + gap * Math.max(0, parts.length - 1) + pad));
  }
  const parts = kids.map(barLeast);
  const inner = flow && style.flexWrap !== "wrap" && style.flexDirection !== "column"
    ? parts.reduce((sum, one) => sum + one, 0) + gap * Math.max(0, parts.length - 1)
    : Math.max(0, ...parts);
  return Math.ceil(Math.max(own, inner + pad));
}

// The most `el` (a window or a split) can use along `axis`, in px, or Infinity. A window is held only
// when every part in it says how much it can use there (maxSize): across, the widest of them with what
// is round them; down, its one part with what is round it.
function mostSize(el, axis) {
  if (!el || !el.getClientRects().length) return Infinity;
  const size = el.getBoundingClientRect()[axis];
  if (el.classList.contains("mu-split")) {
    const kids = [...el.children].filter((one) => one.classList.contains("mu-window") || one.classList.contains("mu-split"));
    if (!kids.length) return Infinity;
    const along = (axis === "width") === el.classList.contains("dir-row");
    const seams = along ? Math.max(0, size - kids.reduce((sum, one) => sum + one.getBoundingClientRect()[axis], 0)) : 0;
    const each = kids.map((one) => mostSize(one, axis));
    return along ? each.reduce((sum, one) => sum + one, 0) + seams : Math.min(...each);
  }
  if (!el.classList.contains("mu-window")) return Infinity;
  // Across itself a bar is its size; along itself it stretches (a folded window beside an open one in a group:
  // no cap on the group).
  // A bar stretched across by its parent is not held to that size either.
  if (el.classList.contains("is-collapsed")) {
    if ((axis === "width") !== el.classList.contains("is-vertical")) return Infinity;
    return size > barThickness(el) + 1 ? Infinity : size;
  }
  if (el.querySelector(".mu-split, .mu-window")) {
    const inner = [...el.querySelectorAll(".mu-split, .mu-window")].find((one) => one.parentElement?.closest(".mu-split, .mu-window") === el);
    return inner ? size - inner.getBoundingClientRect()[axis] + mostSize(inner, axis) : Infinity;
  }
  const key = axis === "width" ? "maxWidth" : "maxHeight";
  const leaves = [...el.querySelectorAll("[data-control-name]")].filter((part) =>
    part.closest(".mu-window") === el && part.getClientRects().length && !part.querySelector("[data-control-name]") && !part.closest(".mu-action-bar"));
  if (!leaves.length || !leaves.every((part) => Number(part.dataset[key]) > 0)) return Infinity;
  // Down, parts stack: only one part alone says the height.
  if (axis === "height" && leaves.length !== 1) return Infinity;
  return Math.ceil(Math.max(...leaves.map((part) => size - part.getBoundingClientRect()[axis] + Number(part.dataset[key]))));
}

let focusedWindowId = null; // the window keystrokes are delivered to

let placing = null; // item type waiting for a guide to be clicked

let dragSourceId = null; // window being dragged by its handle
// The window whose handle it is: dragSourceId unless that window is in a bay, which then carries the
// bay (dragSourceId), and over its own sash's other windows moves on its own.
let dragWindowId = null;
// A window dropped on a group's "inside" guide: still on its way, now to
// one of the windows in that group, chosen by clicking a guide there.
let pendingMove = null;
// Groups whose own guides have stepped aside for the windows inside them.
const openedGroups = new Set();

let guidePredicate = null;

let resizing = null; // in-flight resize, see wireResizer()

// Transient per-window UI state. Not part of the saved layout -- it only
// exists so items can report what the frame around them is doing.
const windowModes = new Map();

// ---- focus -----------------------------------------------------------
// What frames asks of others (registerFramesHook). The windows' bodies --
// the items in them -- are mount's: frames builds the frames and hands each
// body over, and asks again when what is on screen moved.
//   mount(windowId, body)        -- put the window's item into its body
//   unmount(windowId)            -- take it out
//   detach(keep)                 -- before the stage is rebuilt: let every
//                                   item go, or (keep) hold them aside; a token
//   attach(root, kept)           -- the bodies under root: an item held aside
//                                   moves in, else one is mounted; the rest of
//                                   kept let go. {arrived, left, reused}
//   refresh(bodies)              -- draw what changed (bodies too, or left alone)
//   settle(reused, wide)         -- of the bodies moved in, draw those that
//                                   changed or read the layout
//   layoutMoved(only, wide)      -- draw what reads the layout (in only)
//   windowChanged(windowId, all) -- the window's focus or mode changed: draw
//                                   its item if it reads that (all: anyway)
//   redrawAll()                  -- something was put or linked: draw it all
//   expandKey(windowId)          -- the card the window's item can expand
//   presetOpener(itemId)         -- how the item's presets open, or null
//   ask(el, kind, message, opts) -- a question in the window around el
//   takeOut(root)                -- the items under root leave the DOM now;
//                                   a function that lets them go (later)
//   keys(windowId, event, combo, modified) -- the item in the focused window
//                                   takes a key first; true when it did
const framesHooks = {
  mount: () => {},
  unmount: () => {},
  detach: () => null,
  attach: () => ({ arrived: 0, left: 0, reused: new Set() }),
  refresh: () => {},
  settle: () => {},
  layoutMoved: () => {},
  windowChanged: () => {},
  redrawAll: () => {},
  holdForPaint: (after) => after && after(),
  expandKey: () => null,
  presetOpener: () => null,
  ask: () => Promise.resolve(false),
  takeOut: () => () => {},
  keys: () => false,
};

function registerFramesHook(kind, fn) {
  framesHooks[kind] = fn;
}

// Exactly one window is active at a time, and keystrokes are delivered to
// it rather than to the document. Focus is deliberately transient: it is
// never written to the layout file.
function focusWindow(id, { moveDom = false } = {}) {
  const node = presentNode(id);
  if (!node) return;
  // A group is a frame, not somewhere a keystroke can land, so focusing one
  // means focusing the first window inside it.
  if (node.type === "group") {
    const inside = presentFrame(node).windowIds;
    if (inside.length) focusWindow(inside[0], { moveDom });
    return;
  }
  const previous = focusedWindowId;
  focusedWindowId = id;
  unfocused = false;
  const outer = presentAppFrameOf(id);
  if (outer) lastAppFrameId = outer;
  if (previous !== id) {
    // Only the window itself, never the frames around it: a group's bar
    // says which group, and the tint says where the keystrokes go.
    stage.querySelectorAll(".mu-window").forEach((el) => {
      el.classList.toggle("is-focused", el.dataset.id === id);
    });
    // The focused fact is part of what an item can read, so both windows
    // redraw -- the one losing focus and the one gaining it -- if they read
    // it. Most do not, and a click on a window should not draw two apps.
    [previous, id].forEach((wid) => wid && framesHooks.windowChanged(wid));
  }
  if (moveDom) {
    const el = windowEl(id);
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }
}

// Nothing active, on purpose: no window is tinted, and keystrokes go to the
// shell alone. A state of its own, asked for (Escape) and left by the next
// window that is pointed at, so that a redraw does not hand the focus to a
// window the person never chose.
let unfocused = false;
// A bay whose sash has just been moved on: the focus follows to what it now
// shows, instead of falling to whichever window comes first in the layout.
let focusAfterSash = null;

function clearFocus() {
  if (focusedWindowId === null && unfocused) return false;
  const previous = focusedWindowId;
  focusedWindowId = null;
  unfocused = true;
  stage.querySelectorAll(".mu-window.is-focused").forEach((el) => el.classList.remove("is-focused"));
  if (document.activeElement && document.activeElement !== document.body && stage.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  if (previous) framesHooks.windowChanged(previous, true);
  return true;
}

// Which items draw something from the layout -- which window is active, how
// the windows are arranged, the bays and the apps on screen. Only these are
// drawn again when the arrangement changes and nothing they hold did: for
// everything else a window moving, folding or taking focus is none of its
// business, and drawing every window each time is what made a layout of a
// few dozen windows slow to fold.
//
// Two sets. What a window's size or focus changes is read through the window
// and layout permissions, and the bays. Which apps are on screen -- what the
// launcher lights up, what an app's own preview looks for -- changes when a
// window comes or goes, not when it folds, so those are asked only then (`wide`).

// Keep a sensible window active after the layout changes under us.
function restoreFocus() {
  const ids = presentStage()?.windowIds || [];
  if (!ids.length) {
    focusedWindowId = null;
    return;
  }
  if (focusAfterSash) {
    const first = presentBay(focusAfterSash)?.firstWindow || null;
    focusAfterSash = null;
    if (first) {
      focusedWindowId = null; // force the class + refresh pass
      focusWindow(first, { moveDom: true });
      return;
    }
  }
  if (unfocused) {
    // Still nothing active; only what the redraw built is made to say so.
    focusedWindowId = null;
    return;
  }
  const next = ids.includes(focusedWindowId) ? focusedWindowId : ids[0];
  focusedWindowId = null; // force the class + refresh pass
  focusWindow(next);
}

// Spatial navigation: from the focused window, the nearest one whose centre
// lies in the given direction. Geometry, not tree order -- what the eye
// expects when the layout is nested.
function neighbourWindow(direction) {
  const from = windowEl(focusedWindowId);
  if (!from) return null;
  const a = from.getBoundingClientRect();
  const origin = { x: a.left + a.width / 2, y: a.top + a.height / 2 };

  let best = null;
  // Windows only. A group's rectangle contains the windows inside it, so
  // its centre would win the comparison and hand focus to a frame.
  stage.querySelectorAll(".mu-window:not(.is-group)").forEach((el) => {
    if (el === from) return;
    const b = el.getBoundingClientRect();
    const point = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const forward = { left: -dx, right: dx, up: -dy, down: dy }[direction];
    if (forward <= 1) return; // not in that direction at all
    // Prefer the closest window along the axis, then the least sideways drift.
    const drift = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
    const score = forward + drift * 2;
    if (!best || score < best.score) best = { id: el.dataset.id, score };
  });
  return best ? best.id : null;
}






function applyAppSettings() {
  const look = presentPageLook();
  document.documentElement.lang = look.lang;
  document.documentElement.dataset.theme = look.theme;
  document.documentElement.dataset.skin = look.skin;
}



// ---- items -----------------------------------------------------------
// Instances live in one flat list; windows reference them by id. An item lives
// while a window's path, a screen or an app's frame holds it (see pruneItems):
// there is no owner above it, and what it works with it is connected to.

// Bring forward the window showing an item, if one is: focused, and
// expanded if it had been collapsed. False when nothing shows it, so the
// caller can put it somewhere instead.
function revealItem(itemId) {
  const found = revealedItem(itemId);
  if (!found) return false;
  focusWindow(found.id, { moveDom: true });
  const el = windowEl(found.id);
  if (el) {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    el.classList.remove("is-revealed");
    // Restarted on every reveal, so a second click shows as a second one.
    void el.offsetWidth;
    el.classList.add("is-revealed");
  }
  return true;
}

function openInWindow(windowId, itemId) {
  return openOnTop(windowId, itemId);
}

function windowFacts(id) {
  const facts = presentWindowFacts(id);
  if (!facts) return null;
  const el = windowEl(id);
  const rect = el ? el.getBoundingClientRect() : { width: 0, height: 0 };
  return {
    ...facts,
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    mode: windowModes.get(id) || presentWindowMode("idle"),
    focused: id === focusedWindowId,
  };
}

// The same facts, in the descriptor shape every item renders through.
function windowProperties(id) {
  return presentWindowProperties(windowFacts(id));
}

// The window's item path, as clickable breadcrumbs.
// What a group is called: the app it is the frame of, or "group".
function groupLabel(group) {
  return presentGroupName(group);
}

// A breadcrumb's labels are assembled and translated before DOM rendering.
function drawBreadcrumbs(crumbs) {
  const nav = document.createElement("nav");
  nav.className = "mu-window-path";
  crumbs.forEach(({ icon, label, title, current }, index) => {
    if (index) nav.append(Object.assign(document.createElement("span"), { className: "mu-crumb-sep", textContent: "›" }));
    const crumb = document.createElement("span");
    crumb.className = "mu-crumb";
    crumb.append(iconEl(icon, "mu-crumb-icon"), Object.assign(document.createElement("span"), { className: "mu-crumb-label", textContent: label }));
    crumb.title = title;
    if (current) crumb.classList.add("is-current");
    nav.append(crumb);
  });
  return nav;
}

function buildGroupCrumbs(group, held) {
  return drawBreadcrumbs(presentGroupBreadcrumbs(group, held));
}

function buildBreadcrumbs(leaf) {
  return drawBreadcrumbs(presentWindowBreadcrumbs(leaf));
}

// ---- a card control that fills its window -----------------------------
// An item whose body is one control, and that control draws a card, can have
// that card fill its window: its header gets a button (`bi-arrows-angle-expand`,
// just after the shrink button), and pressed, the card's frame and header are
// gone and it fills the window; the window's title bar then has the button back
// (`action-contract`). Nothing is asked for: the shape of the body decides --
// beside anything else there is nothing for the card to fill the window
// instead of. The state is the window's (`expanded` on its frame, saved with
// the layout); a window whose item does not qualify ignores it.

function setExpanded(windowId, on) {
  if (!windowActions(windowId).expand(on)) return false;
  paintExpanded(windowId);
  return true;
}
// The window wears the state: its class (the CSS takes the frame off the
// card), and the button that undoes it.
function paintExpanded(windowId) {
  const el = windowEl(windowId);
  const node = presentNode(windowId);
  if (!el || !node) return;
  const detailed = node.expanded === false;
  el.classList.toggle("is-detailed", detailed);
  el.classList.toggle("is-card-expanded", !detailed && Boolean(framesHooks.expandKey(windowId)));
  const button = el.querySelector(":scope > .mu-titlebar .action-detail");
  if (button) {
    button.title = presentFrameMessage(detailed ? "full" : "detail");
    button.classList.toggle("is-active", detailed);
  }
}

// ---- item lifecycle ---------------------------------------------------
// One entry per window that currently shows an item. mount/unmount follow
// the DOM; destroy follows the instance (see pruneItems).

// Four directions to drop beside, one in the middle to join, and one to
// trade places with. Joining is offered whenever a window is on its way in
// -- placed, split off, or dragged -- because all three are the same
// question asked of the same frame: beside it, or in with it? Trading is
// only a drag's, there being nothing to swap with when the guides are open
// to pick a side for something new, so split and place mode hide it.
function guidesMarkup() {
  const info = presentPlacementGuides();
  return (
    info.directions
      .map(
        ({ direction: d, title, icon }) =>
          `<button class="mu-guide guide-${d}" type="button" data-dir="${d}" title="${escapeHtml(
            title
          )}"><i class="bi bi-${icon}" aria-hidden="true"></i></button>`
      )
      .join("") +
    `<button class="mu-guide guide-group" type="button" data-dir="group" title="${escapeHtml(
      info.group
    )}">${iconMarkup("group")}<span class="mu-guide-label">${escapeHtml(info.groupLabel)}</span></button>` +
    `<button class="mu-guide guide-swap" type="button" data-dir="swap" title="${escapeHtml(
      info.swap
    )}">${iconMarkup("swap")}<span class="mu-guide-label">${escapeHtml(info.swapLabel)}</span></button>` +
    // A bay placeholder's only one: in the sash, in the placeholder's place.
    `<button class="mu-guide guide-register" type="button" data-dir="register">${iconMarkup("bay")}<span class="mu-guide-label"></span></button>` +
    // A group's own: open it, and offer its windows' guides instead.
    `<button class="mu-guide guide-inside" type="button" data-dir="inside" title="${escapeHtml(
      info.inside
    )}"><i class="bi bi-box-arrow-in-down-right" aria-hidden="true"></i><span class="mu-guide-label">${escapeHtml(info.insideLabel)}</span></button>`
  );
}

// The tool buttons of a title bar a person may switch off, per window --
// `hiddenTools` on the frame's node, saved with the layout. Only the ones
// that act on the window; the menu and the way back from a bar (expand)
// stay, or a window could be left with no way to be undone.
// One switch per button, in the order they matter -- which is the order the
// window's settings lists them in. The bar gives way from its left, so the
// buttons on its right are the ones that matter most: the close button
// first, then what lies to its left.
// What each looks like (an icon role), and the class of its button.
const TITLE_TOOL_ICONS = { collapse: "collapse", close: "close", pin: "pin", prevSash: "prevSash", nextSash: "nextSash", presets: "preset", detail: "detail", settings: "settings", unsash: "box-arrow-up-right", addSash: "plus-square" };

// frames: a window's hidden title-bar tools and its pinned size are read with it.

function toolShown(frameId, tool) {
  const node = presentNode(frameId);
  return !node || !hiddenToolsOf(node).includes(tool);
}

function setToolShown(frameId, tool, shown) {
  return windowActions(frameId).showTool(tool, shown);
}

// Whether a collapsed frame's bar lies sideways (a column along the left or
// right) for the context it was drawn in: beside something open in a row, or
// inside a bay that stands so with everything in it minimised.
function barSideways(context) {
  return Boolean(context && ((context.dir === "row" && context.siblingOpen) || context.inherit));
}

// The chrome every frame wears: the bar with its handle, its id and its four
// buttons, and the guides. A group is a window from the outside, so it is
// the same bar -- only what sits in the middle of it differs.
function buildFrame(node, context, middle) {
  const el = document.createElement("div");
  el.className = "mu-window";
  // Collapsed, the bar lies along the axis its parent splits -- a window
  // beside an open one becomes a narrow column -- but only while there is
  // an open window to make room for. Once everything alongside is collapsed
  // too, the bars share the space and are drawn the wide way round.
  // Which way the bar would lie if the room allows it: along the axis its
  // parent splits, unless everything alongside is collapsed too and the
  // bars are sharing the space rather than making room for anyone.
  const sideways = barSideways(context);
  el.dataset.bar = sideways ? "vertical" : "horizontal";
  // Only a bar has these, and only the ways it has somewhere to go.
  const view = presentFrame(node, { toward: node.collapsed ? expandDirections(node) : [] });
  if (view.collapsed) {
    el.classList.add("is-collapsed", sideways ? "is-vertical" : "is-horizontal");
  }
  el.dataset.id = view.id;
  const info = view.title;
  const sashButton = (kind) => {
    const bay = info.bay;
    const title = kind === "prev" ? bay.previous : bay.next;
    return `<button class="mu-icon-button action-${kind}-sash is-${bay.axis}${bay.reverse ? " is-reversed" : ""}" type="button" data-bay="${escapeHtml(bay.id)}" title="${escapeHtml(title)}"${bay.disabled ? " disabled" : ""}>${iconMarkup(`${kind}Sash`)}</button>`;
  };
  const nextButton = info.bay ? `${sashButton("prev")}${sashButton("next")}` : "";
  // A bay's own tools on what it shows: the placeholder of an empty sash deletes that sash; a window in a sash
  // is taken out of it (the guides of where it goes, outside the bay) or has a sash added beside its own.
  const sashTool = (kind, icon, title) =>
    `<button class="mu-icon-button action-${kind}" type="button" title="${escapeHtml(title)}">${iconMarkup(icon)}</button>`;
  // The bay's settings: only in the bar's menu (the bar is the window's), for every window the bay shows.
  const sashTools = view.slot
    ? `${sashTool("remove-sash", "x-square", info.sashTools.remove)}${sashTool("bay-settings", "settings", info.sashTools.settings)}`
    : info.bay
      ? `${sashTool("unsash", "box-arrow-up-right", info.sashTools.unsash)}${sashTool("add-sash", "plus-square", info.sashTools.add)}${sashTool("bay-settings", "settings", info.sashTools.settings)}`
      : "";
  // What the person switched off in this window's settings.
  hiddenToolsOf(node).forEach((tool) => el.classList.add(`no-tool-${tool}`));
  if (!view.expanded) el.classList.add("is-detailed");

  // Focusable so the browser can move focus here, but out of the tab order:
  // tabbing should walk the controls inside a window, not the frames.
  el.tabIndex = -1;
  el.innerHTML = titlebarMarkup({
    id: view.id,
    middle,
    dragTitle: info.drag,
    actions: `
        <button class="mu-icon-button action-detail${view.expanded ? "" : " is-active"}" type="button"${node.type === "group" ? " hidden" : ""} title="${escapeHtml(
          view.expanded ? info.detail : info.full
        )}">${iconMarkup("detail")}</button>
        <button class="mu-icon-button action-presets" type="button" hidden title="${escapeHtml(
          info.presets
        )}">${iconMarkup("preset")}</button>
        <button class="mu-icon-button action-settings" type="button" title="${escapeHtml(
          info.settings
        )}">${iconMarkup("settings")}</button>
        ${nextButton}
        ${sashTools}
        <button class="mu-icon-button action-expand" type="button" title="${escapeHtml(
          info.expand
        )}">${iconMarkup("expand")}</button>
        ${info.directions
          .map(
            ({ direction: d, title }) =>
              `<button class="mu-icon-button action-expand-toward" type="button" data-dir="${d}" title="${escapeHtml(
                title
              )}">${iconMarkup(`expand${d[0].toUpperCase()}${d.slice(1)}`)}</button>`
          )
          .join("")}
        <button class="mu-icon-button action-pin${view.pinned ? " is-active" : ""}" type="button" title="${escapeHtml(
          info.pin
        )}">${iconMarkup(view.pinned ? "pinned" : "pin")}</button>
        <button class="mu-icon-button action-collapse" type="button" title="${escapeHtml(
          info.collapse
        )}">${iconMarkup("collapse")}</button>
        <button class="mu-icon-button action-delete" type="button" title="${escapeHtml(
          info.close
        )}">${iconMarkup("close")}</button>
        <button class="mu-icon-button action-menu" type="button" title="${escapeHtml(
          info.menu
        )}">${iconMarkup("menu")}</button>`,
  });
  el.__view = view;
  return el;
}

function buildWindow(node, context = null) {
  const el = buildFrame(node, context, `<span class="mu-window-title"></span>`);
  el.insertAdjacentHTML(
    "beforeend",
    `<div class="mu-body" data-role="body"></div>
     <div class="mu-notice" data-role="notice" hidden></div>
     <div class="mu-guides" hidden>${guidesMarkup()}</div>`
  );
  el.querySelector(".mu-window-title").append(buildBreadcrumbs(node));
  if (el.__view.slot) {
    el.classList.add("is-bay-slot");
    const { remove, register: label } = el.__view.slotWords;
    el.querySelector(".action-delete").title = remove;
    // An empty sash's placeholder deletes the sash (its own button), not the whole bay.
    el.querySelector(".action-delete").hidden = true;
    const register = el.querySelector(":scope > .mu-guides > .guide-register");
    register.title = label;
    register.lastElementChild.textContent = label;
  }
  wireWindow(el, node.id);
  return el;
}

// A group: the same frame a window wears, with a layout inside it instead
// of an item. What the title bar says in the middle is what the frame holds
// -- the group's icon and how many windows are in it -- where a window says
// the path to what it is showing.
function buildGroup(node, context = null) {
  const el = buildFrame(node, context, `<span class="mu-window-title"></span>`);
  el.classList.add("is-group");
  // The stage's own frame: it has nowhere to be dragged, nothing beside it
  // to split into, and closing it would be closing everything -- so its bar
  // is the title and the id, and nothing that would move it.
  const view = el.__view;
  if (view.isRoot) {
    el.classList.add("is-root");
    // Nor can it be folded (setCollapsed refuses), pinned (setPinned refuses) or
    // closed (that would close everything): no buttons for them, here or in the bar's menu.
    for (const action of ["collapse", "pin", "delete"]) {
      const button = el.querySelector(`:scope > .mu-titlebar .action-${action}`);
      if (button) button.hidden = true;
    }
  }
  if (view.isBay) el.classList.add("is-bay");

  // A group launched as an app is that app: `defaultItem` is what a new
  // window in it becomes, which is the one thing a frame can be said to
  // hold, so the bar is named after it. A frame that holds nothing in
  // particular -- the stage, or a group somebody made by dropping two
  // windows together -- is named after nothing: "group, 4 windows" counted
  // what the frame already shows and named what it already looks like.
  // Showing one of its screens: the bar is that path, and the body is the
  // screen's, mounted like any window's (see render).
  if (view.hasScreens) {
    el.classList.add("has-screen");
    el.querySelector(".mu-window-title").append(buildGroupCrumbs(node, view.held));
    el.insertAdjacentHTML(
      "beforeend",
      `<div class="mu-body" data-role="body"></div>
       <div class="mu-notice" data-role="notice" hidden></div>
       <div class="mu-guides" hidden>${guidesMarkup()}</div>`
    );
    wireWindow(el, node.id);
    return el;
  }
  const groupTitle = view.groupTitle;
  if (groupTitle) {
    const title = document.createElement("span");
    title.className = "mu-group-title";
    title.append(
      iconEl(groupTitle.icon, "mu-group-icon"),
      Object.assign(document.createElement("span"), {
        className: "mu-group-label",
        textContent: groupTitle.label,
      })
    );
    el.querySelector(".mu-window-title").append(title);
  }

  el.insertAdjacentHTML(
    "beforeend",
    `<div class="mu-group-body"></div>
     <div class="mu-guides" hidden>${guidesMarkup()}</div>`
  );
  const content = view.content;
  // Nothing special about what goes inside: it is the same builder the
  // stage uses, so a group holds splits, windows and groups alike.
  // A bay passes on where it sits, so a window folded in it lies the way
  // it would beside its neighbours outside.
  if (content) {
    const inner = node.bay ? context : stageContext(node);
    const drawn = buildNode(content, inner);
    drawn.classList.toggle("is-compact", Boolean(inner && inner.compact));
    el.querySelector(".mu-group-body").append(drawn);
  }
  wireWindow(el, node.id);
  return el;
}

function buildOverlay(node) {
  const overlay = document.createElement("div");
  overlay.className = "mu-resize-overlay";
  overlay.hidden = true;

  const horizontal = node.dir === "row";
  SNAP_RATIOS.forEach((value) => {
    const guide = document.createElement("div");
    guide.className = "mu-rguide";
    guide.dataset.ratio = String(value);
    guide.style[horizontal ? "left" : "top"] = `${value * 100}%`;
    guide.textContent = `${value * 100}%`;
    overlay.append(guide);
  });

  const live = document.createElement("div");
  live.className = "mu-rlive";
  const label = document.createElement("div");
  label.className = "mu-rlabel";
  overlay.append(live, label);
  return overlay;
}

// What each split drew, so a drag can be handed to a node the surgery has
// just created. Keyed by the split's id (the layout's, for as long as that
// node lives), and emptied when everything is drawn again.
const splitCtx = new Map();
const ctxOf = (node) => splitCtx.get(presentNodeId(node));

// A node of the tree drawn, named by its id: what it holds is named by theirs
// (presentation's presentFrame). The drawing helpers below still read the
// node itself (its children's folds, the ratio's holds, the seams), until
// they move with the seam judgement (render deps step 3c).
function buildNode(id, context = null) {
  const shape = presentFrame(id);
  const node = presentNode(id);
  if (shape.type === "leaf") return buildWindow(node, context);
  if (shape.type === "group") return buildGroup(node, context);

  const el = document.createElement("div");
  el.className = `mu-split dir-${shape.dir}`;

  const ratio = shape.ratio;
  const shut = node.children.map(allCollapsed);
  // "Alongside" means along this axis, not just the one sibling this split
  // happens to pair a child with. Two windows collapsed side by side in a
  // row that also holds an open one are a split of their own inside that
  // row, and each of them sees only the other -- collapsed -- so both used
  // to decide there was nothing to make room for and lay their bars across,
  // leaving two tall columns each with a bar along the top. Whatever the
  // split around this one said about the other side still holds for
  // everything in here that lies along the same axis.
  const childEls = shape.children.map((child, i) =>
    // Whether the other side still wants space decides both how this child
    // is sized and, if it is collapsed, which way its bar lies.
    buildNode(child, splitChildContext(node, context, shut, i))
  );
  applyRatio(childEls, ratio, node);

  const resizer = document.createElement("div");
  resizer.className = "mu-resizer";
  // A collapsed child is sized by its own bar, so the ratio has nothing to
  // divide and dragging the seam would do nothing. Say so by not offering --
  // unless the bar stands between two open windows, where this seam is the
  // edge of the one beyond it and dragging it is a thing to want: it moves
  // the two open windows' edges, the bars sliding between (see
  // isolateAcrossBars). `is-relay` says there is such a pair to move.
  if (node.children.some(allCollapsed)) {
    resizer.classList.add(seamRelay(node) ? "is-relay" : "is-inert");
  } else if (node.children.some((child) => pinnedSize(child, node.dir) !== null)) {
    // A frame held to its size has no share of the room to give or take.
    resizer.classList.add("is-inert");
  }

  const across = node.dir === "row" ? ["top", "height"] : ["left", "width"];
  const segments = shape.segments;
  const segEls = segments.map(([from, to]) => {
    const seg = document.createElement("div");
    seg.className = "mu-seg";
    seg.dataset.from = String(from);
    seg.dataset.to = String(to);
    seg.style[across[0]] = `${from * 100}%`;
    seg.style[across[1]] = `${(to - from) * 100}%`;
    seg.title = presentFrameMessage("resize", { direction: node.dir });
    return seg;
  });
  resizer.append(...segEls);
  markQuietBands(node, segEls);

  const overlay = buildOverlay(node);
  el.append(childEls[0], resizer, childEls[1], overlay);
  const ctx = { node, splitEl: el, childEls, overlay, segEls };
  splitCtx.set(shape.id, ctx);
  resizer.__ctx = ctx;
  wireResizer(resizer, ctx);
  return el;
}

// A frame can be pinned: it keeps the size it had when the pin was pressed
// -- `pinned: {width, height}` on its node, in px, saved with the layout --
// however the windows around it are folded, closed or moved about. The
// room that is left is shared by the rest.
function pinOf(node) {
  const one = node && node.pinned;
  if (!one || typeof one !== "object") return null;
  const width = Math.round(Number(one.width));
  const height = Math.round(Number(one.height));
  return width > 0 && height > 0 ? { width, height } : null;
}

// How much room a node is held to along a split's axis (`dir`): a size in
// px, "auto" when what it is held to is its own content (a pinned frame beside
// bars is as wide as the two together, and the bar is the bar's own size), or
// null when it is not held. A pinned frame is held to its size. Two things
// side by side along the axis are held when each is held or is a bar; two
// across it share the one size along the axis, so one of them being held holds
// the lot. A group is a frame of its own: what is pinned inside it is held
// inside it.
// How thick the seam between two children is, along a split's axis. Two
// frames held to their sizes side by side are held to the two and the seam
// between them: held to the sizes alone, the split was short by a seam and
// the pair gave way by half of it each -- the frame pinned first shrank when
// the one beside it was pinned.
function seamSize(dir) {
  const seam = stage.querySelector(".mu-resizer");
  if (!seam) return 0;
  const box = seam.getBoundingClientRect();
  const size = dir === "row" ? box.width : box.height;
  return size > 0 ? Math.round(size) : 0;
}

function pinnedSize(target, dir) {
  // A child is named by its id (a split's view names them so).
  const node = typeof target === "string" ? presentNode(target) : target;
  if (!node || allCollapsed(node)) return null;
  const prop = dir === "row" ? "width" : "height";
  if (node.type === "split") {
    const sizes = node.children.map((child) => pinnedSize(child, dir));
    if (node.dir === dir) {
      const settled = node.children.every((child, i) => sizes[i] !== null || allCollapsed(child));
      if (!settled || sizes.every((size) => size === null)) return null;
      return sizes.every((size) => typeof size === "number") ? sizes[0] + sizes[1] + seamSize(dir) : "auto";
    }
    return sizes.find((size) => size !== null) ?? null;
  }
  const pin = pinOf(node);
  return pin ? pin[prop] : null;
}

// A child held to a size from pinnedSize(), laid out as that: the size as a
// width (or height) of its own rather than a flex basis, because a split
// held to its content is as wide as what is in it, and a flex container
// counts its items' widths, not their bases.
function holdChild(el, size, dir) {
  const prop = dir === "row" ? "width" : "height";
  if (size === "auto") {
    el.style.flex = "0 0 auto";
    el.style[prop] = "";
    return;
  }
  el.style.flex = "0 1 auto";
  el.style[prop] = `${size}px`;
}

// Pin a frame at the size it has now, or let it go.
function setPinned(id, on) {
  const el = windowEl(id);
  if (!el) return false;
  const box = on ? el.getBoundingClientRect() : null;
  return windowActions(id).pin(box ? { width: box.width, height: box.height } : null);
}
function togglePinned(id) {
  const node = presentNode(id);
  return node ? setPinned(id, !pinOf(node)) : false;
}

// What a layout is made of, as one string, leaving out what folding and
// resizing change -- which windows and frames there are, and where. A drawn
// layout that still has this shape can be brought up to date where it
// stands (see patchLayout).
let renderedShape = "";


// A fold, an opening, a button switched off: the layout is the same
// windows in the same places, so the frames that are on screen are changed
// where they stand -- a class, a flex size, the buttons that open a bar --
// instead of being built again and every window's contents put back into
// them. What stays keeps its layout too, which is most of what building
// again cost. Gives up (false) at anything it does not know how to change,
// and the caller draws everything.
function patchLayout() {
  if (!presentStage() || placing || pendingMove || dragSourceId || resizing) return false;
  settle();
  if (presentShape() !== renderedShape) return false;
  const frames = new Map();
  stage.querySelectorAll(".mu-window").forEach((el) => frames.set(el.dataset.id, el));
  let ok = true;
  const walk = (node, context) => {
    if (!ok) return;
    if (node.type === "split") {
      const drawn = ctxOf(node);
      if (!drawn) {
        ok = false;
        return;
      }
      const shut = node.children.map(allCollapsed);
      node.children.forEach((child, i) => walk(presentNode(child), splitChildContext(node, context, shut, i)));
      applyRatio(drawn.childEls, node.ratio, node);
      const resizer = drawn.segEls[0] && drawn.segEls[0].parentElement;
      if (resizer) {
        resizer.classList.remove("is-relay", "is-inert");
        if (node.children.some(allCollapsed)) resizer.classList.add(seamRelay(node) ? "is-relay" : "is-inert");
        else if (node.children.some((child) => pinnedSize(child, node.dir) !== null)) resizer.classList.add("is-inert");
      }
      markQuietBands(node, drawn.segEls);
      // The seam's pieces follow the ratios; a different cut is a different
      // seam, which is built, not patched.
      const pieces = presentFrame(node).segments;
      if (pieces.length !== drawn.segEls.length || pieces.some(([from, to], i) => drawn.segEls[i].dataset.from !== String(from) || drawn.segEls[i].dataset.to !== String(to))) {
        ok = false;
      }
      return;
    }
    const el = frames.get(node.id);
    if (!el) {
      ok = false;
      return;
    }
    patchFrame(el, node, context);
    if (node.type === "group") {
      const content = node.content ? presentNode(node.content) : null;
      if (content) {
        const inner = node.bay ? context : stageContext(node);
        walk(content, inner);
        const drawn = ctxOf(content);
        if (drawn) drawn.splitEl.classList.toggle("is-compact", Boolean(inner && inner.compact));
      }
    }
  };
  walk(presentNode(presentStage().id), null);
  return ok;
}

// One frame brought up to date with its node: what buildFrame sets from the
// node's state.
function patchFrame(el, node, context) {
  const collapsed = Boolean(node.collapsed);
  const sideways = barSideways(context);
  el.dataset.bar = sideways ? "vertical" : "horizontal";
  el.classList.toggle("is-collapsed", collapsed);
  el.classList.toggle("is-vertical", collapsed && sideways);
  el.classList.toggle("is-horizontal", collapsed && !sideways);
  const hidden = hiddenToolsOf(node);
  for (const tool of TITLE_TOOLS) el.classList.toggle(`no-tool-${tool}`, hidden.includes(tool));
  const pin = el.querySelector(":scope > .mu-titlebar .action-pin");
  const pinned = Boolean(pinOf(node));
  const wanted = collapsed ? expandDirections(node) : [];
  const info = presentFramePatch(pinned, wanted);
  if (pin) {
    pin.classList.toggle("is-active", pinned);
    pin.title = info.pin;
    setIcon(pin, pinned ? "pinned" : "pin");
  }
  // The ways a bar can open into what is beside it.
  const actions = el.querySelector(":scope > .mu-titlebar > .mu-title-actions");
  const anchor = actions && actions.querySelector(".action-collapse");
  if (!anchor) return;
  const have = Array.from(actions.querySelectorAll(".action-expand-toward"));
  if (have.map((button) => button.dataset.dir).join() === wanted.join()) return;
  have.forEach((button) => button.remove());
  for (const { direction, title } of info.directions) {
    const button = document.createElement("button");
    button.className = "mu-icon-button action-expand-toward";
    button.type = "button";
    button.dataset.dir = direction;
    button.title = title;
    button.innerHTML = iconMarkup(`expand${direction[0].toUpperCase()}${direction.slice(1)}`);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      expandToward(node.id, direction);
    });
    anchor.before(button);
  }
}

// A bar needs room along its own length for the handle, the item's icon and
// the two buttons. Below this it cannot show all four, and the icon is the
// first thing squeezed out -- which is the one thing the bar is for.
const MIN_BAR = 132; // px: 1.125 + 1.25 + 3 x 1.75rem (expand, close, menu), plus the gaps

const BAR_BUTTON = 28; // px: one more 1.75rem button

// Settle which way every bar lies, and label the buttons with it. Runs
// after layout because it is a measurement, and starts from the tree's
// preference every time so that the same layout always gives the same
// answer rather than alternating between two.
function fitBars() {
  // Measuring and changing are kept apart, one pass each over every window.
  // Done window by window, each change made the next measurement lay the
  // whole page out again -- a layout with a few dozen windows spent most of
  // a fold or an open in that.
  const frames = Array.from(stage.querySelectorAll(".mu-window")).map((el) => ({
    el,
    preferred: el.dataset.bar === "vertical" ? "vertical" : "horizontal",
    collapsed: el.classList.contains("is-collapsed"),
  }));

  // 1. How a collapsed bar lies is the tree's preference to begin with, so
  //    that the same layout always gives the same answer.
  for (const one of frames) {
    if (!one.collapsed) continue;
    one.el.classList.toggle("is-vertical", one.preferred === "vertical");
    one.el.classList.toggle("is-horizontal", one.preferred === "horizontal");
  }
  // 2. How long the bar may be -- read once, for all of them.
  for (const one of frames) {
    // For a window still open that is its own width or height: what it has
    // now is what the bar would get. For one already collapsed it is the
    // parent's, because a collapsed window is sized by its own content along
    // that axis -- measuring itself would ask how wide its buttons are
    // rather than how much room there is, and a lone window collapsed to a
    // bar across the top would answer by becoming a sliver down the side.
    let host = one.collapsed ? one.el.parentElement || one.el : one.el;
    if (one.collapsed && host.classList.contains("mu-group-body") && host.parentElement.classList.contains("is-bay")) {
      host = host.parentElement.parentElement || host;
    }
    const box = host.getBoundingClientRect();
    const room = one.preferred === "horizontal" ? box.width : box.height;
    // Each way it can expand into, and each sash button, is one more button the bar has to hold.
    const extra = one.el.querySelectorAll(":scope > .mu-titlebar .action-expand-toward, :scope > .mu-titlebar .action-prev-sash, :scope > .mu-titlebar .action-next-sash").length;
    // Only a bar on its side lies flat for want of length. One lying flat stays flat however narrow (the
    // user's choice, 2026-12-08): turned on its side in a column it was stretched to the column's width, a
    // box rather than a bar, and what does not fit is folded instead (fitCollapsedBars).
    one.actual = one.preferred === "horizontal" || room >= MIN_BAR + extra * BAR_BUTTON ? one.preferred : "horizontal";
  }
  // 3. Which way each bar lies is settled; the buttons say it.
  for (const one of frames) {
    if (one.collapsed) {
      one.el.classList.toggle("is-vertical", one.actual === "vertical");
      one.el.classList.toggle("is-horizontal", one.actual === "horizontal");
    }
    const vertical = one.actual === "vertical";
    setIcon(one.el.querySelector(".action-collapse"), vertical ? "collapseVertical" : "collapse");
    setIcon(one.el.querySelector(".action-expand"), vertical ? "expandVertical" : "expand");
  }
  // 4. Wide enough to wear its own buttons? An open window's bar lies across
  //    the top whatever the tree would prefer -- only a collapsed one ever
  //    turns on its side -- so this is the window's own width, not the room
  //    `actual` was decided from.
  fitBarsTools(frames);
  // 4b. A collapsed bar lying flat in a column narrower than it wants: the
  //     ways it opens into what is beside it (and its sash buttons) go first,
  //     so that the handle, the item's icon, expand and the menu still fit.
  fitCollapsedBars(frames);
  // 5. The titles, last, in what room the buttons left.
  placeTitles(frames);
}

const TIGHT_ICON = 24; // px: the item's icon with a little room round it

function fitCollapsedBars(frames) {
  const bars = [];
  for (const { el, collapsed } of frames) {
    el.classList.remove("is-bar-tight");
    if (!collapsed || !el.classList.contains("is-horizontal")) continue;
    const bar = el.querySelector(":scope > .mu-titlebar");
    if (bar) bars.push({ el, bar, start: bar.querySelector(":scope > .mu-drag-handle"), end: bar.querySelector(":scope > .mu-title-actions") });
  }
  const tight = bars.filter((one) => {
    if (!one.end || !one.end.offsetWidth) return false;
    const lo = one.start && one.start.offsetWidth ? one.start.getBoundingClientRect().right : one.bar.getBoundingClientRect().left;
    return one.end.getBoundingClientRect().left - lo < TIGHT_ICON + 2 * TITLE_GAP || one.bar.scrollWidth > one.bar.clientWidth + 1;
  });
  tight.forEach((one) => one.el.classList.add("is-bar-tight"));
}

// What an open bar gives up when it is short of room, in the order a card's
// header does: first its buttons, folded into the one that opens them
// (is-tools-folded), and only then its title -- the path down to the
// current item's icon (is-narrow). Measured, not by a fixed width: a bar
// with a short title keeps its buttons longer than one with a long path.
//
// Every bar at once: all are put back to start from, then all measured, then
// the ones that do not fit are folded, and those measured again.
function fitBarsTools(frames) {
  const bars = [];
  for (const { el, collapsed } of frames) {
    el.classList.remove("is-tools-folded", "is-narrow");
    if (collapsed) continue;
    const bar = el.querySelector(":scope > .mu-titlebar");
    const title = bar && bar.querySelector(":scope > .mu-window-title");
    if (!title) continue;
    // The title at its own width, whatever it was allowed before.
    title.style.maxWidth = "none";
    bars.push({ el, bar, title, start: bar.querySelector(":scope > .mu-drag-handle"), end: bar.querySelector(":scope > .mu-title-actions") });
  }
  const measure = (one) => {
    const box = one.bar.getBoundingClientRect();
    if (!box.width) return null;
    const lo = (one.start && one.start.offsetWidth ? one.start.getBoundingClientRect().right - box.left : 0) + TITLE_GAP;
    const hi = (one.end && one.end.offsetWidth ? one.end.getBoundingClientRect().left - box.left : box.width) - TITLE_GAP;
    return { wanted: one.title.getBoundingClientRect().width, room: hi - lo };
  };
  const tight = bars.filter((one) => {
    const m = measure(one);
    return m && m.wanted > m.room;
  });
  tight.forEach((one) => one.el.classList.add("is-tools-folded"));
  // Each bar is measured on its own, so all are read before any is changed:
  // a change between two reads would lay the page out again for each.
  const narrow = tight.filter((one) => {
    const m = measure(one);
    return m && m.wanted > m.room;
  });
  narrow.forEach((one) => one.el.classList.add("is-narrow"));
  bars.forEach((one) => {
    one.title.style.maxWidth = "";
  });
}

function placeTitle(el) {
  placeTitles([{ el, collapsed: el.classList.contains("is-collapsed") }]);
}

// Every title at once: put back to their own widths, measured together, and
// only then placed.
function placeTitles(frames) {
  const titles = [];
  for (const { el } of frames) {
    const bar = el.querySelector(":scope > .mu-titlebar");
    const title = bar && bar.querySelector(":scope > .mu-window-title");
    if (!title) continue;
    title.style.left = "";
    title.style.transform = "";
    title.style.maxWidth = "";
    // A bar on its side centres its icon by its own rule; one lying flat is
    // placed like an open bar's title, in the room between handle and buttons.
    if (el.classList.contains("is-collapsed") && !el.classList.contains("is-horizontal")) continue;
    titles.push({ bar, title, start: bar.querySelector(":scope > .mu-drag-handle"), end: bar.querySelector(":scope > .mu-title-actions") });
  }
  // The room each has, read in one go.
  for (const one of titles) {
    const box = bar_box(one.bar);
    one.box = box;
    if (!box.width) continue;
    const lo = (one.start && one.start.offsetWidth ? one.start.getBoundingClientRect().right - box.left : 0) + TITLE_GAP;
    const hi = (one.end && one.end.offsetWidth ? one.end.getBoundingClientRect().left - box.left : box.width) - TITLE_GAP;
    one.lo = lo;
    one.hi = hi;
    one.room = Math.max(0, hi - lo);
  }
  const live = titles.filter((one) => one.box.width);
  for (const one of live) {
    one.title.style.maxWidth = `${one.room}px`;
    one.title.style.transform = "none";
  }
  // Their widths with that room, read in one go.
  for (const one of live) one.width = one.title.getBoundingClientRect().width;
  for (const one of live) {
    const left = Math.max(one.lo, Math.min((one.box.width - one.width) / 2, one.hi - one.width));
    one.title.style.left = `${left}px`;
  }
}

function bar_box(bar) {
  return bar.getBoundingClientRect();
}

// Drawing a change of one window's path in place, when the rest of the
// layout is as it was drawn; otherwise the whole layout (frames).
function drawPathChange(windowId, before) {
  const node = presentNode(windowId);
  const el = windowEl(windowId);
  if (!node || node.type !== "leaf" || !el || placing || pendingMove || dragSourceId || resizing) return drawLayoutChange();
  // Settling the tree is the layout's, but stays here, after the checks
  // above, as before (render settles after ending a placement).
  settle();
  // The layout as it was drawn, with only this window's path changed.
  const was = `L${node.id}:${before.join(">")}:${node.app || ""}`;
  const now = presentShape(node);
  if (!renderedShape.includes(was) || presentShape() !== renderedShape.replace(was, now)) return drawLayoutChange();
  const body = el.querySelector(':scope > [data-role="body"]');
  const title = el.querySelector(":scope > .mu-titlebar .mu-window-title");
  if (!body || !title) return drawLayoutChange();
  framesHooks.unmount(windowId);
  title.replaceChildren(buildBreadcrumbs(node));
  framesHooks.mount(windowId, body);
  renderedShape = presentShape();
  restoreFocus();
  fitBars();
  framesHooks.refresh();
  framesHooks.layoutMoved(null, true);
}

// Drawing a change of the layout: in place when asked and possible, else
// the whole of it (frames).
function drawLayoutChange(options = { keep: true }) {
  if (options.inPlace && patchLayout()) {
    fitBars();
    framesHooks.refresh();
    // What reads the layout is told it moved; sizes changed, so the rows of
    // property tables fit again.
    framesHooks.layoutMoved();
    scheduleFitPropRows();
  } else {
    render(options);
  }
}

// frames: draw what changed.

// `keep`: the layout changed and the windows' contents did not -- a window
// folded or opened, a sash moved on. Each window that is still there with the
// same item keeps the body it has, moved into its new frame instead of being
// torn down and built again; only what reads the layout is drawn again.
// `quiet` is for a change of shape that moves nothing the windows can see (the
// frames of a seam about to be dragged): the bodies are kept and not asked
// whether the layout they read has changed.
function render({ keep = false, quiet = false } = {}) {
  placing = null;
  dragSourceId = null;
  dragWindowId = null;
  pendingMove = null;
  openedGroups.clear();
  guidePredicate = null;
  windowModes.clear();
  settle();
  // The whole layout is rebuilt here, so every mounted item leaves the DOM
  // and has to be told (mount), or is held aside to move into its new frame.
  const kept = framesHooks.detach(keep);
  // Sizes before, so a window put in beside others can fold what it squeezed.
  const before = frameRects();
  stage.replaceChildren();
  splitCtx.clear();
  const shown = presentStage();
  if (shown) stage.append(buildNode(shown.id));
  // What every body is drawn from -- the links between items, and which
  // window is active -- is settled before they are drawn, so that each is
  // drawn once instead of once as it is mounted and again when everything is
  // in place.
  settleLinks();
  restoreFocus();
  // By the body rather than by the frame: a group is a frame with no body
  // of its own, and the windows inside it are found the same way as any.
  const { arrived, left, reused } = framesHooks.attach(stage, kept);
  fitBars();
  // A window that was not there before took its room from others.
  const added = Array.from(stage.querySelectorAll(".mu-window:not(.is-root)")).some((el) => before.size && !before.has(el.dataset.id));
  if (added) window.setTimeout(() => foldSqueezed(before), 0);

  const count = presentStage()?.windowIds.length || 0;
  stage.hidden = count === 0;
  emptyState.hidden = count > 0;
  addRoomButton();
  framesHooks.refresh();
  renderedShape = presentShape();
  // A window coming or going changes which apps are on screen, which a
  // folding does not.
  if (reused.size && !quiet) framesHooks.settle(reused, arrived > 0 || left > 0);
}

// Everything on the stage folded leaves room nothing uses: the same add button the empty stage
// has goes there, and puts a window in that room.
function addRoomButton() {
  const shown = presentStage();
  const root = shown && presentNode(shown.id);
  const body = stage.querySelector(":scope > .mu-window.is-root > .mu-group-body");
  if (!body || !root || !root.children || !root.children[0] || !allCollapsed(root.children[0])) return;
  const room = document.createElement("div");
  room.className = "empty-state mu-stage-room";
  const add = document.createElement("button");
  add.type = "button";
  add.className = "btn";
  add.textContent = document.getElementById("add-btn")?.textContent || "+";
  add.addEventListener("click", () => addToRoom());
  room.append(add);
  // Bars lying across take the top and the room is below them; bars standing as columns, beside them.
  const across = !body.querySelector(".mu-window.is-collapsed.is-vertical");
  body.classList.add("has-room");
  body.classList.toggle("is-room-below", across);
  body.append(room);
}

// The colour an app has chosen for its windows, or "": the type setting
// of the item in the window or of any item that owns it -- so an app's
// preview and the editors it owns all wear the app's colour, and nothing
// below the app has to know it has one. A window's settings wear the
// colour of what they set up, so a colour chosen there shows where it is
// chosen.
function tintOf(item, windowId = null) {
  return presentTint(item, windowId);
}

// Worn as the window's own accent, so everything inside that already asks
// for the accent -- a primary button, a focused field, the title bar --
// takes the app's colour without being told.
function applyTint(windowId, item) {
  const el = windowEl(windowId);
  if (!el) return;
  const tint = tintOf(item, windowId);
  // Said as a class as well, for the bar: the accent alone cannot tell a
  // window that chose a colour from one wearing the theme's.
  el.classList.toggle("has-tint", Boolean(tint));
  if (tint) {
    if (el.style.getPropertyValue("--accent") !== tint) el.style.setProperty("--accent", tint);
  } else if (el.style.getPropertyValue("--accent")) {
    el.style.removeProperty("--accent");
  }
}

// An app's frame wears the app's colour as well: its bar is the app's name,
// and a frame in one colour around windows in another said two things.
// The app a frame is, when it was never made one: a group put together by
// hand has no app of its own, but if every window in it is a window of one
// app, that is what it is -- its colour is that app's, and its settings are
// that app's. Null for a mix, or windows that belong to no app.

function windowEl(id) {
  return stage.querySelector(`.mu-window[data-id="${CSS.escape(id)}"]`);
}

// An item's own message, shown in that item's own window and gone a few
// seconds later. Transient by design -- it is not part of the item's state
// and is never saved -- which is why it is written to the DOM and nowhere
// else. A render rebuilds the windows and clears them, and that is fine:
// nothing that matters is ever only a notice.

// What a window is in the middle of, as the window facts say it. It changes
// at every pointer move over a guide while something is dragged, and drawing
// an item's whole body for each was the lag: only a window that reads the
// layout can show it, and only when it is a different mode than it was.
function setWindowMode(id, mode) {
  if (windowModes.get(id) === mode) return;
  windowModes.set(id, mode);
  framesHooks.windowChanged(id);
}

// ---- guide visibility -------------------------------------------------
// An expanded group is full of windows offering guides of their own, and
// its own guides would lie over every one of them -- so it offers them only
// when it was asked for them (its way inside, when something is on its way
// in), where nothing else is competing for the same square of screen. Collapsed, it has no inside
// to cover, and it offers them like any other bar.
//
// So while a window is on its way somewhere -- dragged or placed -- an
// expanded group offers its guides along its own title bar instead, laid
// out the way a collapsed bar's are. The inside stays its windows'; the
// bar is the group's, and dropping there means beside the whole group,
// into it, or in its place. It is also the one way for a window inside a
// group to get out of it: its own group's bar is a target like any other.
//
// That changed (2026-10): dropping on the group itself -- beside it, into
// it, in its place -- is what is wanted far more often than reaching a
// window inside it, and a title bar is a narrow place to aim for. So an
// expanded group now offers its guides over the whole of itself, the way
// any window does, and the windows inside offer none. In the middle, next
// to the usual two, is one more guide: open the group. Pressed (in place
// mode) or dropped on (while dragging), the group's guides go and its
// windows' guides come, and the same again for a group inside it.
function showGuides(predicate) {
  guidePredicate = predicate;
  paintGuides();
}

// Below either of these (px) a window's guides queue up. Only a window really
// too small for them: a roomy tall one keeps the four sides and the middle.
const SLIM_GUIDES = { width: 200, height: 160 };

function paintGuides() {
  if (!guidePredicate) return;
  // A window being moved from inside a group starts there: the group it is
  // in (and any around that) is open from the first, its windows offering
  // their guides, and the group's own guides go along its title bar -- the
  // way out of it.
  const source = dragWindowId || dragSourceId || pendingMove;
  const home = new Set();
  for (let up = source && windowEl(source) && windowEl(source).parentElement.closest(".mu-window.is-group"); up; up = up.parentElement && up.parentElement.closest(".mu-window.is-group")) {
    if (!up.classList.contains("is-root") && !up.classList.contains("is-bay")) home.add(up.dataset.id);
  }
  const opened = (group) =>
    group.classList.contains("is-root") || group.classList.contains("is-bay") || openedGroups.has(group.dataset.id) || home.has(group.dataset.id);
  stage.querySelectorAll(".mu-window").forEach((el) => {
    const id = el.dataset.id;
    const guides = el.querySelector(":scope > .mu-guides");
    const group = el.classList.contains("is-group") && !el.classList.contains("is-collapsed") && !el.classList.contains("is-root");
    // Reachable: every expanded group around it has been opened.
    let reachable = true;
    for (let up = el.parentElement && el.parentElement.closest(".mu-window.is-group"); up; up = up.parentElement && up.parentElement.closest(".mu-window.is-group")) {
      if (!up.classList.contains("is-collapsed") && !opened(up)) {
        reachable = false;
        break;
      }
    }
    // `:scope >` throughout: a group holds whole windows, so an unscoped
    // query for anything below the title bar would find one of theirs.
    // The root is the stage: there is no beside it and nothing to swap it
    // with, so it never offers a guide at all.
    const homeBar = group && home.has(id) && !openedGroups.has(id);
    const moves = reachable && guidePredicate(id) && !el.classList.contains("is-root") && (!(group && opened(el)) || homeBar);
    // A window that takes a link from what is on its way (showLinkGuides put those guides in with
    // the others) offers them wherever it is reached, even where it offers no place to go.
    const linksOnly = !moves && reachable && Boolean(guides.querySelector(":scope > .guide-link"));
    const shown = moves || linksOnly;
    guides.hidden = !shown;
    el.classList.toggle("has-only-link-guides", linksOnly);
    el.classList.toggle("has-bar-guides", homeBar && moves);
    // A window too slim for four sides and a middle: its guides queue up the
    // way a folded bar's do, down a tall one and across a wide one.
    const box = shown && !homeBar && !el.classList.contains("is-collapsed") ? el.getBoundingClientRect() : null;
    const slim = Boolean(box && (box.width < SLIM_GUIDES.width || box.height < SLIM_GUIDES.height));
    el.classList.toggle("has-queued-guides", slim);
    el.classList.toggle("is-guides-tall", slim && box.height >= box.width);
    // The way inside: for a group, when what is on its way could go there.
    el.classList.toggle("has-inside", group && shown && !homeBar);
  });
}

function openGroupGuides(id) {
  openedGroups.add(id);
  paintGuides();
}

// The window that was dropped on a group's way inside, still waiting for
// where it goes. Escape, or a click on no guide, puts it back.
function startPendingMove(source) {
  pendingMove = source;
  const el = windowEl(source);
  if (el) el.classList.add("is-drag-source");
  setWindowMode(source, presentWindowMode("pending"));
}

function exitPendingMove() {
  if (!pendingMove) return false;
  const source = pendingMove;
  pendingMove = null;
  hideLinkGuides();
  const el = windowEl(source);
  if (el) el.classList.remove("is-drag-source");
  setWindowMode(source, presentWindowMode("idle"));
  hideGuides();
  return true;
}

function hideGuides() {
  guidePredicate = null;
  openedGroups.clear();
  stage.querySelectorAll(".mu-guides").forEach((g) => {
    g.hidden = true;
  });
  stage.querySelectorAll(".mu-window.has-bar-guides").forEach((el) => el.classList.remove("has-bar-guides"));
  stage.querySelectorAll(".mu-window.has-queued-guides").forEach((el) => el.classList.remove("has-queued-guides", "is-guides-tall"));
  stage.querySelectorAll(".mu-window.has-only-link-guides").forEach((el) => el.classList.remove("has-only-link-guides"));
  stage.querySelectorAll(".mu-guide.is-over").forEach((g) => g.classList.remove("is-over"));
}

// Placement: every window offers its guides, and the one clicked says where
// the new window goes. Nothing is marked as the target -- they all are.
// What is being placed is a content spec, not a type: one name is one
// window and anything with an arrangement to it is a group (see
// contentNode). The old one-type call reads unchanged.
//
// The spec is checked here rather than when a guide is clicked, so a bad
// one is an error where it was asked for instead of a mode that turns out
// to do nothing.
function enterPlaceMode(spec) {
  placing = preparePlacement("content", spec);
  showGuides(() => true);
  stage.querySelectorAll(".mu-window").forEach((el) => el.classList.add("is-place-mode"));
  (presentStage()?.windowIds || []).forEach((id) => setWindowMode(id, presentWindowMode("place")));
  return true;
}

// Same guides, for a node made when one is clicked (`make`, null for
// nothing after all). Never inside a bay: a bay does not hold another.
function enterPlaceNode(action, where = (wid) => !presentWindowBay(wid).frameId) {
  placing = action;
  showGuides(where);
  stage.querySelectorAll(".mu-window").forEach((el) => el.classList.add("is-place-mode"));
  (presentStage()?.windowIds || []).forEach((id) => setWindowMode(id, presentWindowMode("place")));
  return true;
}

function exitPlaceMode() {
  if (!placing) return false;
  placing = null;
  hideGuides();
  stage.querySelectorAll(".mu-window").forEach((el) => el.classList.remove("is-place-mode"));
  (presentStage()?.windowIds || []).forEach((id) => setWindowMode(id, presentWindowMode("idle")));
  return true;
}




// How many bar motions are playing: the stage stops clipping bars while
// any is, and starts again only when the last has ended -- not when the
// first of two quick folds does, which cut the second off half way.
let barMotions = 0;

function frameRects() {
  const rects = new Map();
  stage.querySelectorAll(".mu-window:not(.is-root)").forEach((el) => {
    const bar = el.querySelector(":scope > .mu-titlebar");
    if (!el.getClientRects().length) return;
    rects.set(el.dataset.id, {
      frame: el.getBoundingClientRect(),
      bar: bar && bar.getClientRects().length ? bar.getBoundingClientRect() : null,
    });
  });
  return rects;
}

// Animations made over a layout that was rebuilt a moment ago: held at
// their first frame until the page has drawn it, then played. Started at
// once, their clock ran through the heavy frames the rebuild costs (laying
// out, painting and mounting every window anew), and they showed up part
// way through -- the jump the longer the rebuild took. `done` runs once
// they are over. A page that draws no frames (hidden) never gets to play
// them: they are finished on the spot instead.
function playSettled(anims, done) {
  anims.forEach((one) => one.pause());
  let started = false;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    done();
  };
  const finishAll = () =>
    anims.forEach((one) => {
      try {
        one.finish();
      } catch {
        /* gone with the layout it was over */
      }
    });
  const start = () => {
    if (started) return;
    started = true;
    anims.forEach((one) => one.play());
    Promise.allSettled(anims.map((one) => one.finished)).then(end);
    // By the clock as well, should a frame never come to end them.
    setTimeout(() => {
      finishAll();
      end();
    }, motionMs() + 150);
  };
  // Two frames: the first draws the rebuilt layout (and whatever it sets
  // off -- resize observers, bars fitted), the second is where motion
  // begins.
  requestAnimationFrame(() => requestAnimationFrame(start));
  setTimeout(() => {
    if (started) return;
    started = true;
    finishAll();
    end();
  }, 500);
}

// Run a change that folds or opens windows, with the frames moving.
//
// Each window is laid out where it ends up; what moves is how much of it
// shows. Its clip starts at the rectangle it had and ends at its own box --
// past the box where it was bigger, with its own colour painted out there
// for the while (a spread shadow) -- so neighbours share every moving edge
// and the seam between them travels with it. The bar slides with the
// frame's top-left, its colour stretched along to the frame's sides.
// Opening a window takes room from others; one pushed below the least a
// window may be (leastSize across or down) is folded to its bar instead of
// being left squeezed. Only windows that shrank (or are new), one at a time and measured
// again after each, since every fold gives room back.
// `opened`: the frame the person just opened -- it and what it holds are never folded back for it.
function foldSqueezed(before, opened = null) {
  for (let round = 0; round < 8; round += 1) {
    const squeezed = Array.from(stage.querySelectorAll(".mu-window:not(.is-root):not(.is-group):not(.is-collapsed)")).find((el) => {
      if (!el.getClientRects().length) return false;
      if (opened && (el.dataset.id === opened || el.parentElement?.closest(`[data-id="${opened}"]`))) return false;
      const was = before.get(el.dataset.id);
      const now = el.getBoundingClientRect();
      // One just put in counts too: beside a pinned window it gets only what is left.
      const shrank = (axis) => now[axis] < leastSize(el, axis) - 1 && (!was || now[axis] < was.frame[axis] - 1);
      return shrank("width") || shrank("height");
    });
    if (!squeezed) return;
    const targetId = windowActions(squeezed.dataset.id).collapseTarget(true);
    if (!targetId) return;
    const was = before.get(squeezed.dataset.id);
    const now = squeezed.getBoundingClientRect();
    const axis = now.width < leastSize(squeezed, "width") - 1 && (!was || now.width < was.frame.width - 1) ? "width" : "height";
    const keep = opened ? measureForFold(targetId, opened, axis) : null;
    if (!windowActions(targetId).collapse(true)) return;
    if (keep) windowActions(targetId).setRatios(keep());
  }
}

// A window folded because the one just opened squeezed it: what it gives up goes to the one opened, and
// every other window along that axis keeps its size. Measured before the fold; the returned function
// gives the seams to set once it is folded.
function measureForFold(foldedId, openedId, axis) {
  const foldEl = windowEl(foldedId);
  const takeEl = windowEl(openedId);
  if (!foldEl || !takeEl) return null;
  const dir = axis === "width" ? "row" : "col";
  const sizeOf = (el) => (el ? el.getBoundingClientRect()[axis] : 0);
  const was = sizeOf(foldEl);
  const splits = [];
  const walk = (node) => {
    if (!node) return;
    if (node.type === "split" && node.dir === dir) {
      const ctx = ctxOf(node);
      if (ctx) splits.push({ path: splitPath(node), parts: ctx.childEls.map((el) => ({ size: sizeOf(el), gives: el === foldEl || el.contains(foldEl), takes: el === takeEl || el.contains(takeEl) })) });
    }
    (node.children || []).forEach(walk);
  };
  walk(splitAtPath([]));
  return () => {
    const freed = Math.max(0, was - sizeOf(windowEl(foldedId)));
    return splits.flatMap(({ path, parts }) => {
      const [a, b] = parts.map((part) => part.size - (part.gives ? freed : 0) + (part.takes ? freed : 0));
      return path && a > 0 && b > 0 && parts.some((part) => part.gives || part.takes) ? [{ path, ratio: a / (a + b) }] : [];
    });
  };
}

function withBarMotion(change, opened = null) {
  const before = frameRects();
  if (lessMotion() || !presentStage()) {
    const result = change();
    if (result) foldSqueezed(before, opened);
    return result;
  }
  const result = change();
  if (result) foldSqueezed(before, opened);
  const moving = [];
  const timing = { duration: motionMs(), easing: MOTION_EASE };
  const near = (a, b) => Math.abs(a - b) < 1;
  stage.querySelectorAll(".mu-window:not(.is-root)").forEach((el) => {
    const was = before.get(el.dataset.id);
    if (!was || !el.getClientRects().length) return;
    const now = el.getBoundingClientRect();
    const old = was.frame;
    if (near(old.left, now.left) && near(old.top, now.top) && near(old.right, now.right) && near(old.bottom, now.bottom)) return;
    const top = old.top - now.top;
    const right = now.right - old.right;
    const bottom = now.bottom - old.bottom;
    const left = old.left - now.left;
    el.classList.add("is-moving-frame");
    // Clipped with the window's own corners, so its neighbours keep theirs round while it moves.
    const radius = getComputedStyle(el).borderTopLeftRadius || "0px";
    moving.push(el.animate([{ clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius})` }, { clipPath: `inset(0px 0px 0px 0px round ${radius})` }], timing));
    const bar = el.querySelector(":scope > .mu-titlebar");
    if (!was.bar || !bar || !bar.getClientRects().length) return;
    const barNow = bar.getBoundingClientRect();
    const dx = was.bar.left - barNow.left;
    const dy = was.bar.top - barNow.top;
    if (near(dx, 0) && near(dy, 0)) return;
    moving.push(bar.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], timing));
  });
  if (!moving.length) return result;
  // A bar on its way crosses its window's edge: nothing clips it meanwhile.
  barMotions += 1;
  stage.classList.add("is-bar-motion");
  playSettled(moving, () => {
    barMotions = Math.max(0, barMotions - 1);
    if (barMotions) return;
    stage.classList.remove("is-bar-motion");
    stage.querySelectorAll(".mu-window.is-moving-frame").forEach((one) => one.classList.remove("is-moving-frame"));
  });
  return result;
}





// A bay showing another sash: only the bay is drawn again, not the whole
// layout. Redrawing everything rebuilt every other window too -- pictures
// loaded afresh and flickered, scroll bars came and went while the content
// found its height. The windows leaving slide away as they are (not a
// copy: a canvas copies blank), out of the item bookkeeping at once and
// torn down when they are gone. Anything that is not a plain switch -- a
// gesture in progress, the bay's room changing (folded content) -- falls
// back to drawing everything.
function redrawBay(frame, forward, wasShut) {
  const old = windowEl(frame.id);
  if (!old || placing || pendingMove || dragSourceId || resizing || wasShut !== allCollapsed(frame)) {
    redrawLayout();
    return;
  }
  settle();
  if (presentBay(frame.bay)?.frameId !== frame.id) {
    redrawLayout();
    return;
  }
  const oldBody = old.querySelector(":scope > .mu-group-body");
  const finish = framesHooks.takeOut(old);
  const fresh = buildNode(frame.id, contextFor(frame));
  fresh.style.flex = old.style.flex;
  fresh.style.width = old.style.width;
  fresh.style.height = old.style.height;
  old.replaceWith(fresh);
  // The split the bay stands in keeps its children by element, to size them
  // when a seam is dragged or a neighbour is folded or opened. Left pointing
  // at the frame just replaced, it sized the one that is gone: the seam beside
  // the bay then jumped away from the pointer, and moved twice as far as it.
  const beside = presentParent(frame.id);
  const sideCtx = beside && ctxOf(beside.parent);
  if (sideCtx) {
    const at = sideCtx.childEls.indexOf(old);
    if (at >= 0) sideCtx.childEls[at] = fresh;
  }
  framesHooks.attach(fresh, null);
  restoreFocus();
  fitBars();
  // The windows the sash brought in were drawn as they were mounted; of the
  // others, only what shows the bays and the layout has anything to say.
  renderedShape = presentShape();
  framesHooks.layoutMoved(null, true);
  // The rest of what the switch touches -- the other windows' chrome, the undo step and the save -- once
  // the sash is on screen: drawn before it, they kept it from being seen for a good part of a second.
  framesHooks.holdForPaint(() => {
    framesHooks.refresh();
    keepLayout();
  });
  slideSash(fresh, oldBody, forward, finish);
}

// The sash's windows sliding: the old ones out, the new ones in, along the
// row (sideways) or the column (up and down) the bay stands in. `forward`
// is the way along the sashes.
function slideSash(el, oldBody, forward, finish) {
  const body = el.querySelector(":scope > .mu-group-body");
  if (lessMotion() || !oldBody || !body || !body.getClientRects().length) {
    finish();
    return;
  }
  const how = presentBayAxis(presentNode(el.dataset.id));
  const axis = how.axis === "vertical" ? "Y" : "X";
  // Reversed: forward comes in from the other side.
  if (how.reverse) forward = !forward;
  // Where the old windows are now: part way in, when the last switch is
  // still sliding.
  const from = getComputedStyle(oldBody).transform;
  oldBody.getAnimations().forEach((one) => one.cancel());
  // Only a picture now: nothing in it answers to a window's id or is mounted.
  [oldBody, ...oldBody.querySelectorAll("[data-id], [data-role]")].forEach((one) => {
    one.removeAttribute("data-id");
    one.removeAttribute("data-role");
  });
  oldBody.classList.add("mu-bay-ghost");
  oldBody.setAttribute("aria-hidden", "true");
  oldBody.inert = true;
  el.classList.add("is-sliding");
  el.append(oldBody);
  const out = forward ? -100 : 100;
  const move = (start, to) => [{ transform: `translate${axis}(${start}%)` }, { transform: `translate${axis}(${to}%)` }];
  const leave = move(0, out);
  if (from && from !== "none") leave[0] = { transform: from };
  const duration = motionMs();
  playSettled(
    [
      oldBody.animate(leave, { duration, easing: MOTION_EASE, fill: "forwards" }),
      body.animate(move(-out, 0), { duration, easing: MOTION_EASE }),
    ],
    () => {
      oldBody.remove();
      el.classList.remove("is-sliding");
      finish();
    }
  );
}


function setCollapsed(id, collapsed) {
  const targetId = windowActions(id).collapseTarget(collapsed);
  const target = targetId && presentNode(targetId);
  if (!target) return false;
  return withBarMotion(() => {
    // The room freed by a fold, or taken by an opening, is shared by what is
    // beside it on both sides.
    const sides = restoreSides(target);
    // The size a frame had when it was folded, to give it back when it is
    // opened: the ratios do not remember it, since the seams moved to share
    // what it left, and opening by them would not return what was shared.
    // Nothing remembered (folded by expanding a neighbour, or before a reload): an even share with the
    // two beside it, not the sliver its ratio may hold, which would fold it straight back as squeezed.
    const even = sides ? (sides.sides[0].size + sides.sides[1].size + sides.bar) / 3 : null;
    const remembered = collapsed ? null : (foldedSizes.get(target.id) ?? even);
    if (collapsed && sides) foldedSizes.set(target.id, sides.bar);
    if (!collapsed) foldedSizes.delete(target.id);
    const between = sides ? measureBetween(target, sides) : [];
    if (!windowActions(target.id).collapse(collapsed)) return false;
    if (sides) restoreFromBothSides(target, sides, remembered, between);
    return true;
  }, collapsed ? null : target.id);
}

// What lies on both sides of a bar that is about to open, along the axis of
// the split it is in: for each side its seam, which child of it the bar is,
// and how much room the open frames there have now. null unless there are
// open frames on both sides -- with one side only, there is only one side to
// take from, and opening does just that.
function restoreSides(node) {
  const found = presentParent(node.id);
  const parent = found && found.parent;
  if (!parent || parent.type !== "split") return null;
  const dirs = parent.dir === "row" ? ["left", "right"] : ["up", "down"];
  const prop = parent.dir === "row" ? "width" : "height";
  const sizeOf = (el) => (el ? el.getBoundingClientRect()[prop] : 0);
  const sides = [];
  for (const direction of dirs) {
    const side = neighbourSide(node.id, direction);
    if (!side || allCollapsed(side.beside)) return null;
    // A neighbour held to its size gives and takes nothing.
    if (pinnedSize(side.beside, parent.dir) !== null) return null;
    const ctx = ctxOf(side.split);
    if (!ctx) return null;
    sides.push({ ...side, size: sizeOf(ctx.childEls[1 - side.index]), least: leastSize(ctx.childEls[1 - side.index], prop) });
  }
  return { sides, prop, bar: sizeOf(windowEl(node.id)) };
}

// A bar opens with the room it was given by the ratios, which comes from
// whichever side the split it sits in puts it on: one neighbour gives up
// all of it. Here each gives up half. The seams are moved by what was
// measured: the outer one first, then the one inside it, each time against
// the sizes the last move left.
const foldedSizes = new Map();



// Whether a tree node holds the frame `target` (a tree node), at any depth.
function childHolds(child, target) {
  if (!child) return false;
  if (child === target || (child.id && child.id === target.id)) return true;
  return (child.children || []).some((one) => childHolds(one, target));
}

// The splits between the outer side's seam and the inner one, along the same axis, as they are before
// the bar folds or opens: the part of each not holding the bar keeps its size (with A | B | bar | C | D,
// D does not move while B and C give or take).
function measureBetween(node, { sides, prop }) {
  const sizeOf = el => el ? el.getBoundingClientRect()[prop] : 0;
  const ordered = [...sides].map(side => ({ ...side, path: splitPath(side.split) })).sort((a, b) => (a.path?.length ?? Infinity) - (b.path?.length ?? Infinity));
  const between = [];
  if (ordered.length !== 2) return between;
  let at = ordered[0].split.children[ordered[0].index];
  while (at && at.type === "split" && at !== ordered[1].split) {
    const ctx = ctxOf(at);
    const inside = at.children.findIndex((child) => childHolds(child, node));
    if (inside < 0) break;
    if (ctx && at.dir === ordered[0].split.dir) between.push({ at, path: splitPath(at), other: 1 - inside, size: sizeOf(ctx.childEls[1 - inside]) });
    at = at.children[inside];
  }
  return between;
}

function restoreFromBothSides(node, { sides, prop, bar }, remembered = null, between = []) {
  const sizeOf = el => el ? el.getBoundingClientRect()[prop] : 0;
  const ordered = [...sides].map(side => ({ ...side, path: splitPath(side.split) })).sort((a, b) => (a.path?.length ?? Infinity) - (b.path?.length ?? Infinity));
  const operation = beginBarBalance({ sides: ordered.map(({ path, index, size, least }) => ({ path, index, size, least })), bar, current: sizeOf(windowEl(node.id)), remembered });
  if (!operation) return;
  for (const [index, side] of ordered.entries()) {
    const ctx = ctxOf(side.split);
    if (!ctx) return;
    const result = operation.adjust(index, sizeOf(ctx.childEls[0]) + sizeOf(ctx.childEls[1]));
    if (!result) return;
    if (!result.skipped) applyRatio(ctx.childEls, result.ratio, side.split);
      if (index === 0) for (const one of between) {
      const inner = ctxOf(one.at);
      if (!inner) continue;
      const held = operation.hold(one.path, one.other, one.size, sizeOf(inner.childEls[0]) + sizeOf(inner.childEls[1]));
          if (held && !held.skipped) applyRatio(inner.childEls, held.ratio, one.at);
    }
  }
  operation.finish();
}




// Open a frame and collapse what it is next to in that direction -- the
// open windows it meets, not everything on that side: with A | bar | C | D
// the row's others stay as they are when D goes left. A group goes down as
// one frame, as it does from its own bar.
//
// The room C held has to become D's, and a split keeps its ratio while
// anything beside it is open (collapsing C alone only hands its room to
// the rest of that side), so the seam is moved by what the folded frames
// gave up: each one's size less a bar's, the least of them where several
// stand across the edge. Where nothing is left open beside, the ratio is
// not used and D takes the rest on its own.
function expandToward(id, direction) {
  const action = directionalExpand(id);
  const plan = action.plan(direction);
  const side = plan && neighbourSide(id, direction);
  if (!side) return false;
  const { split, index } = side;
  const prop = plan.axis === "row" ? "width" : "height";
  const sizeOf = el => el ? el.getBoundingClientRect()[prop] : 0;
  const ctx = ctxOf(split);
  const bar = sizeOf(windowEl(id));
  const gain = Math.max(0, Math.min(...plan.targetIds.map(target => sizeOf(windowEl(target)) - bar)));
  const total = ctx ? sizeOf(ctx.childEls[0]) + sizeOf(ctx.childEls[1]) : 0;
  const besideSize = ctx ? sizeOf(ctx.childEls[1 - index]) : 0;
  // Every split beside along this axis, as it is now: the part holding a folded frame gives up what that
  // frame gives up, the other part keeps its size.
  const targets = plan.targetIds.map((target) => windowEl(target)).filter(Boolean);
  const giving = (el) => targets.filter((one) => el === one || el.contains(one)).reduce((sum, one) => sum + Math.max(0, sizeOf(one) - bar), 0);
  const inner = [];
  const walk = (node) => {
    if (!node || node.type !== "split") return;
    const own = node.dir === plan.axis && ctxOf(node);
    if (own) {
      const [a, b] = own.childEls.map((el) => sizeOf(el) - giving(el) + (opening && (el === opening || el.contains(opening)) ? gain : 0));
      if (a > 0 && b > 0) inner.push({ node, ratio: a / (a + b) });
    }
    node.children.forEach(walk);
  };
  // The side opening keeps its other windows too: only the one opening takes the gain.
  const opening = windowEl(id);
  walk(side.beside);
  walk(split.children[index]);
  return withBarMotion(() => action.apply(direction, plan, { gain, total, besideSize, inner }));
}

// ---- seams -----------------------------------------------------------
// A split's seam is one line, but it may border several windows on each
// side, and dragging it moves all of them: the split has a single ratio.
// In a 2x2 that means the vertical seam always moves both rows.
//
// The arrangement you actually want -- top pair moved, bottom pair left
// alone -- is still a tree, just a different one:
//
//   row( col(A,B), col(C,D) )   ->   col( row(A,C), row(B,D) )
//
// Same rectangles, but now the A|C seam is a ratio of its own. So the seam
// is drawn in segments, and grabbing one rewrites the tree so that segment
// is a cut of its own before the drag starts. Where no such rewrite exists
// -- two windows on the left, one on the right, where moving half the seam
// would make an L-shape -- the seam has one segment and behaves as before.

// The seam geometry (CUT_EPS, fullCuts, splitAt, isolateSegment, ...) is shell/seams; render reaches it through interaction (lineThrough, wholeBand, the resize session) and presentation (a split's segments).






// Say which pieces of a drawn seam are drawn.
function markQuietBands(node, segEls) {
  for (const seg of segEls) {
    seg.classList.toggle("is-quiet", !seamBandShown(node, Number(seg.dataset.from), Number(seg.dataset.to)));
  }
}




// ---- resizing --------------------------------------------------------
// A split's measurements for the length of a drag: how long it is, how much
// of that the seam takes, and what is left for the two children to divide.
// The ratio divides `inner`, so the middle of the seam sits at
// inner * ratio + seam / 2 -- which is what these two convert between.
function seamGeometry(ctx, segEl) {
  const horizontal = ctx.node.dir === "row";
  const rect = ctx.splitEl.getBoundingClientRect();
  const seamBox = segEl.parentElement.getBoundingClientRect();
  const size = horizontal ? rect.width : rect.height;
  const seam = horizontal ? seamBox.width : seamBox.height;
  return { horizontal, rect, size, seam, inner: Math.max(1, size - seam) };
}


// Every seam elsewhere in the layout that runs the same way as this one, as
// a fraction of the split being dragged. Lining a seam up with one of these
// is what turns a ragged layout into a grid -- and it is what makes the seam
// across them splittable, since a shared cut is exactly what seamSegments()
// looks for.
//
// Seams inside the split being dragged are left out: they move with it, so
// there would be nothing to line up against. Everything outside it stays
// where it is for the length of the drag, so this is measured once.
function alignmentTargets(ctx, geom, toRatio) {
  const selector = geom.horizontal
    ? ".mu-split.dir-row > .mu-resizer"
    : ".mu-split.dir-col > .mu-resizer";
  const origin = geom.horizontal ? geom.rect.left : geom.rect.top;
  const targets = [];
  stage.querySelectorAll(selector).forEach((el) => {
    if (ctx.splitEl.contains(el)) return;
    const box = el.getBoundingClientRect();
    // Seam centre to seam centre: a neighbour's seam may be a different
    // thickness (a plugin's skin), and the middle is what lines up.
    const centre = geom.horizontal ? box.left + box.width / 2 : box.top + box.height / 2;
    const ratio = toRatio(centre - origin, geom);
    if (ratio <= 0.001 || ratio >= 0.999) return;
    // Seams a few pixels apart -- two columns' seams that nearly meet --
    // are one place to line up with, and one guide.
    if (targets.some((target) => Math.abs(target.ratio - ratio) * geom.inner < SNAP_DISTANCE / 2)) return;
    targets.push({ ratio, align: true });
  });
  return targets;
}


// The seams to line up with, drawn like the percentage guides but dotted,
// and thrown away when the drag ends.
function addAlignGuides(overlay, targets, horizontal) {
  targets.forEach((target) => {
    const guide = document.createElement("div");
    guide.className = "mu-rguide is-align";
    guide.dataset.ratio = String(target.ratio);
    guide.style[horizontal ? "left" : "top"] = `${target.ratio * 100}%`;
    guide.textContent = `${Math.round(target.ratio * 100)}%`;
    overlay.append(guide);
  });
}

function paintResize(overlay, node, ratio, snapped) {
  const horizontal = node.dir === "row";
  const axis = horizontal ? "left" : "top";
  const pct = `${ratio * 100}%`;

  overlay.querySelectorAll(".mu-rguide").forEach((guide) => {
    // By position rather than by identity: an alignment guide's ratio is
    // whatever the measurement made it, never a round number.
    guide.classList.toggle(
      "is-snapped",
      snapped !== null && !snapped.align && Number(guide.dataset.ratio) === snapped.ratio
    );
  });
  overlay.querySelector(".mu-rlive").style[axis] = pct;

  const label = overlay.querySelector(".mu-rlabel");
  label.style[axis] = pct;
  label.style[horizontal ? "top" : "left"] = "50%";
  label.textContent = `${Math.round(ratio * 100)}% / ${Math.round((1 - ratio) * 100)}%`;
}

// Flex sizing for a split's two children. A collapsed one is sized by its
// content (`flex: 0 0 auto`), which is what makes the other one take the
// rest without the ratio having to know anything about it.
function applyRatio(childEls, ratio, node) {
  const shut = childEls.map((_, i) => (node ? allCollapsed(node.children[i]) : false));
  // Whatever a hold set last time is let go of first.
  for (const el of childEls) {
    if (el.style.width) el.style.width = "";
    if (el.style.height) el.style.height = "";
  }

  // Nothing collapsed: the ratio divides the space, which is the usual case --
  // unless one side is held to its size (a pinned frame), which keeps it and
  // leaves the rest to the other.
  if (!shut.some(Boolean)) {
    const held = node ? node.children.map((child) => pinnedSize(child, node.dir)) : [null, null];
    // Either side held, or both: each held side keeps its size, and what is
    // left goes to the one that is not. Both held used to fall through to the
    // ratio, which gave a pinned frame a share of the room again -- the one
    // beside it resized when a second was pinned.
    if (held[0] !== null || held[1] !== null) {
      childEls.forEach((el, i) => {
        // It may still give way when there is not the room (flex-shrink),
        // which is a window that does not fit, not a pin that was let go.
        if (held[i] !== null) holdChild(el, held[i], node.dir);
        else el.style.flex = "1 1 0";
      });
      return;
    }
    childEls.forEach((el, i) => {
      el.style.flex = `${i === 0 ? ratio : 1 - ratio} 1 0`;
    });
    return;
  }

  // Everything collapsed: there is nobody to give the space to, so the bars
  // keep it and share it. Grown from their own size rather than from zero --
  // the split above is sized by its content, and a basis of zero would leave
  // it nothing to measure.
  if (shut.every(Boolean)) {
    childEls.forEach((el) => {
      el.style.flex = "1 1 auto";
    });
    return;
  }

  // One of each: the bar takes the size of its own title bar and the open
  // window takes the rest. It has to be told so with a grow factor of 1 --
  // factors summing to less than one leave the remainder unused rather than
  // handing it over.
  // Held to its size it keeps that (the room it would have taken goes to
  // what is beyond) -- unless there is nothing beyond to take it: a pinned
  // window beside bars only would leave the rest of the frame empty, so it
  // fills it as an unpinned one does.
  const open = shut.indexOf(false);
  const beyond = Boolean(node && contextFor(node.children[open])?.siblingOpen);
  childEls.forEach((el, i) => {
    const held = shut[i] || !node ? null : pinnedSize(node.children[i], node.dir);
    const size = beyond ? held : null;
    if (shut[i]) el.style.flex = "0 0 auto";
    else if (size !== null) holdChild(el, size, node.dir);
    else el.style.flex = "1 1 0";
  });
}




// ---- whole lines --------------------------------------------------------
// A seam is often one piece of a longer straight line: the seams of two
// columns that happen to meet, a seam broken into bands by the cuts across
// it. Coming onto a seam, the pointer has the whole line -- every seam lying
// on it inside the same frame, drawn as one solid divider; moved about on
// the seam by a little, it has just the pair the seam is between; a little
// more, the whole line again. By how far it moves, not where it is: the
// hit area is a few pixels across, too narrow to aim inside.
const LINE_SWITCH = 96; // px of pointer travel on a seam between whole and pair

// The seam's middle, along the axis it divides.
function seamCentre(ctx) {
  const box = ctx.splitEl.querySelector(":scope > .mu-resizer").getBoundingClientRect();
  return ctx.node.dir === "row" ? box.left + box.width / 2 : box.top + box.height / 2;
}

// The whole line a split's seam is part of: the outermost split around it,
// inside the same frame, that the line crosses completely ({node, pos}),
// else the split itself when its seam is in bands ({node, pos: null}), else
// null -- the seam is a line of its own, and the pair is the whole.
function wholeLineOf(ctx) {
  const horizontal = ctx.node.dir === "row";
  const measure = (outer) => {
    const outerCtx = ctxOf(outer);
    if (!outerCtx) return null;
    const rect = outerCtx.splitEl.getBoundingClientRect();
    return { start: horizontal ? rect.left : rect.top, size: horizontal ? rect.width : rect.height };
  };
  return lineThrough(ctx.node, seamCentre(ctx), measure, ctx.segEls.length);
}

// The seam bands lying on a whole line, to light up together.
function wholeLineSegs(ctx, whole) {
  if (whole.pos === null) return [...ctx.segEls];
  const outerCtx = ctxOf(whole.node);
  if (!outerCtx) return [...ctx.segEls];
  const horizontal = ctx.node.dir === "row";
  const line = seamCentre(ctx);
  const selector = horizontal ? ".mu-split.dir-row > .mu-resizer" : ".mu-split.dir-col > .mu-resizer";
  const segs = [];
  outerCtx.splitEl.querySelectorAll(selector).forEach((resizer) => {
    // Not past a frame: a group inside is a layout of its own.
    const frame = resizer.closest(".mu-window.is-group");
    if (frame && outerCtx.splitEl.contains(frame)) return;
    const box = resizer.getBoundingClientRect();
    const centre = horizontal ? box.left + box.width / 2 : box.top + box.height / 2;
    if (Math.abs(centre - line) <= 4) segs.push(...resizer.querySelectorAll(":scope > .mu-seg"));
  });
  return segs;
}

// The pointer on a seam: which seam, whether it has the whole line, and
// how far it has moved since that last changed.
let onSeam = null; // { resizer, whole, travel, x, y }

// Which the pointer has: the whole line or the pair.
function wantsWhole(resizer) {
  return Boolean(onSeam && onSeam.resizer === resizer && onSeam.whole);
}

// The whole line, lit as one solid divider over the bands it is made of
// -- they leave gaps where other seams cross it.
let litLine = null;

function lightLine(segs) {
  if (!segs.length) {
    if (litLine) litLine.remove();
    litLine = null;
    return;
  }
  const boxes = segs.map((seg) => seg.getBoundingClientRect());
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const right = Math.max(...boxes.map((box) => box.right));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  if (!litLine) {
    litLine = document.createElement("div");
    litLine.className = "mu-seam-line";
    document.body.append(litLine);
  }
  Object.assign(litLine.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
}

// Drag the whole line: a split's own seam in bands is dragged as it is;
// a line across an outer split becomes that split's one seam first -- the
// outer split cut along the line (see splitAt), the reverse of isolating a
// band -- and is then dragged.
function startWholeDrag(ctx, whole, event) {
  if (whole.pos === null) {
    beginResize(ctx, ctx.segEls[0], event, false);
    ctx.segEls.forEach((seg) => seg.classList.add("is-resizing"));
    return;
  }
  const path = splitPath(whole.node);
  const target = path && rewriteSeam({ path, mode: "line", direction: ctx.node.dir, position: whole.pos });
  if (!target) return;
  render({ keep: true, quiet: true });
  const fresh = ctxOf(splitAtPath(target));
  if (!fresh) return;
  // Cut along the line, the far pieces of the row came with it: keep them
  // where they are, and move only what lies on either side of the line.
  beginPairResize(fresh, fresh.segEls[0], event, false);
  const dragged = resizing && ctxOf(resizing.node);
  (dragged || fresh).segEls.forEach((seg) => seg.classList.add("is-resizing"));
}

function wireResizer(resizer, ctx) {
  // Coming on, the whole line (when there is one longer than the pair);
  // every LINE_SWITCH px of travel on the seam, the other one.
  const show = () => {
    const whole = wantsWhole(resizer) ? wholeLineOf(ctx) : null;
    resizer.classList.toggle("is-whole", Boolean(whole));
    lightLine(whole ? wholeLineSegs(ctx, whole) : []);
  };
  resizer.addEventListener("pointermove", (event) => {
    if (resizing || resizer.classList.contains("is-relay") || resizer.classList.contains("is-inert")) return;
    if (!onSeam || onSeam.resizer !== resizer) {
      onSeam = { resizer, whole: Boolean(wholeLineOf(ctx)), travel: 0, x: event.clientX, y: event.clientY };
    } else {
      onSeam.travel += Math.hypot(event.clientX - onSeam.x, event.clientY - onSeam.y);
      onSeam.x = event.clientX;
      onSeam.y = event.clientY;
      if (onSeam.travel >= LINE_SWITCH) {
        onSeam.travel = 0;
        onSeam.whole = !onSeam.whole && Boolean(wholeLineOf(ctx));
      }
    }
    show();
  });
  resizer.addEventListener("pointerleave", () => {
    if (resizing) return;
    if (onSeam && onSeam.resizer === resizer) onSeam = null;
    resizer.classList.remove("is-whole");
    lightLine([]);
  });
  resizer.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (!event.target.closest(".mu-seg")) return;
    event.preventDefault();
    lightLine([]);
    // A seam beside a bar is taken hold of like any other: it moves the two
    // open windows it divides, across the bars between (see the measured seam operation).
    const whole = wantsWhole(resizer) ? wholeLineOf(ctx) : null;
    onSeam = null;
    if (whole) {
      startWholeDrag(ctx, whole, event);
      return;
    }
    startSeamDrag(ctx, event.target.closest(".mu-seg"), event, false);
  });
}

// Measure the pieces named by interaction; the operation owns the tree rewrite.
function measureSeamPieces(paths, direction) {
  const sizes = [];
  for (const path of paths) {
    const node = splitAtPath(path);
    const el = node?.type === "split" ? ctxOf(node)?.splitEl : windowEl(node?.id);
    if (!el || !el.getClientRects().length) return null;
    const box = el.getBoundingClientRect();
    sizes.push(direction === "row" ? box.width : box.height);
  }
  return sizes;
}

function beginPairResize(ctx, segEl, event, relayed) {
  const path = splitPath(ctx.node);
  const action = !relayed && path ? prepareMeasuredSeam(path) : null;
  const apply = (mode, plan) => {
    if (!plan || plan.refuse) return null;
    const sizes = measureSeamPieces(plan.paths, action.direction);
    if (!sizes) return null;
    const resizer = ctx.splitEl.querySelector(":scope > .mu-resizer");
    const seam = resizer ? resizer.getBoundingClientRect()[action.direction === "row" ? "width" : "height"] : 0;
    return action.apply(mode, sizes, seam);
  };
  if (action?.across?.refuse) return;
  const across = action && apply("across", action.across);
  if (across) {
    render({ keep: true, quiet: true });
    const fresh = ctxOf(splitAtPath(across));
    if (fresh) beginResize(fresh, fresh.segEls[0], event, false);
    return;
  }
  const pair = action && apply("pair", action.pair);
  if (!pair) {
    beginResize(ctx, segEl, event, relayed);
    return;
  }
  render({ keep: true, quiet: true });
  const fresh = ctxOf(splitAtPath(pair));
  if (fresh) beginResize(fresh, fresh.segEls[0], event, relayed);
}

function startSeamDrag(ctx, segEl, event, relayed) {
  {

    const from = Number(segEl.dataset.from);
    const to = Number(segEl.dataset.to);
    if (wholeBand(from, to)) {
      beginPairResize(ctx, segEl, event, relayed);
      return;
    }

    // Part of a seam: rewrite the tree so this band is a cut of its own,
    // then drag that. The layout looks identical either side of this, so
    // there is nothing to see -- but the tree really has changed shape,
    // which is why it happens before the first move rather than after.
    const path = splitPath(ctx.node);
    const target = path && rewriteSeam({ path, mode: "band", from, to });
    if (!target) return;
    render({ keep: true, quiet: true });
    const fresh = ctxOf(splitAtPath(target));
    if (fresh) beginPairResize(fresh, fresh.segEls[0], event, relayed);
  }
}

// How long moving a seam may take, laid out, before the windows stop
// following it and only its line does. A few windows follow at any speed;
// with dozens each step is a layout of all of them, and the seam lags behind
// the hand.
const LIVE_RESIZE_MS = 40;

function beginResize(ctx, segEl, event, relayed = false) {
  const geom = seamGeometry(ctx, segEl);
  if (geom.size <= 0) return;
  // The operation by the split's path; it turns the pointer's place into the ratio.
  const path = splitPath(ctx.node);
  if (!path) return;
  const operation = beginSplitResize(path);
  if (!operation) return;

  // A percentage guide with a seam sitting on top of it is three lines and
  // two labels in the same few pixels, and the percentage is the one you
  // did not ask for -- so it is dropped from the targets and from the
  // overlay for the length of the drag.
  const aligned = alignmentTargets(ctx, geom, operation.ratioAt);
  const eclipsed = (ratio) =>
    aligned.some((target) => Math.abs(target.ratio - ratio) * geom.inner <= SNAP_DISTANCE / 2);
  const targets = [
    ...SNAP_RATIOS.filter((ratio) => !eclipsed(ratio)).map((ratio) => ({ ratio, align: false })),
    ...aligned,
  ];
  ctx.overlay.querySelectorAll(".mu-rguide").forEach((guide) => {
    guide.hidden = eclipsed(Number(guide.dataset.ratio));
  });

  resizing = {
    ...ctx,
    operation,
    ...geom,
    segEl,
    targets,
    startRatio: operation.startRatio,
    ratio: operation.startRatio,
    pointerId: event.pointerId,
    // The least each side may be: what the windows on it need.
    least: ctx.childEls.map((el) => leastSize(el, geom.horizontal ? "width" : "height")),
    // And the most each side can use, where its parts say so.
    most: ctx.childEls.map((el) => mostSize(el, geom.horizontal ? "width" : "height")),
    // Relayed from a seam beside a bar: the pointer is not on this seam,
    // so the ratio follows how far it moves rather than where it is.
    from: relayed ? operation.ratioAt(geom.horizontal ? event.clientX - geom.rect.left : event.clientY - geom.rect.top, geom) : null,
  };
  addAlignGuides(ctx.overlay, aligned, geom.horizontal);

  // Captured on the root element rather than on the seam, because the seam
  // may have been replaced a moment ago by the surgery above. A browser is
  // allowed to refuse; the document listeners below still see the drag.
  try {
    document.documentElement.setPointerCapture(event.pointerId);
  } catch {
    /* not capturable -- carry on uncaptured */
  }
  segEl.classList.add("is-resizing");
  lightLine([]);
  ctx.overlay.hidden = false;
  document.body.classList.add(geom.horizontal ? "mu-resizing-row" : "mu-resizing-col");
  presentFrame(ctx.node).windowIds.forEach((id) => setWindowMode(id, presentWindowMode("resizing")));
  paintResize(ctx.overlay, ctx.node, resizing.ratio, null);
}

function finishResize() {
  if (!resizing) return;
  const { segEl, overlay, pointerId, horizontal } = resizing;
  const root = document.documentElement;
  try {
    if (root.hasPointerCapture(pointerId)) root.releasePointerCapture(pointerId);
  } catch {
    /* released already */
  }
  // Every piece that was lit for the drag -- a whole line lights the bands of
  // more than one seam -- not only the one it began on.
  stage.querySelectorAll(".mu-seg.is-resizing").forEach((seg) => seg.classList.remove("is-resizing"));
  segEl.classList.remove("is-resizing");
  lightLine([]);
  overlay.querySelectorAll(".mu-rguide.is-align").forEach((guide) => guide.remove());
  overlay.querySelectorAll(".mu-rguide").forEach((guide) => (guide.hidden = false));
  overlay.hidden = true;
  document.body.classList.remove(horizontal ? "mu-resizing-row" : "mu-resizing-col");
  presentFrame(resizing.node).windowIds.forEach((id) => setWindowMode(id, presentWindowMode("idle")));
  resizing = null;
  // The headers that changed width under it, fitted now, and what reads the
  // layout told.
  if (pendingHeads.size) queueMicrotask(flushFits);
  relayoutSoon(true);
}

// Escape puts the ratio back. The tree keeps whatever shape the surgery
// gave it, which is invisible: it describes the same rectangles.
function cancelResize() {
  if (!resizing) return;
  // The tree was not written while the seam moved: only the windows go back.
  applyRatio(resizing.childEls, resizing.startRatio, resizing.node);
  finishResize();
  relayoutSoon(true);
}

// ---- per-window wiring ------------------------------------------------
function wireWindow(el, id) {
  // Anything that puts the caret or the pointer in this window makes it the
  // active one -- including clicking into one of its editors.
  //
  // Only when it lands in this frame and not in a frame inside it. Groups
  // are frames too, the root among them, and they hear a click in any of
  // their windows first (capture runs outside in): answering it would focus
  // the group -- which means its first window, the top-left one -- a moment
  // before the window actually clicked, and redraw both.
  const ownEvent = (event) => event.target.closest(".mu-window") === el;
  // The bay frame this window is the placeholder of, if it is one: beside
  // it is beside the bay, and closing it is removing the bay.
  const slotBay = () => {
    const where = presentWindowBay(id);
    return where.slot && where.frameId ? { id: where.frameId, bay: where.bayId } : null;
  };
  el.addEventListener("pointerdown", (event) => ownEvent(event) && focusWindow(id), true);
  el.addEventListener("focusin", (event) => ownEvent(event) && focusWindow(id));

  // The app settings: one of the bar's tools; pressed again it closes them.
  el.querySelector(".action-settings").addEventListener("click", (event) => {
    event.stopPropagation();
    openWindowSettings(id);
  });

  // Always at the right end, the last thing the bar gives up: it opens the
  // buttons the bar is not wearing -- switched off, or folded for room.
  const menu = el.querySelector(".action-menu");
  menu.addEventListener("click", (event) => {
    event.stopPropagation();
    openTitleMenu(menu, el);
  });

  el.querySelector(".action-pin").addEventListener("click", (event) => {
    event.stopPropagation();
    togglePinned(id);
  });

  // Full view (the default) and the detailed view, where the item's root card is drawn.
  el.querySelector(".action-detail").addEventListener("click", (event) => {
    event.stopPropagation();
    setExpanded(id, presentNode(id)?.expanded === false);
  });

  el.querySelector(".action-collapse").addEventListener("click", (event) => {
    event.stopPropagation();
    setCollapsed(id, true);
  });

  el.querySelector(".action-expand").addEventListener("click", (event) => {
    event.stopPropagation();
    setCollapsed(id, false);
  });

  el.querySelectorAll(":scope > .mu-titlebar .action-expand-toward").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      expandToward(id, button.dataset.dir);
    });
  });

  // The app's presets, for a window whose item has some (see
  // setPresetOpener): the same chooser its input card opens, brought to the
  // bar so it is one press away from wherever the window is.
  const presets = el.querySelector(":scope > .mu-titlebar .action-presets");
  presets.addEventListener("click", (event) => {
    event.stopPropagation();
    const view = presentFrame(id);
    const open = view && framesHooks.presetOpener(view.shownItem);
    if (open) open(presets);
  });

  const next = el.querySelector(":scope > .mu-titlebar .action-next-sash");
  if (next) {
    next.addEventListener("click", (event) => {
      event.stopPropagation();
      bayActions(next.dataset.bay).step("next");
    });
  }
  const prev = el.querySelector(":scope > .mu-titlebar .action-prev-sash");
  if (prev) {
    prev.addEventListener("click", (event) => {
      event.stopPropagation();
      bayActions(prev.dataset.bay).step("previous");
    });
  }

  // The bay this window is in (a window of the sash on show, or the bay's placeholder).
  const inBay = () => presentWindowBay(id);
  el.querySelector(":scope > .mu-titlebar .action-remove-sash")?.addEventListener("click", (event) => {
    event.stopPropagation();
    const bay = slotBay();
    if (bay) bayActions(bay.bay).removeSash();
  });
  el.querySelector(":scope > .mu-titlebar .action-bay-settings")?.addEventListener("click", (event) => {
    event.stopPropagation();
    openBaySettings(id);
  });
  el.querySelector(":scope > .mu-titlebar .action-add-sash")?.addEventListener("click", (event) => {
    event.stopPropagation();
    const where = inBay();
    if (where.bayId) bayActions(where.bayId).addSash();
  });
  // Out of the sash: the window waits to be moved (as one dropped on a group's way inside does), the guides
  // of every window outside its bay showing where it can go; Escape or a click on no guide leaves it be.
  el.querySelector(":scope > .mu-titlebar .action-unsash")?.addEventListener("click", (event) => {
    event.stopPropagation();
    const where = inBay();
    if (!where.bayId || where.slot) return;
    exitPlaceMode();
    startPendingMove(id);
    showGuides((wid) => wid !== id && presentWindowBay(wid).bayId !== where.bayId);
  });

  el.querySelector(".action-delete").addEventListener("click", async (event) => {
    event.stopPropagation();
    const bay = slotBay();
    if (bay) {
      await bayActions(bay.bay).remove((message, options) => framesHooks.ask(el, "confirm", message, options));
      return;
    }
    windowActions(id).close();
  });

  // Dragging the handle offers the guides of every *other* window --
  // dropping there moves this window into that slot.
  const handle = el.querySelector(".mu-drag-handle");

  handle.addEventListener("dragstart", (event) => {
    // A bay has no bar of its own, so what it shows -- its placeholder or the sash in it -- carries the
    // bay: what moves is its whole frame, and never into a bay (they do not nest). A sash leaves its bay
    // from the Sash List, not by being dragged out.
    const where = presentWindowBay(id);
    const bay = where.frameId ? { id: where.frameId, bay: where.bayId } : null;
    const moving = bay ? bay.id : id;
    dragSourceId = moving;
    dragWindowId = id;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", moving);
    // The ghost is the title bar, held where the pointer took it: a whole window as the drag image is
    // a large bitmap the system drags about (slow on Windows), and one over its size limit is scaled and
    // lands away from the pointer -- a bay, the largest, most of all.
    const bar = el.querySelector(":scope > .mu-titlebar") || el;
    const box = bar.getBoundingClientRect();
    event.dataTransfer.setDragImage(bar, Math.max(0, event.clientX - box.left), Math.max(0, event.clientY - box.top));
    el.classList.add("is-drag-source");
    setWindowMode(id, presentWindowMode("dragging"));
    // In a bay: everything outside it (where the bay goes) and the other windows of its own sash (where
    // the window goes in it).
    showGuides(bay ? (wid) => wid !== moving && wid !== id && (!presentWindowBay(wid).frameId || presentWindowBay(wid).frameId === bay.id) : (wid) => wid !== id);
    // What a window in a sash shows can be linked as any other's (the bay itself is what is moved).
    if (!where.slot) showLinkGuides(id);
  });

  pointerDrag(handle, el);

  handle.addEventListener("dragend", () => {
    stage.querySelectorAll(".mu-window").forEach((w) => w.classList.remove("is-drop-target"));
    stage.querySelectorAll(".mu-guide.is-over").forEach((g) => g.classList.remove("is-over"));
    dragSourceId = null;
    dragWindowId = null;
    // Dropped on a group's way inside: still going, by click from here.
    if (pendingMove) return;
    hideLinkGuides();
    el.classList.remove("is-drag-source");
    setWindowMode(id, presentWindowMode("idle"));
    hideGuides();
  });

  const guides = el.querySelector(":scope > .mu-guides");
  guides.addEventListener("click", (event) => {
    if (event.target !== guides) return;
    if (exitPendingMove()) return;
    exitPlaceMode();
  });

  guides.querySelectorAll(".mu-guide").forEach((guide) => {
    dropPlace(guide);
    const dir = guide.dataset.dir;

    guide.addEventListener("click", () => {
      // The way inside a group: its windows' guides instead of its own.
      if (dir === "inside") {
        if (placing || pendingMove) openGroupGuides(id);
        return;
      }
      // A window dropped on a way inside, arriving where it was clicked.
      if (pendingMove) {
        const source = pendingMove;
        if (source === id) return;
        exitPendingMove();
        windowActions(source).moveTo(id, dir);
        return;
      }
      if (dir === "swap") return; // nothing to trade places with
      // Placing something: this window and this side are the answer, and
      // the middle means in with it rather than beside it.
      if (placing) {
        const action = placing;
        exitPlaceMode();
        action.placeAt(id, dir);
        return;
      }
    });

    guide.addEventListener("dragover", (event) => {
      if (!dragSourceId || dragSourceId === id) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      guide.classList.add("is-over");
      el.classList.add("is-drop-target");
      setWindowMode(
        id,
        ["register", "swap", "group", "inside"].includes(dir)
          ? presentWindowMode(dir)
          : presentWindowMode("drop", { direction: dir })
      );
    });

    guide.addEventListener("dragleave", () => {
      guide.classList.remove("is-over");
      el.classList.remove("is-drop-target");
      setWindowMode(id, presentWindowMode("idle"));
    });

    guide.addEventListener("drop", (event) => {
      event.preventDefault();
      const source = draggedOnto(id) || event.dataTransfer.getData("text/plain");
      if (!source || source === id) return;
      // The drag ends here, but the move does not: the group opens, and the
      // window goes where the next guide clicked says.
      if (dir === "inside") {
        const bayFrame = source === dragSourceId ? null : presentWindowBay(source).frameId;
        startPendingMove(source);
        // A window moving inside its sash stays there.
        if (bayFrame) guidePredicate = (wid) => wid !== source && presentWindowBay(wid).frameId === bayFrame;
        openGroupGuides(id);
        return;
      }
      windowActions(source).moveTo(id, dir);
    });
  });
}

// What a drop on this window moves: what is dragged, or -- a window of a bay dropped on another
// window of the same bay -- that window alone, inside its sash.
function draggedOnto(targetId) {
  if (!dragSourceId || !dragWindowId || dragWindowId === dragSourceId) return dragSourceId;
  const frame = presentWindowBay(targetId).frameId;
  return frame && frame === dragSourceId ? dragWindowId : dragSourceId;
}

// Where a window being moved can land: the guides that take it, kept here so the
// place under the pointer is found by where they are, not by what the stylesheet
// lets the pointer hit (pointer-events, stacking).
const windowDropPlaces = new Set();
function dropPlace(guide) {
  windowDropPlaces.add(guide);
  return guide;
}

// The shown place under (x, y); of places one over another, the smallest (a
// middle guide over a side's strip).
function dropPlaceAt(x, y) {
  let best = null;
  let area = Infinity;
  for (const one of windowDropPlaces) {
    if (!one.isConnected) {
      windowDropPlaces.delete(one);
      continue;
    }
    if (!one.getClientRects().length) continue;
    const box = one.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
    const size = box.width * box.height;
    if (size < area) {
      best = one;
      area = size;
    }
  }
  return best;
}

// A window is moved with the pointer, not the browser's drag and drop: there the system runs the drag
// (on Windows its own loop), the ghost trails the cursor and dragover comes only every ~50 ms, so the
// guides light up late. Here the ghost (a copy of the title bar) follows every pointer move, and the
// places under the pointer are handed the same drag events the browser would send, so every guide,
// strip and sink keeps its own dragover / dragleave / drop as it was.
function pointerDrag(handle, el) {
  handle.removeAttribute("draggable");
  handle.addEventListener("pointerdown", (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    const sx = down.clientX;
    const sy = down.clientY;
    let dt = null;
    let over = null;
    let ghost = null;
    let ox = 0;
    let oy = 0;
    const fire = (target, type, at, extra = {}) =>
      target && target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: at.clientX, clientY: at.clientY, ...extra }));
    const start = () => {
      dt = new DataTransfer();
      fire(handle, "dragstart", down);
      const bar = el.querySelector(":scope > .mu-titlebar") || el;
      const box = bar.getBoundingClientRect();
      ox = sx - box.left;
      oy = sy - box.top;
      ghost = bar.cloneNode(true);
      ghost.classList.add("mu-drag-ghost");
      Object.assign(ghost.style, { position: "fixed", left: "0", top: "0", width: `${box.width}px`, height: `${box.height}px`, pointerEvents: "none", zIndex: "10000" });
      document.body.append(ghost);
    };
    const move = (ev) => {
      if (!dt) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        start();
      }
      ghost.style.transform = `translate(${ev.clientX - ox}px, ${ev.clientY - oy}px)`;
      const hit = dropPlaceAt(ev.clientX, ev.clientY);
      if (hit !== over) {
        fire(over, "dragleave", ev, { relatedTarget: hit });
        over = hit;
        fire(over, "dragenter", ev);
      }
      fire(over, "dragover", ev);
    };
    const finish = (ev, drop) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      if (!dt) return;
      if (drop && over) fire(over, "drop", ev);
      else fire(over, "dragleave", ev);
      ghost.remove();
      fire(handle, "dragend", ev);
    };
    const up = (ev) => finish(ev, true);
    const cancel = (ev) => finish(ev, false);
    const key = (ev) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      finish(down, false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  });
}

// ---- app links: an app that depends on another one ------------------------
// A property link carries one value between two properties, and what may be
// carried is decided by the value types. An app link is for an app that
// leans on one particular other app -- a builder on the app it writes for --
// and it is decided by the app's type: the item type says, with a `ref`
// property marked `link: true` and an `itemType` (a name, or a list of
// them), which apps it may be linked to. What is stored is the id of the
// app, the way a child's id is, so the one linked reads the other's
// information the way a child reads its parent's. It does not own it: the
// link goes when either goes, and is never put into a preset or a saved
// app (a `ref` is not storable).
//
// It is made the way a window is moved: dragging a window by its handle
// offers its guides to every other window, and a window that has such a
// property for the dragged app's type also puts a guide along its own title
// bar. Once linked, the window says so at the top of its item. What is wanted from an app's one property is carried by an ordinary
// property link.

function showLinkGuides(draggedWindowId) {
  hideLinkGuides();
  // What the window stands for (by itself first, then by the apps around it), and the links
  // each other window's item would take from it (interaction's windowLinkOffers).
  const offers = windowLinkOffers(draggedWindowId);
  if (!offers) return;
  const { standsFor } = offers;
  // A list of links -- the screen behind an item's links row -- takes the
  // window too: its add zone is a drop place, with one guide per slot.
  stage.querySelectorAll(".mu-nodecard-addzone").forEach((zone) => {
    const options = zone.__windowDrop && !zone.hidden ? zone.__windowDrop(standsFor) : [];
    if (!options.length) return;
    const guides = Object.assign(document.createElement("div"), { className: "mu-port-guides is-window" });
    for (const option of options) {
      const guide = portGuide("add", ICONS.link || "link-45deg", option.label);
      dropPlace(guide);
      guide.addEventListener("dragover", (event) => {
        if (!dragSourceId) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        guide.classList.add("is-over");
      });
      guide.addEventListener("dragleave", () => guide.classList.remove("is-over"));
      guide.addEventListener("drop", (event) => {
        event.preventDefault();
        event.stopPropagation();
        option.put();
        framesHooks.redrawAll();
      });
      guides.append(guide);
    }
    zone.append(guides);
  });
  for (const { windowId, item, options } of offers.windows) {
    const leaf = { id: windowId };
    const el = windowEl(windowId);
    // With the window's other guides, in the middle under them or last in their queue (a slim window, a
    // collapsed bar); whether they are shown at all -- the window reached, its group opened -- is
    // paintGuides's to say, for these as for the others.
    const guidesEl = el && el.querySelector(":scope > .mu-guides");
    if (!guidesEl) continue;
    let index = 0;
    for (const option of options) {
      const { source, name } = option;
      const guide = document.createElement("button");
      guide.type = "button";
      guide.className = "mu-guide guide-link guide-link-middle";
      guide.style.setProperty("--link-index", String(index++));
      const info = presentLinkGuide(source, name);
      guide.title = info.title;
      guide.append(
        Object.assign(document.createElement("i"), { className: `bi bi-${ICONS.link || "link-45deg"}` }),
        Object.assign(document.createElement("span"), { className: "mu-guide-label", textContent: info.label })
      );
      dropPlace(guide);
      guide.addEventListener("dragover", (event) => {
        if (!dragSourceId) return;
        event.preventDefault();
        // The drag was started as a move (effectAllowed): any other effect is
        // refused by the browser and the drop never happens.
        event.dataTransfer.dropEffect = "move";
        guide.classList.add("is-over");
        el.classList.add("is-drop-target");
        setWindowMode(leaf.id, presentWindowMode("link", { name }));
      });
      guide.addEventListener("dragleave", () => {
        guide.classList.remove("is-over");
        el.classList.remove("is-drop-target");
        setWindowMode(leaf.id, presentWindowMode("idle"));
      });
      guide.addEventListener("drop", (event) => {
        event.preventDefault();
        event.stopPropagation();
        chooseLink(item, option);
        setWindowMode(leaf.id, presentWindowMode("idle"));
        framesHooks.redrawAll();
      });
      // Waiting on a group's way inside: a click links, and the window stays where it was.
      guide.addEventListener("click", (event) => {
        if (!pendingMove) return;
        event.stopPropagation();
        exitPendingMove();
        chooseLink(item, option);
        framesHooks.redrawAll();
      });
      guidesEl.append(guide);
    }
  }
  paintGuides();
}

function hideLinkGuides() {
  stage.querySelectorAll(".mu-port-guides.is-window").forEach((guides) => guides.remove());
  stage.querySelectorAll(".mu-guides > .guide-link").forEach((guide) => guide.remove());
  stage.querySelectorAll(".mu-window.has-only-link-guides").forEach((el) => el.classList.remove("has-only-link-guides"));
}

// What a run is saying now, by item and program (see ctx.progress): kept here,
// and told to whoever draws that program's state row.

// The app frame being worked in: the nearest group above the focused
// window that is an app's frame.
function workingAppFrame() {
  return presentWorkingFrame(focusedWindowId);
}

// ---- keyboard ---------------------------------------------------------
// One dispatcher, three layers: an in-flight gesture first, then the item
// in the focused window, then the shell's own shortcuts. Nothing is handled
// document-wide any more, which is what lets real apps live in the windows.
function comboOf(event) {
  const parts = [];
  if (event.ctrlKey) parts.push("ctrl");
  if (event.altKey) parts.push("alt");
  if (event.shiftKey) parts.push("shift");
  parts.push(event.key.length === 1 ? event.key.toLowerCase() : event.key);
  return parts.join("+");
}

// A bare key belongs to whatever is being typed into; a modified one is a
// shortcut and reaches the shell even from inside a field.
function isTyping(event) {
  const el = event.target;
  if (!el || !el.matches) return false;
  return el.matches("input, textarea, select") || Boolean(el.closest('[contenteditable]:not([contenteditable="false"])'));
}

const SHELL_KEYS = {
  "alt+ArrowLeft": () => moveFocus("left"),
  "alt+ArrowRight": () => moveFocus("right"),
  "alt+ArrowUp": () => moveFocus("up"),
  "alt+ArrowDown": () => moveFocus("down"),
  Escape: () => {
    // The lightest thing open goes first: a popup is a glance, not a mode.
    if (resizing) return cancelResize(), true;
    if (pendingMove) return exitPendingMove();
    if (placing) return exitPlaceMode();
    // Nothing left to cancel: let go of the focus. Not "handled" for the
    // browser's sake -- an open dialog still gets its own Escape.
    clearFocus();
    return false;
  },
};

function moveFocus(direction) {
  // With nothing active there is nowhere to move from: the first window.
  if (!focusedWindowId) {
    const first = (presentStage()?.windowIds || [])[0];
    if (!first) return false;
    focusWindow(first, { moveDom: true });
    return true;
  }
  const id = neighbourWindow(direction);
  if (!id) return false;
  focusWindow(id, { moveDom: true });
  return true;
}

function placeApp(id) {
  return enterPlaceNode(preparePlacement("app", id), () => true);
}

// An item type as one window of its own, opened where a guide is clicked: an
// app that has not been kept -- it is no app's frame, so nothing is
// remembered about it -- until it is made one (captureApp, "keep as app").
// Only what can be opened on its own.
function placeAlone(type) {
  return enterPlaceNode(preparePlacement("alone", type), () => true);
}

function refreshAppChrome() {
  for (const id of presentStage()?.appFrameIds || []) {
    const view = presentFrame(id);
    const def = view.app;
    const el = windowEl(view.id);
    const bar = el && el.querySelector(":scope > .mu-titlebar");
    if (def && bar) {
      const label = bar.querySelector(view.type === "group" ? ".mu-group-label" : ".mu-crumb:first-child .mu-crumb-label");
      const icon = bar.querySelector(view.type === "group" ? ".mu-group-icon" : ".mu-crumb:first-child .mu-crumb-icon");
      if (label && label.textContent !== def.name) {
        label.textContent = def.name;
        placeTitle(el);
      }
      const wanted = `${view.type === "group" ? "mu-group-icon" : "mu-crumb-icon"} bi bi-${ICONS[def.icon] || def.icon || "window"}`;
      if (icon && icon.className !== wanted) icon.className = wanted;
    }
  }
}

// A bay's way along its sashes as a hotkey action: pointed at the bay, found
// on the button every window it frames wears.
// A title bar button that can be pointed at: on the bar, or folded into its menu (switched off or squeezed
// out) while the bar itself is on screen -- then it is chosen from the menu (see pickHotkeyTarget).
function onBar(button) {
  if (!button || button.hidden || button.disabled) return false;
  if (button.getClientRects().length) return true;
  const frame = button.closest(".mu-window");
  const bar = frame && frame.querySelector(":scope > .mu-titlebar");
  return Boolean(bar && bar.getClientRects().length && !frame.classList.contains("is-collapsed") && bar.querySelector(".action-menu")?.getClientRects().length);
}

function baySashAction(label, icon, selector, run) {
  return {
    label,
    icon,
    bay: true,
    targets: () =>
      Array.from(stage.querySelectorAll(`.mu-window > .mu-titlebar ${selector}`))
        .filter(onBar)
        .filter((button) => Boolean(presentBay(button.dataset.bay)?.inApp))
        .map((button) => ({ target: button.dataset.bay, el: button })),
    run,
    labelOf: (bayId) => presentBay(bayId)?.name || "",
    exists: (bayId) => Boolean(presentBay(bayId)),
  };
}

// One of a window's title bar buttons as a hotkey action, pointed at the
// window. Only windows that are part of an app (a binding is an app's), and
// only where the button is showing: a guide goes on the button itself.
function windowToolAction(label, icon, selector, { run }) {
  return {
    label,
    icon,
    targets: () =>
      Array.from(stage.querySelectorAll(".mu-window:not(.is-root):not(.is-bay):not(.is-bay-slot)"))
        .filter((el) => {
          return presentInApp(el.dataset.id);
        })
        .map((el) => ({ target: el.dataset.id, el: el.querySelector(`:scope > .mu-titlebar ${selector}`) }))
        .filter(({ el }) => onBar(el)),
    run,
    labelOf: (id) => presentWindowName(id),
    exists: (id) => presentWindowExists(id),
  };
}

let hotkeyPick = null; // the open pick mode: {overlay, resolve}

let lastAppFrameId = null; // the outermost app frame worked in last

function framesInOrder(frames) {
  return orderAppFrames(frames, { focusedId: focusedWindowId, lastFrameId: lastAppFrameId });
}

function runHotkey(event) {
  if (hotkeyPick) return false;
  const { code, ctrlKey, altKey, shiftKey } = event;
  const found = appHotkey({ code, ctrlKey, altKey, shiftKey }, { focusedId: focusedWindowId, lastFrameId: lastAppFrameId });
  if (!found) return false;
  // The shell's rule for its own keys too: a bare key belongs to
  // whatever is being typed into. F keys type nothing, so they always
  // reach here.
  if (!event.ctrlKey && !event.altKey && !event.metaKey && !/^F\d+$/.test(found.combo) && isTyping(event)) return false;
  // Held down, the key would fold and open the window over and over.
  if (!event.repeat) screenHotkeyActions()[found.action].run(found.target);
  return true;
}

// Fold a frame, or open it again. Open counts what the person sees: a
// window inside a group that folded with it (collapseTarget) is shown as
// that group's bar, so opening it opens the group too.
function toggleCollapsed(id) {
  const closed = closedAround(id);
  if (!closed) return false;
  if (!closed.length) return setCollapsed(id, true);
  // One frame to open is opened as the button opens it.
  if (closed.length === 1) return setCollapsed(closed[0], false);
  return withBarMotion(() => {
    openFolded(closed);
    return true;
  });
}

function pickHotkeyTarget(only = null) {
  if (only && !screenHotkeyActions()[only]) throw new Error(`unknown hotkey action: ${only}`);
  const targets = Object.entries(screenHotkeyActions())
    .filter(([action]) => !only || action === only)
    .flatMap(([action, spec]) =>
      spec.targets().map((one) => {
        const label = spec.labelOf(one.target);
        return { el: one.el, ...presentPickHotkey(action, one.target, label, spec.label) };
      })
    );
  // What is folded into a title bar's menu is chosen there: the menu button is its guide, and pressed it
  // lists them (the pick goes on until one is chosen).
  const shown = targets.filter((one) => one.el.getClientRects().length);
  const byMenu = new Map();
  for (const one of targets) {
    if (one.el.getClientRects().length) continue;
    const menu = one.el.closest(".mu-window")?.querySelector(":scope > .mu-titlebar .action-menu");
    if (!menu) continue;
    if (!byMenu.has(menu)) byMenu.set(menu, []);
    byMenu.get(menu).push(one);
  }
  for (const [menu, inside] of byMenu) shown.push({ el: menu, label: menu.title, title: menu.title, menu: inside });
  const prompt = presentPickPrompt("hotkey");
  return openPick(shown, prompt.banner, prompt.none);
}

// Choosing a window on screen: every frame -- a window or a group, not the
// stage and not a bay's bar-less frame -- wears a guide over its title bar,
// named; the one clicked is the answer (its id), Escape or a click
// elsewhere none (null).
function pickWindow(accepts = null) {
  const targets = Array.from(stage.querySelectorAll(".mu-window:not(.is-root):not(.is-bay)"))
    .map((el) => {
      if (accepts && !accepts(el.dataset.id)) return null;
      const bar = el.querySelector(":scope > .mu-titlebar");
      if (!bar || !bar.getClientRects().length || !bar.getBoundingClientRect().width) return null;
      const node = presentNode(el.dataset.id);
      if (!node) return null;
      return { el: bar, ...presentPickWindow(node) };
    })
    .filter(Boolean);
  // A bay has no bar of its own: it is offered by a tab on its lower edge.
  if (!accepts) stage.querySelectorAll(".mu-window.is-bay").forEach((el) => {
    const record = presentBay(presentFrame(el.dataset.id)?.bayId);
    const box = el.getBoundingClientRect();
    if (!record || !box.width || !box.height) return;
    const width = Math.min(160, box.width - 8);
    const tab = { left: box.left + (box.width - width) / 2, top: box.bottom - 30, width, height: 24 };
    targets.push({ el: { getBoundingClientRect: () => tab }, ...presentPickBay(el.dataset.id, record.name) });
  });
  const prompt = presentPickPrompt("window");
  return openPick(targets, prompt.banner, prompt.none);
}

// The overlay both are drawn in: a guide over each target's element, with
// its name on a tag. Resolves to the clicked one's `answer`, or null.
function openPick(targets, bannerText, noneText) {
  exitHotkeyPick();
  exitPlaceMode();
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "mu-hotkey-pick";
    const banner = document.createElement("div");
    banner.className = "mu-hotkey-pick-banner";
    banner.textContent = targets.length ? bannerText : noneText;
    overlay.append(banner);
    for (const one of targets) {
      const box = one.el.getBoundingClientRect();
      const guide = document.createElement("button");
      guide.type = "button";
      guide.className = "mu-guide mu-hotkey-guide";
      const pad = 3;
      Object.assign(guide.style, {
        left: `${box.left - pad}px`,
        top: `${box.top - pad}px`,
        width: `${box.width + pad * 2}px`,
        height: `${box.height + pad * 2}px`,
      });
      guide.title = one.title || one.label;
      const tag = document.createElement("span");
      tag.className = `mu-hotkey-guide-tag${one.tagAbove ? " is-above" : ""}`;
      tag.textContent = one.label;
      guide.append(tag);
      guide.addEventListener("click", (event) => {
        event.stopPropagation();
        if (one.menu) {
          // The menu's folded buttons, each a choice; the pick stays open meanwhile.
          overlay.querySelector(":scope > .mu-hotkey-pick-menu")?.remove();
          const list = document.createElement("div");
          list.className = "mu-hotkey-pick-menu mu-title-menu";
          Object.assign(list.style, { left: `${Math.max(4, box.right - 220)}px`, top: `${box.bottom + 4}px` });
          for (const inner of one.menu) {
            const entry = document.createElement("button");
            entry.type = "button";
            entry.className = "mu-title-menu-item";
            const icon = inner.el.querySelector(".bi");
            entry.append(
              Object.assign(document.createElement("i"), { className: icon ? icon.className : "bi" }),
              Object.assign(document.createElement("span"), { textContent: inner.title || inner.label })
            );
            entry.title = inner.title || inner.label;
            entry.addEventListener("click", (pressed) => {
              pressed.stopPropagation();
              exitHotkeyPick(inner.answer);
            });
            list.append(entry);
          }
          list.addEventListener("click", (pressed) => pressed.stopPropagation());
          overlay.append(list);
          return;
        }
        exitHotkeyPick(one.answer);
      });
      overlay.append(guide);
    }
    overlay.addEventListener("click", () => exitHotkeyPick());
    overlay.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      exitHotkeyPick();
    });
    document.body.append(overlay);
    hotkeyPick = { overlay, resolve };
  });
}

function exitHotkeyPick(answer = null) {
  if (!hotkeyPick) return false;
  const { overlay, resolve } = hotkeyPick;
  hotkeyPick = null;
  overlay.remove();
  resolve(answer);
  return true;
}















































// A language change has to rebuild everything, not just refresh: labels are
// baked into the breadcrumbs, the editors and the static chrome alike.
function applyLanguage() {
  if (!presentationLanguageChanged()) return false;
  applyTranslations(document);
  if (presentStage()) render();
  return true;
}

// The page or the stage changing size can change which way a bar fits, as
// well as what the items that read the window's geometry are told. Both come
// in bursts while a window is dragged larger, so they are answered once a
// frame, and only the items that read the geometry are drawn again: the rest
// have their own observers for what they lay out.
let relayoutFrame = 0;

let relayoutBars = false;

function relayoutSoon(bars) {
  relayoutBars = relayoutBars || bars;
  if (relayoutFrame) return;
  relayoutFrame = requestAnimationFrame(() => {
    relayoutFrame = 0;
    const fit = relayoutBars;
    relayoutBars = false;
    if (fit) fitBars();
    // Not while a seam is dragged: what reads the layout is drawn again
    // where it is let go, not at every step of the way.
    if (!resizing) framesHooks.layoutMoved();
  });
}
// frames: its listeners and what it puts into other modules.

// Whether a window's title bar wears a button now (`action` as in .action-<action>).
function barHas(windowId, action) {
  const el = windowEl(windowId);
  return Boolean(el && el.querySelector(`:scope > .mu-titlebar .action-${action}`));
}

export {
  barHas,
  focusedWindow,
  startFrames,
  wireFrames,
  stageEl,
  SNAP_RATIOS,
  SNAP_DISTANCE,
  openedGroups,
  windowModes,
  framesHooks,
  registerFramesHook,
  focusWindow,
  clearFocus,
  restoreFocus,
  neighbourWindow,
  applyAppSettings,
  revealItem,
  openInWindow,
  windowFacts,
  windowProperties,
  groupLabel,
  buildGroupCrumbs,
  buildBreadcrumbs,
  setExpanded,
  paintExpanded,
  guidesMarkup,
  TITLE_TOOLS,
  TITLE_TOOL_ICONS,
  hiddenToolsOf,
  toolShown,
  setToolShown,
  barSideways,
  buildFrame,
  buildWindow,
  buildGroup,
  buildOverlay,
  splitCtx,
  buildNode,
  pinOf,
  seamSize,
  pinnedSize,
  holdChild,
  setPinned,
  togglePinned,
  patchLayout,
  patchFrame,
  MIN_BAR,
  BAR_BUTTON,
  fitBars,
  fitBarsTools,
  placeTitle,
  placeTitles,
  bar_box,
  drawPathChange,
  drawLayoutChange,
  render,
  tintOf,
  applyTint,
  windowEl,
  setWindowMode,
  showGuides,
  paintGuides,
  openGroupGuides,
  startPendingMove,
  exitPendingMove,
  hideGuides,
  enterPlaceMode,
  enterPlaceNode,
  exitPlaceMode,
  frameRects,
  playSettled,
  withBarMotion,
  redrawBay,
  slideSash,
  setCollapsed,
  restoreSides,
  foldedSizes,
  restoreFromBothSides,
  expandToward,
  markQuietBands,
  seamGeometry,
  alignmentTargets,
  addAlignGuides,
  paintResize,
  applyRatio,
  LINE_SWITCH,
  seamCentre,
  wholeLineOf,
  wholeLineSegs,
  wantsWhole,
  lightLine,
  startWholeDrag,
  wireResizer,
  beginPairResize,
  startSeamDrag,
  LIVE_RESIZE_MS,
  beginResize,
  finishResize,
  cancelResize,
  wireWindow,
  showLinkGuides,
  hideLinkGuides,
  workingAppFrame,
  comboOf,
  isTyping,
  SHELL_KEYS,
  moveFocus,
  placeApp,
  placeAlone,
  refreshAppChrome,
  baySashAction,
  windowToolAction,
  framesInOrder,
  runHotkey,
  toggleCollapsed,
  pickHotkeyTarget,
  pickWindow,
  openPick,
  exitHotkeyPick,
  applyLanguage,
  relayoutSoon,
};

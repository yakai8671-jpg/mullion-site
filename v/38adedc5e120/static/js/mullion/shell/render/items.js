/* The window-item connection, moved from mount (docs/single-dom-module-proposal.md,
 * stage 3 step 2): items mounted in windows, their bodies attached and drawn again,
 * what an item asks near its window, notices, link bars and preset buttons. */
/* mount: moved out of core.js (docs/wiki/migration.md). */
import { CONTROLS, DEFAULT_ITEM_TYPE, ICONS, ITEM_TYPES, VALUE_TYPES, bindProperty, readsDuring, designProblem, designProblems, getItem, grantApi, presentBackLabel, presentLinkSummary, noteControl, setBuildingType, setDesignHandler, t, Element, HTMLVideoElement, document, getComputedStyle, requestAnimationFrame, window, checkNodes, checkBeforeDraw, settleLinks, recordStep, saveSoon, backTo, detachTop, hotkeyAction, bodyProbes, presentBayAxis, presentGroupTint, presentItemLinks, presentFrame, presentStage, presentNode } from "./deps.js";
import { barSpecNodes } from "./nodekinds.js";
import { attachDropSink, NODES, iconEl, orderHead, paintStatusRow, portGuide, registerViewHook, renderNodes, redrawNodeAt, row, scheduleFitPropRows, setUnnamedSink, syncLinkBadge, teardownTree, pressedIn } from "./view.js";
import { askUnder } from "./parts.js";
import { controlDescriptor, named } from "./descriptors.js";
import { WINDOW_SETTINGS_TYPE, itemPresetKeys, itemPresets, openScreen, registerPickersHook } from "./pickers.js";
import { applyTint, focusedWindow, groupLabel, isTyping, paintExpanded, refreshAppChrome, registerFramesHook, setExpanded, stageEl, tintOf, windowEl } from "./frames.js";
import { ROOT_PRESET, badgeActions, appSurface, controlSlotNodes, headlessCtx, readsLayout, setRunText, sigOf, writeOf, presentMessage } from "./deps.js";

let on = () => () => {};
export function connectItemEvents(listen) {
  on = listen;
}
const listen = (...args) => on(...args);
// The card's own button that filled the window is gone: full view is every window's
// default, and the window's header alone switches to the detailed view (paintExpanded).
function paintExpand(el) {
  const button = el.querySelector(".mu-card-expand");
  if (button) button.remove();
}


// mount's listeners on the page, and what it puts into other modules. Called
// once, by core.js as it loads (where these statements were).
function wireMount() {
  // Presentation classifies changes by the scope that must be drawn.
  on("presentation", "invalidate", (change) => {
    if (change.scope === "property") noteWritten(change);
    else if (change.scope === "all") refreshAll();
    // What a bay, an app or a hotkey change touched: the items are drawn again.
    else if (change.scope === "items") refreshItems();
  });
  // mount: a deferred redraw is dropped before an undo or redo, and every item
  // is taken down just before the tree is replaced.
  on("layout", "restore", ({ phase }) => {
    if (phase !== "before") return;
    clearTimeout(deferredTimer);
    deferredSince = 0;
  });
  on("layout", "restore", ({ phase }) => phase === "swap" && unmountAllItems()); // mount
  registerFramesHook("mount", (windowId, body) => mountItem(windowId, body));
  registerFramesHook("unmount", (windowId) => unmountItem(windowId));
  registerFramesHook("detach", (keep) => detachBodies(keep));
  registerFramesHook("attach", (root, kept) => attachBodies(root, kept));
  registerFramesHook("refresh", (bodies = false) => refreshItems({ bodies }));
  registerFramesHook("settle", (reused, wide) => settleBodies(reused, wide));
  registerFramesHook("layoutMoved", (only, wide) => refreshLayoutReaders(only, wide));
  registerFramesHook("windowChanged", (windowId, all) => {
    const ctx = mountedItems.get(windowId);
    if (ctx && (all || readsLayout(ctx))) refreshItem(windowId);
  });
  registerFramesHook("redrawAll", () => refreshAll());
  registerFramesHook("holdForPaint", (after) => holdForPaint(after));
  registerFramesHook("expandKey", (windowId) => mountedItems.get(windowId)?.expandKey || null);
  registerFramesHook("presetOpener", (itemId) => presetOpenerOf(itemId));
  registerFramesHook("ask", (el, kind, message, options) => askNear(el, kind, message, options));
  registerFramesHook("takeOut", (root) => {
    const leaving = [];
    root.querySelectorAll('[data-role="body"]').forEach((body) => {
      const host = body.closest(".mu-window");
      const ctx = host && mountedItems.get(host.dataset.id);
      if (!ctx) return;
      mountedItems.delete(host.dataset.id);
      leaving.push(ctx);
    });
    return () => leaving.forEach(letGoBody);
  });
  registerFramesHook("keys", (windowId, event, combo, modified) => itemKeys(windowId, event, combo, modified));
  // mount: a card control fills its window; a list's changed view is drawn.
  registerViewHook("paintExpand", (el, node, ctx) => paintExpand(el, node, ctx));

  // mount: the history changed: the History items are drawn again.
  on("operations", "change", (change) => {
    if (change.history) for (const [id, ctx] of mountedItems) if (ctx.item.type === "history") refreshItem(id);
  });
  registerPickersHook("surface", (itemId) => appSurface(itemId));
  registerPickersHook("hasPresets", (itemId) => presetOpeners.has(itemId));
}

function refreshLayoutReaders(only = null, wide = false) {
  for (const [windowId, ctx] of mountedItems) {
    if ((!only || only.has(windowId)) && readsLayout(ctx, wide)) refreshItem(windowId);
  }
}

function onDesignProblem(handler) {
  setDesignHandler(handler);
}




// A saved layout can name a type that has since been removed, so pickers
// resolve through this rather than trusting the stored value.
function pickedType(value) {
  return ITEM_TYPES[value] ? value : DEFAULT_ITEM_TYPE;
}

// Every item is one card, drawn as any card is: a body that is not one card already
// is put in one, named after the item, its header holding the item's presets. Full
// view (the default) is that card filling the window without frame or header
// (is-card-expanded); the detailed view draws it like every other card.
function rootCard(nodes, ctx) {
  const open = presetOpenerOf(ctx.item.id);
  // Always there, so the root card always has its header; its button shows when the item has presets.
  const rootPresets = { open: open || null, port: { item: ctx.item.id, key: ROOT_PRESET } };
  // What the item pins (its search, its mode) is the root card's bar. The state of the software its actions
  // need (`services.state` rows, put there by the shell) is the item's own: the item bar (the window's),
  // beside a question, the way back and links.
  const pinnedRows = nodes.filter((node) => node && node.kind === "pinned")
    .flatMap((node) => node.children || []).filter(Boolean);
  const isSoftware = (one) => one.kind === "control" && one.control === "services.state";
  ctx.itemBarNodes = pinnedRows.filter(isSoftware);
  const pinnedBars = pinnedRows.filter((one) => !isSoftware(one))
    .map((one) => (one.kind === "bar" ? one.children || [] : [one]));
  const rest = nodes.filter((node) => node && node.kind !== "pinned");
  if (expandOf(rest) !== null) {
    const card = rest.length === 1 && rest[0].kind === "card" ? rest[0] : null;
    if (card) {
      const bars = [...pinnedBars, ...(card.bars || [])];
      rest[0] = { ...card, rootPresets, bars, bar: bars.flatMap(barSpecNodes) };
      return rest;
    }
    // A control that draws the whole item's card (a layer) takes the item's presets on its header.
    if (rest.length === 1 && rest[0].kind === "control" && !pinnedBars.length) {
      rest[0] = { ...rest[0], rootPresets };
      return rest;
    }
    if (!pinnedBars.length) return rest;
  }
  // Built here rather than by NODES.card: the shell's own card may hold the body's sections.
  // No title: it is no entry of a list, and the window's title bar already names the item.
  // What the item declares of it (`root`): the property its grip carries, the guide while nothing is drawn.
  const own = ITEM_TYPES[ctx.item.type]?.root || null;
  const extra = {
    bars: pinnedBars,
    ...(own?.port ? { port: { item: ctx.item.id, key: own.port } } : {}),
    ...(own?.empty && !rest.length ? { empty: t(own.empty) } : {}),
  };
  const card = { ...NODES.card("root", "", [], [], extra), children: rest, rootPresets };
  return [card];
}

function expandOf(nodes) {
  const list = (Array.isArray(nodes) ? nodes : []).filter((node) => node && node.kind !== "pinned");
  if (list.length !== 1) return null;
  // A section round the one card (one with a hint, say) does not stand in the way: its title row
  // goes while the card fills the window, and the hint is there again when it is let go.
  if (list[0].kind === "section") return expandOf(list[0].children);
  return list[0].kind === "control" || list[0].kind === "card" ? list[0].key : null;
}

// A control placed with `grow: true` is the one that takes all the room there is when its card
// fills the window: the text of a text card, the picture of an image card, the page of a
// preview. Said by whoever places it (the shell cannot tell which part of a card is the thing
// it shows); the CSS gives it the height the expanded card has left.
//
// The button in the header of the body's one card (a card, or a control that draws one).

const mountedItems = new Map();

// What the crumbs at the top of a window's body were made from: a body is
// still the right one for a window when this has not changed.
function trailKeyOf(node) {
  const trail = node ? presentFrame(node).steps : [];
  return trail.map((id) => (id === null ? "." : id)).join(">");
}

function mountItem(windowId, bodyEl) {
  unmountItem(windowId);

  const node = presentNode(windowId);
  const view = node ? presentFrame(node) : null;
  const itemId = view ? view.shownItem : null;
  const item = getItem(itemId);
  // The body knows what it holds, so a stylesheet can lay it out for that item
  // without asking the item (no :has() from the body down).
  if (item) bodyEl.dataset.itemType = item.type;
  else delete bodyEl.dataset.itemType;
  // The steps back: a window's path, or a group (null) and its screens.
  const trail = view ? view.steps : [];
  if (!item) {
    bodyEl.replaceChildren();
    const missing = document.createElement("div");
    missing.className = "mu-item-missing";
    missing.textContent = t("mu.value.noItem", { id: itemId || "unset" });
    bodyEl.append(missing);
    return;
  }

  const def = ITEM_TYPES[item.type];
  const el = document.createElement("div");
  el.className = "mu-item";
  el.dataset.itemId = item.id;
  // Plugin stylesheets need something to hook onto that is not a class the
  // shell might rename.
  el.dataset.itemType = item.type;

  const root = document.createElement("div");
  root.className = "mu-item-body";
  // What an item is -- its name, its id, its type -- is a fact about the
  // window rather than part of what the item has to say, so it is behind
  // the window's id in the title bar (see openWindowSettings) and no longer a
  // line above every body.
  //
  // The way back, though, belongs in the body: a screen opened from inside
  // another one (a chooser, an inspector's target) is read top-down, and
  // the crumbs in the title bar are small and easy to miss. It names where
  // it goes, because "back" alone does not say what you are returning to.
  //
  // It is one of the three things the item's bar holds, which stays at the
  // top while the body scrolls under it: the way back, what the item is
  // linked to, and whatever the item pins there (NODES.pinned -- the state
  // of a program it needs). All three are things wanted at the bottom of a
  // long screen as much as at its top; the bar is hidden while there is
  // none of them.
  const bar = document.createElement("div");
  bar.className = "mu-action-bar is-stack";
  const barTrail = document.createElement("div");
  barTrail.className = "mu-action-bar-row mu-action-bar-trail";
  const barLinks = document.createElement("div");
  barLinks.className = "mu-action-bar-row mu-action-bar-links";
  const barPins = document.createElement("div");
  barPins.className = "mu-action-bar-row mu-action-bar-pins";
  const barAsk = document.createElement("div");
  barAsk.className = "mu-action-bar-row mu-action-bar-ask";
  bar.append(barAsk, barTrail, barLinks, barPins);
  if (trail.length > 1) {
    const crumbs = barTrail;
    const before = trail[trail.length - 2];
    const back = document.createElement("button");
    back.type = "button";
    back.className = "mu-item-back";
    // Said on hover too: in a narrow bar it is its icon alone.
    back.title = presentBackLabel(before, before === null ? groupLabel(node) : "");
    back.append(
      iconEl("back", "mu-item-back-icon"),
      Object.assign(document.createElement("span"), {
        textContent: presentBackLabel(before, before === null ? groupLabel(node) : ""),
      })
    );
    back.addEventListener("click", (event) => {
      event.stopPropagation();
      backTo(windowId, trail.length - 2);
    });
    // The other way out of a screen opened inside another one: instead of
    // going back, keep both -- this window returns to where it came from
    // and what was on top of it goes into a window of its own, wherever
    // the guides are clicked. Opposite ends of the same row, because they
    // are the two answers to the same question.
    // Built like the button beside it, because it is the same kind of
    // thing: the other answer to "what now" at the top of a screen opened
    // inside another one.
    const detach = document.createElement("button");
    detach.type = "button";
    detach.className = "mu-item-back mu-item-detach";
    detach.title = t("mu.action.detachTitle");
    detach.append(
      iconEl("detach", "mu-item-back-icon"),
      Object.assign(document.createElement("span"), { textContent: t("mu.action.detach") })
    );
    detach.addEventListener("click", (event) => {
      event.stopPropagation();
      // The window is made first and the path shortened after (interaction's detachTop).
      detachTop(windowId);
    });
    // A group's screen has no window to step back into while it goes
    // elsewhere: only the way back.
    crumbs.append(back, ...(node.type === "group" ? [] : [detach]));
    // Said for the stylesheet: the way along the path stays in full view.
    bar.classList.add("has-trail");
  }
  el.append(bar, root);
  bodyEl.replaceChildren(el);

  const ctx = {
    windowId,
    item,
    def,
    trailKey: trailKeyOf(node),
    sig: sigOf(item),
    element: el,
    root,
    bar,
    pins: barPins,
    api: grantApi(def, { windowId, itemId: item.id }),
    // For an item whose body changes without anyone touching a property --
    // a clock, a tailed log. Cheaper and narrower than a full refresh.
    refresh: () => refreshItem(windowId),
    // After changing a property from outside an editor: redraw every window
    // (others may be previewing this item) and persist.
    refreshAll: () => refreshAll(),
    // A line in this item's own window, which fades. An item speaks for
    // itself: there is no shell-wide strip for it to write into.
    status: (message) => notify(windowId, message),
    // What a run says while it goes on (queued, 40 of 120, loading): in the
    // state row of the program that does the work -- the item's own bar, where
    // its lamp already is -- and cleared with "" when the run ends. An item
    // that pins no such row says it in its own window, as `status` does.
    progress: (message, service = "comfyui") => {
      setRunText(item.id, service, message || "");
      if (message && !el.querySelector(`[data-service="${service}"]`)) notify(windowId, message);
    },
    // Asking before something irreversible: under the button that was pressed, else in a row
    // of this item's own bar (askIn); the shell draws it, so every plugin asks in the same
    // voice, and in the reader's language.
    confirm: (message, options) => askIn(ctx, "confirm", message, options),
    // Asking for a text (a name). The same, with a field.
    prompt: (message, options) => askIn(ctx, "prompt", message, options),
    // The same accessor a control writes through, for an item's own code.
    property: (key) => bindProperty(item, key, ctx.api),
    get: (key) => bindProperty(item, key, ctx.api).get(),
    set: (key, value) => {
      bindProperty(item, key, ctx.api).set(value);
      // Inside a control's write (a property's `write` passing the value on) the change is that
      // write, recorded by values like any other: only what reads it is drawn again. Anywhere else
      // the item's own code may have changed more than this, and every window is drawn.
      refreshAll(writingControl ? { fromControl: true } : undefined);
    },
    onChange(desc, value) {
      noteControl({
        itemId: desc.property?.item?.id || item.id,
        windowId,
        propertyKey: desc.property?.key || desc.key,
        propertyName: desc.label || "",
        controlName: desc.control?.label ? { key: desc.control.label } : "",
        controlType: Object.keys(CONTROLS).find((key) => CONTROLS[key] === desc.control) || "",
      });
      // One door for every write: the control's edit and the item's own code
      // both end up in the property's set(), so coercion and any spec hook
      // run exactly once either way.
      // A control that is typed into may ask for the redraw to wait for a
      // pause (`deferRefresh`, ms): drawing every window is far slower than a
      // keystroke, and a burst of keys would queue behind it. The value is
      // written at once; only the redrawing of what derives from it waits --
      // at most `DEFER_MAX_MS`, so a long burst still saves along the way.
      // Anything the write itself asks to have redrawn (a property's own
      // `write` calling ctx.set, say) waits with it.
      const wait = desc.control && desc.control.deferRefresh;
      if (wait) deferringMs = wait;
      // A redraw the write itself asks for (a property's `write` calling
      // ctx.set) is the one below: drawing every window twice per click is
      // what made a switch like "show details" stall.
      writingControl++;
      try {
        writeOf(desc, value);
      } finally {
        deferringMs = 0;
        writingControl--;
      }
      // The history entry waits too: recording one serialises the whole
      // workspace several times over (~100 ms at 6 MB), per key. The redraw
      // that follows the pause records it, and undo flushes it first.
      if (wait) {
        deferRedraw(wait, desc.control.drawEvery);
        return;
      }
      // Push the change everywhere: another window may be previewing this
      // item. Editors are diffed, so the one being typed into survives. What
      // changed is known (the writes it made), so a window may be drawn again
      // only where it reads that (see redrawChanged).
      refreshAll({ fromControl: true });
    },
  };

  mountedItems.set(windowId, ctx);
  if (def.mount) def.mount(ctx);
  refreshItem(windowId);
  refreshLinkBar();
  putScrollBack(windowId, item.id, bodyEl);
}

// Where a window's item was scrolled when another took its place (a screen opened over it -- a layer's add screen,
// a chooser): put back when it is shown there again, so coming back finds the place it was left at. Kept by the
// way down to each scrolled element (the child at each step), which an item drawn anew draws the same.
const keptScroll = new Map();
const scrollKey = (windowId, itemId) => `${windowId}|${itemId}`;

function keepScroll(windowId, ctx) {
  // The window's body (the item's root is drawn anew inside it): what it holds is measured from there.
  const home = ctx.root && (ctx.root.closest('[data-role="body"]') || ctx.root);
  if (!home) return;
  const places = [];
  const walk = (el, steps) => {
    if (el.scrollTop > 0 || el.scrollLeft > 0) places.push({ steps, top: el.scrollTop, left: el.scrollLeft });
    Array.from(el.children).forEach((child, index) => walk(child, [...steps, index]));
  };
  walk(home, []);
  if (places.length) keptScroll.set(scrollKey(windowId, ctx.item.id), places);
  else keptScroll.delete(scrollKey(windowId, ctx.item.id));
}

function putScrollBack(windowId, itemId, bodyEl) {
  const key = scrollKey(windowId, itemId);
  const places = keptScroll.get(key);
  if (!places) return;
  keptScroll.delete(key);
  const home = bodyEl;
  const put = () => {
    for (const { steps, top, left } of places) {
      let el = home;
      for (const index of steps) el = el && el.children[index];
      if (!el) continue;
      if (el.scrollTop !== top) el.scrollTop = top;
      if (el.scrollLeft !== left) el.scrollLeft = left;
    }
  };
  // Now, and once laid out (what is drawn later -- a list's rows -- has its height by then).
  put();
  requestAnimationFrame(() => requestAnimationFrame(put));
}

// ---- asking, in the window --------------------------------------------
// A question stands under the button that set going what asks (the one pressed last in this
// window). What no button set going -- a hotkey, something in another window, a run that went on
// after the person moved on -- asks in a row at the top of the item's bar: a title, the words, a
// field for a text, and the way to answer. Nothing is covered and nothing is blocked -- the rest of
// the window goes on, and the answer comes when it comes. One at a time per window (the
// next waits its turn); a window that goes takes its question with it, answered as
// "no". `confirm` resolves true or false, `prompt` the text (empty is a text) or null.
const askTails = new WeakMap();

function askIn(ctx, kind, message, options = {}) {
  const row = ctx && ctx.bar ? ctx.bar.querySelector(":scope > .mu-action-bar-ask") : null;
  const nothing = kind === "prompt" ? null : false;
  if (!row) return Promise.resolve(nothing);
  const { okText = t("mu.ask.ok"), danger = false, value = "", validate = null } = options || {};
  // The question and its title may be messages (an action's, through items): said here.
  const title = presentMessage((options || {}).title || "");
  message = presentMessage(message);
  const show = () => {
    const button = mountedItems.get(ctx.windowId) === ctx ? pressedIn(ctx.bar.closest(".mu-window")) : null;
    return button ? askPressed(button) : askInBar();
  };
  const askPressed = async (button) => {
    const signal = {};
    const giveUp = () => signal.giveUp && signal.giveUp();
    ctx.asks = ctx.asks || new Set();
    ctx.asks.add(giveUp);
    try {
      return await askUnder(button, kind, { title, message, okText, danger, value, validate }, signal);
    } finally {
      ctx.asks.delete(giveUp);
    }
  };
  const askInBar = () =>
    new Promise((resolve) => {
      if (!mountedItems.has(ctx.windowId) || mountedItems.get(ctx.windowId) !== ctx) return resolve(nothing);
      const box = document.createElement("div");
      box.className = "mu-ask";
      const parts = [];
      if (title) parts.push(Object.assign(document.createElement("div"), { className: "mu-ask-title", textContent: title }));
      if (message) parts.push(Object.assign(document.createElement("div"), { className: "mu-ask-message", textContent: message }));
      let input = null;
      if (kind === "prompt") {
        input = Object.assign(document.createElement("input"), { type: "text", className: "input mu-prop-input", value });
        parts.push(input);
      }
      const error = Object.assign(document.createElement("div"), { className: "mu-ask-error" });
      const cancel = Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: t("mu.ask.cancel") });
      const ok = Object.assign(document.createElement("button"), { type: "button", className: danger ? "btn btn-danger" : "btn btn-primary", textContent: okText });
      const actions = Object.assign(document.createElement("div"), { className: "mu-ask-actions" });
      actions.append(cancel, ok);
      box.append(...parts, error, actions);
      row.classList.toggle("is-danger", Boolean(danger));
      row.append(box);
      // Said by the bar itself: an expanded card hides the bar unless it is asking.
      ctx.bar.classList.toggle("is-asking", row.childElementCount > 0);
      fitActionBar(ctx.bar);
      let done = false;
      const finish = (answer) => {
        if (done) return;
        done = true;
        ctx.asks.delete(giveUp);
        box.remove();
        row.classList.remove("is-danger");
        ctx.bar.classList.toggle("is-asking", row.childElementCount > 0);
        fitActionBar(ctx.bar);
        resolve(answer);
      };
      const giveUp = () => finish(nothing);
      ctx.asks = ctx.asks || new Set();
      ctx.asks.add(giveUp);
      const accept = () => {
        if (kind !== "prompt") return finish(true);
        const text = input.value.trim();
        const problem = validate ? validate(text) : "";
        if (problem) {
          error.textContent = problem;
          return;
        }
        finish(text);
      };
      ok.addEventListener("click", accept);
      cancel.addEventListener("click", giveUp);
      box.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          giveUp();
        } else if (event.key === "Enter" && kind === "prompt") {
          event.preventDefault();
          accept();
        }
      });
      requestAnimationFrame(() => {
        if (input) {
          input.focus();
          input.select();
        } else {
          ok.focus();
        }
        box.scrollIntoView({ block: "nearest" });
      });
    });
  const tail = askTails.get(row) || Promise.resolve();
  const answer = tail.then(show, show);
  askTails.set(row, answer.then(() => {}, () => {}));
  return answer;
}

// The same, for something that is not an item's own code: the window around an element
// (a control with no ctx of its own, a button on the frame). Nothing there to ask in:
// no, or no text.
function askNear(element, kind, message, options = {}) {
  const win = element && element.closest ? element.closest(".mu-window") : null;
  const ctx = win ? mountedItems.get(win.dataset.id) : null;
  return ctx ? askIn(ctx, kind, message, options) : Promise.resolve(kind === "prompt" ? null : false);
}

function unmountItem(windowId) {
  const ctx = mountedItems.get(windowId);
  if (!ctx) return;
  // A question this window was asking is answered "no": there is no one to answer it.
  if (ctx.asks) [...ctx.asks].forEach((giveUp) => giveUp());
  keepScroll(windowId, ctx);
  teardownTree(ctx.root);
  if (ctx.pins) teardownTree(ctx.pins);
  if (ctx.def.unmount) ctx.def.unmount(ctx);
  mountedItems.delete(windowId);
}

// What an action needs of the screen: the window showing its item, and how
// things are asked, reported and written there (shell/items/actions.js).

function actionWindow(item) {
  const focused = focusedWindow();
  if (mountedItems.get(focused)?.item === item) return focused;
  for (const [id, ctx] of mountedItems) if (ctx.item === item) return id;
  return null;
}

// What the window-item connection answers in operations' slots: a halted page records nothing,
// and a write being drawn later is part of the step before it.
export function slotFills() {
  return {
    // mount (the app surface) asks for an item's context in its window, all of them, a redraw,
    // and an element to draw a body into (none outside a browser).
    "mount.mounted": (windowId) => mountedItems.get(windowId),
    "mount.mountedAll": () => mountedItems.values(),
    "mount.refreshAll": (...args) => refreshAll(...args),
    "mount.makeElement": () => (document && typeof document.createElement === "function" ? document.createElement("div") : null),
    "operations.halted": () => halted,
    "operations.deferring": () => Boolean(deferringMs || deferredSince),
  };
}

function unmountAllItems() {
  Array.from(mountedItems.keys()).forEach(unmountItem);
}

function bayAxis(bayFrameNode) {
  return presentBayAxis(bayFrameNode).axis;
}

function applyGroupTints() {
  for (const groupId of presentStage()?.groupIds || []) {
    const el = windowEl(groupId);
    if (!el) continue;
    const tint = presentGroupTint(groupId);
    el.classList.toggle("has-tint", Boolean(tint));
    if (tint) {
      if (el.style.getPropertyValue("--accent") !== tint) el.style.setProperty("--accent", tint);
    } else if (el.style.getPropertyValue("--accent")) {
      el.style.removeProperty("--accent");
    }
  }
}

// An item of one property whose whole body is one section holding one control or card is that
// control: the window is the property, so the section's title (the property's name) is not drawn
// and the card can fill the window (see expandOf). A section with a hint or an empty text keeps
// its title -- they are said beside it. Only the item's own properties count, not the fields of
// the values they hold.
function unwrapSoleSection(nodes, item) {
  const def = item && ITEM_TYPES[item.type];
  if (!def || !Array.isArray(nodes)) return nodes;
  const shown = nodes.filter(Boolean);
  if (shown.length !== 1 || shown[0].kind !== "section" || shown[0].hint || shown[0].empty) return nodes;
  if (Object.keys(def.properties || {}).length !== 1) return nodes;
  const inside = (shown[0].children || []).filter(Boolean);
  return inside.length === 1 && (inside[0].kind === "control" || inside[0].kind === "card") ? inside : nodes;
}

// Re-run one item's body() and diff the result against what is on screen.
// mount: the bodies frames builds (see framesHooks). Before the stage is
// rebuilt every item leaves the DOM -- or, keeping, is held aside to move
// into its new frame.
function detachBodies(keep) {
  const kept = keep ? new Map(mountedItems) : null;
  if (kept) mountedItems.clear();
  else unmountAllItems();
  return kept;
}

function letGoBody(ctx) {
  teardownTree(ctx.root);
  if (ctx.def.unmount) ctx.def.unmount(ctx);
}

// Every body under root: an item held aside that is still the window's moves
// in as it is, anything else is mounted; what is left of kept is let go.
function attachBodies(root, kept = null) {
  const reused = new Set();
  let arrived = 0;
  root.querySelectorAll('[data-role="body"]').forEach((body) => {
    const host = body.closest(".mu-window");
    if (!host) return;
    const windowId = host.dataset.id;
    const old = kept && kept.get(windowId);
    if (old) {
      kept.delete(windowId);
      const node = presentNode(windowId);
      const item = node ? getItem(presentFrame(node).shownItem) : null;
      if (item === old.item && ITEM_TYPES[item.type] === old.def && old.trailKey === trailKeyOf(node)) {
        body.replaceChildren(old.element);
        mountedItems.set(windowId, old);
        applyTint(windowId, item);
        // The frame round it is new and was drawn while the item was held aside: its full view is worn again.
        paintExpanded(windowId);
        reused.add(windowId);
        return;
      }
      letGoBody(old);
    }
    arrived += 1;
    mountItem(windowId, body);
  });
  // Windows that are no longer there.
  const left = kept ? kept.size : 0;
  if (kept) kept.forEach(letGoBody);
  return { arrived, left, reused };
}

// Of the bodies moved in, those whose item changed or that read the layout.
function settleBodies(reused, wide) {
  for (const windowId of reused) {
    const ctx = mountedItems.get(windowId);
    if (ctx && (ctx.sig !== sigOf(ctx.item) || readsLayout(ctx, wide))) refreshItem(windowId);
  }
  scheduleFitPropRows();
}



// mount: the item in the focused window takes a key before the shell: a
// binding of its app, then its own keys. True when it took it.
function itemKeys(windowId, event, combo, modified) {
  const ctx = mountedItems.get(windowId);
  if (ctx && !event.defaultPrevented && !event.isComposing && !event.metaKey && (modified || !isTyping(event))) {
    const run = hotkeyAction({ windowId, item: ctx.item, def: ctx.def, combo });
    if (run) {
      event.preventDefault();
      if (!event.repeat) run();
      return true;
    }
  }
  if (ctx && ctx.def.keys && (modified || !isTyping(event))) {
    const handler = ctx.def.keys[combo];
    if (handler && handler(ctx, event) !== false) {
      event.preventDefault();
      return true;
    }
  }
  return false;
}

// A window drawn again, noting the items its drawing read (see untouched).
function refreshItem(windowId, changed = null) {
  const [, seen] = readsDuring(() => drawItem(windowId, changed));
  const ctx = mountedItems.get(windowId);
  if (ctx) ctx.reads = seen;
}

// Whether a change (the item|key pairs a control wrote) cannot reach a window: its drawing last
// time read none of those items, nor the whole list, and the window does not show one of them. Its
// body is then not even built: building every window's body to find that nothing in it changed
// was most of what a change cost.
function untouched(ctx, changed) {
  if (!changed || !ctx || !ctx.reads || ctx.reads.has("*")) return false;
  for (const one of changed) {
    const itemId = one.slice(0, one.indexOf("|"));
    if (itemId === ctx.item.id || ctx.reads.has(itemId)) return false;
  }
  return true;
}

function drawItem(windowId, changed) {
  drawSerial += 1;
  const ctx = mountedItems.get(windowId);
  if (!ctx) return;
  if (ctx.def.drop) {
    const drop = ctx.def.drop;
    attachDropSink(ctx.element, { accepts: [drop.kind], icon: "arrow-counterclockwise", label: t(drop.label), put: (value) => drop.put(ctx.item, value) });
  }
  applyTint(windowId, ctx.item);
  // What the body pins goes to the item's bar, the rest under it.
  setBuildingType(ctx.item.type);
  let nodes;
  try {
    nodes = unwrapSoleSection(ctx.def.body(ctx.api, ctx.item, ctx), ctx.item);
  } finally {
    setBuildingType("");
  }
  // Pinned controls belong to this item, never to a nested body or card.
  const checkPinned = (node, parent) => {
    if (!node) return;
    if (parent && node.kind === "pinned") designProblem(`pinned controls ("${node.key}") must be at the top level of an item`);
    for (const child of [...(node.children || []), ...(node.bar || [])]) checkPinned(child, node);
  };
  for (const node of nodes) checkPinned(node, null);
  ctx.expandKey = expandOf(nodes);
  // An item of one property (its body is that one control or card, which can fill the window): the
  // property's label is not drawn -- the window is the property (see `.is-single` in the CSS).
  ctx.root.classList.toggle("is-single", ctx.expandKey !== null);
  // The rules of the screen, before anything is drawn (presentation/checks.js).
  setBuildingType(ctx.item.type);
  try {
    checkBeforeDraw(nodes, ctx, { more: controlSlotNodes });
  } finally {
    setBuildingType("");
  }
  // Checked as the item wrote it; then put in the item's root card (what fills the window in full view).
  nodes = rootCard(nodes, ctx);
  ctx.expandKey = expandOf(nodes);
  const shown = nodes;
  if (!redrawChanged(ctx, shown, [], changed)) renderNodes(ctx.root, shown, ctx);
  ctx.drawnNodes = shown;
  ctx.drawnShape = shapeOf(shown);
  paintExpanded(windowId);
  if (ctx.pins) {
    // The software the item needs, in the item bar (it stays while the card fills the window).
    const software = ctx.itemBarNodes || [];
    renderNodes(ctx.pins, software, ctx, [["pins"]]);
    ctx.pins.hidden = !software.length;
    ctx.bar.classList.toggle("has-pins", software.length > 0);
    fitActionBar(ctx.bar);
  }
  if (ctx.def.update) ctx.def.update(ctx);
  ctx.sig = sigOf(ctx.item);
  // The body may have changed which properties are shown, or what they
  // hold; either can change whether a row still fits on one line.
  scheduleFitPropRows();
}

// The preset button of a window's title bar: the item's presets, as its root card's button opens them. An item
// that has presets of its own -- an app's run settings -- hands over the way to open them while it draws
// (setPresetOpener); any other has the shell's (its properties' values, with its default). The bar shows the
// button while the window's current item has some, so it follows the window as its path moves, and is not
// there while the chooser itself is what the window shows.
const presetOpeners = new Map();

// The root card's: the one an item set, else the shell's own (its properties' values, pickers.js itemPresets);
// null: none. The title bar's button opens the same.
function presetOpenerOf(itemId) {
  return presetOpeners.get(itemId) || itemPresets(itemId);
}

function setPresetOpener(itemId, open) {
  if (typeof open === "function") presetOpeners.set(itemId, open);
  else presetOpeners.delete(itemId);
}

function paintPresetButtons() {
  for (const id of Array.from(presetOpeners.keys())) {
    if (!getItem(id)) presetOpeners.delete(id);
  }
  stageEl().querySelectorAll(".mu-window").forEach((el) => {
    const button = el.querySelector(":scope > .mu-titlebar .action-presets");
    const view = button && presentFrame(el.dataset.id);
    if (!view) return;
    const shown = presetOpeners.has(view.shownItem) || itemPresetKeys(getItem(view.shownItem)).length > 0;
    if (button.hidden === shown) button.hidden = !shown;
    // The bar's button is the root card's own while that card fills the window: what it was loaded from shows on it.
    const port = { item: view.shownItem, key: ROOT_PRESET };
    const from = shown ? badgeActions(port) : null;
    button.__presetPort = port;
    button.classList.toggle("is-active", Boolean(from));
    button.title = from ? t("mu.port.fromPreset", { name: presentMessage(from.following.label) }) : t("mu.win.presets");
  });
}

// How many times the items have been drawn: what is asked of a source while one draw goes on is asked once.
let drawSerial = 0;

const currentDrawSerial = () => drawSerial;

function refreshItems({ bodies = true } = {}) {
  drawSerial += 1;
  // A link's write may go through code that asks for a redraw itself (a derived property's write setting the
  // item's own value): that redraw is this one, after the links have settled -- drawn again from inside, it would
  // settle the links again from inside their own write, and round, until the stack runs out.
  settlingLinks++;
  try {
    settleLinks();
  } finally {
    settlingLinks--;
  }
  // What was written since the last redraw (links included: syncLinks writes through values), when
  // nothing unrecorded may have changed too; null draws every window whole. Only a redraw of the
  // bodies uses them up: one that draws the chrome alone (a sash switch's) cleared them once, and the
  // redraw after it took a source's late answer for no change: Home stayed empty.
  const changed = unknownChange ? null : new Set(writtenKeys);
  if (bodies) {
    writtenKeys.clear();
    unknownChange = false;
  }
  // One window that fails to draw is said in the console and does not keep the others from drawing.
  if (bodies) Array.from(mountedItems.keys()).forEach((windowId) => {
    try {
      if (!untouched(mountedItems.get(windowId), changed)) refreshItem(windowId, changed);
    } catch (error) {
      console.error(`window ${windowId} was not drawn`, error);
    }
  });
  paintPresetButtons();
  applyGroupTints();
  refreshAppChrome();
  refreshLinkBar();
}

// A property changed: persist it and let every window redraw what it
// derives from shared state (previews of other items, mostly).
// Set when the shell is not going to start (see startup.js): nothing is
// drawn and nothing is saved, so a layout that was never read is never
// written over with an empty one.
let halted = false;

function halt() {
  halted = true;
}

// Every item type's body, built once before anything is drawn, so a body that
// breaks the spec stops the shell at start-up and is not found by whoever
// opens that window. Each type is given an item of its own, its stored
// properties seeded from what their types say a typical value is (so a list
// has an entry to be drawn), and the item is gone again afterwards. A body
// that cannot be built without a window is left out of the check, and said.
const bodyChecked = { checked: [], skipped: [] };
// `drawn: true` finds a card with no name by drawing the bodies off screen
// instead of reading what the controls declare (`cardName`): slower, and what
// the declarations are checked against (tests/card-names.browser.js).
function bodyProblems({ drawn = false } = {}) {
  const found = [];
  const designBefore = designProblems.length;
  bodyChecked.checked = [];
  bodyChecked.skipped = [];
  // An item made with what it owns (a writer is only drawn inside its
  // builder), and each of them built.
  const made = bodyProbes();
  const probes = made.probes;
  bodyChecked.skipped.push(...made.skipped);
  // Each body is built twice: as it comes, and with every switch it has turned
  // on (a body that holds something back until a switch -- the detailed
  // settings -- would otherwise never be built here, and a mistake in it only
  // found by whoever flips the switch).
  for (const pass of [0, 1])
  for (const item of probes) {
    const type = item.type;
    const def = ITEM_TYPES[type];
    try {
      made.seed(item, pass);
      const ctx = headlessCtx(item, def);
      const nodes = def.body(ctx.api, item, ctx);
      if (!bodyChecked.checked.includes(type)) bodyChecked.checked.push(type);
      // Every rule, the ones that build a control's descriptor too (presentation/checks.js). A drawn
      // check finds unnamed cards in the drawing instead of in the declarations.
      const mine = checkNodes(nodes, ctx, { full: true, unnamed: !drawn, more: controlSlotNodes });
      if (drawn) {
        const host = document.createElement("div");
        setUnnamedSink(mine);
        try {
          renderNodes(host, Array.isArray(nodes) ? nodes : [], ctx);
        } catch {
          // drawn later, by a window
        } finally {
          setUnnamedSink(null);
          try {
            teardownTree(host);
          } catch {
            // nothing of it is kept
          }
        }
      }
      for (const message of mine) found.push({ source: def.source || "core", message: `item type "${type}": ${message}` });
    } catch (error) {
      // A name that is not there is a mistake wherever the body is drawn; the
      // rest (a body that wants a window) is left to the window.
      if (error instanceof ReferenceError) found.push({ source: def.source || "core", message: `item type "${type}": its body throws ${error.message}${pass ? " (with its switches on)" : ""}` });
      else if (!bodyChecked.skipped.includes(type)) bodyChecked.skipped.push(type);
    }
  }
  // What the nodes said as they were built (a card, or a section, holding a section).
  for (const message of designProblems.slice(designBefore)) {
    if (!found.some((one) => one.message.includes(message))) found.push({ source: "core", message });
  }
  // The probes were never there.
  made.done();
  return found.filter((one, index, all) => all.findIndex((other) => other.message === one.message) === index);
}

function refreshAll(cause) {
  // Any redraw that is not a control's own write may follow a change nobody
  // recorded (an action, a plugin writing item.props): those draw whole windows.
  if (!(cause && cause.fromControl)) unknownChange = true;
  if (halted) return;
  // A control's write is under way: its onChange redraws once it is done. So is the links' settling: the redraw
  // that settles them draws next.
  if (writingControl || settlingLinks) return;
  // Something is waiting to be seen first (a sash coming in): this redraw comes after it.
  if (paintHold) {
    heldRedraw = true;
    return;
  }
  recordStep();
  if (deferringMs) {
    deferRedraw(deferringMs);
    return;
  }
  clearTimeout(deferredTimer);
  deferredSince = 0;
  refreshItems();
  saveSoon();
}

// What can wait until a change is on screen: a sash brought into a bay is drawn and painted first,
// and what else it touches -- the other windows, the undo step, the save -- follows once it has been
// (the frame after, or half a second on, for a page that is not being painted). `after` runs then, and any
// redraw asked for meanwhile runs once after it.
let paintHold = false;
let heldRedraw = false;
const heldAfter = [];

function holdForPaint(after) {
  if (after) heldAfter.push(after);
  if (paintHold) return;
  paintHold = true;
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    paintHold = false;
    for (const fn of heldAfter.splice(0)) {
      try {
        fn();
      } catch (error) {
        console.error(error);
      }
    }
    if (heldRedraw) {
      heldRedraw = false;
      // Whatever made it unrecorded already said so (unknownChange): the redraw itself is plain.
      refreshAll({ fromControl: true });
    }
  };
  requestAnimationFrame(() => setTimeout(release, 0));
  // A page that is not painted (a hidden tab) runs no frames: it waits no longer than this.
  setTimeout(release, 500);
}

// A redraw a typed-into control asked to put off (see onChange).
const DEFER_MAX_MS = 1500;

let deferredTimer = 0;

let deferredSince = 0;

let deferringMs = 0; // set while a typed-into control's write is under way

let writingControl = 0; // set while a control's write is under way (see onChange)
let settlingLinks = 0; // set while the links are brought up to date before a draw (see refreshItems)

// A control that is dragged (a slider) says `drawEvery` (ms) as well: what follows it is drawn that
// often while it moves, so a picture follows the handle; the undo step and the save still wait for
// the pause, being the dearest part (they read the whole workspace).
function deferRedraw(wait, every = 0) {
  const now = performance.now();
  if (!deferredSince) deferredSince = now;
  clearTimeout(deferredTimer);
  deferredTimer = setTimeout(() => {
    clearTimeout(liveTimer);
    liveTimer = 0;
    refreshAll({ fromControl: true });
  }, Math.max(0, Math.min(wait, deferredSince + DEFER_MAX_MS - now)));
  if (every > 0 && !liveTimer) {
    liveTimer = setTimeout(() => {
      liveTimer = 0;
      if (!halted && !writingControl) refreshItems();
    }, every);
  }
}

let liveTimer = 0;

const NOTICE_MS = 4000;

const noticeTimers = new Map();

function notify(windowId, said) {
  // What an action says, through items, may be a message: said here.
  const message = presentMessage(said);
  const el = windowEl(windowId);
  if (!el) return;
  const notice = el.querySelector('[data-role="notice"]');
  clearTimeout(noticeTimers.get(windowId));
  notice.textContent = message || "";
  notice.hidden = !message;
  if (!message) return;
  noticeTimers.set(
    windowId,
    setTimeout(() => {
      notice.hidden = true;
      notice.textContent = "";
    }, NOTICE_MS)
  );
}

// What a window is linked to, said in the item's bar, in a row of its own
// beside the way back and what is pinned: one state row (see
// paintStatusRow) -- the app's name for one link, "N apps" for more -- and
// behind its button the links themselves, one by one, as a screen of their
// own (`applinks`). Made again only when what it says changed.

// The bar is there while any of its rows has something in it.
function fitActionBar(bar) {
  if (!bar) return;
  const has = Array.from(bar.children).some((row) => !row.hidden && row.childElementCount > 0);
  if (bar.hidden === has) bar.hidden = !has;
}

function refreshLinkBar() {  // the links row of every action bar
  for (const ctx of mountedItems.values()) {
    const item = getItem(ctx.item.id);
    const el = ctx.element;
    if (!item || !el) continue;
    const links = presentItemLinks(item);
    const info = presentLinkSummary(links);
    const sig = info.signature;
    if (el.__linkSig === sig) continue;
    el.__linkSig = sig;
    const row = ctx.bar && ctx.bar.querySelector(":scope > .mu-action-bar-links");
    if (!row) continue;
    row.replaceChildren();
    if (!links.length) {
      fitActionBar(ctx.bar);
      continue;
    }
    const host = document.createElement("div");
    paintStatusRow(host, {
      name: info.name,
      text: info.text,
      lamp: info.lamp,
      onMore: () => openScreen(ctx.windowId, "applinks", { props: { host: item.id } }),
      moreTitle: t("mu.link.details"),
    });
    row.append(host);
    fitActionBar(ctx.bar);
  }
}

// Listening to what ports says (the ports module's event, through the bridge).

// What one part of the shell makes for another to use without importing it.
// kindNodes(...): the nodes that show a value by its kind -- made by the
// Preview item (items/preview.js, setKindNodes), used by plugins that show
// results. Nothing until it is set.
let kindNodesOf = null;
function setKindNodes(fn) {
  kindNodesOf = fn;
}
function kindNodes(...args) {
  return kindNodesOf ? kindNodesOf(...args) : [];
}

// ---- drawing again only what a change reaches --------------------------------------------------
// (docs/single-dom-module-proposal.md, "更新の単位"). Every write goes through values, which says
// which item and property it was; those are kept here until the next redraw.
const writtenKeys = new Set();
let unknownChange = true;
function noteWritten({ itemId, key }) {
  writtenKeys.add(`${itemId}|${key}`);
}

// The shape of a body: its nodes' kinds and keys, nested. A body of the same shape as the one on
// screen can be drawn again node by node; any other is drawn whole.
function shapeOf(nodes) {
  return JSON.stringify((nodes || []).filter(Boolean).map(function shape(node) {
    return [node.kind, String(node.key), (node.children || []).filter(Boolean).map(shape), (node.entries || []).length];
  }));
}

// What a node shows besides what it reads through a property, to tell whether it changed: its own
// words and literal values. Functions and the bound property (with its item) are left out.
const SKIPPED = new Set(["desc", "property", "item", "api", "owner", "def", "ctx", "children", "control", "onChange"]);
function literalOf(node) {
  try {
    return JSON.stringify(node, (key, value) => (typeof value === "function" || SKIPPED.has(key) ? undefined : value));
  } catch (error) {
    return null;
  }
}

// Whether a descriptor's property is one the change reached: written itself (or the property it
// stands inside), or read through from others (a derived value, which nobody writes).
function readsChanged(property, changed) {
  if (!property) return false;
  let root = property;
  while (root.owner) root = root.owner;
  if (property.params && property.params.read) return true;
  if (root.params && root.params.read) return true;
  const item = root.item || property.item;
  return Boolean(item) && changed.has(`${item.id}|${root.key}`);
}

// The nodes a control holds inside itself (a text card's declared views and slots): what they read is
// what the control reads too.
function heldNodes(node) {
  const p = node.params || {};
  const views = Array.isArray(p.viewNodes) ? p.viewNodes.flatMap((view) => view.layout || []) : [];
  const slots = p.slotNodes || {};
  const bars = Array.isArray(slots.bars) ? slots.bars.flat() : [];
  return [...views, ...(slots.body || []), ...bars].filter(Boolean);
}

function nodeReads(node, ctx, changed) {
  if (heldNodes(node).some((one) => nodeReads(one, ctx, changed) || (one.children || []).some((child) => child && nodeReads(child, ctx, changed)))) return true;
  // A value worked out from others (derived: its spec reads) may change with any of them.
  const reaches = (key) => changed.has(`${ctx.item.id}|${key}`) || Boolean(ctx.def.properties?.[key]?.read);
  // Arguments bound to properties (`binds`) are read as the control is drawn, so its node says only their
  // names: a changed one (a vector's `locked`, worked out from the lock) is a change of the control's too.
  const bindsReach = (params) =>
    Object.values(params?.binds || {}).flatMap((to) => (typeof to === "string" ? [to] : Object.values(to || {}))).some(reaches);
  if (node.kind === "control") {
    if (bindsReach(node.params)) return true;
    if (typeof node.bind === "string") return reaches(node.bind);
    return readsChanged(node.desc && node.desc.property, changed);
  }
  if (node.kind === "props") return (node.entries || []).some((entry) => entry && (readsChanged(entry.property, changed) || bindsReach(entry.params)));
  return false;
}

// Whether any of these nodes, or any node inside them, reads what changed.
function readsAnywhere(nodes, ctx, changed) {
  return (Array.isArray(nodes) ? nodes : []).some((one) => one && (nodeReads(one, ctx, changed) || readsAnywhere(one.children, ctx, changed)));
}

// Draw again, in place, the nodes of `nodes` the change reached; whether that was enough (false:
// draw the window whole). Only a declared item's body, of the same shape as the one on screen.
function redrawChanged(ctx, nodes, pinned, changed) {
  if (!changed || !ctx.def.redrawsByNode || pinned.length || !ctx.drawnNodes) return false;
  if (shapeOf(nodes) !== ctx.drawnShape) return false;
  const work = [];
  const walk = (next, before, parentPath) => {
    next.filter(Boolean).forEach((node, index) => {
      const old = before.filter(Boolean)[index];
      const path = [...parentPath, [node.kind, String(node.key)]];
      const children = (node.children || []).filter(Boolean);
      if (children.length) {
        // A container whose own words changed (a title, a hint) is drawn again with what it holds.
        const own = (one) => literalOf({ ...one, children: undefined, bar: undefined, bars: undefined });
        // Its bar is drawn with it: so when what is in the bar changed or reads the change (a card's
        // bar is always there, if empty, so being there says nothing).
        const barChanged = literalOf(node.bar) !== literalOf(old.bar) || literalOf(node.bars) !== literalOf(old.bars) ||
          readsAnywhere(node.bar, ctx, changed);
        if (own(node) !== own(old) || barChanged) work.push([path, node]);
        else walk(children, (old.children || []), path);
        return;
      }
      // What a control is handed besides its value (its parameters, some read from other items: what the items
      // a text composer is connected to offer) is looked at too: it may change with no write to this item.
      if (nodeReads(node, ctx, changed) || literalOf(node) !== literalOf(old) || literalOf(node.desc?.params) !== literalOf(old.desc?.params)) work.push([path, node]);
    });
  };
  try {
    walk(nodes, ctx.drawnNodes, []);
    for (const [path, node] of work) if (!redrawNodeAt(ctx.root, path, node, ctx)) return false;
  } catch (error) {
    console.warn("[mullion] drawing again by node failed; the window is drawn whole:", error);
    return false;
  }
  return true;
}

// What the node drawing said changed (view.js's "change", handed over inside render:
// a module does not listen to itself through the bridge): a changed view is drawn.
function viewChanged(change) {
  if (change && change.redraw) refreshAll();
}

// One node of an item's body drawn again in its window, by its path (see redrawNodeAt).
// Whether the window has the item mounted and the path led to a node.
function redrawNode(windowId, path, node) {
  const ctx = mountedItems.get(windowId);
  if (!ctx || !ctx.root) return false;
  return redrawNodeAt(ctx.root, path, node, ctx);
}

export {
  redrawNode,
  viewChanged,
  wireMount,
  refreshLayoutReaders,
  onDesignProblem,
  pickedType,
  expandOf,
  mountedItems,
  trailKeyOf,
  mountItem,
  askTails,
  askIn,
  askNear,
  unmountItem,
  actionWindow,
  unmountAllItems,
  bayAxis,
  applyGroupTints,
  unwrapSoleSection,
  detachBodies,
  letGoBody,
  attachBodies,
  settleBodies,
  itemKeys,
  refreshItem,
  presetOpeners,
  setPresetOpener,
  paintPresetButtons,
  currentDrawSerial,
  refreshItems,
  halt,
  bodyChecked,
  bodyProblems,
  refreshAll,
  DEFER_MAX_MS,
  deferRedraw,
  NOTICE_MS,
  noticeTimers,
  notify,
  fitActionBar,
  refreshLinkBar,
  setKindNodes,
  kindNodes,
  listen,
};

/* Mullion -- the built-in controls.
 *
 * A control is the UI half of a property: it draws something and writes
 * back through the property's methods. It declares the methods it needs
 * (`needs`) and any parameters it cannot work without (`requiresParams`),
 * and validateRegistry() refuses a pairing that does not fit.
 *
 * These live in the shell rather than in plugins on purpose. A plugin that
 * reuses them gets the house style for free; one that writes its own DOM is
 * the only way a layout starts looking like two different applications.
 *
 * Each control gets a descriptor: {key, label, params, value, property}
 * where `property` is the bound accessor from the registry.
 */

import { CONTROLS, ICONS, ITEM_TYPES, registerControl, document, window, getComputedStyle, MutationObserver, ResizeObserver, requestAnimationFrame, languages, followActions, badgeActions, presentTooLarge, fetchPicture, unlinkIfLinked, pictureMime, describeProperty, presentPort, VALUE_TYPES } from "./deps.js";
import { diffChildren, setValue, stepperButton, withVerb } from "./parts.js";

import { TEXTCARD_DEFAULTS, TEXTCARD_FEATURES, ZOOM_MAX, ZOOM_MIN, buildFeatures, updateFeatures } from "./textfeatures.js";
import { buildMarks } from "./textmarks.js";
import { language, t } from "./deps.js";
import { animateCardResize, cardIsShrunk, cardToolBar, closeHint, fitCardHead, buildCardHead, foldIcon, hasCardSize, iconMarkup, openPopup, paintCardTools, setCardShrunk, setCardSizeClass, syncPortBadge, syncPresets, viewHooks, releaseTool } from "./view.js";
import { openValuePicker } from "./pickers.js";
import { attachPort, attachSink } from "./portdrag.js";
import { BADGE_CARD } from "./badgecard.js";
import { look } from "./look.js";
import { mediaPlayer } from "./mediaplayer.js";

// The address of one picture of an image list: an entry the list keeps ({ id, value: { src } }), a picture or an
// address.
const pictureSrc = (one) => {
  const held = one && typeof one === "object" && typeof one.id === "string" && "value" in one && Object.keys(one).length === 2 ? one.value : one;
  return held && typeof held === "object" ? String(held.src || "") : String(held || "");
};

// Shown large or small: what the card was told (a property's), else the
// saved card choice, else the instance's or control's default.
function fullOf(p, key, controlDefault) {
  if (typeof p.full === "boolean") return p.full;
  if (hasCardSize(key)) return !cardIsShrunk(key);
  if (typeof p.defaultFull === "boolean") return p.defaultFull;
  return controlDefault !== false;
}

// Where a card's grip takes it from: the port the host handed it, else its
// own property. Only an address counts as handed -- a property spec's
// `port: "text"` is the kind it carries, not where it is, and was taken for
// one.
export function cardPortOf(desc) {
  const given = desc.params.port;
  if (given && typeof given === "object") return given;
  const item = desc.property && desc.property.item;
  return item ? { item: item.id, key: desc.property.key } : null;
}

// A card's action bar is always installed immediately after its shared header
// (or first for a card whose bar is its header). Callers only fill it.
export function cardBar(card) {
  if (!card || !card.classList.contains("mu-card")) throw new Error("an action bar needs a card");
  const existing = card.querySelector(":scope > .mu-action-bar");
  if (existing) return existing;
  const bar = document.createElement("div");
  bar.className = "mu-action-bar";
  const header = card.querySelector(":scope > .mu-card-bar");
  if (header) header.after(bar);
  else card.prepend(bar);
  return bar;
}

// The bar's rows, one above the other, as the item's own bar has them: `key`
// names a row (made when first asked for, in the order asked), `thirds` lays
// it out as start / middle / end (`mu-action-bar-start`, `-middle`, `-end`,
// which the caller fills). The first row stacks the bar.
// A layer over a textarea that lies its characters where the textarea does (see slots().mirror).
function textMirror(area, layer, inner) {
  layer.classList.add("mu-textmirror");
  // It moves with the text as the text scrolls.
  area.addEventListener("scroll", () => {
    inner.style.transform = `translate(${-area.scrollLeft}px, ${-area.scrollTop}px)`;
  });
  return () => {
    const own = getComputedStyle(area);
    Object.assign(layer.style, {
      left: `${area.offsetLeft}px`,
      top: `${area.offsetTop}px`,
      width: `${area.offsetWidth}px`,
      height: `${area.offsetHeight}px`,
      display: area.hidden ? "none" : "",
    });
    Object.assign(inner.style, {
      width: `${area.clientWidth}px`,
      font: own.font,
      letterSpacing: own.letterSpacing,
      lineHeight: own.lineHeight,
      tabSize: own.tabSize,
      padding: own.padding,
      whiteSpace: area.wrap === "off" ? "pre" : "pre-wrap",
      transform: `translate(${-area.scrollLeft}px, ${-area.scrollTop}px)`,
    });
    return `${area.value}\u0000${own.font}\u0000${area.clientWidth}\u0000${own.padding}\u0000${area.wrap}`;
  };
}

// `fold`: the row keeps to one line, and its buttons fold into a menu button where they do not fit (foldBarRow).
export function cardBarRow(card, key, { thirds = false, fold = false } = {}) {
  const bar = cardBar(card);
  bar.classList.add("is-stack");
  const found = [...bar.children].find((one) => one.dataset.row === key);
  if (found) return found;
  const row = document.createElement("div");
  row.className = `mu-action-bar-row${thirds ? " is-thirds" : ""}${fold ? " is-fold" : ""}`;
  row.dataset.row = key;
  bar.append(row);
  if (fold) foldBarRow(row);
  return row;
}

// A row of a card's bar that is too narrow for its buttons folds them, from the end, into a menu button at its
// end (as a card's header does): each entry of the menu presses the real button. Fitted again when the row's
// width or what is in it changes. Buttons in a card the row holds (a side card's grip) stay. A toggle (segments)
// folds whole: its choices are entries of the menu, the chosen one marked. What is no button (a search box) stays.
export function foldBarRow(row) {
  if (typeof ResizeObserver !== "function" || row.__foldWired) return;
  row.__foldWired = true;
  // One line: what does not fit folds, nothing wraps.
  row.classList.add("is-fold");
  const more = document.createElement("button");
  more.type = "button";
  more.className = "mu-icon-button mu-bar-more";
  more.title = t("mu.action.moreButtons");
  more.innerHTML = iconMarkup("menu");
  more.hidden = true;
  more.addEventListener("click", (event) => {
    event.stopPropagation();
    const list = document.createElement("div");
    // A toggle is one line of the menu: its choices side by side, as in the bar, the chosen one lit.
    for (const unit of (row.__folded || []).filter((one) => one.matches(".mu-segments"))) {
      const line = document.createElement("div");
      line.className = "mu-segments mu-bar-menu-toggle";
      for (const real of unit.querySelectorAll(".mu-segment")) {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = `mu-segment has-icon${real.classList.contains("is-active") ? " is-active" : ""}`;
        choice.title = real.title;
        const icon = real.querySelector(".bi");
        choice.append(
          Object.assign(document.createElement("i"), { className: icon && !icon.hidden ? icon.className : "bi", hidden: !icon || icon.hidden }),
          Object.assign(document.createElement("span"), { className: "mu-segment-label", textContent: real.title || real.textContent })
        );
        choice.addEventListener("click", (inner) => {
          inner.stopPropagation();
          real.click();
          // The choice made shows at once, the menu staying open for the other toggles.
          for (const one of line.children) one.classList.toggle("is-active", one === choice);
        });
        line.append(choice);
      }
      list.append(line);
    }
    const reals = (row.__folded || []).filter((one) => one.matches("button"));
    for (const real of reals) {
      const entry = document.createElement("button");
      entry.type = "button";
      entry.className = `mu-title-menu-item${real.classList.contains("is-active") || real.getAttribute("aria-pressed") === "true" ? " is-active" : ""}`;
      entry.disabled = real.disabled;
      const icon = real.querySelector(".bi");
      entry.append(
        Object.assign(document.createElement("i"), { className: icon ? icon.className : "bi" }),
        Object.assign(document.createElement("span"), { textContent: real.title || real.textContent })
      );
      entry.addEventListener("click", (inner) => {
        inner.stopPropagation();
        closeHint();
        real.click();
      });
      list.append(entry);
    }
    openPopup(more, list, "mu-title-menu");
  });
  let fitting = false;
  const fit = () => {
    if (fitting || !row.isConnected) return;
    fitting = true;
    try {
      if (more.parentElement !== row || more !== row.lastElementChild) row.append(more);
      for (const one of row.__folded || []) one.classList.remove("is-bar-folded");
      more.hidden = true;
      // First the words go (toggles to their icons), then what still does not fit folds.
      row.classList.remove("is-tight");
      if (row.scrollWidth > row.clientWidth + 1) row.classList.add("is-tight");
      // What folds, in order: each button, or a toggle as one.
      const buttons = [
        ...new Set(
          [...row.querySelectorAll("button")]
            .filter((one) => {
              const inCard = one.closest(".mu-card");
              return one !== more && !one.hidden && !(inCard && row.contains(inCard));
            })
            .map((one) => one.closest(".mu-segments") || one)
        ),
      ];
      const over = () => row.scrollWidth > row.clientWidth + 1;
      const folded = [];
      if (over()) {
        more.hidden = false;
        for (let at = buttons.length - 1; at >= 0 && over(); at -= 1) {
          buttons[at].classList.add("is-bar-folded");
          folded.unshift(buttons[at]);
        }
        // One toggle in the menu takes the others with it: the ways of showing are found in one place.
        if (folded.some((one) => one.matches(".mu-segments"))) {
          for (const one of buttons) {
            if (one.matches(".mu-segments") && !folded.includes(one)) {
              one.classList.add("is-bar-folded");
              folded.push(one);
            }
          }
          folded.sort((a, b) => buttons.indexOf(a) - buttons.indexOf(b));
        }
      }
      row.__folded = folded;
      more.hidden = !folded.length;
    } finally {
      fitting = false;
    }
  };
  // Fitted on the next frame, once for whatever asked: fitting inside the watcher's own call changes what it
  // watches, which the browser would leave unanswered.
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fit();
    });
  };
  const watcher = new ResizeObserver(later);
  watcher.observe(row);
  const card = row.closest(".mu-card");
  if (card) watcher.observe(card);
  new MutationObserver(later).observe(row, { childList: true, subtree: true });
}

// A bar in thirds (start, middle, end) too narrow for all three: the middle stays, centred, and the start and the
// end go together behind one menu button at the end. The button opens them, as they are, one above the other
// under the bar (they stay the bar's own parts: a select in them is the same select). How wide the bar must be
// then is the middle and, on each side of it, the button (frames' barLeast reads `is-sides`).
export function foldBarSides(bar) {
  if (typeof ResizeObserver !== "function" || bar.__sidesWired) return;
  bar.__sidesWired = true;
  bar.classList.add("is-sides");
  const more = document.createElement("button");
  more.type = "button";
  more.className = "mu-icon-button mu-bar-more mu-bar-sides-more";
  more.title = t("mu.action.moreButtons");
  more.innerHTML = iconMarkup("menu");
  more.hidden = true;
  const sides = () => [bar.querySelector(":scope > .mu-action-bar-start"), bar.querySelector(":scope > .mu-action-bar-end")].filter(Boolean);
  const place = () => {
    const at = more.getBoundingClientRect();
    let top = at.bottom + 4;
    const right = Math.max(4, window.innerWidth - at.right);
    const shown = sides().filter((side) => side.childElementCount);
    // One menu to look at: the two as wide as the wider.
    for (const side of shown) side.style.minWidth = "";
    const wide = Math.max(0, ...shown.map((side) => side.getBoundingClientRect().width));
    for (const side of shown) {
      Object.assign(side.style, { top: `${Math.round(top)}px`, right: `${Math.round(right)}px`, minWidth: `${Math.ceil(wide)}px` });
      top += side.getBoundingClientRect().height + 2;
    }
  };
  const close = () => {
    if (!bar.classList.contains("is-sides-open")) return;
    bar.classList.remove("is-sides-open");
    for (const side of sides()) side.style.top = side.style.right = side.style.minWidth = "";
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", escape, true);
  };
  const outside = (event) => {
    if (event.target === more || more.contains(event.target) || sides().some((one) => one.contains(event.target))) return;
    close();
  };
  const escape = (event) => {
    if (event.key === "Escape") close();
  };
  more.addEventListener("click", (event) => {
    event.stopPropagation();
    if (bar.classList.contains("is-sides-open")) return close();
    closeHint();
    bar.classList.add("is-sides-open");
    place();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
  });
  let fitting = false;
  const fit = () => {
    if (fitting || !bar.isConnected) return;
    fitting = true;
    try {
      if (more.parentElement !== bar || more !== bar.lastElementChild) bar.append(more);
      const open = bar.classList.contains("is-sides-open");
      // Measured whole: each side as wide as it would be, the middle between them.
      bar.classList.remove("is-sides-folded", "is-sides-open");
      const [start, end] = [bar.querySelector(":scope > .mu-action-bar-start"), bar.querySelector(":scope > .mu-action-bar-end")];
      const middle = bar.querySelector(":scope > .mu-action-bar-middle");
      const filled = Boolean(start?.childElementCount || end?.childElementCount);
      const side = Math.max(start?.scrollWidth || 0, end?.scrollWidth || 0);
      const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
      const need = (middle?.scrollWidth || 0) + 2 * (side + gap);
      const folded = bar.classList.contains("is-thirds") && filled && need > bar.clientWidth + 1;
      bar.classList.toggle("is-sides-folded", folded);
      more.hidden = !folded;
      if (folded && open) {
        bar.classList.add("is-sides-open");
        place();
      } else if (open) close();
    } finally {
      fitting = false;
    }
  };
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fit();
    });
  };
  const watcher = new ResizeObserver(later);
  watcher.observe(bar);
  new MutationObserver(later).observe(bar, { childList: true, subtree: true });
  later();
}

function paintTextCardSlots(el, desc, full) {
  if (!desc.renderNodes) return;
  const { body = [], bars = [], lead = [], tools = [] } = desc.params.slotNodes || {};
  if (!el.__declaredSlots && !body.length && !bars.some((row) => row.length) && !lead.length && !tools.length) return;
  const hosts = el.__declaredSlots ||= new Map();
  const slots = BUILT_IN.texteditor.slots(el);
  const groups = new Map([["lead", lead], ["tools", tools]]);
  for (const [name, buttons] of groups) {
    let holder = hosts.get(name);
    if (!buttons.length) {
      holder?.remove();
      hosts.delete(name);
      continue;
    }
    if (!holder) {
      const primary = name === "lead";
      holder = Object.assign(document.createElement("span"), { className: primary ? "mu-nodecard-lead" : "mu-nodecard-tools" });
      if (primary) slots.lead(holder);
      else slots.tools(holder);
      hosts.set(name, holder);
    }
    paintCardTools(holder, buttons, name === "lead");
  }
  slots.fit();
  const layouts = new Map([["body", body], ...bars.map((nodes, index) => [`bar-${index}`, nodes])]);
  for (const [name, host] of hosts) {
    if (groups.has(name) || layouts.get(name)?.length) continue;
    desc.renderNodes(host, [], name);
    const parent = host.parentElement;
    host.remove();
    if (name !== "body" && parent && !parent.childNodes.length) parent.remove();
    hosts.delete(name);
  }
  for (const [name, nodes] of layouts) {
    if (!nodes.length) continue;
    let host = hosts.get(name);
    if (!host) {
      if (name === "body") {
        host = document.createElement("div");
        host.className = "mu-textcard-slot-body";
        slots.body(host);
      } else {
        host = cardBarRow(el, `declared:${name}`);
      }
      host.classList.add("mu-textcard-declared-slot");
      hosts.set(name, host);
    }
    desc.renderNodes(host, nodes, name);
    host.hidden = !full;
  }
}

// Editing a card with marks, or reading what it comes to: two icons at the end of its bar.
function paintMarkModes(el, desc, key, previewing, full) {
  let ui = el.__markModes;
  if (!key) {
    if (ui) ui.row.hidden = true;
    return;
  }
  const selector = {
    params: { labels: "none", align: "end" },
    value: previewing ? "preview" : "edit",
    property: {
      options: () => [
        { value: "edit", label: t("mu.view.edit"), icon: "pencil" },
        { value: "preview", label: t("mu.view.preview"), icon: "eye" },
      ],
    },
  };
  if (!ui) {
    const row = cardBarRow(el, "marks:mode");
    const segments = CONTROLS.segments.render(selector, (value) => {
      if (setCardShrunk(ui.key, value === "preview")) BUILT_IN.texteditor.update(el, el.__markDesc);
    });
    segments.setAttribute("role", "group");
    row.append(segments);
    ui = el.__markModes = { row, segments };
  } else CONTROLS.segments.update(ui.segments, selector);
  ui.key = key;
  ui.segments.setAttribute("aria-label", t("mu.control.textcardViews"));
  ui.row.hidden = !full;
}

function paintTextCardViews(el, desc, selected, full) {
  const views = desc.params.viewNodes || [];
  let ui = el.__declaredViews;
  if (!views.length || !desc.renderNodes) {
    if (!ui || !desc.renderNodes) return;
    desc.renderNodes(ui.body, [], ["view", ui.key]);
    ui.body.remove();
    const bar = ui.row.parentElement;
    ui.row.remove();
    if (bar && !bar.childNodes.length) bar.remove();
    delete el.__declaredViews;
    return;
  }
  const selector = {
    // Icons alone when every view has one (a toggle in the bar); the word stays only where one has none.
    params: views.every((view) => view.icon) ? { labels: "none", align: "end" } : { labels: "all" },
    value: selected.key,
    property: { options: () => views.map(({ key, label, icon }) => ({ value: key, label, icon })) },
  };
  if (!ui) {
    const row = cardBarRow(el, "declared:views");
    const segments = CONTROLS.segments.render(selector, (key) => {
      if (ui.desc.params.viewNodes.some((view) => view.key === key)) ui.desc.set("view", key);
    });
    segments.setAttribute("role", "group");
    const body = Object.assign(document.createElement("div"), { className: "mu-textcard-view-body" });
    BUILT_IN.texteditor.slots(el).body(body);
    row.append(segments);
    ui = el.__declaredViews = { row, segments, body };
  } else CONTROLS.segments.update(ui.segments, selector);
  ui.desc = desc;
  ui.segments.setAttribute("aria-label", t("mu.control.textcardViews"));
  ui.row.hidden = !full || views.length < 2;
  if (ui.key !== selected.key && ui.key !== undefined) desc.renderNodes(ui.body, [], ["view", ui.key]);
  ui.key = selected.key;
  desc.renderNodes(ui.body, selected.layout || [], ["view", selected.key]);
  ui.body.hidden = !full || !selected.layout;
}


// A card with its header down its left side -- the grip at the top of a
// narrow strip, the card's own things beside it, centred -- for a plugin's
// DOM: the same look as a `NODES.card` with `side`, which only the shell's
// node renderer can make. Returns {card, head, grip, body}; the caller fills
// `body` and says what the grip carries with `attachPort(card, grip, port)`
// (none: the grip is there and says so when held). `prefix` names the card's
// own classes.
// The frame of a card a control draws itself (the card's box: its border, ground and corners), with its own
// classes in `prefix`. What goes in it -- a header (buildCardHead), a bar (cardBar), a body -- is the control's.
export function cardFrame(prefix = "") {
  return Object.assign(document.createElement("div"), { className: `mu-card${prefix ? ` ${prefix}` : ""}` });
}

// A grip on its own -- over a picture, at the edge of a tile -- for what is not a card with a header: say
// what it carries with attachPort(holder, grip, port).
export function partGrip(className = "") {
  const grip = Object.assign(document.createElement("button"), { type: "button", className: `mu-icon-button mu-port-grip${className ? ` ${className}` : ""}`, title: t("mu.port.grip") });
  grip.append(Object.assign(document.createElement("i"), { className: "bi bi-grip-vertical" }));
  return grip;
}

// A button of the shell's: its icon (and its words, for a primary one), a small second icon as a badge,
// `className` for the control's own hooks. `run(button)` on a press, which goes no further.
// `add: true` is the shell's add button (a list's "add ..."), with its words.
export function partButton(given = {}) {
  const { icon = "", label = "", title = "", primary = false, add = false, badge = "", className = "", disabled = false, run = null } = withVerb(given);
  const base = add ? "mu-add" : `mu-icon-button${primary ? " is-primary" : ""}`;
  const button = Object.assign(document.createElement("button"), { type: "button", className: `${base}${className ? ` ${className}` : ""}`, title, disabled });
  if (icon) button.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[icon] || icon}` }));
  if (badge) button.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[badge] || badge} mu-icon-badge` }));
  // Words on it only where it is the primary or an add button (a verb's name is otherwise its tooltip).
  if (primary || add || (label && !given.verb)) button.append(Object.assign(document.createElement("span"), { className: "mu-button-label", textContent: label }));
  if (title) button.setAttribute("aria-label", title);
  if (run) {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      run(button);
    });
  }
  return button;
}

// A pager -- first, previous, "n/N", next, last -- painted into `row` (a bar row laid out in thirds, from
// cardBarRow or partPager): `page` of `pages` (1-based), `go(index)` turns to a page (0-based).
export function paintPager(row, page, pages, go) {
  const said = `${page}/${pages}`;
  if (row.__said === said) return;
  row.__said = said;
  const step = (name, verb, to) => partButton({ verb, title: t(`mu.list.page.${name}`), disabled: to === page, run: () => go(to - 1) });
  const middle = Object.assign(document.createElement("div"), { className: "mu-action-bar-middle" });
  middle.append(
    step("first", "first", 1),
    step("previous", "prev", Math.max(1, page - 1)),
    Object.assign(document.createElement("span"), { className: "mu-readout mu-pager-page", textContent: said, title: t("mu.list.page") }),
    step("next", "next", Math.min(pages, page + 1)),
    step("last", "last", pages)
  );
  row.replaceChildren(Object.assign(document.createElement("div"), { className: "mu-action-bar-start" }), middle, Object.assign(document.createElement("div"), { className: "mu-action-bar-end" }));
}

// A bar of its own for a pager, where there is no card to give one a row (paintPager fills it).
export function partPager() {
  return Object.assign(document.createElement("div"), { className: "mu-action-bar mu-action-bar-row is-thirds" });
}

// The line a card shows when it has nothing to show: `text`.
export function partEmpty(text = "") {
  return Object.assign(document.createElement("div"), { className: "mu-empty", textContent: text });
}

export function buildSideCard(prefix = "mu-sidecard") {
  const make = (tag, className) => Object.assign(document.createElement(tag), { className });
  const card = make("div", `mu-card mu-sidecard ${prefix}`);
  const head = make("div", "mu-sidecard-head mu-card-bar");
  const grip = make("button", "mu-icon-button mu-port-grip");
  grip.type = "button";
  grip.append(make("i", "bi bi-grip-vertical"));
  grip.title = t("mu.port.grip");
  head.append(grip);
  const body = make("div", "mu-sidecard-body");
  card.append(head, body);
  attachPort(card, grip, null);
  return { card, head, grip, body };
}

// A picture's or a recording's presets where its port is no whole property of an item (an entry, a field, a
// value a screen holds): the chooser over the value it is drawn from. Undefined leaves them to the port.
function ownPresets(desc, port, input) {
  if (Object.prototype.hasOwnProperty.call(desc.params, "onPresets") && desc.params.onPresets === null) return null;
  if (port && !(port.path && port.path.length)) return undefined;
  return input ? (anchor) => openValuePicker(desc, anchor) : null;
}

// What the header says now: the grip's port, its name, what the card
// follows, whether it can be removed here, and shrink -- `size` is
// {full, title, toggle}. Resolves to what it follows (or null).
// `presets` opens the card's presets: (anchor) => ..., null for none; left out, those of the
// property the port is (`presetsReadonly`: only to be kept as one, for a card that takes nothing in).
export function syncCardHead(host, parts, { port = null, name = "", onDiscard = null, size, sizeKey = "", place = "", type = "", presets, presetsReadonly = false } = {}) {
  const { grip, label, link, discard, size: sizeButton } = parts;
  discard.hidden = !onDiscard;
  // The close button means the card itself goes, and only an element of a list has one. A card that
  // holds a property's value (not an entry) lets it go with the primary "Remove" button instead (releaseTool).
  const releasing = Boolean(onDiscard) && Boolean(port && port.item) && !presentPort(port).entry;
  discard.classList.toggle("is-primary", releasing);
  let word = discard.querySelector(":scope > .mu-button-label");
  if (releasing) {
    if (!word) discard.append((word = Object.assign(document.createElement("span"), { className: "mu-button-label" })));
    const release = withVerb({ verb: "release" });
    word.textContent = release.label;
    discard.firstElementChild.className = `bi bi-${release.icon}`;
  } else {
    if (word) word.remove();
    discard.firstElementChild.className = `bi bi-${ICONS.close || "close"}`;
  }
  discard.title = releasing ? t("mu.verb.release") : t("mu.action.discard");
  if (grip) {
    attachPort(host, grip, port);
    grip.title = t("mu.port.grip");
  }
  // The title of a card is the name of the type of the value in it (a property's label stands outside the
  // card, as a row's does). An entry of a list has a name of its own (`desc.head`, given by the shell), and a
  // list is named by what it holds; `type` is the value's type where no port says it.
  const title = (port && port.item ? presentPort(port).typeName : !name && type && VALUE_TYPES[type]?.label ? t(VALUE_TYPES[type].label) : "") || name || "";
  if (label.textContent !== title) label.textContent = title;
  label.hidden = !title;
  // The type is not a name of its own: it does not tell this card from another (see checkCardsNamed).
  label.classList.toggle("is-type", Boolean(title) && title !== name);
  const follow = followActions(port);
  const badge = badgeActions(port);
  syncPortBadge(link, badge?.following || null, badge?.stop || null);
  const opens = presets !== undefined ? presets : host.__presets || (port ? viewHooks.portPresets(port, { readonly: presetsReadonly }) : null);
  // The item's own presets, on the card of a control that is the whole item (nodekinds paintRootPresets).
  const presetPort = presets === undefined && host.__presets && host.__presetsPort ? host.__presetsPort : port;
  if (parts.presets) syncPresets(parts.presets, opens, presetPort);
  host.classList.toggle("is-linked", Boolean(follow));
  // Every card can be shrunk: the shell's own size (below) unless the control says how (`size`), or says
  // it cannot (`size: null`).
  if (size === undefined) size = autoSize(host, parts, port, sizeKey || (place ? `card:${place}` : ""));
  else host.classList.remove("has-auto-size");
  sizeButton.hidden = !size;
  if (size) {
    const icon = foldIcon(!size.full);
    if (sizeButton.firstElementChild.className !== icon) sizeButton.firstElementChild.className = icon;
    sizeButton.title = size.title;
    // `toggle` is pressed while the card is `full`: shrinking is what it
    // does then (setCardShrunk(key, full)), growing when it is shrunk.
    sizeButton.onclick = (event) => {
      event.stopPropagation();
      size.toggle();
    };
  }
  // A header is the shell's card header whoever built it (row, grip first, folding buttons).
  if (parts.head) fitCardHead(parts.head);
  return follow?.following || null;
}

// The shell's own shrinking of a card whose control does not say how: the card wears `is-shrunk` and
// `has-auto-size`, which hides all but its header (and what the control marks `is-kept-shrunk`). Kept
// where the card's place is known -- the key the control gives, or where it stands (`place`, its desc's), else its
// port -- else while it is drawn.
function autoSize(host, parts, port, sizeKey) {
  host.classList.add("has-auto-size");
  const key = sizeKey || (port && port.item ? `card:${port.item}:${port.key}:${(port.path || []).join(".")}` : "");
  const read = () => (key ? cardIsShrunk(key) : Boolean(host.__shrunk));
  const shrunk = read();
  setCardSizeClass(host, shrunk);
  return {
    full: !shrunk,
    title: t(shrunk ? "mu.action.growCard" : "mu.action.shrinkCard"),
    toggle: () => {
      const next = !read();
      if (key) setCardShrunk(key, next);
      else host.__shrunk = next;
      setCardSizeClass(host, next);
      const button = parts.size;
      button.firstElementChild.className = foldIcon(next);
      button.title = t(next ? "mu.action.growCard" : "mu.action.shrinkCard");
    },
  };
}

// What a media card is told about its kind: what it takes in, how big, the
// player it shows, the words it says and the port kind it carries.
const MEDIA = {
  audio: {
    kind: "audio",
    label: "mu.control.audiocard",
    writes: true,
    accept: "audio/*,.wav,.mp3,.m4a,.flac,.ogg",
    maxBytes: 60 * 1024 * 1024,
    types: { wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/mp4", webm: "audio/webm" },
    player: () => mediaPlayer("audio"),
    saveAs: { name: "voice", ext: /\.(mp3|ogg|flac|m4a|weba|wav)(\?|$)/i, fallback: ".wav" },
    words: {
      notIt: "mu.value.notAudio",
      drop: "mu.value.dropAudioHere",
      reading: "mu.value.readingAudio",
      pick: "mu.action.pickAudio",
      clear: "mu.action.clearAudio",
      save: "mu.action.saveAudio",
      type: "mu.vtype.audio",
    },
  },
  video: {
    kind: "video",
    label: "mu.control.videocard",
    writes: true,
    accept: "video/*,.mkv,.mov",
    maxBytes: 400 * 1024 * 1024,
    types: { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska" },
    // Muted and looping: it is shown to be recognised, not watched.
    player: () => mediaPlayer("video", { muted: true, loop: true }),
    saveAs: { name: "video", ext: /\.(mp4|m4v|webm|mov|mkv)(\?|$)/i, fallback: ".mp4" },
    words: {
      notIt: "mu.value.notVideo",
      drop: "mu.value.dropVideoHere",
      reading: "mu.value.readingVideo",
      pick: "mu.action.pickVideo",
      clear: "mu.action.clearVideo",
      save: "mu.action.saveVideo",
      type: "mu.vtype.video",
    },
  },
};

// The media type of a file the browser may not name (a .mkv, a .m4a), by
// kind and extension; "" when it is not of that kind.
function mediaTypeOf(media, file) {
  if (file.type && file.type.startsWith(`${media.kind}/`)) return file.type;
  return media.types[String(file.name || "").split(".").pop().toLowerCase()] || "";
}

// The audio and the video card, as the image card: one drawing, shown (`audiocard`, `videocard`) or as an input
// (`audioinput`, `videoinput`), fixed where it is registered.
function mediaCard(name, media, input) {
  const self = () => BUILT_IN[name];
  return {
    label: input ? `mu.control.${media.kind}input` : media.label,
    writes: input,
    standalone: true,
    params: {
      src: { type: "string", bind: "read" },
      port: { type: "data" },
      empty: { type: "label" },
      busy: { type: "boolean", bind: "read" },
      emptyAction: { type: "action" },
      onClear: { type: "action" },
      name: { type: "string", bind: "readwrite", state: true },
      onName: { type: "action" },
      onPresets: { type: "action" },
      filename: { type: "string", bind: "read" },
      full: { type: "boolean", bind: "readwrite", state: true },
      onFull: { type: "action" },
      onDiscard: { type: "action" },
      defaultFull: { type: "boolean" },
      // Drawn as the body of a card someone else makes (an output card, the Preview's): no header or frame of
      // its own; its upload or remove and its save are offered on that card's header (`__cardTools`).
      inCard: { type: "boolean" },
    },
    defaultFull: true,
    sampleParams: { src: "" },

    mount(host, desc, onChange) {
      host.classList.add("mu-card", "mu-imagecard", "mu-mediacard", `mu-${media.kind}card`);
      host.__onChange = onChange || null;
      const button = (className, iconName) => {
        const one = document.createElement("button");
        one.type = "button";
        one.className = `mu-icon-button ${className}`;
        one.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[iconName] || iconName}` }));
        return one;
      };
      const act = button("is-primary mu-imagecard-act", "play-fill");
      act.append(Object.assign(document.createElement("span"), { className: "mu-button-label" }));
      const save = button("mu-mediacard-save", "download");
      const parts = buildCardHead("mu-imagecard", {
        lead: [act],
        onDiscard: () => {
          const run = host.__desc && host.__desc.params.onDiscard;
          if (run) run();
        },
      });
      const head = parts.head;

      const stage = Object.assign(document.createElement("div"), { className: "mu-mediacard-stage" });
      const player = media.player();
      const note = Object.assign(document.createElement("span"), { className: "mu-mediacard-note" });
      stage.append(player.el, note);
      const facts = Object.assign(document.createElement("div"), { className: "mu-imagecard-facts" });
      const file = input ? Object.assign(document.createElement("input"), { type: "file", accept: media.accept, hidden: true }) : null;
      host.append(head, stage, facts, ...(file ? [file] : []));
      cardToolBar(head, [save]);
      host.__card = { ...parts, act, save, stage, player, note, facts };

      // Only an input takes a file in: chosen, dropped.
      if (input) {
        // A file taken in: read here, kept as a file where the item may keep
        // one (its address is what it holds), refused with a note when it is
        // too big or not of this kind.
        const take = async (chosen) => {
          if (!chosen || !host.__input) return;
          const d = host.__desc;
          const type = mediaTypeOf(media, chosen);
          if (!type) {
            note.hidden = false;
            note.textContent = t(media.words.notIt, { name: chosen.name });
            return;
          }
          if (chosen.size > media.maxBytes) {
            note.hidden = false;
            note.textContent = presentTooLarge(chosen.size, media.maxBytes);
            return;
          }
          host.__reading = true;
          note.hidden = false;
          note.textContent = t(media.words.reading);
          try {
            const dataUrl = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error || new Error("read failed"));
              reader.readAsDataURL(type === chosen.type ? chosen : new Blob([chosen], { type }));
            });
            const keep = d.api && d.api.store && d.api.store.keepFile;
            const address = keep ? await d.api.store.keepFile(dataUrl).catch(() => dataUrl) : dataUrl;
            if (d.params.onName) d.params.onName(chosen.name || "");
            else if (d.set) d.set("name", chosen.name || "");
            host.__nameFor = address;
            host.__reading = false;
            self().write(host, address);
          } catch (error) {
            host.__reading = false;
            note.hidden = false;
            note.textContent = error.message || String(error);
          }
        };
        file.addEventListener("change", () => {
          const chosen = file.files && file.files[0];
          file.value = "";
          take(chosen);
        });
        const carriesFile = (event) => Boolean(event.dataTransfer && [...event.dataTransfer.types].includes("Files"));
        host.addEventListener("dragover", (event) => {
          if (!host.__input || !carriesFile(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          host.classList.add("is-dragover");
        });
        host.addEventListener("dragleave", () => host.classList.remove("is-dragover"));
        host.addEventListener("drop", (event) => {
          if (!host.__input || !carriesFile(event)) return;
          event.preventDefault();
          host.classList.remove("is-dragover");
          take(event.dataTransfer.files[0]);
        });
        note.addEventListener("click", () => {
          if (host.__input && !host.__reading && !self().srcOf(host.__desc)) file.click();
        });
        host.__pick = () => file.click();
      }
      act.addEventListener("click", (event) => {
        event.stopPropagation();
        if (host.__act) host.__act();
      });
      save.addEventListener("click", (event) => {
        event.stopPropagation();
        const src = self().srcOf(host.__desc);
        if (!src) return;
        const one = Object.assign(document.createElement("a"), {
          href: src,
          download: String(host.__desc.params.filename || media.saveAs.name) + (media.saveAs.ext.test(src) ? "" : media.saveAs.fallback),
        });
        one.click();
      });
      self().update(host, desc);
    },

    // The address held: given (an output), or the property's (an input).
    srcOf(desc) {
      if (typeof desc.params.src === "string") return desc.params.src;
      const src = desc.property && desc.property.src ? desc.property.src() : desc.value;
      return typeof src === "string" ? src : "";
    },

    // Whether it takes a file in: an input, bound to a property that can set one -- and follows no link (what follows
    // one is not written where it is shown).
    isInput(desc) {
      if (!input || !desc.property || !desc.property.setSrc || desc.readonly) return false;
      const port = cardPortOf(desc);
      return !(port && port.item && presentPort(port).linked);
    },

    write(host, value) {
      if (host.__onChange) host.__onChange(value);
      else host.__desc.property.set(value);
    },

    update(host, desc) {
      const card = host.__card;
      if (!card) return;
      host.__desc = desc;
      const p = desc.params;
      const src = self().srcOf(desc);
      const input = self().isInput(desc);
      host.__input = input;
      host.classList.toggle("is-input", input);
      host.classList.toggle("is-busy", Boolean(p.busy));
      const { act, save } = card;
      const port = cardPortOf(desc);

      // The one primary action: an input's upload, or remove once there is a
      // file; an output's run (cancel while running), or remove.
      let action = null;
      if (input) {
        action = src
          ? releaseTool(() => {
              // What is linked would be written back at the next redraw, so
              // taking it away stops the following first.
              unlinkIfLinked(port);
              if (p.onName) p.onName("");
              else if (desc.set) desc.set("name", "");
              self().write(host, "");
            }, { title: t(media.words.clear) })
          : { verb: "upload", title: t(media.words.pick), run: () => host.__pick() };
      } else {
        const empty = p.emptyAction ? withVerb(p.emptyAction) : null;
        action = src
          ? p.onClear && releaseTool(p.onClear, { title: t("mu.action.clearOutput") })
          : empty && { verb: empty.verb || (p.busy ? "cancel" : "run"), title: empty.title || empty.label, run: empty.run, disabled: empty.disabled };
      }
      // Every one of them a verb of the shell's: drawn by its name and icon.
      if (action) action = withVerb(action);
      act.hidden = !action;
      if (action) {
        act.firstElementChild.className = `bi bi-${action.icon}`;
        act.lastElementChild.textContent = action.label;
        act.title = action.title;
        act.disabled = Boolean(action.disabled);
      }
      host.__act = action ? action.run : null;

      save.hidden = !src;
      save.title = t(media.words.save);
      const inCard = Boolean(p.inCard);
      host.classList.toggle("is-in-card", inCard);
      host.__cardTools = inCard
        ? [
            ...(action ? [{ key: action.key || "upload", ...action, primary: true }] : []),
            ...(src ? [{ key: "save", verb: "save", title: save.title, run: () => save.click() }] : []),
          ]
        : null;

      // The player, set only when the address changed: a redraw must not
      // restart what is playing.
      const { player, note, facts } = card;
      player.setSrc(src);
      player.el.hidden = !src;
      if (src) note.textContent = "";
      else if (!host.__reading) note.textContent = p.empty ? t(p.empty) : input ? t(media.words.drop) : "";
      note.hidden = !note.textContent;

      // The file's name only while it is that file: a recording pasted or
      // linked over it is not the one the name was given for.
      const said = input && src && (host.__nameFor === undefined || host.__nameFor === src) ? p.name || "" : "";
      if (facts.__said !== said) {
        facts.__said = said;
        facts.textContent = said;
      }
      facts.hidden = !said;

      // By the kind, so the input and the card that shows it are folded as one where they take each other's place.
      host.__sizeKey = `${media.kind}card:${desc.place || desc.key}`;
      const full = inCard || fullOf(p, host.__sizeKey, self().defaultFull);
      const hadSize = typeof host.__full === "boolean";
      host.__full = full;
      syncCardHead(host, card, {
        port,
        name: desc.head,
        type: media.kind,
        onDiscard: p.onDiscard,
        presets: !input && !src ? null : p.onPresets || ownPresets(desc, port, input),
        presetsReadonly: !input,
        size: {
          full,
          title: t(full ? "mu.action.shrinkCard" : "mu.action.growCard"),
          toggle: () => {
            if (p.onFull) return p.onFull(!full);
            setCardShrunk(host.__sizeKey, full);
            self().update(host, host.__desc);
          },
        },
      });
      const resize = () => host.classList.toggle("is-shrunk", !full);
      if (hadSize && host.classList.contains("is-shrunk") !== !full) animateCardResize(host, resize);
      else resize();
      fitCardHead(card.head);
    },

    unmount(host) {
      delete host.__card;
    },
  };
}

// The writing half of a media card (docs/media-cards-split-proposal.md): it takes a file into a property that can set
// one, and is handed nothing to show or to run. Where it cannot write (linked, read-only) it offers no writing.
function inputCard(card, outputOnly) {
  const params = Object.fromEntries(Object.entries(card.params).filter(([key]) => !outputOnly.includes(key)));
  return { ...card, needs: ["setSrc"], params, sampleParams: {} };
}
const MEDIA_OUTPUT_ONLY = ["src", "busy", "emptyAction", "onClear"];
const IMAGE_OUTPUT_ONLY = ["images", "overlay", "width", "height", "showSize", "busy", "emptyAction", "onClear", "paged"];

// The image card, as the picture it shows (`imagecard`: what is given in `images`, or the property's, with what
// the item hands it to run, cancel or clear) or as the input that takes one into its property (`imageinput`:
// upload, drop, paste, remove, the file's name and shape, a keyframe's frame). One drawing, the use fixed where it is
// registered, never read off how it is placed. Either way: the grip on the left, shrink on the right, and a scratch
// board's remove when it is on one.
function imageCard(name, input) {
  const self = () => BUILT_IN[name];
  return {
    label: input ? "mu.control.imageinput" : "mu.control.imagecard",
    writes: input,
    standalone: true,
    params: {
      images: { type: "list", each: { type: "picture" }, bind: "read" },
      overlay: { type: "image", bind: "read" },
      width: { type: "number", bind: "read" },
      height: { type: "number", bind: "read" },
      showSize: { type: "boolean" },
      empty: { type: "label" },
      busy: { type: "boolean", bind: "read" },
      fill: { type: "boolean" },
      emptyAction: { type: "action" },
      onClear: { type: "action" },
      port: { type: "data" },
      full: { type: "boolean", bind: "readwrite", state: true },
      onFull: { type: "action" },
      onDiscard: { type: "action" },
      name: { type: "string", bind: "readwrite", state: true },
      onName: { type: "action" },
      onPresets: { type: "action" },
      defaultFull: { type: "boolean" },
      // Drawn as the body of a card someone else makes (the Preview's), which names the picture and is its
      // port: no header or frame of its own; its upload is offered on that card's header (`__cardTools`).
      inCard: { type: "boolean" },
      // Several pictures (an image list) one at a time, turned by a pager in its card bar, instead of a grid.
      paged: { type: "boolean" },
    },
    // Shown small until opened: an input or an output is one thing among
    // several in a window. Where the picture is the window's point (the
    // Preview app), the instance says `defaultFull: true`.
    defaultFull: false,
    sampleParams: { images: [], width: 1024, height: 1024 },

    mount(host, desc, onChange) {
      host.classList.add("mu-card", "mu-imagecard");
      host.__onChange = onChange || null;
      const button = (className, iconName) => {
        const one = document.createElement("button");
        one.type = "button";
        one.className = `mu-icon-button ${className}`;
        one.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[iconName] || iconName}` }));
        return one;
      };
      const act = button("is-primary mu-imagecard-act", "play-fill");
      act.append(Object.assign(document.createElement("span"), { className: "mu-button-label" }));
      const parts = buildCardHead("mu-imagecard", {
        lead: [act],
        onDiscard: () => {
          const run = host.__desc && host.__desc.params.onDiscard;
          if (run) run();
        },
      });
      const head = parts.head;
      const stage = document.createElement("div");
      const facts = Object.assign(document.createElement("div"), { className: "mu-imagecard-facts" });
      const file = input ? Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true }) : null;
      host.append(head, stage, facts, ...(file ? [file] : []));
      host.__card = { ...parts, act, stage, facts };

      // What the stage shows on its own: the picture opened from the
      // grid, or the only one there is. Read off the stage when pressed.
      const shownSrc = () => {
        const state = stage.__stage;
        const images = (state && state.images) || [];
        if (!images.length) return "";
        return state.zoom !== null && images[state.zoom] ? images[state.zoom] : images[0];
      };
      // Only an input takes pictures in: chosen, dropped, carried to it.
      if (input) {
        // A picture taken in: read here, in the browser, into the value --
        // refused with a note when it is too big or not a picture.
        const take = async (chosen) => {
          if (!chosen || !host.__input) return;
          const d = host.__desc;
          const limit = d.property.maxBytes ? d.property.maxBytes() : 0;
          if (limit && chosen.size > limit) {
            facts.textContent = presentTooLarge(chosen.size, limit);
            return;
          }
          if (chosen.type && !chosen.type.startsWith("image/")) {
            facts.textContent = t("mu.value.notAnImage", { name: chosen.name });
            return;
          }
          try {
            const value = await readPicture(chosen);
            if (d.params.onName) d.params.onName(chosen.name);
            else if (d.set) d.set("name", chosen.name);
            self().write(host, value);
          } catch (error) {
            facts.textContent = error.message || String(error);
          }
        };
        file.addEventListener("change", () => {
          const chosen = file.files && file.files[0];
          file.value = "";
          take(chosen);
        });
        const carriesFile = (event) => Boolean(event.dataTransfer && [...event.dataTransfer.types].includes("Files"));
        host.addEventListener("dragover", (event) => {
          if (!host.__input || !carriesFile(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          host.classList.add("is-dragover");
        });
        host.addEventListener("dragleave", () => host.classList.remove("is-dragover"));
        host.addEventListener("drop", (event) => {
          if (!host.__input || !carriesFile(event)) return;
          event.preventDefault();
          host.classList.remove("is-dragover");
          take(event.dataTransfer.files[0]);
        });
        host.__pick = () => file.click();
        // An input with no picture yet: pressing where it would be chooses one.
        stage.addEventListener("click", () => {
          if (host.__input && !self().imagesOf(host.__desc).length) file.click();
        });
        // A picture carried here by a grip (an output preview's, a scratch
        // board's): taken as the picture itself. One that comes as an
        // address on a server is fetched first -- an image property holds the
        // picture, and the address would be refused.
        host.__sinkSpec = {
          accepts: ["image"],
          icon: "clipboard-plus",
          label: t("mu.port.paste"),
          put: async (value) => {
            const src = String(value || "");
            if (!src) return;
            try {
              if (/^data:image\//.test(src) || /^\/api\/blob\?/.test(src)) {
                self().write(host, src);
                return;
              }
              const { blob, name, type } = await fetchPicture(src);
              await take(new File([blob], name, { type }));
            } catch (error) {
              facts.hidden = false;
              facts.textContent = error.message || String(error);
            }
          },
        };
      }

      act.addEventListener("click", (event) => {
        event.stopPropagation();
        if (host.__act) host.__act();
      });
      // Its presets, for whoever placed it and opens them its own way: told the picture that is shown.
      host.__openPresets = (anchor) => host.__desc.params.onPresets(anchor, shownSrc());
      CONTROLS.imagestage.mount(stage, self().stageDesc(desc));
      self().update(host, desc);
    },

    // Bound to a property, the picture is its value.
    imagesOf(desc) {
      const p = desc.params;
      if (Array.isArray(p.images)) {
        return p.images.map(pictureSrc).filter(Boolean);
      }
      if (desc.property && typeof desc.property.items === "function") {
        return desc.property.items().map(pictureSrc).filter(Boolean);
      }
      const src = desc.property && desc.property.src ? desc.property.src() : desc.value;
      if (Array.isArray(src)) {
        return src.map(pictureSrc).filter(Boolean);
      }
      return typeof src === "string" && src ? [src] : [];
    },

    // Whether it takes pictures in: bound to a property that can set one -- and follows no link (what follows one is
    // not written where it is shown).
    isInput(desc) {
      if (!input) return false;
      if (!desc.property || !desc.property.setSrc || desc.readonly) return false;
      const port = cardPortOf(desc);
      return !(port && port.item && presentPort(port).linked);
    },

    // One way to write, as an input: through the handler it was mounted
    // with when there is one, so the screen follows the value.
    write(host, value) {
      if (host.__onChange) host.__onChange(value);
      else host.__desc.property.set(value);
    },

    stageDesc(desc) {
      const input = self().isInput(desc);
      return {
        ...desc,
        params: {
          ...desc.params,
          images: self().imagesOf(desc),
          emptyAction: null,
          onClear: null,
          bare: true,
          ...(input ? { showSize: false, empty: desc.params.empty || t("mu.value.dropImageHere") } : {}),
        },
      };
    },

    update(host, desc) {
      const card = host.__card;
      if (!card) return;
      host.__desc = desc;
      const p = desc.params;
      const input = self().isInput(desc);
      host.__input = input;
      host.classList.toggle("is-input", input);
      const inCard = Boolean(p.inCard);
      host.classList.toggle("is-in-card", inCard);
      // Only an input takes a picture carried to it: by the port's guides where the card is a port (paste,
      // link, share; in a card, that card's), else by its own paste guide.
      if (input && !inCard && !cardPortOf(desc)) attachSink(host, host.__sinkSpec);
      else {
        host.classList.remove("mu-port-sink");
        host.__sink = null;
      }
      const { act } = card;
      const port = cardPortOf(desc);

      const images = self().imagesOf(desc);
      let action = null;
      if (input) {
        // Upload while empty; delete once there is a picture.
        action = images.length
          ? releaseTool(() => {
              if (p.onName) p.onName("");
              else if (desc.set) desc.set("name", "");
              self().write(host, "");
            }, { title: t("mu.action.clearImage") })
          : { verb: "upload", title: t("mu.action.pickImage"), run: () => host.__pick() };
      } else {
        const empty = p.emptyAction ? withVerb(p.emptyAction) : null;
        // Something there: the action is taking it away. Nothing: whatever
        // makes something -- run, or cancel while running.
        action = images.length
          ? p.onClear && releaseTool(p.onClear, { title: p.clearTitle || t("mu.action.clearOutput") })
          : empty && { verb: empty.verb || (p.busy ? "cancel" : "run"), title: empty.title || empty.label, run: empty.run, disabled: empty.disabled };
      }
      // Every one of them a verb of the shell's: drawn by its name and icon.
      if (action) action = withVerb(action);
      act.hidden = !action;
      if (action) {
        act.firstElementChild.className = `bi bi-${action.icon}`;
        act.lastElementChild.textContent = action.label;
        act.title = action.title;
        act.disabled = Boolean(action.disabled);
      }
      host.__act = action ? action.run : null;
      host.__cardTools = inCard && action ? [{ key: action.key || "upload", ...action, primary: true }] : null;

      // Where the picture came from and what it is, under an input's.
      const shape = input && images.length && desc.property.factsLine ? desc.property.factsLine() : "";
      const said = [p.name || "", shape].filter(Boolean).join(" · ");
      if (card.facts.__said !== said) {
        card.facts.__said = said;
        card.facts.textContent = said;
      }
      card.facts.hidden = !input || !images.length;

      host.__sizeKey = `imagecard:${desc.place || desc.key}`;
      const full = inCard || fullOf(p, host.__sizeKey, self().defaultFull);
      const hadSize = typeof host.__full === "boolean";
      host.__full = full;
      syncCardHead(host, card, {
        port,
        name: desc.head,
        type: "image",
        onDiscard: p.onDiscard,
        presets: !input && !images.length ? null : p.onPresets ? host.__openPresets : ownPresets(desc, port, input),
        presetsReadonly: !input,
        size: {
          full,
          title: t(full ? "mu.action.shrinkCard" : "mu.action.growCard"),
          toggle: () => {
            if (p.onFull) return p.onFull(!full);
            setCardShrunk(host.__sizeKey, full);
            self().update(host, host.__desc);
          },
        },
      });
      const resize = () => {
        host.classList.toggle("is-shrunk", !full);
        host.classList.toggle("is-filling", Boolean(p.fill) && full);
      };
      const sizeChanged =
        host.classList.contains("is-shrunk") !== !full ||
        host.classList.contains("is-filling") !== (Boolean(p.fill) && full);
      if (hadSize && sizeChanged) animateCardResize(host, resize);
      else resize();
      fitCardHead(card.head);
      CONTROLS.imagestage.update(card.stage, self().stageDesc(desc));
      self().paintPager(host);
      self().paintFrame(host);
    },

    // A picture that goes at a frame of a video (a keyframe: its property has `frame` / `setFrame`): the frame, in a
    // row of its card bar -- written as it is typed, read-only where the picture is.
    paintFrame(host) {
      const desc = host.__desc;
      const property = desc && desc.property;
      const had = host.querySelector(":scope > .mu-action-bar > [data-row='frame']");
      if (!property || typeof property.frame !== "function") {
        if (had) had.hidden = true;
        return;
      }
      const row = had || cardBarRow(host, "frame");
      if (!row.__field) {
        const label = Object.assign(document.createElement("span"), { className: "mu-readout mu-imagecard-frame-label" });
        const field = Object.assign(document.createElement("input"), { type: "number", className: "input mu-prop-input mu-imagecard-frame", min: 0, step: 1 });
        field.addEventListener("pointerdown", (event) => event.stopPropagation());
        field.addEventListener("input", () => {
          const d = host.__desc;
          if (field.value.trim() === "" || !d || !d.property.setFrame) return;
          d.property.setFrame(Number(field.value));
        });
        const start = Object.assign(document.createElement("div"), { className: "mu-action-bar-start" });
        start.append(label, field);
        row.replaceChildren(start);
        row.__field = field;
        row.__label = label;
      }
      row.__label.textContent = t("mu.field.frame");
      row.__field.title = t("mu.field.frame");
      row.__field.disabled = !host.__input;
      setValue(row.__field, String(property.frame()));
      row.hidden = false;
      row.parentElement.hidden = false;
    },

    // A paged card's pager, in a row of its card bar: there while it holds two pictures or more.
    paintPager(host) {
      const state = host.__card && host.__card.stage.__stage;
      if (!state) return;
      state.onTurn = () => self().paintPager(host);
      const had = host.querySelector(":scope > .mu-action-bar > [data-row='pages']");
      if (!host.__desc.params.paged && !had) return;
      const row = had || cardBarRow(host, "pages", { thirds: true });
      row.hidden = !state.pager(row);
      const bar = row.parentElement;
      bar.hidden = [...bar.children].every((one) => one.hidden);
    },

    unmount(host) {
      const card = host.__card;
      if (card) CONTROLS.imagestage.unmount(card.stage);
      delete host.__card;
    },
  };
}

// ---- multilingual text ---------------------------------------------------------------
// The language a card shows is the reader's choice, kept by where the card is (its port, else its key)
// so it survives a redraw; until one is made it is the reader's own language, else the first there is.
const LANGUAGE_CHOSEN = new Map();
const languageKey = (desc) => {
  const port = cardPortOf(desc);
  return `multitext:${port ? presentPort(port).key : desc.key}`;
};
// A picture file read into a data URL; refused when nothing says it is a picture.
function readPicture(file) {
  const mime = pictureMime({ type: file.type, name: file.name });
  if (!mime) return Promise.reject(new Error(t("mu.value.notAnImageFile")));
  const typed = file.type === mime ? file : new Blob([file], { type: mime });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(typed);
  });
}
function chosenLanguage(desc) {
  const have = desc.property.languages();
  const kept = LANGUAGE_CHOSEN.get(languageKey(desc));
  if (kept && (have.includes(kept) || !desc.readonly)) return kept;
  const own = language();
  const all = desc.property.textLanguages();
  return have.includes(own) ? own : have[0] || (all.includes(own) ? own : all[0]);
}
// The descriptor the text card is given: the same, with the text of the chosen language as its text.
function shownIn(desc) {
  const lang = chosenLanguage(desc);
  const property = Object.create(desc.property);
  property.text = () => desc.property.text(lang);
  property.setText = (text) => desc.property.setText(text, lang);
  return { ...desc, property, value: desc.property.text(lang) };
}
// The choice of language, in the card's bar: one segment for each language.
function paintLanguages(card, desc) {
  const bar = cardBar(card);
  let segments = bar.querySelector(":scope > .mu-multitext-languages");
  if (!segments) {
    segments = Object.assign(document.createElement("div"), { className: "mu-segments mu-multitext-languages" });
    bar.append(segments);
  }
  const have = desc.property.languages();
  const chosen = chosenLanguage(desc);
  const labels = Object.fromEntries(languages().map((one) => [one.value, one.label]));
  diffChildren(segments, desc.property.textLanguages().map((value) => ({ value })), (one) => one.value, {
    create: () => {
      const button = Object.assign(document.createElement("button"), { type: "button", className: "mu-segment" });
      button.append(Object.assign(document.createElement("span"), { className: "mu-segment-label" }));
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        LANGUAGE_CHOSEN.set(languageKey(card.__multi), button.dataset.nodeKey);
        BUILT_IN.multitext.update(card, card.__multi);
      });
      return button;
    },
    update: (button, one) => {
      const on = one.value === chosen;
      button.firstElementChild.textContent = labels[one.value] || one.value;
      button.classList.toggle("is-active", on);
      button.disabled = !on && !have.includes(one.value) && Boolean(desc.readonly);
      button.title = labels[one.value] || one.value;
    },
  });
}


// A picture on its way: its box says so until it has arrived (or failed
// to), with the words in the box's data-loading for the stylesheet.
function loadingWhile(box, media, loading, event = "load") {
  if (!box) return;
  box.dataset.loading = t("mu.value.loading");
  box.classList.toggle("mu-is-loading", loading);
  if (!loading) return;
  const done = () => box.classList.remove("mu-is-loading");
  media.addEventListener(event, done, { once: true });
  media.addEventListener("error", done, { once: true });
}


// The marks a document's view asks for: the current element (data-key) and the picked one (data-pick).
function paintMarks(state) {
  const view = state.view || {};
  const root = state.frame ? state.frame.contentDocument : state.inline;
  if (!root || !root.querySelectorAll) return;
  const current = new Set((Array.isArray(view.current) ? view.current : view.current != null && view.current !== "" ? [view.current] : []).map(String));
  for (const el of root.querySelectorAll("[data-key]")) el.classList.toggle("is-current", current.has(el.getAttribute("data-key")));
  for (const el of root.querySelectorAll("[data-pick]")) el.classList.toggle("is-picked", view.picked != null && view.picked !== "" && el.getAttribute("data-pick") === String(view.picked));
  // In a frame the page's own styles are not there: the outline is said in it.
  if (state.frame && root.head) {
    let style = root.getElementById("mu-document-marks");
    if (!style) {
      style = root.createElement("style");
      style.id = "mu-document-marks";
      root.head.append(style);
    }
    const css = ".is-picked{outline:2px solid #6366f1;outline-offset:2px;}";
    if (style.textContent !== css) style.textContent = css;
  }
}

const BUILT_IN = {


  // A number shown as a percentage, with the figure centred between its own
  // -/+ buttons. It has no label (the property's name is its tooltip): where it
  // stands says what it is. Pressing the figure opens it for typing, and then
  // the "%" is gone and so are the buttons; they are there all the other
  // times, not only under the pointer. `scale` is what the property's number
  // is multiplied by to be the percentage -- 1 when it already is one (a zoom
  // of 100), 100 for the shell's `percent` type, a proportion.
  percent: {
    label: "mu.control.percent",
    writes: true,
    needs: ["setNumber"],
    params: ["step", "scale"],
    deferRefresh: 250,
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-percent";
      const input = document.createElement("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.className = "mu-percent-input";
      const scale = () => Number(wrap.dataset.scale) || 1;
      const clean = (n) => Number(Number(n).toPrecision(12));
      // The property's own answer, in percent: a clamp shows.
      const shown = () => clean(Number(desc.property.get()) * scale());
      const write = (percent) => onChange(clean(percent / scale()));
      const bump = (direction) => {
        const step = Number(wrap.dataset.step) || 1;
        const from = wrap.classList.contains("is-editing") ? Number(input.value) || 0 : shown();
        write(Math.round((from + direction * step) / step) * step);
        input.value = wrap.classList.contains("is-editing") ? String(shown()) : `${shown()}%`;
      };
      input.addEventListener("focus", () => {
        wrap.classList.add("is-editing");
        input.value = String(shown());
        input.select();
      });
      input.addEventListener("input", () => {
        const n = Number(input.value);
        if (input.value.trim() !== "" && Number.isFinite(n)) write(n);
      });
      input.addEventListener("blur", () => {
        wrap.classList.remove("is-editing");
        input.value = `${shown()}%`;
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.stopPropagation();
          input.blur();
        }
      });
      wrap.append(
        stepperButton("\u2212", "mu.action.stepDown", () => bump(-1)),
        input,
        stepperButton("+", "mu.action.stepUp", () => bump(1))
      );
      BUILT_IN.percent.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      el.dataset.step = String(desc.params.step ?? 1);
      el.dataset.scale = String(desc.params.scale ?? (desc.type === "percent" ? 100 : 1));
      el.classList.toggle("is-readonly", Boolean(desc.readonly));
      const input = el.querySelector(".mu-percent-input");
      input.readOnly = Boolean(desc.readonly);
      el.title = desc.label || "";
      if (el.classList.contains("is-editing")) return;
      const n = Number((Number(desc.value ?? 0) * Number(el.dataset.scale)).toPrecision(12));
      const text = `${n}%`;
      if (input.value !== text) input.value = text;
    },
  },


  // A list as cards in two columns, one element each, with no header: a
  // grip to carry it, the element's own control, and a cross to drop it.
  // For a list of short things -- tags -- where a row each spends a screen
  // on what fits in half of one, and order still matters.
  //
  // Moved by the grip, the same gesture as the prompt's slot cards: while a
  // card is in flight every other one offers its two drops -- before it and
  // after it, left and right as the grid reads -- and the one under the
  // pointer fills in. Cards are keyed by position, as `rows` are, so what is
  // being typed into survives a value change and a move only moves values.
  cardgrid: {
    label: "mu.control.cardgrid",
    writes: true,
    needs: ["items", "set", "blank"],
    requiresParams: ["each"],
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-cardgrid";
      wrap.__onChange = onChange;

      const grid = document.createElement("div");
      grid.className = "mu-cardgrid-list";
      const add = document.createElement("div");
      add.className = "mu-item-actions";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mu-item-button";
      button.textContent = t("mu.action.addRow");
      button.title = t("mu.action.addRowTitle");
      button.addEventListener("click", () => {
        const property = wrap.__desc.property;
        onChange([...property.items(), property.blank()]);
      });
      add.append(button);
      wrap.append(grid, add);

      BUILT_IN.cardgrid.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      // Kept for what is pressed or dropped later, which needs the list as
      // it is then rather than as it was when the card was built.
      el.__desc = desc;
      const items = desc.property.items();
      const write = (next) => el.__onChange(next);

      diffChildren(
        el.firstElementChild,
        items.map((value, index) => ({ index, value })),
        (entry) => entry.index,
        {
          create: () => cardgridCard(el),
          update: (card, entry) => {
            card.classList.toggle("is-dragging", el.__dragging === entry.index);
            // Through its position, so the element's control never learns it
            // is in a list.
            const inner = describeProperty(el.__desc.property.element(entry.index, write), {
              key: `${desc.key}.${entry.index}`,
              label: String(entry.index + 1),
            });
            const slot = card.querySelector(".mu-cardgrid-slot");
            const control = inner.control;
            if (!control) return;
            if (slot.dataset.control !== control.name) {
              slot.dataset.control = control.name;
              // Through the element's own set(), where it coerces.
              slot.replaceChildren(control.render(inner, (value) => inner.property.set(value)));
            } else {
              control.update(slot.firstElementChild, inner);
            }
          },
        }
      );
    },
  },


  // A piece of text as a card of its own: a grip on the left to carry it
  // somewhere (see ports in core.js), the one-line/full toggle on
  // the right, the text underneath. Small on purpose -- it is where a
  // result is put and read, not where it is worked on: that is done in an
  // app made for it, and what lands here is linked to or pasted from there.
  //
  // Linked, it says what it follows and stops taking typing; what it shows
  // is that other text, kept up to date by the shell. A read-only value --
  // an output -- has the grip and nothing to put into it.
  texteditor: {
    // Draws as a card, named in its header only as an entry of a list (see unnamedCardsIn).
    cardName: (desc) => desc.head || "",
    label: "mu.control.texteditor",
    writes: true,
    nestedNodes: true,
    declarationSlotNames: ["lead", "tools", "body", "bars"],
    declarationSupportsViews: true,
    // A card whose name goes in its header when it is an entry of a list, and
    // outside it, as a row's label, when it is a field of a dict or a
    // property (see paintPropRow).
    cardCaption: true,
    needs: ["setText"],
    deferRefresh: 250,
    // `lines`: how tall the text starts, for a field that holds a few
    // words rather than a paragraph.
    // `bare`: the text only, with no card round it (it stands in a card that already is one).
    // `inCard`: drawn as the body of a card someone else makes (an output card, the Preview's), which names
    // the value and is its port: the text only, as `bare`.
    // `features`: what of an editor the card has around it -- some of
    // TEXTCARD_FEATURES (see textfeatures.js), fixed when the card is made --
    // with `options` (how it is shown; bound with `binds`, written back with desc.set),
    // `scrollKey` (where its scroll is remembered across redraws) and `fill`
    // (take the height it is given rather than growing with the text).
    // Typed (see the declarative design): `options` is the one written back
    // (desc.set("options", ...)), kept wherever the placer binds it.
    params: {
      placeholder: { type: "label" },
      full: { type: "boolean" },
      onFull: { type: "action" },
      port: { type: "data" },
      onDiscard: { type: "action" },
      lines: { type: "number" },
      bare: { type: "boolean" },
      inCard: { type: "boolean" },
      features: { type: "data" },
      options: { type: "data", bind: "readwrite", state: true },
      view: { type: "string", bind: "readwrite", state: true },
      // A card with marks that can be read as what it comes to: start on that rather than on editing it.
      preview: { type: "boolean" },
      scrollKey: { type: "string" },
      fill: { type: "boolean" },
    },
    // What a placer of the features needs to know: the options and their
    // defaults, and the range of the size.
    textcard: { features: TEXTCARD_FEATURES, defaults: TEXTCARD_DEFAULTS, zoomMin: ZOOM_MIN, zoomMax: ZOOM_MAX },
    render(desc, onChange) {
      const el = document.createElement("div");
      el.className = "mu-card mu-textcard";
      const button = (className, iconName) => {
        const one = Object.assign(document.createElement("button"), { type: "button", className: `mu-icon-button ${className}` });
        one.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[iconName] || iconName}` }));
        return one;
      };
      // Remove is only where the card can be thrown away from (a scratch
      // board).
      const parts = buildCardHead("mu-textcard", { onDiscard: () => el.__discard && el.__discard() });
      const head = parts.head;
      el.__parts = { ...parts };

      const area = document.createElement("textarea");
      area.className = "input mu-textcard-input";
      area.spellcheck = false;
      // A card with marks (textmarks.js) shows a text its value comes to, and is told the value back.
      const marks = desc.control && desc.control.textmarks;
      area.addEventListener("input", () => {
        if (area.readOnly) return;
        onChange(marks ? marks.store(area.value, el.__markDesc || desc) : area.value);
      });
      // One line is drawn as a line, not as a textarea one row high: a
      // textarea cannot end in an ellipsis, so a long prompt just looked
      // cut off. Pressing it opens the whole text again.
      const line = Object.assign(document.createElement("div"), { className: "mu-textcard-line" });
      line.addEventListener("click", (event) => {
        event.stopPropagation();
        el.querySelector(".mu-textcard-size").click();
      });
      el.append(head, area, line);
      // What a declaration adds: the card's own buttons, under its header.
      el.__parts.toolbar = cardToolBar(head, []);
      // Kept, not found by position: a card made of this one may put a bar of
      // its own between the head and the text (see cardBar).
      Object.assign(el.__parts, { area, line });
      const features = desc.params.features ?? desc.control?.textcard?.defaultFeatures;
      if (Array.isArray(features) && features.length) {
        buildFeatures(el, features, desc, { slots: BUILT_IN.texteditor.slots(el), bar: cardBar, barRow: cardBarRow });
      }
      if (marks) el.__marks = buildMarks(el, marks, { slots: BUILT_IN.texteditor.slots(el), barRow: cardBarRow, cardButton: partButton });
      BUILT_IN.texteditor.update(el, desc);
      return el;
    },
    // Where a card made from this one (`extends: "texteditor"`) puts what it
    // adds, by name rather than by reaching into the card's DOM: `area`, the
    // text itself; `lead(node)`, a primary button first in the header, before
    // the name; `body(...nodes)`, what goes under the text (panels, a status
    // line, another view of it); `fit()`, the header measured again once what
    // it holds has changed; `mirror(layer, inner)`, a layer laid over the text
    // that shows the same characters in the same places (badges, decorations):
    // it returns `place()`, which sets the layer in the text's box and face as
    // it is now and returns a key that changes when the text would lie anew.
    // The shell copies the face, so a card made from this one never reads the
    // text's style itself. The card bar is the shell's for every card
    // (fw.card.bar / barRow).
    slots(el) {
      const { head, label, area, toolbar } = el.__parts;
      return {
        area,
        lead: (node) => head.insertBefore(node, label),
        tools: (node) => (el.__parts.toolbarEnd || toolbar).append(node),
        body: (...nodes) => el.append(...nodes),
        fit: () => fitCardHead(head),
        mirror: (layer, inner) => textMirror(area, layer, inner),
      };
    },
    update(el, desc) {
      const p = desc.params;
      const { head, area, line } = el.__parts;
      el.__discard = p.onDiscard || null;
      const port = cardPortOf(desc);

      // A value that is not text itself but reads as text (an ABC score kept as
      // a header and its sections) is shown as what it reads as.
      const marks = desc.control && desc.control.textmarks;
      el.__markDesc = desc;
      // A card with marks that can be read as what it comes to (`preview`): a toggle in its bar between editing
      // it (the marks) and that, remembered by where the card stands.
      const modeKey = marks && marks.preview ? `textpreview:${desc.place || (port ? presentPort(port).key : desc.key)}` : "";
      const previewing = Boolean(modeKey) && cardIsShrunk(modeKey, Boolean(p.preview));
      const text = previewing
        ? String(marks.preview(desc) ?? "")
        : marks
        ? String(marks.display(desc) ?? "")
        : typeof desc.value !== "string" && desc.property && typeof desc.property.text === "function"
          ? String(desc.property.text() ?? "")
          : String(desc.value ?? "");
      el.__text = marks && marks.copy ? String(marks.copy(desc) ?? "") : text;

      // One line, or all of it. The params' when the host keeps it; the
      // saved layout's otherwise, by where it stands (placeKey), so it survives a restart.
      const where = `textcard:${desc.place || (port ? presentPort(port).key : desc.key)}`;
      const bare = Boolean(p.bare || p.inCard);
      const full = bare ? true : typeof p.full === "boolean" ? p.full : !cardIsShrunk(where);
      el.classList.toggle("is-bare-text", bare);
      const hadSize = typeof el.__textCardFull === "boolean";
      const following = syncCardHead(el, el.__parts, {
        port,
        name: desc.head,
        type: desc.type,
        onDiscard: p.onDiscard,
        size: {
          full,
          title: t(full ? "mu.action.oneLine" : "mu.action.showAll"),
          toggle: () => {
            if (p.onFull) return p.onFull(!full);
            setCardShrunk(where, full);
            BUILT_IN.texteditor.update(el, desc);
          },
        },
      });
      // Nothing to type into: an output, or text that follows another.
      // A link is a copy that is made again at every change, so what is typed in it would be lost; a
      // share is the very property it shares, so it is typed in unless that one cannot be.
      const frozen = Boolean(following) && (!following.share || !(port && (presentPort(port).info || {}).writable));
      const fixed = Boolean(desc.readonly || (p.read && !p.write) || frozen);
      area.readOnly = fixed || previewing;
      el.classList.toggle("is-fixed", fixed);
      area.placeholder = p.placeholder ? t(p.placeholder) : "";
      const tall = Number(p.lines) > 0 ? `${Number(p.lines)}lh` : "";
      if (area.style.minHeight !== tall) area.style.minHeight = tall;
      setValue(area, text);

      if (hadSize) setCardSizeClass(el, !full, "is-oneline");
      else el.classList.toggle("is-oneline", !full);
      el.__textCardFull = full;
      fitCardHead(head);
      const selected = p.viewNodes?.find((view) => view.key === p.view) ?? p.viewNodes?.[0];
      const alternate = Boolean(selected?.layout) && Boolean(desc.renderNodes);
      el.classList.toggle("is-alternate-view", alternate);
      area.hidden = !full || alternate;
      line.hidden = full;
      // The whole text on one line: line breaks read as spaces here.
      const one = text.replace(/\s*\n\s*/g, " ");
      line.textContent = one || (p.placeholder ? t(p.placeholder) : "");
      line.classList.toggle("is-empty", !one);
      line.title = t("mu.action.showAll");
      if (el.__tx) updateFeatures(el, desc);
      if (el.__marks) el.__marks.update(desc, { plain: previewing });
      paintMarkModes(el, desc, modeKey, previewing, full);
      paintTextCardViews(el, desc, selected, full);
      paintTextCardSlots(el, desc, full);
    },
  },


  // A picture from a URL, and nothing to edit. Standalone, because what it
  // shows is worked out by whoever places it -- an image property's url(),
  // a path's file -- and a URL is not a value anybody authored.
  //
  // `fill` takes the height the section was given, the way a textarea told
  // to fill does; `fit` is "contain" (the whole picture, scaled down) or
  // "actual" (its own pixels, scrolled). Both are presentation, so they are
  // the placer's to say.
  imageview: {
    label: "mu.control.imageview",
    writes: false,
    standalone: true,
    params: ["src", "alt", "fill", "fit"],
    sampleParams: { src: "", alt: "" },
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-imageview";
      const img = document.createElement("img");
      img.className = "mu-imageview-img";
      img.draggable = false;
      const note = document.createElement("div");
      note.className = "mu-imageview-note";
      img.addEventListener("load", () => {
        note.textContent = `${img.naturalWidth} × ${img.naturalHeight}`;
        el.classList.remove("is-broken");
      });
      img.addEventListener("error", () => {
        if (!img.getAttribute("src")) return;
        note.textContent = t("mu.value.imageFailed");
        el.classList.add("is-broken");
      });
      el.append(img, note);
      BUILT_IN.imageview.update(el, desc);
      return el;
    },
    update(el, desc) {
      const [img, note] = el.children;
      const src = desc.params.src || "";
      // Compared as written, not as resolved: img.src is absolute, and
      // setting it again would fetch the picture again on every redraw.
      if (img.getAttribute("src") !== src) {
        note.textContent = src ? t("mu.value.loading") : t("mu.value.noImage");
        el.classList.remove("is-broken");
        if (src) img.setAttribute("src", src);
        else img.removeAttribute("src");
      }
      img.hidden = !src;
      img.alt = desc.params.alt || "";
      el.classList.toggle("is-filling", Boolean(desc.params.fill));
      el.dataset.fit = desc.params.fit === "actual" ? "actual" : "contain";
    },
  },


  // The image stage in a card with a header, like every other card that
  // holds an output: on the left the grip (what the card shows, carried as
  // a port) and the one action there is -- run while there is nothing,
  // cancel while it runs, delete once there is something; on the right
  // open in a new tab, keep as a preset, and shrink. Full width normally;
  // shrunk, the card is its header and nothing else.
  //
  // The stage is the imagestage control underneath, told to draw none of
  // its own round buttons except the way back to the grid: the header has
  // the rest.
  // A surface a plugin draws on, and nothing else of the page. The shell makes the box and the <canvas>,
  // keeps its pixels the size of its room, takes the pointer and the wheel, and draws what the drawing asks
  // to have over it. A plugin's control extends it (`"extends": "canvas"`, `"script": true`) and exports
  // `canvases: { id: { attach, draw, pointer, detach } }`; each hook gets the `surface`:
  //   surface.canvas          the <canvas> -- its context is the plugin's, the element is not
  //   surface.size            { width, height } in CSS pixels, and `ratio` (devicePixelRatio)
  //   surface.room            { width, height } of the box the canvas is in (for a drawing that sizes its canvas
  //                           itself inside it, as a library's renderer does)
  //   surface.params / value  what the placement says / the value, as of the last draw
  //   surface.api             the API of the item it is placed in (its values, its actions)
  //   surface.set(value)      write the value
  //   surface.requestDraw()   draw again at the next frame
  //   surface.nextFrame(fn)   fn(time) at the next frame (an animation of its own); cancelFrame(id) stops it
  //   surface.theme()         { fg, muted, accent, border, bg, mono, sans, fontSize } from the shell's look
  // What is over the canvas, drawn by the shell:
  //   setTools(list, { onPicture })   buttons in the corner: [{ key, icon, title, hidden, active, run }];
  //                                   onPicture: a column of dark chips, for a canvas showing a picture
  //   setNote(text, { loading, onClick })  a line in the middle (loading breathes; onClick makes it a button)
  //   setStatus(text, { error })      a line at the top left
  //   setTip(text, x, y)              a line beside the pointer ("" takes it away)
  //   setLegend(rows, note)           swatches and words at the bottom left: [{ color, text }] (null: none)
  //   setCursor(name)                 the pointer over the canvas ("grab", "grabbing", "" ...)
  //   setAspect(width / height)       the box keeps this shape (0: it takes its room)
  //   setHeight(pixels)               the box is this tall (0: it takes its room)
  //   setHidden(on)                   nothing to show: the box goes
  //   toggleFullscreen()              the box fills the screen, or stops
  //   renewCanvas()                   a fresh <canvas> in place of this one (a lost WebGL context); returns it
  //   loadImage(src)                  a Promise of an ImageBitmap of the picture
  //   loadVideo(src, { onReady, onError })  a playing, muted, looping video to draw from (not on the page)
  // draw(surface) is called when the size, the params or the value change and when asked; pointer(surface,
  // { kind: "down"|"move"|"up"|"cancel"|"leave"|"wheel"|"dblclick", x, y, button, buttons, deltaX, deltaY, shiftKey,
  // ctrlKey }); key(surface, { key, shiftKey, ctrlKey, altKey, metaKey }) for a key pressed while the canvas has
  // the focus (a press on it gives it the focus), answering true when it took the key; lost(surface)
  // when the canvas's WebGL context is lost (renewCanvas() gives a fresh one to start again on).
  // A body made of the shell's own nodes: a plugin's control extends it (`"extends": "nodes"`, `"script": true`)
  // and exports `nodes: { id: (api) => (desc) => [NODES...] }`. The shell makes the box and draws what the
  // hook answers into it at every update, so the plugin says what is there and never makes an element.
  nodes: {
    label: "mu.control.nodes",
    writes: false,
    why: "a body of the shell's nodes for a plugin: it answers what is drawn, the shell draws it",
    params: {},
    nestedNodes: true,
    render() {
      const host = document.createElement("div");
      host.className = "mu-nodes";
      return host;
    },
    update(host, desc) {
      const answer = desc.control && desc.control.nodes;
      if (typeof answer === "function" && desc.renderNodes) desc.renderNodes(host, answer(desc) || []);
    },
  },

  // A document a plugin writes as markup and the shell shows: a plugin's control extends it
  // (`"extends": "document"`, `"script": true`) and exports `documents: { id: (api) => hooks }`:
  //   view(desc)  -> { html, frame, key, current, picked, pick }   what is shown now:
  //                  html     the markup (a string; the plugin makes it with core.markup, never on the page)
  //                  frame    true: in a frame of its own (a whole page with its own styles), no scripts run
  //                  key      when it changes the document is a new one and is read from the top; else the
  //                           place it was read at is kept
  //                  current  the elements whose data-key is this (or one of these, a list) are marked current
  //                  picked   the element whose data-pick is this is outlined
  //                  pick     whether a click on a [data-pick] element picks it
  //                  flush    flush to the card's edges, with no border of its own
  //                  run      true (with frame): a page with scripts of its own (a game). It runs apart, with
  //                           no origin: it reaches nothing of this page, and hears from it only by messages
  //                  send     what a running page is told, posted to it once loaded and whenever it changes
  //                  files    the addresses the running page shows. It has no origin to ask the server from, so
  //                           each is fetched here and posted once, as { file: address, blob } (blob null: could
  //                           not be had)
  //   message(data, desc)         what a running page posted to its parent (check what it says)
  //   open(href, { ctrlKey, metaKey, shiftKey }, desc)  a link followed: answer true when taken; else an
  //                  address out of the page opens in a new tab. "#id" links go to that element here.
  //                  An element with data-href follows it on a click anywhere on it.
  //   peek(value, desc) -> html   what shows over an element with data-peek while the pointer is on it
  //                  (a peek may have peeks of its own)
  //   pick(id, desc)              a [data-pick] element clicked while view.pick
  //   watch(desc, redraw) -> stop  for a document that changes by itself (a score being played): redraw()
  //                  shows its view again, without the rest of the window; stop() when it goes
  //   resize({ width, height }, desc)  the room the document has (px), told when it changes and again after each
  //                  redraw (a page laid out to fit it); what it writes back goes through desc.set
  document: {
    label: "mu.control.document",
    writes: false,
    why: "a document for a plugin: it writes markup, the shell shows it and follows its links",
    params: {},
    mount(host, desc) {
      host.classList.add("mu-document");
      const state = { desc, shown: undefined, key: undefined, frame: null, inline: null, pops: [], closeTimer: 0 };
      host.__doc = state;
      const hooks = () => (state.desc.control && state.desc.control.document) || {};
      const box = () => state.frame?.contentDocument || state.inline;
      const closePops = (level = 0) => {
        while (state.pops.length > level) state.pops.pop().remove();
      };
      state.closePops = closePops;
      const jump = (id) => {
        const root = box();
        const target = root && (root.getElementById ? root.getElementById(id) : [...root.querySelectorAll("[id]")].find((el) => el.id === id));
        if (!target) return;
        closePops();
        target.scrollIntoView({ behavior: look.lessMotion() ? "auto" : "smooth", block: "start" });
        target.classList.add("is-flash");
        setTimeout(() => target.classList.remove("is-flash"), 1200);
      };
      const follow = (href, event) => {
        if (!href) return;
        if (href.startsWith("#")) return jump(href.slice(1));
        const mods = { ctrlKey: Boolean(event.ctrlKey), metaKey: Boolean(event.metaKey), shiftKey: Boolean(event.shiftKey) };
        if (hooks().open && hooks().open(href, mods, state.desc) === true) return;
        if (/^https?:\/\//i.test(href)) window.open(href, "_blank", "noopener,noreferrer");
      };
      const onClick = (event) => {
        if (event.button !== 0) return;
        const target = event.target;
        if (!target || !target.closest) return;
        const view = state.view || {};
        const pickEl = view.pick ? target.closest("[data-pick]") : null;
        if (view.pick) {
          event.preventDefault();
          if (pickEl && hooks().pick) hooks().pick(pickEl.getAttribute("data-pick"), state.desc);
          return;
        }
        const link = target.closest("a[href]") || target.closest("[data-href]");
        if (!link) return;
        event.preventDefault();
        follow(link.getAttribute("href") || link.getAttribute("data-href"), event);
      };
      const scheduleClose = () => {
        clearTimeout(state.closeTimer);
        state.closeTimer = setTimeout(() => {
          if (!state.pops.some((pop) => pop.matches(":hover")) && !host.querySelector("[data-peek]:hover")) closePops();
        }, 220);
      };
      const peek = (anchor) => {
        if (!hooks().peek) return;
        clearTimeout(state.closeTimer);
        const parent = anchor.closest(".mu-docpeek");
        const level = parent ? Number(parent.dataset.level) + 1 : 0;
        closePops(level);
        const pop = Object.assign(document.createElement("div"), { className: "mu-docpeek" });
        pop.dataset.level = String(level);
        pop.innerHTML = hooks().peek(anchor.getAttribute("data-peek"), state.desc) || "";
        const rect = anchor.getBoundingClientRect();
        const offset = state.frame ? state.frame.getBoundingClientRect() : { left: 0, top: 0 };
        const left = rect.left + offset.left;
        const top = rect.top + offset.top;
        look.set(pop, { left: `${Math.max(4, Math.min(left, window.innerWidth - 640))}px`, top: `${top + rect.height + 2}px`, visibility: "hidden" });
        document.body.append(pop);
        if (top + rect.height + pop.offsetHeight > window.innerHeight) look.set(pop, { top: `${Math.max(4, top - pop.offsetHeight - 2)}px` });
        look.set(pop, { visibility: "" });
        pop.addEventListener("mouseleave", scheduleClose);
        pop.addEventListener("mouseover", (event) => {
          const a = event.target.closest && event.target.closest("[data-peek]");
          if (a) peek(a);
        });
        pop.addEventListener("mouseout", (event) => {
          if (event.target.closest && event.target.closest("[data-peek]")) scheduleClose();
        });
        pop.addEventListener("click", (event) => {
          const a = event.target.closest && event.target.closest("a[href]");
          if (!a) return;
          event.preventDefault();
          follow(a.getAttribute("href"), event);
        });
        state.pops.push(pop);
      };
      const onOver = (event) => {
        const a = event.target.closest && event.target.closest("[data-peek]");
        if (a) peek(a);
        if (state.frame) {
          const body = state.frame.contentDocument && state.frame.contentDocument.body;
          if (body) look.set(body, { cursor: state.view && state.view.pick && event.target.closest && event.target.closest("[data-pick]") ? "pointer" : "" });
        }
      };
      const onOut = (event) => {
        if (event.target.closest && event.target.closest("[data-peek]")) scheduleClose();
      };
      // A page that runs apart: what it is told (again only when that has changed), and what it posts.
      state.tell = (again = false) => {
        if (!state.running || !state.frame || !state.frame.contentWindow) return;
        if (again || !state.given) state.given = new Set();
        const frame = state.frame;
        const given = state.given;
        for (const file of Array.isArray(state.view.files) ? state.view.files : []) {
          if (!file || given.has(file)) continue;
          given.add(file);
          const give = (blob) => given === state.given && frame.contentWindow && frame.contentWindow.postMessage({ file, blob }, "*");
          fetchPicture(file).then((one) => give(one.blob), () => give(null));
        }
        const words = JSON.stringify(state.view.send ?? null);
        if (!again && words === state.told) return;
        state.told = words;
        state.frame.contentWindow.postMessage(JSON.parse(words), "*");
      };
      state.onMessage = (event) => {
        if (!state.running || !state.frame || event.source !== state.frame.contentWindow) return;
        if (hooks().message) hooks().message(event.data, state.desc);
      };
      window.addEventListener("message", state.onMessage);
      state.wire = (root) => {
        root.addEventListener("click", onClick);
        root.addEventListener("mouseover", onOver);
        root.addEventListener("mouseout", onOut);
      };
      // The room it has, for a document that lays itself out to fit (told a moment after it settles).
      state.tellSize = () => {
        clearTimeout(state.sizeTimer);
        if (!state.size || typeof hooks().resize !== "function") return;
        state.sizeTimer = setTimeout(() => host.__doc && hooks().resize?.({ ...state.size }, state.desc), 120);
      };
      if (typeof hooks().resize === "function" && typeof ResizeObserver === "function") {
        state.resizer = new ResizeObserver(() => {
          const width = Math.round(host.clientWidth);
          const height = Math.round(host.clientHeight);
          if (!width || !height || (state.size && state.size.width === width && state.size.height === height)) return;
          state.size = { width, height };
          state.tellSize();
        });
        state.resizer.observe(host);
      }
      if (typeof hooks().watch === "function") {
        const redraw = () => host.__doc && BUILT_IN.document.update(host, state.desc);
        const stop = hooks().watch(desc, redraw);
        state.unwatch = typeof stop === "function" ? stop : null;
      }
      this.update(host, desc);
    },
    update(host, desc) {
      const state = host.__doc;
      if (!state) return;
      state.desc = desc;
      const hooks = (desc.control && desc.control.document) || {};
      const view = (typeof hooks.view === "function" && hooks.view(desc)) || {};
      state.view = view;
      const html = String(view.html || "");
      const framed = Boolean(view.frame);
      const fresh = view.key !== undefined && view.key !== state.key;
      state.key = view.key;
      const running = framed && Boolean(view.run);
      if (state.frame && running !== state.running) {
        state.frame = null;
        state.shown = undefined;
      }
      state.running = running;
      // In a frame (a whole page of its own) or in the card.
      if (framed && !state.frame) {
        host.replaceChildren();
        state.inline = null;
        const frame = Object.assign(document.createElement("iframe"), { className: "mu-document-frame", title: "document" });
        // Same origin so that the shell hears its clicks, and no scripts run in it; or scripts run, with no origin.
        frame.setAttribute("sandbox", running ? "allow-scripts" : "allow-same-origin");
        if (running) frame.setAttribute("allow", "autoplay");
        frame.addEventListener("load", () => {
          if (running) return state.frame === frame && state.tell(true);
          const doc = frame.contentDocument;
          if (!doc) return;
          if (doc.scrollingElement) doc.scrollingElement.scrollTop = state.fresh ? 0 : state.scroll || 0;
          state.wire(doc);
          paintMarks(state);
        });
        host.append(frame);
        state.frame = frame;
      } else if (!framed && !state.inline) {
        host.replaceChildren();
        state.frame = null;
        const inline = Object.assign(document.createElement("div"), { className: "mu-document-body" });
        host.append(inline);
        state.inline = inline;
        state.wire(inline);
      }
      host.classList.toggle("is-framed", framed);
      // Flush to the card's edges, no frame of its own (the card drops its padding for it).
      host.classList.toggle("is-flush", Boolean(view.flush));
      if (html !== state.shown) {
        state.shown = html;
        state.closePops();
        if (state.frame) {
          const doc = state.frame.contentDocument;
          state.scroll = doc && doc.scrollingElement ? doc.scrollingElement.scrollTop : 0;
          state.fresh = fresh;
          state.frame.srcdoc = html;
          return;
        }
        const scroller = look.scroller(host);
        const top = scroller ? scroller.scrollTop : 0;
        state.inline.innerHTML = html;
        if (scroller) scroller.scrollTop = fresh ? 0 : top;
      }
      if (state.size) state.tellSize();
      if (state.running) return state.tell();
      paintMarks(state);
    },
    unmount(host) {
      const state = host.__doc;
      if (state) {
        window.removeEventListener("message", state.onMessage);
        clearTimeout(state.closeTimer);
        state.closePops();
        if (state.unwatch) state.unwatch();
        clearTimeout(state.sizeTimer);
        if (state.resizer) state.resizer.disconnect();
      }
      delete host.__doc;
    },
  },

  canvas: {
    label: "mu.control.canvas",
    writes: false,
    why: "a drawing surface for a plugin: the only page a plugin draws on is a canvas the shell hands it",
    params: {},
    mount(host, desc, onChange) {
      host.classList.add("mu-canvas");
      const make = (tag, className) => Object.assign(document.createElement(tag), { className });
      let canvas = make("canvas", "mu-canvas-surface");
      const tools = make("div", "mu-canvas-tools");
      const note = make("div", "mu-canvas-note");
      const status = make("div", "mu-canvas-status");
      const legend = make("div", "mu-canvas-legend");
      const tip = make("div", "mu-canvas-tip");
      for (const one of [note, status, legend, tip]) one.hidden = true;
      host.append(canvas, tools, note, status, legend, tip);
      const hooks = () => (host.__desc.control && host.__desc.control.canvas) || {};
      let frame = 0;
      const surface = {
        canvas,
        size: { width: 0, height: 0, ratio: 1 },
        room: { width: 0, height: 0 },
        params: desc.params || {},
        value: desc.value,
        api: desc.api || null,
        set: (value) => host.__onChange && host.__onChange(value),
        requestDraw: () => {
          if (frame) return;
          frame = window.requestAnimationFrame(() => {
            frame = 0;
            if (host.__surface && hooks().draw) hooks().draw(surface);
          });
        },
        nextFrame: (fn) => window.requestAnimationFrame(fn),
        cancelFrame: (id) => window.cancelAnimationFrame(id),
        setTools: (list, { onPicture = false } = {}) => {
          paintCardTools(tools, (list || []).filter((one) => one && !one.hidden), false);
          tools.classList.toggle("is-on-picture", onPicture);
          tools.hidden = !tools.children.length;
        },
        setNote: (text, { loading = false, onClick = null } = {}) => {
          note.textContent = text || "";
          note.hidden = !text;
          note.classList.toggle("is-loading", Boolean(loading));
          note.classList.toggle("is-button", Boolean(onClick));
          note.onclick = onClick ? (event) => { event.stopPropagation(); onClick(); } : null;
        },
        setStatus: (text, { error = false } = {}) => {
          status.textContent = text || "";
          status.hidden = !text;
          status.classList.toggle("is-error", Boolean(error));
        },
        setTip: (text, x = 0, y = 0) => {
          tip.textContent = text || "";
          tip.hidden = !text;
          if (!text) return;
          const room = host.getBoundingClientRect();
          look.set(tip, { left: `${Math.max(4, Math.min(x + 14, room.width - tip.offsetWidth - 4))}px`, top: `${Math.max(4, Math.min(y + 16, room.height - tip.offsetHeight - 4))}px` });
        },
        setLegend: (rows, words = "") => {
          legend.replaceChildren();
          legend.hidden = !rows;
          if (!rows) return;
          for (const one of rows) {
            const row = make("div", "mu-canvas-legend-row");
            const swatch = make("span", "mu-canvas-swatch");
            look.set(swatch, { background: one.color });
            row.append(swatch, document.createTextNode(one.text || ""));
            legend.append(row);
          }
          if (words) legend.append(Object.assign(make("div", "mu-canvas-legend-note"), { textContent: words }));
        },
        setCursor: (name) => look.set(canvas, { cursor: name || "" }),
        setAspect: (ratio) => look.set(host, { aspectRatio: ratio > 0 ? String(ratio) : "" }),
        setHeight: (pixels) => look.set(host, { height: pixels > 0 ? `${Math.round(pixels)}px` : "" }),
        setHidden: (on) => host.classList.toggle("is-hidden", Boolean(on)),
        toggleFullscreen: () => {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          else if (host.requestFullscreen) host.requestFullscreen().catch(() => {});
        },
        renewCanvas: () => {
          const fresh = make("canvas", "mu-canvas-surface");
          canvas.replaceWith(fresh);
          host.__resize?.unobserve(canvas);
          canvas = fresh;
          surface.canvas = fresh;
          wire(fresh);
          surface.size = { width: 0, height: 0, ratio: 1 };
          fit();
          return fresh;
        },
        loadImage: async (src) => {
          const response = await window.fetch(src);
          if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
          return window.createImageBitmap(await response.blob());
        },
        loadVideo: (src, { onReady = null, onError = null } = {}) => {
          const video = Object.assign(document.createElement("video"), { src, muted: true, loop: true, playsInline: true, crossOrigin: "anonymous" });
          video.addEventListener("loadeddata", () => onReady && onReady(video));
          video.addEventListener("error", () => onError && onError(video));
          video.play().catch(() => {});
          return video;
        },
        theme: () => {
          const style = getComputedStyle(host);
          const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
          return {
            fg: read("--fg", "#1a1a1a"), muted: read("--fg-muted", "#6b6b6b"), accent: read("--accent", "#2563eb"),
            border: read("--border", "#d0d0d0"), bg: read("--bg-elevated", "#ffffff"),
            mono: read("--font-mono", "monospace"), sans: style.fontFamily || "sans-serif", fontSize: parseFloat(style.fontSize) || 13,
          };
        },
      };
      host.__surface = surface;
      host.__onChange = onChange || null;
      host.__desc = desc;
      const fit = () => {
        const ratio = window.devicePixelRatio || 1;
        const width = Math.max(1, Math.round(canvas.clientWidth));
        const height = Math.max(1, Math.round(canvas.clientHeight));
        if (surface.size.width === width && surface.size.height === height && surface.size.ratio === ratio) return;
        surface.size = { width, height, ratio };
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        surface.requestDraw();
      };
      host.__resize = new window.ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.target !== host) continue;
          const width = Math.round(host.clientWidth);
          const height = Math.round(host.clientHeight);
          if (surface.room.width !== width || surface.room.height !== height) {
            surface.room = { width, height };
            surface.requestDraw();
          }
        }
        fit();
      });
      host.__resize.observe(host);
      const point = (kind) => (event) => {
        const hook = hooks().pointer;
        if (!hook) return;
        const box = canvas.getBoundingClientRect();
        if (kind === "down") {
          canvas.setPointerCapture?.(event.pointerId);
          if (hooks().key) canvas.focus({ preventScroll: true });
        }
        if (kind === "wheel") event.preventDefault();
        hook(surface, {
          kind, x: event.clientX - box.left, y: event.clientY - box.top, button: event.button ?? 0, buttons: event.buttons || 0,
          deltaX: event.deltaX || 0, deltaY: event.deltaY || 0, shiftKey: Boolean(event.shiftKey), ctrlKey: Boolean(event.ctrlKey || event.metaKey),
        });
      };
      const press = (event) => {
        const hook = hooks().key;
        if (!hook || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
        const taken = hook(surface, { key: event.key, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey });
        if (taken) {
          event.preventDefault();
          event.stopPropagation();
        }
      };
      const wire = (one) => {
        host.__resize.observe(one);
        one.addEventListener("pointerdown", point("down"));
        one.addEventListener("pointermove", point("move"));
        one.addEventListener("pointerup", point("up"));
        one.addEventListener("pointercancel", point("cancel"));
        one.addEventListener("pointerleave", point("leave"));
        one.addEventListener("dblclick", point("dblclick"));
        one.addEventListener("wheel", point("wheel"), { passive: false });
        one.addEventListener("keydown", press);
        if (hooks().key) one.tabIndex = 0;
        one.addEventListener("webglcontextlost", (event) => {
          event.preventDefault();
          if (hooks().lost) hooks().lost(surface);
        });
      };
      wire(canvas);
      surface.setTools([]);
      if (hooks().attach) hooks().attach(surface);
      fit();
      surface.requestDraw();
    },
    update(host, desc) {
      host.__desc = desc;
      const surface = host.__surface;
      if (!surface) return;
      surface.params = desc.params || {};
      surface.value = desc.value;
      surface.api = desc.api || null;
      surface.requestDraw();
    },
    unmount(host) {
      const surface = host.__surface;
      if (!surface) return;
      host.__resize?.disconnect();
      const hooks = (host.__desc.control && host.__desc.control.canvas) || {};
      if (hooks.detach) hooks.detach(surface);
      delete host.__surface;
    },
  },

  imagecard: imageCard("imagecard", false),
  imageinput: inputCard(imageCard("imageinput", true), IMAGE_OUTPUT_ONLY),

  // The audio card and the video card: the image card's own chrome -- grip,
  // the one primary action, a label, the link badge, presets, shrink, remove
  // -- over a player instead of a picture, so a voice or a clip reads as the
  // same kind of thing as a picture or a prompt. One implementation (see
  // mediaCard), told which kind it is. They wear the image card's classes
  // (the frame is the same frame) and add the player's.
  //
  // Two uses, as there: an output (`src` given): run, cancel or remove in
  // the primary place, and the file's save on the right; an input (bound to
  // an `audio` / `video` property that may be written): choose or drop a
  // file, which is kept as a file and held by its address, and remove once
  // there is one. A file dragged over it is taken; an address carried here
  // by a grip of the same kind is pasted.
  audiocard: mediaCard("audiocard", MEDIA.audio, false),
  videocard: mediaCard("videocard", MEDIA.video, false),
  audioinput: inputCard(mediaCard("audioinput", MEDIA.audio, true), MEDIA_OUTPUT_ONLY),
  videoinput: inputCard(mediaCard("videoinput", MEDIA.video, true), MEDIA_OUTPUT_ONLY),


  // A text in more than one language, as the shell's text card: the text in the language chosen
  // in the card's bar (the reader's own to begin with, else English, else what there is). A
  // language it has nothing in is there but cannot be chosen -- unless the text can be written,
  // when choosing it is how it is begun.
  multitext: {
    // The text card, over the language shown: its declaration is the text card's.
    extends: "texteditor",
    label: "mu.control.multitext",
    writes: true,
    needs: ["text", "languages"],
    render(desc, onChange) {
      const el = BUILT_IN.texteditor.render(shownIn(desc), (text) => {
        const now = el.__multi;
        onChange({ ...(now.property.get() || {}), [chosenLanguage(now)]: text });
      });
      BUILT_IN.multitext.update(el, desc);
      return el;
    },
    update(el, desc) {
      el.__multi = desc;
      BUILT_IN.texteditor.update(el, shownIn(desc));
      paintLanguages(el, desc);
    },
  },


};


// Keyed child diffing, the same rule the body renderer uses one level up:
// match by key, update in place, move only when the order really changed.
// One card of a cardgrid. Everything it does reads its position off the
// element when it happens, so the same card serves whatever element ends up
// at its place.
function cardgridCard(wrap) {
  const card = document.createElement("div");
  card.className = "mu-cardgrid-card";
  const at = () => Number(card.dataset.nodeKey);

  const handle = document.createElement("span");
  handle.className = "mu-cardgrid-handle";
  handle.draggable = true;
  handle.title = t("mu.action.dragCard");
  handle.innerHTML = '<i class="bi bi-grip-vertical" aria-hidden="true"></i>';
  handle.addEventListener("dragstart", (event) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(at()));
    wrap.__dragging = at();
    card.classList.add("is-dragging");
    wrap.classList.add("is-dragging");
  });
  // Fires on the source however the drag ended, outside the grid included.
  handle.addEventListener("dragend", () => endCardDrag(wrap));

  const slot = document.createElement("div");
  slot.className = "mu-cardgrid-slot";

  const drop = document.createElement("button");
  drop.type = "button";
  drop.className = "mu-cardgrid-remove";
  drop.tabIndex = -1;
  drop.textContent = "\u00d7";
  drop.title = t("mu.action.rowRemove");
  drop.addEventListener("mousedown", (event) => event.preventDefault());
  drop.addEventListener("click", (event) => {
    event.stopPropagation();
    const next = [...wrap.__desc.property.items()];
    next.splice(at(), 1);
    wrap.__onChange(next);
  });

  // Where a carried card would land: before this one or after it.
  const guides = document.createElement("div");
  guides.className = "mu-cardgrid-guides";
  const guide = (where, glyph, titleKey) => {
    const one = document.createElement("button");
    one.type = "button";
    one.className = `mu-cardgrid-guide guide-${where}`;
    one.textContent = glyph;
    one.title = t(titleKey);
    one.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      one.classList.add("is-over");
    });
    one.addEventListener("dragleave", () => one.classList.remove("is-over"));
    one.addEventListener("drop", (event) => {
      event.preventDefault();
      one.classList.remove("is-over");
      endCardDrag(wrap);
      const from = Number(event.dataTransfer.getData("text/plain"));
      const target = at();
      // Moving forward, the gap left behind pulls the target back by one.
      const to =
        where === "after" ? (from < target ? target : target + 1) : from < target ? target - 1 : target;
      const next = [...wrap.__desc.property.items()];
      if (from === to || next[from] === undefined || to < 0 || to >= next.length) return;
      const [taken] = next.splice(from, 1);
      next.splice(to, 0, taken);
      wrap.__onChange(next);
    });
    return one;
  };
  guides.append(guide("before", "\u2190", "mu.action.dropBefore"), guide("after", "\u2192", "mu.action.dropAfter"));

  card.append(handle, slot, drop, guides);
  return card;
}

function endCardDrag(wrap) {
  wrap.__dragging = null;
  wrap.classList.remove("is-dragging");
  wrap.querySelectorAll(".is-dragging").forEach((one) => one.classList.remove("is-dragging"));
}


// A child as a row says it: by its own `name` when it has one, which is what
// a person calls a layer, and by its type otherwise.
function childLabel(item) {
  const own = item.props && typeof item.props.name === "string" ? item.props.name.trim() : "";
  if (own) return own;
  const def = ITEM_TYPES[item.type];
  return def ? t(def.label) : item.type;
}

// Where the add button puts a new node: just below the selection, beside
// it in its own container -- or at the end of the top level.
function insertionPoint(property) {
  const selected = property.selected();
  const node = selected ? property.locate(selected) : null;
  if (!node) return { container: property, parentId: property.item.id, index: null };
  return { container: node.container, parentId: node.container.item.id, index: node.index + 1 };
}

function getItemOf(container, id) {
  return container.children().find((child) => child.id === id) || null;
}

// The ids with one moved a step, clamped to the ends.
function moved(ids, id, by) {
  const next = [...ids];
  const from = next.indexOf(id);
  const to = Math.max(0, Math.min(next.length - 1, from + by));
  if (from < 0 || to === from) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}


// What this file registers, once the modules it uses are handed in (index.js).
export function install() {
  for (const [name, def] of Object.entries({ ...BUILT_IN, ...BADGE_CARD })) registerControl(name, def);
}

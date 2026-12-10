/* view: moved out of core.js (docs/wiki/migration.md). */
import { escapeHtml } from "./pagesettings.js";
import { CONTROLS, ICONS, ITEM_TYPES, chooseControl, presentStaticValue, presentMessage, controlActions, getItem, registerPart, t, describeSpec, ResizeObserver, document, getComputedStyle, requestAnimationFrame, window, designProblem, sectionToolsProblem, setCheckHelpers, checkBeforeDraw, badgeActions, noSectionsIn, cardPortProblem, presentPort, MutationObserver } from "./deps.js";
import { NODE_KINDS, barSpecNodes, cardBarSpecs, listViewBars } from "./nodekinds.js";
import { controlDescriptor, named, withBinds } from "./descriptors.js";
import { askFirst, withVerb } from "./parts.js";

// What view says: "change" with { redraw } after a list's view, a control's
// state or a bound write changed, { save } after a card was folded or sized.
let viewChanged = () => {};
// For the other files of view (nodekinds.js, descriptors.js): viewChanged is set when view connects.
export const announceViewChange = (change) => viewChanged(change);
let onLayoutEvent = () => {};
export function connectEvents(emit, on) {
  viewChanged = (change) => emit("change", change);
  onLayoutEvent = (event, fn) => on("layout", event, fn);
}

// What view puts into others: its parts of a layout file, and dropping the
// controls' states of items that are gone.
export function registerWithOthers() {
  // presentation's checks: how a control node is described, whether a card is a list, whether an
  // address is an entry of one, and whether the shell is up (problems are said from then on).
  setCheckHelpers({ describe: controlDescriptor, cardIsList, isEntry: entryAddress, ready: () => viewHooks.ready() });
  if (typeof document !== "undefined") {
    // A hint's popup closes when the pointer goes down anywhere outside it.
    document.addEventListener("pointerdown", (event) => {
      if (!hintPopup) return;
      if (event.target.closest(".mu-hint-popup") || event.target.closest(".mu-hint")) return;
      if (event.target.closest(".mu-title-menu") || event.target.closest(".action-menu") || event.target.closest(".mu-card-more")) return;
      // The button it was opened from: pressing it again closes it (openPopup's toggle).
      if (hintPopup.__anchor && hintPopup.__anchor.contains(event.target)) return;
      closeHint();
    });
    document.addEventListener("click", notePress, true);
    // What a key does (a hotkey, Enter in a field) is no button's; Enter on a button is a click after it.
    document.addEventListener("keydown", (event) => {
      if (!event.target.closest || !event.target.closest(".mu-confirm-popup")) pressed = null;
    }, true);
    // Rows are fitted when something is drawn; a page made narrower, or a
    // font arriving after the first draw, changes what fits with nothing
    // drawn -- and left a row of numbers on one line with its values cut off.
    if (window) window.addEventListener("resize", scheduleFitPropRows);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", scheduleFitPropRows);
  }
  // view: the controls' states of items that are gone.
  onLayoutEvent("pruned", ({ live }) => {
    for (const id of controlStates.keys()) if (!live.has(id)) controlStates.delete(id);
  });
  // view: the cards that are put away, by the key each is drawn under.
  registerPart("folds", {
    save: () => [...foldedLists].slice(0, 2000),
    load(saved) {
      foldedLists.clear();
      for (const key of Array.isArray(saved) ? saved : []) if (typeof key === "string" && key && keyItemsLive(key)) foldedLists.add(key);
    },
  });
  // view: a card's explicit size, keyed by its stable item/property address.
  // Keep both values: false opens cards whose own default is small.
  registerPart("cardSizes", {
    save: () => [...cardSizes].filter(([key]) => keyItemsLive(key)).slice(0, 2000),
    load(saved) {
      cardSizes.clear();
      for (const entry of Array.isArray(saved) ? saved : []) {
        if (!Array.isArray(entry) || typeof entry[0] !== "string" || !entry[0] || typeof entry[1] !== "boolean") continue;
        if (keyItemsLive(entry[0])) cardSizes.set(entry[0], entry[1]);
      }
    },
  });
  // view: what controls keep of their own, per item.
  registerPart("controlStates", {
    save: () => [...controlStates].flatMap(([id, entries]) => [...entries].map(([key, value]) => [id, key, JSON.parse(value)])),
    load(saved) {
      controlStates.clear();
      for (const entry of Array.isArray(saved) ? saved : []) {
        if (!Array.isArray(entry) || entry.length !== 3) continue;
        const [id, key, value] = entry;
        if (typeof id !== "string" || typeof key !== "string" || value === undefined || !getItem(id)) continue;
        if (!controlStates.has(id)) controlStates.set(id, new Map());
        controlStates.get(id).set(key, JSON.stringify(value));
      }
    },
  });
}

// What view asks of others while it is still core.js (registerViewHook):
//   motionMs()                    -- the motion setting, in ms (apps)
//   resizing()                    -- a seam is being dragged (frames)
//   attachPort(card, grip, port)  -- a card's grip carries its port (mount)
//   attachSink(el, sink)          -- an element takes what is dropped on it (mount)
//   paintExpand(el, node, ctx)    -- a card control that fills its window (mount)
//   ready()                       -- a layout has been read, so design problems
//                                    are reported as they come (operations)
//   noDrag(grip, cardOf)          -- a grip that must not start a window drag (mount)
//   stage()                       -- the element the windows are drawn in (frames)
// and what it says (onView): { redraw } after a list's view changed, { save }
// after a card was folded. They become the view module's slots and event.
export const viewHooks = {
  ready: () => true,
  noDrag: () => {},
  stage: () => document.body,
  motionMs: () => 200,
  resizing: () => false,
  attachPort: () => {},
  attachSink: () => {},
  paintExpand: () => {},
  portPresets: () => null,
};

// A card's bars, with the buttons it was handed besides its primary one at the end of its last bar
// (a bar of their own when it has none): icon buttons, drawn as the header's tools are (toolbuttons).
function cardBarsWith(key, extra, moved) {
  const bars = cardBarSpecs(extra);
  if (!moved.length) return bars;
  const tools = { kind: "control", key: `${key}-tools`, control: "toolbuttons", params: { buttons: moved } };
  if (!bars.length) return [[tools]];
  const last = bars[bars.length - 1];
  const joined = Array.isArray(last) ? [...last, tools] : { ...last, end: [...(last.end || []), tools] };
  return [...bars.slice(0, -1), joined];
}

export function registerViewHook(kind, fn) {
  viewHooks[kind] = fn;
}

// For a module that puts a drop target on an element it holds (mount: an item's own
// `drop`): the target is render's (a hook it registers).
export function attachDropSink(el, sink) {
  viewHooks.attachSink(el, sink);
}

// ---- body nodes -------------------------------------------------------
// An item describes its body as a tree of these, and the renderer diffs
// that tree against the DOM. Nodes never hold state: anything mutable is
// bound to a property, so the same props always rebuild the same body.
//
// There are only three kinds: two containers and one leaf.
//
//   section(key, title, children)   titled block
//   props(key, entries | own)       property table
//   control(key, bind | spec)       any control, bound to a property or not
//
// Everything else -- buttons, lists -- is a control, which is
// what lets a plugin add to the vocabulary: node kinds are closed, but the
// control registry is not. The helpers below are sugar over the same node.
// What a body builds is checked by presentation (presentation/checks.js): the
// rules said as a node is made (a section in a section, a port with odd names)
// come from there too.
export const NODES = {
  // Sections only group a heading and body. Buttons belong to controls or cards.
  // A fourth argument may supply {empty}; the former tools argument is an error.
  section: (key, title, children, extra = {}, ...legacy) => {
    if (!Array.isArray(extra) && extra?.hint && !title) designProblem(`section "${key}" has a hint but no title to put it beside`);
    const problem = Array.isArray(extra) || legacy.length || sectionToolsProblem({ key, ...extra })
      ? `section "${key}" cannot have buttons or tools; put actions on a card or in its body` : "";
    if (problem) designProblem(problem);
    return {
      kind: "section", ...noSectionsIn("section", key, children), key, title, children,
      ...(problem ? { sectionError: problem } : {}),
      empty: !Array.isArray(extra) && extra?.empty || "",
      hint: !Array.isArray(extra) && extra?.hint || "",
    };
  },
  // A warning for a card's tools: a "!" that opens its explanation.
  warning: (text, key = "warning") => ({ key, icon: "exclamation-triangle", hint: text, active: true }),
  // A section drawn as a card: a header with its title, its buttons and a
  // fold toggle, and the children inside -- for one thing among several
  // (a list, an element of one) that should read as a thing you hold,
  // rather than as a heading over the rest of the window. Cards nest. A
  // tool marked `primary` is the card's main act: it leads the header,
  // in words as well as its icon, the way every card's primary button does.
  //
  // `extra.port` is what the card's grip carries: a property, or one entry
  //   of a list ({item, key, entry}) -- which is also how an entry is put
  //   in order, by the move guide every other entry of its list offers.
  //   Every card has the grip; with no port it is only greyed.
  // `extra.add` is the way to a new entry, inside the card under the rest:
  //   {label, run, accepts?, put?(value, kind)} -- a list's own button, not
  //   one on its header; given `accepts`, a value of one of those kinds
  //   dropped on it is a new entry too. `windows(itemId)` does the same for a
  //   window dragged by its handle: the entries it would make there, as
  //   [{label, put}] (none: no guide).
  // `extra.bar` holds controls in the card's bar (the card bar), under its header: nodes in a line
  //   (the first takes the room that is left), or {start, middle, end}, laid out in thirds with the
  //   middle centred on the bar. A card with more than one bar says `extra.bars`, a list of those:
  //   each is a bar of its own, one row, and no bar takes two rows.
  // `extra.onDiscard` puts the card's close button at the right end of its
  //   header: the same one every card that can be thrown away wears.
  // `extra.icon` is no longer drawn on a `side` card (its face is the name); a header's label has no icon.
  // Where a card's title goes is read off where it stands, never said: list
  //   elements (a card in a card that is a list -- it has `add`, `list`, or a
  //   list port -- or a card whose port is an entry) put it in the header;
  //   other cards put it outside, in the card they stand in, as any property's is, and
  //   their header says the type of the value in them (the port's; `extra.type` with no port).
  // `extra.list` says the card is a list even where nothing shows it (no `add`, no list
  //   port): its cards are elements. While it has none it says its own `empty`, if it has one.
  // `extra.empty` is what the card says, inside itself, while it has
  //   nothing in it.
  // `extra.side` runs the header down the card's left side, holding only
  //   the grip and the close button; the icon and the title are the
  //   card's face, and it does not fold -- one entry of a list, held.
  //
  // A card with a title (or a button, a close button, a grip's port) is a
  // thing you hold -- an entry of a list, a list, a property -- and is
  // drawn as one. A card with none of them is only the nesting of what is
  // in it: nothing to look at, so it draws no box, no header and no ground,
  // and its children (and its add button) stand where it stands. Wrapping
  // is therefore free: it never needs "taking out" to keep a form flat.
  card: (key, title, children, tools, extra = {}) => ({
    ...cardPortProblem(key, extra.port),
    kind: "card",
    // A section is a heading over the body of an item: the card's own children
    // are cards and rows. Said when the card is made (see bodyProblems).
    ...noSectionsIn("card", key, children),
    key,
    title,
    children,
    // The header is the shell's: the card's primary button leads it, and the
    // rest of what the card is handed goes to a bar of its own under the
    // header. Its tools are the card's own operations only (presets, fold,
    // delete), added by the shell (nodekinds), never by whoever made the card.
    tools: (tools || []).filter((one) => one && one.primary),
    bars: cardBarsWith(key, extra, (tools || []).filter((one) => one && !one.primary)),
    // Every node in the bars, for what walks the nodes.
    bar: cardBarsWith(key, extra, (tools || []).filter((one) => one && !one.primary)).flatMap(barSpecNodes),
    port: extra.port || null,
    // How the card's presets are loaded, where it is not the port's own property's
    // presets: (anchor) => ... The button is the shell's either way.
    presets: typeof extra.presets === "function" ? extra.presets : null,
    add: extra.add || null,
    sink: extra.sink || null,
    onDiscard: extra.onDiscard || null,
    // `extra.rename` ({ value, set }): a rename tool in the header, which turns the title into a field for the name.
    rename: extra.rename || null,
    // `extra.upload` ({ accept, label, put(dataUrl) }): a primary button that chooses a file of that kind.
    upload: extra.upload || null,
    // The value type a card with no port holds a value of: what its header says.
    type: extra.type || "",
    // The type's name, where that is no registered value type (a list kept as a preset, a preset itself).
    typeName: extra.typeName || "",
    icon: extra.icon || "",
    side: Boolean(extra.side),
    empty: extra.empty || "",
    // `extra.peek`: nodes the card still shows, under its header, while it is folded (a glance at what is in
    // it: a tag list's first badges). Drawn only for that; nothing else walks them.
    peek: Array.isArray(extra.peek) ? extra.peek : [],
    // true, or how the cards line up ("start", "center", "end": the tiles' fixed size too).
    grid: typeof extra.grid === "string" && extra.grid ? extra.grid : Boolean(extra.grid),
    // Its bars go while it fills the window (full view): `fullBars: false`. Shown by default.
    hidesBarsInFull: extra.fullBars === false,
    // What is carried onto the card is offered on its header only (`portOnHead: true`): its body holds ports of its own.
    portOnHead: Boolean(extra.portOnHead),
    // A list that says what property it is, outside above it (`named: true`).
    outsideName: extra.outsideName || "",
    list: Boolean(extra.list),
    // Made by NODES.listCard: a list is always drawn (header, grip), never only a nesting.
    listCard: Boolean(extra.listCard),
    // What an untitled list card is named by (nodekinds listName): the list it shows when that is not its
    // port (`countOf`, an address), and how many it found when it is searched (`count`).
    ...(extra.countOf ? { countOf: extra.countOf } : {}),
    ...(Number.isFinite(extra.count) ? { count: extra.count } : {}),
    // Portless value cards can declare what they represent. Unspecified
    // portless cards are ordinary cards, whose title belongs in the header.
    // A card that shows what its port holds and takes nothing into it: no paste, link or share.
    readonly: Boolean(extra.readonly),
    // What else the card can do that a chain may press, whether drawn now or not (an output card's make and
    // delete, of which it shows one at a time): [{ key, label, run }].
    offers: Array.isArray(extra.offers) ? extra.offers.filter((one) => one && typeof one.run === "function") : [],
  }),
  // The one way to make a list: a card holding the list's elements, drawn whatever it carries (a
  // header with the grip -- greyed when it has no port --, the fold, and the add button under the
  // elements). A list is a property, so its name stands outside the box (as a row's label does) and
  // never in the header: `extra.title` where nothing above names it (a list inside an element), left
  // out where the section's title does. `extra` is the card's own (`port`, `add`, `empty`, `bars`,
  // `sink`, `icon`, `readonly`) and `tools` the buttons of its header. (NODES.list is the picker, a
  // list of choices.) A list made with NODES.card (an `add`, `list: true` or a port that holds a
  // list) is a mistake of the spec (presentation/checks.js, listCardProblem).
  //   `extra.view` is what the card shows of its list besides the entries (see listViewBars): a search, the
  //   filters and the pages, drawn in its bars -- the card's own, before any `bars` it is given.
  listCard: (key, children, extra = {}) => {
    const { tools = [], title = "", listCard, list, view, ...own } = extra || {};
    const bars = view ? [...listViewBars(key, view), ...cardBarSpecs(own)] : null;
    return NODES.card(key, title, children, tools, { ...own, ...(bars ? { bars, bar: undefined } : {}), list: true, listCard: true });
  },
  // Nodes side by side rather than stacked: a search box and the switch
  // that lays out what it finds belong on one line. The first child takes
  // the room that is left; the rest keep their own width.
  bar: (key, children) => ({ kind: "bar", key, children }),
  // Nodes held at the top of the window, in the item's bar, while the body
  // scrolls under them: for what is wanted at a glance whatever is being
  // read -- the state of a program the item talks to. Anywhere but a window
  // of its own (an item drawn inside another) they are in the body, in place.
  pinned: (key, children) => ({ kind: "pinned", key, children }),
  props: (key, entries) => ({ kind: "props", key, entries }),
  ownProps: (key) => ({ kind: "props", key, own: true }),

  // `bind` names a property; an object names a control and its parameters.
  // Passing both binds the property but draws it with another control --
  // which is how one value can be demonstrated in several of them.
  // `bind` names a property; an object names a control and its parameters,
  // or carries a descriptor the body built itself (`desc`).
  control: (key, bind, extra) =>
    typeof bind === "string"
      ? { kind: "control", key, bind, control: extra && extra.control, params: extra }
      : { kind: "control", key, control: bind.control, desc: bind.desc, params: bind },

  list: (key, entries, selected, bind) => ({
    kind: "control",
    key,
    bind,
    control: "picker",
    params: { entries, selected },
  }),
  // A set of actions as icon tiles or as rows -- see the gallery control.
  gallery: (key, items, layout = "grid") => ({
    kind: "control",
    key,
    control: "gallery",
    params: { items, layout },
  }),
  actions: (key, buttons) => ({
    kind: "control",
    key,
    control: "buttonrow",
    params: { buttons },
  }),
};

// A read-only label/value pair, expressed as a descriptor so it renders
// through the same code as a real editor.
export function row(key, label, value) {
  return { key, label, type: "string", params: {}, value: String(value), readonly: true };
}

// ---- rendering -------------------------------------------------------
// A role ("split") or a Bootstrap icon name ("house") -- both work, and a
// role that has not been registered falls through to being one.
export function iconMarkup(name) {
  return `<i class="bi bi-${escapeHtml(ICONS[name] || name)}" aria-hidden="true"></i>`;
}

export function iconEl(name, className = "mu-icon") {
  const el = document.createElement("i");
  el.className = `${className} bi bi-${ICONS[name] || name}`;
  el.setAttribute("aria-hidden", "true");
  return el;
}

// ---- hints -----------------------------------------------------------
// A "?" beside something, and what it has to say when pressed. One at a
// time, belonging to nothing, gone on the next click anywhere else -- a
// glance, the same gesture
// asked of two different things.
//
// It is a piece of DOM rather than a control so that a control can put one
// inside itself. Where one may stand is narrow, on purpose: in a section's
// title (`NODES.section(key, title, children, { hint })`) or in a value's
// label (a `hint` on its spec) -- never alone, and never in a card's header,
// which holds what is done with the card and not what the section is about.
//
// Fixed, and measured against the button, so it is not clipped by whatever
// the button happens to be inside -- a section that scrolls, a table cell,
// a window narrower than the sentence.
let hintPopup = null;

export function closeHint() {
  if (!hintPopup) return;
  const closing = hintPopup;
  hintPopup = null;
  closing.remove();
  // Who waits on it is told, however it closed (a question let go).
  if (closing.__closed) closing.__closed();
}

// The button pressed last, which what it set going asks under (items' askIn): null once something
// else was pressed, or a key. One in a popup is the button the popup is of, and a press passed on
// to a button that is not shown (a menu's, for the bar's own) is the menu's.
let pressed = null;
function notePress(event) {
  const button = event.target.closest ? event.target.closest("button, [role=button]") : null;
  const popup = button && button.closest(".mu-hint-popup, .mu-title-menu");
  if (popup) pressed = popup.__anchor || null;
  else if (!button || button.getClientRects().length) pressed = button;
}
export const pressedIn = (win) => (pressed && pressed.isConnected && pressed.getClientRects().length && pressed.closest(".mu-window") === win ? pressed : null);

// Whatever it is, said beside the button that was pressed. Text for a hint,
// a short list of buttons for a bar that has folded its own away -- the
// placing and the one-at-a-time rule are the same either way, so they are
// written once.
export function openPopup(anchor, content, className) {
  const wasFor = hintPopup && hintPopup.__anchor;
  closeHint();
  if (wasFor === anchor) return null;
  const popup = document.createElement("div");
  popup.className = className;
  popup.append(content);
  popup.__anchor = anchor;
  document.body.append(popup);
  // Under the button and aligned to its right, pulled back inside the
  // viewport where that would put it off an edge. Right, because these sit
  // at the right-hand end of the things they belong to.
  const shown = anchor.getClientRects().length
    ? anchor
    : (anchor.closest(".mu-card-head") && anchor.closest(".mu-card-head").querySelector(":scope > .mu-card-more")) || anchor;
  const at = shown.getBoundingClientRect();
  const size = popup.getBoundingClientRect();
  const wanted = className === "mu-title-menu" ? at.right - size.width : at.left;
  const left = Math.max(4, Math.min(wanted, window.innerWidth - size.width - 4));
  const below = at.bottom + 4;
  const top = below + size.height > window.innerHeight - 4 ? Math.max(4, at.top - size.height - 4) : below;
  popup.style.left = `${Math.round(left)}px`;
  popup.style.top = `${Math.round(top)}px`;
  hintPopup = popup;
  return popup;
}

export function openHint(button) {
  const text = button.__hint || "";
  if (!text) {
    closeHint();
    return;
  }
  openPopup(button, document.createTextNode(text), "mu-hint-popup");
}

// The title bar's own buttons the bar is not wearing: switched off in the app
// settings, or folded away for room. Built from the buttons that are there
// rather than from a second list of what they do: pressing one in here
// presses the real one, so the menu can never drift from the bar it stands
// in for.
export function openTitleMenu(button, frame) {
  const collapsed = frame.classList.contains("is-collapsed");
  const wanted = collapsed
    ? ["action-expand", "action-settings", "action-remove-sash", "action-bay-settings", "action-delete"]
    : ["action-detail", "action-presets", "action-settings", "action-prev-sash", "action-next-sash", "action-unsash", "action-add-sash", "action-remove-sash", "action-bay-settings", "action-pin", "action-collapse", "action-delete"];
  const list = document.createElement("div");
  const bar = frame.querySelector(":scope > .mu-titlebar");
  const reals = wanted
    .flatMap((name) =>
      Array.from(bar.querySelectorAll(`.${name}`)).concat(
        name === "action-expand" ? Array.from(bar.querySelectorAll(".action-expand-toward")) : []
      )
    )
    .filter((real) => !real.hidden)
    .filter((real) => !real.getClientRects().length);
  for (const real of reals) {
    const name = real.classList[1];
    const entry = document.createElement("button");
    entry.type = "button";
    entry.className = `mu-title-menu-item ${name}-menu`;
    const icon = real.querySelector(".bi");
    entry.append(
      Object.assign(document.createElement("i"), { className: icon ? icon.className : "bi" }),
      Object.assign(document.createElement("span"), { textContent: real.title })
    );
    entry.addEventListener("click", (event) => {
      event.stopPropagation();
      closeHint();
      real.click();
    });
    list.append(entry);
  }
  openPopup(button, list, "mu-title-menu");
}

// A hint button, and the way to tell it what to say. `setHint("")` leaves
// it with nothing to show, so it hides itself rather than opening an empty
// popup when pressed.
// A list, in a card: every control that is a list of things is drawn
// inside one, so a list reads as one thing among the others in a window
// and can be put away. The header has the fold toggle and, for now,
// nothing else. `key` names the list, so it stays folded through redraws
// and rebuilds while the page is open.
//
// The control returns what this returns from render(), and finds its own
// list again as `.__list` in update().
export const foldedLists = new Set();

// Card size is a choice about how the layout is being read, kept beside
// the list cards that are folded. A stored false is meaningful too: some
// cards start small, so opening one has to override that default.
export const cardSizes = new Map();

export const controlStates = new Map();

// A key that names an item that is gone is dropped with it -- item ids are
// spelled `i<number>` wherever a key holds one.
export const keyItemsLive = (key) => (key.match(/(?:^|[^A-Za-z0-9])(i\d+)(?![A-Za-z0-9])/g) || []).every((one) => getItem(one.replace(/^[^i]*/, "")));

export const foldChanged = () => viewChanged({ save: true });

// Where a card or control stands: the item it is drawn for and its steps down the drawn tree from the body (each
// step a node's kind and key, which are one among its siblings). It is what the view remembers of a place -- a
// card folded, its size, a list shown for editing -- so that two places never share it, whatever they show and
// whoever named their nodes; the same value shown in two places is two places.
export const placeKey = (ctx, path) => [(ctx && ctx.item && ctx.item.id) || "", ...(path || []).map((step) => step.join(":"))].join("/");

// The icon of a fold button, drawn the same on every card that folds: the
// way out while what it holds is put away, the way in while it is shown.
export const foldIcon = (folded) => `bi bi-${folded ? "arrows-expand" : "arrows-collapse"}`;

export function cardIsShrunk(key, fallback = false) {
  return cardSizes.has(key) ? cardSizes.get(key) : Boolean(fallback);
}

export function hasCardSize(key) {
  return cardSizes.has(key);
}

export function setCardShrunk(key, shrunk) {
  if (typeof key !== "string" || !key) return false;
  const value = Boolean(shrunk);
  if (cardSizes.get(key) === value) return false;
  cardSizes.set(key, value);
  viewChanged({ save: true });
  return true;
}

// A card's content can change its height when it is shrunk. Animate the
// frame from its old height to the new one, respecting the shell's motion
// setting and reduced-motion preference. This also works when the class
// being changed lives on a child of the frame.
export function animateCardResize(frame, change) {
  if (!frame || typeof change !== "function") return;
  const previous = frame.__cardResizeAnimation;
  const wasVisible = frame.isConnected && frame.getClientRects().length > 0;
  const inFlight = previous && wasVisible ? frame.getBoundingClientRect() : null;
  if (previous) {
    previous.onfinish = null;
    previous.oncancel = null;
    previous.cancel();
    frame.style.overflow = frame.__cardResizeOverflow || "";
    delete frame.__cardResizeAnimation;
    delete frame.__cardResizeOverflow;
  }
  const canAnimate =
    wasVisible &&
    !lessMotion() &&
    typeof frame.animate === "function";
  const before = canAnimate ? inFlight || frame.getBoundingClientRect() : null;
  change();
  if (!before) return;
  const after = frame.getBoundingClientRect();
  const height = Math.abs(before.height - after.height) > 0.5;
  const width = Math.abs(before.width - after.width) > 0.5;
  if (!height && !width) return;

  const from = {};
  const to = {};
  if (height) {
    from.height = before.height + "px";
    to.height = after.height + "px";
  }
  if (width) {
    from.width = before.width + "px";
    to.width = after.width + "px";
  }
  frame.__cardResizeOverflow = frame.style.overflow;
  frame.style.overflow = "hidden";
  const animation = frame.animate([from, to], { duration: motionMs(), easing: MOTION_EASE });
  frame.__cardResizeAnimation = animation;
  const settle = () => {
    if (frame.__cardResizeAnimation !== animation) return;
    frame.style.overflow = frame.__cardResizeOverflow || "";
    delete frame.__cardResizeAnimation;
    delete frame.__cardResizeOverflow;
  };
  animation.onfinish = settle;
  animation.oncancel = settle;
  setTimeout(() => {
    if (frame.__cardResizeAnimation !== animation) return;
    try {
      animation.finish();
    } catch {
      settle();
    }
  }, motionMs() + 150);
}

export function setCardSizeClass(frame, shrunk, className = "is-shrunk") {
  if (!frame || !frame.classList) return;
  const value = Boolean(shrunk);
  if (frame.classList.contains(className) === value) return;
  animateCardResize(frame, () => frame.classList.toggle(className, value));
}

// Folding and opening a card's body: the body grows or shrinks to its height
// instead of appearing and vanishing, unless motion is to be kept low.
export function foldBody(body, folded) {
  const was = body.__folded;
  body.__folded = folded;
  if (was === undefined || was === folded || lessMotion() || !body.isConnected) {
    body.hidden = folded;
    return;
  }
  body.getAnimations().forEach((one) => one.cancel());
  const duration = motionMs();
  body.style.overflow = "hidden";
  // A body that grows to fill its card (one holding a growing control, in a window it fills) takes the height it is
  // animated through only while it does not grow: else the grow wins and it jumps.
  body.style.flex = "none";
  // Where it ends up, whichever of the animation's finish and the timer
  // below gets there first: a page that is not being drawn (a hidden tab)
  // does not run animations on.
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    body.style.overflow = "";
    body.style.flex = "";
    // Still the way it was going -- it may have been turned round meanwhile.
    if (body.__folded === folded) body.hidden = folded;
  };
  let run;
  if (!folded) {
    body.hidden = false;
    const height = body.scrollHeight;
    run = body.animate([{ height: "0px", opacity: 0 }, { height: `${height}px`, opacity: 1 }], { duration, easing: MOTION_EASE });
  } else {
    const height = body.getBoundingClientRect().height;
    run = body.animate([{ height: `${height}px`, opacity: 1 }, { height: "0px", opacity: 0 }], { duration, easing: MOTION_EASE });
  }
  run.onfinish = settle;
  run.oncancel = () => {
    settled = true;
    body.style.overflow = "";
    body.style.flex = "";
  };
  setTimeout(() => {
    if (settled) return;
    try {
      run.cancel();
    } catch (error) {
      /* already over */
    }
    settled = false;
    settle();
  }, duration + 150);
}

// Node cards just opened whose cards inside are still folded: their next
// press opens those (see NODE_KINDS.card).
export const openingCards = new Set();

export function listCard(list, { key = "" } = {}) {
  const card = document.createElement("div");
  card.className = "mu-card mu-listcard";
  const head = Object.assign(document.createElement("div"), { className: "mu-card-bar mu-listcard-head" });
  const fold = Object.assign(document.createElement("button"), { type: "button", className: "mu-icon-button mu-listcard-fold" });
  fold.append(Object.assign(document.createElement("i"), { className: "bi" }));
  const body = Object.assign(document.createElement("div"), { className: "mu-listcard-body" });
  body.append(list);
  // The header every card has: the grip at the left (carrying nothing
  // until a control attaches a port to it), the fold -- and whatever else
  // -- at the right. The list's name is its property's, outside it: a
  // label goes inside a card only when the card is one element of a list.
  const grip = Object.assign(document.createElement("button"), { type: "button", className: "mu-icon-button mu-port-grip is-inert" });
  grip.append(Object.assign(document.createElement("i"), { className: "bi bi-grip-vertical" }));
  const gap = Object.assign(document.createElement("span"), { className: "mu-textcard-gap mu-card-gap" });
  head.append(grip, gap, fold);
  card.append(head, body);
  card.__list = list;
  card.__grip = grip;
  fitCardHead(head);
  const paint = () => {
    const folded = card.classList.contains("is-folded");
    fold.firstElementChild.className = foldIcon(folded);
    fold.title = t(folded ? "mu.action.unfoldList" : "mu.action.foldList");
    fold.setAttribute("aria-expanded", String(!folded));
    foldBody(body, folded);
  };
  card.classList.toggle("is-folded", Boolean(key) && foldedLists.has(key));
  fold.addEventListener("click", (event) => {
    event.stopPropagation();
    const folded = !card.classList.contains("is-folded");
    card.classList.toggle("is-folded", folded);
    if (key) folded ? foldedLists.add(key) : foldedLists.delete(key);
    paint();
    foldChanged();
  });
  paint();
  return card;
}

// ---- card headers ---------------------------------------------------------
// One rule for every card's header: on the left the grip and the primary
// button (run, upload, edit -- whatever the card is for), nothing else; on
// the right the rest. When the header is too narrow for all of it, the
// primary button gives up its words first and keeps its icon, and then the
// buttons on the right fold into a menu button of their own.
//
// A control builds its header in that order and hands it here once, and
// again after anything in it changes. Which buttons are which is read off
// the header: `.mu-port-grip` and `.is-primary` stay; every other button
// that is a direct child folds.
export const cardHeads = new WeakSet();

export const pendingHeads = new Set();

// Made the first time a header is watched (the page is handed in by then).
let headWatcher = null;
function headWatcherOf() {
  if (headWatcher === null) headWatcher = typeof ResizeObserver === "function" ? makeHeadWatcher() : false;
  return headWatcher || null;
}
export const headObserver = { observe: (el) => headWatcherOf()?.observe(el) };
const makeHeadWatcher = () =>
  new ResizeObserver((entries) =>
        entries.forEach((one) => {
          // A header is fitted to its width: one that only grew taller, or
          // that has not moved since it was fitted, has nothing to redo.
          if (one.target.__fitWidth === one.target.clientWidth) return;
          queueFit(one.target);
        })
      );

export const foldingTools = (head) =>
  (head.querySelector(":scope > [data-after-card-tool]")
    ? [...head.children].sort((a, b) => Number(a.style.order) - Number(b.style.order))
    : [...head.children])
    .flatMap((one) => (one.classList.contains("mu-nodecard-tools") ? [...one.children] : [one]))
    .filter(
      (one) =>
        one.tagName === "BUTTON" &&
        !one.classList.contains("mu-port-grip") &&
        !one.classList.contains("is-primary") &&
        !one.classList.contains("mu-card-more")
    );

// Coalesced into one pass after the current redraw: a refresh updates every
// card, and each asks. A microtask rather than a frame, so a page that is
// not being painted (a hidden tab) still ends up fitted.
export function queueFit(head) {
  const first = !pendingHeads.size;
  pendingHeads.add(head);
  // While a seam is being dragged the headers are left as they are: every
  // window under it changes width at every step, and fitting each one is far
  // more than the drag can afford. They are fitted once, where it is let go.
  if (first && !viewHooks.resizing()) queueMicrotask(flushFits);
}

export function flushFits() {
  if (viewHooks.resizing()) return;
  const heads = [...pendingHeads];
  pendingHeads.clear();
  fitHeads(heads);
  stackStickyBars();
}

// Bars held at the top while their card scrolls (sticky), several rows of them one after another: each row is held
// under the ones before it, not over them (all at the same top, only the last row would be seen).
function stackStickyBars() {
  for (const bar of document.querySelectorAll(".mu-action-bar + .mu-action-bar")) {
    const before = bar.previousElementSibling;
    const style = getComputedStyle(bar);
    if (style.position !== "sticky") continue;
    // The first row's own top (it may be pulled over its body's padding), then each row's height in turn.
    let top = parseFloat(getComputedStyle(before).top) || 0;
    if (before.style.top) top = parseFloat(before.style.top) || 0;
    const next = `${top + before.getBoundingClientRect().height}px`;
    if (bar.style.top !== next) bar.style.top = next;
  }
}

// The order a card header's buttons stand in, whatever order a control
// built them in: on the left the grip, then the primary; then any text the
// header carries; the gap; then the rest -- anything without a role of its
// own in the order it came, then copy, open, presets, shrink, and close at the right end -- and the menu button after them.
// Set as flex `order`, not by moving the elements: controls find their
// buttons by position.
export const HEAD_ROLES = [
  ["close", (icon) => /\bbi-x(-lg)?\b/.test(icon)],
  ["shrink", (icon) => /\bbi-arrows-(collapse|expand)\b/.test(icon)],
  ["fill", (icon) => /\bbi-arrows-angle-(expand|contract)\b/.test(icon)],
  ["presets", (icon) => icon.includes(`bi-${ICONS.preset}`)],
  ["open", (icon) => /\bbi-box-arrow-up-right\b/.test(icon)],
  ["copy", (icon) => /\bbi-(copy|clipboard)\b/.test(icon)],
];

export function orderHead(head) {
  [...head.children].forEach((el, index) => {
    let order;
    if (el.classList.contains("mu-port-grip")) order = -30;
    else if (el.classList.contains("is-primary") || el.classList.contains("mu-nodecard-lead")) order = -20;
    else if (el.classList.contains("mu-nodecard-tools")) {
      const anchor = HEAD_ROLES.findIndex(([name]) => name === el.dataset.afterCardTool);
      order = anchor < 0 ? 100 + index : 991 - anchor * 10;
    }
    else if (el.classList.contains("mu-card-more")) order = 1000;
    else if (el.classList.contains("mu-card-gap") || el.classList.contains("workflow-card-gap")) order = 0;
    else if (el.classList.contains("mu-nodecard-icon")) order = -15;
    // The badge stands before the title, with the buttons: the title is centred on the header whether it is there or not.
    else if (el.classList.contains("mu-port-link")) order = -18;
    else if (el.tagName !== "BUTTON") order = -10;
    else {
      const icon = (el.querySelector(".bi:not(.mu-icon-badge)") || {}).className || "";
      const role = HEAD_ROLES.findIndex(([, test]) => test(icon, el));
      // Counted from the right: close is the last of them.
      order = role >= 0 ? 990 - role * 10 : 100 + index;
    }
    if (el.style.order !== String(order)) el.style.order = String(order);
  });
}

// A card header's label, and the icon before it: what the header says.
export const HEAD_LABEL = ":scope > .mu-nodecard-label, :scope > .mu-textcard-label, :scope > .mu-imagecard-label, :scope > .workflow-card-label";

export function headTitle(head) {
  const label = head.querySelector(HEAD_LABEL);
  if (!label || label.hidden || !label.textContent.trim() || !label.getClientRects().length) return null;
  const icon = head.querySelector(":scope > .mu-nodecard-icon");
  return icon && !icon.hidden && icon.getClientRects().length ? [icon, label] : [label];
}

// Centred on the header, the way a window's title is on its bar -- moved
// aside only as far as the buttons on either side need, and cut short only
// when even that is not enough. Done with a left margin on the first of it,
// so nothing in the header changes place in the DOM.
export function centreHeadTitle(head) {
  const one = centreShiftOf(head);
  if (one) one.el.style.marginLeft = `${one.shift}px`;
}

export function centreShiftOf(head) {
  // A property label is outside the box (see NODES.card); only the title is centred in the header.
  const parts = headTitle(head);
  if (!parts) return null;
  const box = head.getBoundingClientRect();
  const left = parts[0].getBoundingClientRect().left;
  const right = parts[parts.length - 1].getBoundingClientRect().right;
  const width = right - left;
  let lo = box.left;
  let hi = box.right;
  for (const el of head.children) {
    if (parts.includes(el) || el.classList.contains("mu-prop-label") || el.classList.contains("mu-card-gap") || el.classList.contains("workflow-card-gap")) continue;
    if (!el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (r.right <= left + 1) lo = Math.max(lo, r.right);
    else if (r.left >= right - 1) hi = Math.min(hi, r.left);
  }
  const start = Math.max(lo + TITLE_GAP, Math.min(box.left + (box.width - width) / 2, hi - TITLE_GAP - width));
  const shift = start - left;
  return shift > 0.5 ? { el: parts[0], shift } : null;
}

// Headers fitted together, a phase at a time -- every write to all of them,
// then every read of all of them -- so that fitting a screenful of cards asks
// the browser for a layout a few times and not a few times per card.
export function fitHeads(all) {
  // Every order written before any width is read: a read after each write
  // had the browser lay the page out again once per header -- seconds, for a
  // sash with a long list of cards coming in.
  all.forEach(orderHead);
  const heads = all.filter((head) => head.isConnected && head.clientWidth);
  const over = (head) => head.scrollWidth > head.clientWidth + 1;
  // Measured from where the title sits on its own, not where it was put, and
  // with every label at full size.
  for (const head of heads) {
    head.classList.remove("is-tight", "is-folded");
    head.querySelectorAll(`${HEAD_LABEL}, :scope > .mu-nodecard-icon`).forEach((one) => {
      if (one.style.marginLeft) one.style.marginLeft = "";
    });
    head.classList.add("is-measuring");
  }
  // The primary's words go first, then the tools, and a label is cut to an
  // ellipsis only after both.
  const tight = heads.filter(over);
  for (const head of tight) head.classList.add("is-tight");
  const folded = tight.filter((head) => over(head) && foldingTools(head).some((one) => !one.hidden));
  for (const head of folded) head.classList.add("is-folded");
  for (const head of heads) head.classList.remove("is-measuring");
  for (const head of heads) {
    // What this header needs on its own: 0 as it is, 1 the primary down to
    // its icon, 2 the rest folded into the menu.
    head.__fit = head.classList.contains("is-folded") ? 2 : head.classList.contains("is-tight") ? 1 : 0;
    head.__fitWidth = head.clientWidth;
  }
  const shifts = heads.map(centreShiftOf);
  for (const one of shifts) if (one) one.el.style.marginLeft = `${one.shift}px`;
  heads.forEach(settleList);
  // What it was fitted with, so a redraw that changes nothing in it fits it no more.
  for (const head of heads) head.__fitSig = headSig(head);
}

// The cards of one list wear one header: when any of them has to give up
// its words, or fold its buttons into the menu, every card of the list
// does, so the grips, the primary buttons and the menus stand in lines
// down the list instead of each card deciding for itself. A list is the
// cards a card holds (NODES.card inside NODES.card); each keeps what it
// needs on its own (`__fit`) and the list shows the most of them.
export function settleList(head) {
  const card = head.parentElement;
  const box = card && card.parentElement;
  if (!box || !card.classList.contains("mu-nodecard")) return;
  const heads = [...box.children]
    .filter((one) => one.classList.contains("mu-nodecard") && !one.classList.contains("is-side") && !one.classList.contains("is-plain"))
    .map((one) => one.firstElementChild)
    .filter((one) => one && one.classList.contains("mu-card-head"));
  const level = heads.reduce((most, one) => Math.max(most, one.__fit || 0), 0);
  for (const one of heads) {
    if (one === head && one.__fit === level) continue;
    const had = [one.classList.contains("is-tight"), one.classList.contains("is-folded")];
    // A menu is only for a card that has something to put in it.
    const fold = level >= 2 && foldingTools(one).some((tool) => !tool.hidden);
    one.classList.toggle("is-tight", level >= 1);
    one.classList.toggle("is-folded", fold);
    // A different set of buttons beside the title: centred again.
    if (had[0] !== (level >= 1) || had[1] !== fold) centreHeadTitle(one);
  }
}

export function fitCardHead(head) {
  if (!head) return;
  if (!cardHeads.has(head)) {
    cardHeads.add(head);
    head.classList.add("mu-card-head");
    // Whatever grip the header has -- built by the control or given here
    // -- says so when held with nothing to carry.
    const own = head.querySelector(":scope > .mu-port-grip");
    if (own) viewHooks.noDrag(own, () => head.parentElement);
    // Every card has a grip: one that did not build its own is given one
    // here -- at the end, where it moves no button a control finds by
    // position; its order puts it first. Until the control says what it
    // carries (attachPort), it is there and does nothing.
    if (!head.querySelector(":scope > .mu-port-grip")) {
      const grip = document.createElement("button");
      grip.type = "button";
      grip.className = "mu-icon-button mu-port-grip is-inert";
      grip.innerHTML = '<i class="bi bi-grip-vertical" aria-hidden="true"></i>';
      head.append(grip);
      viewHooks.noDrag(grip, () => head.parentElement);
    }
    const more = document.createElement("button");
    more.type = "button";
    more.className = "mu-icon-button mu-card-more";
    more.title = t("mu.action.moreButtons");
    more.innerHTML = iconMarkup("menu");
    more.addEventListener("click", (event) => {
      event.stopPropagation();
      // The folded buttons, as a list: each entry presses the real one, so
      // whatever it does stays the control's business.
      const list = document.createElement("div");
      for (const real of foldingTools(head)) {
        if (real.hidden) continue;
        const entry = document.createElement("button");
        entry.type = "button";
        entry.className = "mu-title-menu-item";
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
    head.append(more);
    if (headObserver) headObserver.observe(head);
  } else {
    // Kept last, whatever was appended since.
    const more = head.querySelector(":scope > .mu-card-more");
    if (more && more !== head.lastElementChild) head.append(more);
  }
  // Redrawn with nothing in it changed (the same buttons, shown or not, the same words): fitted as it was. A change
  // of width is the watcher's to see.
  if (head.__fitSig !== undefined && head.__fitSig === headSig(head)) return;
  queueFit(head);
}

// What a header's fit depends on besides its width: what is in it, which of it is shown, and its words.
function headSig(head) {
  let sig = "";
  for (const el of head.children) {
    sig += `${el.className}|${el.hidden ? 1 : 0}|${el.style.display}|${el.textContent}|`;
    if (el.classList.contains("mu-nodecard-tools")) for (const one of el.children) sig += `${one.hidden ? 1 : 0}`;
  }
  return sig;
}

// The one button that lets a value go from where it is held (the property, field or input back to empty):
// a primary "Remove" (外す) with the x. Never "Delete": nothing is deleted from anywhere. As a tool (a
// card's lead, a header's tools, a media card's action): the verb "release", {key, verb, label, icon, title,
// primary, disabled, run}. `title` says what is let go of where the word alone does not.
export function releaseTool(run, { key = "release", title = "", disabled = false } = {}) {
  return withVerb({ key, verb: "release", title, primary: true, disabled: Boolean(disabled), run });
}

export function hintButton(label = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mu-icon-button mu-hint";
  button.title = label;
  button.append(Object.assign(document.createElement("i"), { className: "bi bi-question-circle" }));
  button.__hint = "";
  button.setHint = (text, title = button.title) => {
    button.__hint = text || "";
    button.title = title;
    button.hidden = !button.__hint;
    if (!button.__hint && hintPopup && hintPopup.__anchor === button) closeHint();
  };
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    openHint(button);
  });
  return button;
}

// ---- the body renderer ------------------------------------------------
// Nodes are matched to DOM by `key`, so an unchanged control is updated in
// place instead of being replaced. That is what lets a text field keep its
// focus and caret while another window redraws around it.
// What a container says while it holds nothing: put after its children are
// drawn, and taken away by the next draw (it carries no node key).
// `fallback`: what is said when the node says nothing of its own (a card: "nothing yet", so an empty card keeps its
// body and does not fall apart into its header).
export function paintEmpty(container, node, fallback = "") {
  const there = container.querySelector(":scope > .mu-empty");
  const nothing = !(node.children || []).filter(Boolean).length;
  const said = node.empty || fallback;
  if (!nothing || !said) {
    if (there) there.remove();
    return;
  }
  if (there) {
    if (there.textContent !== said) there.textContent = said;
    return;
  }
  container.append(Object.assign(document.createElement("div"), { className: "mu-empty", textContent: said }));
}

export function renderNodes(container, nodes, ctx, parentPath = []) {
  const next = nodes.filter(Boolean);
  const keys = new Set(next.map((node) => String(node.key)));
  const existing = new Map();
  // Drop disappearing nodes before matching positions so a surviving
  // sibling can stay attached, including while one of its fields has focus.
  for (const child of Array.from(container.children)) {
    // A bar's menu of what does not fit is the bar's, not one of its nodes.
    if (child.classList.contains("mu-bar-more")) continue;
    if (keys.has(child.dataset.nodeKey)) existing.set(child.dataset.nodeKey, child);
    else {
      teardownTree(child);
      child.remove();
    }
  }

  let cursor = container.firstElementChild;

  next.forEach((node) => {
    const key = String(node.key);
    const path = [...parentPath, [node.kind, key]];
    let el = existing.get(key);
    const kind = NODE_KINDS[node.kind];
    // Same key and same kind is not always the same element: a control node
    // keeps its key while switching control, and the DOM one control built
    // is not something another can update.
    if (el && (el.dataset.nodeKind !== node.kind || (kind.matches && !kind.matches(el, node, ctx)))) {
      // Step the cursor past it first: it is about to leave the DOM, and an
      // insertBefore against a detached reference node throws.
      if (el === cursor) cursor = cursor.nextElementSibling;
      teardownTree(el);
      el.remove();
      el = undefined;
    }
    if (el) {
      kind.update(el, node, ctx, path);
    } else {
      el = kind.create(node, ctx, path);
      el.dataset.nodeKey = key;
      el.dataset.nodeKind = node.kind;
    }
    if (el === cursor) cursor = cursor.nextElementSibling;
    else container.insertBefore(el, cursor);
  });
  // A bar row with a side card in it is as tall as that card: the row says so.
  const row = container.closest(".mu-action-bar-row");
  if (row) row.classList.toggle("holds-side", Boolean(row.querySelector(".mu-nodecard.is-side")));
}

// A widget owns its DOM; the host carries which control mounted it so the
// teardown below can find it again.
// The element a node path names under `root` (the path renderNodes gives each node:
// [[kind, key], ...] from the top of the tree): each step is the nearest descendant
// with that kind and key -- one inside a node of its own belongs to that node.
export function nodeAt(root, path) {
  let at = root;
  for (const [kind, key] of path) {
    const owner = (el) => el.parentElement && el.parentElement.closest("[data-node-key]");
    const next = Array.from(at.querySelectorAll("[data-node-key]")).find((el) => {
      if (el.dataset.nodeKey !== String(key) || el.dataset.nodeKind !== kind) return false;
      const up = owner(el);
      return at === root ? !up || up === root || !root.contains(up) : up === at;
    });
    if (!next) return null;
    at = next;
  }
  return at === root ? null : at;
}

// Draw one node again where it stands, by its path, and leave the rest of the tree
// as it is (docs/single-dom-module-proposal.md, "更新の単位"): updated in place when
// it is still the same kind of node, made anew and put in its place otherwise.
// Whether the path led to a node. The redraw is still whole windows today; this is
// the entry that per-property redraws will use.
export function redrawNodeAt(root, path, node, ctx) {
  const el = nodeAt(root, path);
  if (!el || !node) return false;
  const kind = NODE_KINDS[node.kind];
  if (!kind) return false;
  if (el.dataset.nodeKind === node.kind && el.dataset.nodeKey === String(node.key) && (!kind.matches || kind.matches(el, node, ctx))) {
    kind.update(el, node, ctx, path);
    return true;
  }
  const fresh = kind.create(node, ctx, path);
  fresh.dataset.nodeKey = String(node.key);
  fresh.dataset.nodeKind = node.kind;
  teardownTree(el);
  el.replaceWith(fresh);
  return true;
}

export function mountWidget(control, desc, ctx, current = () => desc) {
  const host = document.createElement("div");
  host.className = "mu-widget";
  host.dataset.widget = desc.params.control || desc.type;
  control.mount(host, desc, (value) => ctx.onChange(current(), value));
  host.__control = control;
  return host;
}

// Widgets own DOM and listeners, so anything leaving the tree has to be
// told -- including widgets nested inside a section being removed.
export function teardownTree(el) {
  const scopes = [...el.querySelectorAll("[data-control-actions]")];
  if (el.matches("[data-control-actions]")) scopes.push(el);
  for (const host of scopes) controlActions.retire(host.__controlActions);
  const hosts = el.matches("[data-widget]") ? [el] : Array.from(el.querySelectorAll("[data-widget]"));
  hosts.forEach((host) => {
    const control = host.__control || CONTROLS[host.dataset.widget];
    if (control && control.unmount) control.unmount(host);
  });
}

// A property row lives in a display:contents wrapper so the label and the
// control still sit in the parent's two-column grid.
//
// The label cell holds the label and, for a control that has one, an
// accessory beside it: the preset control's way into the chooser sits
// there, next to the name of what it loads, rather than at the far end of
// the value where it read as part of the value.
// A row's label and value cells, by what they are: the guides of a carry stand in the row after them
// (see portdrag.js), and a redraw while they are there drew the guides as the value -- a stepper
// updated with no input in it.
function rowCells(row) {
  return [row.querySelector(":scope > dt"), row.querySelector(":scope > dd")];
}

export function propRow(desc, ctx, path) {
  const row = document.createElement("div");
  row.className = "mu-prop-row";
  row.dataset.nodeKey = desc.key;
  const dt = document.createElement("dt");
  dt.append(Object.assign(document.createElement("span"), { className: "mu-prop-label" }));
  row.append(dt, document.createElement("dd"));
  updatePropRow(row, desc, ctx, path);
  return row;
}

export function updatePropRow(row, desc, ctx, path) {
  if (desc.params?.binds) desc = withBinds(desc, { params: desc.params }, ctx);
  desc = { ...desc, place: placeKey(ctx, [...(path || []), ["row", desc.key]]) };
  if (desc.control?.nestedNodes) desc = { ...desc, renderNodes: (host, nodes) => {
    checkBeforeDraw(nodes || [], ctx);
    return renderNodes(host, nodes || [], ctx, [...(path || []), ["row", desc.key]]);
  } };
  paintPropRow(row, desc, ctx);
  paintRowPort(row, desc);
  // A row whose value is a card is laid out stacked: said here, not found by the stylesheet.
  row.classList.toggle("holds-card", Boolean(rowCells(row)[1].querySelector(":scope > .mu-card")));
}

// A property row is a place a value can be put -- pasted once, or linked so
// that it follows -- as a card is: the row is the port, its badge goes beside
// its label, and while it follows something its text field cannot be typed
// into. The address is the row's property (`rowPort`
// on a descriptor from a property table, or `rowPort` in a spec the body
// built itself for a property it has).
export function paintRowPort(row, desc) {
  const [dt, dd] = rowCells(row);
  const control = desc.control;
  // Any row that is a property (an item's own, or one a body names with `rowPort`) takes what is dropped on it,
  // as a card does -- unless what it shows is a card, which is the port itself.
  const ownAddress = desc.property && desc.property.item && !desc.property.owner ? { item: desc.property.item.id, key: desc.property.key } : null;
  const holdsCard = Boolean(dd.querySelector(":scope > .mu-card, :scope > * > .mu-card"));
  // A field of an element (a declaration's row bound to `mod.x`, say) is told where it stands by its `port`.
  const address = control && !desc.readonly && !holdsCard ? (desc.params && desc.params.rowPort) || desc.rowPort || givenPort(desc) || ownAddress : null;
  const linkable = paintPortPlace(row, address);
  // A row that is no place to link to still says which preset it was loaded from.
  const own = linkable ? null : desc.params?.rowPort || (desc.property && desc.property.item && !desc.property.owner ? { item: desc.property.item.id, key: desc.property.key } : null);
  syncLinkBadge(dt, linkable ? address : own && badgeActions(own)?.following.preset ? own : null, true);
  lockLinked(dd, row.classList.contains("is-linked"));
}

// The address a control was handed (`port`), when it is one: a property spec's `port: "text"` is the kind it
// carries, not where it is.
export function givenPort(desc) {
  const given = desc && desc.params && desc.params.port;
  return given && typeof given === "object" && given.item ? given : null;
}

// A place a value can be put (a property row, or a control standing alone that is given its port): marked as a
// port where the address is writable and has a kind, and `is-linked` while it follows something. Answers
// whether it is a port.
export function paintPortPlace(el, address) {
  const facts = address && address.item ? presentPort(address) : null;
  const linkable = Boolean(facts && facts.writable && facts.kind);
  el.classList.toggle("mu-port", linkable);
  el.dataset.portItem = linkable ? address.item : "";
  el.dataset.portKey = linkable ? address.key : "";
  el.dataset.portPath = linkable && facts.steps.length ? JSON.stringify(facts.steps) : "";
  el.classList.toggle("is-linked", Boolean(linkable && facts.linked));
  return linkable;
}

// What follows a link is not edited where it is shown (a link never writes back): its field cannot be typed
// into, and a track, a box to tick or a choice cannot be moved. What else made it so (read-only) is left alone.
export function lockLinked(host, linked) {
  const field = host.querySelector("input, select");
  if (!field) return;
  const way = field.tagName === "SELECT" || ["checkbox", "radio", "range", "color"].includes(field.type) ? "disabled" : "readOnly";
  if (linked && !field[way]) {
    field[way] = true;
    field.__lockedByLink = way;
  } else if (!linked && field.__lockedByLink === way) {
    field[way] = false;
    delete field.__lockedByLink;
  }
  // A slider's number is pressed to type one: not while the track is locked.
  const readout = field.type === "range" ? field.parentElement?.querySelector(":scope > .mu-slider-readout") : null;
  if (readout) readout.disabled = field.disabled;
  // A number box's − and + step it: not while it follows a link.
  for (const step of host.querySelectorAll(".mu-stepper-btn")) {
    if (linked && !step.disabled) {
      step.disabled = true;
      step.__lockedByLink = true;
    } else if (!linked && step.__lockedByLink) {
      step.disabled = false;
      delete step.__lockedByLink;
    }
  }
}

// Whether a port is an entry of a list. A card control that is one names
// itself in its own header, as the entry's card; a card control that is a
// field of a dict (a value with fields), or a property of an item, is a
// labelled slot, and its name stands outside it.
// Whether a card is an element of a list: by where it stands, and nothing else. A card that is a list -- it has `add`, or its port holds
// one -- makes the cards in it elements; a card anywhere else is not one.
export function cardIsList(node) {
  if (!node || node.kind !== "card") return false;
  if (node.add || node.list) return true;
  try {
    const info = node.port && node.port.item ? presentPort(node.port).info : null;
    return Boolean(info && info.isList);
  } catch {
    return false;
  }
}

export function markElements(card) {
  const list = cardIsList(card);
  for (const child of card.children || []) {
    if (child && child.kind === "card") child.inList = list;
  }
}

export function cardIsElement(node) {
  return Boolean(node.inList);
}

export function paintPropRow(row, desc, ctx) {
  // A card control (`cardCaption`) decides where its name goes from where it
  // is, not from whoever placed it: in its own header when it is an entry of
  // a list, else (a field of a dict, a property) as the row's label.
  if (desc.control && desc.control.cardCaption && !desc.readonly) {
    const given = desc.params && desc.params.port;
    const inside = presentPort(given && typeof given === "object" ? given : desc.rowPort || null).entry;
    row.classList.toggle("is-captioned", inside);
    if (inside) desc = { ...desc, head: desc.label };
  } else {
    row.classList.remove("is-captioned");
  }
  // A control is made once and updated after, and what it was first given is
  // what a change it reports would be written through. The row says which
  // descriptor is the current one: the first one's options (a list that grew
  // since) turned a new choice into the old list's default -- a variable
  // picked in a chain block read back as "none".
  row.__desc = desc;
  const current = () => row.__desc;
  const [dt, dd] = rowCells(row);
  const labelEl = dt.firstElementChild;
  if (labelEl.textContent !== desc.label) labelEl.textContent = desc.label;
  // A value's own hint stands beside its label (see hintButton).
  let hintEl = dt.querySelector(":scope > .mu-hint");
  if (desc.params.hint) {
    if (!hintEl) {
      hintEl = hintButton();
      labelEl.after(hintEl);
    }
    hintEl.setHint(t(desc.params.hint), t("mu.action.hint"));
  } else if (hintEl) {
    hintEl.remove();
  }

  // A widget claims real estate and is placed deliberately by body(), so in
  // a property table it shows its summary instead of a second copy of itself.
  // A read-only value that says what to do when it is changed (`change`, an action) is still edited here.
  const changes = Boolean(desc.params && typeof desc.params.change === "function");
  // A read-only value whose own control writes it is shown by one that only shows it, where its type has one (a
  // picture on its card, docs/media-cards-split-proposal.md 4.2); else as its text, as before.
  const shownBy = desc.readonly && !changes && desc.control && desc.control.writes && !desc.params.control ? chooseControl(desc.params, { writable: false }) : null;
  const control = shownBy && !shownBy.locked && CONTROLS[shownBy.name] && !CONTROLS[shownBy.name].widget ? CONTROLS[shownBy.name] : desc.control;
  const shown = control !== desc.control;
  if (shown) desc = { ...desc, control };
  const wantsStatic = (Boolean(desc.readonly) && !changes && !shown) || !control || Boolean(control.widget);
  const name = wantsStatic ? "static" : (desc.params.control || desc.type);
  // Drawn again from nothing when the control is another one: the name alone is the value type's when
  // the control was given by a layout node, so a stepper and a number field shared it and the one was
  // updated as the other (no input in it: the whole redraw stopped there).
  const drawnWith = wantsStatic ? null : control;
  const rebuild = row.dataset.control !== name || row.__drawnWith !== drawnWith;

  if (rebuild) {
    teardownTree(dd);
    dd.replaceChildren();
    dt.replaceChildren(labelEl, ...dt.querySelectorAll(":scope > .mu-hint"));
    row.dataset.control = name;
    row.__drawnWith = drawnWith;
    // Told it is in a row, so a control with an accessory draws it here
    // instead of inside itself.
    if (!wantsStatic && control.accessory) dt.append(control.accessory(desc, row));
    if (wantsStatic) {
      const span = document.createElement("span");
      span.className = "mu-prop-static";
      dd.append(span);
    } else if (control.mount) {
      dd.append(mountWidget(control, desc, ctx, current));
      return;
    } else {
      dd.append(control.render({ ...desc, inRow: true }, (value) => ctx.onChange(current(), value)));
      if (control.nestedNodes && control.update) control.update(dd.firstElementChild, desc);
      return;
    }
  }

  const el = dd.firstElementChild;
  if (wantsStatic) {
    el.textContent = presentStaticValue(desc);
    // A colour read only: a swatch of it before its code (none chosen: the theme's own, struck through).
    const colour = desc.type === "color";
    el.classList.toggle("is-color", colour);
    el.classList.toggle("is-default", colour && !desc.value);
    if (colour) el.style.setProperty("--swatch", desc.value || "var(--accent)");
    else el.style.removeProperty("--swatch");
  }
  else if (control.update) control.update(el, desc);
  else dd.replaceChildren(control.render(desc, (value) => ctx.onChange(current(), value)));
}

// A property row is a label in one half and its value in the other, until
// the value does not fit in a half -- a select as wide as its longest
// option, a vector's two fields, a long label. CSS cannot ask "did this
// fit": a flex item squeezes silently rather than reporting it, and the
// old answer -- letting the value refuse to shrink so the row wrapped --
// let a value take three quarters of a row instead of wrapping.
//
// So it is measured. One pass lifts the caps off every row at once, reads
// what each half wants, puts the caps back, and stacks the rows that asked
// for more than half. Reads and writes are kept apart, and the whole thing
// is coalesced into one animation frame, so a keystroke that redraws six
// windows still measures once.
let fitPending = false;

export function scheduleFitPropRows() {
  if (fitPending) return;
  fitPending = true;
  requestAnimationFrame(() => {
    fitPending = false;
    fitPropRows();
  });
}

export function fitPropRows() {
  const lists = Array.from(viewHooks.stage().querySelectorAll(".mu-props"));
  if (!lists.length) return;

  // Measuring lays every row out on one line for a moment, which makes a
  // body shorter than it really is -- and a body scrolled to its end is
  // clamped to that shorter height by the browser, which is a reader losing
  // their place for a measurement they never asked for. So where each body
  // was scrolled is taken before the rows are flattened and put back after
  // they are decided.
  const scrolled = Array.from(viewHooks.stage().querySelectorAll(".mu-body"))
    .filter((el) => el.scrollTop > 0)
    .map((el) => [el, el.scrollTop]);

  lists.forEach((dl) => dl.classList.add("is-measuring"));
  // Per window, not per row. A row decided on its own left one window with
  // controls at three widths -- a short list of options half the row, a
  // longer one the whole of it -- so the width of a field said something
  // about the longest word in it rather than about the field, and moving a
  // window narrower changed which fields were which. One row that cannot
  // fit stacks every row shown with it, and they are all then the same
  // width: whatever the window has.
  const verdicts = [];
  const vectors = [];
  const stackedIn = new Map();
  const homeOf = (dl) => dl.closest(".mu-item") || dl.closest(".mu-window") || dl;
  lists.forEach((dl) => {
    const rows = [];
    let anyStacked = false;
    Array.from(dl.children).forEach((row) => {
      // Only the rows this file builds: the measuring rules above are
      // written for those, and a plugin is free to put anything else in a
      // property list.
      if (!row.classList.contains("mu-prop-row")) return;
      const [dt, dd] = rowCells(row);
      if (!dt || !dd) return;
      // What each side is actually offered: the row less the gap between
      // them, halved -- read from the row rather than assumed, because a
      // skin may set a gap of its own. A half that comes back as nothing
      // means the row is not on screen -- leave it as it is rather than
      // stacking everything in a window that has just been hidden.
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const half = (row.clientWidth - gap) / 2;
      if (half <= 0) return;
      // The label, and only the label. A value measured at the width it
      // would like made the row's shape a fact about its contents -- a
      // short list of options half a row, a longer one the whole of it --
      // and then stacking them together to make them agree turned a window
      // with one long value into a window of two-line rows. A value lives
      // in its half and says what it can; a label that cannot fit in one
      // has nowhere else to go, and that is what breaks a row.
      if (dt.offsetWidth > half + 0.5) anyStacked = true;
      // The one exception: a row of numbers. Its readouts give way with an
      // ellipsis, so in half a row it can say "最小 1…" and nothing else --
      // a field that hides its values has not said what it can. Laid flat it
      // reports the width that shows every number whole; more than half,
      // and the row breaks like one with a long label.
      for (const field of dd.querySelectorAll(".mu-vector")) {
        if (field.offsetWidth > half + 0.5) anyStacked = true;
        else vectors.push([field, half, homeOf(dl)]);
      }
      rows.push(row);
    });
    const home = homeOf(dl);
    if (anyStacked) stackedIn.set(home, true);
    for (const row of rows) verdicts.push([row, home]);
  });
  // And laid out as while one of its numbers is open (all labels, one stepper): the row is stacked before the
  // field is opened, rather than the field hiding what is typed in it. One more layout, only for vectors.
  const open = vectors.filter(([, , home]) => !stackedIn.get(home));
  if (open.length) {
    lists.forEach((dl) => dl.classList.add("is-measuring-open"));
    for (const [field, half, home] of open) if (field.offsetWidth > half + 0.5) stackedIn.set(home, true);
    lists.forEach((dl) => dl.classList.remove("is-measuring-open"));
  }
  lists.forEach((dl) => dl.classList.remove("is-measuring"));
  verdicts.forEach(([row, home]) => row.classList.toggle("is-stacked", Boolean(stackedIn.get(home))));
  for (const [el, top] of scrolled) {
    if (el.scrollTop !== top) el.scrollTop = top;
  }
}

// A card's header buttons, kept in step with what body() asked for. The
// primary ones say what they do in words too.
// A tool that says something rather than does something: `{key, hint}`
// on a card's tools is a "?" that opens the hint popup, the
// same as hintButton -- so a heading's explanation sits beside it instead
// of being written into it.
export function wireToolHint(button, spec) {
  button.__hint = spec.hint || "";
  button.classList.toggle("mu-hint", Boolean(spec.hint));
}

export function paintCardTools(holder, buttons, primary) {
  while (holder.children.length > buttons.length) holder.lastElementChild.remove();
  while (holder.children.length < buttons.length) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `mu-icon-button${primary ? " is-primary" : ""}`;
    button.append(Object.assign(document.createElement("i"), { className: "bi" }));
    if (primary) button.append(Object.assign(document.createElement("span"), { className: "mu-button-label" }));
    holder.append(button);
  }
  buttons.forEach((given, index) => {
    const spec = withVerb(given);
    const button = holder.children[index];
    const icon = `bi bi-${ICONS[spec.icon] || spec.icon || (spec.hint ? "question-circle" : "three-dots")}`;
    if (button.firstElementChild.className !== icon) button.firstElementChild.className = icon;
    // A small second icon on the first: "keep as a preset" is the preset
    // icon with a plus, the same button every card that keeps one has.
    let badge = button.querySelector(":scope > .mu-icon-badge");
    if (spec.badge) {
      if (!badge) {
        badge = document.createElement("i");
        button.firstElementChild.after(badge);
      }
      const wanted = `bi bi-${ICONS[spec.badge] || spec.badge} mu-icon-badge`;
      if (badge.className !== wanted) badge.className = wanted;
    } else if (badge) badge.remove();
    if (primary) button.lastElementChild.textContent = spec.label || "";
    button.dataset.toolKey = spec.key || "";
    button.title = spec.title || spec.label || (spec.hint ? t("mu.action.hint") : "");
    button.disabled = Boolean(spec.disabled);
    button.classList.toggle("is-active", Boolean(spec.active));
    wireToolHint(button, spec);
    button.onclick = (event) => {
      event.stopPropagation();
      if (spec.hint) openHint(button);
      // A tool that cannot be undone asks under itself first, as every other button does (parts.js).
      else if (spec.run && spec.confirm) askFirst(button, spec);
      else if (spec.run) spec.run(button);
    };
  });
}

// A property's name may be left off only where it is the one thing in its
// section (the section's own title names it). A card placed among others
// with no name of its own is a card nobody can tell the use of: said once, in
// the console, for the section it is in.
export const unnamedWarned = new Set();

// While the start-up gate draws every body off screen (see bodyProblems), what
// this finds is collected there instead of being said one window at a time.
let unnamedSink = null;

// mount: where problems of unnamed cards go while a body is checked.
export function setUnnamedSink(sink) {
  unnamedSink = sink;
}

export function checkCardsNamed(section, node) {
  // Only while the start-up gate draws the bodies off screen (bodyProblems with
  // `drawn`): the drawing the declarations are checked against.
  if (!unnamedSink) return;
  const kids = [...section.lastElementChild.children].filter((one) => !one.classList.contains("mu-empty"));
  if (kids.length < 2) return;
  const unnamed = kids.filter((one) => {
    const card = one.classList.contains("mu-control") ? one.firstElementChild : null;
    if (!card || !card.classList.contains("mu-card")) return false;
    return ![...card.querySelectorAll(".mu-card-title:not(.is-type)")].some((title) => !title.hidden && title.textContent.trim());
  });
  if (unnamed.length) unnamedSink.push(`a card among ${kids.length} things in the section "${node.key}" has no name; name it, or put it in a row`);
}

export function entryAddress(address) {
  try {
    return Boolean(address && typeof address === "object" && address.item && presentPort(address).entry);
  } catch {
    return false;
  }
}

export const TOOL_OF_BUTTON = {
  "action-presets": "presets",
  "action-next-sash": "nextSash",
  "action-prev-sash": "prevSash",
  "action-collapse": "collapse",
  "action-pin": "pin",
  "action-delete": "close",
  "action-settings": "settings",
  "action-detail": "detail",
};

// The title in the middle of the bar -- while it fits there. Centred on the
// bar it ran into the buttons on the right long before the left was full,
// since the id is narrower than the buttons, and then it was cut short with
// room still standing empty on its left. So it is placed between the two
// ends that are really there: centred if it fits, moved left as far as the
// id allows if it does not, and only cut short when even that is not enough.
export const TITLE_GAP = 4; // px kept clear of the id and of the buttons

// ---- motion -----------------------------------------------------------
// Two changes move rather than jump. Folding and opening windows: every
// window's frame grows or shrinks from where it was to where it is now,
// and its title bar slides along with its edge -- but what is inside is
// laid out once, at the new size, and stays put: the frame is a window onto
// it that opens or closes (clip-path), so nothing scrolls or drifts. Switching a bay's
// sash: the bay's windows slide out and the next sash's slide in, along the
// row (sideways) or the column (up and down) the bay stands in.
//
// The layout is rebuilt by every commit, so both are played over the new
// DOM from measurements (or a copy) of the old one. Nothing is played for a
// person who asked for less motion.
export const MOTION_EASE = "linear";

// The shell setting `motionMs`, within its bounds.
export function motionMs() {
  const value = Number(viewHooks.motionMs());
  return Number.isFinite(value) ? Math.max(0, Math.min(2000, value)) : 200;
}

export function lessMotion() {
  if (!motionMs()) return true;
  return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

// A state, as one row: a lamp, a name, a line of what it is now and, at the
// right end, the way into the detail -- which is a screen of its own, opened
// along the window's path. What a connected program, an app's links and a
// chain's run all say about themselves in an item's bar. `lamp` is one of
// ok / warn / failed / checking / idle.
// `note`: what it is working with, after the line (a program's loaded models), as a quiet tag; `noteTitle` in full.
export function paintStatusRow(host, { name = "", text = "", lamp = "idle", error = false, note = "", noteTitle = "", noteIcon = "box", onMore = null, moreTitle = "" } = {}) {
  if (!host.__status) {
    host.classList.add("mu-statusrow");
    const dot = Object.assign(document.createElement("span"), { className: "mu-statusrow-dot" });
    const label = Object.assign(document.createElement("span"), { className: "mu-statusrow-name" });
    const line = Object.assign(document.createElement("span"), { className: "mu-statusrow-text" });
    const tag = Object.assign(document.createElement("span"), { className: "mu-statusrow-note" });
    const tagIcon = document.createElement("i");
    const tagText = Object.assign(document.createElement("span"), { className: "mu-statusrow-note-text" });
    tag.append(tagIcon, tagText);
    const more = Object.assign(document.createElement("button"), { type: "button", className: "mu-icon-button mu-statusrow-more" });
    more.append(Object.assign(document.createElement("i"), { className: "bi bi-chevron-right" }));
    more.addEventListener("click", (event) => {
      event.stopPropagation();
      if (host.__status.onMore) host.__status.onMore();
    });
    host.append(dot, label, line, tag, more);
    host.__status = { dot, label, line, tag, tagIcon, tagText, more, onMore: null };
  }
  const parts = host.__status;
  parts.onMore = onMore;
  parts.dot.dataset.state = lamp;
  if (parts.label.textContent !== name) parts.label.textContent = name;
  if (parts.line.textContent !== text) parts.line.textContent = text;
  parts.line.classList.toggle("is-error", Boolean(error));
  parts.tag.hidden = !note;
  if (parts.tagText.textContent !== note) parts.tagText.textContent = note;
  parts.tag.title = noteTitle || note;
  parts.tagIcon.className = `bi bi-${noteIcon}`;
  parts.more.hidden = !onMore;
  parts.more.title = moreTitle;
  return host;
}

// What a card follows, said on its header with the way to stop -- for every
// card, whatever control drew it. A control that draws its own badge (a
// text card, an image card) is left to it: the one this adds is marked
// `data-auto` and goes when the control has its own.
export function syncLinkBadge(head, port, row = false) {
  // Only on a card's own header: one that is not a header at all says what it follows its own way. (A
  // property row's label is the exception, and says so.) A vertical header has no room: its card says it at the
  // end of its body (a layer's node, a side card).
  const side = Boolean(head && head.matches(".mu-sidecard-head, .mu-nodecard.is-side > .mu-nodecard-head"));
  if (!head || (!row && !side && !head.matches(".mu-card-head, .mu-listcard-head, .mu-nodecard-head, .workflow-card-head"))) return;
  if (side) head = head.parentElement && head.parentElement.querySelector(":scope > .mu-sidecard-body, :scope > .mu-nodecard-body");
  if (!head) return;
  const own = head.querySelector(":scope > .mu-port-link:not([data-auto])");
  let auto = head.querySelector(":scope > .mu-port-link[data-auto]");
  const follow = own ? null : badgeActions(port);
  if (!follow) {
    if (auto) auto.remove();
    return;
  }
  if (!auto) {
    auto = makePortBadge();
    auto.dataset.auto = "1";
    // At the end, not beside the grip: some headers are read by the place
    // of their children (NODES.card's), and the one that looks after their
    // order (orderHead) puts a badge where a label goes anyway.
    head.append(auto);
  }
  syncPortBadge(auto, follow.following, follow.stop);
}

// The one badge for a value that follows another (a link) or is held in common with it (a share), on
// every card and row that can be either -- the shell's own and a plugin's alike, so they cannot come
// out different. It says only which ("linked", "shared"); pressed, it opens what it follows with the
// way to stop, so a long name never takes the room of the buttons beside it. A span, not a button:
// the buttons of a header are folded away by what they are, and this is not one of its tools.
// The header every card has -- a prompt, a picture, a voice -- built in one
// place, so a card of a new kind cannot come out different: the grip that
// carries it, what it says, what it follows (and the way to stop), then the
// card's own tools, shrink, and remove. `prefix` is the card's class prefix
// (mu-textcard, mu-imagecard): its CSS names the head, the label and the
// gap. `lead` goes before the label (the primary action), `tools` after the
// gap, in the order given.
export function buildCardHead(prefix, { lead = [], tools = [], onDiscard = null, grip: withGrip = true } = {}) {
  const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className, ...props });
  const button = (className, iconName) => {
    const one = make("button", `mu-icon-button ${className}`, { type: "button" });
    one.append(make("i", `bi bi-${ICONS[iconName] || iconName}`));
    return one;
  };
  const head = make("div", `${prefix}-head mu-card-bar`);
  // A card inside another that is not carried on its own has no grip.
  const grip = withGrip ? button("mu-port-grip", "grip-vertical") : null;
  const label = make("span", `${prefix}-label mu-card-title`);
  const link = makePortBadge();
  const gap = make("span", `${prefix}-gap mu-card-gap`);
  // The card's presets: the shell's button, on every header alike (syncPresets says what it opens).
  const presets = button("mu-card-presets", "preset");
  presets.hidden = true;
  presets.addEventListener("click", (event) => {
    event.stopPropagation();
    if (presets.__open) presets.__open(presets);
  });
  const size = button(`${prefix}-size`, "arrows-collapse");
  const discard = button("mu-card-discard", "close");
  discard.addEventListener("click", (event) => {
    event.stopPropagation();
    if (onDiscard) onDiscard();
  });
  head.append(...(grip ? [grip] : []), ...lead, label, link, gap, ...tools, presets, size, discard);
  return { head, grip, label, link, presets, size, discard, button };
}

// What a card's preset button opens: `open` (anchor) => ..., or null where the card has no presets.
// `port` is where the value is, for the chooser to remember the preset loaded there.
// `shown` keeps the button there, greyed, with nothing to open.
export function syncPresets(button, open, port, { shown = Boolean(open) } = {}) {
  button.hidden = !shown;
  button.disabled = !open;
  button.__open = open || null;
  button.__presetPort = port || null;
  button.title = t("mu.action.openPresets");
}

// The row under a card's header that holds the card's own buttons besides its primary one: the
// header's tools are the shell's (presets, fold, delete). Hidden while every button in it is.
export function cardToolBar(head, buttons = []) {
  const bar = document.createElement("div");
  bar.className = "mu-action-bar mu-action-bar-row mu-card-toolbar";
  bar.append(...buttons);
  const sync = () => {
    const shown = [...bar.children].some((one) => !one.hidden);
    if (bar.hidden === shown) bar.hidden = !shown;
  };
  new MutationObserver(sync).observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] });
  sync();
  head.after(bar);
  return bar;
}

export function makePortBadge() {
  const badge = document.createElement("span");
  badge.className = "mu-port-link";
  badge.hidden = true;
  badge.setAttribute("role", "button");
  badge.tabIndex = 0;
  badge.append(
    Object.assign(document.createElement("i"), { className: "bi bi-link-45deg" }),
    Object.assign(document.createElement("span"), { className: "mu-port-link-name" })
  );
  badge.addEventListener("click", (event) => {
    event.stopPropagation();
    openPortDetail(badge);
  });
  badge.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    openPortDetail(badge);
  });
  return badge;
}

// What the badge says now: `following` is {label, share} (or null: hidden), `unlink` the way to stop
// (or null: it is shown but cannot be stopped from here).
export function syncPortBadge(badge, following, unlink = null) {
  // What a source feeds is the app's, not the person's link: nothing to release.
  if (following && following.from && following.from.source) unlink = null;
  badge.hidden = !following;
  badge.__following = following || null;
  badge.__unlink = unlink;
  if (!following) {
    if (hintPopup && hintPopup.__anchor === badge) closeHint();
    return;
  }
  const [glyph, word] = badge.children;
  const icon = following.preset ? `bi bi-${ICONS.preset}` : following.share ? "bi bi-share" : "bi bi-link-45deg";
  if (glyph.className !== icon) glyph.className = icon;
  // A share that others share too: what is written here reaches every one of them, said by a count
  // in the warning colour, and who they are in the detail.
  const others = following.share && Array.isArray(following.others) ? following.others : [];
  const text = others.length
    ? t("mu.port.badgeShareMany", { n: others.length + 1 })
    : t(following.preset ? "mu.port.badgePreset" : following.share ? "mu.port.badgeShare" : following.group ? "mu.port.badgeGroupLink" : "mu.port.badgeLink");
  if (word.textContent !== text) word.textContent = text;
  badge.title = others.length
    ? t("mu.port.sharingMany", { n: others.length + 1, names: [following.label, ...others].map((one) => presentMessage(one)).join("\n") })
    : t(following.preset ? "mu.port.fromPreset" : following.share ? "mu.port.sharing" : "mu.port.following", { name: presentMessage(following.label) });
  badge.classList.toggle("is-share", Boolean(following.share));
  badge.classList.toggle("is-many", others.length > 0);
  badge.classList.toggle("is-preset", Boolean(following.preset));
}

export function openPortDetail(badge) {
  const following = badge.__following;
  if (!following) return;
  const content = document.createElement("div");
  content.className = "mu-port-detail";
  content.append(Object.assign(document.createElement("span"), { className: "mu-port-detail-text", textContent: badge.title }));
  // A group link: which variable of the group it follows, to be turned to another.
  // One to each group link (a profile's text and sound, each a choice of its own), named by its field.
  for (const group of following.groups || (following.group ? [following.group] : [])) {
    if (!group.choices.length) continue;
    const pick = document.createElement("select");
    pick.className = "input mu-port-group-pick";
    const field = group.label ? presentMessage(group.label) : "";
    pick.title = field ? `${t("mu.port.groupVariable")}: ${field}` : t("mu.port.groupVariable");
    for (const one of group.choices) pick.append(Object.assign(document.createElement("option"), { value: one.id, textContent: field ? `${field}: ${one.label}` : one.label }));
    pick.value = group.current;
    pick.addEventListener("pointerdown", (event) => event.stopPropagation());
    pick.addEventListener("click", (event) => event.stopPropagation());
    pick.addEventListener("change", () => {
      closeHint();
      group.choose(pick.value);
    });
    content.append(pick);
  }
  if (badge.__unlink) {
    const release = document.createElement("button");
    release.type = "button";
    release.className = "mu-port-release";
    release.title = t(following.preset ? "mu.port.unpreset" : following.share ? "mu.port.unshare" : "mu.port.unlink");
    release.append(
      Object.assign(document.createElement("i"), { className: `bi bi-${ICONS.close || "x-lg"}` }),
      Object.assign(document.createElement("span"), { textContent: t("mu.port.release") })
    );
    release.addEventListener("click", (event) => {
      event.stopPropagation();
      closeHint();
      badge.__unlink();
    });
    content.append(release);
  }
  openPopup(badge, content, "mu-hint-popup mu-port-popup");
}

// A guide over a port or a pick target: an icon and a name on a button.
// Guides whose words do not fit what they cover (a small card) show their icons alone, their words as titles.
export function fitGuides(overlay) {
  if (!overlay.isConnected) return;
  if (overlay.scrollWidth <= overlay.clientWidth + 1 && overlay.scrollHeight <= overlay.clientHeight + 1) return;
  for (const button of overlay.querySelectorAll(".mu-port-guide")) {
    const words = button.lastElementChild;
    if (!words || words.matches("i")) continue;
    if (!button.title) button.title = words.textContent;
    button.classList.add("is-icon");
    words.hidden = true;
  }
}

export function portGuide(name, icon, label = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `mu-port-guide guide-${name}`;
  button.append(
    Object.assign(document.createElement("i"), { className: `bi bi-${icon}` }),
    Object.assign(document.createElement("span"), { textContent: label || t(`mu.port.${name}`) })
  );
  return button;
}

// A stylesheet on the page, once by its address (a plugin's styles, shell/plugins).
export function addStylesheet(href) {
  if (document.querySelector(`link[data-plugin-style="${href}"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  link.dataset.pluginStyle = href;
  document.head.append(link);
}

// The page read again (after a profile or a plugin change).
export function reloadPage() {
  window.location.reload();
}

// A bare element of the page, for a control that draws its own nodes into it.
export function element(tag, className = "") {
  const el = document.createElement(tag);
  if (className) el.className = className;
  return el;
}

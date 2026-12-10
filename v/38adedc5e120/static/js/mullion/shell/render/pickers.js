/* pickers: moved out of core.js (docs/wiki/migration.md). */
import { ICONS, ITEM_TYPES, presentMessage, prepareGrantScreen, prepareScreen, getItem, t, Element, document, getComputedStyle, window, CSS, WINDOW_SETTINGS_TYPE, sharePicked, pushScreen, popScreen, prepareOwnScreen, presentFrame, presentStage, presentWindowBay, presentWindowsShowing, presentNode, presentPort, itemProperties, grantApi, presetTypeDef, presetTypeFor, bindProperty, describeSpec, APPS, valueTypeFor, paramsFor } from "./deps.js";
import { portGuide, registerViewHook } from "./view.js";
import { toast } from "./pagesettings.js";
import { readAddress } from "./portdrag.js";


// What pickers asks of others (registerPickersHook), while they are core.js:
//   surface(itemId)            -- what an app shows that can be picked (mount)
//   windowEl(windowId)         -- a window's element on screen (frames)
//   openInWindow(windowId, id) -- show an item in a window (frames)
//   hasPresets(itemId)         -- whether a window's preset button is there (mount)
//   pickFile()                 -- open a layout file without a file picker (boot: the page's file input)
const pickersHooks = {
  surface: () => null,
  windowEl: () => null,
  openInWindow: () => false,
  hasPresets: () => false,
  pickFile: () => {},
};

function registerPickersHook(kind, fn) {
  pickersHooks[kind] = fn;
}

// ---- picking a property of an app on screen ------------------------------
// Pressing "select" on a property-pick control covers every control of the
// given apps' windows that is one of the app's inputs with a guide, the way a
// card is covered while a value is carried; pressing one of them answers
// with which input of which app it is. An input says which control is its
// own with `node` on the surface (a node key, a list of them, or a function
// of one); else it is the control keyed by the input's key, in any of the
// forms an item draws its own.
//
// Only what is on screen can be pointed at: a window that is collapsed, or
// away in another sash, has nothing to cover.
let picking = null;

function endPick(result = null) {
  if (!picking) return;
  const done = picking;
  picking = null;
  done.cleanup();
  done.resolve(result);
}

// The name a control goes by on the window it is drawn in.
function shownLabel(el) {
  const row = el.matches(".mu-prop-row") ? el : el.closest(".mu-prop-row");
  const named = row && row.querySelector(":scope > dt .mu-prop-label");
  if (named && named.textContent.trim()) return named.textContent.trim();
  for (let at = el.closest(".mu-view-section"); at; at = at.parentElement && at.parentElement.closest(".mu-view-section")) {
    const title = at.querySelector(":scope > .mu-view-title > .mu-view-label");
    if (title && title.textContent.trim()) return title.textContent.trim();
  }
  return "";
}

// `ports`: an accept of ports (see pickPort): those of the items are offered beside their inputs.
function pickProperty(itemIds, what = "input", ports = null) {
  endPick(null);
  // An item may bring its form back on screen first (`prepare`, an action that answers later): wait for it, and for the
  // redraw it causes, before covering what is drawn.
  const waits = [];
  for (const itemId of itemIds) {
    const surface = pickersHooks.surface(itemId);
    const made = surface && surface.prepare ? surface.prepare() : null;
    if (made && typeof made.then === "function") waits.push(made);
  }
  if (waits.length) return Promise.all(waits).then(() => new Promise((wake) => setTimeout(wake, 80))).then(() => pickNow(itemIds, what, ports));
  return pickNow(itemIds, what, ports);
}

function pickNow(itemIds, what = "input", ports = null) {
  return new Promise((resolve) => {
    const guides = inputGuides(itemIds, what);
    // `ports` (an accept, as pickPort's): the ports of those items too -- a field inside what an input shows (a
    // prompt's weight in a list of prompts) --, each place answered once: an input's own control stays an input.
    if (ports) {
      for (const [el, answers] of portGuides((info) => itemIds.includes(info.address.item) && ports(info))) {
        if (![...guides.keys()].some((one) => one === el || el.contains(one))) guides.set(el, answers);
      }
    }
    coverWithGuides(guides, resolve);
  });
}

// What each input (button, output, control) of the items is drawn as, with what it answers: the guides of a pick.
function inputGuides(itemIds, what) {
  {
    // Overlays by the control they cover: one control may answer for several
    // things (the run button and the output of an app's output card).
    const covers = new Map();
    const matcherOf = (itemId, one) => {
      if (typeof one.node === "function") return one.node;
      if (one.node !== undefined) {
        const keys = [].concat(one.node);
        return (domKey) => keys.includes(domKey);
      }
      return (domKey) =>
        domKey === one.key ||
        domKey === `${itemId}-${one.key}` ||
        domKey === `${one.key}-${itemId}` ||
        domKey.startsWith(`${one.key}-${itemId}-`);
    };
    // The element a thing is drawn as, in one window's body.
    const targetOf = (body, nodes, itemId, one) => {
      if (what === "control") {
        const found = nodes.filter((el) => el.dataset.nodeKey === one.node);
        return found.find((el) => !found.some((other) => other !== el && el.contains(other))) || null;
      }
      if (what === "button") {
        if (one.selector) return body.querySelector(one.selector);
        const home = nodes.find((el) => el.dataset.nodeKey === one.node);
        if (!home) return null;
        return (one.tool && home.querySelector(`[data-tool-key="${CSS.escape(String(one.tool))}"]`)) || home;
      }
      const match = matcherOf(itemId, one);
      const found = nodes.filter((el) => match(el.dataset.nodeKey));
      // The control itself, not the section around it.
      return found.find((el) => !found.some((other) => other !== el && el.contains(other))) || null;
    };
    for (const itemId of itemIds) {
      const surface = pickersHooks.surface(itemId);
      if (!surface) continue;
      // A control: what is drawn together -- a run button and the output
      // it fills -- under the key of the node they are in.
      let things;
      if (what === "control") {
        const groups = new Map();
        const home = (one) => (Array.isArray(one.node) ? one.node[0] : typeof one.node === "string" ? one.node : one.key);
        for (const one of surface.buttons.filter((b) => !b.hidden)) {
          const g = groups.get(home(one)) || { buttons: [], outputs: [] };
          g.buttons.push(one);
          groups.set(home(one), g);
        }
        for (const one of surface.outputs) {
          const g = groups.get(home(one));
          if (g) g.outputs.push(one);
        }
        // Its main button; or, where the control offers several (an output card's make and delete, one drawn at a
        // time), each of them, a choice of its own named by what it does.
        things = [...groups].flatMap(([node, g]) => {
          const offered = g.buttons.filter((b) => b.offer);
          const leads = offered.length > 1 ? offered : [g.buttons.find((b) => b.primary) || g.buttons[0]];
          return leads.map((lead) => ({
            key: lead.key,
            label: presentMessage(lead.label) || lead.key,
            node,
            several: leads.length > 1,
            output: g.outputs[0] ? g.outputs[0].key : "",
            outputKind: g.outputs[0] ? g.outputs[0].kind : "",
          }));
        });
      } else {
        things = what === "button" ? surface.buttons.filter((one) => !one.hidden) : what === "output" ? surface.outputs : surface.inputs.filter((one) => !one.hidden);
      }
      for (const leafId of usedBy(itemId)) {
        const view = presentFrame(leafId);
        const frame = pickersHooks.windowEl(leafId);
        if (!view || !frame || frame.classList.contains("is-collapsed") || view.shownItem !== itemId) continue;
        const body = frame.querySelector(":scope > .mu-body");
        if (!body) continue;
        const nodes = Array.from(body.querySelectorAll("[data-node-key]"));
        for (const one of things) {
          // What stands for the whole item -- its preset -- is picked on the
          // window's top bar, where the presets button is.
          const target = one.titlebar ? (pickersHooks.hasPresets(itemId) ? frame.querySelector(":scope > .mu-titlebar") : null) : targetOf(body, nodes, itemId, one);
          if (!target) continue;
          if (!covers.has(target)) covers.set(target, []);
          covers.get(target).push({
            item: itemId,
            key: one.key,
            label: presentMessage(one.label) || one.key,
            // What it is called where it is drawn: the heading of its section,
            // or the label of its row -- the name a person knows it by.
            shown: one.kind === "*" || one.titlebar ? presentMessage(one.label) : one.several ? `${shownLabel(target) || ""}${shownLabel(target) ? " · " : ""}${presentMessage(one.label) || one.key}` : shownLabel(target),
            // What a value of it is carried as (an input's, or the output a
            // control holds): what a link between two properties is made of.
            kind: one.kind || "",
            output: one.output || "",
            outputKind: one.outputKind || "",
          });
        }
      }
    }
    const guides = new Map();
    for (const [target, answers] of covers) guides.set(target, answers.map((answer) => ({ label: answer.shown || answer.label, answer })));
    return guides;
  }
}

// ---- picking a port on screen --------------------------------------------
// Like pickProperty, but over anything that is a port -- a card or a row with
// a grip -- on any window shown, whatever item it belongs to: the guides cover
// the ports `accept(info)` takes (see portInfo), and the one pressed answers
// with its address and what it is. A port the app draws for something it
// shows without owning (a chain block's result) is as good as a property.
// `except` is an item whose own ports are left alone. Resolves null when
// cancelled, and undefined when nothing on screen can be pointed at.
function pickPort(accept, { except = "" } = {}) {
  endPick(null);
  return new Promise((resolve) => coverWithGuides(portGuides(accept, { except }), resolve));
}

// The ports on screen `accept(info)` takes, innermost, each with its answer: the guides of a pick.
function portGuides(accept, { except = "" } = {}) {
  {
    const found = [];
    for (const windowId of presentStage()?.windowIds || []) {
      const frame = pickersHooks.windowEl(windowId);
      if (!frame || frame.classList.contains("is-collapsed")) continue;
      const body = frame.querySelector(":scope > .mu-body");
      if (!body) continue;
      for (const el of body.querySelectorAll("[data-port-item]")) {
        if (!el.dataset.portItem || el.offsetParent === null) continue;
        const address = readAddress(el);
        if (address.item === except) continue;
        let info = null;
        try {
          info = presentPort(address).info;
        } catch (error) {
          info = null;
        }
        if (info && accept(info)) found.push({ el, info });
      }
    }
    // The innermost: a card that holds another to point at is not itself.
    const covers = found.filter((one) => !found.some((other) => other !== one && one.el.contains(other.el)));
    const guides = new Map();
    for (const { el, info } of covers) {
      // A port's label is a message (the item, the property, where in it): said here, as the guide's words.
      const label = presentMessage(info.label);
      guides.set(el, [{ label, answer: { ...info.address, label, kind: info.kind, type: info.type } }]);
    }
    return guides;
  }
}

// ---- picking a place inside a value --------------------------------------
// What a control asks when the answer is a place in what it draws -- where in a layer a node goes --
// rather than a window or a property: it hands the places, each `{ el, label, icon, answer }`, and the
// shell covers each `el` with a guide that says `label`, as the other picks do (several places on one
// `el` share its cover). The one pressed resolves with its `answer`; Escape or a press elsewhere with
// null; no place at all with undefined. `{ drop: true }`: asked while something is being dragged -- the guides
// take it dropped on them (and stand over the guides the drag itself put there), and the drag ending
// anywhere else answers null.
function pickPlace(places, { drop = false } = {}) {
  endPick(null);
  return new Promise((resolve) => {
    const guides = new Map();
    for (const one of places || []) {
      if (!one || !(one.el instanceof Element) || !one.el.isConnected) continue;
      if (!guides.has(one.el)) guides.set(one.el, []);
      guides.get(one.el).push(one);
    }
    coverWithGuides(guides, resolve, { drop });
  });
}

// ---- the guides every pick wears ------------------------------------------
// `covers` is a Map of the elements to cover to what each answers: [{ label, icon, answer }]. Where the
// words of a cover's guides do not fit it (a thin row), its guides show their icons alone. Each is
// covered with an overlay of guides inside its own box (it is made `position: relative` while covered, and
// keeps its size), several answers sharing one cover; one alone makes the whole cover its answer. The press
// on a guide ends the pick with its answer, Escape or a press elsewhere with null; nothing to cover answers
// undefined at once.
function coverWithGuides(covers, resolve, { drop = false } = {}) {
  if (!covers.size) return resolve(undefined);
  const restore = [];
  const guides = [];
  for (const [el, answers] of covers) {
    if (getComputedStyle(el).position === "static") {
      restore.push([el, el.style.position]);
      el.style.position = "relative";
    }
    // What a drag put over it gives way to the places it is asked for.
    if (drop) el.querySelectorAll(":scope > .mu-port-guides:not(.is-pick)").forEach((one) => one.remove());
    const overlay = document.createElement("div");
    overlay.className = `mu-port-guides is-pick${answers.length === 1 ? " is-single" : ""}`;
    for (const one of answers) {
      const button = portGuide("pick", one.icon || "cursor", one.label || "");
      button.setAttribute("aria-label", one.label || "");
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        endPick(one.answer);
      });
      if (drop) takesDrop(button, button, () => one.answer);
      overlay.append(button);
    }
    if (answers.length === 1) {
      overlay.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        endPick(answers[0].answer);
      });
      if (drop) takesDrop(overlay, overlay.firstElementChild, () => answers[0].answer);
    }
    el.append(overlay);
    guides.push(overlay);
    if (overlay.scrollWidth > overlay.clientWidth + 1 || overlay.scrollHeight > overlay.clientHeight + 1) {
      for (const button of overlay.children) {
        button.classList.add("is-icon");
        button.lastElementChild.hidden = true;
      }
    }
  }
  const onKey = (event) => {
    if (event.key === "Escape") endPick(null);
  };
  // After the press that started this, not by it; a drag ends when it is let go.
  const onDown = (event) => {
    if (!(event.target instanceof Element) || !event.target.closest(".mu-port-guides.is-pick")) endPick(null);
  };
  const onDragEnd = () => endPick(null);
  const timer = drop ? 0 : setTimeout(() => document.addEventListener("pointerdown", onDown, true), 0);
  if (drop) document.addEventListener("dragend", onDragEnd, true);
  document.addEventListener("keydown", onKey, true);
  document.body.classList.add("is-picking");
  picking = {
    resolve,
    cleanup: () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("dragend", onDragEnd, true);
      document.removeEventListener("keydown", onKey, true);
      document.body.classList.remove("is-picking");
      guides.forEach((one) => one.remove());
      restore.forEach(([el, was]) => (el.style.position = was));
    },
  };
}

// A guide something dragged is let go on: lit while it is over it (`lit`), and its answer when dropped.
function takesDrop(el, lit, answer) {
  el.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    lit.classList.add("is-over");
  });
  el.addEventListener("dragleave", () => lit.classList.remove("is-over"));
  el.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    endPick(answer());
  });
}

function usedBy(itemId) {
  return presentWindowsShowing(itemId);
}


// permissions: an ability handed to an item dies with it, so a later item
// given the same id inherits nothing.

// ---- picking a saved value ---------------------------------------------
// Where a control hands over when its property can be loaded from the
// library. Browsing what is saved needs more room than a property row --
// filters, a search, a preview -- and it is the same screen whatever the
// property is, so it happens in the chooser rather than in a widget
// repeated per control. A control cannot open a screen by itself, having
// no window and no permissions, so this is the shell's job, the same way
// the frame's own buttons are.
//
// What the picker is given is a grant, recorded against the picker's own
// id: how to reach the one property it is choosing for. It reads the grant
// through the `grant:write` permission, whose API knows who is asking. So
// there is nothing to forge -- no string naming an item and a key that
// anyone could assemble -- and the ability to write that property exists
// only for the item the shell just made, only for that one address.
//
// The spec is enough even when it was built on the fly, because such a spec
// is already required to reach the value live when called rather than close
// over a copy -- see describe()'s first rule.
const PICKER_ITEM_TYPE = "chooser";

const ICON_PICKER_TYPE = "iconpicker";
// pickers: a picker left open when the layout was saved. Its grant was a thing
// that happened in the session that opened it -- a control handing over one
// address -- and it went with that session, so the screen has nothing to
// choose for. The window goes back to what it was showing before, which is
// where the control that opens it lives. One opened on a type rather than a
// property -- from Home's preset list -- never had a grant, and still has
// what it was opened for. An icon picker always chooses for someone; with
// nobody, it goes.

// Tiles or rows, remembered for the session. It belongs to the person
// rather than to any one screen, and the screens themselves do not live
// long enough to remember anything.
let pickerView = "grid";

// Called by the picker when it is laid out differently, so the next one
// opens the same way -- and read by the next one when it sets itself up.
function rememberPickerView(view) {
  pickerView = view === "list" ? "list" : "grid";
}

function rememberedPickerView() {
  return pickerView;
}

// Open the picker over this descriptor's property, in the window the
// control was clicked in.
//
// `query` is where to start looking -- a search condition, kept apart from
// the descriptor because the descriptor says what a value must be, and a
// condition says which saved ones are worth showing first. Its fields are
// the ones any type can be searched by, whatever the type:
//
//   groups  the type's own groups to look in (see `groups` on a type)
//   text    part of a saved value's name
//
// It seeds the picker rather than binding it: narrowing or widening the
// search on that screen is a normal thing to want, and changes nothing here.
function openValuePicker(desc, fromEl, query = {}) {
  // Where the value is: the card the button is on says, else the property itself (one inside another's value has no
  // place of its own). Adding one is not loading: nothing is remembered of it.
  const own = desc.params?.rowPort || desc.rowPort || (desc.property && desc.property.item && !desc.property.owner ? { item: desc.property.item.id, key: desc.property.key } : null);
  const port = query.once ? null : (fromEl && fromEl.__presetPort) || own;
  return openGrantScreen(PICKER_ITEM_TYPE, desc, fromEl, { ...query, port });
}

// The presets of a card whose port is a whole property of an item: the chooser over that property. One that
// cannot be written to (a result, one that follows another) can only be kept as a preset, not loaded
// (`readonly` on the spec says so to the chooser). Null where the type is never kept as one.
registerViewHook("portPresets", (port, { readonly = false } = {}) => {
  const item = port && !(port.path && port.path.length) ? getItem(port.item) : null;
  const def = item && ITEM_TYPES[item.type];
  const spec = def && (def.properties || {})[port.key];
  if (!spec || (spec.storable === false && !spec.keptAsPreset)) return null;
  const kept = presetTypeFor(spec);
  const type = kept && presetTypeDef(kept);
  if (!type || type.storable === false) return null;
  const facts = presentPort(port);
  const fixed = Boolean(readonly || spec.readonly || (spec.read && !spec.write) || facts.linked);
  if (fixed && type.presetNew === false) return null;
  return (anchor) => {
    const desc = itemProperties(item, grantApi(def, { itemId: item.id })).find((one) => one.key === port.key);
    if (!desc) return false;
    // Read and written through the property, whatever item the window shows.
    const property = desc.property;
    return openValuePicker(
      { ...desc, readonly: fixed, params: { ...spec, readonly: fixed, read: () => property.get(), write: (_api, value) => property.set(value) } },
      anchor
    );
  };
});

// The presets every item has unless its declaration says otherwise (`presets`): its properties' values as they
// are, kept as an `itempreset` filed under the item's name, and written back one by one when one is loaded. Not
// kept: what the item reads from elsewhere (a source, a worked-out value), what it cannot write, a link to another
// item, a value of a type that is never saved, and what the item leaves out (`presets.exclude`). Null when nothing
// is left to keep. An item that sets an opener of its own (setPresetOpener: an app's run settings) uses that instead.
function itemPresetKeys(item) {
  const def = item && ITEM_TYPES[item.type];
  if (!def || def.presets === false) return [];
  const left = new Set(def.presets?.exclude || []);
  return Object.entries(def.properties || {})
    .filter(([key, spec]) => !left.has(key) && !spec.source && !spec.readonly && typeof spec.read !== "function" && spec.storable !== false && spec.type !== "ref")
    .filter(([, spec]) => {
      const kept = presetTypeFor(spec);
      return !kept || presetTypeDef(kept)?.storable !== false;
    })
    .map(([key]) => key);
}

function itemPresets(itemId) {
  const item = getItem(itemId);
  const keys = itemPresetKeys(item);
  if (!keys.length) return null;
  const def = ITEM_TYPES[item.type];
  const type = item.type;
  const api = grantApi(def, { itemId });
  // Through the item as it is when read or written, not the one this was made with.
  const prop = (key) => {
    const now = getItem(itemId);
    return now ? bindProperty(now, key, api) : null;
  };
  const fits = (value) => Boolean(value && value.item === type && value.values && typeof value.values === "object");
  const desc = describeSpec(
    {
      type: "itempreset",
      control: "preset",
      inner: "none",
      read: () => null,
      presetValue: () => ({ item: type, values: Object.fromEntries(keys.map((key) => [key, prop(key)?.get()])) }),
      // Another item's is not loaded (see write): what is here is not that preset's.
      presetAccepts: fits,
      write: (_api, value) => {
        if (!fits(value)) return;
        for (const key of keys) if (Object.hasOwn(value.values, key)) prop(key)?.set(value.values[key]);
      },
    },
    { api, key: `${itemId}-itempreset`, label: t("mu.vtype.itempreset") }
  );
  return (anchor) => openValuePicker(desc, anchor, { groups: [t(def.label || type)] });
}

// What the item starts with when its app is reset (apps resetApp): its type's defaults, under what the built-in app
// gives it (`props`), for the properties its presets keep. Offered in the chooser beside the saved ones (the
// `itempreset` type's offers), never a row of the library, so it is only read: there is nothing to overwrite.
function itemDefaultPreset(itemId) {
  const item = getItem(itemId);
  const keys = itemPresetKeys(item);
  if (!keys.length) return null;
  const given = (APPS[item.type] && APPS[item.type].props) || {};
  const properties = ITEM_TYPES[item.type].properties || {};
  // Each as a new instance reads it: the app's value coerced, else the property's default.
  const startOf = (spec, key) => {
    const type = valueTypeFor(spec);
    if (!type) return undefined;
    const params = paramsFor(spec);
    if (!Object.hasOwn(given, key)) return type.defaultValue(params);
    const value = JSON.parse(JSON.stringify(given[key]));
    return typeof type.coerce === "function" ? type.coerce(value, params) : value;
  };
  return { item: item.type, values: Object.fromEntries(keys.map((key) => [key, startOf(properties[key], key)])) };
}

// What to add to a layer value, at `place` ({parent, index, depth}): the types that depth takes and their
// presets, on a screen of its own in the window the control was clicked in (core layeradd).
function openLayerAdd(desc, fromEl, place) {
  return openGrantScreen("layeradd", desc, fromEl, { place });
}

// The same, for an icon: the icon picker, whose presets are every icon.
function openIconPicker(desc, fromEl) {
  return openGrantScreen(ICON_PICKER_TYPE, desc, fromEl, {});
}

// Every Bootstrap icon by name, read once from the icon stylesheet the page
// already has: what the icon picker offers.
let iconNameList = null;

function iconNames() {
  if (iconNameList && iconNameList.length) return iconNameList;
  const names = new Set();
  for (const sheet of document.styleSheets) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another origin's sheet: nothing of ours
    }
    for (const rule of rules || []) {
      const found = /^\.bi-([a-z0-9-]+)::?before$/.exec(rule.selectorText || "");
      if (found) names.add(found[1]);
    }
  }
  iconNameList = [...names].sort();
  return iconNameList;
}

function openGrantScreen(screenType, desc, fromEl, query = {}) {
  const frame = fromEl && fromEl.closest(".mu-window");
  if (!frame) return false;
  // The screen's title is the property's name as words: a label may be a message, not a string.
  const prepared = prepareGrantScreen(frame.dataset.id, screenType, { ...desc, label: presentMessage(desc.label) }, query);
  return prepared ? pickersHooks.openInWindow(prepared.windowId, prepared.itemId) : false;
}

// The operation creates and seeds a transient screen; render shows it.
function openScreen(windowId, type, options = {}) {
  const prepared = prepareScreen(windowId, type, options);
  return prepared ? pickersHooks.openInWindow(prepared.windowId, prepared.itemId) : null;
}

// Step back out of the screen a window is showing, to the one it was
// opened from -- what the crumbs' back button does, for a screen that has
// finished its job.
function closeScreen(windowId) {
  // A group's last screen closes too: what is beneath it is the group.
  return popScreen(windowId);
}

// ---- inspecting a selection --------------------------------------------
// A list and the properties of what is selected in it are two things, so
// they are two items in two windows rather than one body doing both. The
// inspector is the second: it follows an item, and shows whichever child
// that item has selected -- the selection itself stays where it is, in the
// document's own `ref` property, so it is saved and reproduced with it.
//
// Following another inspector follows what *that* one shows, which is how a
// chain is inspected a level at a time: layers in one window, the selected
// layer in the next, its selected effect in a third.
//

// Swap the icon inside a button that already has one.
function setIcon(button, name) {
  const icon = button && button.querySelector(".bi");
  if (!icon) return;
  const wanted = `bi bi-${ICONS[name] || name}`;
  if (icon.className !== wanted) icon.className = wanted;
}


// The icon for whatever an item is: its type's, or its kind's.


// ---- window settings ------------------------------------------------
// What a window is, and how the thing in it is set up, behind the window's
// id. It used to be a popup of facts; it is a screen now, one step along
// the window's path, because it is somewhere settings are changed -- the
// colour an app wears, where its windows go when it is opened -- and a
// glance that the next click takes away is no place to change anything.
//
// A group's open over the whole group, as the first of its screens (see
// screensOf): its bar becomes the way back, its windows wait beneath.
// Pressing the id again, while they are showing, steps back out.

// What a window shows under any settings screens stacked on it.
function shownBeneathSettings(leaf) {
  for (const itemId of [...leaf.path].reverse()) {
    const item = getItem(itemId);
    if (item && item.type !== WINDOW_SETTINGS_TYPE) return item.id;
  }
  return "";
}

function openWindowSettings(frameId) {
  const node = presentNode(frameId);
  if (!node || !ITEM_TYPES[WINDOW_SETTINGS_TYPE]) return false;
  if (node.type !== "leaf" && node.type !== "group") return false;
  const shown = getItem(presentFrame(node).shownItem);
  if (shown && shown.type === WINDOW_SETTINGS_TYPE && shown.props.frame === frameId) return closeScreen(node.id);
  // Set directly rather than through the properties: they are the shell's
  // to say, and not offered as editors (see the type).
  const screen = prepareOwnScreen(WINDOW_SETTINGS_TYPE, { frame: frameId, target: node.type === "group" ? node.appItem || "" : shownBeneathSettings(node) }, "pickers");
  if (node.type === "group") return pushScreen(node.id, screen.id);
  return pickersHooks.openInWindow(node.id, screen.id);
}









// A bay's settings, from a window in it (a bay has no bar of its own): the
// window settings of the bay's frame, with the bay's own rows, shown in that
// window. Pressed again they close.
function openBaySettings(windowId) {
  const where = presentWindowBay(windowId);
  if (!where.frameId || !ITEM_TYPES[WINDOW_SETTINGS_TYPE]) return false;
  const shown = getItem(presentFrame(presentNode(windowId)).shownItem);
  if (shown && shown.type === WINDOW_SETTINGS_TYPE && shown.props.bay === where.bayId) return closeScreen(windowId);
  const screen = prepareOwnScreen(WINDOW_SETTINGS_TYPE, { frame: where.frameId, bay: where.bayId, target: "" }, "pickers");
  // A group in a sash takes it as one of its screens, the way its own settings open.
  if (presentNode(windowId)?.type === "group") return pushScreen(windowId, screen.id);
  return pickersHooks.openInWindow(windowId, screen.id);
}

// Which cards are put away is part of how a layout looks, so it is kept with
// it: a change is saved (the layout is, a moment after), and read back when
// the layout is.

// The user points at a port on screen and the item's own property shares it:
// the click is the permission, and the item is told only whether it was done
// (true / false), cancelled (null) or that there was nothing to point at
// (undefined). `options`: {list: only lists, writable: only what can be written to}.
async function pickShare(itemId, key, options = {}) {
  const found = await pickPort((info) => (!options.list || info.isList) && (!options.writable || info.writable), { except: itemId });
  if (found === undefined) return undefined;
  if (!found) return null;
  return sharePicked(itemId, key, found);
}















// A grip with nothing to carry is not dead: held, it says so on the card
// itself, where the person is looking, instead of doing nothing.

// ---- layout files: the browser's side ------------------------------------
// (what is saved and what is done with what is read are files' and operations')
// The File System Access API where the browser has it, a download and the page's
// file input everywhere else. Handed to files as it starts.
async function saveFileInBrowser(name, text, types) {
  if ("showSaveFilePicker" in window) {
    const handle = await window.showSaveFilePicker({ suggestedName: name, types });
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return handle.name;
  }
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return name;
}

async function openFileInBrowser(types) {
  if ("showOpenFilePicker" in window) {
    const [handle] = await window.showOpenFilePicker({ multiple: false, types });
    const file = await handle.getFile();
    return { name: file.name, text: await file.text() };
  }
  // The page's file input reads the file and opens it itself (boot).
  pickersHooks.pickFile();
  return null;
}

// The browser's side of saving and opening a layout file, for files' slots (render/index.js fills them).
const fileEnvironment = { saveFile: saveFileInBrowser, openFile: openFileInBrowser, notice: (message) => toast(message) };

export {
  fileEnvironment,
  registerPickersHook,
  endPick,
  shownLabel,
  pickProperty,
  pickNow,
  pickPort,
  usedBy,
  PICKER_ITEM_TYPE,
  ICON_PICKER_TYPE,
  rememberPickerView,
  rememberedPickerView,
  openValuePicker,
  itemPresets,
  itemPresetKeys,
  itemDefaultPreset,
  openLayerAdd,
  pickPlace,
  openIconPicker,
  iconNames,
  openGrantScreen,
  openScreen,
  closeScreen,
  setIcon,
  WINDOW_SETTINGS_TYPE,
  shownBeneathSettings,
  openWindowSettings,
  openBaySettings,
  pickShare,
};

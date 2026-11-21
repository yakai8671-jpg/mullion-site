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

import { CONTROLS, ICONS, ITEM_TYPES, VALUE_TYPES, registerControl, document, window, getComputedStyle, languages, followActions, presentTooLarge, fetchPicture, unlinkIfLinked, pictureMime, describeProperty, presentPort } from "./deps.js";
import { diffChildren, emptyGuide, setValue, stepperButton } from "./parts.js";

import { TEXTCARD_DEFAULTS, TEXTCARD_FEATURES, ZOOM_MAX, ZOOM_MIN, buildFeatures, updateFeatures } from "./textfeatures.js";
import { buildMarks } from "./textmarks.js";
import { language, t } from "./deps.js";
import { animateCardResize, cardIsShrunk, cardToolBar, fitCardHead, buildCardHead, foldIcon, hasCardSize, paintCardTools, setCardShrunk, setCardSizeClass, syncPortBadge } from "./view.js";
import { openValuePicker } from "./pickers.js";
import { attachPort, attachSink } from "./portdrag.js";
import { look } from "./look.js";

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

export function cardBarRow(card, key, { thirds = false } = {}) {
  const bar = cardBar(card);
  bar.classList.add("is-stack");
  const found = [...bar.children].find((one) => one.dataset.row === key);
  if (found) return found;
  const row = document.createElement("div");
  row.className = `mu-action-bar-row${thirds ? " is-thirds" : ""}`;
  row.dataset.row = key;
  bar.append(row);
  return row;
}

function paintTextCardSlots(el, desc, full) {
  if (!desc.renderNodes) return;
  const { body = [], bars = [], lead = [], tools = [] } = desc.params.slotNodes || {};
  if (!el.__declaredSlots && !body.length && !bars.some((row) => row.length) && !lead.length && !tools.length) return;
  const hosts = el.__declaredSlots ||= new Map();
  const slots = BUILT_IN.texteditor.slots(el);
  const groups = new Map([["lead", lead], ["tools", []]]);
  for (const anchor of BUILT_IN.texteditor.declarationToolAnchors) groups.set(`tools:${anchor}`, []);
  for (const button of tools) (groups.get(`tools:${button.after}`) || groups.get("tools")).push(button);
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
      else slots.tools(holder, name.split(":")[1]);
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
    params: { labels: "all" },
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
export function partButton({ icon = "", label = "", title = "", primary = false, add = false, badge = "", className = "", disabled = false, run = null } = {}) {
  const base = add ? "mu-add" : `mu-icon-button${primary ? " is-primary" : ""}`;
  const button = Object.assign(document.createElement("button"), { type: "button", className: `${base}${className ? ` ${className}` : ""}`, title, disabled });
  if (icon) button.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[icon] || icon}` }));
  if (badge) button.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[badge] || badge} mu-icon-badge` }));
  if (primary || label) button.append(Object.assign(document.createElement("span"), { className: "mu-button-label", textContent: label }));
  if (title) button.setAttribute("aria-label", title);
  if (run) {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      run(button);
    });
  }
  return button;
}

// The line a card or a list shows when it has nothing to show, in the shell's words or `text`.
export function partEmpty(text = "") {
  return Object.assign(document.createElement("div"), { className: "mu-empty", textContent: text || t("mu.value.emptyList") });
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

// What the header says now: the grip's port, its name, what the card
// follows, whether it can be removed here, and shrink -- `size` is
// {full, title, toggle}. Resolves to what it follows (or null).
export function syncCardHead(host, parts, { port = null, name = "", onDiscard = null, size = null } = {}) {
  const { grip, label, link, discard, size: sizeButton } = parts;
  discard.hidden = !onDiscard;
  // The close button means the card itself goes, and only an element of a list has one. A card that
  // holds a property's value (not an entry) lets it go with a primary "delete" button instead.
  const releasing = Boolean(onDiscard) && Boolean(port && port.item) && !presentPort(port).entry;
  discard.classList.toggle("is-primary", releasing);
  let word = discard.querySelector(":scope > .mu-button-label");
  if (releasing) {
    if (!word) discard.append((word = Object.assign(document.createElement("span"), { className: "mu-button-label" })));
    word.textContent = t("mu.action.delete");
    discard.firstElementChild.className = "bi bi-trash";
  } else {
    if (word) word.remove();
    discard.firstElementChild.className = `bi bi-${ICONS.close || "close"}`;
  }
  discard.title = releasing ? t("mu.action.delete") : t("mu.action.discard");
  if (grip) {
    attachPort(host, grip, port);
    grip.title = t("mu.port.grip");
  }
  // The card's own name, which only an entry of a list has (the control is given it as `desc.head`
  // by the shell): a property's label stands outside the card, as a row's does.
  label.textContent = name || "";
  label.hidden = !name;
  const follow = followActions(port);
  syncPortBadge(link, follow?.following || null, follow?.stop || null);
  host.classList.toggle("is-linked", Boolean(follow));
  // A card that cannot be shrunk says so by passing no `size`.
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
  return follow?.following || null;
}

// What a media card is told about its kind: what it takes in, how big, the
// player it shows, the words it says and the port kind it carries.
const MEDIA = {
  audio: {
    kind: "audio",
    label: "mu.control.audiocard",
    accept: "audio/*,.wav,.mp3,.m4a,.flac,.ogg",
    maxBytes: 60 * 1024 * 1024,
    types: { wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/mp4", webm: "audio/webm" },
    player: () => Object.assign(document.createElement("audio"), { controls: true, preload: "metadata" }),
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
    accept: "video/*,.mkv,.mov",
    maxBytes: 400 * 1024 * 1024,
    types: { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska" },
    // Muted and looping: it is shown to be recognised, not watched.
    player: () => Object.assign(document.createElement("video"), { controls: true, muted: true, loop: true, playsInline: true, preload: "metadata" }),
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

function mediaCard(name, media) {
  const self = () => BUILT_IN[name];
  return {
    label: media.label,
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
      presetsTitle: { type: "label" },
      filename: { type: "string", bind: "read" },
      full: { type: "boolean", bind: "readwrite", state: true },
      onFull: { type: "action" },
      onDiscard: { type: "action" },
      defaultFull: { type: "boolean" },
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
      const presets = button("mu-imagecard-presets", "preset");
      const parts = buildCardHead("mu-imagecard", {
        lead: [act],
        tools: [presets],
        onDiscard: () => {
          const run = host.__desc && host.__desc.params.onDiscard;
          if (run) run();
        },
      });
      const head = parts.head;

      const stage = Object.assign(document.createElement("div"), { className: "mu-mediacard-stage" });
      const player = media.player();
      const note = Object.assign(document.createElement("span"), { className: "mu-mediacard-note" });
      stage.append(player, note);
      const facts = Object.assign(document.createElement("div"), { className: "mu-imagecard-facts" });
      const file = Object.assign(document.createElement("input"), { type: "file", accept: media.accept, hidden: true });
      host.append(head, stage, facts, file);
      cardToolBar(head, [save]);
      host.__card = { ...parts, act, save, presets, stage, player, note, facts };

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
      presets.addEventListener("click", (event) => {
        event.stopPropagation();
        const d = host.__desc;
        if (Object.prototype.hasOwnProperty.call(d.params, "onPresets")) {
          if (d.params.onPresets) d.params.onPresets(presets);
        } else openValuePicker(d, presets);
      });
      self().update(host, desc);
    },

    // The address held: given (an output), or the property's (an input).
    srcOf(desc) {
      if (typeof desc.params.src === "string") return desc.params.src;
      const src = desc.property && desc.property.src ? desc.property.src() : desc.value;
      return typeof src === "string" ? src : "";
    },

    // Whether it takes a file in: bound to a property that can set one, and
    // not handed what to show.
    isInput(desc) {
      const p = desc.params;
      if (typeof p.src === "string" || p.emptyAction || p.onClear) return false;
      return Boolean(desc.property && desc.property.setSrc) && !desc.readonly;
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
      const { act, save, presets } = card;
      const port = cardPortOf(desc);

      // The one primary action: an input's upload, or remove once there is a
      // file; an output's run (cancel while running), or remove.
      let action = null;
      if (input) {
        action = src
          ? {
              icon: ICONS.close || "x",
              label: t("mu.action.delete"),
              title: t(media.words.clear),
              run: () => {
                // What is linked would be written back at the next redraw, so
                // taking it away stops the following first.
                unlinkIfLinked(port);
                if (p.onName) p.onName("");
                else if (desc.set) desc.set("name", "");
                self().write(host, "");
              },
            }
          : { icon: "upload", label: t("mu.action.uploadShort"), title: t(media.words.pick), run: () => host.__pick() };
      } else {
        const empty = p.emptyAction || null;
        action = src
          ? p.onClear && { icon: ICONS.close || "x", label: t("mu.action.delete"), title: t("mu.action.clearOutput"), run: p.onClear }
          : empty && { icon: p.busy ? "stop-fill" : "play-fill", label: empty.label, title: empty.title || empty.label, run: empty.run, disabled: empty.disabled };
      }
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
      const handed = Object.prototype.hasOwnProperty.call(p, "onPresets");
      presets.hidden = !input || (handed && !p.onPresets);
      presets.title = p.presetsTitle || t("mu.action.presets", { type: t(media.words.type) });

      // The player, set only when the address changed: a redraw must not
      // restart what is playing.
      const { player, note, facts } = card;
      if ((player.getAttribute("src") || "") !== src) {
        if (src) player.setAttribute("src", src);
        else {
          player.pause();
          player.removeAttribute("src");
          player.load();
        }
      }
      player.hidden = !src;
      if (src) note.textContent = "";
      else if (!host.__reading) note.textContent = p.empty || (input ? t(media.words.drop) : "");
      note.hidden = !note.textContent;

      // The file's name only while it is that file: a recording pasted or
      // linked over it is not the one the name was given for.
      const said = input && src && (host.__nameFor === undefined || host.__nameFor === src) ? p.name || "" : "";
      if (facts.__said !== said) {
        facts.__said = said;
        facts.textContent = said;
      }
      facts.hidden = !said;

      host.__sizeKey = `${name}:${desc.key}`;
      const full = fullOf(p, host.__sizeKey, self().defaultFull);
      const hadSize = typeof host.__full === "boolean";
      host.__full = full;
      syncCardHead(host, card, {
        port,
        name: desc.head,
        onDiscard: p.onDiscard,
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
      wrap.append(grid, emptyGuide(), add);

      BUILT_IN.cardgrid.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      // Kept for what is pressed or dropped later, which needs the list as
      // it is then rather than as it was when the card was built.
      el.__desc = desc;
      const items = desc.property.items();
      el.querySelector(":scope > .mu-empty").hidden = items.length > 0;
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
    nestedNodes: true,
    declarationSlotNames: ["lead", "tools", "body", "bars"],
    declarationToolAnchors: ["keep"],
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
      onKeep: { type: "action" },
      lines: { type: "number" },
      bare: { type: "boolean" },
      features: { type: "data" },
      options: { type: "data", bind: "readwrite", state: true },
      view: { type: "string", bind: "readwrite", state: true },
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
      // Keep as a preset: only where whoever placed it says how.
      const keep = button("mu-card-keep", "preset");
      keep.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS.presetSave || "plus"} mu-icon-badge` }));
      keep.addEventListener("click", (event) => {
        event.stopPropagation();
        if (el.__keep) el.__keep();
      });
      // Remove is only where the card can be thrown away from (a scratch
      // board).
      const parts = buildCardHead("mu-textcard", { onDiscard: () => el.__discard && el.__discard() });
      const head = parts.head;
      el.__parts = { ...parts, keep };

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
      // Keep and what a declaration adds: the card's own buttons, under its header.
      el.__parts.toolbar = cardToolBar(head, [keep]);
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
      const { head, label, area, toolbar, keep } = el.__parts;
      return {
        area,
        lead: (node) => head.insertBefore(node, label),
        tools: (node, after) => {
          const anchor = after === "keep" ? keep : null;
          if (anchor) {
            node.dataset.afterCardTool = after;
            anchor.after(node);
          } else (el.__parts.toolbarEnd || toolbar).append(node);
        },
        body: (...nodes) => el.append(...nodes),
        fit: () => fitCardHead(head),
        mirror: (layer, inner) => textMirror(area, layer, inner),
      };
    },
    update(el, desc) {
      const p = desc.params;
      const { head, area, line, keep } = el.__parts;
      keep.hidden = !p.onKeep;
      keep.title = t("mu.action.keepAsPreset");
      el.__keep = p.onKeep || null;
      el.__discard = p.onDiscard || null;
      const port = cardPortOf(desc);

      // A value that is not text itself but reads as text (an ABC score kept as
      // a header and its sections) is shown as what it reads as.
      const marks = desc.control && desc.control.textmarks;
      el.__markDesc = desc;
      const text = marks
        ? String(marks.display(desc) ?? "")
        : typeof desc.value !== "string" && desc.property && typeof desc.property.text === "function"
          ? String(desc.property.text() ?? "")
          : String(desc.value ?? "");
      el.__text = marks && marks.copy ? String(marks.copy(desc) ?? "") : text;

      // One line, or all of it. The params' when the host keeps it; the
      // saved layout's otherwise, by address, so it survives a restart.
      const address = port
        ? presentPort(port).key
        : desc.key;
      const where = `textcard:${address}`;
      const full = p.bare ? true : typeof p.full === "boolean" ? p.full : !cardIsShrunk(where);
      el.classList.toggle("is-bare-text", Boolean(p.bare));
      const hadSize = typeof el.__textCardFull === "boolean";
      const following = syncCardHead(el, el.__parts, {
        port,
        name: desc.head,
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
      area.readOnly = fixed;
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
      if (el.__marks) el.__marks.update(desc);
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
  //   open(href, { ctrlKey, metaKey, shiftKey }, desc)  a link followed: answer true when taken; else an
  //                  address out of the page opens in a new tab. "#id" links go to that element here.
  //                  An element with data-href follows it on a click anywhere on it.
  //   peek(value, desc) -> html   what shows over an element with data-peek while the pointer is on it
  //                  (a peek may have peeks of its own)
  //   pick(id, desc)              a [data-pick] element clicked while view.pick
  //   watch(desc, redraw) -> stop  for a document that changes by itself (a score being played): redraw()
  //                  shows its view again, without the rest of the window; stop() when it goes
  document: {
    label: "mu.control.document",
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
      state.wire = (root) => {
        root.addEventListener("click", onClick);
        root.addEventListener("mouseover", onOver);
        root.addEventListener("mouseout", onOut);
      };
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
      // In a frame (a whole page of its own) or in the card.
      if (framed && !state.frame) {
        host.replaceChildren();
        state.inline = null;
        const frame = Object.assign(document.createElement("iframe"), { className: "mu-document-frame", title: "document" });
        // Same origin so that the shell hears its clicks; no scripts run in it.
        frame.setAttribute("sandbox", "allow-same-origin");
        frame.addEventListener("load", () => {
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
      paintMarks(state);
    },
    unmount(host) {
      const state = host.__doc;
      if (state) {
        clearTimeout(state.closeTimer);
        state.closePops();
        if (state.unwatch) state.unwatch();
      }
      delete host.__doc;
    },
  },

  canvas: {
    label: "mu.control.canvas",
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

  imagecard: {
    label: "mu.control.imagecard",
    standalone: true,
    // Two uses, one card. As an output (`images` given): run, cancel or
    // delete in the primary place, open and keep on the right. As an input
    // (bound to an image property it may write): upload, or delete once
    // there is a picture, and a file dropped anywhere on it is taken; on
    // the right open, presets (load) and keep (save as a preset). Either
    // way: the grip on the left, shrink on the right, and a scratch
    // board's remove when it is on one.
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
      onKeep: { type: "action" },
      keepTitle: { type: "label" },
      keepAll: { type: "boolean" },
      port: { type: "data" },
      full: { type: "boolean", bind: "readwrite", state: true },
      onFull: { type: "action" },
      onDiscard: { type: "action" },
      name: { type: "string", bind: "readwrite", state: true },
      onName: { type: "action" },
      onPresets: { type: "action" },
      presetsTitle: { type: "label" },
      defaultFull: { type: "boolean" },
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
      const open = button("mu-imagecard-open", "box-arrow-up-right");
      const presets = button("mu-imagecard-presets", "preset");
      const keep = button("mu-imagecard-keep", "preset");
      keep.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS.presetSave || "plus"} mu-icon-badge` }));
      const parts = buildCardHead("mu-imagecard", {
        lead: [act],
        tools: [presets],
        onDiscard: () => {
          const run = host.__desc && host.__desc.params.onDiscard;
          if (run) run();
        },
      });
      const head = parts.head;
      const stage = document.createElement("div");
      const facts = Object.assign(document.createElement("div"), { className: "mu-imagecard-facts" });
      const file = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true });
      host.append(head, stage, facts, file);
      cardToolBar(head, [open, keep]);
      host.__card = { ...parts, act, open, presets, keep, stage, facts };

      // What the stage shows on its own: the picture opened from the
      // grid, or the only one there is. Read off the stage when pressed.
      const shownSrc = () => {
        const state = stage.__stage;
        const images = (state && state.images) || [];
        if (!images.length) return "";
        return state.zoom !== null && images[state.zoom] ? images[state.zoom] : images[0];
      };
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
          BUILT_IN.imagecard.write(host, value);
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
              BUILT_IN.imagecard.write(host, src);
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

      act.addEventListener("click", (event) => {
        event.stopPropagation();
        if (host.__act) host.__act();
      });
      open.addEventListener("click", (event) => {
        event.stopPropagation();
        const src = shownSrc();
        if (src) window.open(src, "_blank", "noopener");
      });
      presets.addEventListener("click", (event) => {
        event.stopPropagation();
        const d = host.__desc;
        if (Object.prototype.hasOwnProperty.call(d.params, "onPresets")) {
          if (d.params.onPresets) d.params.onPresets(presets);
        } else openValuePicker(d, presets);
      });
      keep.addEventListener("click", (event) => {
        event.stopPropagation();
        const src = shownSrc();
        const run = host.__desc && host.__desc.params.onKeep;
        if (src && run) run(src);
      });
      CONTROLS.imagestage.mount(stage, BUILT_IN.imagecard.stageDesc(desc));
      BUILT_IN.imagecard.update(host, desc);
    },

    // Bound to a property, the picture is its value.
    imagesOf(desc) {
      const p = desc.params;
      if (Array.isArray(p.images)) {
        return p.images.map((one) => (one && typeof one === "object" ? String(one.src || "") : String(one || ""))).filter(Boolean);
      }
      if (desc.property && typeof desc.property.items === "function") {
        return desc.property.items().map((one) => (one && typeof one === "object" ? String(one.src || "") : String(one || ""))).filter(Boolean);
      }
      const src = desc.property && desc.property.src ? desc.property.src() : desc.value;
      if (Array.isArray(src)) {
        return src.map((one) => (one && typeof one === "object" ? String(one.src || "") : String(one || ""))).filter(Boolean);
      }
      return typeof src === "string" && src ? [src] : [];
    },

    // Whether it takes pictures in: bound to a property that can set one.
    isInput(desc) {
      const p = desc.params;
      if (Array.isArray(p.images) || p.emptyAction || p.onClear) return false;
      return Boolean(desc.property && desc.property.setSrc) && !desc.readonly;
    },

    // One way to write, as an input: through the handler it was mounted
    // with when there is one, so the screen follows the value.
    write(host, value) {
      if (host.__onChange) host.__onChange(value);
      else host.__desc.property.set(value);
    },

    stageDesc(desc) {
      const input = BUILT_IN.imagecard.isInput(desc);
      return {
        ...desc,
        params: {
          ...desc.params,
          images: BUILT_IN.imagecard.imagesOf(desc),
          emptyAction: null,
          onClear: null,
          onKeep: null,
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
      const input = BUILT_IN.imagecard.isInput(desc);
      host.__input = input;
      host.classList.toggle("is-input", input);
      // Only an input takes a picture carried to it.
      if (input) attachSink(host, host.__sinkSpec);
      else {
        host.classList.remove("mu-port-sink");
        host.__sink = null;
      }
      const { act, open, presets, keep } = card;
      const port = cardPortOf(desc);

      const images = BUILT_IN.imagecard.imagesOf(desc);
      let action = null;
      if (input) {
        // Upload while empty; delete once there is a picture.
        action = images.length
          ? {
              icon: ICONS.close || "x",
              label: t("mu.action.delete"),
              title: t("mu.action.clearImage"),
              run: () => {
                if (p.onName) p.onName("");
                else if (desc.set) desc.set("name", "");
                BUILT_IN.imagecard.write(host, "");
              },
            }
          : { icon: "upload", label: t("mu.action.uploadShort"), title: t("mu.action.pickImage"), run: () => host.__pick() };
      } else {
        const empty = p.emptyAction || null;
        // Something there: the action is taking it away. Nothing: whatever
        // makes something -- run, or cancel while running.
        action = images.length
          ? p.onClear && { icon: ICONS.close || "x", label: t("mu.action.delete"), title: p.clearTitle || t("mu.action.clearOutput"), run: p.onClear }
          : empty && { icon: p.busy ? "stop-fill" : "play-fill", label: empty.label, title: empty.title || empty.label, run: empty.run, disabled: empty.disabled };
      }
      act.hidden = !action;
      if (action) {
        act.firstElementChild.className = `bi bi-${action.icon}`;
        act.lastElementChild.textContent = action.label;
        act.title = action.title;
        act.disabled = Boolean(action.disabled);
      }
      host.__act = action ? action.run : null;
      open.title = t("mu.action.openImage");
      open.disabled = !images.length;
      // Presets to load from: an input's, unless whoever placed it put the
      // button somewhere else (null) -- see the run settings' liftPresets.
      const handed = Object.prototype.hasOwnProperty.call(p, "onPresets");
      presets.hidden = !input || (handed && !p.onPresets);
      const typeDef = VALUE_TYPES[desc.type] || {};
      presets.title = p.presetsTitle || t("mu.action.presets", { type: t(typeDef.label || "mu.vtype.image") });
      keep.title = p.keepTitle || t("mu.action.keepImage");
      keep.hidden = !p.onKeep;
      keep.disabled = !images.length;

      // Where the picture came from and what it is, under an input's.
      const shape = input && images.length && desc.property.factsLine ? desc.property.factsLine() : "";
      const said = [p.name || "", shape].filter(Boolean).join(" · ");
      if (card.facts.__said !== said) {
        card.facts.__said = said;
        card.facts.textContent = said;
      }
      card.facts.hidden = !input || !images.length;

      host.__sizeKey = `imagecard:${desc.key}`;
      const full = fullOf(p, host.__sizeKey, BUILT_IN.imagecard.defaultFull);
      const hadSize = typeof host.__full === "boolean";
      host.__full = full;
      syncCardHead(host, card, {
        port,
        name: desc.head,
        onDiscard: p.onDiscard,
        size: {
          full,
          title: t(full ? "mu.action.shrinkCard" : "mu.action.growCard"),
          toggle: () => {
            if (p.onFull) return p.onFull(!full);
            setCardShrunk(host.__sizeKey, full);
            BUILT_IN.imagecard.update(host, host.__desc);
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
      CONTROLS.imagestage.update(card.stage, BUILT_IN.imagecard.stageDesc(desc));
    },

    unmount(host) {
      const card = host.__card;
      if (card) CONTROLS.imagestage.unmount(card.stage);
      delete host.__card;
    },
  },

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
  audiocard: mediaCard("audiocard", MEDIA.audio),
  videocard: mediaCard("videocard", MEDIA.video),


  // A text in more than one language, as the shell's text card: the text in the language chosen
  // in the card's bar (the reader's own to begin with, else English, else what there is). A
  // language it has nothing in is there but cannot be chosen -- unless the text can be written,
  // when choosing it is how it is begun.
  multitext: {
    // The text card, over the language shown: its declaration is the text card's.
    extends: "texteditor",
    label: "mu.control.multitext",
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
  for (const [name, def] of Object.entries(BUILT_IN)) registerControl(name, def);
}

/* Dragging a card's grip (its port) to paste, link, share or move it, and the
 * places that take one (sinks). Split out of mount.js (2026-11-11); part of
 * the mount module. */
import { refreshAll } from "./items.js";
import { ICONS, VALUE_TYPES, getItem, t, HTMLVideoElement, document, getComputedStyle, window, linkCarried, presentPort, carriedValue, carriedFacts, portOffers } from "./deps.js";
import { portGuide, syncLinkBadge } from "./view.js";
import { stageEl } from "./frames.js";

let portDrag = null; // the port whose grip is held
/** The port whose grip is held now, or null (for mount.js: what may be dropped where). */
export const portDragged = () => portDrag;











// ---- walking a path ---------------------------------------------------------
// Every place a path can lead -- the property, a field, an element, a piece
// that is not a field -- is a node that can say what it is carried as, what
// it takes, what it carries, and how a value is put into it. The rest of
// this section asks nodes and never looks at what they are made of.











export function showNoDrag(card) {
  if (!card || card.querySelector(":scope > .mu-port-guides.is-nodrag")) return;
  const guides = document.createElement("div");
  guides.className = "mu-port-guides is-refused is-nodrag";
  guides.append(Object.assign(document.createElement("span"), { textContent: t("mu.port.noDrag") }));
  // The guide is laid over the card, so the card has to hold it.
  const placed = getComputedStyle(card).position === "static";
  if (placed) card.style.position = "relative";
  card.append(guides);
  const done = () => {
    guides.remove();
    if (placed) card.style.position = "";
    window.removeEventListener("pointerup", done, true);
  };
  window.addEventListener("pointerup", done, true);
  setTimeout(done, 1400);
}

// Said once, on a grip, for the card `cardOf` finds when it is held.
// mount: a card's own grip does not start a window drag.

export function wireNoDrag(grip, cardOf) {
  if (grip.__noDrag) return;
  grip.__noDrag = true;
  grip.addEventListener("pointerdown", () => {
    if (grip.classList.contains("is-inert")) showNoDrag(cardOf());
  });
}

// An address a screen gives that leads nowhere is the screen's mistake: a port
// is only what a binding can name (docs/drag-and-ports-proposal.md 4.2). Said
// once per address, so it is seen without flooding every redraw.
const unreachable = new Set();
function checkAddress(port) {
  if (!port || !port.item || !getItem(port.item)) return;
  const facts = presentPort(port);
  if (facts.held) return;
  const key = facts.key;
  if (unreachable.has(key)) return;
  unreachable.add(key);
  console.warn("Mullion: a port address leads nowhere", port);
}

// The address a card stands for, read back from what attachPort wrote on it (the drag reads it
// when it starts, so a control that is pointed somewhere else only has to attach again).
export function readAddress(card) {
  const port = { item: card.dataset.portItem, key: card.dataset.portKey };
  if (card.dataset.portPath) {
    try {
      const steps = JSON.parse(card.dataset.portPath);
      port.path = Array.isArray(steps) ? steps.filter((one) => typeof one === "string" && one) : [];
    } catch {
      port.path = [];
    }
  }
  return port;
}

export function attachPort(card, grip, port) {
  checkAddress(port);
  card.classList.add("mu-port");
  syncLinkBadge(grip.parentElement, port);
  card.dataset.portItem = port ? port.item : "";
  card.dataset.portKey = port ? port.key : "";
  const steps = port ? presentPort(port).steps : [];
  card.dataset.portPath = steps.length ? JSON.stringify(steps) : "";
  // Always there (every card has one); with nothing to carry it is greyed
  // and, held, says it cannot be dragged (see showNoDrag).
  grip.hidden = false;
  grip.disabled = false;
  grip.classList.toggle("is-inert", !port);
  wireNoDrag(grip, () => card);
  if (grip.__portWired) return;
  grip.__portWired = true;
  grip.draggable = true;
  // The drag is the browser's, and a mousedown that is cancelled never
  // starts one. A control that keeps the focus where it is by cancelling
  // mousedown on its buttons would otherwise leave a grip that looks
  // draggable and silently is not -- the capture phase runs first on the
  // grip itself, so the cancel is made a no-op for this event.
  grip.addEventListener(
    "mousedown",
    (event) => {
      event.preventDefault = () => {};
    },
    true
  );
  grip.addEventListener("dragstart", (event) => {
    event.stopPropagation();
    const from = readAddress(card);
    const carried = carriedValue(from);
    if (!carried) {
      // Refused, and said so on the card: not a grip that does nothing.
      event.preventDefault();
      showNoDrag(card);
      return;
    }
    const { kind, value } = carried;
    event.dataTransfer.effectAllowed = "copyLinkMove";
    // The text as well, so a grip dropped outside Mullion -- into a text
    // box anywhere -- still puts down what it was carrying. Only for what is
    // text: a picture's or a voice's address is no sentence, and a text field
    // taking it as one was never what was meant.
    const media = MEDIA_KINDS.has(kind);
    const plain = media ? "" : carried.text;
    event.dataTransfer.setData(PORT_MIME, kind || "");
    if (!media) event.dataTransfer.setData("text/plain", String(plain ?? ""));
    // What is being held, shown with the pointer: its kind and what it is.
    const chip = dragChip(kind, card, value, plain);
    event.dataTransfer.setDragImage(chip, 14, 14);
    setTimeout(() => chip.remove(), 0);
    startPortMove(from, card);
  });
  grip.addEventListener("dragend", endPortMove);
}

// Kinds whose value is an address of a file, not words.
export const MEDIA_KINDS = new Set(["image", "list:picture", "video", "audio"]);

export const PORT_MIME = "application/x-mullion-port";

// What a grip is holding, drawn small to go with the pointer: the kind's
// icon and name, then a glimpse -- a picture's thumbnail, the first words of
// a text. An element is needed in the page for the browser to take a
// snapshot of; it is gone again at once.
export function dragChip(kind, card, value, plain) {
  const def = Object.values(VALUE_TYPES).find((one) => one.port === kind) || {};
  const chip = document.createElement("div");
  chip.className = "mu-drag-chip";
  const head = document.createElement("div");
  head.className = "mu-drag-chip-head";
  head.append(
    Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[def.icon] || def.icon || (kind === "text" ? "fonts" : "box-arrow-up-right")}` }),
    Object.assign(document.createElement("span"), {
      textContent: kind === "text" ? t("mu.vtype.string") : def.label ? t(def.label) : String(kind || ""),
    })
  );
  chip.append(head);
  const media = card.querySelector("img, video");
  if (media && (kind === "image" || kind === "video" || kind === "list:picture")) {
    const thumb = media.cloneNode(false);
    thumb.className = "mu-drag-chip-thumb";
    if (thumb instanceof HTMLVideoElement) thumb.muted = true;
    chip.append(thumb);
  } else if (typeof plain === "string" && plain.trim()) {
    chip.append(Object.assign(document.createElement("div"), { className: "mu-drag-chip-text", textContent: plain.trim().replace(/\s+/g, " ").slice(0, 80) }));
  } else if (Array.isArray(value)) {
    chip.append(Object.assign(document.createElement("div"), { className: "mu-drag-chip-text", textContent: String(value.length) }));
  }
  document.body.append(chip);
  return chip;
}

export function startPortMove(from, sourceCard) {
  portDrag = from;
  sourceCard.classList.add("is-port-source");
  document.body.classList.add("is-port-moving");
  const facts = carriedFacts(from);
  const fromKind = facts.kind;
  const value = facts.value;

  // Which ports are offered something, first: a port with ports inside it
  // (a list and its rows) puts its guides on its header only while its rows
  // have guides of their own, and over the whole of itself otherwise. What each
  // place offers is asked of carry: the guides and what each does are their
  // owners' (ports' paste and link, shares' share, a list's move).
  // The list the carried entry is in, or an entry inside the carried list:
  // nothing to offer either way.
  const cards = [...stageEl().querySelectorAll(".mu-port")].filter((card) => !card.contains(sourceCard) && !sourceCard.contains(card));
  const answers = portOffers(from, cards.map((card) => readAddress(card)));
  const offers = [];
  cards.forEach((card, i) => {
    if (answers[i]) offers.push({ card, ...answers[i] });
  });
  const offered = new Set(offers.map((one) => one.card));

  const wire = (button, effect, act) => {
    button.addEventListener("dragover", (event) => {
      if (!portDrag || button.disabled) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = effect;
      button.classList.add("is-over");
    });
    button.addEventListener("dragleave", () => button.classList.remove("is-over"));
    button.addEventListener("drop", (event) => {
      event.preventDefault();
      const carried = portDrag;
      endPortMove();
      if (carried) act(carried);
    });
  };

  for (const { card, refused, guides: choices } of offers) {
    const guides = document.createElement("div");
    guides.className = "mu-port-guides";
    const nested = card.__portHead && [...offered].some((other) => other !== card && card.contains(other));
    (card.__portDrop || (nested ? card.__portHead : card)).append(guides);
    if (refused || card.dataset.portReadonly === "1") {
      guides.classList.add("is-refused");
      guides.append(Object.assign(document.createElement("span"), { textContent: t("mu.port.refused") }));
      continue;
    }
    for (const offer of choices) {
      const button = portGuide(offer.guide, offer.icon);
      if (offer.disabled) {
        button.disabled = true;
        if (offer.title) button.title = t(offer.title);
      }
      guides.append(button);
      wire(button, offer.effect, (held) => {
        offer.run(held);
        refreshAll();
      });
    }
  }

  // Places that take a value without being one: a list's add button, which
  // makes a new entry out of what is dropped on it. Paste only -- there is
  // nothing there yet to keep following anything.
  stageEl().querySelectorAll(".mu-port-sink").forEach((sink) => {
    const spec = sink.__sink;
    // Not the place it is being carried from, either way round: a board's
    // card picked up is not put down on its own board again.
    if (!spec || sourceCard.contains(sink) || sink.contains(sourceCard)) return;
    // Only the kinds it names, as they are: a sink is asked for something
    // specific (text or tags for a new prompt), and a whole list read as
    // text is not that.
    if (!(spec.accepts || []).includes(fromKind)) return;
    const route = { kind: fromKind, convert: (one) => one };
    const sourceType = facts.sourceType;
    const guides = document.createElement("div");
    guides.className = "mu-port-guides";
    sink.append(guides);
    // `modes` (["paste", "link"]): the guides a card has, for a place that can
    // keep following where a value came from -- `put` is then told which, and
    // the address it came from.
    if (Array.isArray(spec.modes) && spec.modes.length) {
      for (const mode of spec.modes) {
        const guide = portGuide(mode, mode === "link" ? "link-45deg" : "clipboard-plus");
        guides.append(guide);
        wire(guide, mode === "link" ? "link" : "copy", (carried) => {
          // The place is told what it is called (not where it is from); for a
          // link it answers with the property that is to follow, and the link
          // is made here.
          const made = spec.put(route.convert(value), route.kind, sourceType, presentPort(carried).label, mode);
          if (mode === "link" && made && made.link) linkCarried(made.link, carried);
          refreshAll();
        });
      }
      return;
    }
    const add = portGuide("add", spec.icon || "plus-lg", spec.label || "");
    guides.append(add);
    wire(add, "copy", () => {
      spec.put(route.convert(value), route.kind, sourceType);
      refreshAll();
    });
  });
}

// For a control: make `el` take dropped values -- `accepts` the kinds it
// takes (exactly; no conversion), `put(value, kind, sourceType)` what it does
// with one. `sourceType` is the property's exact type when available.
export function attachSink(el, sink) {
  el.classList.add("mu-port-sink");
  el.__sink = sink;
}

// The card being carried takes nothing. Its own text field would otherwise
// take the text the drag carries for the world outside -- a caret showed in
// it, and letting go there pasted the text into itself.
// And no text field takes it by the browser's own rules: a field already has
// guides (paste, link) for what is carried, and the native drop wrote the
// carried text -- or an address -- into it behind them.

export function endPortMove() {
  portDrag = null;
  document.body.classList.remove("is-port-moving");
  document.querySelectorAll(".mu-port-guides").forEach((one) => one.remove());
  stageEl().querySelectorAll(".is-port-source").forEach((one) => one.classList.remove("is-port-source"));
}





// apps: app frames saved by older versions, brought up to date.

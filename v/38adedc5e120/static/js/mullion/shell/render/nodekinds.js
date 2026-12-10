/* The body nodes a view draws, by kind (NODE_KINDS), and what a list card
 * shows of its list (its search, filters and pages) and the bars a card has.
 * Split out of view.js (2026-11-11); part of the view module. */
import { controlActions, designProblem, presentOwnPropertyRows, t, describeSpec, document, badgeActions, presentMessage, presentPort, VALUE_TYPES, ITEM_TYPES, ICONS } from "./deps.js";
import { NODES, releaseTool, buildCardHead, cardIsElement, checkCardsNamed, fitCardHead, foldBody, foldChanged, foldIcon, foldedLists, hintButton, markElements, mountWidget, openingCards, paintCardTools, paintEmpty, propRow, renderNodes, row, syncPortBadge, syncPresets, teardownTree, updatePropRow, viewHooks, announceViewChange, placeKey } from "./view.js";
import { controlActionKey, controlDescriptor, paintReadonly } from "./descriptors.js";
import { foldBarRow, foldBarSides } from "./controls.js";

// A list card with no title of its own is named by what it holds: "N件の○○", the list its port (or
// `countOf`) leads to -- how many (`count`: what a search found), and its element type's name, or the
// variants its entries are (variantOf), up to three.
export function listName(node) {
  const info = presentPort(node.countOf || node.port || null).info;
  if (!info || !info.isList) return "";
  let value;
  try {
    value = info.read();
  } catch {
    return "";
  }
  const entries = Array.isArray(value) ? value : [];
  const named = (type) => (VALUE_TYPES[type] && VALUE_TYPES[type].label ? t(VALUE_TYPES[type].label) : "");
  // Entries whose type says which variant each is (a chain's blocks) are named by their variants.
  const variantOf = VALUE_TYPES[info.elementType]?.variantOf;
  const own = variantOf ? [...new Set(entries.map((one) => variantOf(one) || "").filter((type) => VALUE_TYPES[type]))] : [];
  const names = (own.length ? own : info.elementType ? [info.elementType] : []).map(named).filter(Boolean);
  if (!names.length) return "";
  const what = names.length > 3 ? `${names.slice(0, 3).join(", ")}…` : names.join(", ");
  const n = Number.isFinite(node.count) ? node.count : entries.length;
  return t("mu.list.count", { n: n.toLocaleString(), type: what });
}

// ---- what a list card shows of its list: a search, filters and pages -----------------------------
// What was asked of a list (the words, what is switched off, the page) belongs to the item and the card,
// not to what the item keeps: it is read when the list is drawn and not saved with the layout.
export const listViews = new Map();

export const listViewKey = (itemId, key) => `${itemId}\n${key}`;

export function listView(itemId, key) {
  const held = listViews.get(listViewKey(itemId, key));
  return { query: held?.query ?? "", off: held?.off ?? {}, page: held?.page ?? 1 };
}

// `patch`: { query?, off?: { filter: [values switched off] }, page? }, put over what is held.
export function setListView(itemId, key, patch) {
  const now = listView(itemId, key);
  listViews.set(listViewKey(itemId, key), {
    query: patch.query ?? now.query,
    off: { ...now.off, ...(patch.off || {}) },
    page: patch.page ?? now.page,
  });
  announceViewChange({ redraw: true });
}

// The bars of a list card from its `view`: { query: text | null (no search), placeholder, filters: [{ key, label, icon,
// all: [{ value, label }], off: [values] }], page: { page, pages, total } | null, set(patch) }. A search and the
// filters share the first bar; the pages, when there is more than one, are the second, centred.
export function listViewBars(key, view) {
  const bars = [];
  const line = [];
  if (view.query !== null && view.query !== undefined) {
    line.push(NODES.control(`${key}-query`, {
      desc: describeSpec(
        { type: "string", control: "searchbox", placeholder: view.placeholder || t("mu.list.search"), read: () => view.query, write: (_api, value) => view.set({ query: String(value ?? ""), page: 1 }) },
        { key: `${key}-query`, label: t("mu.list.search") }
      ),
    }));
  }
  for (const filter of view.filters || []) {
    line.push(NODES.control(`${key}-filter-${filter.key}`, {
      control: "popupchecklist",
      icon: filter.icon || "funnel",
      title: filter.label,
      items: filter.all.map((one) => ({ value: one.value, label: one.label, checked: !filter.off.includes(one.value) })),
      onChange: (checked) => view.set({ off: { [filter.key]: filter.all.map((one) => one.value).filter((value) => !checked.includes(value)) }, page: 1 }),
    }));
  }
  if (line.length) bars.push(line);
  if (view.page && view.page.pages > 1) {
    const { page, pages } = view.page;
    const step = (name, verb, to) => NODES.control(`${key}-page-${name}`, { control: "iconbutton", verb, title: t(`mu.list.page.${name}`), disabled: to === page, run: () => view.set({ page: to }) });
    bars.push({
      middle: [
        step("first", "first", 1),
        step("previous", "prev", Math.max(1, page - 1)),
        NODES.control(`${key}-page`, { control: "readout", text: `${page}/${pages}`, title: t("mu.list.page") }),
        step("next", "next", Math.min(pages, page + 1)),
        step("last", "last", pages),
      ],
    });
  }
  return bars;
}

// A card's bars as `extra` says them: [spec], a spec being nodes in a line or {start, middle, end}.
export function cardBarSpecs(extra) {
  const given = Array.isArray(extra.bars) ? extra.bars : extra.bar ? [extra.bar] : [];
  return given.filter((spec) => spec && (Array.isArray(spec) ? true : typeof spec === "object"));
}

export function barSpecNodes(spec) {
  return (Array.isArray(spec) ? spec : [...(spec.start || []), ...(spec.middle || []), ...(spec.end || [])]).filter(Boolean);
}

// The bar elements of a card, in order: the first is always there (it holds the shell's own
// things too); the rest are made and taken away to match the card's `bars`.
export function cardBarEls(el) {
  return [...el.children].filter((one) => one.classList.contains("mu-action-bar"));
}

// The type of the one value a card with no port shows: its body is one control on a property (and not one that
// is a card of its own, whose header says it).
function heldTypeName(node, ctx) {
  const kids = (node.children || []).filter(Boolean);
  const one = kids.length === 1 && kids[0].kind === "control" ? kids[0] : null;
  if (!one || !ctx.item) return "";
  const key = one.bind || one.desc?.property?.key || one.params?.desc?.property?.key;
  if (!key || !ITEM_TYPES[ctx.item.type]?.properties?.[key]) return "";
  const control = controlDescriptor(one, ctx).control;
  if (!control || typeof control.cardName === "function") return "";
  return presentPort({ item: ctx.item.id, key }).typeName;
}

// What the stylesheet lays a card out by, said by the card once what it holds is drawn
// (the stylesheet asks for classes, never what is inside: no :has()).
function paintCardFacts(el, head, items) {
  el.classList.toggle("is-discardable", !head.querySelector(":scope > .mu-card-discard").hidden);
  el.classList.toggle("is-labelled", Boolean(head.querySelector(":scope > .mu-nodecard-name:not([hidden])")));
  el.classList.toggle("holds-grow", Array.from(items.querySelectorAll(".is-grow")).some((one) => !one.closest("[data-sample]")));
  // One input: a field, or a number's stepper (its field between its two buttons).
  const one = items.querySelector(":scope > .mu-control > .mu-prop-input:only-child, :scope > .mu-control:only-child > .mu-stepper:only-child");
  el.classList.toggle("is-one-input", Boolean(one));
  // A stepper needs room for its field and both buttons: the card keeps that much, however narrow its window.
  el.classList.toggle("holds-stepper", Boolean(one && one.classList.contains("mu-stepper")));
  // A side card's badge stands in its body, beside what it holds, and takes room there.
  el.classList.toggle("has-link-badge", Boolean(items.parentElement.querySelector(":scope > .mu-port-link:not([hidden])")));
  // A control that is its own frame (it says `is-flush` on its root) sits flush to the card's edges.
  el.classList.toggle("is-flush", Boolean(items.querySelector(":scope > .mu-control > .is-flush")));
}

export function paintCardBars(el, node, ctx, path) {
  // A row with nothing in it (what it holds is not shown now) is not drawn: the first bar stays, for the shell's own things.
  const specs = (node.bars || []).filter((spec) => barSpecNodes(spec).length);
  const have = cardBarEls(el);
  while (have.length < Math.max(1, specs.length)) {
    const more = Object.assign(document.createElement("div"), { className: "mu-action-bar mu-action-bar-row" });
    have[have.length - 1].after(more);
    have.push(more);
  }
  while (have.length > Math.max(1, specs.length)) {
    const gone = have.pop();
    teardownTree(gone);
    gone.remove();
  }
  have.forEach((bar, i) => {
    const spec = specs[i] || [];
    const thirds = !Array.isArray(spec);
    // One bar is one row, as a line or in thirds; its own children are never both.
    if (bar.classList.contains("is-thirds") !== thirds) {
      Array.from(bar.children).forEach((child) => {
        teardownTree(child);
        child.remove();
      });
      bar.classList.toggle("is-thirds", thirds);
      if (thirds) for (const part of ["start", "middle", "end"]) bar.append(Object.assign(document.createElement("div"), { className: `mu-action-bar-${part}` }));
    }
    if (thirds) {
      ["start", "middle", "end"].forEach((part, j) => renderNodes(bar.children[j], spec[part] || [], ctx, [...path, ["bar", i, part]]));
      // Too narrow for all three: the start and the end go behind one menu button, the middle stays.
      foldBarSides(bar);
    } else {
      renderNodes(bar, spec, ctx, [...path, ["bar", i]]);
      // Too narrow for what it holds: its buttons and toggles fold, from the end, into a menu at its end.
      if (bar.classList.contains("mu-action-bar-row")) foldBarRow(bar);
    }
    bar.__filled = barSpecNodes(spec).length > 0;
  });
}

// A file chosen for a card's upload button: read, and handed on as a data URL (the card's `put` keeps it).
// `multiple`: several may be chosen at once, handed on together, in the order chosen (`put(dataUrls)`).
function chooseFile(upload) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = upload.accept;
  input.multiple = Boolean(upload.multiple);
  const read = (file) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
  input.addEventListener("change", async () => {
    const files = Array.from(input.files || []);
    if (!files.length) return;
    if (!upload.multiple) return upload.put(await read(files[0]));
    upload.put((await Promise.all(files.map(read))).filter(Boolean));
  });
  input.click();
}

// Whether a control set to grow (`grow`) grows with its item: only one standing in the item's own layout -- not one
// inside a card repeated for a list's entries (`each`), whatever it is given.
function growsWith(node, path) {
  if (!(node.params && node.params.grow)) return false;
  return !(Array.isArray(path) ? path : []).some((one) => JSON.stringify(one).includes("@each:"));
}

// The cards whose name is being typed (their fold keys): the header's title is a field until it is let go.
const RENAMING = new Set();
function paintRename(el, label, node, on) {
  let field = el.__renameField;
  if (on && !field) {
    field = document.createElement("input");
    field.type = "text";
    field.className = "input mu-card-rename";
    const done = (keep) => {
      if (!RENAMING.has(el.__foldKey)) return;
      RENAMING.delete(el.__foldKey);
      const typed = field.value;
      paintRename(el, label, el.__renameNode, false);
      if (keep && el.__renameNode?.rename && typed !== el.__renameNode.rename.value) el.__renameNode.rename.set(typed);
    };
    field.addEventListener("pointerdown", (event) => event.stopPropagation());
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        done(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        done(false);
      }
    });
    field.addEventListener("blur", () => done(true));
    label.after(field);
    el.__renameField = field;
    field.value = node.rename.value;
  } else if (!on && field) {
    field.remove();
    el.__renameField = null;
  }
  el.__renameNode = node;
  label.classList.toggle("is-renaming", Boolean(on));
}

export const NODE_KINDS = {
  pinned: {
    create(node, ctx, path) {
      const el = document.createElement("div");
      el.className = "mu-pinned";
      renderNodes(el, node.children || [], ctx, path);
      return el;
    },
    update(el, node, ctx, path) {
      renderNodes(el, node.children || [], ctx, path);
    },
  },
  bar: {
    create(node, ctx, path) {
      const el = document.createElement("div");
      el.className = "mu-bar";
      NODE_KINDS.bar.update(el, node, ctx, path);
      return el;
    },
    update(el, node, ctx, path) {
      renderNodes(el, node.children || [], ctx, path);
      // A search box finds in a card: it goes in a card's bars (or what the item pins), never in a bare bar.
      if (el.querySelector(".mu-searchbox")) designProblem(`bar "${node.key}" holds a search box; put it in the bars of the card it searches`);
    },
  },
  section: {
    create(node, ctx, path) {
      const el = document.createElement("div");
      el.className = "mu-view-section";
      const title = document.createElement("div");
      title.className = "mu-view-title";
      title.append(Object.assign(document.createElement("span"), { className: "mu-view-label" }), hintButton());
      const body = document.createElement("div");
      body.className = "mu-section-body";
      el.append(title, body);
      NODE_KINDS.section.update(el, node, ctx, path);
      return el;
    },
    update(el, node, ctx, path) {
      const title = el.firstElementChild;
      const label = title.firstElementChild;
      const text = node.title || "";
      if (label.textContent !== text) label.textContent = text;
      title.hidden = !text;
      title.lastElementChild.setHint(node.hint || "", t("mu.action.hint"));
      renderNodes(el.lastElementChild, node.children || [], ctx, path);
      paintEmpty(el.lastElementChild, node);
      checkCardsNamed(el, node);
    },
  },
  card: {
    create(node, ctx, path) {
      const el = document.createElement("div");
      el.className = "mu-card mu-listcard mu-nodecard";
      // The header is built by the same hand as every other card's (buildCardHead): the grip, then
      // the primary buttons (lead) and the icon, the name, what the card follows (the link badge),
      // the gap, its own tools, the shrink button -- which on a node card folds it -- and close.
      const lead = Object.assign(document.createElement("span"), { className: "mu-nodecard-lead" });
      const glyph = Object.assign(document.createElement("i"), { className: "bi mu-nodecard-icon" });
      glyph.setAttribute("aria-hidden", "true");
      const tools = Object.assign(document.createElement("span"), { className: "mu-nodecard-tools" });
      const parts = buildCardHead("mu-nodecard", { lead: [lead, glyph], tools: [tools], onDiscard: () => el.__discard && el.__discard() });
      // Kept hold of: it stands in the header, or in the body of a side card.
      el.__link = parts.link;
      const { head, label, size: fold } = parts;
      // The classes the shell's styles know a node card's header by.
      head.className = "mu-card-bar mu-listcard-head mu-nodecard-head";
      label.className = "mu-card-title mu-textcard-label mu-nodecard-label mu-card-label";
      // A property's own name, outside the box above it.
      const name = Object.assign(document.createElement("span"), { className: "mu-card-title mu-nodecard-name mu-prop-label" });
      label.after(name);
      head.querySelector(":scope > .mu-nodecard-gap").className = "mu-textcard-gap mu-card-gap";
      fold.className = "mu-icon-button mu-listcard-fold";
      // A card with cards inside folds in two steps: the cards inside it
      // first, then itself. Opening goes the other way: itself, then the
      // cards inside.
      fold.addEventListener("click", (event) => {
        event.stopPropagation();
        const where = el.__foldKey;
        // A card with nothing in it has nothing to open: it is not one of them.
        const inner = [...el.lastElementChild.querySelectorAll(".mu-nodecard:not(.is-side):not(.is-plain)")].filter((one) => one.__foldKey);
        const open = inner.filter((one) => !foldedLists.has(one.__foldKey));
        if (foldedLists.has(where)) {
          foldedLists.delete(where);
          if (inner.length > open.length) openingCards.add(where);
        } else if (openingCards.has(where) && open.length < inner.length) {
          openingCards.delete(where);
          inner.forEach((one) => foldedLists.delete(one.__foldKey));
        } else if (open.length) {
          openingCards.delete(where);
          open.forEach((one) => foldedLists.add(one.__foldKey));
        } else {
          openingCards.delete(where);
          foldedLists.add(where);
        }
        inner.forEach((one) => NODE_KINDS.card.paintFold(one));
        NODE_KINDS.card.paintFold(el);
        foldChanged();
      });
      // Guides for the card as a whole go on its header while the cards
      // inside it offer their own (see startPortMove).
      el.__portHead = head;
      const items = Object.assign(document.createElement("div"), { className: "mu-nodecard-items" });
      const add = Object.assign(document.createElement("button"), { type: "button", className: "mu-add mu-nodecard-add" });
      add.addEventListener("click", (event) => {
        event.stopPropagation();
        // Handed the button, so an add that opens something can anchor it.
        if (el.__add && el.__add.run) el.__add.run(add);
      });
      // The button in a box of its own: what is dropped on it is offered
      // its guide there, and a button cannot hold one.
      const zone = Object.assign(document.createElement("div"), { className: "mu-nodecard-addzone" });
      zone.append(add);
      // Where a guide that adds to the list is shown (over the button, not over the whole card).
      el.__addZone = zone;
      const body = Object.assign(document.createElement("div"), { className: "mu-listcard-body mu-nodecard-body" });
      // A side-headed card's icon and title, in its body (see extra.side).
      const face = Object.assign(document.createElement("div"), { className: "mu-nodecard-face" });
      face.append(Object.assign(document.createElement("i"), { className: "bi" }), document.createElement("span"));
      body.append(face, items, zone);
      // A list in pages: the left and right arrow keys turn them while what is pressed is in its body (a row
      // of a picker, a layer) and is no field, as the bar's previous and next buttons do; what moves through
      // the rows with the up and down keys (`.mu-arrow-nav`) then has the keys again.
      body.addEventListener("keydown", (event) => {
        if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
        const step = event.key === "ArrowLeft" ? "previous" : "next";
        const button = el.querySelector(`:scope > .mu-action-bar [data-node-key$="-page-${step}"] button, :scope > .mu-action-bar button[data-node-key$="-page-${step}"]`);
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        if (button.disabled) return;
        button.click();
        const nav = body.querySelector(".mu-arrow-nav");
        if (nav && !body.contains(document.activeElement)) nav.focus({ preventScroll: true });
      });
      const bar = Object.assign(document.createElement("div"), { className: "mu-action-bar mu-action-bar-row" });
      // What it still shows while folded (`peek`), before the body: the body stays the last child.
      const peek = Object.assign(document.createElement("div"), { className: "mu-nodecard-peek", hidden: true });
      el.append(head, bar, peek, body);
      NODE_KINDS.card.update(el, node, ctx, path);
      return el;
    },
    // The header's buttons: the card's own, and those of the one control drawn as its body (`inCard`: a
    // picture's upload, a sound's save), which it offers as `__cardTools` on its element -- less its release
    // where the card has one (the card's lets the whole value go). Whether those changed what is drawn.
    paintTools(el) {
      const head = el.__headTools;
      if (!head) return false;
      const items = el.querySelector(":scope > .mu-nodecard-body > .mu-nodecard-items");
      const one = items && items.childElementCount === 1 ? items.firstElementChild : null;
      const host = one && (one.__cardTools ? one : one.firstElementChild);
      const inner = (host && Array.isArray(host.__cardTools) ? host.__cardTools : []).filter((spec) => !(head.releasing && spec.key === "release"));
      const all = [...head.all, ...inner];
      // Its header then stays in full view too (where a card's header goes): the control has no other.
      el.classList.toggle("has-offered-tools", inner.length > 0);
      const said = JSON.stringify(all.map((spec) => [spec.key, spec.icon, spec.label, spec.title, spec.disabled, spec.primary]));
      const changed = said !== el.__paintedTools;
      el.__paintedTools = said;
      paintCardTools(head.lead, all.filter((spec) => spec.primary), true);
      paintCardTools(head.tools, all.filter((spec) => !spec.primary), false);
      return changed;
    },
    paintFold(el) {
      const folded = foldedLists.has(el.__foldKey);
      const head = el.children[0];
      const body = el.querySelector(":scope > .mu-nodecard-body");
      const fold = head.querySelector(".mu-listcard-fold");
      // Open, but its cards still to be opened: the button opens them.
      const opening =
        !folded &&
        openingCards.has(el.__foldKey) &&
        [...body.querySelectorAll(".mu-nodecard:not(.is-side):not(.is-plain)")].some((one) => one.__foldKey && foldedLists.has(one.__foldKey));
      el.classList.toggle("is-folded", folded);
      fold.firstElementChild.className = foldIcon(folded || opening);
      fold.title = t(folded || opening ? "mu.action.unfoldList" : "mu.action.foldList");
      fold.setAttribute("aria-expanded", String(!folded));
      foldBody(body, folded);
      for (const one of cardBarEls(el)) one.hidden = folded || !one.__filled;
      const peek = el.querySelector(":scope > .mu-nodecard-peek");
      peek.hidden = !folded || !peek.childElementCount;
    },
    update(el, node, ctx, path) {
      const head = el.children[0];
      const body = el.querySelector(":scope > .mu-nodecard-body");
      // Found by what they are, not where they stand in the header.
      const part = (selector) => head.querySelector(`:scope > ${selector}`);
      const [grip, lead, glyph, label, name, tools, gap] = [".mu-port-grip", ".mu-nodecard-lead", ".mu-nodecard-icon", ".mu-nodecard-label", ".mu-nodecard-name", ".mu-nodecard-tools", ".mu-card-gap"].map(part);
      const [face, items, zone] = body.children;
      const add = zone.firstElementChild;
      // A list whose cards are laid out as tiles are (`grid`): side by side, as many as fit.
      items.classList.toggle("is-grid", Boolean(node.grid));
      // Lined up (start, center, end): the cards take the tiles' fixed size, the row its alignment.
      if (typeof node.grid === "string") items.dataset.align = node.grid;
      else delete items.dataset.align;
      // Lined up, the add button is one more card of that size at the end of the row (the body lays them out).
      body.classList.toggle("is-lined", typeof node.grid === "string");
      if (typeof node.grid === "string") body.dataset.align = node.grid;
      else delete body.dataset.align;
      el.classList.toggle("hides-bars-full", Boolean(node.hidesBarsInFull));
      el.__add = node.add || null;
      // A card that takes what is dropped on it (`sink`: {accepts, put, label})
      // draws nothing for it: the label is on the guide that covers it while
      // something is being carried, which is the only time it is wanted.
      if (node.sink) {
        viewHooks.attachSink(el, node.sink);
        el.__cardSink = true;
      } else if (el.__cardSink) {
        el.classList.remove("mu-port-sink");
        el.__sink = null;
        el.__cardSink = false;
      }
      const discard = head.querySelector(".mu-card-discard");
      el.__discard = node.onDiscard || null;
      // Said before the port is attached: where the badge goes depends on it (syncLinkBadge).
      el.classList.toggle("is-side", node.side);
      // A vertical header has no room for it: a side card says what it follows at the end of its body.
      const link = el.__link;
      if (node.side) {
        if (link.parentElement !== body) body.append(link);
      } else if (link.parentElement !== head) name.after(link);
      // A card that is a property (a list as a whole, a form) names itself outside its box, as a row's
      // label is; only an entry of a list, or a card with no property behind it, wears its name in the
      // header.
      const held = node.port ? presentPort(node.port) : null;
      const isProperty = held && held.held ? !held.element : !node.side && !cardIsElement(node);
      // The close button means the card itself goes, and only an element of a list has one. What any
      // other card holds is taken out with the primary "Remove" button (releaseTool: it lets the value
      // go; it does not remove the card).
      const releasing = Boolean(node.onDiscard) && isProperty && !node.side;
      discard.hidden = !node.onDiscard || releasing;
      discard.title = t("mu.action.discard");
      viewHooks.attachPort(el, grip, node.port || null);
      // What the card follows, on its own badge (the one every card header has).
      const origin = node.rootPresets && node.rootPresets.open ? node.rootPresets.port : node.port;
      const follow = badgeActions(node.port || null) || badgeActions(origin || null);
      if (node.readonly) el.dataset.portReadonly = "1";
      else delete el.dataset.portReadonly;
      // A card whose body is someone else's (the Preview shows a value in a control of its own) takes
      // what is carried on its header only, so the body's own ports stay reachable (`portOnHead`).
      el.__portDrop = node.portOnHead ? el.__portHead : null;
      grip.title = t("mu.port.grip");
      zone.hidden = !node.add;
      // The add button is the shell's verb "add"; what it adds is its title.
      const addLabel = node.add ? node.add.label || t("mu.verb.add") : "";
      if (node.add && add.textContent !== addLabel) add.textContent = addLabel;
      if (node.add) add.title = node.add.title || addLabel;
      // A window dragged by its handle: asked at the time what it would
      // become here (see showLinkGuides).
      zone.__windowDrop = node.add && node.add.windows ? (id) => (el.__add && el.__add.windows ? el.__add.windows(id) : []) : null;
      if (node.add && node.add.accepts) {
        viewHooks.attachSink(zone, {
          accepts: node.add.accepts,
          label: addLabel,
          put: (value, kind) => {
            const now = el.__add;
            if (now && now.put) now.put(value, kind);
          },
        });
      } else {
        zone.classList.remove("mu-port-sink");
        zone.__sink = null;
      }
      // Folded by where it stands (placeKey): a card stays folded through redraws and when its list is reordered
      // (an element's card is keyed by its element), and no other card -- one with the same key somewhere
      // else in the item, one showing the same value -- folds with it.
      el.__foldKey = `card:${placeKey(ctx, path)}`;
      const text = node.title || (node.listCard ? listName(node) : "");
      // Two kinds of name: the card label, the title in the header (centred), and the property label, written
      // outside above the box. A list, an entry of one and a card that stands for nothing wear what they are
      // called in the header, as they always have; any other card's header says the type of the value in it
      // (its port's, or the `type` it says it holds), and what the property is called stands outside.
      const own = Boolean(node.listCard) || !isProperty;
      const typed = own || node.side ? "" : node.typeName ? node.typeName : node.port ? held.typeName : node.type && VALUE_TYPES[node.type]?.label ? t(VALUE_TYPES[node.type].label) : text || (node.tools || []).length ? heldTypeName(node, ctx) : "";
      const title = own ? text : typed;
      const outside = node.outsideName || (own || text === typed ? "" : text);
      if (label.textContent !== title) label.textContent = title;
      label.hidden = !title;
      label.classList.toggle("is-type", Boolean(typed));
      if (name.textContent !== outside) name.textContent = outside;
      name.hidden = !outside;
      // A card's label has no icon: what a card is about is its label's
      // business (and its property's, outside) -- only a side card's face
      // shows one -- unless the icon is all it is called (no words): then the icon is its title, where a
      // title stands (centred).
      glyph.hidden = true;
      const iconTitle = !title && node.icon ? `bi bi-${ICONS[node.icon] || node.icon}` : "";
      const shownIcon = label.firstElementChild;
      if (iconTitle) {
        if (!shownIcon || shownIcon.className !== iconTitle) label.replaceChildren(Object.assign(document.createElement("i"), { className: iconTitle, ariaHidden: "true" }));
        label.hidden = false;
      } else if (shownIcon) label.replaceChildren(title);
      // The header's tools are the shell's: presets where the card's port is a whole
      // property (or the item's root card), then the card's fold and close buttons.
      // A side card has room for them only where whoever made it says what they are.
      const presetsOpen = node.rootPresets?.open || node.presets || (node.port && !node.side ? viewHooks.portPresets(node.port, { readonly: node.readonly }) : null);
      // Only where there are presets: a root card's header stays without the button (see `plain` below).
      const presetsShown = Boolean(presetsOpen);
      const presetsButton = part(".mu-card-presets");
      syncPresets(presetsButton, presetsOpen, origin, { shown: presetsShown });
      el.classList.toggle("has-presets", presetsShown);
      // A side card with a preset button says on it that its value came from a preset; the badge says the rest.
      syncPortBadge(link, node.side && presetsShown && follow?.following.preset ? null : follow?.following || null, follow?.stop || null);
      presetsButton.classList.toggle("is-active", Boolean(node.side && follow?.following.preset));
      if (node.side && follow?.following.preset) presetsButton.title = t("mu.port.fromPreset", { name: presentMessage(follow.following.label) });
      // Renaming: the header's title is a field for the name while the rename tool is pressed in.
      const renaming = Boolean(node.rename) && RENAMING.has(el.__foldKey);
      paintRename(el, label, node, renaming);
      const all = [
        ...(node.tools || []),
        ...(node.rename ? [{ key: "rename", verb: "rename", active: renaming, run: () => {
          if (RENAMING.has(el.__foldKey)) RENAMING.delete(el.__foldKey);
          else RENAMING.add(el.__foldKey);
          paintRename(el, label, node, RENAMING.has(el.__foldKey));
          if (RENAMING.has(el.__foldKey)) el.__renameField?.focus();
        } }] : []),
        ...(releasing ? [releaseTool(node.onDiscard)] : []),
        ...(node.upload && !releasing ? [{ key: "upload", verb: "upload", title: node.upload.title, primary: true, run: () => chooseFile(node.upload) }] : []),
      ];
      el.__headTools = { all, releasing, lead, tools };
      NODE_KINDS.card.paintTools(el);
      // Nothing to hold by: only the nesting of its children (see NODES.card).
      const plain = !node.side && !node.listCard && !text && !typed && !all.length && !presetsShown && !node.rootPresets && !node.onDiscard && !node.port;
      el.classList.toggle("is-plain", plain);
      el.classList.toggle("is-property", isProperty);
      el.classList.toggle("is-listcard", Boolean(node.listCard));
      // The shell's own card round an item's body (render/items.js): what stands in it is set in as in the body.
      el.classList.toggle("is-item-root", node.key === "root" && "rootPresets" in node);
      // A side card's header holds the grip, the close button and the presets: nothing else is shown in it.
      for (const one of [lead, tools, gap]) one.hidden = node.side;
      if (node.side) {
        label.hidden = true;
        // A property is still named: its name stands outside the box.
        name.hidden = !outside || !isProperty;
      }
      // The face is the name alone: a side card shows no icon (its `icon` is not drawn).
      face.hidden = !node.side || !text;
      if (node.side) {
        face.firstElementChild.hidden = true;
        if (face.lastElementChild.textContent !== text) face.lastElementChild.textContent = text;
        // Never folded: there is nothing under its face to put away.
        foldedLists.delete(el.__foldKey);
      }
      // Nor does a card with no header: nothing to press.
      if (plain) foldedLists.delete(el.__foldKey);
      NODE_KINDS.card.paintFold(el);
      // A card with nothing in it is a card all the same: its frame and its body (empty, or saying so where it has
      // words of its own, `empty`), and its fold.
      head.querySelector(".mu-listcard-fold").hidden = node.side;
      // Narrow: the primary down to its icon, then the rest into the menu.
      // A side header holds two buttons and has nothing to fold.
      if (!node.side && !plain) fitCardHead(head);
      paintCardBars(el, node, ctx, path);
      for (const one of cardBarEls(el)) one.hidden = foldedLists.has(el.__foldKey) || !one.__filled;
      markElements(node);
      renderNodes(el.querySelector(":scope > .mu-nodecard-peek"), node.peek || [], ctx, [...path, ["peek"]]);
      el.classList.toggle("has-peek", Boolean((node.peek || []).length));
      NODE_KINDS.card.paintFold(el);
      renderNodes(items, node.children || [], ctx, path);
      // What the one control in it, drawn as its body (`inCard`), offers on this header: drawn only now.
      if (NODE_KINDS.card.paintTools(el) && !node.side && !plain) fitCardHead(head);
      paintCardFacts(el, head, items);
      // The body's one card can fill the window (see expandOf).
      viewHooks.paintExpand(el, node, ctx);
      // A card with nothing in it says so, in its own words or the shell's (a side card has no body).
      paintEmpty(items, node, node.side ? "" : t("mu.card.empty"));
    },
  },

  props: {
    create(node, ctx, path) {
      const el = document.createElement("dl");
      el.className = "mu-props";
      NODE_KINDS.props.update(el, node, ctx, path);
      return el;
    },
    update(el, node, ctx, path) {
      // `own: true` means "this item's own properties" -- an item never has
      // to reach into core helpers to describe its own editors.
      // `placed: true` means body() puts this property somewhere itself, so
      // the automatic table leaves it out rather than drawing it twice.
      const entries = node.own
        ? presentOwnPropertyRows(ctx.item, ctx.api)
        : node.entries || [];
      // Only its own rows (keyed): what is laid over the table, such as the
      // guides of a pick, stays where it is.
      const existing = new Map();
      for (const child of Array.from(el.children)) if (child.dataset.nodeKey !== undefined) existing.set(child.dataset.nodeKey, child);

      const kept = new Set();
      let cursor = el.firstElementChild;
      entries.forEach((desc) => {
        let row = existing.get(desc.key);
        if (row) updatePropRow(row, desc, ctx, path);
        else row = propRow(desc, ctx, path);
        kept.add(desc.key);
        if (row === cursor) cursor = cursor.nextElementSibling;
        else el.insertBefore(row, cursor);
      });
      existing.forEach((row, key) => {
        if (kept.has(key)) return;
        teardownTree(row);
        row.remove();
      });
    },
  },

  control: {
    matches(el, node, ctx) {
      if (el.__drawFailed) return true;
      const desc = controlDescriptor(node, ctx);
      // The key alone is not identity for a placed descriptor: a chooser
      // pointed at another property builds a new one, and reusing the old
      // control's DOM would leave it writing to the property that is gone.
      return (
        el.dataset.controlName === desc.control.name &&
        (el.dataset.descKey || "") === (node.desc ? desc.key : "") &&
        el.__valueAdapter === node.params?.valueAdapter &&
        (!el.__controlActions || el.__controlActionKey === controlActionKey(node)) &&
        (!el.__valueAdapter || (el.__adapterSource === node.bind && Boolean(el.dataset.conversionFailed) === Boolean(desc.conversionError)))
      );
    },
    // A node that says `sample` (the control catalog's) is one thing shown among others, never what its window is
    // for: what grows in it takes no room of the cards round it (paintCardFacts), and it fails alone -- its box
    // says it could not be drawn, and the nodes round it are drawn. Any other node's failure goes up.
    create(node, ctx, path) {
      try {
        return NODE_KINDS.control.build(node, ctx, path);
      } catch (error) {
        if (!node.sample) throw error;
        return NODE_KINDS.control.paintFailure(document.createElement("div"), node, error);
      }
    },
    update(el, node, ctx, path) {
      if (el.__drawFailed) return;
      try {
        NODE_KINDS.control.redraw(el, node, ctx, path);
      } catch (error) {
        if (!node.sample) throw error;
        teardownTree(el);
        NODE_KINDS.control.paintFailure(el, node, error);
      }
    },
    paintFailure(el, node, error) {
      console.error(`control node "${node.key}" was not drawn`, error);
      delete el.dataset.widget;
      delete el.dataset.controlActions;
      el.__drawFailed = true;
      el.className = "mu-control";
      el.setAttribute("role", "status");
      // The words are inside: a `.mu-empty` that is a container's own child is taken for its empty note and
      // removed (paintEmpty).
      el.replaceChildren(Object.assign(document.createElement("div"), { className: "mu-empty", textContent: t("mu.control.drawError", { message: error.message }) }));
      return el;
    },
    build(node, ctx, path) {
      let desc = controlDescriptor(node, ctx, path);
      if (!desc.control) throw new Error(`property "${node.bind}" has no control to place`);
      const scope = !desc.conversionError && Object.keys(desc.control.declarationActions || {}).length
        ? controlActions.create(ctx) : null;
      if (scope) desc = controlActions.bind(scope, node, desc);
      // What it writes goes through the descriptor it was drawn with last, not the first: a control kept
      // across redraws (the same key) may now stand for another value -- a Preview showing another node.
      const el = !desc.conversionError && desc.control.mount
        ? mountWidget(desc.control, desc, ctx, () => el.__nodeDesc)
        : Object.assign(document.createElement("div"), { className: "mu-control" });
      el.__nodeDesc = desc;
      el.__valueAdapter = node.params?.valueAdapter;
      if (el.__valueAdapter) el.__adapterSource = node.bind;
      el.dataset.controlName = desc.control.name;
      if (node.sample) el.dataset.sample = "1";
      // The least room it can be used in (its declaration's minSize): what a window holding it may shrink to.
      const least = desc.control.minSize;
      if (least?.width) el.dataset.minWidth = String(least.width);
      if (least?.height) el.dataset.minHeight = String(least.height);
      // And the most it can use (maxSize): a window of such parts only is not made larger.
      const most = desc.control.maxSize;
      if (most?.width) el.dataset.maxWidth = String(most.width);
      if (most?.height) el.dataset.maxHeight = String(most.height);
      if (scope) {
        el.dataset.controlActions = "1";
        el.__controlActions = scope;
        el.__controlActionKey = controlActionKey(node);
      }
      if (node.desc) el.dataset.descKey = desc.key;
      if (desc.conversionError) {
        el.dataset.conversionFailed = "1";
        el.classList.add("mu-empty");
        el.setAttribute("role", "status");
        el.textContent = t("mu.control.conversionReadError", { message: desc.conversionError });
        return el;
      }
      if (!desc.control.mount) {
        el.append(desc.control.render(desc, (value) => ctx.onChange(el.__nodeDesc, value)));
      }
      if (scope) scope.live = true;
      NODE_KINDS.control.paintRootPresets(el, node);
      // A control that draws nodes inside itself (nestedNodes) draws them in `update`, and its `render`
      // is only the box they go in: without this the control is empty until something else redraws the
      // window, and a window just opened has nothing to do that.
      if (!desc.control.mount && desc.control.nestedNodes && typeof desc.control.update === "function") desc.control.update(el.firstElementChild, desc);
      NODE_KINDS.control.paintSink(el, node);
      el.classList.toggle("is-grow", growsWith(node, path));
      paintReadonly(el, desc);
      viewHooks.paintExpand(el, node, ctx);
      return el;
    },
    redraw(el, node, ctx, path) {
      let desc = controlDescriptor(node, ctx, path);
      if (desc.conversionError) {
        const message = t("mu.control.conversionReadError", { message: desc.conversionError });
        if (el.textContent !== message) el.textContent = message;
        return;
      }
      if (el.__controlActions) desc = controlActions.bind(el.__controlActions, node, desc);
      el.__nodeDesc = desc;
      // A mounted control is the host itself; a rendered one sits inside it.
      const target = el.dataset.widget ? el : el.firstElementChild;
      NODE_KINDS.control.paintRootPresets(el, node);
      if (desc.control.update) desc.control.update(target, desc);
      NODE_KINDS.control.paintSink(el, node);
      el.classList.toggle("is-grow", growsWith(node, path));
      paintReadonly(el, desc);
      viewHooks.paintExpand(el, node, ctx);
    },
    // A control that is the whole of an item (rootCard): the card it draws is the item's, and its
    // header's preset button opens the item's presets (with its default), as the shell's root card's does.
    // Said on the card (`__presets`, which syncCardHead reads) before the control syncs its header,
    // and on the button at once for a control whose header was synced while it was being made.
    paintRootPresets(el, node) {
      const card = el.matches(".mu-card") ? el : el.querySelector(":scope > .mu-card");
      if (!card) return;
      const root = node.rootPresets && node.rootPresets.open ? node.rootPresets : null;
      if (!root) {
        if (card.__rootPresets) Object.assign(card, { __presets: undefined, __presetsPort: undefined, __rootPresets: false });
        return;
      }
      Object.assign(card, { __presets: root.open, __presetsPort: root.port, __rootPresets: true });
      const button = card.querySelector(":scope > .mu-card-bar > .mu-card-presets");
      if (button) syncPresets(button, root.open, root.port);
    },
    // A control placed with a `sink` ({accepts, put, label}) takes what is
    // dropped on it, the way a card's does.
    paintSink(el, node) {
      const sink = node.params && node.params.sink;
      if (sink) {
        viewHooks.attachSink(el, sink);
        el.__nodeSink = true;
      } else if (el.__nodeSink) {
        el.classList.remove("mu-port-sink");
        el.__sink = null;
        el.__nodeSink = false;
      }
    },
  },
};

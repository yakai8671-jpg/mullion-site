/* layer: a layer value (a tree of values) as cards in cards.
 *
 * Each node is a side-headed card: its grip on the left strip moves it (dragged onto
 * the shell's guides of the places its type may go, core.pickPlace), its body says what it
 * holds. The nodes under it are a branch of the tree below the card, set in. A click picks a node (`selected` /
 * `onSelect`, or the control's own pick when nobody holds it).
 *
 * Adding is the card bar's add button: pressed, it asks the shell to pick a place
 * (core.pickPlace, the shell's guides over each card: below it as its child, below it
 * as its sibling; over the empty list: here), offering only the places whose depth
 * takes some type. The place picked opens the
 * layeradd screen for that place (core.openLayerAdd), which lists the types and their
 * presets; `onPlace(place)` may take the place first (a paste) and return true.
 * Drawn by hand: the shell's cards and lists are flat and take nothing dropped between
 * them.
 */

// The shell, as the control was first made with it (a block runs without a window).
let LAYER_CORE = null;
function layer({ core, card, describe }) {
  const { t } = core;
  LAYER_CORE = core;
  const make = (tag, className, props) => Object.assign(document.createElement(tag), { className, ...props });

  // The text of a node: what its value type says of it, unless whoever placed the control says.
  const textOf = (host, node) => {
    const p = host.__desc.params;
    if (p.nodeText) return p.nodeText(node) || { text: "" };
    // What whoever placed the control says of this node (`marks`): a number before the badge, words in place of the type's.
    const mark = markOf(host, node);
    if (mark.label || mark.text !== undefined) {
      const own = textOf(host, { ...node, __marked: true });
      return { badge: [mark.label, own.badge].filter(Boolean).join(". "), text: mark.text !== undefined ? String(mark.text) : own.text };
    }
    // The badge: what the node's value type says of this value (`layerLabel`), else the type's name.
    const def = core.presetTypeDef?.(node.type);
    // A type that is not there (its plugin is off): by its name, with nothing to say of the value.
    if (!def) return { badge: node.type, text: "—" };
    const own = typeof def.layerLabel === "function" ? def.layerLabel(node.value) : "";
    const label = def.label;
    // The words: what the type says of the value in a layer (`layerText`), else how it formats it.
    if (typeof def.layerText === "function") return { badge: own || (label ? t(label) : node.type), text: def.layerText(node.value) || "" };
    const text = describe({ type: node.type, read: () => node.value }, { api: host.__desc.api, key: `layer-${node.id}`, label: "" }).property.format();
    return { badge: own || (label ? t(label) : node.type), text };
  };

  // What whoever placed the control says of a node, by its id (`marks`): {state?, label?, text?}.
  const markOf = (host, node) => {
    const marks = host.__desc.params.marks;
    const mark = !node.__marked && marks && typeof marks === "object" ? marks[node.id] : null;
    return mark && typeof mark === "object" ? mark : {};
  };
  // Nothing in the layer may change (`locked`, for as long as whoever placed it says: a chain while it runs) or ever (read-only).
  const lockedOf = (host) => Boolean(host.__desc.readonly || host.__desc.params.locked);
  // A node that stays where it is: provided, or pinned in the layer's value (the layer type's `pinned`).
  const pinnedOf = (host, id) => {
    const property = host.__desc.property;
    return typeof property.pinned === "function" ? property.pinned(id) : property.fixed(id);
  };

  // What a node's card says, the same in the tree and in the bar: its badge and its words.
  const rowOf = (host, node) => {
    const row = make("div", "mu-layer-row");
    const said = textOf(host, node);
    if (said.badge) row.append(make("span", "mu-layer-badge", { textContent: said.badge }));
    row.append(make("span", "mu-layer-text mu-inforow-text", { textContent: said.text || "" }));
    return row;
  };

  const selectedOf = (host) => {
    const p = host.__desc.params;
    return Object.prototype.hasOwnProperty.call(p, "selected") && (p.onSelect || p.select) ? p.selected || "" : host.__picked || "";
  };
  const pick = (host, id) => {
    const p = host.__desc.params;
    const next = selectedOf(host) === id ? "" : id;
    // `select` is a declared action (given { value }); `onSelect` a function a body passes.
    if (p.select) p.select({ value: next });
    else if (p.onSelect) p.onSelect(next);
    else {
      host.__picked = next;
      draw(host);
    }
  };

  // Where a node goes: the screen that asks what, unless the one who placed the control takes it.
  const place = (host, where, anchor) => {
    const desc = host.__desc;
    if (desc.params.onPlace && desc.params.onPlace(where)) return;
    const property = desc.property;
    // One type goes there and there is nothing to choose of it (no presets, nothing it offers): it is added at once.
    const types = property.typesAt(Number(where.depth) || 0, { room: true, parent: where.parent || "" });
    if (types.length === 1) {
      const type = types[0];
      const def = core.presetTypeDef?.(type);
      let choices = def && typeof def.offers === "function" ? def.offers() || [] : [];
      if (!choices.length) {
        try {
          choices = desc.api && desc.api.store && desc.api.store.candidates ? desc.api.store.candidates({ type }) || [] : [];
        } catch (error) {
          choices = [];
        }
      }
      const blank = property.blank(type);
      if (!choices.length && blank.value != null) {
        property.insert(where, blank);
        core.refreshAll();
        return;
      }
    }
    const target = describe(
      { type: "layer", ...property.params, read: () => property.get(), write: (_api, value) => property.set(value) },
      { api: desc.api, key: desc.key || property.key, label: desc.label }
    );
    // The button pressed may be gone by now (a menu's, closed): the screen opens from the layer then.
    core.openLayerAdd(target, anchor && anchor.isConnected ? anchor : host, where);
  };

  // Whether a node's branch is folded: in the layer's value, or -- for what is provided, never written back -- kept
  // with the screen's folds (saved with the layout), by where the layer is drawn and the node's id.
  const providedFoldKey = (host, node) => `layer:${host.__desc.place || host.__desc.key || ""}:${node.id}`;
  const foldedOf = (host, node) => (host.__desc.property.fixed(node.id) ? core.foldedLists.has(providedFoldKey(host, node)) : Boolean(node.collapsed));

  // The places a node can go, for the shell's guides: over each card, below it as a child and as a
  // sibling; over the list itself when it is empty. A node that has nodes under it is followed by its branch: the
  // place after it (outside the branch) is on the card that ends the branch ("N件の…"), not on its own card.
  // `except`: a node (and the nodes under it) that is no place to go -- the one being moved.
  // `type`: what is to go there, when that is known (a node copied or moved): only where its type may be.
  // `words`: what the guides say -- "add" (a node made or copied there) or "move".
  const placesOf = (host, except = "", type = "", words = "add") => {
    const property = host.__desc.property;
    const parentFixed = (id) => Boolean(id) && property.fixed(id);
    // One more node, unless it is one that is moved.
    const takes = (depth, parent) => {
      const here = property.typesAt(depth, { room: !except, parent });
      return type ? here.includes(type) : here.length > 0;
    };
    const out = [];
    const walk = (nodes, parent, depth) =>
      nodes.forEach((node, index) => {
        if (node.id === except) return;
        // Nothing goes into what is provided, nor beside what is under it.
        if (node.provided) {
          const row = host.__body.querySelector(`.mu-layer-node[data-node-id="${CSS.escape(node.id)}"]`);
          if (row && !parentFixed(parent) && takes(depth, parent)) out.push({ el: row, icon: "arrow-down", label: t(words === "move" ? "mu.layer.moveSibling" : "mu.layer.addSibling"), answer: { parent, index: index + 1, depth } });
          return;
        }
        const row = host.__body.querySelector(`.mu-layer-node[data-node-id="${CSS.escape(node.id)}"]`);
        const kids = (node.children || []).filter((one) => one.id !== except);
        const end = kids.length ? host.__body.querySelector(`.mu-layer-foldcard[data-fold-of="${CSS.escape(node.id)}"]`) : null;
        if (row && takes(depth + 1, node.id) && property.holds(node)) out.push({ el: row, icon: "arrow-return-right", label: t(words === "move" ? "mu.layer.moveChild" : "mu.layer.addChild"), answer: { parent: node.id, index: (node.children || []).length, depth: depth + 1 } });
        if (row && takes(depth, parent)) out.push({ el: end || row, icon: "arrow-down", label: t(words === "move" ? "mu.layer.moveSibling" : "mu.layer.addSibling"), answer: { parent, index: index + 1, depth } });
        if (!foldedOf(host, node)) walk(node.children || [], node.id, depth + 1);
      });
    const nodes = property.nodes();
    walk(nodes, "", 0);
    if (!nodes.length && takes(0, "")) out.push({ el: host.__body, icon: "plus-lg", label: t("mu.layer.addHere"), answer: { parent: "", index: 0, depth: 0 } });
    return out;
  };

  // The address of the layer itself: the one it is given, else its property's.
  const portOf = (desc) => {
    const item = desc.property.item;
    return desc.params.port || (item ? { item: item.id, key: desc.property.key } : null);
  };

  // The port into one node: the layer's address and the node's id (null for a type that is not there).
  const nodePort = (desc, node) => {
    const base = portOf(desc);
    return base && core.presetTypeDef?.(node.type) ? { ...base, path: [...(base.path || []), node.id] } : null;
  };

  // A node's grip let go (dropped, or the drag ended anywhere): what changed while it was held is drawn now.
  function letGo(host) {
    if (!host.__holding) return;
    host.__holding = false;
    if (!host.__drawLater) return;
    host.__drawLater = false;
    hooks.update(host, host.__desc);
  }

  function draw(host) {
    const desc = host.__desc;
    const property = desc.property;
    const nodes = property.nodes();
    const selected = selectedOf(host);

    const folding = [];
    const list = (parent, items, depth) => {
      const box = make("div", "mu-layer-list");
      items.forEach((node, index) => {
        box.append(nodeCard(node, depth));
        // The nodes under it: a branch of the tree under the card, set in (not inside the card), and last
        // in it the card that folds it -- alone in the branch while it is folded. The nodes fold away as a
        // list's body does (the shell's foldBody), once the branch is on the page.
        const kids = node.children || [];
        if (kids.length) {
          const branch = make("div", "mu-layer-list mu-layer-branch");
          const inner = list(node.id, kids, depth + 1);
          folding.push([node.id, inner, foldedOf(host, node)]);
          branch.append(inner, foldCard(node));
          box.append(branch);
        }
      });
      return box;
    };

    const nodeCard = (node, depth) => {
      // The shell's side-headed card; its grip moves the node within the layer.
      const { card: one, grip, body } = card.buildSide("mu-layer-node");
      one.classList.toggle("is-active", node.id === selected);
      // Provided by whoever reads the layer: read-only (carried, copied, never moved).
      const fixedNode = property.fixed(node.id);
      one.classList.toggle("is-provided", fixedNode);
      const state = markOf(host, node).state;
      if (state) one.classList.add(`is-mark-${state}`);
      one.dataset.nodeId = node.id;
      // What the guides of a value carried to it call it ("cfg に貼り付け"): its value's name, else its type's.
      const named = node.value && typeof node.value.name === "string" ? node.value.name.trim() : "";
      one.dataset.portName = named || textOf(host, node).badge || "";
      // Moved within the layer by the guides of where its type may go, shown once the drag has begun; and,
      // as the shell's port into the node (the layer's address and the node's id), carried anywhere that
      // takes the node's value.
      // The row first: what the node follows (a link) is said after it, at the end of the body (attachPort).
      body.append(rowOf(host, node));
      core.attachPort(one, grip, nodePort(host.__desc, node));
      // After the port's own dragstart (listened to after it), in the same event: within its own layer a node
      // is moved, not pasted or linked, so the guides the carry has just put on the layer's nodes (and on the
      // bar's picked card) go before they are ever drawn. Carried out of the layer it pastes, links or shares.
      grip.addEventListener("dragstart", () => {
        host.querySelectorAll(".mu-port-guides:not(.is-pick)").forEach((one) => one.remove());
        // Not drawn again while it is held: drawing takes the grip and the guides away (a value written meanwhile,
        // a field in another window let go of as the drag began) and the drag goes nowhere.
        host.__holding = true;
        // What is provided or pinned, or a layer that is read-only, is not moved: carried out of it only.
        if (lockedOf(host) || fixedNode || pinnedOf(host, node.id)) return;
        setTimeout(() =>
          core.pickPlace(placesOf(host, node.id, node.type, "move"), { drop: true }).then((where) => {
            if (where) host.__desc.property.move(node.id, where);
            letGo(host);
            if (where) core.refreshAll();
          })
        );
      });
      grip.addEventListener("dragend", () => setTimeout(() => letGo(host)));
      grip.title = t("mu.layer.drag");
      one.addEventListener("click", (event) => {
        event.stopPropagation();
        pick(host, node.id);
      });
      return one;
    };

    // The card at the end of a branch: how many nodes it holds and of what, pressed to fold or unfold it.
    const foldCard = (node) => {
      const kids = node.children || [];
      // The types it holds by name, up to three (as a list names what it holds).
      const names = [...new Set(kids.map((one) => one.type))].map((type) => core.presetTypeDef?.(type)?.label).filter(Boolean).map((label) => t(label));
      const what = names.length ? (names.length > 3 ? `${names.slice(0, 3).join(", ")}…` : names.join(", ")) : t("mu.vtype.layer");
      const { card: one, head, body } = card.buildSide("mu-layer-foldcard");
      // Where a guide finds it: the place after the node (outside its branch) is shown here.
      one.dataset.foldOf = node.id;
      // It stands for no value: no strip for a grip.
      head.remove();
      const folded = foldedOf(host, node);
      one.title = t(folded ? "mu.action.unfoldList" : "mu.action.foldList");
      const row = make("div", "mu-layer-row");
      row.append(
        make("i", `bi bi-${folded ? "arrow-bar-down" : "arrow-bar-up"}`, { ariaHidden: "true" }),
        make("span", "mu-layer-text mu-inforow-text", { textContent: t("mu.layer.count", { n: kids.length, type: what }) })
      );
      body.append(row);
      one.addEventListener("click", (event) => {
        event.stopPropagation();
        // What is provided is not written back: its fold is kept with the screen's folds.
        if (property.fixed(node.id)) {
          const key = providedFoldKey(host, node);
          if (core.foldedLists.has(key)) core.foldedLists.delete(key);
          else core.foldedLists.add(key);
          core.foldChanged();
          draw(host);
          return;
        }
        property.toggle(node.id);
        core.refreshAll();
      });
      return one;
    };

    host.__body.replaceChildren(list("", nodes, 0));
    const was = host.__folds || new Map();
    host.__folds = new Map();
    for (const [id, inner, folded] of folding) {
      // Drawn anew: told how it was, so a branch that has just been folded or opened moves.
      if (was.has(id)) inner.__folded = was.get(id);
      core.foldBody(inner, folded);
      host.__folds.set(id, folded);
    }
    const active = host.__body.querySelector(".mu-layer-node.is-active");
    if (active && host.__shown !== selected) active.scrollIntoView({ block: "nearest" });
    host.__shown = selected;
    drawBar(host);
  }

  // The card's bar, one row: the picked node as a side card -- its grip carries `selectedPort`, the picked
  // node as the item says it (another item can take it or link to it) -- then add (which asks for a place),
  // copy, cut (each asks where it goes) and delete, and the tools it is handed. While nothing is picked the
  // card says so and what needs a node is disabled.
  function drawBar(host) {
    const desc = host.__desc;
    const p = desc.params;
    const property = desc.property;
    const fixed = lockedOf(host);
    const button = (spec) =>
      card.button({ verb: spec.verb, rtl: spec.rtl, title: spec.title || "", badge: spec.badge || "", disabled: Boolean(spec.disabled), className: spec.active ? "is-active" : "", run: spec.run || null });
    const ask = (except, then, type = "", words = "add") => core.pickPlace(placesOf(host, except, type, words)).then((where) => where && then(where));

    const id = selectedOf(host);
    const found = id ? property.find(id) : null;
    const side = card.buildSide("mu-layer-picked");
    // What the item says the picked node is (`selectedPort`), else the port into the node itself.
    // A key alone names a property of the layer's own item (one that follows the pick: what is shared or linked
    // from the grip then changes as the pick does).
    const named = typeof p.selectedPort === "string" ? (portOf(desc) ? { item: portOf(desc).item, key: p.selectedPort } : null) : p.selectedPort;
    core.attachPort(side.card, side.grip, found ? named || nodePort(desc, found.node) : null);
    if (found) side.body.append(rowOf(host, found.node));
    else {
      side.card.classList.add("is-none");
      side.body.append(make("span", "mu-layer-text mu-inforow-text", { textContent: t("mu.layer.nonePicked") }));
    }
    const off = fixed || !found;
    // A provided or pinned node is copied out, never cut or deleted.
    const pinned = off || pinnedOf(host, id);
    const tools = make("span", "mu-layer-tools");
    // The add button in a box of its own (data-add-zone): what is carried to the layer is offered "add" there, at the
    // end of its top, while the nodes keep their own guides (below, inside).
    const addZone = make("span", "mu-layer-addzone");
    addZone.dataset.addZone = "";
    addZone.append(button({ verb: "add", title: t("mu.layer.add"), disabled: fixed, run: (anchor) => ask("", (where) => place(host, where, anchor)) }));
    tools.append(
      addZone,
      button({ verb: "copy", title: t("mu.layer.copy"), disabled: off, run: () => ask("", (where) => { property.copy(id, where); core.refreshAll(); }, found.node.type) }),
      button({ verb: "cut", title: t("mu.layer.cut"), disabled: pinned, run: () => ask(id, (where) => { property.move(id, where); core.refreshAll(); }, found.node.type, "move") }),
      button({
        verb: "delete",
        title: t("mu.layer.delete"),
        disabled: pinned,
        run: () => {
          property.remove(id);
          if (p.select) p.select({ value: "" });
          else if (p.onSelect) p.onSelect("");
          else host.__picked = "";
          core.refreshAll();
        },
      }),
      ...(Array.isArray(p.tools) ? p.tools.filter(Boolean).map(button) : [])
    );
    card.barRow(host, "picked", { fold: true }).replaceChildren(side.card, tools);
  }

  const hooks = {
    // Named in its header only as an entry of a list.
    cardName: (desc) => desc.head || "",
    render(desc) {
      const host = card.frame("mu-layer");
      const parts = card.buildHead("mu-layer");
      host.__parts = parts;
      host.__body = make("div", "mu-layer-content mu-arrow-nav");
      // Focused when a node in it is pressed: the up and down arrow keys then pick the node above or below the
      // one picked, among those shown (a folded branch's are not).
      host.__body.tabIndex = -1;
      host.__body.addEventListener("keydown", (event) => {
        if ((event.key !== "ArrowUp" && event.key !== "ArrowDown") || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
        const shown = [...host.__body.querySelectorAll(".mu-layer-node")].filter((one) => one.getClientRects().length);
        if (!shown.length) return;
        event.preventDefault();
        event.stopPropagation();
        const down = event.key === "ArrowDown";
        const at = shown.findIndex((one) => one.dataset.nodeId === selectedOf(host));
        const to = at < 0 ? (down ? 0 : shown.length - 1) : Math.min(shown.length - 1, Math.max(0, at + (down ? 1 : -1)));
        if (to !== at) pick(host, shown[to].dataset.nodeId);
        host.__body.focus({ preventScroll: true });
      });
      host.append(parts.head, host.__body);
      host.__desc = desc;
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      card.syncHead(host, host.__parts, { port: portOf(desc), place: desc.place, name: desc.head || "" });
      core.fitCardHead(host.__parts.head);
      // Drawn again only when what it shows has changed: drawing over a drag would end it.
      const sign = JSON.stringify([desc.property.get(), selectedOf(host), desc.params.marks || null, Boolean(desc.params.locked), (desc.params.tools || []).map((one) => one && [one.icon, one.disabled, one.active, one.title])]);
      if (host.__sign !== sign) {
        // A node held: drawn once it is let go (letGo).
        if (host.__holding) host.__drawLater = true;
        else {
          host.__sign = sign;
          draw(host);
        }
      } else if (!host.__holding) {
        // Not drawn again, but what each node follows may have changed (a link made or let go of): its badge.
        host.querySelectorAll(".mu-layer-node[data-node-id]").forEach((one) => {
          if (one.closest(".mu-layer") !== host.closest(".mu-layer")) return;
          const found = desc.property.find(one.dataset.nodeId);
          const grip = one.querySelector(":scope > .mu-sidecard-head > .mu-port-grip");
          if (found && grip) core.attachPort(one, grip, nodePort(desc, found.node));
        });
      }
      // What the item placed in the card's bars (`slots.bars`), a row each above the picked node's, drawn on every
      // pass: they say what is now (a state row).
      const rows = (desc.params.slotNodes && desc.params.slotNodes.bars) || [];
      if (desc.renderNodes) rows.forEach((nodes, index) => desc.renderNodes(card.barRow(host, `slot-${index}`), nodes, `bar-${index}`));
      // The picked node's row comes last, under them.
      if (rows.length) {
        const picked = card.barRow(host, "picked", { fold: true });
        if (picked.nextSibling) picked.parentNode.append(picked);
      }
    },
  };
  return hooks;
}

// What a chain may do with a layer (its `blocks`), on the node picked in the block (a property ID, `propertyid`: a
// node of this layer, or the layer itself to add at its top): add a value below it or inside it, or put a value over
// it. The value is {type, value} (`layerentry`). What the add block added is reported (`made`), and the chain hands it
// on as a property ID (the block's `output`).
const layerError = (key, vars) => new Error(LAYER_CORE ? LAYER_CORE.t(key, vars) : key);
const typeName = (type) => {
  const def = LAYER_CORE && LAYER_CORE.presetTypeDef ? LAYER_CORE.presetTypeDef(type) : null;
  return def && def.label ? LAYER_CORE.t(def.label) : type;
};
// The node a block's field picks: the last step of its property ID's path, or (no path) the layer itself, where a
// node is added at the top. An ID of another item is no node of this layer.
const LAYER_ROOT = "@root";
const nodeOf = (picked, item) => {
  if (!picked || typeof picked !== "object" || !Array.isArray(picked.path)) return "";
  if (item && picked.item !== item.id) return "";
  return picked.path.length ? String(picked.path[picked.path.length - 1]) : LAYER_ROOT;
};
const entryOf = (args) => {
  const entry = args && args.value;
  if (!entry || typeof entry !== "object" || typeof entry.type !== "string" || !entry.type) throw layerError("mu.block.pickValue");
  return entry;
};
export const blocks = {
  layer: {
    add: ({ args, property, report, item }) => {
      const entry = entryOf(args);
      const id = nodeOf(args && args.node, item);
      if (!id || (id !== LAYER_ROOT && !property.find(id))) throw layerError("mu.block.noTarget");
      // The layer itself: at the end of its top level.
      const place = id === LAYER_ROOT ? property.placeAt("", "child") : property.placeAt(id, args && args.op === "child" ? "child" : "sibling");
      if (!property.typesAt(Number(place.depth) || 0, { room: true, parent: place.parent || "" }).includes(entry.type)) throw layerError("mu.block.notHere", { type: typeName(entry.type) });
      const node = property.blank(entry.type, entry.value === undefined ? undefined : JSON.parse(JSON.stringify(entry.value)));
      if (!property.fits(entry.type, node.value)) throw layerError("mu.block.notHere", { type: typeName(entry.type) });
      if (property.insert(place, node) === false) throw layerError("mu.block.notHere", { type: typeName(entry.type) });
      // What it added, for a block after it to add to (a chain keeps it by the block).
      // (With the kind of its value -- a variable's, what it holds -- for the property ID it becomes to say its type.)
      const held = node.value && typeof node.value === "object" && !Array.isArray(node.value) && typeof node.value.kind === "string" && "name" in node.value ? node.value.kind : "";
      if (report) report({ made: node.id, kind: held || (LAYER_CORE && LAYER_CORE.VALUE_TYPES && LAYER_CORE.VALUE_TYPES[node.type] && LAYER_CORE.VALUE_TYPES[node.type].port) || node.type });
      return undefined;
    },
    edit: ({ args, property, item }) => {
      const entry = entryOf(args);
      const found = property.find(nodeOf(args && args.node, item));
      if (!found) throw layerError("mu.block.noTarget");
      if (found.node.type !== entry.type) throw layerError("mu.block.notHere", { type: typeName(entry.type) });
      if (property.replace(found.node.id, JSON.parse(JSON.stringify(entry.value === undefined ? null : entry.value))) === false) throw layerError("mu.block.noTarget");
      return undefined;
    },
  },
};

// layerentry: the button that picks what goes into a layer at `place` -- through the layer's own add screen (the
// child item layeradd), over a copy of the layer (`spec`, `nodes`): what that screen would put there is handed to
// `onPick({ type, value })` instead. `only` keeps it to one type (a node's own, to put over it); `anywhere` offers
// every type the layer takes at any depth (where the place is known only later -- a chain block's node that a
// variable points at when the chain runs, which then says whether it goes there).
function layerentry({ core, card, describe }) {
  const { t } = core;
  const open = (host, anchor) => {
    const p = host.__desc.params;
    const spec = { ...(p.spec || {}) };
    if (p.only) {
      delete spec.levels;
      delete spec.most;
      delete spec.mostUnder;
      delete spec.under;
      spec.types = [p.only];
    } else if (p.anywhere) {
      const all = new Set(Array.isArray(spec.types) ? spec.types : []);
      for (const level of Array.isArray(spec.levels) ? spec.levels : []) for (const type of Array.isArray(level) ? level : []) all.add(type);
      for (const types of Object.values(spec.under && typeof spec.under === "object" ? spec.under : {})) for (const type of Array.isArray(types) ? types : []) all.add(type);
      delete spec.levels;
      delete spec.under;
      delete spec.depth;
      if (all.size) spec.types = [...all];
    }
    const before = Array.isArray(p.nodes) ? JSON.parse(JSON.stringify(p.nodes)) : [];
    const ids = new Set();
    const collect = (nodes) => (nodes || []).forEach((one) => (ids.add(one.id), collect(one.children)));
    collect(before);
    let held = before;
    const target = describe(
      {
        ...spec,
        type: "layer",
        read: () => held,
        write: (_api, value) => {
          held = value;
          const fresh = [];
          const look = (nodes) => (nodes || []).forEach((one) => (ids.has(one.id) ? look(one.children) : fresh.push(one)));
          look(value);
          const made = fresh[0];
          if (made && p.onPick) p.onPick({ type: made.type, value: made.value });
        },
      },
      { api: host.__desc.api, key: `${host.__desc.key || "layerentry"}-target`, label: host.__desc.label || "" }
    );
    core.openLayerAdd(target, anchor, p.place || { parent: "", index: before.length, depth: 0 });
  };
  return {
    render(desc) {
      const host = card.button({ verb: "choose", add: true, title: t("mu.block.pickValue"), className: "mu-nodecard-add mu-propertypick", run: (anchor) => open(host, anchor) });
      host.__desc = desc;
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
    },
  };
}

export const controls = { layer, layerentry };

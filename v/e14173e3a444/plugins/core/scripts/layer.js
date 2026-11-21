/* layer: a layer value (a tree of values) as cards in cards.
 *
 * Each node is a side-headed card: its grip on the left strip moves it (dragged onto
 * the strips that open between the cards while it is carried), its body says what it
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

const DRAG_TYPE = "application/x-mullion-layer-node";

function layer({ core, card, describe }) {
  const { t } = core;
  const make = (tag, className, props) => Object.assign(document.createElement(tag), { className, ...props });

  // The text of a node: what its value type says of it, unless whoever placed the control says.
  const textOf = (host, node) => {
    const p = host.__desc.params;
    if (p.nodeText) return p.nodeText(node) || { text: "" };
    // The badge: what the node's value type says of this value (`layerLabel`), else the type's name.
    const def = core.presetTypeDef?.(node.type);
    const own = def && typeof def.layerLabel === "function" ? def.layerLabel(node.value) : "";
    const label = def?.label;
    // The words: what the type says of the value in a layer (`layerText`), else how it formats it.
    if (def && typeof def.layerText === "function") return { badge: own || (label ? t(label) : node.type), text: def.layerText(node.value) || "" };
    const text = describe({ type: node.type, read: () => node.value }, { api: host.__desc.api, key: `layer-${node.id}`, label: "" }).property.format();
    return { badge: own || (label ? t(label) : node.type), text };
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
    const target = describe(
      { type: "layer", ...property.params, read: () => property.get(), write: (_api, value) => property.set(value) },
      { api: desc.api, key: desc.key || property.key, label: desc.label }
    );
    core.openLayerAdd(target, anchor, where);
  };

  // The places a node can go, for the shell's guides: over each card, below it as a child and as a
  // sibling; over the list itself when it is empty.
  // `except`: a node (and the nodes under it) that is no place to go -- the one being moved.
  const placesOf = (host, except = "") => {
    const property = host.__desc.property;
    const takes = (depth) => property.typesAt(depth).length > 0;
    const out = [];
    const walk = (nodes, parent, depth) =>
      nodes.forEach((node, index) => {
        if (node.id === except) return;
        const row = host.__body.querySelector(`.mu-layer-node[data-node-id="${CSS.escape(node.id)}"]`);
        if (row && takes(depth + 1) && property.holds(node)) out.push({ el: row, icon: "arrow-return-right", label: t("mu.layer.addChild"), answer: { parent: node.id, index: (node.children || []).length, depth: depth + 1 } });
        if (row && takes(depth)) out.push({ el: row, icon: "arrow-return-left", label: t("mu.layer.addSibling"), answer: { parent, index: index + 1, depth } });
        if (!node.collapsed) walk(node.children || [], node.id, depth + 1);
      });
    const nodes = property.nodes();
    walk(nodes, "", 0);
    if (!nodes.length && takes(0)) out.push({ el: host.__body, icon: "plus-lg", label: t("mu.layer.addHere"), answer: { parent: "", index: 0, depth: 0 } });
    return out;
  };

  // A strip a carried node is dropped on: shown only while one is carried.
  const strip = (host, where) => {
    const one = make("div", "mu-layer-drop");
    one.addEventListener("dragover", (event) => {
      if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      one.classList.add("is-over");
    });
    one.addEventListener("dragleave", () => one.classList.remove("is-over"));
    one.addEventListener("drop", (event) => {
      const id = event.dataTransfer.getData(DRAG_TYPE);
      one.classList.remove("is-over");
      if (!id) return;
      event.preventDefault();
      event.stopPropagation();
      host.__desc.property.move(id, where);
      core.refreshItems();
    });
    return one;
  };

  // The address of the layer itself: the one it is given, else its property's.
  const portOf = (desc) => {
    const item = desc.property.item;
    return desc.params.port || (item ? { item: item.id, key: desc.property.key } : null);
  };

  function draw(host) {
    const desc = host.__desc;
    const property = desc.property;
    const nodes = property.nodes();
    const selected = selectedOf(host);

    const list = (parent, items, depth) => {
      const box = make("div", "mu-layer-list");
      items.forEach((node, index) => {
        box.append(strip(host, { parent, index, depth }), nodeCard(node, depth));
        // The nodes under it: a branch of the tree under the card, set in (not inside the card), and last
        // in it the card that folds it -- alone in the branch while it is folded.
        const kids = node.children || [];
        if (kids.length) {
          const branch = node.collapsed ? make("div", "mu-layer-list") : list(node.id, kids, depth + 1);
          branch.classList.add("mu-layer-branch");
          branch.append(foldCard(node));
          box.append(branch);
        }
      });
      box.append(strip(host, { parent, index: items.length, depth }));
      return box;
    };

    const nodeCard = (node, depth) => {
      // The shell's side-headed card; its grip moves the node within the layer.
      const { card: one, grip, body } = card.buildSide("mu-layer-node");
      one.classList.toggle("is-active", node.id === selected);
      one.dataset.nodeId = node.id;
      // Moved within the layer by the strips; and, as the shell's port into the node (the layer's address
      // and the node's id), carried anywhere that takes the node's value.
      grip.addEventListener("dragstart", (event) => {
        event.dataTransfer.setData(DRAG_TYPE, node.id);
        host.classList.add("is-dragging");
      });
      grip.addEventListener("dragend", () => host.classList.remove("is-dragging"));
      const base = portOf(host.__desc);
      core.attachPort(one, grip, base ? { ...base, path: [...(base.path || []), node.id] } : null);
      grip.title = t("mu.layer.drag");
      body.append(rowOf(host, node));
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
      const { card: one, grip, body } = card.buildSide("mu-layer-foldcard");
      grip.hidden = true;
      one.title = t(node.collapsed ? "mu.action.unfoldList" : "mu.action.foldList");
      const row = make("div", "mu-layer-row");
      row.append(
        make("i", `bi bi-${node.collapsed ? "arrow-bar-down" : "arrow-bar-up"}`, { ariaHidden: "true" }),
        make("span", "mu-layer-text mu-inforow-text", { textContent: t("mu.layer.count", { n: kids.length, type: what }) })
      );
      body.append(row);
      one.addEventListener("click", (event) => {
        event.stopPropagation();
        property.toggle(node.id);
        core.refreshItems();
      });
      return one;
    };

    host.__body.replaceChildren(list("", nodes, 0));
    // Nothing in it: the shell's empty-list line.
    if (!nodes.length) host.__body.append(Object.assign(core.emptyGuide(), { hidden: false }));
    const active = host.__body.querySelector(".mu-layer-node.is-active");
    if (active && host.__shown !== selected) active.scrollIntoView({ block: "nearest" });
    host.__shown = selected;
    drawBar(host);
  }

  // The card's bar, two rows. The first is the whole layer's: add (which asks for a place) and the tools it
  // is handed. The second is the picked node's, while one is picked: the node as a side card -- its grip
  // carries `selectedPort`, the picked node as the item says it (another item can take it or link to it) --
  // and copy, cut (each asks where it goes) and delete.
  function drawBar(host) {
    const desc = host.__desc;
    const p = desc.params;
    const property = desc.property;
    const fixed = Boolean(desc.readonly);
    const button = (spec) =>
      card.button({ icon: spec.icon, title: spec.title || "", badge: spec.badge || "", disabled: Boolean(spec.disabled), className: spec.active ? "is-active" : "", run: spec.run || null });
    const ask = (except, then) => core.pickPlace(placesOf(host, except)).then((where) => where && then(where));

    const first = card.barRow(host, "tools");
    const tools = make("span", "mu-layer-tools");
    tools.append(
      button({ icon: "plus-lg", title: t("mu.layer.add"), disabled: fixed, run: (anchor) => ask("", (where) => place(host, where, anchor)) }),
      ...(Array.isArray(p.tools) ? p.tools.filter(Boolean).map(button) : [])
    );
    first.replaceChildren(tools);

    const second = card.barRow(host, "picked");
    const id = selectedOf(host);
    const found = id ? property.find(id) : null;
    second.hidden = !found;
    if (!found) return second.replaceChildren();
    const side = card.buildSide("mu-layer-picked");
    core.attachPort(side.card, side.grip, p.selectedPort || null);
    side.body.append(rowOf(host, found.node));
    const acts = make("span", "mu-layer-tools");
    acts.append(
      button({ icon: "files", title: t("mu.layer.copy"), disabled: fixed, run: () => ask("", (where) => { property.copy(id, where); core.refreshItems(); }) }),
      button({ icon: "scissors", title: t("mu.layer.cut"), disabled: fixed, run: () => ask(id, (where) => { property.move(id, where); core.refreshItems(); }) }),
      button({
        icon: "trash",
        title: t("mu.layer.delete"),
        disabled: fixed,
        run: () => {
          property.remove(id);
          if (p.select) p.select({ value: "" });
          else if (p.onSelect) p.onSelect("");
          else host.__picked = "";
          core.refreshItems();
        },
      })
    );
    second.replaceChildren(side.card, acts);
  }

  const hooks = {
    // Named in its header only as an entry of a list.
    cardName: (desc) => desc.head || "",
    render(desc) {
      const host = card.frame("mu-layer");
      const parts = card.buildHead("mu-layer");
      host.__parts = parts;
      host.__body = make("div", "mu-layer-content");
      host.append(parts.head, host.__body);
      host.__desc = desc;
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      card.syncHead(host, host.__parts, { port: portOf(desc), name: desc.head || "" });
      core.fitCardHead(host.__parts.head);
      // Drawn again only when what it shows has changed: drawing over a drag would end it.
      const sign = JSON.stringify([desc.property.get(), selectedOf(host), (desc.params.tools || []).map((one) => one && [one.icon, one.disabled, one.active, one.title])]);
      if (host.__sign === sign) return;
      host.__sign = sign;
      draw(host);
    },
  };
  return hooks;
}

export const controls = { layer };

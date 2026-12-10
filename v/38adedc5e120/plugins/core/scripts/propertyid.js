/* propertyid: a property ID (docs/property-id-proposal.md) -- a property and a place in it -- as what it points at.
 *
 * Picked, it is a side card that says what it points at (the item, the property, where in it; a layer's node as the
 * layer shows it) and a button that lets it go; pressed, it is picked again. Not picked, it is the dashed "Select"
 * button. Picking covers the ports of the items connected to the holder with the shell's guides (api.apps.pick),
 * the one pressed is the answer. `within` ({item, key, itemType}) keeps it to one property and the places in it (a
 * chain block's layer); `nodes` are that layer's nodes, listed where none is on screen; `root` lets the property
 * itself be picked (the layer, to add at its top); `fixed` lets a read-only (provided) node be picked; `variables`
 * lets a port that holds a property ID be picked too (a Variable Group's variable: whoever reads the ID follows it
 * one step further, to what that variable points at then); `inputs` picks an input of a connected app as its form
 * shows it, or a port of one (a chain's set block: a workflow's setting is an input and no port); `lists` keeps it
 * to lists -- a list property or element, or a variable that holds a list (a chain's list add). Read-only, it only
 * says what it points at. */

import { kindName as nameOfKind } from "./types.js";

function propertyid({ core, card, describe }) {
  const { t } = core;
  const make = (tag, className, props) => Object.assign(document.createElement(tag), { className, ...props });
  const walk = (nodes, depth, out, inFixed = false) => {
    for (const node of Array.isArray(nodes) ? nodes : []) {
      out.push({ node, depth, inFixed });
      walk(node.children, depth + 1, out, inFixed || Boolean(node.provided));
    }
    return out;
  };
  const find = (nodes, id) => walk(nodes, 0, []).find(({ node }) => node.id === id)?.node || null;
  // A node said as its layer says it: its type's badge and its words.
  const nodeWords = (api, node) => {
    const def = core.presetTypeDef?.(node.type);
    if (!def) return { badge: node.type, text: "—" };
    const badge = (typeof def.layerLabel === "function" && def.layerLabel(node.value)) || (def.label ? t(def.label) : node.type);
    if (typeof def.layerText === "function") return { badge, text: def.layerText(node.value) || "" };
    return { badge, text: describe({ type: node.type, read: () => node.value }, { api, key: `propertyid-${node.id}`, label: "" }).property.format() };
  };
  const pathOf = (value) => (value && Array.isArray(value.path) ? value.path : []);
  // Whether a port holds a list: a list's kind, or a variable (a named value) of one.
  const isList = (api, answer) => {
    if (String(answer.kind || "").startsWith("list:")) return true;
    let held;
    try {
      held = api && api.apps && api.apps.read ? api.apps.read(answer) : undefined;
    } catch (error) {
      held = undefined;
    }
    return Boolean(held && typeof held === "object" && !Array.isArray(held) && String(held.kind || "").startsWith("list:"));
  };
  // What may be picked, of what the connected items show.
  const allowed = (p, api) => {
    const within = p.within && typeof p.within.item === "string" ? p.within : null;
    const ids = within && Array.isArray(p.nodes) ? new Set(walk(p.nodes, 0, []).filter(({ node, inFixed }) => !node.provided || (p.fixed && !inFixed)).map(({ node }) => node.id)) : null;
    return (answer) => {
      // A place that only shows a value from elsewhere (`portvalue`: a Preview's input, a Variable Group's picked
      // variable) is never one: what it shows changes with what is picked or carried there.
      if (answer.type === "portvalue") return false;
      // A variable that holds a property ID (`variables`): what it points at when it is read (a chain's run) -- with
      // `lists`, one whose kind says it points at a list, or says nothing of what it points at.
      if (p.variables && answer.holds !== undefined) {
        if (!p.lists) return true;
        let held;
        try {
          held = api && api.apps && api.apps.read ? api.apps.read(answer) : undefined;
        } catch (error) {
          held = undefined;
        }
        const kind = held && typeof held === "object" && !Array.isArray(held) && typeof held.kind === "string" ? held.kind : String(answer.kind || "");
        return !kind.startsWith("propertyid:") || kind.startsWith("propertyid:list:");
      }
      if (p.lists && !isList(api, answer)) return false;
      if (!within) return true;
      if (answer.item !== within.item || answer.key !== within.key) return false;
      const path = pathOf(answer);
      if (!path.length) return Boolean(p.root);
      return !ids || ids.has(String(path[path.length - 1]));
    };
  };
  const answerOf = (found, within, api) => ({
    item: found.item,
    key: found.key,
    path: pathOf(found),
    ...(found.itemType || (within && within.itemType) ? { itemType: found.itemType || within.itemType } : {}),
    // The kind of the value there now, to say its type where it cannot be followed.
    ...(api && kindAt(api, { item: found.item, key: found.key, path: pathOf(found) }, found) ? { kind: kindAt(api, { item: found.item, key: found.key, path: pathOf(found) }, found) } : {}),
  });
  const choose = async (host, anchor) => {
    const desc = host.__desc;
    const p = desc.params;
    const within = p.within && typeof p.within.item === "string" ? p.within : null;
    // `inputs`: an input of a connected app, as its form shows it (a workflow's setting is one, and no port), or a
    // port of one (a place inside an input: a prompt's weight in a list of prompts).
    if (p.inputs) {
      const input = await desc.api.apps.pick("property", allowed(p, desc.api));
      if (input) desc.property.set(Array.isArray(input.path) ? answerOf(input, null, desc.api) : { item: input.item, key: input.key, path: [] });
      return;
    }
    const accept = allowed(p, desc.api);
    const found = await desc.api.apps.pick("port", accept);
    if (found) {
      desc.property.set(answerOf(found, within, desc.api));
      return;
    }
    if (found === null || !within || !Array.isArray(p.nodes)) return;
    // Nothing on screen to point at: the layer's nodes in a list.
    const at = (path) => ({ item: within.item, key: within.key, path, ...(within.itemType ? { itemType: within.itemType } : {}) });
    const rows = walk(p.nodes, 0, [])
      .filter(({ node }) => accept({ item: within.item, key: within.key, path: [node.id] }))
      .map(({ node, depth }) => {
        const words = nodeWords(desc.api, node);
        return { icon: depth ? "arrow-return-right" : "layers", label: `${"　".repeat(depth)}${words.badge} ${words.text}`.trim(), run: () => desc.property.set(at([node.id])) };
      });
    core.openMenu(anchor, [...(p.root ? [{ icon: "layers", label: t("mu.block.rootLayer"), run: () => desc.property.set(at([])) }] : []), ...rows]);
  };
  const inputOf = (api, value) => {
    try {
      const surface = api && api.apps && api.apps.surface ? api.apps.surface(value.item) : null;
      const found = surface ? surface.inputs.find((one) => one.key === value.key) : null;
      const entry = found && api.items && api.items.get ? api.items.get(value.item) : null;
      return found ? { badge: (entry && entry.label) || value.item, text: found.label || value.key } : null;
    } catch (error) {
      return null;
    }
  };
  // The name of a kind of value (the property ID type's own: "list:x" a list of x's).
  const kindName = (kind) => nameOfKind(core, kind);
  // The kind of the value at a place: a variable's (a named value) what it holds, else the place's own.
  const kindAt = (api, address, found) => {
    let held;
    try {
      held = api && api.apps && api.apps.read ? api.apps.read(address) : undefined;
    } catch (error) {
      held = undefined;
    }
    if (held && typeof held === "object" && !Array.isArray(held) && typeof held.kind === "string" && "name" in held) return held.kind;
    return found && typeof found.kind === "string" ? found.kind : "";
  };
  // The name of the type of the value it points at: a variable (a named value) by what it holds, a type that holds
  // whatever it is given by the kind it holds now, else the type's own. "" where it cannot be said.
  const typeNameOf = (api, value, found, deeper = true) => {
    // Where it cannot be followed (not connected, nothing there now): the kind it was made with.
    if (!found) return kindName(value && value.kind);
    const VT = core.VALUE_TYPES || {};
    const kind = kindAt(api, value, found);
    // A variable that holds a property ID (a layer add's output): the type of what that points at, one step on.
    if (deeper && found.holds) {
      let next = null;
      try {
        next = api.apps.port(found.holds);
      } catch (error) {
        next = null;
      }
      const inner = typeNameOf(api, found.holds, next, false);
      if (inner) return inner;
    }
    const def = VT[found.type];
    if (kind && kind !== found.kind) return kindName(kind);
    if (def && !def.portKindOf && found.type !== "list") return def.label ? t(def.label) : "";
    return kindName(kind) || (def && def.label ? t(def.label) : "");
  };
  // What it points at, in words: a node of `nodes` as the layer says it, the property itself (with `within`) as
  // the layer, else what the connected item calls it.
  const wordsOf = (desc, value) => {
    const p = desc.params;
    const path = pathOf(value);
    const inside = p.within && value.item === p.within.item && value.key === p.within.key;
    if (inside && !path.length && p.root) return { badge: t("mu.block.rootLayer"), text: "" };
    const node = inside && path.length && Array.isArray(p.nodes) ? find(p.nodes, String(path[path.length - 1])) : null;
    if (node) return nodeWords(desc.api, node);
    const found = desc.api && desc.api.apps && desc.api.apps.port ? desc.api.apps.port(value) : null;
    // An input of an app that is no port (a workflow's setting): the app's name and what its form calls it.
    const input = !found && p.inputs && !path.length ? inputOf(desc.api, value) : null;
    if (input) return input;
    if (!found) return { badge: t("mu.vtype.propertyid"), text: t("mu.value.dash"), lost: true };
    const [badge, ...rest] = String(found.label || "").split(" · ");
    return { badge, text: rest.join(" · "), type: typeNameOf(desc.api, value, found) };
  };
  const draw = (host) => {
    const desc = host.__desc;
    const value = desc.property.get();
    const readonly = Boolean(desc.readonly);
    if (!value || !value.item) {
      host.replaceChildren(
        readonly
          ? make("span", "mu-layer-text mu-inforow-text", { textContent: t("mu.value.dash") })
          : card.button({ add: true, icon: "cursor", label: t("mu.propertyid.pick"), className: "mu-nodecard-add mu-propertypick", run: (anchor) => choose(host, anchor) })
      );
      return;
    }
    const words = wordsOf(desc, value);
    const side = card.buildSide("mu-layer-node mu-layernode");
    const row = make("div", "mu-layer-row");
    row.append(make("span", "mu-layer-badge", { textContent: words.badge }), make("span", "mu-layer-text mu-inforow-text", { textContent: words.text || "" }));
    // The type of the value there (a list of pictures, a text), last.
    if (words.type) row.append(make("span", "mu-layer-badge mu-propertyid-type", { textContent: words.type }));
    side.body.append(row);
    if (readonly) {
      host.replaceChildren(side.card);
      return;
    }
    side.card.title = t("mu.propertyid.pick");
    side.card.addEventListener("click", (event) => {
      event.stopPropagation();
      choose(host, side.card);
    });
    host.replaceChildren(side.card, card.button({ verb: "release", title: t("mu.block.unpick"), run: () => desc.property.set(null) }));
  };
  return {
    render(desc) {
      const host = make("div", "mu-layernode-host");
      host.__desc = desc;
      draw(host);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      const value = desc.property.get();
      const found = value && desc.api && desc.api.apps && desc.api.apps.port ? desc.api.apps.port(value) : null;
      const sign = JSON.stringify([value, found && found.label, found && typeNameOf(desc.api, value, found), desc.params.nodes, desc.params.within, Boolean(desc.readonly)]);
      if (host.__sign === sign) return;
      host.__sign = sign;
      draw(host);
    },
  };
}

export const controls = { propertyid };

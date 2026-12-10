/* A list said as badges, in a card: two controls, one to read it and one to edit it.
 *
 * `badgeview` is the preview: the badges as `badges` draws them, each one that has an explanation opening it
 * on a press. `badgecard` is the editor: every badge has a grip -- dragged onto another badge of the list it is
 * put there (the list's move), dragged anywhere else it is carried as what it says (a tag as its words), and
 * what is dropped on it (text) becomes what it says -- a remove button, and its words open its explanation on a
 * press; after the last badge, of a badge's size, the add button opens the presets (and what the type suggests
 * for what is searched) to add from. A list the editor cannot write (read only, or following another) is shown
 * as the preview.
 *
 * Folded, either card still shows one line of its badges: as many from the start as fit, and an ellipsis when
 * any are left out. */
import { describeSpec, document, presentPort, t } from "./deps.js";
import { NODES } from "./view.js";
import { diffChildren, explainerOf, openExplanation, withVerb } from "./parts.js";
import { openValuePicker } from "./pickers.js";
import { attachPort } from "./portdrag.js";

let fresh = 0;

// An element of the list at the address of the list (its last step the element's identity).
const elementAt = (base, id) => (base && id ? { ...base, path: [...(base.path || []), String(id)] } : null);

// Elements taken from somewhere else (a preset) get identities of their own, so that two of the same
// preset added twice are still two elements.
const renewed = (one) => (one && typeof one === "object" && "id" in one ? { ...one, id: `${one.id}~${Date.now().toString(36)}${(fresh++).toString(36)}` } : one);

function iconButton(icon, title) {
  const button = Object.assign(document.createElement("button"), { type: "button", className: "mu-icon-button", title });
  button.append(Object.assign(document.createElement("i"), { className: `bi bi-${icon}` }));
  return button;
}

// A badge being edited: its grip (the shell's small icon button) and its words. `attr`: the words are drawn from the
// element's data-label (no text node: what lies over a text card's text must not add characters to it).
export function badgeChip({ attr = false } = {}) {
  const chip = Object.assign(document.createElement("span"), { className: "mu-badge mu-badge-edit" });
  const grip = iconButton("grip-vertical", t("mu.port.grip"));
  grip.classList.add("mu-port-grip");
  const said = Object.assign(document.createElement("span"), { className: `mu-badge-text${attr ? " is-attr" : ""}` });
  chip.append(grip, said);
  return { chip, grip, said };
}

// The card both controls draw: the badges (being edited or read) in a list card, its grip carrying the list.
function drawCard(host, desc, edit) {
  host.__desc = desc;
  if (!desc.renderNodes) return;
  const p = desc.params;
  const item = desc.property.item;
  const port = p.port || (item ? { item: item.id, key: desc.property.key } : null);
  const fixed = Boolean(desc.readonly) || Boolean(port && presentPort(port).linked);
  const editing = edit && !fixed;
  const where = desc.place || `${item ? item.id : ""}:${desc.key}`;
  const each = desc.property.params.each;
  const items = () => host.__desc.property.items();
  const write = (next) => host.__onChange(next);
  // Adding is choosing: the presets of the list (each one's elements added at the end) and what the type
  // suggests for what is searched (a tag from the tag dictionary).
  const add = editing
    ? {
        // The verb "add"; what it adds is its title.
        verb: "add",
        title: t(desc.property.addLabel?.() || "mu.action.addRow"),
        run: (anchor) =>
          openValuePicker(
            describeSpec(
              { type: "list", each, control: "preset", inner: "none", read: () => [], write: (_api, value) => write([...items(), ...(Array.isArray(value) ? value : []).map(renewed)]) },
              { api: desc.api, key: `add-${where}`, label: desc.label }
            ),
            anchor,
            { once: true }
          ),
      }
    : null;
  const badges = (key, extra = {}) =>
    NODES.control(key, {
      desc: describeSpec({ type: "list", each, control: "badges", bare: true, readonly: true, read: items, ...extra }, { api: desc.api, key: `${desc.key}-${key}`, label: desc.label }),
    });
  const body = editing
    ? NODES.control("chips", {
        desc: describeSpec(
          {
            type: "list",
            each,
            control: "badgechips",
            base: port,
            read: items,
            add,
            remove: (id) => write(items().filter((one, index) => String(one?.id ?? index) !== String(id))),
          },
          { api: desc.api, key: `${desc.key}-chips`, label: desc.label }
        ),
      })
    : badges("badges");
  const presets = p.load && !fixed
    ? (anchor) =>
        openValuePicker(
          describeSpec({ type: "list", each, control: "preset", inner: "none", read: items, write: (_api, value) => write(value) }, { api: desc.api, key: `preset-${where}`, label: desc.label }),
          anchor
        )
    : null;
  // In a card someone else makes (`inCard`: an output card, the Preview's), which names the list, is its port
  // and offers its presets and fold: the badges only.
  if (p.inCard) {
    desc.renderNodes(host, items().length || add ? [body] : []);
    return;
  }
  desc.renderNodes(host, [
    // No badges and nothing to add, no body: the card says it is empty (in `empty`'s words or the shell's) as
    // any list card does. Folded, its first badges still show on one line (`peek`).
    NODES.listCard("list", items().length || add ? [body] : [], {
      port,
      peek: items().length ? [badges("peek", { line: true })] : [],
      ...(presets ? { presets } : {}),
      empty: p.empty || "",
    }),
  ]);
}

// What both take: `port`: what the card's grip carries (the list's own property, else); `empty`: what an empty
// list says; `load`: the header's presets button loads a saved list into it; `inCard`: drawn as the body of a
// card someone else makes, the badges with no card of their own.
const CARD_PARAMS = { port: { type: "data" }, empty: { type: "string" }, load: { type: "boolean" }, inCard: { type: "boolean" } };

function cardControl(label, why, edit) {
  return {
    label,
    writes: edit,
    why,
    needs: edit ? ["items", "set"] : ["items"],
    nestedNodes: true,
    params: CARD_PARAMS,
    render(desc, onChange) {
      const host = document.createElement("div");
      host.className = "mu-badgecard-host";
      host.__onChange = onChange;
      return host;
    },
    update(host, desc) {
      drawCard(host, desc, edit);
    },
  };
}

export const BADGE_CARD = {
  badgecard: cardControl("mu.control.badgecard", "a list as badges in a card, edited: grips, order, remove, add from presets, explanations", true),
  badgeview: cardControl("mu.control.badgeview", "a list as badges in a card, to read: explanations on a press, presets to load", false),

  // The badges of a list being edited (badgecard's body): each with a grip that carries the element
  // (`base` is the list's address) and a button that takes it out (`remove(id)`).
  badgechips: {
    label: "mu.control.badgechips",
    writes: true,
    why: "the badges of a list being edited: a grip on each, and a remove button",
    needs: ["items"],
    // `add` ({ label, run(anchor) }): the list's add button, after the last badge and of a badge's size.
    params: { base: { type: "data" }, remove: { type: "function" }, add: { type: "data" } },
    render(desc) {
      const list = document.createElement("div");
      list.className = "mu-badges is-editing";
      BADGE_CARD.badgechips.update(list, desc);
      return list;
    },
    update(list, desc) {
      list.__desc = desc;
      const items = desc.property.items();
      const entries = items.map((one, index) => ({ id: String(one?.id ?? index), index }));
      diffChildren(list, entries, (entry) => entry.id, {
        create: () => {
          const { chip, grip, said } = badgeChip();
          const remove = iconButton("x", t("mu.action.removeBadge"));
          remove.classList.add("mu-badge-remove");
          remove.addEventListener("click", (event) => {
            event.stopPropagation();
            const now = list.__desc;
            if (now.params.remove) now.params.remove(chip.dataset.nodeKey);
          });
          // Its words open what explains it (the tag dictionary's, for a tag), as a read badge does.
          said.addEventListener("click", (event) => {
            const now = list.__desc;
            const explain = explainerOf(now);
            const index = now.property.items().findIndex((one, at) => String(one?.id ?? at) === chip.dataset.nodeKey);
            const found = explain && index >= 0 ? explain(now.property.items()[index]) : null;
            if (!found) return;
            event.stopPropagation();
            openExplanation(said, said.textContent, found);
          });
          chip.append(remove);
          chip.__grip = grip;
          chip.__said = said;
          return chip;
        },
        update: (chip, entry) => {
          const text = desc.property.element(entry.index).format();
          if (chip.__said.textContent !== text) chip.__said.textContent = text;
          chip.title = text;
          const explain = explainerOf(desc);
          chip.__said.classList.toggle("is-explained", Boolean(explain && explain(items[entry.index])));
          attachPort(chip, chip.__grip, elementAt(desc.params.base, items[entry.index]?.id));
        },
      });
      let more = list.__add;
      if (!more) {
        more = Object.assign(document.createElement("button"), { type: "button", className: "mu-badge mu-badge-edit mu-badge-add" });
        more.append(Object.assign(document.createElement("i"), { className: "bi bi-plus-lg", ariaHidden: "true" }), Object.assign(document.createElement("span"), { className: "mu-badge-text" }));
        more.addEventListener("click", (event) => {
          event.stopPropagation();
          list.__desc.params.add?.run(more);
        });
        // The button in a box of its own, the list card's add place (data-add-zone): a tag carried there is
        // offered "add" over it, as over any list's add button (a button cannot hold the guide).
        const zone = Object.assign(document.createElement("span"), { className: "mu-badge-addzone" });
        zone.dataset.addZone = "";
        zone.append(more);
        list.__add = more;
        list.__addZone = zone;
      }
      const add = desc.params.add && withVerb(desc.params.add);
      if (add) {
        if (more.lastElementChild.textContent !== add.label) more.lastElementChild.textContent = add.label;
        more.title = add.title || add.label;
        list.append(list.__addZone);
      } else list.__addZone.remove();
    },
  },
};

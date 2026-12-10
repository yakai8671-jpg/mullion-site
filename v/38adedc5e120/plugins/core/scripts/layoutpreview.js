/* A layout as a small picture: its panes (an icon over a name) and its bays.
 * Moved from shell/controls (BUILT_IN); docs/core-controls-inventory.md.
 *
 * `tree` is the layout with every window already named:
 *   { dir, ratio, children: [a, b] }  or  { label, icon, collapsed, missing, links }
 * A pane's `links` ([{ text, missing }], "Preview · Input ← Image Generation ·
 * Output pictures"): which window follows which, said in a note when the pane
 * is clicked. A minimised pane's name is said while the pointer is on its icon.
 * `bare`: only the panes -- no header, frame or ground of its own, for
 * a card that is already all of that. */
function layoutpreview({ core, card }) {
  const { ICONS, t, look, paintCardTools, openInfo, closeInfo } = core;
  const hooks = {
    // Draws as a card, and has no header to put a name in (see unnamedCardsIn).
    cardName: () => "",
    render(desc) {
      const el = card.frame("mu-layoutcard");
      // The shell's header (what the layout is, as its name) and, under it, the card's bar with its buttons.
      const parts = card.buildHead("mu-layoutcard", { grip: false });
      const body = Object.assign(document.createElement("div"), { className: "mu-layoutcard-body" });
      el.append(parts.head, body);
      el.__parts = parts;
      el.__tools = card.barRow(el, "actions");
      update(el, desc);
      return el;
    },
    update(el, desc) {
      const p = desc.params;
      const body = el.querySelector(":scope > .mu-layoutcard-body");
      const actions = p.actions || [];
      el.classList.toggle("is-bare", Boolean(p.bare));
      card.syncHead(el, el.__parts, { name: p.note || "" });
      paintCardTools(el.__tools, actions.map((one) => ({ key: one.key || one.verb, verb: one.verb, title: one.title, disabled: one.disabled, run: one.run })), false);
      card.bar(el).hidden = !actions.length;

      // Rebuilt: a small tree, and nothing in it is typed into.
      //
      // Whether everything under a node is minimised -- the shell's own
      // rule: a split of two bars is sized as a bar, not given a share.
      const shut = (node) => (node.children ? node.children.every(shut) : Boolean(node.collapsed));
      const draw = (node, bar = "") => {
        if (node.children) {
          const box = document.createElement("div");
          box.className = `mu-layoutcard-split is-${node.dir === "col" ? "col" : "row"}`;
          const [a, b] = node.children;
          const ratio = Number(node.ratio) > 0 && Number(node.ratio) < 1 ? Number(node.ratio) : 0.5;
          // A minimised window is a bar, the way the shell draws one: as
          // thin as a title bar across the seam, lying along it -- upright
          // in a row, flat in a column -- and the other side takes the rest.
          // A split that is itself one bar (all of it minimised, lying as
          // `bar`) hands its way down: its bars lie the same way and share
          // its length, as the shell's do (two bars one above the other,
          // beside an open window, are two upright halves).
          const along = bar || (node.dir === "col" ? "is-bar-h" : "is-bar-v");
          const closed = [shut(a), shut(b)];
          const either = closed[0] !== closed[1];
          const [first, second] = [a, b].map((child, index) => {
            const part = draw(child, closed[index] ? along : "");
            // Beside a bar, the other side is everything that is left --
            // its ratio was a share of room the bar no longer takes. Two
            // bars side by side are each as thin as a bar, unless they
            // share one bar's length.
            const share = `${index ? 1 - ratio : ratio} 1 0`;
            look.set(part, { flex: bar ? share : closed[index] ? "0 0 auto" : either ? "1 1 0" : share });
            return part;
          });
          box.append(first, second);
          return box;
        }
        const pane = document.createElement("div");
        // An icon over its name -- or beside it, where the pane is too low
        // for two lines (a container query on the pane, see the CSS).
        const face = (icon, label, className = "mu-layoutcard-face") => {
          const el = Object.assign(document.createElement("div"), { className });
          el.append(
            Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[icon] || icon}` }),
            Object.assign(document.createElement("span"), { textContent: label })
          );
          return el;
        };
        // A bay: a pane like any other -- its icon and name -- with, under
        // them, the windows its sashes hold in a frame of their own, one
        // to a line: one shows at a time, so they are not drawn side by
        // side, which would read as a group.
        if (node.bay) {
          pane.className = `mu-layoutcard-pane mu-layoutcard-bay${node.collapsed ? ` is-collapsed ${bar || "is-bar-h"}` : ""}`;
          pane.title = node.bay.label;
          const inside = Object.assign(document.createElement("div"), { className: "mu-layoutcard-bay-items" });
          for (const one of node.bay.items || []) {
            const line = face(one.icon, one.label, `mu-layoutcard-bay-item${one.missing ? " is-missing" : ""}`);
            inside.append(line);
          }
          pane.append(face(ICONS.bay || "window-stack", node.bay.label), inside);
          inside.hidden = !inside.children.length;
          return pane;
        }
        pane.className = `mu-layoutcard-pane${node.missing ? " is-missing" : ""}${
          node.collapsed ? ` is-collapsed ${bar || "is-bar-h"}` : ""
        }`;
        const shown = face(node.icon, node.label);
        pane.append(shown);
        // Which window follows which, in a note under the pane clicked.
        if (Array.isArray(node.links)) {
          pane.classList.add("has-links");
          pane.addEventListener("click", (event) => {
            event.stopPropagation();
            const lines = node.links.length
              ? node.links.map((one) => ({ icon: ICONS.link || "link-45deg", text: one.text, missing: one.missing }))
              : [{ icon: ICONS.link || "link-45deg", text: t("mu.value.none") }];
            openInfo(pane, { title: p.linksTitle ? `${node.label} · ${p.linksTitle}` : node.label, lines });
          });
        } else pane.title = node.collapsed ? t("mu.value.paneCollapsed", { name: node.label }) : node.label;
        // A minimised pane shows its icon alone: its name while the pointer is on it.
        if (node.collapsed) {
          const icon = shown.querySelector(":scope > i");
          icon.addEventListener("pointerenter", () => openInfo(icon, { title: node.label }));
          icon.addEventListener("pointerleave", () => closeInfo(icon));
        }
        return pane;
      };
      body.replaceChildren(p.tree ? draw(p.tree) : document.createTextNode(""));
    },
  };
  const update = (...args) => hooks.update(...args);
  return hooks;
}

export const controls = { layoutpreview };

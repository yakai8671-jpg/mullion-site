/* grouppick: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * A groupset, as one chip per group.
 *
 * Chips rather than rows of checkboxes: a group is a word, so a row each
 * spent a screenful on the filter and left the values it filters below
 * the fold. Which groups are being looked at is said in colour -- a chip
 * is either lit or it is not -- so there is no box to read as well.
 *
 * Folded away by default, showing only the groups that are picked. Most
 * of the time the filter is not the question: either nothing is picked,
 * and every group shows anyway, or it was set from the property that
 * opened the screen, and what matters is which few survived. Whether it
 * is open is view state, like a caret, so it lives on the element and is
 * never written to the layout.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let ICONS, diffChildren, t;

function grouppick({ core }) {
  ({ ICONS, diffChildren, t } = core);
  const hooks = {
    render(desc, onChange) {
      const el = document.createElement("div");
      el.className = "mu-grouppick";
      // update() is called with the descriptor and nothing else, so the way
      // to write has to be kept on the element rather than in a closure the
      // next pass will not have.
      el.__onChange = onChange;
      el.__open = false;
      const chips = document.createElement("div");
      chips.className = "mu-group-chips";
      const more = document.createElement("button");
      more.type = "button";
      more.className = "mu-group-more";
      more.append(Object.assign(document.createElement("i"), { className: "bi", "aria-hidden": "true" }));
      more.addEventListener("click", (event) => {
        event.stopPropagation();
        el.__open = !el.__open;
        hooks.update(el, el.__desc);
      });
      el.append(chips, more);
      hooks.update(el, desc);
      return el;
    },
    update(el, desc) {
      // Kept on the element for the same reason as __onChange: the fold
      // button redraws from a later pass than the one that built it.
      el.__desc = desc;
      const offered = desc.property.offered();
      const picked = desc.property.picked();
      const showing = desc.property.showing();
      const narrowed = picked.length > 0;
      el.classList.toggle("is-narrowed", narrowed);
      el.classList.toggle("is-open", el.__open);

      // Nothing to fold while nothing is picked: every group is showing, so
      // hiding them behind a button would hide the only way to pick one.
      // The fold exists for the other case -- a filter set by whatever
      // opened the screen, where what matters is the few that survived.
      const shown = el.__open || !narrowed
        ? offered
        : offered.filter((group) => picked.includes(group.id));
      const [chips, more] = el.children;
      diffChildren(chips, shown, (group) => group.id || "(none)", {
        create: () => {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "mu-group-chip";
          return chip;
        },
        update: (chip, group) => {
          if (chip.textContent !== group.label) chip.textContent = group.label;
          // Lit means "being looked at". With no filter set every group is
          // showing, which is true but says nothing, so nothing is lit.
          chip.classList.toggle("is-on", narrowed && showing.includes(group.id));
          chip.title = t("mu.action.toggleGroup", { id: group.label });
          chip.onclick = (event) => {
            event.stopPropagation();
            // The type works out what the filter becomes; writing it is the
            // control's job, and onChange is the only door -- it is what
            // saves the value and redraws what depends on it.
            el.__onChange(desc.property.toggled(group.id));
          };
        },
      });

      // An icon, not a word: what it does is "show the rest" or "put them
      // away", which a chevron says in the space of one chip.
      more.hidden = !narrowed;
      const label = el.__open
        ? t("mu.action.foldGroups")
        : t("mu.action.showGroups", { n: offered.length - picked.length });
      const icon = `bi bi-${ICONS[el.__open ? "foldUp" : "foldDown"]}`;
      if (more.firstElementChild.className !== icon) more.firstElementChild.className = icon;
      more.title = label;
      more.setAttribute("aria-label", label);
    },
  };
  return hooks;
}

export const controls = { grouppick };

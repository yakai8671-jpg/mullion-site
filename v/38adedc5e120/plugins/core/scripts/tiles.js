/* tiles: one of a set of choices, as icon tiles or as rows of buttons.
 *
 * A choice like `select` or `segments`, only laid out as tiles: the choices
 * are `options` -- [{value, label, icon, title, tint, lit}], fixed or bound to a
 * list the item derives -- and pressing one is choosing it. The chosen one is
 * the control's value when it has one (`{ "bind": property }`), and is lit;
 * what choosing does besides writing it is `change`, an action given
 * { value } (opening what was chosen, say). Without a value, `change` is all
 * it does. Nothing here is carried: a tile is a choice, not a value of its
 * own, so it has no grip. `layout` is "grid" (tiles) or "list" (rows).
 */

let ICONS, diffChildren, look;

function tiles({ core }) {
  ({ ICONS, diffChildren, look } = core);
  // What is chosen now: the bound value, if any.
  const chosen = (desc) => {
    if (desc.property && typeof desc.property.get === "function") return desc.property.get();
    return desc.value;
  };
  const choose = (el, value) => {
    const desc = el.__desc;
    if (typeof desc.params.change === "function") desc.params.change({ value });
    else if (typeof el.__onChange === "function") el.__onChange(value);
  };
  const hooks = {
    render(desc, onChange) {
      const el = document.createElement("div");
      el.className = "mu-gallery mu-tiles";
      el.__onChange = onChange;
      hooks.update(el, desc);
      return el;
    },
    update(el, desc) {
      el.__desc = desc;
      const list = desc.params.layout === "list";
      el.classList.toggle("is-list", list);
      el.classList.toggle("is-grid", !list);
      // Lined up (start, center, end): the tiles take a fixed size, the row its alignment.
      if (["start", "center", "end"].includes(desc.params.align)) el.dataset.align = desc.params.align;
      else delete el.dataset.align;
      const now = chosen(desc);
      // A list of choices kept as { id, value } (a source's, a derived list's) is its values.
      const options = (Array.isArray(desc.params.options) ? desc.params.options : []).map((one) =>
        one && typeof one === "object" && typeof one.id === "string" && Object.hasOwn(one, "value") && Object.keys(one).length === 2 && one.value && typeof one.value === "object" ? one.value : one
      );
      diffChildren(el, options, (one) => String(one.value), {
        create: () => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "mu-tile";
          button.append(
            Object.assign(document.createElement("i"), { className: "bi" }),
            Object.assign(document.createElement("span"), { className: "mu-tile-label" })
          );
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            choose(el, button.__value);
          });
          return button;
        },
        update: (button, one) => {
          button.__value = one.value;
          const icon = `bi bi-${ICONS[one.icon] || one.icon || ICONS.value}`;
          if (button.firstElementChild.className !== icon) button.firstElementChild.className = icon;
          const label = button.lastElementChild;
          const text = String(one.label ?? one.value ?? "");
          if (label.textContent !== text) label.textContent = text;
          button.title = one.title || text;
          const active = now !== undefined && now !== null && now !== "" && String(now) === String(one.value);
          button.classList.toggle("is-active", active);
          button.setAttribute("aria-pressed", String(active));
          button.disabled = Boolean(desc.readonly) && typeof desc.params.change !== "function";
          // A colour of its own, for what has one -- an app wears its theme colour on its tile.
          const tint = typeof one.tint === "string" ? one.tint : "";
          button.classList.toggle("has-tint", Boolean(tint));
          button.classList.toggle("is-lit", Boolean(tint) && Boolean(one.lit));
          if (tint) {
            look.set(button, { "--tile-tint": tint });
          } else {
            look.set(button, { "--tile-tint": null });
          }
        },
      });
    },
  };
  return hooks;
}

export const controls = { tiles };

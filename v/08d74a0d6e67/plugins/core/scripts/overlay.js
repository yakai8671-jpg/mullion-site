/* Overlay -- the items, controls and values on the screen, drawn over it
 * (moved from shell/builtins/overlay.js).
 *
 * A screen of the Developer Tools item, and an app of its own. While a window
 * shows it with "active" on, every item, control and value that is showing is
 * outlined and named where it sits. The layer takes no pointer: everything goes
 * through it. The drawing is view's (shell/view/overlay.js); it lives exactly as
 * long as a window shows this item -- hence a screen, for its unmount.
 */

let CORE = null;
export function initialize({ core }) {
  CORE = core;
}

const mounted = new Map(); // windowId -> the screen of each window showing it

// What the (latest) window showing it says, read from the item itself.
function settings() {
  let screen = null;
  for (const one of mounted.values()) screen = one;
  if (!screen) return null;
  const on = (key) => screen.read(key) !== false;
  return { active: on("active"), items: on("items"), controls: on("controls"), values: on("values"), names: on("names") };
}

// Running while a window shows it with the overlay on; told again at every
// redraw, which is also how a changed switch gets here.
function sync() {
  const shown = settings();
  if (shown && shown.active) CORE.showOverlay(settings, () => mounted.forEach((screen) => screen.ctx.refresh()));
  else CORE.hideOverlay();
}

export const screens = {
  "core.overlay": () => ({
    mount(screen) {
      mounted.set(screen.ctx.windowId, screen);
      sync();
    },
    unmount(screen) {
      mounted.delete(screen.ctx.windowId);
      sync();
    },
    body(screen) {
      sync();
      const { NODES, row, t } = CORE;
      // With the overlay off nothing is counted, and the last numbers would read as if it were.
      const now = CORE.overlayCounts();
      const shown = (kind) => (now ? now[kind] : t("mu.value.dash"));
      return [
        NODES.section("found", t("mu.section.overlayFound"), [
          NODES.props("counts", [
            row("items", t("mu.overlay.items"), shown("items")),
            row("controls", t("mu.overlay.controls"), shown("controls")),
            row("values", t("mu.overlay.values"), shown("values")),
          ]),
        ]),
        // The switches: the item's own properties, as rows (a declared item's are all placed, so not `ownProps`).
        NODES.section("show", t("mu.section.overlayShow"), [
          NODES.props("fields", CORE.itemProperties(screen.item, screen.api).map((desc) => ({ ...desc, rowPort: { item: screen.item.id, key: desc.key } }))),
        ]),
      ];
    },
  }),
};

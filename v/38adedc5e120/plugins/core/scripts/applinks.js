/* App links (type id `applinks`) -- the links an item holds, one by one
 * (moved from shell/builtins/applinks.js).
 *
 * The screen behind the links row of an item's bar: what the item is linked
 * to, which of its properties each link feeds, the way to the linked app, and
 * the way to let it go. Opened along the path of the window asking, with the
 * item it is about in `host`. Everything goes through the item's api: apps:read
 * (links, linkOptions), apps:write (link, unlink), window:write (reveal).
 */

let CORE = null;
export function initialize({ core }) {
  CORE = core;
}

export const screens = {
  "core.applinks": () => ({
    body(screen) {
      const { NODES, row, t } = CORE;
      const { api } = screen;
      const host = String(screen.read("host") || "");
      const links = host ? api.apps.links(host) : [];
      const entry = (one) =>
        NODES.card(
          `link-${one.key}-${one.to}`,
          one.name,
          [NODES.props(`link-rows-${one.key}-${one.to}`, [row("feeds", t("mu.link.feeds"), t(one.feeds))])],
          [
            // An app that is on screen is brought forward.
            { key: "show", verb: "show", title: t("mu.link.show"), run: () => api.window.reveal(one.to) },
          ],
          {
            icon: "link-45deg",
            onDiscard: () => {
              api.apps.unlink(host, one);
              CORE.refreshAll();
            },
          }
        );
      // A window's handle dragged onto the list adds it, as the slot of the host
      // that would take it; with the button there is nothing to pick from, so it says how.
      const add = host && api.apps.linkSlots(host).length
        ? {
            title: t("mu.link.add"),
            // The windows that would be linked wear a guide over their title bars; the one clicked is linked.
            run: () => {
              const fits = (windowId) => api.apps.linkOptions(host, { window: windowId }).length > 0;
              api.apps.pickWindow(fits).then((windowId) => {
                const option = windowId && api.apps.linkOptions(host, { window: windowId })[0];
                if (!option) return;
                api.apps.link(host, { window: windowId }, option.key);
                CORE.refreshAll();
              });
            },
            windows: (dropped) =>
              api.apps.linkOptions(host, dropped).map((option) => ({
                label: t("mu.link.guide", { name: option.name }),
                put: () => {
                  api.apps.link(host, dropped, option.key);
                  CORE.refreshAll();
                },
              })),
          }
        : null;
      return [NODES.section("links", t("mu.link.state"), [NODES.listCard("links", links.map(entry), { icon: "link-45deg", add })])];
    },
  }),
};

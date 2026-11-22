/* Mullion Settings -- the shell-wide profile, edited in place (type id still
 * `settings`). Moved from shell/builtins/settings.js.
 *
 * Its editors are the shell's app settings, whatever registered them, read and
 * written through app:read / app:write: the item holds none of them (they are
 * the profile's), so they are rows the screen makes, not properties of its own.
 * The server is restarted or stopped through app:control.
 */

let CORE = null;
let describe = null;
export function initialize({ core, describe: describeFn }) {
  CORE = core;
  describe = describeFn;
}

export const screens = {
  "core.settings": () => ({
    body(screen) {
      const { NODES, row, t } = CORE;
      const { api, item, ctx } = screen;
      const failed = (err) => ctx.status(err && err.status === 404 ? t("mu.status.serverOld") : String((err && err.message) || err));
      // Each app setting as an editor over the profile.
      const editors = api.app.settings().map((one) =>
        describe(
          { ...one.params, type: one.type, read: () => api.app.get(one.key), write: (_api, value) => api.app.set(one.key, value) },
          { key: `${item.id}-${one.key}`, label: one.label }
        )
      );
      return [
        NODES.section("lists", t("mu.section.lists"), [
          NODES.actions("lists", [
            { key: "profiles", label: t("mu.item.profilelist"), title: t("mu.profile.listTitle"), run: () => api.window.openScreen("profilelist") },
            { key: "profilecreate", label: t("mu.item.profilecreate"), title: t("mu.profile.createTitle"), run: () => api.window.openScreen("profilecreate") },
            { key: "plugins", label: t("mu.item.pluginstatus"), title: t("mu.plugin.listTitle"), run: () => api.window.openScreen("pluginstatus") },
          ]),
        ]),
        NODES.section("process", t("mu.section.process"), [
          NODES.actions("process", [
            {
              key: "restart",
              label: t("mu.action.restart"),
              title: t("mu.action.restartTitle"),
              confirm: { title: t("mu.confirm.restartTitle"), message: t("mu.confirm.restartBody"), okText: t("mu.confirm.restartOk"), danger: true },
              run: async () => {
                ctx.status(t("mu.status.restarting"));
                let was;
                try {
                  was = await api.app.restart();
                } catch (err) {
                  return failed(err);
                }
                if (await api.app.waitBack(was)) CORE.reloadPage();
                else ctx.status(t("mu.status.restartFailed"));
              },
            },
            {
              key: "quit",
              label: t("mu.action.quit"),
              title: t("mu.action.quitTitle"),
              confirm: { title: t("mu.confirm.quitTitle"), message: t("mu.confirm.quitBody"), okText: t("mu.confirm.quitOk"), danger: true },
              run: async () => {
                try {
                  await api.app.quit();
                  ctx.status(t("mu.status.quit"));
                } catch (err) {
                  failed(err);
                }
              },
            },
          ]),
        ]),
        NODES.section("own", t("mu.section.properties"), [NODES.props("editors", editors)]),
        NODES.section("scope", t("mu.section.scope"), [
          NODES.props("scope", [
            row("storedIn", t("mu.field.storedIn"), t("mu.value.storedIn")),
            row("sharedWith", t("mu.field.sharedWith"), t("mu.value.sharedWith")),
            ...api.app.settings().map((one) => row(one.key, t("mu.field.raw", { key: one.key }), one.value)),
          ]),
        ]),
      ];
    },
  }),
};

/* Home Editor (type id `homeeditor`) -- how Mullion Home sets out the apps
 * (moved from shell/builtins/homeeditor.js).
 *
 * Opened from Home's own bar, one step along Home's window. Home's apps are
 * named groups, and this is them as cards inside a card: the list of groups,
 * each group the list of its apps. An app is added to a group by carrying one
 * onto the group's add button (from the App List, or from another group) or by
 * pressing it, which opens the preset picker over every app. An app's card is
 * only its grip, to put it in order within its group or carry it elsewhere, and
 * its close button. "Back to the default" puts Home back as it comes.
 *
 * Everything goes through the item's api: apps:read (list, get, homeGroups,
 * defaultHomeGroups) and apps:write (setHomeGroups).
 */

let CORE = null;
export function initialize({ core }) {
  CORE = core;
}

// Home's groups as they are now: the edited ones, or Home as it comes.
const current = (api) => api.apps.homeGroups() || api.apps.defaultHomeGroups();

// A change to the groups: made to a copy of the current ones and saved. The
// first edit of Home as it comes saves it as groups from then on.
function edit(api, change) {
  const groups = current(api).map((one) => ({ ...one, apps: [...one.apps] }));
  change(groups);
  api.apps.setHomeGroups(groups);
  CORE.refreshAll();
}

function addApp(api, groupId, appId) {
  if (!appId || !api.apps.get(appId)) return false;
  edit(api, (groups) => {
    const group = groups.find((one) => one.id === groupId);
    if (group && !group.apps.includes(appId)) group.apps.push(appId);
  });
  return true;
}

// An app, as a value worth carrying: the app itself, with its id -- what the
// App List's cards carry, so one dropped on the App Editor opens it.
const appValue = (api, id) => {
  const app = api.apps.get(id);
  if (!app) return {};
  const { builtin: _b, overridden: _o, layoutChanged: _l, oneWindow: _w, ...value } = app;
  return value;
};

const entryId = (groupId, appId) => `${groupId}:${appId}`;

export const derived = {
  // The groups, carried and put in order among themselves.
  // (Kept by the list as { id, value }: each group named by its id.)
  "core.homeeditor.groups": {
    read: (api) => current(api).map((one) => ({ id: one.id, value: one })),
    write: (api, value) => {
      const known = new Map(current(api).map((one) => [one.id, one]));
      api.apps.setHomeGroups((Array.isArray(value) ? value : []).map((one) => known.get(one.id) || { ...one.value, id: one.id }));
      CORE.refreshAll();
    },
  },
  // Every app of every group, one entry each; put in order, each group's apps
  // are as the list now has them.
  "core.homeeditor.entries": {
    read: (api) =>
      current(api).flatMap((group) => group.apps.map((app) => ({ id: entryId(group.id, app), value: { id: entryId(group.id, app), group: group.id, app, value: appValue(api, app) } }))),
    write: (api, value) => {
      const list = (Array.isArray(value) ? value : []).map((one) => one.value);
      edit(api, (groups) => {
        for (const group of groups) group.apps = list.filter((one) => one.group === group.id).map((one) => one.app);
      });
    },
  },
};

export const screens = {
  "core.homeeditor": ({ describe }) => ({
    body(screen) {
      const { NODES, t } = CORE;
      const { api, ctx, item } = screen;
      const groups = current(api);
      const edited = Boolean(api.apps.homeGroups());

      const newGroup = async () => {
        const name = String((await ctx.prompt(t("mu.home.groupName"), { title: t("mu.home.newGroup"), value: "" })) || "").trim();
        if (!name) return;
        edit(api, (all) => {
          let n = all.length + 1;
          while (all.some((one) => one.id === `g${n}`)) n += 1;
          all.push({ id: `g${n}`, name, apps: [] });
        });
      };

      const appCard = (group) => (appId) => {
        // A card with its name in its header, laid out as Home's tiles are (the group's `grid`).
        return NODES.card(`app-${group.id}-${appId}`, api.apps.get(appId).name, [], [], {
          port: { item: item.id, key: "editEntries", path: [entryId(group.id, appId)] },
          onDiscard: () =>
            edit(api, (all) => {
              const own = all.find((one) => one.id === group.id);
              if (own) own.apps = own.apps.filter((id) => id !== appId);
            }),
        });
      };

      const groupCard = (group) => {
        const apps = group.apps.filter((id) => api.apps.get(id));
        // The picker writes the app chosen into this group.
        const pick = describe(
          { type: "homeapp", default: "", read: () => "", write: (_api, value) => addApp(api, group.id, String(value || "")) },
          { key: `add-${group.id}`, label: t("mu.home.addApp") }
        );
        // The group's name is a property of its card; its apps a list of their own, laid out as tiles.
        const name = describe(
          {
            type: "string",
            default: "",
            read: () => group.name || "",
            write: (_api, value) => {
              const next = String(value ?? "").trim();
              if (!next || next === group.name) return;
              edit(api, (all) => {
                const own = all.find((one) => one.id === group.id);
                if (own) own.name = next;
              });
            },
          },
          { key: `name-${group.id}`, label: t("mu.home.groupName") }
        );
        const appList = NODES.listCard(`apps-${group.id}`, apps.map(appCard(group)), {
          title: t("mu.home.apps"),
          grid: true,
          add: {
            title: t("mu.home.addApp"),
            run: (button) => CORE.openValuePicker(pick, button),
            accepts: ["app"],
            put: (value) => {
              if (!addApp(api, group.id, value && value.id)) ctx.status(t("mu.home.notAnApp"));
            },
          },
        });
        return NODES.card(`group-${group.id}`, group.name || t("mu.home.unnamed"), [NODES.props(`props-${group.id}`, [name]), appList], [], {
          icon: "folder",
          port: { item: item.id, key: "editGroups", path: [group.id] },
          onDiscard: async () => {
            if (apps.length) {
              const ok = await ctx.confirm(t("mu.home.confirmRemove", { name: group.name }), { title: group.name, danger: true });
              if (!ok) return;
            }
            edit(api, (all) => {
              const at = all.findIndex((one) => one.id === group.id);
              if (at >= 0) all.splice(at, 1);
            });
          },
        });
      };

      // Home edited in place: the bar of its card holds going back to Home as it comes and the mode
      // switch (at its end), as while choosing.
      const reset = {
        verb: "reset",
        key: "reset",
        title: t("mu.home.reset"),
        disabled: !edited,
        run: () => {
          api.apps.setHomeGroups(null);
          CORE.refreshAll();
          ctx.status(t("mu.home.wasReset"));
        },
      };
      const inHome = Object.hasOwn(screen.props, "mode");
      const bar = [
        NODES.control("reset", { control: "toolbuttons", buttons: [reset] }),
        ...(inHome ? [NODES.control("mode", "mode", { control: "segments", labels: "all", align: "end" })] : []),
      ];
      return [
        { kind: "pinned", key: "top", children: [{ kind: "bar", key: "edit", children: bar }] },
        NODES.listCard("groups", groups.map(groupCard), {
          icon: "collection",
          add: { title: t("mu.home.newGroup"), run: newGroup },
        }),
      ];
    },
  }),
};

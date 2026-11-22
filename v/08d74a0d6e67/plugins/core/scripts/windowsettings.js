/* App Settings (type id `windowsettings`; アプリ設定) -- what a window is, and how the
 * thing in it is set up (moved from shell/builtins/windowsettings.js).
 *
 * Opened by the title bar's settings button, one step along that window's path. Three
 * things, top to bottom: the app the window (or group) is a frame of -- its
 * name, icon and colour, and where its windows go, the app's own, so a change
 * here is every frame of it; the settings of what the window shows, per type,
 * kept in the profile; and the window itself -- its facts, the title bar's
 * buttons it wears, and what its item may do.
 *
 * Nothing here is the window's own state, and the shell is reached only through
 * the item's api: frames:read / frames:write (the window by its id), apps:read /
 * apps:write (the app), window:write (back).
 */

let CORE = null;
export function initialize({ core }) {
  CORE = core;
}

// The api of the screen being drawn, for the helpers below (set at each body).
let A = null;
const TYPES = () => CORE.ITEM_TYPES;
const tr = (key, args) => CORE.t(key, args);
const itemOf = (id) => (A && id ? A.frames.item(id) : null);
const labelOf = (id) => (itemOf(id) || {}).label || String(id || "");
const appOf = (id) => (A && id ? A.apps.get(id) : null);
const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

// Each window of a launch layout, named by the item it would show in this
// app -- which is what it will show in a new one too.
function namedLayout(app, spec) {
  const iconOf = (entry) => (TYPES()[entry.type] || {}).icon || "window";
  const named = (one) => {
    const collapsed = Boolean(one && one.collapsed);
    if (one === "self" || (one && one.self === true)) {
      return { label: labelOf(app.id), icon: iconOf(app), collapsed };
    }
    // An old layout's window of something the app owned: it names nothing now.
    if (one && typeof one.owned === "string") {
      return { label: one.owned, icon: "question-square", missing: true, collapsed };
    }
    // A window added by hand: a new one of its type each time.
    if (one && typeof one.add === "string") {
      const def = TYPES()[one.add];
      return def ? { label: tr(def.label), icon: def.icon || "window", collapsed } : { label: one.add, icon: "question-square", missing: true, collapsed };
    }
    // An app inside the app: by its name.
    if (one && typeof one.app === "string") {
      const inner = appOf(one.app);
      return inner ? { label: inner.name, icon: inner.icon || "window", collapsed } : { label: one.app, icon: "question-square", missing: true, collapsed };
    }
    // A bay: its name, and a line per sash -- what the sash holds, its windows' names joined.
    if (isPlainObject(one) && isPlainObject(one.bay)) {
      const lines = (Array.isArray(one.bay.sashes) ? one.bay.sashes : [])
        .map((sash) => (sash ? named(sash) : null))
        .filter(Boolean)
        .map((tree) => {
          const panes = [];
          (function collect(node) {
            if (node.children) node.children.forEach(collect);
            else panes.push(node);
          })(tree);
          return { label: panes.map((pane) => pane.label).join(" · "), icon: panes[0].icon, missing: panes.some((pane) => pane.missing) };
        });
      return { bay: { label: one.bay.name || tr("mu.item.bayslot"), items: lines }, collapsed };
    }
    if (one && Array.isArray(one.children)) {
      const kids = one.children.map(named);
      if (kids.length === 1) return kids[0];
      // A list of more than two is right-leaning, as the shell builds it.
      const fold = (list, dir, ratio) =>
        list.length === 1 ? list[0] : { dir, ratio: list.length === 2 && ratio ? ratio : 1 / list.length, children: [list[0], fold(list.slice(1), dir)] };
      return fold(kids, one.dir === "col" ? "col" : "row", Number(one.ratio) || 0);
    }
    return { label: "?", icon: "question-square", missing: true };
  };
  return named(spec);
}

// A launch layout's links as lines to read: "Preview · Input ← Image
// Generation · Output pictures", each end named by the item it would be in
// this app and its property's label (a source by its own name).
function namedLinks(app, spec) {
  const list = spec && typeof spec === "object" && Array.isArray(spec.links) ? spec.links : [];
  const at = (path) => {
    if (path === "self") return app;
    let entry = app;
    for (const key of path.split(".")) {
      const id = entry ? entry.props[key] : null;
      entry = typeof id === "string" ? itemOf(id) : null;
    }
    return entry;
  };
  // Windows added by type, by tag: named by their type.
  const added = new Map();
  (function walk(node) {
    if (node && typeof node === "object" && typeof node.add === "string" && node.tag) added.set(node.tag, node.add);
    if (node && Array.isArray(node.children)) node.children.forEach(walk);
  })(spec);
  const end = (one) => {
    if (one && typeof one.source === "string") return { text: one.source, missing: false };
    if (one.at.startsWith("+")) {
      const type = added.get(one.at.slice(1));
      const def = type && TYPES()[type];
      if (!def) return { text: `${one.at} · ${one.key}`, missing: true };
      const prop = (def.properties || {})[one.key];
      return { text: `${tr(def.label)} · ${prop ? tr(prop.label) : one.key}`, missing: false };
    }
    const entry = at(one.at);
    if (!entry) return { text: `${one.at} · ${one.key}`, missing: true };
    const spec2 = ((TYPES()[entry.type] || {}).properties || {})[one.key];
    return { text: `${labelOf(entry.id)} · ${spec2 ? tr(spec2.label) : one.key}`, missing: false };
  };
  return list.map((one) => {
    const to = end(one.to);
    const from = end(one.from);
    return { to: to.text, from: from.text, missing: to.missing || from.missing };
  });
}

// One type's settings, as editors that read and write the profile.
function settingRows(describe, item, type) {
  return A.frames.typeSettings(type).map(({ key, spec }) =>
    describe(
      { ...spec, read: () => CORE.typeSettingValue(type, key, spec.default), write: (_api, value) => CORE.setTypeSetting(type, key, value) },
      { key: `${item.id}-${type}-${key}`, label: tr(spec.label) }
    )
  );
}

// The app a frame is, as one card: its name and icon, where its windows go,
// and in its header the app's main act -- save the window as the app is now --
// and its theme colour, an item of its own (so a colour can be a preset).
// A window that is no app: the same card, with a guide where the fields
// would be, and the act that makes one of it.
function appCard(describe, item, frame, app, main, ctx) {
  const { NODES } = CORE;
  const api = A;
  const failed = (error) => ctx.status(String((error && error.message) || error));
  const say = (key, args) => ctx.status(tr(key, args));
  // The window as it stands, as an app value; null when it cannot be one.
  const captured = () => {
    const value = api.apps.capture(frame.id);
    if (!value) say("mu.status.notApp");
    return value;
  };
  if (!app) {
    return NODES.card(
      "app",
      tr("mu.section.app"),
      [],
      [
        {
          key: "create",
          primary: true,
          icon: "plus-lg",
          label: tr("mu.action.createApp"),
          run: () => {
            const value = captured();
            if (value) Promise.resolve(api.apps.add(value)).then(() => say("mu.status.appCreated", { name: value.name })).catch(failed);
          },
        },
      ],
      { empty: tr("mu.value.notApp") }
    );
  }
  const field = (key, spec, label) =>
    describe(
      {
        ...spec,
        read: () => (appOf(app.id) || app)[key],
        write: (_api, value) => {
          try {
            Promise.resolve(api.apps.set(app.id, { [key]: value })).catch(failed);
          } catch (error) {
            failed(error);
          }
        },
      },
      { key: `${item.id}-app-${key}`, label: tr(label) }
    );
  const tools = [
    {
      key: "save",
      primary: true,
      icon: "floppy",
      label: tr("mu.action.saveApp"),
      title: tr("mu.action.saveAppTitle"),
      run: () => {
        const value = captured();
        if (!value) return;
        const now = appOf(app.id) || app;
        if (value.type !== now.type && now.builtin) return say("mu.status.appOtherType");
        try {
          Promise.resolve(api.apps.set(now.id, { ...(value.type !== now.type ? { type: value.type } : {}), layout: value.layout, props: value.props }))
            .then(() => say("mu.status.appSaved"))
            .catch(failed);
        } catch (error) {
          failed(error);
        }
      },
    },
    {
      key: "theme",
      icon: "palette",
      label: tr("mu.item.appTheme"),
      run: () => api.window.openScreen("apptheme", { app: app.id, accent: (appOf(app.id) || app).accent || "" }),
    },
  ];
  // Only core/plugin apps have a provider default to restore. A personal app is a
  // fixed copy, so there is no outside definition to reset it to.
  if (main && app.builtin) {
    tools.push({
      key: "reset-app",
      icon: "arrow-counterclockwise",
      label: tr("mu.action.resetApp"),
      title: tr("mu.action.resetAppTitle"),
      confirm: {
        title: tr("mu.confirm.resetAppTitle", { name: app.name }),
        message: tr("mu.confirm.resetAppBody", { name: app.name }),
        okText: tr("mu.confirm.resetAppOk"),
        danger: true,
      },
      // Back to the defaults, and the app opened again as they have it; the settings are of
      // what was reset, so they close (the window goes back) once it is opened again.
      run: () =>
        api.frames
          .resetApp(app.id, frame.id)
          .then(() => {
            if (api.window.back()) say("mu.status.appReset");
          })
          .catch(failed),
    });
  }
  // A built-in app's name and icon are its type's.
  const rows = app.builtin ? [] : [field("name", { type: "string", default: "" }, "mu.field.appName"), field("icon", { type: "icon", default: "" }, "mu.field.appIcon")];
  const children = [];
  if (frame.type === "group" && main) {
    rows.push(field("autoSave", { type: "boolean", default: true }, "mu.setting.autoSaveLayout"));
    const layout = app.layout;
    children.push(
      NODES.props("app-fields", rows),
      NODES.card(
        "layout",
        tr(app.builtin ? (app.overridden ? "mu.value.appOverridden" : "mu.value.layoutDefault") : "mu.value.appOwn"),
        [
          NODES.control("layout-preview", {
            control: "layoutpreview",
            bare: true,
            tree: layout ? namedLayout(main, layout) : null,
            links: layout ? namedLinks(main, layout) : [],
            linksTitle: tr("mu.field.layoutLinks"),
          }),
        ],
        [],
        {}
      )
    );
  } else if (rows.length) {
    children.push(NODES.props("app-fields", rows));
  }
  return NODES.card("app", tr("mu.section.appOf", { name: app.name }), children, tools);
}

// Which of the title bar's own buttons this window wears: the window's, kept with it in the layout.
function toolCards(frame) {
  const api = A;
  return api.frames.tools(frame.id).map((tool) => ({ ...tool, label: tr(tool.label), set: (value) => api.frames.setTool(frame.id, tool.key, value) }));
}

// What the window is.
function factRows(frame, target) {
  const { row } = CORE;
  const rows = [row("window", tr("mu.field.window"), frame.id)];
  if (frame.type === "group") {
    // A group is a frame, so what it is is what it frames: the windows inside it, in tree order.
    rows.push(row("windows", tr("mu.field.windows"), frame.windows.length));
    for (const one of frame.windows) rows.push(row(`w-${one.id}`, one.id, one.shown ? labelOf(one.shown) : tr("mu.value.dash")));
    return rows;
  }
  if (!target) return [...rows, row("item", tr("mu.field.item"), tr("mu.value.dash"))];
  rows.push(row("item", tr("mu.field.item"), target.label), row("id", tr("mu.field.id"), target.id), row("type", tr("mu.field.type"), target.type));
  const at = frame.path.indexOf(target.id);
  if (at > 0) rows.push(row("path", tr("mu.field.path"), frame.path.slice(0, at + 1).join(" › ")));
  // A type may add what only it knows -- the chooser, what it is choosing for.
  A.frames.facts(target.id, frame.id).forEach((fact, index) => rows.push(row(`fact-${index}`, fact.label, fact.value)));
  return rows;
}

// What the item's type declared it may do, as it declared it: store:read, frames:write.
function permissionBadges(target) {
  const def = target && TYPES()[target.type];
  return ((def && def.permissions) || []).map((name) => ({ label: String(name) }));
}

// The colour each theme item last carried to its app: a change of the item's own
// (picked here, or a preset loaded into it) goes to the app; a change the app had
// elsewhere comes back to the item.
const carried = new Map();

export const screens = {
  "core.windowsettings": ({ describe }) => ({
    body(screen) {
      const { NODES } = CORE;
      A = screen.api;
      const { item, ctx } = screen;
      const frame = A.frames.get(String(screen.read("frame") || ""));
      if (!frame) return [NODES.section("gone", "", [], { empty: tr("mu.value.windowGone") })];
      const target = itemOf(screen.read("target"));
      // An app's frame -- a group, or a one-window app's window: the app. A group made by hand
      // has no app of its own; if it holds windows of one app and nothing else, that app.
      const app = A.frames.app(frame.id);
      const main = itemOf(frame.type === "group" ? frame.appItem : frame.path[0]);
      const settings = target
        ? [target]
            .map((one) => ({ one, rows: settingRows(describe, item, one.type) }))
            .filter(({ rows }) => rows.length)
            .map(({ one, rows }) => NODES.card(`type-${one.type}`, tr("mu.section.typeSettings", { type: one.label }), [NODES.props(`type-${one.type}`, rows)], []))
        : [];
      const permissions = target && TYPES()[target.type] ? permissionBadges(target) : null;
      // What the window is and what its item may do: for when it is wanted, behind one switch.
      const details = Boolean(screen.read("details"));
      // The item's own switch, so it reads as the property it is.
      const detailsRows = CORE.itemProperties(item, screen.api)
        .filter((desc) => desc.key === "details")
        .map((desc) => ({ ...desc, rowPort: { item: item.id, key: desc.key } }));
      return [
        NODES.section("app", tr("mu.section.setup"), [
          appCard(describe, item, frame, app, main, ctx),
          ...settings,
          NODES.card("tools", tr("mu.section.titleTools"), [NODES.control("tools", { control: "toolcards", items: toolCards(frame) })], []),
        ]),
        NODES.section("details", tr("mu.section.details"), [
          NODES.props("details-toggle", detailsRows),
          ...(details ? [NODES.card("facts", tr("mu.section.windowFacts"), [NODES.props("facts", factRows(frame, target))], [])] : []),
          ...(details && permissions
            ? [NODES.card("permissions", tr("mu.section.permissions"), permissions.length ? [NODES.control("permission-badges", { control: "badgelist", badges: permissions })] : [], [], { empty: tr("mu.value.none") })]
            : []),
        ]),
      ];
    },
  }),

  // An app's theme colour, as an item of its own: its `accent` is what a preset keeps.
  "core.apptheme": ({ describe }) => ({
    body(screen) {
      const { NODES } = CORE;
      A = screen.api;
      const { item, ctx } = screen;
      const id = String(screen.read("app") || "");
      const app = appOf(id);
      if (!app) return [NODES.section("gone", "", [], { empty: tr("mu.value.appGone") })];
      const mine = String(screen.read("accent") || "");
      const theirs = app.accent || "";
      const failed = (error) => ctx.status(String((error && error.message) || error));
      if (!carried.has(item.id) || mine === theirs) carried.set(item.id, mine);
      if (mine !== carried.get(item.id)) {
        carried.set(item.id, mine);
        Promise.resolve(A.apps.set(id, { accent: mine })).catch(failed);
      } else if (mine !== theirs) {
        carried.set(item.id, theirs);
        screen.set("accent", theirs);
      }
      const row = describe(
        {
          ...CORE.ACCENT_SETTING,
          read: () => String(screen.read("accent") || ""),
          write: (_api, value) => {
            carried.set(item.id, value);
            screen.set("accent", value);
            Promise.resolve(A.apps.set(id, { accent: value })).catch(failed);
          },
        },
        { key: `${item.id}-accent`, label: tr("mu.setting.accent") }
      );
      // Colours kept as presets, loaded from the title bar's preset button.
      CORE.setPresetOpener(item.id, (anchor) => CORE.openValuePicker(row, anchor));
      return [NODES.section("theme", tr("mu.section.appOf", { name: app.name }), [NODES.props("accent", [row])])];
    },
  }),
};

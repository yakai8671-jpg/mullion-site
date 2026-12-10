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
 * Opened from a window in a bay (its bar's menu, "Bay settings"), it is the bay's: the
 * app that keeps the bay -- the bay's frame, or the app frame round it -- and the
 * bay's own rows in that app's card (`bay`); a bay has no bar, so no tools.
 *
 * Nothing here is the window's own state, and the shell is reached only through
 * the item's api: frames:read / frames:write (the window by its id), apps:read /
 * apps:write (the app), bays:read / bays:write (the bay), window:write (back).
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
  // The apps inside it are called by where they are: numbered in order, afresh in each sash of a bay.
  const count = { n: 0 };
  const named = (one, counter = count) => {
    const collapsed = Boolean(one && one.collapsed);
    if (one === "self" || (one && one.self === true)) {
      return { label: labelOf(app.id), icon: iconOf(app), collapsed, at: "self" };
    }
    // An old layout's window of something the app owned: it names nothing now.
    if (one && typeof one.owned === "string") {
      return { label: one.owned, icon: "question-square", missing: true, collapsed };
    }
    // A window added by hand: a new one of its type each time.
    if (one && typeof one.add === "string") {
      const def = TYPES()[one.add];
      const at = one.tag ? `+${one.tag}` : "";
      return def ? { label: tr(def.label), icon: def.icon || "window", collapsed, at } : { label: one.add, icon: "question-square", missing: true, collapsed, at };
    }
    // An app inside the app: by its name.
    if (one && typeof one.app === "string") {
      const inner = appOf(one.app);
      const at = one.tag ? `+${one.tag}` : "";
      return inner ? { label: inner.name, icon: inner.icon || "window", collapsed, at } : { label: one.app, icon: "question-square", missing: true, collapsed, at };
    }
    if (isPlainObject(one) && isPlainObject(one.app)) {
      const def = TYPES()[one.app.type];
      counter.n += 1;
      const label = tr("mu.app.innerN", { n: counter.n });
      const at = one.tag ? `+${one.tag}` : "";
      return def ? { label, icon: one.app.icon || def.icon || "window", collapsed, at } : { label, icon: "question-square", missing: true, collapsed, at };
    }
    // A bay: its name, and a line per sash -- what the sash holds, its windows' names joined.
    if (isPlainObject(one) && isPlainObject(one.bay)) {
      const lines = (Array.isArray(one.bay.sashes) ? one.bay.sashes : [])
        .map((sash) => (sash ? named(sash, { n: 0 }) : null))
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
      const kids = one.children.map((child) => named(child, counter));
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
  // Windows added by type and apps inside it, by tag: named by their type (an app's, by its main type).
  const added = new Map();
  (function walk(node) {
    if (!node || typeof node !== "object") return;
    if (typeof node.add === "string" && node.tag) added.set(node.tag, node.add);
    if (isPlainObject(node.app) && typeof node.app.type === "string" && node.tag) added.set(node.tag, node.app.type);
    if (Array.isArray(node.children)) node.children.forEach(walk);
    if (isPlainObject(node.bay) && Array.isArray(node.bay.sashes)) node.bay.sashes.forEach(walk);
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
  // The window each end is in: "self" (the app's item, or one it owns), "+tag", or none (a source).
  const windowOf = (one) => (one && typeof one.at === "string" ? (one.at.startsWith("+") ? one.at.split("/")[0] : "self") : "");
  return list.map((one) => {
    const to = end(one.to);
    const from = end(one.from);
    return { to: to.text, from: from.text, missing: to.missing || from.missing, toAt: windowOf(one.to), fromAt: windowOf(one.from) };
  });
}

// The layout's panes, each with the links that end in its window ([{ text, missing }]).
function withLinks(tree, links) {
  (function walk(node) {
    if (!node) return;
    if (node.children) return node.children.forEach(walk);
    if (node.bay) return;
    node.links = links
      .filter((one) => node.at && (one.toAt === node.at || one.fromAt === node.at))
      .map((one) => ({ text: `${one.to} ← ${one.from}`, missing: one.missing }));
  })(tree);
  return tree;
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
// its theme colour, and in its header the presets button -- the app kept as a
// preset and taken from one (see `presets` below).
// A window that is no app: the same card, with a guide where the fields
// would be, and the act that makes one of it. `extra`: rows the frame adds
// of its own (a bay's: which way its sashes slide), kept with the app.
function appCard(describe, item, frame, app, main, ctx, extra = []) {
  const { NODES } = CORE;
  const api = A;
  const failed = (error) => ctx.status(String((error && error.message) || error));
  const say = (key, args) => ctx.status(tr(key, args));
  // The window as it stands, as an app value; null when it cannot be one. `own`: the window itself,
  // where it is inside an app -- what it would be as an app inside that one.
  const captured = (options) => {
    const value = api.apps.capture(frame.id, options);
    if (!value) say("mu.status.notApp");
    return value;
  };
  // A new app of the window: inside an app, an app inside that one (kept with it); else a person's own.
  const create = () => {
    const value = captured({ own: true });
    if (!value) return;
    // Not the app it was captured from: named as a copy when it would share a name.
    const name = frame.app ? tr("mu.app.copyOf", { name: value.name }) : value.name;
    try {
      Promise.resolve(api.apps.add({ ...value, name }, frame.id)).then((id) => say("mu.status.appCreated", { name: (appOf(id) || { name }).name })).catch(failed);
    } catch (error) {
      failed(error);
    }
  };
  if (!app) {
    return NODES.card(
      "app",
      tr("mu.section.app"),
      extra.length ? [NODES.props("app-fields", extra)] : [],
      [
        {
          verb: "create",
          key: "create",
          primary: true,
          title: tr("mu.action.createApp"),
          run: create,
        },
      ],
      { empty: tr("mu.value.notApp") }
    );
  }
  const field = (key, spec, label) =>
    describe(
      {
        ...spec,
        // An app inside an app: the name it was given (none: it is called by where it is).
        read: () => {
          const now = appOf(app.id) || app;
          return key === "name" && now.embedded ? now.ownName || "" : now[key];
        },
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
  // Kept and taken through the header's presets button, as any value is: the app as its windows are now is
  // the value (`presetValue`), so a new preset is a new app of the person's own (a saved value of type "app"),
  // and an app of their own is that saved value -- overwritten from there (`presetOrigin`). Loading one puts its
  // windows, values, colour and hotkeys into this app; a built-in app's default (offered by the type, read only)
  // puts it back to its defaults and opens it again. Only apps of the same item type are offered.
  const nowApp = () => appOf(app.id) || app;
  const userId = /^u(\d+)$/.exec(app.id);
  const presets = (anchor) =>
    CORE.openValuePicker(
      describe(
        {
          type: "app",
          control: "preset",
          inner: "none",
          read: () => nowApp(),
          presetValue: () => api.apps.capture(frame.id),
          presetName: () => tr("mu.app.copyOf", { name: nowApp().name }),
          presetAccepts: (value) => Boolean(value && value.type === nowApp().type),
          presetOrigin: () => (userId ? { id: Number(userId[1]), type: "app" } : null),
          write: (_api, value) => {
            const now = nowApp();
            if (!value || value.type !== now.type) return say("mu.status.appOtherType");
            // Its default: what is in its windows now is lost, so asked first, under what was pressed.
            if (now.builtin && value.id === now.id) {
              CORE.askNear(document.activeElement, "confirm", tr("mu.confirm.resetAppBody", { name: now.name }), {
                title: tr("mu.confirm.resetAppTitle", { name: now.name }),
                okText: tr("mu.confirm.resetAppOk"),
                danger: true,
              })
                .then((yes) => (yes ? api.frames.resetApp(now.id, frame.id).then(() => api.window.back() && say("mu.status.appReset")) : null))
                .catch(failed);
              return;
            }
            const patch = { layout: value.layout, props: value.props, accent: value.accent, autoSave: value.autoSave, excludeHistory: value.excludeHistory, hotkeys: value.hotkeys };
            try {
              Promise.resolve(api.apps.set(now.id, patch))
                .then(() => say("mu.status.appLoaded", { name: value.name || now.name }))
                .catch(failed);
            } catch (error) {
              failed(error);
            }
          },
        },
        { key: `${item.id}-app-preset`, label: tr("mu.vtype.app") }
      ),
      anchor
    );
  // A built-in app's name and icon are its type's.
  // A built-in app's name and icon are its type's. An app inside an app with no name is called by where it is.
  const rows = app.builtin
    ? []
    : [field("name", { type: "string", default: "", ...(app.embedded ? { hint: "mu.hint.innerAppName" } : {}) }, "mu.field.appName"), field("icon", { type: "icon", default: "" }, "mu.field.appIcon")];
  // The colour its windows wear: a property of the app like the rest (presets: the type's).
  rows.push(field("accent", { type: "color", default: "" }, "mu.setting.accent"));
  rows.push(...extra);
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
            tree: layout ? withLinks(namedLayout(main, layout), namedLinks(main, layout)) : null,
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
  return NODES.card("app", tr("mu.section.appOf", { name: app.name }), children, [], { presets });
}

// A bay's own rows: which way its sashes slide in. The bay keeps it, and so does the app it is part of.
const SLIDES = ["auto", "left", "right", "up", "down"];
function bayRows(describe, item, bayId) {
  const api = A;
  return [
    describe(
      {
        type: "enum",
        default: "auto",
        hint: "mu.bay.hint.slide",
        options: SLIDES.map((value) => ({ value, label: tr(`mu.bay.slide.${value}`) })),
        read: () => (api.bays.get(bayId) || {}).slide || "auto",
        write: (_api, value) => api.bays.setSlide(bayId, SLIDES.includes(value) ? value : "auto"),
      },
      { key: `${item.id}-bay-slide`, label: tr("mu.bay.slide") }
    ),
  ];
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

export const screens = {
  "core.windowsettings": ({ describe }) => ({
    body(screen) {
      const { NODES } = CORE;
      A = screen.api;
      const { item, ctx } = screen;
      // A bay's settings (asked from a window in it): those of the app that keeps the bay -- the bay's
      // frame itself, or the app frame round it -- with the bay's own rows. A bay has no bar, so no tools.
      const bayId = String(screen.read("bay") || "");
      const asked = A.frames.get(String(screen.read("frame") || ""));
      const frame = asked && bayId ? A.frames.get(A.apps.frameOf(asked.id) || asked.id) : asked;
      if (!frame || (bayId && !A.bays.get(bayId))) return [NODES.section("gone", "", [], { empty: tr("mu.value.windowGone") })];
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
          appCard(describe, item, frame, app, main, ctx, bayId ? bayRows(describe, item, bayId) : []),
          ...settings,
          ...(bayId ? [] : [NODES.card("tools", tr("mu.section.titleTools"), [NODES.control("tools", { control: "toolcards", items: toolCards(frame) })], [])]),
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
};

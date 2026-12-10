// What a plugin is handed under apps:read and apps:write (permissions hands it out, with
// what render adds: placing an app and picking a window go through the screen). Apps: what
// a launcher offers, as values. Built-in ones are changed by override and put back with
// reset; a person's own are added, changed and removed. Changes reach the open frames at once.
import { APP_SETTINGS, appSettingValue, setAppSetting, addApp, appDef, builtinApp, appLayoutTree, appList, appOfWindow, captureApp, captureFrame, coerceApp, duplicateApp, removeApp, resetApp, runningApps, setApp } from "./apps.js";
import { droppedOf, linkOptionsFor, linkSlotsOf, linksOf, putLink, unlinkApp } from "./links.js";

// What is dropped or chosen: the ids a window drag offered, or `{ window }`, a window on screen.
const droppedFrom = (dropped) => (dropped && typeof dropped === "object" && !Array.isArray(dropped) && dropped.window ? droppedOf(dropped.window) : dropped);
import { defaultHomeGroups, homeGroups, setHomeGroups } from "./home.js";
import { getItem, itemLabel, settings } from "./deps.js";

export const appsGrants = {
  // The shell-wide profile, limited to the keys declared in APP_SETTINGS.
  "app:read": (_ctx, { say }) => ({
    keys: () => Object.keys(APP_SETTINGS),
    get: (key) => appSettingValue(key),
    // The whole table as descriptors, for anything that wants to show it.
    // The value here is what the profile literally holds, not what the
    // shell resolved it to: a stale name falling back is exactly what this
    // row exists to make visible.
    settings: () =>
      Object.entries(APP_SETTINGS).map(([key, spec]) => ({
        key,
        label: say({ key: spec.label }),
        type: spec.type,
        params: spec,
        value: settings.get(key, spec.default),
        readonly: true,
      })),
  }),
  "app:write": () => ({
    set: (key, value) => {
      setAppSetting(key, value);
      return true;
    },
  }),
  "apps:read": (_ctx, { say }) => ({
    list: () => appList(),
    get: (id) => appDef(id),
    // A built-in app as its type gives it, before anything a person changed in it; null for any other.
    defaultOf: (id) => builtinApp(id),
    // Which apps Home shows, in which groups: the person's (null: Home as it comes), and as it comes.
    homeGroups: () => homeGroups(),
    defaultHomeGroups: () => defaultHomeGroups(),
    // The ids of the apps with a window open.
    running: () => [...runningApps()],
    // An app's windows as the layout preview draws them: by id, or for a
    // value that is not saved anywhere.
    tree: (app) => appLayoutTree(typeof app === "string" ? appDef(app) : coerceApp(app)),
    // The frame a window (or a bay's frame) is kept as an app by: the app frame it is in, else itself.
    frameOf: (windowId) => (captureFrame(windowId) || {}).id || null,
    // The app a window is part of, or null.
    ofWindow: (windowId) => {
      const app = appOfWindow(windowId);
      return app ? app.id : null;
    },
    // The app links an item holds (its slots that name other apps' items), one
    // each: which slot, the item it names and what that is called, and what
    // the slot feeds. [] for an item that is gone.
    links: (hostId) => {
      const host = getItem(hostId);
      return host
        ? linksOf(host).map((one) => ({ key: one.key, to: one.to, name: say(itemLabel(one.to)), feeds: one.spec.label || one.key }))
        : [];
    },
    // The item's slots that hold app links ({ key, name }): none, and it takes none.
    linkSlots: (hostId) => {
      const host = getItem(hostId);
      return host ? linkSlotsOf(host).map(([key, spec]) => ({ key, name: spec.label || key })) : [];
    },
    // What a window dropped on the item's links would be linked as: one per
    // slot that would take it and does not hold it yet ({ key, source, name }).
    linkOptions: (hostId, dropped) => {
      const host = getItem(hostId);
      return host ? linkOptionsFor(host, droppedFrom(dropped)).map(({ key, source, name }) => ({ key, source, name })) : [];
    },
  }),
  "apps:write": () => ({
    // With a window: that window (its app frame) becomes a frame of the new app.
    add: (value, windowId) => addApp(value, windowId),
    set: (id, patch) => setApp(id, patch),
    reset: (id) => resetApp(id),
    remove: (id) => removeApp(id),
    duplicate: (id) => duplicateApp(id),
    // A window on screen (and the app frame it is in) as an app value. `{ own: true }`: a window
    // or group inside an app as it would be an app inside that one.
    capture: (windowId, options) => captureApp(windowId, options || {}),
    // An app link put into an item's slot: the window dropped and the slot, as
    // apps:read linkOptions offered them. Or one let go.
    link: (hostId, dropped, key) => {
      const host = getItem(hostId);
      const option = host && linkOptionsFor(host, droppedFrom(dropped)).find((one) => one.key === key);
      if (!option) return false;
      putLink(host, option);
      return true;
    },
    unlink: (hostId, { key, to }) => {
      const host = getItem(hostId);
      const one = host && linksOf(host).find((link) => link.key === key && link.to === to);
      if (!one) return false;
      unlinkApp(host, one);
      return true;
    },
    // Home's groups ([{ id, name, apps: [app id] }]); null puts Home back as it comes.
    setHomeGroups: (groups) => setHomeGroups(groups),
  }),
};

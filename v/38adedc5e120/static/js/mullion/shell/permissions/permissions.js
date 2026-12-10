/* Mullion -- the built-in permission namespaces.
 *
 * Each entry is a factory: given the context of the item asking (its window
 * and its own id), it returns the methods that namespace grants. A plugin
 * can add namespaces of its own with registerPermission().
 */

import { currentFileName, settings, TITLE_TOOL_ICONS, toolShown, barHas, windowActions, inferredAppOf, typeSettingsOf, leafIds, rememberPickerView, rememberedPickerView, candidatesFor, blobToDataUrl, fetch, pictureTools, presetOrigin, savedValue, setPresetOrigin } from "./deps.js";
import { grants } from "./deps.js";
import { allItems, layoutRoot } from "./deps.js";
import { APPS, CONTROLS, ITEM_TYPES, VALUE_TYPES, bindProperty, bindSpec, grantApi, formatValue, presetTypes, registerPermission, registerBaseApi, paramNames } from "./deps.js";
import { DIRECTIONS, commit, linksInto, linksOf, itemLabel, isLinkedInto, pickProperty, pickPort, portInfo, portLabel, sharedInfo, pickShare, unlinkPort, unsharePort, appSurface, appBlocks, runAppBlock, runAction, cancelAction, pressApp, setAppInput, readAppOutput, portKind, refreshAll, countLeaves, countGroups, createGroupNode, defaultItemFor, groupOf, launchNode, fitLaunched, setGroupDefault, contentNode, checkContent, groupWindows, enterPlaceMode, exitPlaceMode, layoutText, loadLayoutText, openLayoutFile, saveLayoutFile, createItem, findLeaf, focusWindow, getItem, itemProperties, moveWindow, openScreen, revealItem, defaultLeafBeside, launchLayoutOf, chosenLaunchLayout, setChosenLaunchLayout, captureLaunchLayout, propertyUsers, removeWindow, splitWindow, newWindowId, windowFacts, windowProperties, nextSash, prevSash, appDef, setApp, resetApp, placeApp, placeAlone, pickWindow, pickHotkeyTarget, exitHotkeyPick, showSpotlight, hideSpotlight, presentMessage, hotkeysGrants, appsGrants, baysGrants, serverGrants, pluginsGrants, operationsGrants, clipboardGrants, libraryGrants } from "./deps.js";
import { getItem as itemById, presentWindowsShowing, presentShownBeneath, titleTools, openOnTop, popScreen } from "./deps.js";

// A namespace a module hands out itself (its <module>Grants), with what this adds from
// other modules (the screen's guides; methods, or a function of the item's ctx that makes
// them): each factory gets the item's ctx and `say`, which turns a message into the words
// of the screen.
const moduleGrants = (own, added = {}) => Object.fromEntries(Object.entries(own).map(([name, factory]) => [
  name, (ctx) => ({ ...factory(ctx, { say: presentMessage }), ...(typeof added[name] === "function" ? added[name](ctx) : added[name] || {}) }),
]));

// ---- the item API and its permissions --------------------------------
// A permission is "<namespace>:<verb>". A type is handed only the
// namespaces it asked for, so an item that never declared window:write
// simply has no method to edit the layout with.
// What an item reaches by itself, with no permission: itself and the items
// connected to it. The user made the connection, or the app's layout did -- that
// is the grant. There is no owner above an item and no part below it: what two
// items share is a property one holds and the other is a window onto (a share).
// `items:read` and `items:write` widen this to every item (and what they reach
// beyond the scope is recorded, see familyUses).
export const familyUses = new Map();

// The property ID a port holds: its value, where it is one; a named value's of that kind (a variable). Null where
// it holds one that points at nothing; undefined where it holds none.
// A property ID's kind: "propertyid", or one that says what it points at ("propertyid:list:number").
const isIdKind = (kind) => kind === "propertyid" || (typeof kind === "string" && kind.startsWith("propertyid:"));
const heldId = (info) => {
  if (!info) return undefined;
  let value = null;
  try {
    value = info.read();
  } catch (error) {
    return undefined;
  }
  if (!isIdKind(info.kind)) {
    if (!(value && typeof value === "object" && isIdKind(value.kind))) return undefined;
    value = value.value;
  }
  return value && typeof value === "object" && typeof value.item === "string" && typeof value.key === "string" ? value : null;
};

function recordUse(kind, holderId, targetId, how) {
  const holder = getItem(holderId);
  const target = getItem(targetId);
  if (!holder || !target) return;
  const key = `${kind} ${holder.type} -> ${target.type} (${how})`;
  familyUses.set(key, (familyUses.get(key) || 0) + 1);
}
function inScope(holderId, targetId, how) {
  if (!holderId || !targetId) return false;
  return holderId === targetId || linksInto(holderId, targetId);
}

// An item as another item's scripts see it. Many ask only its label or one value, and a redraw asks for the same
// item again and again: the property list is made when it is first read, and an entry is kept until the work
// that asked for it is done (the next microtask) or a property is written through the api.
const ENTRIES = new Map();
let entriesQueued = false;
function forgetEntries() {
  ENTRIES.clear();
}
function itemEntry(ctx, item) {
  const kept = ENTRIES.get(item.id);
  if (kept && kept.item === item) return kept.entry;
  let properties = null;
  const entry = {
    id: item.id,
    type: item.type,
    label: ITEM_TYPES[item.type] ? presentMessage({ key: ITEM_TYPES[item.type].label }) : item.type,
    windows: presentWindowsShowing(item.id),
    // Values come back as read-only descriptors, so a viewer renders them with
    // the same code that draws the real editors.
    // `kind`: what the property is carried as (a port's kind), or null.
    // A worked-out value stays worked out only when read (items/store.js itemProperties).
    get properties() {
      if (!properties) {
        properties = itemProperties(item, null).map((desc) => Object.defineProperties({}, {
          ...Object.getOwnPropertyDescriptors(desc),
          readonly: { value: true, enumerable: true },
          label: { value: presentMessage(desc.label), enumerable: true },
          kind: { value: portKind(desc.params), enumerable: true },
        }));
      }
      return properties;
    },
  };
  ENTRIES.set(item.id, { item, entry });
  if (!entriesQueued) {
    entriesQueued = true;
    queueMicrotask(() => {
      entriesQueued = false;
      forgetEntries();
    });
  }
  return entry;
}

// Writing a property of another item through the accessor, so the coercion and
// any write hook run exactly as they would for the item's own code.
// Whether a port is a node of a layer: a step into a property that is a layer (it finds nodes by id).
function isLayerAt(address) {
  const item = getItem(address.item);
  if (!item || !Array.isArray(address.path) || address.path.length !== 1) return false;
  try {
    const layer = bindProperty(item, address.key, null);
    return Boolean(layer && typeof layer.find === "function" && layer.find(address.path[0]));
  } catch {
    return false;
  }
}

function writeProperty(holderId, itemId, key, value) {
  const target = getItem(itemId);
  if (!target) throw new Error("unknown item: " + itemId);
  const spec = (ITEM_TYPES[target.type].properties || {})[key];
  if (!spec) throw new Error(target.type + " has no property " + key);
  bindProperty(target, key, null).set(value);
  refreshAll();
  return true;
}

const BUILT_IN = {};

// The backend services each permission's functions reach (server.hasService
// answers for them; docs/backend-contract.md). Every permission is listed,
// those that need nothing too, so a new one cannot be left out by mistake.
// What the page answers itself (settings, store, blob, plugins) is no service.
const NEEDS = {
  "window:read": [], "window:write": [], "frames:read": [], "frames:write": [], "items:read": [], "items:write": [],
  "history:read": [], "history:write": [], "layout:read": [], "layout:write": [], "layout:place": [],
  "grant:write": [], "props:read": [], "app:read": [], "app:write": [],
  "store:read": [], "store:write": [], "hotkeys:read": [], "hotkeys:write": [],
  "apps:read": [], "apps:write": [], "bays:read": [], "bays:write": [],
  "about:read": [],
  "plugins:read": [], "plugins:write": [],
  "fs:read": ["fs"], "fs:write": ["fs"],
  "shell:exec": ["shell"],
  "comfy:run": ["comfy"],
  "ollama:run": ["ollama"], "ollama:manage": ["ollama"],
  "speech:run": ["speech"],
  "kobold:run": ["koboldcpp"],
  "services:read": ["services"], "services:write": ["services"],
  "processes:read": ["processes"], "processes:write": ["processes"],
  "reddit:read": ["reddit"],
  "app:control": ["control"],
  "clipboard:write": [],
  "guide:show": [],
};

function actionTarget(ctx, itemId, name) {
  const item = getItem(itemId);
  const actions = item && ITEM_TYPES[item.type]?.actions;
  let allowed = inScope(ctx.itemId, itemId, "set");
  if (ctx.itemId && !allowed) {
    const seen = new Set();
    for (let owner = item?.parent; owner && !seen.has(owner); owner = getItem(owner)?.parent) {
      if (owner === ctx.itemId) { allowed = true; break; }
      seen.add(owner);
    }
  }
  // An item's own actions are its own to run; another item's only where they say `connected`.
  const own = Boolean(ctx.itemId) && itemId === ctx.itemId;
  if (!item || !allowed ||
      !actions || !Object.hasOwn(actions, name) || (!own && actions[name].connected !== true)) {
    throw new Error(`action "${name}" is not available on this connected item`);
  }
  return item;
}

// What every item has (see grantApi): what its connections give it.
const BASE = {};

// Throwing the layout away and starting from one window (layout:write `reset`)
// is boot's: it touches every module that keeps something of a layout.
let resetLayout = () => {};
export function setLayoutReset(fn) {
  resetLayout = fn;
}

// What this file registers, once the modules it uses are handed in (index.js).
export function install() {
  Object.assign(BUILT_IN, {
    "window:read": (ctx) => ({
      get: () => windowFacts(ctx.windowId),
      properties: () => windowProperties(ctx.windowId),
    }),
    // Another window, by its id: what Window Settings is about. What it is
    // (a window or a group, its app, its path, the windows in it), what the
    // title bar wears, and what each type there may say of itself.
    "frames:read": () => ({
      get: (frameId) => {
        const leaf = findLeaf(frameId);
        if (!leaf) return null;
        const windows = leaf.type === "group" ? leafIds(leaf).map((wid) => ({ id: wid, shown: presentShownBeneath(wid) })) : [];
        return { id: leaf.id, type: leaf.type, app: leaf.app || null, appItem: leaf.appItem || null, bay: leaf.bay || null, path: [...(leaf.path || [])], windows };
      },
      // The app the frame is: its own, or for a group made by hand, the one app all its windows are of
      // (not a bay's: its sashes hold other apps, and the bay is one only when it is made one).
      app: (frameId) => {
        const leaf = findLeaf(frameId);
        if (!leaf) return null;
        return leaf.app ? appDef(leaf.app) : leaf.bay ? null : inferredAppOf(leaf);
      },
      // An item as a window names it: its label, type and its own values.
      item: (itemId) => {
        const item = getItem(itemId);
        return item ? { id: item.id, type: item.type, label: presentMessage(itemLabel(item.id)), props: { ...item.props } } : null;
      },
      // The title bar's own buttons this window has (the sash moves only in a bay), and whether each is shown.
      tools: (frameId) =>
        titleTools.filter((tool) => {
          // The sash's tools only on a window in a sash.
          const sashTool = { prevSash: "prev-sash", nextSash: "next-sash", unsash: "unsash", addSash: "add-sash" }[tool];
          return !sashTool || barHas(frameId, sashTool);
        })
          .map((tool) => ({ key: tool, icon: TITLE_TOOL_ICONS[tool], label: `mu.tool.${tool}`, on: toolShown(frameId, tool) })),
      // What a type may say of an item that only it knows (the chooser: what it is choosing for), asked through the item's own api.
      facts: (itemId, frameId) => {
        const item = getItem(itemId);
        const def = item && ITEM_TYPES[item.type];
        if (!def || !def.facts) return [];
        return def.facts(grantApi(def, { windowId: frameId, itemId }), item) || [];
      },
      // A type's settings, kept in the profile: [{ key, spec }].
      typeSettings: (type) => Object.entries(typeSettingsOf(type)).map(([key, spec]) => ({ key, spec })),
      // Whether the arrangement of an app's frame on screen can be taken as its layout now.
      canTakeLayout: (appItemId) => Boolean(captureLaunchLayout(appItemId)),
    }),
    "frames:write": () => ({
      setTool: (frameId, tool, on) => windowActions(frameId).showTool(tool, on),
      // The arrangement on screen kept as the app's layout; null when there is no frame to take it from.
      takeLayout: (appId, appItemId) => {
        const now = captureLaunchLayout(appItemId);
        return now ? setApp(appId, { layout: now }) : null;
      },
      // A built-in app back to its defaults, and opened again in the frame as they have it.
      resetApp: (appId, frameId) =>
        resetApp(appId).then(() => {
          const leaf = findLeaf(frameId);
          if (leaf) windowActions(leaf.id).reopen();
        }),
    }),
    "window:write": (ctx) => ({
      // Editing the layout from inside an item: the same operations the
      // frame's own buttons use, scoped to the window hosting the item.
      //
      // A type left out is what the frame around this window asks for; a
      // type that opens as a group (see launchNode) opens as one here too.
      split: (direction, itemType) => {
        if (!DIRECTIONS[direction]) throw new Error(`unknown direction: ${direction}`);
        // Nothing asked for is what the frame asks for -- and inside an app's
        // frame that is the app itself, not a second one.
        if (itemType === undefined) {
          if (!splitWindow(ctx.windowId, direction, defaultLeafBeside(ctx.windowId))) return null;
          commit();
          return true;
        }
        if (!ITEM_TYPES[itemType]) throw new Error(`unknown item type: ${itemType}`);
        const node = fitLaunched(launchNode(itemType), defaultItemFor(ctx.windowId));
        if (!splitWindow(ctx.windowId, direction, node)) return null;
        commit();
        return true;
      },
      // A screen of the plugin's own, opened in this window along its path --
      // one step further, back where it was by the way back (a state's detail).
      // `options.share`: {<a property of the screen>: <a property of this item>}
      // -- the screen is a window onto that property of the item, and what it
      // edits is the item's own. Only the item's own properties can be given.
      openScreen: (type, props = {}, options = {}) => {
        if (!ITEM_TYPES[type]) throw new Error(`unknown item type: ${type}`);
        const shares = Object.entries(options.share || {}).map(([key, mine]) => [key, { item: ctx.itemId, key: mine }]);
        // `grant: true` hands the new screen the address this item was granted -- the preset maker a
        // chooser opens knows what it is making a preset of, the same one property, never a wider one.
        return openScreen(ctx.windowId, type, { props, shares, grantFrom: options.grant ? ctx.itemId : null });
      },
      // Same, but the new window shows an item that already exists -- how a
      // child gets its own window without being duplicated.
      splitWith: (direction, itemId) => {
        if (!DIRECTIONS[direction]) throw new Error(`unknown direction: ${direction}`);
        if (!getItem(itemId)) throw new Error(`unknown item: ${itemId}`);
        const leaf = { type: "leaf", id: newWindowId(), path: [itemId] };
        if (!splitWindow(ctx.windowId, direction, leaf)) return null;
        commit();
        return true;
      },
      // A frame around this window, with what is asked for inside it beside
      // this one. Unlike split() the room comes from this window's own slot:
      // a group divides what it was already given, so nothing outside the new
      // frame moves. `items` is a content spec -- a type, a list of them, or
      // an arrangement (see splitGroup).
      group: (items = defaultItemFor(ctx.windowId), direction = "right") => {
        if (!DIRECTIONS[direction]) throw new Error(`unknown direction: ${direction}`);
        checkContent(items);
        if (!groupWindows(ctx.windowId, contentNode(items), direction)) return null;
        commit();
        return true;
      },
      // Same, for an item that already exists -- splitWith's counterpart.
      groupWith: (itemId, direction = "right") => {
        if (!DIRECTIONS[direction]) throw new Error(`unknown direction: ${direction}`);
        if (!getItem(itemId)) throw new Error(`unknown item: ${itemId}`);
        const leaf = { type: "leaf", id: newWindowId(), path: [itemId] };
        if (!groupWindows(ctx.windowId, leaf, direction)) return null;
        commit();
        return true;
      },
      // A whole group beside this window in one call: where it goes, and how
      // it is arranged inside. This is how something launched from elsewhere
      // -- a dashboard, a workflow -- arrives already laid out rather than
      // being assembled a window at a time on screen.
      //
      //   splitGroup("right", ["notepad.editor", "terminal.shell"])
      //   splitGroup("right", { dir: "row", ratio: 0.4, children: [
      //     "files.browser",
      //     { dir: "col", children: ["notepad.editor", "clock.face"] },
      //   ]})
      splitGroup: (direction, items) => {
        if (!DIRECTIONS[direction]) throw new Error(`unknown direction: ${direction}`);
        checkContent(items);
        if (!splitWindow(ctx.windowId, direction, createGroupNode(items))) return null;
        commit();
        return true;
      },
      // What a new window in the frame around this one shows -- the group
      // this window is in, not one it might contain. null goes back to
      // whatever the frame outside that one says.
      setGroupDefault: (itemType) => {
        const group = groupOf(ctx.windowId);
        if (!group) return null;
        return setGroupDefault(group.id, itemType);
      },
      // Drill into an item in place: it is pushed onto this window's path.
      open: (itemId) => openOnTop(ctx.windowId, itemId),
      // Back out of it again: the screen this window showed before. False
      // when there is none -- this is where the window started.
      back: () => popScreen(ctx.windowId),
      // The window already showing an item, brought forward. False when none
      // does, which is the caller's cue to open one.
      reveal: (itemId) => revealItem(itemId),
      focus: () => {
        focusWindow(ctx.windowId, { moveDom: true });
        return true;
      },
      close: () => {
        if (!removeWindow(ctx.windowId)) return null;
        commit();
        return true;
      },
      move: (targetWindowId, direction) => {
        if (!DIRECTIONS[direction]) throw new Error(`unknown direction: ${direction}`);
        moveWindow(ctx.windowId, targetWindowId, direction);
        return true;
      },
      setItem: (itemId) => {
        const leaf = findLeaf(ctx.windowId);
        if (!leaf || !getItem(itemId)) return null;
        leaf.path = [itemId];
        commit();
        return true;
      },
    }),

    // Reflection over the item system itself: what types exist, and what has
    // actually been instantiated. Read-only -- creating is a separate grant.
    // Every item, not only the connected ones (see `items` in BASE below):
    // a viewer of the whole layout -- the inventory, the developer tools.
    "items:read": (ctx) => {
      const entry = (item) => itemEntry(ctx, item);
      return {
      types: () =>
        Object.entries(ITEM_TYPES).map(([name, def]) => ({
          name,
          label: presentMessage({ key: def.label }),
          // Whether it can be opened on its own (an app of its own).
          standalone: def.standalone === true,
          icon: def.icon,
          source: def.source || "core",
          permissions: [...def.permissions],
          properties: Object.entries(def.properties || {}).map(([key, spec]) => ({
            key,
            label: spec.label || key,
            type: spec.type,
            itemType: spec.itemType,
          })),
          hooks: ["body", "mount", "update", "unmount", "destroy"].filter(
            (hook) => typeof def[hook] === "function"
          ),
          // Whether opening one gives a group rather than a window -- worth a
          // launcher saying so before it happens.
          opensAsGroup: Boolean(APPS[name] && APPS[name].layout),
          // The app this type is one window of, by its dashboard: a launcher
          // lists the app, and the app's dashboard lists its windows.
          partOf: def.partOf || null,
        })),
      list: () => allItems().map(entry),
      // One item's entry, made on its own: asking for one is the common case,
      // and building every item's entry to find it was what made an app's
      // redraw cost the square of the items there are.
      get(id) {
        const item = itemById(id);
        if (item && !inScope(ctx.itemId, id, "get")) recordUse("beyond", ctx.itemId, id, "get");
        return item ? entry(item) : null;
      },
      };
    },
    // The arrangement itself: what used to be the toolbar. Reading is cheap
    // and harmless; opening or resetting throws away what is on screen, so it
    // is a separate grant.
    "layout:read": () => ({
      summary: () => ({
        file: currentFileName(),
        windows: countLeaves(layoutRoot()),
        groups: countGroups(layoutRoot()),
        items: allItems().length,
        bytes: layoutText().length,
      }),
      text: () => layoutText(),
    }),
    // Circling what a tutorial asks the person to use: targets by item type and the
    // keys the layout gives (see render/overlay.js showSpotlight). Drawn, never pressed.
    "guide:show": () => ({
      show: (targets, changed) => showSpotlight(targets, changed),
      hide: () => hideSpotlight(),
    }),
    "layout:write": () => ({
      save: () => saveLayoutFile(),
      open: () => openLayoutFile(),
      load: (text, name) => loadLayoutText(text, name),
      reset: () => resetLayout(),
    }),

    // Asking the person where a new window should go. Layout-wide -- every
    // window offers its guides -- so it is not something window:write could
    // honestly grant, being scoped to the item's own window.
    //
    // What is placed may be a whole arrangement rather than one type, and
    // then it is one group holding it: the question the guides ask is
    // unchanged, and the middle one answers it with "inside that window's
    // frame" either way.
    "layout:place": (ctx) => ({
      start: (items) => enterPlaceMode(items),
      // An app (by id), placed: opened where a guide is clicked.
      startApp: (appId) => placeApp(appId),
      // An item type as a window of its own: an app that has not been kept.
      startAlone: (type) => placeAlone(type),
      cancel: () => exitPlaceMode(),
      // Where something already is: the window showing it, brought forward.
      reveal: (itemId) => revealItem(itemId),
      // Where an app's windows go when it is opened. Only for the asker's own
      // app -- its own type -- since what is set is how every future instance of
      // that type arrives.
      launch: (() => {
        const mine = (type) => {
          const at = getItem(ctx.itemId);
          if (at && at.type === type) return true;
          throw new Error(`${type} is not this item's app`);
        };
        const ownerOf = (itemId) => {
          if (itemId === ctx.itemId) return true;
          throw new Error(`${itemId} is not this item`);
        };
        return {
          // What it opens as: the chosen layout if there is one, the type's
          // own otherwise -- and which of the two that is.
          get: (type) => {
            mine(type);
            const def = ITEM_TYPES[type];
            return {
              layout: launchLayoutOf(type),
              chosen: Boolean(chosenLaunchLayout(type)),
              defaultLayout: (APPS[type] && APPS[type].layout) || null,
            };
          },
          set: (type, spec) => {
            mine(type);
            return setChosenLaunchLayout(type, spec);
          },
          reset: (type) => {
            mine(type);
            return setChosenLaunchLayout(type, null);
          },
          // The arrangement the app's frame has now, or null when it has none.
          capture: (appItemId) => {
            ownerOf(appItemId);
            return captureLaunchLayout(appItemId);
          },
        };
      })(),
    }),

    // Writing through a grant: one property address the shell handed to this
    // item, because an item that could already write it asked the shell to.
    // Named for what it touches, like every other namespace -- the chooser is
    // the only thing holding a grant today, but a grant is not a picker's.
    //
    // The asker never says which property. It can only ask about the grant
    // made to itself, looked up by the id the shell gave this API, so there
    // is nothing to forge and nothing else to reach. Narrower than family
    // authority, not wider: a child with items:write may set any property of
    // its parent, while this reaches one address.
    "grant:write": (ctx) => {
      const resolve = () => {
        const grant = grants.get(ctx.itemId);
        // A subtree grant is an inspector's, and is not an address to write.
        if (!grant || grant.kind === "subtree") return null;
        const item = getItem(grant.itemId);
        if (!item) return null;
        return { grant, property: bindSpec(grant.spec, { item, key: grant.key, api: grant.api }) };
      };
      return {
        // What the grant is for, as data. The spec comes back without its
        // read and write hooks: what it is shaped like is the holder's
        // business, and writing goes through set().
        target: () => {
          const found = resolve();
          if (!found) return null;
          const { read, write, presetValue, presetName, presetTags, presetAccepts, presetOrigin: _origin, ...shape } = found.grant.spec;
          const value = found.property.get();
          return {
            itemId: found.grant.itemId,
            key: found.grant.key,
            label: found.grant.label,
            type: found.grant.type,
            spec: shape,
            value,
            // What a preset made from here would be called, when the value
            // has a name of its own to offer -- a workflow, a template.
            suggestedName: presetName ? String(presetName(value) || "") : "",
            // What it would be filed under, when where it stands says (`presetTags` on the spec).
            suggestedTags: Array.isArray(presetTags) ? presetTags.map(String).filter(Boolean) : [],
            // Whether a preset of this is something other than its value --
            // run settings are a snapshot of several windows -- and so cannot
            // be started from the type's empty default when there is none.
            derivedPreset: Boolean(presetValue),
            // Where the one who opened this asked it to start looking. A copy:
            // the holder seeds its own search from it and edits that.
            query: {
              groups: [...found.grant.query.groups],
              text: found.grant.query.text,
              place: found.grant.query.place ? { ...found.grant.query.place } : null,
              once: Boolean(found.grant.query.once),
            },
          };
        },
        // What a new preset made from this address would hold: the value as
        // it is now, unless the spec says a preset of it is something else --
        // run settings are a snapshot of several windows, not the empty value
        // their loader reads as. null means there is nothing worth keeping.
        // Taken when asked rather than handed out with target(), because it
        // can be large and is only wanted at the moment of saving. A copy,
        // for the same reason set() takes one.
        // Tiles or rows: the way the last picker was left, for the next one (it lives too short to keep it).
        view: () => rememberedPickerView(),
        // Whether a value would be taken here as a preset of it (`presetAccepts` on the spec: an item's
        // presets, only those of its own item type). Without one, every value of the type is.
        accepts: (value) => {
          const found = resolve();
          const accepts = found && found.grant.spec.presetAccepts;
          return !accepts || Boolean(accepts(value));
        },
        rememberView: (view) => rememberPickerView(view),
        capture: () => {
          const found = resolve();
          if (!found) return null;
          const value = found.property.get();
          const kept = found.grant.spec.presetValue ? found.grant.spec.presetValue(value) : value;
          if (kept === null || kept === undefined) return null;
          return typeof kept !== "object" ? kept : JSON.parse(JSON.stringify(kept));
        },
        // A copy, through the property's own accessor, so its coercion and
        // any write hook run as they would for the item's own code. The copy
        // is taken here, at the boundary, because "the library hands out
        // copies" is only true if it is true where the value crosses over --
        // some types hand the same object back when they coerce it.
        // `set`, the same word the property accessor and items:write use for
        // the same act.
        // `from` is the saved value it was taken from ({ id, type }), remembered at the port so that it can
        // be overwritten later; without one the port is no preset's from here on.
        set: (value, from = null) => {
          const found = resolve();
          if (!found) return false;
          const accepts = found.grant.spec.presetAccepts;
          const copy =
            value === null || typeof value !== "object" ? value : JSON.parse(JSON.stringify(value));
          found.property.set(copy);
          if (found.grant.port && (!accepts || accepts(copy))) {
            setPresetOrigin(found.grant.port, from && Number.isFinite(from.id) ? { id: from.id, type: String(from.type) } : null);
          }
          refreshAll();
          return true;
        },
        // The saved value the address was loaded from ({ id, type, name, tags }), or null.
        // A value that is a saved one itself (a person's own app) says so on its spec (`presetOrigin()`: { id, type }).
        origin: () => {
          const found = resolve();
          const own = found && typeof found.grant.spec.presetOrigin === "function" ? found.grant.spec.presetOrigin() : null;
          const origin = own || (found && found.grant.port ? presetOrigin(found.grant.port) : null);
          const kept = origin && savedValue(origin.id);
          return kept && kept.type === origin.type ? { id: kept.id, type: kept.type, name: kept.name, tags: [...(kept.tags || [])] } : null;
        },
      };
    },

    // Reflection over the property system: what value types exist, what
    // parameters each accepts, and who is using them.
    "props:read": () => ({
      // What a value is: its parameters, what it defaults to, and the methods
      // it implements -- which is what decides the controls it can be shown in.
      types: () =>
        presetTypes().map(([name, def]) => ({
          name,
          label: def.label ? presentMessage({ key: def.label }) : name,
          // A list kept as a preset is offered to be chosen, but is not a type to be documented.
          legacy: Boolean(def.legacy || def.listOf),
          icon: def.icon,
          params: def.params || [],
          methods: Object.keys(def.methods || {}),
          defaultControl: def.defaultControl,
          storable: def.storable !== false,
          source: def.source || "core",
          sample: def.sample || {},
          sampleValue: def.defaultValue(def.sample || {}),
          // A way to read the sample that a type's own hook cannot (its default is nothing) is no
          // reason for the listing of types to fail.
          sampleText: (() => {
            try {
              return formatValue({
                type: def.listOf ? "list" : name,
                params: def.listOf ? { ...(def.sample || {}), each: def.defaults.each } : def.sample || {},
                value: def.defaultValue(def.sample || {}),
              });
            } catch (error) {
              return "";
            }
          })(),
          usedBy: propertyUsers(name),
          // Every control this value can be edited with, worked out by method
          // set rather than by name.
          controls: Object.entries(CONTROLS)
            .filter(([, control]) =>
              control.needs.every((method) => typeof (def.methods || {})[method] === "function")
            )
            .map(([controlName]) => controlName),
        })),
      // How a value is edited. A control belongs to the shell, which is what
      // keeps two plugins from inventing two different sliders.
      controls: () =>
        Object.entries(CONTROLS).map(([name, def]) => ({
          name,
          label: def.label ? presentMessage({ key: def.label }) : name,
          needs: [...def.needs],
          params: paramNames(def),
          requiresParams: [...def.requiresParams],
          widget: Boolean(def.widget),
          standalone: Boolean(def.standalone),
          sampleParams: def.sampleParams || null,
          source: def.source || "core",
          why: typeof def.why === "string" ? def.why : "",
          accepts: Object.entries(VALUE_TYPES)
            .filter(([, type]) =>
              def.needs.every((method) => typeof (type.methods || {})[method] === "function")
            )
            .map(([typeName]) => typeName),
        })),
      get(name) {
        return this.types().find((entry) => entry.name === name) || null;
      },
    }),

    // The library. Reading is how a picker fills its list; writing is how the
    // Library item edits a value that every item pointing at it will see, so
    // the two are separate grants.
    // Saved values, by type or by id. There is nothing structural to ask
    // about any more -- no drawers to enumerate -- so this is the whole of
    // reading the library: what is saved of a type, and what one of them is.
    // Services, plugins, history and the clipboard: their modules hand them out whole.
    ...moduleGrants(serverGrants, {
      "services:read": (ctx) => ({
        // The detail of one program, opened as a screen in the window asking: one
        // step further along its path, back where it was by the way back. `host`
        // is the item the details are about (see plugins/services).
        openDetail: (service, host) => {
          if (!ITEM_TYPES["services.detail"]) throw new Error("the services plugin is not loaded");
          return openScreen(ctx.windowId, "services.detail", { props: { service: String(service), host: String(host || "") } });
        },
      }),
    }),
    ...moduleGrants(pluginsGrants),
    ...moduleGrants(operationsGrants),
    ...moduleGrants(clipboardGrants),
    ...moduleGrants(libraryGrants, {
      // What may be taken into a property of this spec: everything saved it would accept unchanged,
      // and what the type offers besides ({ id, name, value }).
      "store:read": { candidates: (spec, options) => candidatesFor(spec, { compatible: Boolean(options && options.compatible), for: options && typeof options.for === "string" ? options.for : "", query: options && typeof options.query === "string" ? options.query : "", suggest: Boolean(options && options.suggest) }) },
      // A picture the page shows from ComfyUI's address (one that does not last) as a data URL, to be
      // kept; anything else as it is.
      "store:write": {
        inline: async (src) =>
          typeof src === "string" && /^\/api\/comfy\/view\?/.test(src) ? blobToDataUrl(await (await fetch(src)).blob()) : src,
      },
    }),

    // Hotkeys, apps and bays: what their modules hand a plugin (<module>Grants), and what
    // render adds -- the guides on screen, for picking and placing.
    ...moduleGrants(hotkeysGrants, {
      "hotkeys:write": {
        // The guides over every control the action can stand in for; resolves
        // to {action, target} for the one clicked, or null.
        pick: (action) => pickHotkeyTarget(action),
        cancelPick: () => exitHotkeyPick(),
      },
    }),
    ...moduleGrants(appsGrants, {
      "apps:write": {
        place: (id) => placeApp(id),
        // The window guides: resolves to the id of the window chosen, or null. With `accepts(windowId)`
        // only the windows it answers true for wear one.
        pickWindow: (accepts) => pickWindow(typeof accepts === "function" ? accepts : null),
      },
    }),
    ...moduleGrants(baysGrants, {}),

    // Every item, not only the connected ones: making items, and writing any
    // property of any of them. A strong permission, for what works on the layout
    // as a whole (an inspector, a preset loader); an item that works with other
    // items is given them by a connection and needs none of this.
    "items:write": (ctx) => ({
      create: (type) => {
        if (!ITEM_TYPES[type]) throw new Error(`unknown item type: ${type}`);
        return createItem(type).id;
      },
      set: (itemId, key, value) => {
        if (getItem(itemId) && !inScope(ctx.itemId, itemId, "set")) recordUse("beyond", ctx.itemId, itemId, "set");
        return writeProperty(ctx.itemId, itemId, key, value);
      },
    }),
  });
  Object.assign(BASE, {
    // Pictures worked on in the page (render/pictures.js): fit, scale, columns, resize. Every item
    // has them: they reach no service and no data, and a plugin's scripts draw on no canvas.
    pictures: () => pictureTools,
    // Reading and writing the properties of the items it reaches -- itself, the
    // items connected to it and what they own, the items it is part of. The
    // ones it does not reach are not there (`get` answers null; `set` refuses).
    items: (ctx) => ({
      get: (id) => {
        const item = itemById(id);
        return item && inScope(ctx.itemId, id, "get") ? itemEntry(ctx, item) : null;
      },
      set: (itemId, key, value) => {
        if (!getItem(itemId)) throw new Error("unknown item: " + itemId);
        forgetEntries();
        if (!inScope(ctx.itemId, itemId, "set")) throw new Error(itemId + " is not connected to " + ctx.itemId);
        return writeProperty(ctx.itemId, itemId, key, value);
      },
      // `payload`: what the action's inputs read from what it was given (its `payload` inputs).
      runAction: (itemId, name, report, payload) => {
        const item = actionTarget(ctx, itemId, name);
        return runAction(item, name, payload, report);
      },
      cancelAction: (itemId, name) => cancelAction(actionTarget(ctx, itemId, name), name),
    }),

    // Driving the apps connected to the item: what they offer to press, set and
    // read (see appSurface in core), and doing it -- and pointing, on screen, at
    // what the connected apps show.
    apps: (ctx) => {
      const connected = (id) => {
        if (!linksInto(ctx.itemId, id)) throw new Error(id + " is not connected to " + ctx.itemId);
        return id;
      };
      // The surface's labels are messages (mount): a plugin is handed them said.
      const said = (label) => (label && typeof label === "object" ? presentMessage(label) : label);
      // What a property ID leads to, where the item may follow it (a connected app's, or its own): null elsewhere.
      const reachable = (address) => {
        if (!address || typeof address.item !== "string" || typeof address.key !== "string") return null;
        const item = getItem(address.item);
        if (!item || (address.item !== ctx.itemId && !linksInto(ctx.itemId, address.item))) return null;
        if (address.itemType && item.type !== address.itemType) return null;
        return portInfo({ item: address.item, key: address.key, path: Array.isArray(address.path) ? address.path : [] });
      };
      return {
        // Data only: what there is, not the way to do it.
        surface: (id) => {
          const found = appSurface(connected(id));
          if (!found) return null;
          return {
            // What is drawn as a button. `hidden` ones -- an app's own stop,
            // which shares a button with its run -- are for `press` only.
            buttons: found.buttons.filter((one) => !one.hidden).map(({ key, label, primary, disabled, node }) => ({ key, label: said(label), primary, disabled, node })),
            inputs: found.inputs.map(({ key, prop, label, kind, defaultKind, spec, wide }) => ({ key, prop, label: said(label), kind, defaultKind, spec, wide: Boolean(wide) })),
            outputs: found.outputs.map(({ key, prop, label, kind, spec, node, display }) => ({ key, prop, label: said(label), kind, spec, node, display: Boolean(display) })),
          };
        },
        // The blocks an app offers a chain (mount's appBlocks): data only, then run by id with the block's fields.
        blocks: (id) => appBlocks(connected(id)).map(({ id: block, from, label, icon, group, fields, target, output }) => ({
          id: block, from, label: said(label), icon, group: said(group), ...(target ? { target } : {}),
          // (`of`: the field whose value says what the output points at -- a layer add's "what it adds".)
          ...(output ? { output: { type: output.type, ...(output.label ? { label: presentMessage({ key: output.label }) } : {}), ...(typeof output.of === "string" && output.of ? { of: output.of } : {}) } } : {}),
          fields: Object.fromEntries(Object.entries(fields).map(([name, spec]) => [name, {
            ...spec,
            ...(spec.label ? { label: presentMessage({ key: spec.label }) } : {}),
            ...(Array.isArray(spec.options) ? { options: spec.options.map((one) => (one && one.label ? { ...one, label: presentMessage({ key: one.label }) } : one)) } : {}),
          }])),
        })),
        runBlock: (id, block, args) => runAppBlock(connected(id), block, args),
        press: (id, key) => pressApp(connected(id), key),
        setInput: (id, key, value, kind) => setAppInput(connected(id), key, value, kind),
        output: (id, key) => readAppOutput(connected(id), key),
        // What an input holds now (a list added to is read, then set whole).
        input: (id, key) => readAppOutput(connected(id), key, "input"),
        // The user points at a control of the connected apps (a button, an input,
        // an output) on their windows; the answer says which. `port`: any card with a grip of theirs (a
        // property, an entry, a layer's node); `node`: a node of one of their layers. Those answer with the
        // port's address ({item, key, path}) and what it is ({label, kind, type}).
        // `accept(answer)`: a port's answer it takes, of those it may ({item, key, path, label, kind, type, holds}).
        // A port's answer says the type of its item too (`itemType`), and the property ID it holds (`holds`: its
        // value, or a named value's of that kind -- a Variable Group's variable).
        pick: async (what, accept = null) => {
          const linked = linksOf(getItem(ctx.itemId)).map((one) => one.to);
          // `property`: an input of theirs, or any port of theirs (a field inside an input: a prompt's weight in a
          // list of prompts). An input answers {item, key}; a port with its path, as `port` does.
          if (what === "property") {
            const found = await pickProperty(linked, "input", (info) => Boolean(info && info.address) && (typeof accept !== "function" || Boolean(accept({ ...info.address, kind: info.kind, type: info.type, holds: heldId(info) }))));
            return found && Array.isArray(found.path) ? { ...found, itemType: getItem(found.item)?.type || "", holds: heldId(portInfo(found)) } : found;
          }
          if (what !== "port" && what !== "node") return pickProperty(linked, what);
          const found = await pickPort((info) => {
            const address = info && info.address;
            if (!address || !linked.includes(address.item)) return false;
            if (what === "node" && !(Array.isArray(address.path) && address.path.length > 0 && isLayerAt(address))) return false;
            return typeof accept !== "function" || Boolean(accept({ ...address, kind: info.kind, type: info.type, holds: heldId(info) }));
          });
          return found ? { ...found, itemType: getItem(found.item)?.type || "", holds: heldId(portInfo(found)) } : found;
        },
        // What a property ID points at, where the item may follow it (a connected app's, or its own): what it is
        // called, the kind and type of its value. Null where it leads nowhere -- an item not connected, gone, or of
        // another type than it was picked on (`itemType`), or a place no longer there.
        port: (address) => {
          if (!address || typeof address.item !== "string" || typeof address.key !== "string") return null;
          const item = getItem(address.item);
          if (!item || (address.item !== ctx.itemId && !linksInto(ctx.itemId, address.item))) return null;
          if (address.itemType && item.type !== address.itemType) return null;
          const port = { item: address.item, key: address.key, path: Array.isArray(address.path) ? address.path : [] };
          const info = portInfo(port);
          return info ? { label: presentMessage(portLabel(port)), kind: info.kind, type: info.type, itemType: item.type, holds: heldId(info) } : null;
        },
        // What a property ID of a connected app holds now (a property, or a place in it); undefined where it leads
        // nowhere.
        read: (address) => {
          const info = reachable(address);
          return info ? info.read() : undefined;
        },
        // Put a value at a property ID of a connected app (a property, or a place in it: an element's field), as the
        // kind it is (`kind`, else the place's own). Whether it was written: false where it leads nowhere or cannot be
        // written.
        write: (address, value, kind = "") => {
          const info = reachable(address);
          if (!info || !info.writable) return false;
          info.write(value, kind || info.kind);
          refreshAll();
          return true;
        },
        // Whether another window's property feeds an input of a connected app (what
        // is set there is overwritten at the next refresh), and the way to stop it.
        fed: (id, key) => isLinkedInto(connected(id), key),
        unfeed: (id, key) => unlinkPort({ item: connected(id), key }),
      };
    },

    // What the user put into the item's own properties (a drag onto its card, or
    // pointing at one): what a property shares -- its type, whether it can be
    // written to, what it is called, a way to read and write it, never where it
    // is -- and having the user point at something to share. Only the item's own
    // properties; the click is the grant.
    props: (ctx) => ({
      shared: (key) => sharedInfo(ctx.itemId, key),
      pick: (key, options) => pickShare(ctx.itemId, key, options),
      unshare: (key) => unsharePort({ item: ctx.itemId, key }),
      // Let go of what one of its own ports follows or shares (a card's "stop
      // following"): the port is an address in this item, a property, an entry or
      // a field of it. Not another item's.
      release: (port) => {
        if (!port || port.item !== ctx.itemId) return false;
        unlinkPort(port);
        unsharePort(port);
        return true;
      },
    }),
  });
  for (const [namespace, factory] of Object.entries(BASE)) registerBaseApi(namespace, factory);
  for (const [name, factory] of Object.entries(BUILT_IN)) {
    if (!(name in NEEDS)) throw new Error(`permission "${name}" says nothing of the services it needs (NEEDS in permissions.js)`);
    registerPermission(name, factory, { needs: NEEDS[name] });
  }
}

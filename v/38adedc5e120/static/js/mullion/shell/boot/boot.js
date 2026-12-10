/* boot: what joins the modules and starts the page (core-modules-proposal,
 * stage 4): the hooks one module fills for another, what an action needs of
 * the screen (items.actionHost), the page's own add button and file input,
 * and the first load (init). */
import { APPS, ICON_PICKER_TYPE, actionsBusy, saveNow, typingNow, onPageShown, location, ITEM_TYPES, PICKER_ITEM_TYPE, ROOT_ID, actionWindow, adopt, allItems, appDef, appItemOf, appOfWindow, appSettingValue, cancelLaunchKeep, clearBays, clearLinks, clearShares, coerceHotkeys, collapseOneWindowFrames, commit, currentFileName, currentItemId, derivesFrom, eachGroup, eachLeaf, findLeaf, forgetFile, forgetIds, freshRoot, getItem, grants, groupOf, hiddenToolsOf, isStandalone, itemApi, launchAppNode, launchNode, layoutRoot, linkSlotsOf, linkedIds, loadLayoutText, mountedItems, noteControl, notify, operationsReady, pinOf, portInfo, portLink, portShare, registerHolder, registerLayoutHook, registerViewHook, render, reseedFrames, retireItem, saved, scheduleLaunchKeep, scheduleSave, screensOf, serviceBlocker, fetchJSON, setItems, setLayoutRoot, setRunText, stageEl, startOperations, wireFrames, wireRender, writable, setLayoutReset, catchUp, registerPickersHook, settings, startRender, clearViewState } from "./deps.js";
import { writeValue } from "./deps.js";

// What boot hears of others: their events, through the bridge (setup).
let on = () => () => {};
export function connectEvents(listen) {
  on = listen;
}

function onLayout(event, fn) {
  return on("layout", event, fn);
}

function onView(fn) {
  return on("render", "change", fn);
}

function onBays(fn) {
  return on("bays", "change", fn);
}

function onPorts(fn) {
  return on("ports", "change", fn);
}

// What an action needs of the screen: the window showing its item, and how
// things are asked, reported and written there (shell/items/actions.js).
// Filled in install; boot fills the slot items.actionHost with it.
export const actionHost = {};

// The joins, once every module is handed in (index.js). The page's own
// listeners only on a page: the modules are also started by the Node tests.
export function install() {
  // Listening to the layout's events (the layout module's, through the bridge).

  // view's, which core.js exported itself before view was a module.

  registerHolder((hold) => {
    eachLeaf(layoutRoot(), (leaf) => leaf.path.forEach(hold));
    eachGroup(layoutRoot(), (group) => screensOf(group).forEach(hold));
    eachGroup(layoutRoot(), (group) => {
      if (group.appItem && getItem(group.appItem)) hold(group.appItem);
    });
  });

  registerLayoutHook("launch", (type, props) => launchNode(type, props));

  on("items", "remove", ({ ids }) => ids.forEach((id) => grants.delete(id)));

  registerLayoutHook("dropFromPath", (item) =>
    (item.type === PICKER_ITEM_TYPE && !grants.has(item.id) && !item.props.type) ||
    (item.type === ICON_PICKER_TYPE && !grants.has(item.id)));

  Object.assign(actionHost, {
    askerOf: (item) => mountedItems.get(actionWindow(item)),
    windowOf: (item) => actionWindow(item),
    serviceBlocker: (service, item) => serviceBlocker(service, item),
    // Room made for the programs an action needs, when Connected Software switches (backend/services.py).
    // Asked only while switching is on (the profile says), so an action is not held up otherwise.
    switchServices: (services) => settings.get("serviceSwitching", false)
      ? fetchJSON("/api/services/switch", { method: "POST", body: { to: services } }).then((body) => body.done || [])
      : null,
    itemApi: (item) => itemApi(item),
    report: (item, message) => {
      const id = actionWindow(item);
      if (id) notify(id, message);
    },
    progress: (item, service, message) => setRunText(item.id, service, message),
    writable: (desc) => {
      const property = desc.property;
      if (!property || desc.readonly || (property.params.read && !property.params.write)) return false;
      const address = property.item && { item: property.item.id, key: property.key };
      const following = address && (portLink(address) || portShare(address));
      return !following || Boolean(following.share && portInfo(address)?.writable);
    },
  });
  // An action that changed something: redraw.

  registerLayoutHook("nodeFields", (saved, node) => {
    if (Array.isArray(saved.hiddenTools)) node.hiddenTools = hiddenToolsOf(saved);
    const pinned = pinOf(saved);
    if (pinned) node.pinned = pinned;
  });

  registerLayoutHook("oldFiles", () => {
    // An app's frame saved before frames said which instance they were: the
    // instance is the first window inside it showing that type -- which is
    // what launched it, since a launch puts the app's own dashboard in it.
    eachGroup(layoutRoot(), (group) => {
      if (group.appItem || !group.defaultItem || group.id === ROOT_ID) return;
      let found = null;
      eachLeaf(group, (leaf) => {
        if (found) return;
        const hit = leaf.path.map(getItem).find((one) => one && one.type === group.defaultItem);
        if (hit) found = hit.id;
      });
      if (found) group.appItem = found;
    });
    // An app's frame from before frames named their app: its main item's
    // built-in app.
    eachGroup(layoutRoot(), (group) => {
      if (group.app || !appItemOf(group)) return;
      const main = getItem(group.appItem);
      if (main && appDef(main.type)) group.app = main.type;
    });
    // An app's frame that holds nothing but the app's own window, of an app
    // that is one window -- how it was saved when it opened as a group of
    // one -- is that window.
    if (layoutRoot()) layoutRoot().children = layoutRoot().children.map((child) => collapseOneWindowFrames(child));
    // And a one-window app's window from then: outside every app's frame,
    // showing a built-in app's type -- that app.
    eachLeaf(layoutRoot(), (leaf) => {
      if (leaf.app || appOfWindow(leaf.id)) return;
      for (let up = groupOf(leaf.id); up; up = groupOf(up.id)) if (appItemOf(up)) return;
      const main = getItem(leaf.path[0]);
      const def = main && ITEM_TYPES[main.type];
      if (isStandalone(def) && !def.partOf && appDef(main.type)) leaf.app = main.type;
    });
  });
  // A group made round a one-window app is a new group (user's choice, 2026-11-16): the
  // window keeps its app, and the group is named nothing but "new group" till it is made one.

  onLayout("restore", ({ phase }) => phase === "before" && cancelLaunchKeep());
  // apps: an app link to an app that is gone follows nothing.
  onLayout("pruned", () => {
    for (const item of allItems()) {
      for (const [key, spec] of linkSlotsOf(item)) {
        if (derivesFrom(spec.type, "list")) {
          const held = linkedIds(item, key, spec);
          const alive = held.filter((id) => getItem(id));
          if (alive.length !== held.length) writeValue(item, key, alive, { by: "boot" });
        } else if (item.props[key] && !getItem(item.props[key])) writeValue(item, key, null, { by: "boot" });
      }
    }
  });

  // apps: an app whose windows moved keeps its new launch layout.
  onLayout("change", () => scheduleLaunchKeep());

  // apps: a link is part of how an app is set out, kept with its layout.
  onPorts((change) => change.links && scheduleLaunchKeep());
  // A share made or let go of is how the app is set out too.
  on("shares", "change", (change) => change.links && scheduleLaunchKeep());

  // apps: the motion setting is the shell's app setting `motionMs`.
  registerViewHook("motionMs", () => appSettingValue("motionMs"));

  onLayout("loaded", () => reseedFrames());

  // operations: design problems are reported, and launch layouts kept, once a layout has been read.
  registerViewHook("ready", () => operationsReady());

  // operations asks what the screen is doing: a halted page saves nothing, a
  // seam being dragged or a typed write under way is not an operation of its own.

  // operations: every change of the layout is recorded and saved.
  onLayout("change", () => scheduleSave({ layout: true }));

  // operations: a folded card is saved with the layout.
  onView((change) => change.save && scheduleSave());

  // operations + apps: a changed app inside an app is saved with the layout and the app around it.
  on("apps", "change", (change) => {
    if (!change || !change.embedded) return;
    scheduleSave();
    scheduleLaunchKeep();
  });

  // operations: a changed bay is saved with the layout.
  onBays((change) => change.touched && scheduleSave());


  // pickers asks: what an app shows (mount), a window's element and showing an
  // item in it (frames), whether a window has a preset button (mount).

  // hotkeys asks frames for an app's frames, the one being worked in first;
  // mount draws the Hotkeys app again when a row with no target changed.

  // mount's, which core.js exported itself before mount was a module.

  // permissions: layout:write `reset` throws the layout away (resetLayout below).
  setLayoutReset(() => resetLayout());

  // mount: its listeners and what it puts into other modules.

  // frames', which core.js exported itself before frames was a module.

  // mount and frames: their listeners and what they put into other modules.
  wireRender();
}

// ---- boot -------------------------------------------------------------
// The file the layout was last saved to or opened from, if any.
export function layoutFileName() {
  return currentFileName();
}

// Throw the layout away and start from the first layout. Reachable through
// layout:write; the shell no longer has a button of its own for it.
export function resetLayout() {
  freshLayout();
  forgetFile();
  commit();
}

function freshLayout() {
  for (const item of allItems()) retireItem(item);
  setLayoutRoot(null);
  setItems([]);
  forgetIds();
  clearLinks();
  clearShares();
  clearBays();
  clearViewState();
  setLayoutRoot(firstLayout());
}

// What stands beside Home at the start, top to bottom. One whose plugin is off
// or not loaded is left out, and Home takes its room.
const FIRST_APPS = ["about.info", "tutorial.guide"];

function firstLayout() {
  const root = freshRoot();
  const beside = FIRST_APPS.filter((id) => appDef(id) && ITEM_TYPES[appDef(id).type]).map((id) => launchAppNode(id));
  if (!beside.length) return root;
  const column = beside.reduceRight((below, above) => ({ type: "split", dir: "col", ratio: 0.5, children: [above, below] }));
  return { ...root, children: [{ type: "split", dir: "row", ratio: 0.5, children: [root.children[0], column] }] };
}

export async function init() {
  // theme-boot.js read the profile before the first paint, and every change
  // since has come through this page's own cache (an update here, or another
  // tab's over the channel), so it is read again only when that first read
  // failed. Asking again here put the first render behind every other request
  // the page had just sent, and a page start sends dozens.
  if (!Object.keys(settings.cache).length) {
    try {
      await settings.refresh();
    } catch {
      /* server unreachable -- fall through to a fresh layout */
    }
  }

  startRender();

  const saved = settings.get("mullion.layout", "");
  if (saved) {
    try {
      adopt(JSON.parse(saved));
    } catch {
      freshLayout();
    }
  } else {
    freshLayout();
  }
  render();
  startOperations();
  watchCode();
}

// The page reads itself again when what it runs has changed under it: the server restarted, or a file
// of the shell or a plugin changed (`/api/control/status` says both). A page left open across an update
// otherwise goes on with the old code -- writes that the new code would make were lost (2026-12-04).
// Only when nothing is lost by it: the change has settled (the same twice in a row), nothing is being
// typed, no action is under way, and the waiting save is written first.
const CODE_CHECK_MS = 10000;
const RELOAD_RETRY_MS = 2000;
function watchCode() {
  if (!/^https?:$/.test(location?.protocol || "")) return;
  let first = null;
  let seen = null;
  let timer = 0;
  const read = async () => {
    try {
      const now = await fetchJSON("/api/control/status");
      return now && typeof now.code === "string" ? `${now.boot}|${now.code}` : null;
    } catch {
      return null;
    }
  };
  let checking = false;
  const check = async () => {
    if (checking) return;
    checking = true;
    clearTimeout(timer);
    const now = await read();
    checking = false;
    if (now && first === null) first = now;
    const settled = now && now !== first && now === seen;
    seen = now;
    if (settled && !typingNow() && !actionsBusy()) {
      await saveNow();
      location.reload();
      return;
    }
    timer = setTimeout(check, now && now !== first ? RELOAD_RETRY_MS : CODE_CHECK_MS);
  };
  // Coming back to the page asks at once: an update is most often made while it is out of sight.
  onPageShown(check);
  check();
}

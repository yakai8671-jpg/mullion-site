// What render asks of the model when the person does something, or before it draws: render
// itself writes nothing (docs/single-dom-module-proposal.md, render deps step 3a). Each entry
// says what it is for; the change itself stays with its owner (layout, ports, apps, operations,
// items).
export function createModelActions(d) {
  const {
    findLeaf, layoutRoot, eachLeaf, currentItemId, screensOf, extendPath, groupOf, setScreens, truncatePath, splitWindow, newWindowId,
    setWindowCollapsed, setLayoutRoot, freshRoot, settleLayout, commit,
    syncLinks, linkPort, unlinkPort, portLink,
    putLink, scheduleLaunchKeep, scheduleSave,
    undoOperation, redoOperation, loadLayoutText, captureOperation, operationsReady,
    runAction, getItem, createItem, allItems, itemsMark, dropItemsSince, writeProps,
    ITEM_TYPES, VALUE_TYPES, APPS, derivesFrom, outerAppFrame, appFramesAround, resolveHotkeyAddress, appDef,
  } = d;
  const actions = {
    // ---- before and after drawing ----
    // The tree made whole (the root frame, the bays, the paths, the items nothing holds).
    settle: () => settleLayout(),
    // The links' values carried, before the bodies that read them are drawn.
    settleLinks: () => syncLinks(),
    // Everyone told the layout changed (render draws it again as one of them).
    redrawLayout: (options) => commit(options),
    // A bay drawn on its own: the layout is kept as if it had been committed.
    keepLayout() {
      scheduleSave();
      scheduleLaunchKeep();
    },
    // An item changed in a way nobody recorded: an undo step for it, and a save soon.
    recordStep() {
      if (operationsReady()) captureOperation();
    },
    saveSoon: () => scheduleSave(),

    // ---- windows and screens ----
    // The window showing an item, opened if it was folded; null when none shows it.
    unfoldWindowOf(itemId) {
      let found = null;
      eachLeaf(layoutRoot(), (leaf) => {
        if (!found && currentItemId(leaf) === itemId) found = leaf;
      });
      if (found && found.collapsed) {
        setWindowCollapsed(found.id, false);
        commit();
      }
      return found;
    },
    // An item opened on top of what a window shows: true when it is (or was already) shown, null
    // where it cannot be. Within a group's screens only: a group showing its windows has no item
    // of its own to open something from.
    openOnTop(windowId, itemId) {
      const leaf = findLeaf(windowId);
      if (!leaf || !getItem(itemId)) return null;
      if (currentItemId(leaf) === itemId) return true;
      if (leaf.type === "group") return screensOf(leaf).length ? actions.pushScreen(leaf.id, itemId) : null;
      if (leaf.type !== "leaf") return null;
      return extendPath(windowId, itemId);
    },
    // A screen put on top of a group's.
    pushScreen(groupId, itemId) {
      const group = findLeaf(groupId);
      if (!group || group.type !== "group") return false;
      setScreens(group, [...screensOf(group), itemId]);
      commit();
      return true;
    },
    // The top screen taken away: a group's, or a window's last step.
    popScreen(windowId) {
      const leaf = findLeaf(windowId);
      if (leaf && leaf.type === "group") {
        if (!screensOf(leaf).length) return false;
        setScreens(leaf, screensOf(leaf).slice(0, -1));
        commit();
        return true;
      }
      if (!leaf || leaf.type !== "leaf" || leaf.path.length < 2) return false;
      truncatePath(windowId, leaf.path.length - 2);
      return true;
    },
    // Back to step `index` of a window's path.
    backTo: (windowId, index) => truncatePath(windowId, index),
    // What is on top of a window into a window of its own beside it, and this one back a step.
    detachTop(windowId) {
      const node = findLeaf(windowId);
      if (!node || node.type !== "leaf") return false;
      // The window is made first and the path shortened after: a screen lives only as long as
      // something shows it.
      if (!splitWindow(windowId, "right", { type: "leaf", id: newWindowId(), path: [currentItemId(node)] })) return false;
      truncatePath(windowId, node.path.length - 2);
      return true;
    },
    // A frame and the groups around it up to the stage that are folded, for opening what the
    // person sees as one bar; null for the stage itself or no such frame.
    closedAround(id) {
      const node = findLeaf(id);
      if (!node || node === layoutRoot()) return null;
      const around = [node];
      for (let group = groupOf(id); group && group !== layoutRoot(); group = groupOf(group.id)) around.push(group);
      return around.filter((one) => one.collapsed).map((one) => one.id);
    },
    // Several folded frames opened at once.
    openFolded(ids) {
      for (const id of ids) setWindowCollapsed(id, false);
      commit({ keep: true, inPlace: true });
    },
    // A screen of `type` whose own fields the shell sets (not offered as editors).
    prepareOwnScreen(type, props, by) {
      const screen = createItem(type, null);
      writeProps(screen, props, by);
      return screen;
    },
    // A layout begun from nothing (the empty stage's add button).
    newLayout() {
      if (layoutRoot()) return false;
      setLayoutRoot(freshRoot());
      commit();
      return true;
    },
    // A window put in the room the stage has left over (everything there folded): the stage's default
    // item, beside all of it, taking that room.
    addToRoom() {
      const root = layoutRoot();
      if (!root) return false;
      const fresh = freshRoot().children[0];
      const content = root.children[0];
      root.children[0] = content ? { type: "split", dir: "row", ratio: 0.5, children: [content, fresh] } : fresh;
      commit();
      return true;
    },
    openLayoutText: (text, name) => loadLayoutText(text, name),
    undo: () => undoOperation(),
    redo: () => redoOperation(),

    // ---- links ----
    // The app link the person dropped on a guide.
    chooseLink: (item, option) => putLink(item, option),
    // A link made by carrying a value onto a place that answered with a property to follow.
    linkCarried: (to, from) => linkPort(to, from),
    // A port's link let go, if it has one.
    unlinkIfLinked(port) {
      if (port && portLink(port)) unlinkPort(port);
    },

    // ---- hotkeys ----
    // The action a key runs in a window, as a function, or null when it runs none.
    // The keys an app declares: asked of the app nearest the window first, then of the ones round it
    // (an app inside an app by the type it opens, its declaration being that type's), else of the
    // item's own type.
    hotkeyAction({ windowId, item, def, combo }) {
      const declared = (frame) => APPS[frame.app]?.hotkeys || (appDef(frame.app)?.embedded ? APPS[appDef(frame.app).type]?.hotkeys : null);
      const asked = appFramesAround(windowId).map((frame) => [frame, declared(frame)]).filter(([, list]) => list && list.length);
      if (!asked.length) asked.push([outerAppFrame(windowId), APPS[item.type]?.hotkeys || []]);
      for (const [outer, hotkeys] of asked) for (const binding of hotkeys) {
        if (binding.key !== combo) continue;
        if (outer && binding.at !== "self") {
          const winId = resolveHotkeyAddress(outer, binding.at);
          const leaf = winId ? findLeaf(winId) : null;
          const target = leaf && leaf.type === "leaf" ? getItem(leaf.path[0]) : null;
          const targetDef = target && ITEM_TYPES[target.type];
          if (target && targetDef && Object.hasOwn(targetDef.actions || {}, binding.action)) return () => runAction(target, binding.action);
        } else if (binding.at === "self" && Object.hasOwn(def.actions || {}, binding.action)) {
          return () => runAction(item, binding.action);
        }
      }
      return null;
    },

    // ---- the body check at start-up ----
    // One item of every type, made to have its bodies built and gone again afterwards.
    bodyProbes() {
      const before = itemsMark();
      const probes = [];
      const skipped = [];
      for (const type of Object.keys(ITEM_TYPES)) {
        const mark = allItems().length;
        try {
          createItem(type);
        } catch {
          skipped.push(type);
        }
        probes.push(...allItems().slice(mark));
      }
      return {
        probes,
        skipped,
        // Stored properties seeded from what their types say a typical value is (so a list has
        // an entry to be drawn); on the second pass every switch on as well.
        seed(item, pass) {
          const def = ITEM_TYPES[item.type];
          const bare = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) ? !v.length : typeof v === "object" && Object.values(v).every(bare));
          for (const [key, spec] of Object.entries(def.properties || {})) {
            if (spec.read || spec.link || derivesFrom(spec.type, "ref")) continue;
            const sample = (VALUE_TYPES[spec.type] || {}).sample;
            const seed = sample && "default" in sample ? sample.default : undefined;
            if (!bare(seed) && bare(spec.default)) writeProps(item, { [key]: JSON.parse(JSON.stringify(seed)) }, "mount");
          }
          if (pass === 1) {
            for (const [key, spec] of Object.entries(def.properties || {})) {
              if (!spec.read && !spec.link && derivesFrom(spec.type, "boolean")) writeProps(item, { [key]: true }, "mount");
            }
          }
        },
        // The probes were never there.
        done: () => dropItemsSince(before),
      };
    },
  };
  // Taken apart by those it is handed to (deps), so no entry may lean on `this`.
  return actions;
}

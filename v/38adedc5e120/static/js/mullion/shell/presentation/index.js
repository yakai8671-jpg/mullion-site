import { observeInvalidations } from "./invalidation.js";
import { isVideoSource, staticValue, backLabel, linkSummary, boundProperty, ownPropertyRows } from "./content.js";
import { itemCrumb, windowBreadcrumbs, groupBreadcrumbs, groupName } from "./breadcrumbs.js";
import { frameTitleInfo, groupTitleInfo, framePatchInfo, baySlotInfo, placementGuidesInfo, windowModeText } from "./frame-presentation.js";

import { createLanguageTracker } from "./language.js";
import { windowPropertyInfo, frameMessage, propertyUsers } from "./window-properties.js";
import { linkGuideInfo, selectionPrompt, windowPickInfo, bayPickInfo, hotkeyPickInfo } from "./selection.js";
import { createChecks } from "./checks.js";
import { tooLargeText, pictureMime } from "./media-presentation.js";
import { frameView, bayAxisOf, stageView, shapeOf, nodeView } from "./frame-view.js";
import { createTreeFacts } from "./tree-facts.js";
import { createBayFacts } from "./bay-facts.js";
import { createAppFacts } from "./app-facts.js";
import { createPortFacts } from "./port-facts.js";

// Assemble translated window presentation without access to the page.
export default {
  setup(ctx) {
    const { appDef, APP_SETTINGS, appSettingValue, appOfWindow, appItemOf, defaultItemFor, linksOf } = ctx.use("apps");
    const { WINDOW_SETTINGS_TYPE, inferredAppOf } = ctx.use("mount");
    const { t, language } = ctx.use("i18n");
    // A message for the person: a text as it is, { key, args } translated now (an arg may be a
    // message too), or a list of messages said one after another. Modules below the screen say
    // things this way and need no translations.
    const said = (m) => (Array.isArray(m) ? m.map(said).join("") : m && typeof m === "object" && m.key ? t(m.key, Object.fromEntries(Object.entries(m.args || {}).map(([k, v]) => [k, said(v)]))) : m == null ? "" : String(m));
    // What items calls an item and its properties is a message: said here, for every use below.
    const itemLabel = (id) => said(items.itemLabel(id));
    const itemProperties = (item, api) => items.itemProperties(item, api).map((desc) => Object.assign(desc, { label: said(desc.label) }));
    // items says its words (labels, an action's questions and status) through this.
    ctx.fill("items.say", said);
    ctx.fill("sources.say", said);
    const languageTracker = createLanguageTracker(language);
    const items = ctx.use("items");
    const { getItem, itemIcon } = items;
    const { locate, mediaOfName } = ctx.use("media");
    const { formatBytes, optionsOf } = ctx.use("properties");
    const { formatValue, adaptDescriptor } = ctx.use("values");
    const { knownType, ROOT_DEFAULT_ITEM, screensOf, DIRECTIONS, currentItemId, layoutRoot, groupOf, findParent, findNodeParent, nodeId, findNode, ratioOf, groupContent, findLeaf, leafIds, describeNode, eachGroup, eachLeaf } = ctx.use("layout");
    const { ancestorsOf, edgeFrames, seamSegments } = ctx.use("seams");
    const { bayRecord, bayOf, activeSash, isSlotLeaf, BAY_SLIDES, bayFrame, bayName, sashName } = ctx.use("bays");
    const { stashedNode, outerAppFrame } = ctx.use("hotkeys");
    const { ITEM_TYPES, CONTROLS, VALUE_TYPES, paramNames, isStandalone } = ctx.use("registry");
    const checks = createChecks({ ITEM_TYPES, CONTROLS, paramNames });
    observeInvalidations({
      values: fn => ctx.on("values", "changed", fn),
      items: fn => ctx.on("items", "change", fn),
      ports: fn => ctx.on("ports", "change", fn),
      shares: fn => ctx.on("shares", "change", fn),
      sources: fn => ctx.on("sources", "change", fn),
      apps: fn => ctx.on("apps", "change", fn),
      bays: fn => ctx.on("bays", "change", fn),
      hotkeys: fn => ctx.on("hotkeys", "change", fn),
      server: fn => ctx.on("server", "change", fn),
    }, ctx.emitter());
    const groupDeps = { appDef, knownType, rootDefaultItem: ROOT_DEFAULT_ITEM, itemTypes: ITEM_TYPES, t };
    const presentGroupName = (group) => groupName(group, groupDeps);
    const crumbsDeps = { getItem, itemIcon, itemTypes: ITEM_TYPES, t, appDef, screensOf, groupLabel: presentGroupName };
    // What a function of presentation is handed for a node: its id, the layout's node, or a view
    // made by presentNode (looked up again by its id).
    const resolve = (x) => (typeof x === "string" ? findNode(x) : x && x.view ? findNode(x.id) : x);
    const NODE_FIRST = new Set(["allCollapsed", "mixedAxes", "seamBeyond", "seamRelay", "seamBandShown", "expandDirections", "splitPath", "contextOfSplit", "contextFor", "stageContext", "splitChildContext"]);
    const rawFacts = createTreeFacts({ layoutRoot, findParent, findNodeParent, groupContent, ancestorsOf, edgeFrames, DIRECTIONS });
    const treeFacts = Object.fromEntries(Object.entries(rawFacts).map(([name, fn]) => [name, NODE_FIRST.has(name) ? (first, ...rest) => fn(resolve(first), ...rest) : fn]));
    const frameDeps = { layoutRoot, groupOf, findParent, screensOf, knownType, ROOT_DEFAULT_ITEM, bayRecord, bayOf, activeSash, isSlotLeaf, BAY_SLIDES, appDef, itemTypes: ITEM_TYPES, t, said, bayName, sashName, frameTitleInfo, groupTitleInfo, baySlotInfo, nodeId, ratioOf, groupContent, seamSegments, leafIds, currentItemId };
    const all = {
      isVideoSrc: src => isVideoSource(src, locate),
      // `target` is a node's id, or (until render walks by id everywhere) the node itself.
      presentFrame: (target, options) => {
        const node = resolve(target);
        return node ? frameView(node, options, frameDeps) : null;
      },
      ...createPortFacts({ ...ctx.use("ports"), portLabel: (port) => said(ctx.use("ports").portLabel(port)), types: VALUE_TYPES, t }),
      presentNodeId: (x) => (x && x.view ? x.id : nodeId(resolve(x))),
      // A node as plain facts (by id, node or view), or null.
      presentNode: (target) => nodeView(resolve(target), { nodeId, ratioOf, layoutRoot, groupContent }),
      // The node a node stands in (as a view) and its place there, or null for the stage.
      presentParent(target) {
        const node = resolve(target);
        const found = node && findParent(nodeId(node));
        if (!found || !found[0]) return null;
        return { parent: nodeView(found[0], { nodeId, ratioOf, layoutRoot, groupContent }), index: found[1] };
      },
      // The group a window is worked in: the nearest frame around the focused window launched
      // from an item that is still there (apps keeps that app's layout), as a view, or null.
      presentWorkingFrame(windowId) {
        let group = windowId ? groupOf(windowId) : null;
        while (group && !(group.appItem && getItem(group.appItem))) group = groupOf(group.id);
        return group ? nodeView(group, { nodeId, ratioOf, layoutRoot, groupContent }) : null;
      },
      presentStage: () => stageView({ layoutRoot, nodeId, leafIds, eachGroup }),
      // The shape of the stage, or of a part of it (an id or, until render holds none, a node).
      presentShape: (target) => shapeOf(target === undefined ? layoutRoot() : resolve(target), { screensOf }),
      // What a window shows under any settings screens stacked on it (an item id, or "").
      presentShownBeneath(windowId) {
        const leaf = windowId && findLeaf(windowId);
        for (const itemId of [...((leaf && leaf.path) || [])].reverse()) {
          const item = getItem(itemId);
          if (item && item.type !== WINDOW_SETTINGS_TYPE) return item.id;
        }
        return "";
      },
      // The windows whose path shows an item.
      presentWindowsShowing(itemId) {
        const out = [];
        eachLeaf(layoutRoot(), (leaf) => leaf.path.includes(itemId) && out.push(leaf.id));
        return out;
      },
      ...createAppFacts({ resolve, settingsType: WINDOW_SETTINGS_TYPE, inferredAppOf, layoutRoot, groupOf, ratioOf, describeNode, currentItemId, appDef, appOfWindow, appItemOf, defaultItemFor, linksOf, getItem, itemTypes: ITEM_TYPES, isStandalone }),
      ...createBayFacts({ said, bayName, bayRecord, bayFrame, bayOf, isSlotLeaf, findLeaf, leafIds, currentItemId, stashedNode, outerAppFrame, groupOf, appDef, groupName: presentGroupName, itemLabel }),
      // How the page looks for the profile: its language, theme and skin (a value nothing can
      // draw any more falls back to the default, apps' appSettingValue).
      presentPageLook: () => ({ lang: appSettingValue("language"), theme: appSettingValue("theme"), skin: appSettingValue("skin") }),
      ...treeFacts,
      presentBayAxis: (frame) => bayAxisOf(resolve(frame), { bayRecord, BAY_SLIDES, findParent }),
      presentTooLarge: (size, max) => tooLargeText(size, max, { t, formatBytes }),
      pictureMime: (file) => pictureMime(file, { mediaOfName, locate }),
      presentOptions: optionsOf,
      // A descriptor read and written through a value adapter; a write it refuses is said in words.
      presentAdapted: (desc, adapter, say) => adaptDescriptor(desc, adapter, (message) => say(t("mu.control.conversionWriteError", { message }))),
      presentStaticValue: desc => staticValue(desc, formatValue),
      presentItemLabel: itemLabel,
      // A message for the person: a text as it is, or { key, args } translated now (an arg may be
      // such a message too). Modules below say things this way and need no translations.
      presentMessage: said,
      // What a port is called where somebody reads it (ports' portLabel, said).
      presentPortLabel: (port) => said(ctx.use("ports").portLabel(port)),
      presentBackLabel: (previous, group) => backLabel(previous, group, itemLabel, t),
      presentLinkSummary: links => linkSummary(links, itemLabel, t),
      presentBoundProperty: (item, api, key) => boundProperty(item, api, key, itemProperties),
      presentOwnPropertyRows: (item, api) => ownPropertyRows(item, api, itemProperties),
      presentWindowBreadcrumbs: (leaf) => windowBreadcrumbs(resolve(leaf), crumbsDeps),
      presentGroupBreadcrumbs: (group, held) => groupBreadcrumbs(resolve(group), held, crumbsDeps),
      presentGroupName: (group) => presentGroupName(resolve(group)),
      presentFrameTitle: (node, options) => frameTitleInfo(node, { ...options, t }),
      presentGroupTitle: (held, app) => groupTitleInfo(held, app, { itemTypes: ITEM_TYPES, t }),
      presentFramePatch: (pinned, directions) => framePatchInfo(pinned, directions, t),
      presentBaySlot: (sashName) => baySlotInfo(sashName, t),
      presentPlacementGuides: () => placementGuidesInfo(DIRECTIONS, t),
      presentWindowMode: (mode, params = {}) => windowModeText(mode, params, t),
      presentLinkGuide: (source, name) => linkGuideInfo(itemCrumb(source, crumbsDeps).label, name, t),
      presentPickPrompt: (kind) => selectionPrompt(kind, t),
      presentPickWindow: (target) => { const node = resolve(target); return windowPickInfo(node.id, node.type === "group" ? presentGroupName(node) : itemCrumb(currentItemId(node), crumbsDeps).label); },
      presentPickBay: (id, name) => bayPickInfo(id, name, t),
      presentPickHotkey: (action, target, label, actionLabel) => hotkeyPickInfo(action, target, label, actionLabel, t),
      propertyUsers: (typeName) => propertyUsers(typeName, ITEM_TYPES, APP_SETTINGS),
      presentWindowProperties: (facts) => windowPropertyInfo(facts, t),
      presentFrameMessage: (kind, params = {}) => frameMessage(kind, params, t),
      startPresentationLanguage: () => languageTracker.start(),
      // A language change also asks every source again: what a plugin's source reader made
      // with its t (Home's groups and apps, say) is in the words of the language before.
      presentationLanguageChanged: () => {
        const changed = languageTracker.changed();
        if (changed) ctx.use("sources").staleSources();
        return changed;
      },
      ...checks,
    };
    // What is handed out: the ways into the tree and the words, and the rest by what it is about
    // (render-surface-proposal.md). module.json `members` says what each holds.
    const pick = (names) => Object.fromEntries(names.map((name) => [name, all[name]]));
    return {
      presentFrame: all.presentFrame,
      presentNode: all.presentNode,
      presentParent: all.presentParent,
      presentMessage: all.presentMessage,
      presentPortLabel: all.presentPortLabel,
      presentFrameMessage: all.presentFrameMessage,
      startPresentationLanguage: all.startPresentationLanguage,
      presentationLanguageChanged: all.presentationLanguageChanged,
      presentPageLook: all.presentPageLook,
      propertyUsers: all.propertyUsers,
      treeFacts: pick(["allCollapsed", "seamRelay", "seamBandShown", "neighbourSide", "expandDirections", "splitPath", "splitAtPath", "contextFor", "stageContext", "splitChildContext", "presentNodeId", "presentBayAxis", "presentStage", "presentShape"]),
      frameFacts: pick(["presentWindowBreadcrumbs", "presentGroupBreadcrumbs", "presentGroupName", "presentFrameTitle", "presentFramePatch", "presentWindowMode", "presentWindowProperties", "presentWindowFacts", "presentWindowName", "presentWindowExists", "presentWindowBay", "presentInApp", "presentAppFrameOf", "presentTint", "presentGroupTint", "presentItemLinks", "presentWindowsShowing", "presentShownBeneath", "presentWorkingFrame", "presentBay"]),
      pickFacts: pick(["presentPlacementGuides", "presentLinkGuide", "presentPickPrompt", "presentPickWindow", "presentPickBay", "presentPickHotkey"]),
      checks: pick(["designProblems", "runtimeProblems", "designProblem", "sectionToolsProblem", "noSectionsIn", "cardPortProblem", "checkNodes", "checkBeforeDraw", "setCheckHelpers", "setBuildingType", "setDesignHandler"]),
      valueFacts: pick(["presentStaticValue", "presentBoundProperty", "presentOwnPropertyRows", "presentOptions", "presentAdapted", "presentTooLarge", "pictureMime", "isVideoSrc", "presentPort", "presentLinkSummary", "presentBackLabel", "presentItemLabel"]),
    };
  },
};

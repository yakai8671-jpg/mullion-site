/* render: the one module that draws the shell and takes the page's input
 * (docs/single-dom-module-proposal.md). It grows part by part: the port drag first
 * (2026-11-13), then the window-item connection, the shell's controls and parts; the
 * window frames, the pickers and the node drawing move in next. */
import { connect, TITLE_TOOLS, hiddenToolsOf } from "./deps.js";
import * as portdrag from "./portdrag.js";
import * as view from "./view.js";
import * as overlay from "./overlay.js";
import * as pagesettings from "./pagesettings.js";
import * as problempage from "./problempage.js";
import * as chrome from "./chrome.js";
import * as nodekinds from "./nodekinds.js";
import * as descriptors from "./descriptors.js";
import * as frames from "./frames.js";
import * as pickers from "./pickers.js";
import * as items from "./items.js";
import * as parts from "./parts.js";
import * as textfeatures from "./textfeatures.js";
import * as controls from "./controls.js";
import { pictureTools } from "./pictures.js";
import { look } from "./look.js";
import { markup } from "./markup.js";
import { mediaPlayer } from "./mediaplayer.js";
import { pageOf } from "./page.js";
import { listenPage, followPointer, openMenu, openInfo, closeInfo, typingNow, onPageShown } from "./pageaccess.js";
import { wireRender, whenPageReady, showOnPage, loadingScreen } from "./install.js";
import meta from "./module.json" with { type: "json" };

// The shell's own controls and parts register themselves as render starts.
const drawn = [parts, textfeatures, controls];
const { connectEvents: connectViewEvents, registerWithOthers: registerView, ...viewApi } = view;
const all = { pictureTools, look, markup, mediaPlayer, listenPage, followPointer, openMenu, openInfo, closeInfo, typingNow, onPageShown, ...viewApi, ...nodekinds, ...descriptors, ...overlay, ...pagesettings, ...problempage, ...chrome, ...frames, ...pickers, ...portdrag, ...items, wireRender, whenPageReady, showOnPage, loadingScreen };
for (const file of drawn) for (const [name, value] of Object.entries(file)) if (name !== "install") all[name] = value;
// What boot calls: the screen started (the frames, the theme, the page's words), and what the
// screen remembers of the cards (folds, sizes, control states, opening cards) forgotten with a layout.
all.startRender = () => {
  frames.startFrames();
  pagesettings.applyTheme();
  pagesettings.applyTranslations();
};
all.clearViewState = () => {
  for (const kept of [all.foldedLists, all.cardSizes, all.controlStates, all.openingCards]) kept.clear();
};
const api = Object.fromEntries(meta.api.map((name) => [name, all[name]]));

export default {
  setup(ctx) {
    connect({
      interaction: ctx.use("interaction"),
      i18n: ctx.use("i18n"),
      items: ctx.use("items"),
      layout: ctx.use("layout"),
      library: ctx.use("library"),
      mount: ctx.use("mount"),
      operations: ctx.use("operations"),
      page: pageOf(),
      preload: ctx.use("preload"),
      presentation: ctx.use("presentation"),
      registry: ctx.use("registry"),
      on: (module, event, fn) => ctx.on(module, event, fn),
    });
    // The node drawing first (view.js): its events, what it puts into others, and
    // what it fills: a server that cannot open its data says why on its own page,
    // and what operations tells the person is a toast. The theme follows the profile.
    const emit = ctx.emitter();
    connectViewEvents((event, change) => {
      emit(event, change);
      if (event === "change") items.viewChanged(change);
    }, (module, event, fn) => ctx.on(module, event, fn));
    registerView();
    ctx.fill("server.problem", () => all.reloadPage());
    ctx.fill("operations.notice", (message) => pagesettings.toast(message));
    ctx.on("presentation", "invalidate", (change) => change.scope === "theme" && pagesettings.applyTheme());
    // The window frames find their page elements and take their events first.
    frames.findPageElements();
    frames.connectEvents(ctx.emitter(), (module, event, fn) => ctx.on(module, event, fn));
    for (const [slot, fn] of Object.entries(pickers.fileEnvironment)) ctx.fill(`files.${slot}`, fn);
    for (const file of drawn) if (file.install) file.install();
    items.connectItemEvents((module, event, fn) => ctx.on(module, event, fn));
    // What other modules ask of the screen (their slots): frames' and the window-item connection's answers.
    for (const [target, fn] of Object.entries({ ...frames.slotFills(), ...items.slotFills() })) ctx.fill(target, fn);
    // Grouped by who takes them (module.json members): the parts a plugin's core is given by
    // name, and the guides on screen for placing and picking.
    const pick = (names) => Object.fromEntries(names.map((name) => [name, all[name]]));
    return { ...api, TITLE_TOOLS, hiddenToolsOf, pluginParts: pick(["mediaPlayer", "attachPort", "attachSink", "askNear", "setPresetOpener", "itemDefaultPreset", "refreshItems", "setKindNodes", "kindNodes", "applyButton", "diffChildren", "setValue", "stepperButton", "paintCardTools", "releaseTool", "openValuePicker", "openLayerAdd", "pickPlace", "openIconPicker", "iconNames", "NODES", "row", "foldedLists", "foldChanged", "foldIcon", "foldBody", "cardIsShrunk", "setCardShrunk", "animateCardResize", "setCardSizeClass", "listCard", "fitCardHead", "hintButton", "paintStatusRow", "makePortBadge", "syncPortBadge", "showOverlay", "hideOverlay", "overlayCounts", "reloadPage", "listenPage", "followPointer", "openMenu", "openInfo", "closeInfo", "look", "markup"]), guides: pick(["enterPlaceMode", "exitPlaceMode", "placeApp", "placeAlone", "pickWindow", "pickHotkeyTarget", "exitHotkeyPick", "pickProperty", "pickShare", "pickPort", "openGrantScreen", "rememberPickerView", "rememberedPickerView", "showSpotlight", "hideSpotlight"]) };
  },
};

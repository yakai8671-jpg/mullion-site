/* What this module uses of other modules, handed in by setup (index.js). */
export let ACTIONS;
export let API_VERSIONS;
export let CONTROLS;
export let ITEM_FACTORIES;
export let LIVE_PROVIDERS;
export let ITEM_TYPES;
export let PERMISSIONS;
export let SKINS;
export let VALUE_TYPES;
export let bindSpec;
export let buildPlugin;
export let buildSideCard;
export let cardFrame;
export let partGrip;
export let partButton;
export let partEmpty;
export let partSlider;
export let partPager;
export let paintPager;
export let cardBar;
export let cardBarRow;
export let cardPortOf;
export let controlCardHead;
export let core;
export let describe;
export let describeProperty;
export let groupingOf;
export let groupsIn;
export let groupsOf;
export let tagsIn;
export let paramNames;
export let propertyGroupOf;
export let registerAction;
export let registerApp;
export let registerControl;
export let registerItemFactory;
export let registerLiveProvider;
export let registerItemType;
export let registerPermission;
export let registerSkin;
export let registerSource;
export let SOURCES;
export let registerTranslations;
export let registerValueType;
export let setRegistrationSource;
export let syncCardHead;
export let unexplainedControls;
export let addStylesheet;

export let fetchJSON;
export let grantApi;
export let qs;
export let hasService;
export let permissionNeeds;

export function connect(apis) {
  ({ fetchJSON, qs, hasService } = apis.server);
  ({ grantApi, permissionNeeds } = apis.registry);
  ({ addStylesheet } = apis.render);
  ({ registerTranslations } = apis.i18n);
  // What a plugin's `core` is made of: every module's surface (plugins.js keeps
  // it to the names a plugin may take, OPEN and GUARDED).
  // render's parts for plugins are one of its api names (module.json members): in core by their own names.
  core = Object.assign({}, ...Object.values(apis), apis.render.pluginParts);
  // A port's label is a message (ports' portLabel): a plugin is handed it said.
  const said = (found) => found && found.label !== undefined ? { ...found, label: apis.presentation.presentMessage(found.label) } : found;
  core.portLink = (port) => said(apis.ports.portLink(port));
  // What items and mount tell the person are messages too: a property's name, what a run says.
  core.itemProperties = (item, api) => apis.items.itemProperties(item, api).map(said);
  core.runText = (itemId, service) => apis.presentation.presentMessage(apis.mount.runText(itemId, service));
  core.portInfo = (port) => said(apis.ports.portInfo(port));
  // The rows of a value's fields, named in the screen's words.
  core.fieldRows = (port, options = {}) => apis.ports.fieldRows(port, { t: apis.i18n.t, ...options });
  ({ ACTIONS, CONTROLS, ITEM_FACTORIES, LIVE_PROVIDERS, ITEM_TYPES, PERMISSIONS, SKINS, VALUE_TYPES, bindSpec, describe, describeProperty, paramNames, registerAction, registerApp, registerControl, registerItemFactory, registerLiveProvider, registerItemType, registerPermission, registerSkin, registerSource, SOURCES, registerValueType, setRegistrationSource, unexplainedControls } = apis.registry);
  ({ buildSideCard, cardBar, cardBarRow, cardPortOf, syncCardHead, cardFrame, partGrip, partButton, partEmpty, partSlider, partPager, paintPager } = apis.render);
  ({ buildCardHead: controlCardHead } = apis.render);
  ({ groupingOf, groupsIn, groupsOf, tagsIn, groupOf: propertyGroupOf } = apis.properties);
  ({ API_VERSIONS, buildPlugin } = apis.build);
}

import { createBridge } from "./bridge.js";
/* Every core module, for boot and tests: [module.json, index.js default].
 * The only file besides the modules' own that imports a module's files, and,
 * with startShell, the only one that starts them. */
import envMeta from "./env/module.json" with { type: "json" };
import env from "./env/index.js";
import preloadMeta from "./preload/module.json" with { type: "json" };
import preload from "./preload/index.js";
import serverMeta from "./server/module.json" with { type: "json" };
import server from "./server/index.js";
import i18nMeta from "./i18n/module.json" with { type: "json" };
import i18n from "./i18n/index.js";
import grantsMeta from "./grants/module.json" with { type: "json" };
import grants from "./grants/index.js";
import mediaMeta from "./media/module.json" with { type: "json" };
import media from "./media/index.js";
import historyMeta from "./history/module.json" with { type: "json" };
import history from "./history/index.js";
import libraryMeta from "./library/module.json" with { type: "json" };
import library from "./library/index.js";
import valuesMeta from "./values/module.json" with { type: "json" };
import values from "./values/index.js";
import registryMeta from "./registry/module.json" with { type: "json" };
import registry from "./registry/index.js";
import itemsMeta from "./items/module.json" with { type: "json" };
import items from "./items/index.js";
import layoutMeta from "./layout/module.json" with { type: "json" };
import layout from "./layout/index.js";
import carryMeta from "./carry/module.json" with { type: "json" };
import carry from "./carry/index.js";
import portsMeta from "./ports/module.json" with { type: "json" };
import ports from "./ports/index.js";
import sharesMeta from "./shares/module.json" with { type: "json" };
import shares from "./shares/index.js";
import baysMeta from "./bays/module.json" with { type: "json" };
import bays from "./bays/index.js";
import appsMeta from "./apps/module.json" with { type: "json" };
import apps from "./apps/index.js";
import filesMeta from "./files/module.json" with { type: "json" };
import files from "./files/index.js";
import operationsMeta from "./operations/module.json" with { type: "json" };
import operations from "./operations/index.js";
import hotkeysMeta from "./hotkeys/module.json" with { type: "json" };
import hotkeys from "./hotkeys/index.js";
import sourcesMeta from "./sources/module.json" with { type: "json" };
import sources from "./sources/index.js";
import seamsMeta from "./seams/module.json" with { type: "json" };
import seams from "./seams/index.js";
import presentationMeta from "./presentation/module.json" with { type: "json" };
import presentation from "./presentation/index.js";
import interactionMeta from "./interaction/module.json" with { type: "json" };
import interaction from "./interaction/index.js";
import renderMeta from "./render/module.json" with { type: "json" };
import render from "./render/index.js";
import mountMeta from "./mount/module.json" with { type: "json" };
import mount from "./mount/index.js";
import propertiesMeta from "./properties/module.json" with { type: "json" };
import properties from "./properties/index.js";
import clipboardMeta from "./clipboard/module.json" with { type: "json" };
import clipboard from "./clipboard/index.js";
import pluginsMeta from "./plugins/module.json" with { type: "json" };
import plugins from "./plugins/index.js";
import permissionsMeta from "./permissions/module.json" with { type: "json" };
import permissions from "./permissions/index.js";
import bootMeta from "./boot/module.json" with { type: "json" };
import boot from "./boot/index.js";
import buildMeta from "./build/module.json" with { type: "json" };
import build from "./build/index.js";

export const MODULES = [
  [envMeta, env],
  [preloadMeta, preload],
  [serverMeta, server],
  [i18nMeta, i18n],
  [grantsMeta, grants],
  [mediaMeta, media],
  [historyMeta, history],
  [libraryMeta, library],
  [valuesMeta, values],
  [registryMeta, registry],
  [buildMeta, build],
  [itemsMeta, items],
  [layoutMeta, layout],
  [sourcesMeta, sources],
  [carryMeta, carry],
  [portsMeta, ports],
  [sharesMeta, shares],
  [baysMeta, bays],
  [appsMeta, apps],
  [operationsMeta, operations],
  [filesMeta, files],
  [hotkeysMeta, hotkeys],
  [seamsMeta, seams],
  [presentationMeta, presentation],
  [interactionMeta, interaction],
  [mountMeta, mount],
  [propertiesMeta, properties],
  [clipboardMeta, clipboard],
  [renderMeta, render],
  [pluginsMeta, plugins],
  [permissionsMeta, permissions],
  [bootMeta, boot],
];

// The shell started: every module set up through the bridge, in the order of
// their deps. `api` by module; `core`, every module's surface in one object,
// for the page's console (window.Mullion.core), the tests and a plugin's core.
// Where two modules use one name, the first in MODULES keeps it, and the
// other is there under a name of its own (ALIASES).
const ALIASES = { properties: { groupOf: "propertyGroupOf" } };

export function startShell() {
  const bridge = createBridge();
  for (const [meta, impl] of MODULES) bridge.register(meta, impl);
  const api = bridge.start();
  const core = {};
  for (const [meta] of MODULES) {
    const surface = api[meta.name] || {};
    for (const [name, value] of Object.entries(surface)) {
      const as = (ALIASES[meta.name] && ALIASES[meta.name][name]) || name;
      if (!(as in core)) core[as] = value;
    }
  }
  // An api name that is several (module.json members): its members are in core by their own names too.
  for (const [meta] of MODULES) {
    const surface = api[meta.name] || {};
    for (const [of, list] of Object.entries(meta.members || {})) {
      const group = surface[of];
      if (!group || typeof group !== "object") continue;
      for (const name of list) if (!(name in core)) core[name] = group[name];
    }
  }
  return { api, core };
}

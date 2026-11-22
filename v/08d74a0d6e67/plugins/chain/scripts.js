/* Chain declarative scripts: the values the screens read, what they do, the value types and the two controls. */
import { appEmbed } from "../workflow/runner.js";
import { createBlocks, createState } from "./editor.js";
import { ALL_KINDS, KIND_ORDER, MARKERS, REPORTS, RUNS, coerceBlock, coerceBlocks, coerceDecls, coerceVariables, copyValue, declaredVariables, labelOf, newId, newRun, starting, remember, runChain, setup, variableValues, viewOf } from "./lib.js";

let CORE;
export function initialize(api) {
  CORE = api.core;
  FW = api;
  VT = api.valueTypes;
  IT = api.types;
  setup({ core: api.core, valueTypes: api.valueTypes });
}
let VT;
let IT;
let FW;
let BLOCKS = null;
const blocksDrawing = () => BLOCKS || (BLOCKS = createBlocks(FW, VT));

// ---- the values the screens read --------------------------------------------------------------
export const derived = {
  // Whether the chain runs now, and whether it can (what its run and stop buttons show by).
  chainRunning: (_api, item) => Boolean(RUNS.get(item.id)?.running),
  chainIdle: (_api, item) => !RUNS.get(item.id)?.running,
  chainBlocked: (api, item) => Boolean(viewOf(api, item.id, item.props, () => CORE.refreshAll()).blocked),
  // The variables the chain holds, and what they are worth now: what a text composer's catalog is linked to.
  chainVariables: (_api, item) => variableValues(item.id, item.props),
  // What the chain is now: the lamp and the line, the checks, the blocks as the screen draws them.
  chainView: (api, item) => viewOf(api, item.id, item.props, () => CORE.refreshAll()),
  // The same, for the screen behind the state row: it reaches the chain it shows through the link.
  hostView: (_api, item) => {
    const report = REPORTS.get(item.props.host);
    return report ? viewOf(report.api, item.props.host, report.props, () => CORE.refreshAll()) : null;
  },
};

// ---- what it does ------------------------------------------------------------------------------
function cancelChain(api, itemId) {
  const state = RUNS.get(itemId);
  if (!state || !state.running) return;
  state.cancelled = true;
  const block = state.blocks.find((one) => one.id === state.current);
  // The app's own stop, when it has one.
  if (block && block.kind === "run" && block.button && block.button.app) {
    Promise.resolve()
      .then(() => api.apps.press(block.button.app, "cancel"))
      .catch(() => {});
  }
}

// A block added: under an id of its own, with the markers its kind closes with (a loop's end, a test's else and end).
const withMarkers = (block) => [block, ...(MARKERS[block.kind] || []).map((kind) => ({ id: newId(), kind, pair: block.id }))];

export const actions = {
  "chain.blocks.put": {
    run: ({ blocks, value }) => {
      const kind = KIND_ORDER.includes(value?.kind) ? value.kind : KIND_ORDER[0];
      const block = { ...starting(kind), ...(value || {}), id: newId(), kind, pair: "" };
      return { blocks: [...coerceBlocks(blocks), ...withMarkers(block)] };
    },
  },
  // A start takes its markers with it; a marker goes only with its start.
  "chain.blocks.remove": {
    run: ({ blocks, id }) => {
      const all = coerceBlocks(blocks);
      const one = all.find((block) => block.id === id);
      if (!one || one.pair) return { blocks: all };
      return { blocks: all.filter((block) => block.id !== id && block.pair !== id) };
    },
  },
  "chain.variables.add": {
    run: ({ variableList }) => {
      const list = coerceDecls(variableList);
      const names = new Set(list.map((one) => one.name.trim()));
      let n = list.length + 1;
      while (names.has(`v${n}`)) n += 1;
      return { variableList: [...list, { id: newId(), name: `v${n}`, type: "string", keep: false, value: null }] };
    },
  },
  "chain.variables.remove": {
    run: ({ variableList, id }) => ({ variableList: coerceDecls(variableList).filter((one) => one.id !== id) }),
  },
  "chain.run": {
    async run({ blocks, apps, variableList }, { api, itemId, signal, status, progress, read }) {
      remember(api);
      const embed = appEmbed();
      const before = RUNS.get(itemId);
      if (!embed || (before && before.running)) return {};
      const state = newRun({
        blocks,
        apps: (Array.isArray(apps) ? apps : []).filter((id) => api.items.get(id)),
        declared: declaredVariables({ blocks, variableList }),
      });
      RUNS.set(itemId, state);
      const env = {
        api,
        embed,
        signal,
        read: (key) => read(key),
        progress: () => {
          state.version += 1;
          CORE.refreshAll();
        },
        running: (app) => progress("chain.status.running", { name: labelOf(api, app) }),
        kept: () => {},
      };
      CORE.refreshAll();
      try {
        await runChain(state, env);
        status("chain.status.done");
      } catch (error) {
        if (state.current) state.errors.set(state.current, error.message || String(error));
        status("chain.status.failed", { error: error.message || String(error) });
      }
      state.running = false;
      state.current = "";
      // What the kept variables ended with, for the next run.
      const kept = declaredVariables({ blocks: read("blocks"), variableList: read("variableList") }).map((one) =>
        one.keep && state.vars.has(one.name.trim()) ? { ...one, value: copyValue(state.vars.get(one.name.trim())) } : one
      );
      CORE.refreshAll();
      return { variableList: kept };
    },
  },
  "chain.cancel": {
    async run(_inputs, { api, itemId }) {
      cancelChain(api, itemId);
      return {};
    },
  },
  // The screen behind the state row stops the chain it shows.
  "chain.stop": {
    async run({ host }, { api }) {
      cancelChain(api, host);
      return {};
    },
  },
  // Something the window's controls have to say to the person.
  "chain.say": {
    async run({ key }, { status }) {
      status(key);
      return {};
    },
  },
  // The screen behind the state row, opened along this window's path.
  "chain.open": {
    async run(_inputs, { api, itemId }) {
      api.window.openScreen("chain.status", { host: itemId });
      return {};
    },
  },
};

// ---- the screens and the controls ---------------------------------------------------------------
export const screens = {
  // The checklist behind the state row: the apps, the blocks, the servers and, while it runs, where it is.
  "chain.status": (fw) => {
    const { NODES, t } = fw.core;
    return {
      body(s) {
        const view = s.props.report;
        if (!view) return [NODES.section("state", "", [], { empty: t("chain.state.gone") })];
        return [
          NODES.card(
            "chain-state",
            t("chain.section.state"),
            [NODES.control("checks", { control: "checklist", checks: view.checks })],
            [
              ...(view.running ? [{ key: "cancel", primary: true, icon: "stop-fill", label: t("chain.action.cancel"), run: () => s.run("stop") }] : []),
              { key: "refresh", icon: "arrow-clockwise", title: t("chain.action.recheck"), run: () => fw.core.refreshAll() },
            ],
            { icon: "diagram-3" }
          ),
        ];
      },
    };
  },
};


// The state row of the chain's window.
export const nodes = {
  "chain.state": (fw) => {
    const state = createState(fw);
    return (desc) => state(desc.api, desc.item);
  },
};

// Each kind of block is a type of its own: its card is drawn by its kind (editor.js).
const drawnBlock = ({ api, item, value }) => blocksDrawing()({ api, item, value });
const blockTypes = Object.fromEntries(ALL_KINDS.map((kind) => [`chain.block.${kind}`, { portNodes: drawnBlock }]));

export const types = {
  ...blockTypes,
  "chain.variablevalue": {
    defaultValue: () => ({ name: "", type: "string", value: "" }),
    coerce: (value) => coerceVariables([value])[0] || { name: "", type: "string", value: "" },
    coerceList: coerceVariables,
    format: (value) => (value && value.name) || "\u2014",
  },
  "chain.variable": {
    defaultValue: () => ({ id: "", name: "", type: "string", keep: false, value: null }),
    coerce: (value) => coerceDecls([value])[0] || { id: "", name: "", type: "string", keep: false, value: null },
    coerceList: coerceDecls,
    format: (value) => (value && value.name) || "\u2014",
    portRead: (value) => ({ variable: value.id }),
  },
  "chain.block": ({ core }) => ({
    defaultValue: (p) => coerceBlock(p?.default),
    coerce: (value) => coerceBlock(value),
    coerceList: coerceBlocks,
    format: (value) => core.t(`chain.kind.${coerceBlock(value).kind}`),
    portRead: (value) => ({ block: value.id }),
    // Which kind of block it is, as a type: what its card shows.
    variantOf: (value) => `chain.block.${coerceBlock(value).kind}`,
    // What a new block can start as: one of each kind (a block with its markers is made when it is put in).
    offers: () => KIND_ORDER.map((kind) => ({ id: `kind:${kind}`, name: core.t(`chain.kind.${kind}`), value: { id: `new-${kind}`, kind, pair: "", ...starting(kind) } })),
    groups: {
      of: (value) => core.t(`chain.kind.${coerceBlock(value).kind}`),
    },
  }),
};

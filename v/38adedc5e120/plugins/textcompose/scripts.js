/* Text Compose declarative scripts: the values the screens read, what they do, and the controls that cannot be said in a declaration. */
import createInput, { badgeMarks } from "./input.js";
import { CATALOG, catalogIn, coerceEmbeds, coerceTemplate, coerceVariable, composed, embedValue, embedVariable, keptEmbeds, infoFor, labelFor, setup, sourcesOf, vars } from "./lib.js";
import { dropRuns, expand, reconcile, runsOf } from "./vars.js";

let CORE = null;
export function initialize(api) {
  CORE = api.core;
  setup(api.core);
}

// The catalog: as the value picker and a layer's add screen are laid out -- a section to each place the variables
// come from (Text Compose's own, each connected item), a tile to each variable, and a search and a filter over the
// places in the bar it pins. A tile puts its variable into the app's text where the caret was.
export const screens = {
  "compose.catalog": () => ({
    body(screen) {
      const { api, item, ctx } = screen;
      const { NODES, t } = CORE;
      const groups = catalogIn(api, item.props.app);
      if (!groups) return [NODES.section("none", t("compose.prop.variables"), [], { empty: t("compose.value.noApp") })];
      const needle = String(item.props.search || "").trim().toLowerCase();
      const ids = groups.map((one) => one.id);
      const chosen = Array.isArray(item.props.groups) ? item.props.groups.filter((one) => ids.includes(one)) : [];
      const showing = chosen.length ? chosen : ids;
      const sections = groups
        .filter((group) => showing.includes(group.id))
        .map((group) => ({ group, found: group.variables.filter((one) => !needle || one.label.toLowerCase().includes(needle) || one.value.toLowerCase().includes(needle)) }))
        .filter(({ found }) => found.length)
        .map(({ group, found }) =>
          NODES.section(`group-${group.id}`, `${group.name} (${found.length})`, [
            NODES.gallery(
              `vars-${group.id}`,
              found.map((one) => ({ key: one.key, label: one.label, icon: "braces", title: one.value ? `${one.label}: ${one.value}` : one.label, run: () => embedVariable(api, item.props.app, one.key) })),
              "list"
            ),
          ])
        );
      const filter = groups.length > 1
        ? [NODES.control("filter", {
            control: "popupchecklist",
            icon: "funnel",
            title: t("compose.prop.groups"),
            items: groups.map((one) => ({ value: one.id, label: one.name, checked: showing.includes(one.id) })),
            onChange: (checked) => ctx.set("groups", checked.length === groups.length ? [] : checked),
          })]
        : [];
      // Only Text Compose's own: nothing is connected yet.
      const guide = groups.length > 1 ? [] : [NODES.section("connect", t("compose.section.connected"), [], { empty: t("compose.value.connectFirst") })];
      return [NODES.pinned("top", [NODES.bar("find", [NODES.control("search", "search"), ...filter])]), ...sections, ...guide];
    },
  }),
};

// What each app's text comes to, as last worked out (with what its connected items offer): what its card carries.
// And the api it was worked out with: read again through it, it is what the connected items offer now (a chain's
// repeat changes its turn between two blocks, with no redraw between).
const RESULTS = new Map();
const APIS = new Map();
const resultNow = (item) => {
  const api = APIS.get(item.id);
  const value = composed(item.props?.text, item.props?.embeds, sourcesOf(api, item.props?.targets));
  RESULTS.set(item.id, value);
  return value;
};

export const types = {
  // The text as typed holds its variables as marks; carried (dragged, linked), it is what it comes to.
  "compose.text": {
    portRead: (value, item) =>
      item && APIS.has(item.id) ? resultNow(item) : item && RESULTS.has(item.id) ? RESULTS.get(item.id) : composed(value, item?.props?.embeds, []),
  },
  // The text and its variables as one value (an app's prompt that a Text Compose window edits, by sharing its
  // `template`). Carried as text, it is the text with each variable left as its name in braces: what it comes to
  // depends on the item that holds it, which a value carried away no longer has.
  "compose.template": {
    // A property's own `default` (an app's starting prompt), else an empty text.
    defaultValue: (p) => coerceTemplate(p && p.default),
    coerce: coerceTemplate,
    format: (value) => {
      const { text, embeds } = coerceTemplate(value);
      const label = labelFor(embeds, [], { short: true });
      const shown = expand(text, (id) => label(id) || "?");
      return runsOf(shown).reduceRight((out, run) => `${out.slice(0, run.from)}{${label(run.id) || "?"}}${out.slice(run.to)}`, shown);
    },
    // What the text card it is shown in writes when its text is set from outside (find and replace): the text alone.
    methods: {
      setText: (p, text) => p.set({ ...coerceTemplate(p.get()), text: String(text ?? "") }),
    },
  },
  // (Kept by its list as { id, value }: the value is the variable and how it is written.)
  "compose.embed": {
    defaultValue: () => embedValue(null),
    coerce: embedValue,
    format: (value) => (value && value.var) || "—",
  },
  "compose.variable": {
    defaultValue: () => coerceVariable(null),
    coerce: coerceVariable,
    coerceList: (value) => (Array.isArray(value) ? value.map(coerceVariable) : []),
    format: (value) => coerceVariable(value).name || "—",
  },
};

// One embedded variable as the list shows it (type compose.embedview): its name with its place, what kind of
// variable it is, what it reads as now, and each option its kind has (the default where none is set).
function embedViews(api, item, context = {}) {
  const embeds = coerceEmbeds(item?.props?.embeds);
  const sources = sourcesOf(api, item?.props?.targets);
  const all = vars.allVariables(sources);
  const label = labelFor(embeds, sources, { short: true });
  const address = labelFor(embeds, sources);
  const t = (key) => (typeof context.t === "function" ? context.t(key) : key);
  // Kept by the list as { id, value }: each named by its embed's id (which the text's runs carry).
  return embeds.map((embed, index) => {
    const variable = all.find((one) => one.key === embed.var);
    const kind = variable ? variable.type : "";
    const opts = embed.opts || {};
    const options = Object.fromEntries(
      Object.values(vars.OPTIONS).flat().map((spec) => [spec.key, spec.default])
    );
    for (const spec of vars.OPTIONS[kind] || []) {
      const held = opts[spec.key];
      options[spec.key] = held === undefined || held === null ? spec.default : held;
    }
    return { id: embed.id, value: {
      id: embed.id,
      name: `${index + 1}. ${label(embed.id)}`,
      address: address(embed.id) || "",
      kind,
      typeLabel: variable ? t(`compose.type.${kind}`) : t("compose.value.gone"),
      value: variable ? String(vars.format(variable, opts) ?? "") : "",
      ...options,
    } };
  });
}

export const derived = {
  embedViews,
  // The text and its variables as one value, to be shared: an app's text with variables made the same property as
  // this reads and writes the text here.
  template: {
    read: (_api, item) => coerceTemplate({ text: item?.props?.text, embeds: item?.props?.embeds }),
    write: (_api, value, item) => {
      const next = coerceTemplate(value);
      item.props.text = next.text;
      item.props.embeds = next.embeds;
    },
  },
  sources: (api, item) => {
    // Kept, as the result's is: the card's port works its text out through it.
    if (api && item && item.id) APIS.set(item.id, api);
    return sourcesOf(api, item?.props?.targets);
  },
  result: (api, item) => {
    const value = composed(item?.props?.text, item?.props?.embeds, sourcesOf(api, item?.props?.targets));
    if (item && item.id) {
      RESULTS.set(item.id, value);
      if (api) APIS.set(item.id, api);
    }
    return value;
  },
};

// ---- what it does ------------------------------------------------------------------------------
export const actions = {
  // How one embedded variable is written.
  "textcompose.embed.opts": {
    async run({ embeds, id, opts }) {
      return { embeds: keptEmbeds(coerceEmbeds(embeds).map((one) => (one.id === id ? { ...one, opts: opts && typeof opts === "object" ? opts : {} } : one))) };
    },
  },
  // One option of how one embedded variable is written.
  "textcompose.embed.opt": {
    async run({ embeds, id, key, value }) {
      // A field hands over what is typed: a number option is kept as a number.
      const spec = Object.values(vars.OPTIONS).flat().find((one) => one.key === key);
      const held = spec && spec.kind === "number" ? (Number.isFinite(Number(value)) ? Number(value) : spec.default) : value;
      return { embeds: keptEmbeds(coerceEmbeds(embeds).map((one) => (one.id === id ? { ...one, opts: { ...(one.opts || {}), [key]: held } } : one))) };
    },
  },
  // A variable taken out of the list leaves the text too.
  "textcompose.embed.remove": {
    async run({ text, embeds, id }) {
      return { text: dropRuns(String(text ?? ""), new Set([id])), embeds: keptEmbeds(coerceEmbeds(embeds).filter((one) => one.id !== id)) };
    },
  },
  // Beside the app if its catalog is a window of the app's frame (fronted), else one step along this window.
  "textcompose.catalog.open": {
    async run({ catalog }, { api, itemId }) {
      if (catalog && api.window.reveal(catalog)) return {};
      api.window.openScreen(CATALOG, { app: itemId });
      return {};
    },
  },
  // A variable of the catalog put into the text of the app it belongs to, where the caret was.
  "textcompose.catalog.embed": {
    async run({ app, key }, { api }) {
      embedVariable(api, app, key);
      return {};
    },
  },
};

// ---- the controls ------------------------------------------------------------------------------
// The shell's text card, with the variables as its marks (badges in the text).
export const textmarks = {
  "compose.input": () => createInput(),
  // A text with variables held by an app, edited where it is: its variables as badges, named by what the app
  // itself offers, moved, cut and copied as they are in Text Compose (new ones are put in by a Text Compose window
  // sharing it); and read as what it comes to with the app's values now.
  "compose.templateview": () => {
    const shown = (desc) => {
      const { text } = coerceTemplate(desc.value);
      // (Read as { id, var, opts }: what is typed is taken back into them, and kept again by the template's type.)
      const embeds = coerceEmbeds(coerceTemplate(desc.value).embeds);
      const item = (desc.property && desc.property.item) || desc.item || null;
      // Read through the api of the item holding it (what its own values are read with).
      const sources = item && desc.api && desc.api.items ? sourcesOf(desc.api, [item.id]) : [];
      return { text, embeds, sources };
    };
    return {
      display: (desc) => {
        const { text, embeds, sources } = shown(desc);
        return expand(text, labelFor(embeds, sources, { short: true }));
      },
      store: (display, desc) => {
        const { embeds, sources } = shown(desc);
        return reconcile(display, embeds, labelFor(embeds, sources, { short: true }));
      },
      marks: (display, desc) => {
        const { embeds, sources } = shown(desc);
        return badgeMarks(display, infoFor(embeds, sources));
      },
      copy: (desc) => {
        const { text, embeds, sources } = shown(desc);
        return composed(text, embeds, sources);
      },
      preview: (desc) => {
        const { text, embeds, sources } = shown(desc);
        return composed(text, embeds, sources);
      },
    };
  },
};

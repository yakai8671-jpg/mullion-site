/* What Text Compose's scripts share: the variables, the embeds in a text, what an app offers and what it comes to. */
import { createVars, idsIn, insertRun, newId } from "./vars.js";

export const APP = "compose.app";
export const CATALOG = "compose.catalog";
const KINDS = ["text", "list:prompt.tag", "prompt", "list:prompt.slot", "image", "list:picture", "list:chain.variablevalue", "propgroup"];

let core = null;
export let vars = null;
export function setup(shell) {
  core = shell;
  vars = createVars(shell, shell.t);
}

const isPlain = (value) => !!value && typeof value === "object" && !Array.isArray(value);

// The variables embedded in a text are kept by their list as { id, value }: the id is the list's, and the text's
// runs name the embed by it. Read, each is { id, var, opts } (the id beside its fields); kept (`keptEmbeds`), the id
// goes back to the list.
const isEntry = (one) => isPlain(one) && typeof one.id === "string" && Object.hasOwn(one, "value") && Object.keys(one).every((key) => key === "id" || key === "value");
export const embedValue = (value) => {
  const from = isPlain(value) ? value : {};
  return { var: typeof from.var === "string" ? from.var : "", opts: isPlain(from.opts) ? from.opts : {} };
};
export const coerceEmbeds = (value) => {
  const seen = new Set();
  return (Array.isArray(value) ? value : [])
    .map((one) => (isEntry(one) ? { ...embedValue(one.value), id: one.id } : isPlain(one) ? { ...embedValue(one), id: one.id } : null))
    .filter((one) => one && typeof one.id === "string" && one.id && one.var)
    .filter((one) => !seen.has(one.id) && seen.add(one.id))
    .map((one) => ({ id: one.id, var: one.var, opts: one.opts }));
};
export const keptEmbeds = (value) => coerceEmbeds(value).map(({ id, ...one }) => ({ id, value: one }));

export const coerceVariable = (value) => {
  const from = isPlain(value) ? value : {};
  return {
    key: typeof from.key === "string" ? from.key : "",
    name: typeof from.name === "string" ? from.name : "",
    value: typeof from.value === "string" ? from.value : "",
  };
};

export const nameOf = (variable, sources) => {
  if (variable.source === "now") return variable.label;
  const source = sources.find((one) => one.id === variable.source);
  const t = core?.t || ((key) => key);
  return `${(source && source.label) || t("compose.value.source")} · ${variable.label}`;
};

export const offeredOf = (entry) => {
  const kinded = entry.properties.filter((one) => KINDS.includes(one.kind) && one.params && one.params.link !== true);
  const said = kinded.filter((one) => one.params.variable === true);
  if (entry.properties.some((one) => one.params && one.params.variable === true)) return said;
  // A variable group is offered as it is (what it holds is variables), written to or not.
  return kinded.filter((one) => one.params.variable !== false && (one.params.readonly || one.params.read || one.kind === "propgroup"));
};

export const sourcesOf = (api, ids) => {
  const seen = new Map();
  const out = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    const entry = typeof id === "string" ? api?.items?.get?.(id) : null;
    if (!entry || entry.type === APP || entry.type === CATALOG) continue;
    for (const one of offeredOf(entry)) {
      const n = (seen.get(one.key) || 0) + 1;
      seen.set(one.key, n);
      // `short`: the property's own name, which its variables are called by in a badge.
      out.push({ id: n > 1 ? `${one.key}@${n}` : one.key, label: `${entry.label} · ${one.label}`, short: one.label, kind: one.kind, value: one.value, item: id });
    }
  }
  return out;
};

export const composed = (text, embeds, sources) => vars.compose(String(text ?? ""), coerceEmbeds(embeds), sources || []);

// A text with variables (compose.template) as one value: the text with its variables' runs, and the variables.
export const coerceTemplate = (value) => {
  const from = isPlain(value) ? value : typeof value === "string" ? { text: value } : {};
  return { text: typeof from.text === "string" ? from.text : "", embeds: keptEmbeds(from.embeds) };
};

// What a text with variables comes to, its variables read from the given items (what they offer, as Text
// Compose's connected items): an app holding one fills it with its own values at run time.
export const templateText = (api, value, itemIds) => {
  const { text, embeds } = coerceTemplate(value);
  return composed(text, embeds, sourcesOf(api, itemIds));
};

// The name of the variable an embed stands for, by the embed's id (null if the text has no such embed): with
// where it comes from, or (`short`) the variable's own name alone.
export const labelFor = (embeds, sources, { short = false } = {}) => {
  const all = vars.allVariables(sources || []);
  const read = coerceEmbeds(embeds);
  return (id) => {
    const embed = read.find((one) => one.id === id);
    if (!embed) return null;
    const found = all.find((one) => one.key === embed.var);
    return found ? (short ? found.short || found.label : nameOf(found, sources || [])) : embed.var.split(":").slice(1).join(":") || embed.var;
  };
};

// What a badge says of itself when clicked, by the embed's id: where its variable comes from, and what it is now
// (as the text would have it written).
export const infoFor = (embeds, sources) => {
  const all = vars.allVariables(sources || []);
  const address = labelFor(embeds, sources);
  const read = coerceEmbeds(embeds);
  return (id) => {
    const embed = read.find((one) => one.id === id);
    const found = embed && all.find((one) => one.key === embed.var);
    return { title: address(id) || "", text: found ? String(vars.format(found, embed.opts) ?? "") : "" };
  };
};

export const variablesIn = (api, appId) => {
  const app = readApp(api, appId);
  if (!app) return [];
  return vars.allVariables(app.sources).map((variable) => ({
    key: variable.key,
    name: nameOf(variable, app.sources),
    value: String(vars.format(variable, {}) ?? ""),
  }));
};

// The catalog's variables by where they come from: Text Compose's own (the date and time), then each connected
// item's (a Variable Group's own variables -- not the shell's, which no group holds). Null with no app.
export const catalogIn = (api, appId) => {
  const app = readApp(api, appId);
  if (!app) return null;
  const t = core?.t || ((key) => key);
  const said = (variable) => ({ key: variable.key, label: variable.label, value: String(vars.format(variable, {}) ?? "") });
  return [
    { id: "now", name: t("compose.section.basic"), variables: vars.variablesOf(vars.NOW).map(said) },
    ...app.sources.map((source) => ({ id: source.id, name: source.label, variables: vars.variablesOf(source).map(said) })),
  ];
};

// The parts of an app read through the connection to it.
export const readApp = (api, appId) => {
  const entry = appId ? api?.items?.get?.(appId) : null;
  if (!entry || entry.type !== APP) return null;
  const get = (key) => {
    const found = entry.properties.find((one) => one.key === key);
    return found ? found.value : undefined;
  };
  return { id: appId, text: String(get("text") ?? ""), embeds: coerceEmbeds(get("embeds")), sources: Array.isArray(get("sources")) ? get("sources") : [] };
};

// Where each text's caret is, in the stored text: what the catalog puts a variable at.
const CARETS = new Map();
export const setCaret = (itemId, offset) => CARETS.set(itemId, offset);
export const caretOf = (itemId) => CARETS.get(itemId);

// A variable put into the text of an app, where the caret was: the text and the list of embeds both.
export function embedVariable(api, appId, key) {
  const app = readApp(api, appId);
  if (!app) return false;
  const id = newId();
  const text = insertRun(app.text, CARETS.has(appId) ? CARETS.get(appId) : app.text.length, id);
  const order = idsIn(text);
  const embeds = [...app.embeds, { id, var: key, opts: {} }].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  api.items.set(appId, "embeds", keptEmbeds(embeds));
  api.items.set(appId, "text", text);
  return true;
}

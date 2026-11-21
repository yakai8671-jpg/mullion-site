/* sources: the values that come from outside every item -- the server's
 * profiles, say -- kept here, asked for when they are wanted and told about
 * when they come (docs/architecture.md, "ソース").
 *
 * An item never reads a source. A link carries its value into a property, the
 * way a link carries another item's port (ports' syncLinks reads sourceValue).
 * So what is here is only: the last value, when it was asked for, whether an
 * answer is on its way, and what went wrong.
 *
 * A source is asked again when it is read and its value is older than its
 * `refreshMs` (500 ms unless it says), and after any action (an action is what
 * changes the world a source reads; items says so with its `change` event).
 * Nothing is asked before startSources: the start-up check builds every body
 * and must not send a request for each. */

let SOURCES = {};
let grantApi = () => ({});
let defaultFor = () => undefined;
// The t a plugin's source reader is handed (its own words), said through presentation's slot.
let t = (key) => key;
let emit = () => {};

export function connect({ registry, values, say, emit: emitter, on }) {
  ({ SOURCES, grantApi } = registry);
  ({ defaultFor } = values);
  t = (key, args) => say(args ? { key, args } : { key });
  emit = emitter;
  on("items", "change", (change) => {
    if (change && change.cause === "action") staleSources();
  });
}

const DEFAULT_REFRESH_MS = 500;
// name -> { value, has, at, pending, stale, problem }
const states = new Map();
let started = false;

const stateOf = (name) => {
  if (!states.has(name)) states.set(name, { value: undefined, has: false, at: 0, pending: null, stale: true, problem: "" });
  return states.get(name);
};

// What a source gives as a property spec: its type, and for a list what it holds.
export function sourceInfo(name) {
  const def = SOURCES[name];
  if (!def) return null;
  return { name, label: def.label || "", spec: { type: def.type, ...(def.each ? { each: def.each } : {}) }, source: def.source };
}

// What went wrong the last time it was asked: a message ({ key }) or the error's own text ("" when nothing did).
export function sourceProblem(name) {
  return states.get(name)?.problem || "";
}

// Every source asked again the next time it is read.
export function staleSources() {
  for (const state of states.values()) state.stale = true;
}

// From now on a source read is a source asked (boot, once the page has started).
export function startSources() {
  started = true;
  // Everything drawn before now showed defaults: a redraw reads (and so asks) what is shown. Always,
  // not only for the sources read so far -- a property that names a source reads it only when drawn.
  emit("change", { sources: [...states.keys()] });
}

function ask(name, def, state) {
  state.stale = false;
  state.at = Date.now();
  const api = grantApi({ permissions: def.permissions || [] }, { windowId: null, itemId: null });
  const pending = Promise.resolve()
    .then(() => def.read(api, { t }))
    .then(
      (value) => {
        const changed = !state.has || JSON.stringify(value) !== JSON.stringify(state.value);
        state.value = value;
        state.has = true;
        state.problem = "";
        return changed;
      },
      (error) => {
        // The value it had stays: a server that did not answer once has not taken the profiles away.
        // What went wrong, as a message (said where it is shown) or the error's own text.
        const problem = (error && error.status === 404 ? { key: "mu.status.serverOld" } : error && error.message) || String(error);
        const changed = JSON.stringify(problem) !== JSON.stringify(state.problem);
        state.problem = problem;
        return changed;
      }
    )
    .then((changed) => {
      if (state.pending === pending) state.pending = null;
      if (changed) emit("change", { sources: [name] });
    });
  state.pending = pending;
}

// The value a source has now: its last answer, or its type's default before
// there is one. Reading it asks again when it is old.
export function sourceValue(name) {
  const def = SOURCES[name];
  if (!def) return undefined;
  const state = stateOf(name);
  const refreshMs = typeof def.refreshMs === "number" ? def.refreshMs : DEFAULT_REFRESH_MS;
  if (started && !state.pending && (state.stale || Date.now() - state.at > refreshMs)) ask(name, def, state);
  return state.has ? state.value : defaultFor(sourceInfo(name).spec);
}

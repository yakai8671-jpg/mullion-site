/* Run the actions compiled into an item definition. Jobs belong to the
 * live item object, so reopening a saved layout cannot inherit a job. */
// How long an action runs before it is drawn as under way.
const BUSY_AFTER_MS = 120;

export function createActionRuntime({ definition, live, property, defaultValue, apiFor, refresh, report, progress, t, block = () => "", serviceBlocker = () => "", switchServices = null, context = () => ({}), plainValues = (_spec, value) => value, plainEntries = (_spec, value) => value }) {
  const jobs = new WeakMap();
  // How many runs are under way, of any item (the page is not read again while one is: see watchCode).
  let running = 0;
  const idle = { state: "idle", message: "", progress: null };
  const copy = (value) => structuredClone(value);
  // What the person is told is a message ({ key, args }), said where it is shown; a plugin's
  // own words (its ready reason, an error it threw) are texts already. `t` is the plugin's.
  const errorMessage = (error) => error?.said || error?.message || String(error);
  const message = (key, args) => (args ? { key, args } : { key });

  function prepare(item, action, payload, checking = false) {
    const blocked = block(item, action);
    if (blocked) return { reason: blocked };
    const read = (key) => {
      if (Object.hasOwn(action.constants, key)) return copy(action.constants[key]);
      const source = action.inputs[key];
      // A list of plain values is handed over as the values (the shell keeps them as entries).
      if (typeof source === "string") {
        const bound = property(item, source);
        return copy(action.params?.[key]?.entries ? bound.get() : plainValues(bound.params, bound.get()));
      }
      if (payload != null && typeof payload === "object" && Object.hasOwn(payload, source?.payload)) return copy(payload[source.payload]);
      if (payload != null && typeof payload !== "object" && source?.payload === "value") return copy(payload);
      return undefined;
    };
    // The programs this run needs: all it may need, or those its `needs` says for these inputs.
    const all = action.services || [];
    let services = all;
    if (typeof action.needs === "function" && all.length) {
      const said = action.needs(Object.fromEntries(Object.keys(action.inputs).map((key) => [key, read(key)])));
      services = all.filter((one) => Array.isArray(said) && said.includes(one));
    }
    for (const service of services) {
      const serviceReason = serviceBlocker(service, item);
      if (serviceReason) return { reason: serviceReason, services };
    }
    const empty = action.nonEmpty.find((key) => {
      if (checking && typeof action.inputs[key] === "object") return false;
      const value = read(key);
      return value == null || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && !value.length);
    });
    if (empty !== undefined) return { reason: message("mu.action.requiredInput", { name: empty }), services };
    if (checking && !action.ready) return { services };
    const api = apiFor(item, action.permissions);
    const inputs = { ...copy(action.constants), ...Object.fromEntries(Object.keys(action.inputs).map((key) => [key, read(key)])) };
    return { api, read, inputs, services, reason: action.ready?.(inputs, { ...context(item), api, t })?.[0] };
  }

  function status(item, name) {
    const current = jobs.get(item)?.get(name);
    if (current) return { ...current.status };
    const action = definition(item, name);
    if (!action) return { ...idle };
    try {
      const { reason } = prepare(item, action, undefined, true);
      return reason ? { ...idle, state: "blocked", message: reason } : { ...idle };
    } catch (error) {
      return { ...idle, state: "error", message: errorMessage(error) };
    }
  }

  async function run(item, name, payload, reporter) {
    const action = live(item) && definition(item, name);
    if (!action) return { state: "blocked", outputs: {} };
    if (!jobs.has(item)) jobs.set(item, new Map());
    const actions = jobs.get(item);
    const previous = actions.get(name);
    if (previous?.status.state === "busy" && action.concurrency !== "restart") return { state: "busy", outputs: {} };
    const job = { status: { ...idle, state: "busy" }, controller: new AbortController(), services: new Set() };
    const { signal } = job.controller;
    actions.set(name, job);
    running += 1;
    const active = () => live(item) && actions.get(name) === job && !signal.aborted;
    const outputs = Object.create(null);
    const announce = (message) => typeof reporter === "function" ? reporter(message) : report(item, message);
    const write = (values) => {
      if (!active()) return false;
      if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("action results must be an object");
      const entries = Object.entries(values);
      for (const [key] of entries) if (!Object.hasOwn(action.outputs, key)) throw new Error(`undeclared action result "${key}"`);
      for (const [key, value] of copy(entries)) {
        if (!active()) return false;
        const target = property(item, action.outputs[key]);
        const entries = Boolean(action.results?.[key]?.entries);
        target.set(entries ? value : plainEntries(target.params, value, target.get()));
        outputs[key] = copy(entries ? target.get() : plainValues(target.params, target.get()));
      }
      if (entries.length) refresh();
      return true;
    };
    try {
      if (previous?.status.state === "busy") {
        job.wait = stop(item, action, previous);
        await job.wait;
      }
      if (!active()) return { state: "idle", outputs };
      const { api, inputs, read, reason, services } = prepare(item, action, payload);
      if (reason) {
        actions.delete(name);
        announce(reason);
        refresh();
        return { state: "blocked", outputs };
      }
      // Shown as under way only when it is still running a moment later: an action that is over at once (a
      // sash brought in, a value set) is drawn once, when it is done, not first as busy too.
      const busy = setTimeout(() => {
        if (active()) refresh();
      }, BUSY_AFTER_MS);
      job.busy = busy;
      job.started = true;
      // The programs it needs made room for first, where the PC cannot hold them all (Connected Software's
      // switching): the others give way, these are started. Said on their rows while it goes on.
      const switching = switchServices && services.length ? switchServices(services) : null;
      if (switching && typeof switching.then === "function") {
        // Said on their rows only when it takes a while (switching off answers at once).
        const said = setTimeout(() => {
          if (!active()) return;
          for (const service of services) {
            job.services.add(service);
            progress(item, service, message("mu.service.switching"));
          }
          refresh();
        }, BUSY_AFTER_MS);
        try {
          await switching;
        } catch {
          // Switching is a help, not a step: the action goes on and says what it meets.
        }
        clearTimeout(said);
        for (const service of services) if (job.services.has(service)) progress(item, service, "");
        if (!active()) return { state: "idle", outputs };
      }
      const result = action.builtin === "open"
        ? (api.window.openScreen(action.screen, {}, { share: action.share }), {})
        : action.builtin
        ? Object.fromEntries(Object.entries(action.outputs).map(([key, target]) => [
            key, action.builtin === "set" ? inputs[key] : action.builtin === "toggle" ? !property(item, target).get() : defaultValue(item, target),
          ]))
        : await action.run(inputs, {
            ...context(item), api, signal, write, t,
            read: (key) => Object.hasOwn(action.inputs, key) || Object.hasOwn(action.constants, key) ? read(key) : undefined,
            status: (key, args) => {
              if (!active()) return;
              job.status.message = message(key, args);
              announce(job.status.message);
              refresh();
            },
            progress: (key, args, { on } = {}) => {
              if (!active()) return;
              job.status.progress = message(key, args);
              if (on) {
                job.services.add(on);
                progress(item, on, job.status.progress);
              }
              refresh();
            },
          });
      if (!active()) return { state: "idle", outputs };
      if (result !== undefined) write(result);
      if (active()) actions.delete(name);
      return { state: "idle", outputs };
    } catch (error) {
      if (!active()) return { state: "idle", outputs };
      job.status = { ...idle, state: "error", message: errorMessage(error) };
      announce(job.status.message);
      return { state: "error", outputs };
    } finally {
      running -= 1;
      clearTimeout(job.busy);
      if (live(item) && (actions.get(name) === job || !actions.has(name))) {
        for (const service of job.services) progress(item, service, "");
        refresh();
      }
    }
  }

  async function stop(item, action, job) {
    if (job.stopping) return job.stopping;
    job.controller.abort();
    for (const service of job.services) progress(item, service, "");
    job.services.clear();
    job.stopping = job.started ? Promise.resolve().then(() => action.cancel?.({ api: apiFor(item, action.permissions) })) : job.wait;
    await job.stopping;
  }

  async function cancel(item, name) {
    const action = live(item) && definition(item, name);
    const actions = jobs.get(item);
    const job = actions?.get(name);
    if (!action?.cancellable || job?.status.state !== "busy" || job.controller.signal.aborted) return;
    try {
      await stop(item, action, job);
      if (actions.get(name) === job) actions.delete(name);
    } catch (error) {
      if (live(item) && actions.get(name) === job) job.status = { ...idle, state: "error", message: errorMessage(error) };
    } finally {
      if (live(item)) refresh();
    }
  }

  function retire(item) {
    const actions = jobs.get(item);
    jobs.delete(item);
    for (const job of actions?.values() || []) {
      job.controller.abort();
      for (const service of job.services) progress(item, service, "");
    }
    actions?.clear();
  }

  return { status, run, cancel, retire, busy: () => running > 0 };
}

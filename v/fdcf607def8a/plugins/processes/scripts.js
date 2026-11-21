/* Process Manager (processes) scripts
 *
 * The processes on this PC come from the server (backend/processes.py) and change all the time, so the
 * window is drawn here (`screens`): the filter rows over the item's properties, then one card per matching
 * process with its ports and an End button (`actions`), which asks under itself first.
 */

const POLL_MS = 5000;
// More cards than this are not drawn: the filter is how the rest are reached.
const MAX_SHOWN = 100;

const store = {
  list: null,
  loading: null,
  watchers: new Set(),
  timer: null,
  api: null,
};

const canRead = (api) => typeof api?.processes?.list === "function";
const wake = () => store.watchers.forEach((fn) => fn());

function load(api) {
  if (!canRead(api)) return Promise.resolve(null);
  if (store.loading) return store.loading;
  store.loading = Promise.resolve()
    .then(() => api.processes.list())
    .then((list) => {
      store.list = list;
    })
    .catch((error) => {
      if (!store.list) store.list = [];
      console.warn("[processes] the server did not answer:", (error && error.message) || error);
    })
    .finally(() => {
      store.loading = null;
      wake();
    });
  return store.loading;
}

function subscribe(api, fn) {
  if (!canRead(api)) return () => {};
  store.watchers.add(fn);
  store.api = api;
  if (!store.timer) store.timer = setInterval(() => store.api && load(store.api), POLL_MS);
  load(api);
  return () => {
    store.watchers.delete(fn);
    if (!store.watchers.size && store.timer) {
      clearInterval(store.timer);
      store.timer = null;
    }
  };
}

const LISTENING = new Set(["LISTENING", "LISTEN"]);
const isListening = (port) => LISTENING.has(port.state);

// "8765, 8188" -> [8765, 8188]
const portsOf = (text) =>
  String(text || "")
    .split(/[\s,、]+/)
    .map((one) => Number(one))
    .filter((one) => Number.isInteger(one) && one > 0);

function matches(proc, { query, ports, listening }) {
  if (listening && !proc.ports.some(isListening)) return false;
  if (ports.length && !proc.ports.some((p) => ports.includes(p.port) || ports.includes(p.remotePort))) return false;
  if (query) {
    const words = query.toLowerCase().split(/[\s,、]+/).filter(Boolean);
    const name = proc.name.toLowerCase();
    if (!words.some((word) => name.includes(word) || String(proc.pid) === word)) return false;
  }
  return true;
}

const megabytes = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

function portLines(proc, ports) {
  // The ports asked for first, then the listening ones, then the rest.
  const rank = (p) => (ports.includes(p.port) || ports.includes(p.remotePort) ? 0 : isListening(p) ? 1 : 2);
  const sorted = [...proc.ports].sort((a, b) => rank(a) - rank(b));
  const lines = sorted.slice(0, 6).map((p) => [p.proto, isListening(p) || !p.remotePort ? p.local : `${p.local} → ${p.remote}`, p.state].filter(Boolean).join(" "));
  if (sorted.length > lines.length) lines.push(`+${sorted.length - lines.length}`);
  return lines;
}

export const actions = {
  "processes.kill": {
    async run({ pid, name, tree }, { api, status }) {
      if (!pid) return {};
      const vars = { name: name || String(pid), pid };
      try {
        await api.processes.kill(Number(pid), { tree: Boolean(tree) });
        status("processes.status.killed", vars);
      } catch (error) {
        status("processes.status.failed", { error: error.message || String(error) });
      }
      await load(api);
      return {};
    },
  },
};

export const screens = {
  "processes.manager": (fw) => {
    const { NODES, t } = fw.core;
    const { describe } = fw;
    const mounted = new Map();
    return {
      mount(screen) {
        const key = screen.ctx.windowId;
        mounted.get(key)?.();
        let drawn = null;
        mounted.set(
          key,
          subscribe(screen.api, () => {
            if (store.list === drawn) return;
            drawn = store.list;
            fw.core.refreshAll();
          })
        );
      },
      unmount(screen) {
        const key = screen.ctx.windowId;
        mounted.get(key)?.();
        mounted.delete(key);
      },
      body(screen) {
        const api = screen.api;
        const itemId = screen.item.id;
        const field = (key, type, placeholder) =>
          describe(
            { type, placeholder, read: () => screen.read(key), write: (_api, value) => screen.set(key, value) },
            { api, key: `${itemId}-${key}`, label: t(`processes.prop.${key}`) }
          );
        const filterBar = [
          NODES.control("query", { desc: field("query", "string", "processes.placeholder.query") }),
          NODES.control("port", { desc: field("port", "string", "processes.placeholder.port") }),
          NODES.control("listening", {
            control: "popupchecklist",
            icon: "funnel",
            title: t("processes.section.filter"),
            items: [{ value: "listening", label: t("processes.prop.listening"), checked: Boolean(screen.read("listening")) }],
            onChange: (checked) => screen.set("listening", checked.includes("listening")),
          }),
          NODES.control("refresh", { control: "iconbutton", icon: "arrow-clockwise", title: t("processes.action.refresh"), run: () => load(api) }),
        ];
        const wanted = {
          query: String(screen.read("query") || "").trim(),
          ports: portsOf(screen.read("port")),
          listening: Boolean(screen.read("listening")),
        };
        const all = canRead(api) ? store.list || [] : [];
        const found = all.filter((proc) => matches(proc, wanted));
        const shown = found.slice(0, MAX_SHOWN);
        const cards = shown.map((proc) => {
          // What names the process is its card's label; its ports, unlabelled, are what is in it.
          const label = `${proc.name} · ${t("processes.field.pid")} ${proc.pid} · ${megabytes(proc.memory || 0)}`;
          // One line a port.
          const body = portLines(proc, wanted.ports).map((text, index) =>
            NODES.control(`port-${proc.pid}-${index}`, { control: "readout", text, title: t("processes.field.ports") })
          );
          const vars = { name: proc.name, pid: proc.pid };
          const title = proc.self ? t("processes.value.self") : proc.protected ? t("processes.value.protected") : t("processes.action.killTitle", vars);
          const tools = [
            {
              key: "kill",
              label: t("processes.action.kill"),
              title,
              icon: "x-octagon",
              disabled: proc.protected,
              confirm: { title: t("processes.confirm.killTitle", vars), message: t("processes.confirm.killBody", vars), okText: t("processes.action.kill"), danger: true },
              run: () => screen.run("kill", { ...vars, tree: false }),
            },
          ];


          return NODES.card(`proc-${proc.pid}`, label, body, tools, { icon: "cpu" });
        });
        const list = NODES.section("list", t("processes.section.list"), [
          NODES.listCard("processes", cards, {
            title: t("processes.list.count", { shown: shown.length, total: found.length }),
            bar: filterBar,
            empty: t("processes.list.empty"),
          }),
        ]);
        return [list];
      },
    };
  },
};

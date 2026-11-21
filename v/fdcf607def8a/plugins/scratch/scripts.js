/* Scratch Board declarative scripts */

let seq = 0;
export const newId = () => `s${Date.now().toString(36)}${(seq++).toString(36)}`;
export const copy = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

export const coerceEntries = (value) => {
  const seen = new Set();
  return (Array.isArray(value) ? value : [])
    .filter((one) => one && typeof one === "object" && typeof one.kind === "string" && one.kind)
    .map((one, index) => {
      let id = typeof one.id === "string" && one.id ? one.id : `s${index}`;
      while (seen.has(id)) id = newId();
      seen.add(id);
      return { id, kind: one.kind, value: one.value === undefined ? null : one.value };
    });
};

const BLANK = { id: "", kind: "text", value: null };

export const shownAs = (kind, valueTypes = {}) => {
  const types = Object.entries(valueTypes);
  const found = types.find(([, def]) => def.stash === kind) || types.find(([, def]) => def.port === kind);
  if (!found) return null;
  return { type: found[0], control: "valuecard" };
};

export const kindsShown = (valueTypes = {}) => [
  ...new Set(
    Object.values(valueTypes)
      .flatMap((def) => [def.stash, def.port])
      .filter((one) => typeof one === "string")
  ),
];

export const types = {
  "scratch.thing": {
    portKindOf: (entry) => (entry && entry.kind) || null,
    portRead: (entry) => entry?.value,
    methods: { heldValue: (p) => p.get(), needsSettling: (p) => isTransient(p.get()?.value) },
    defaultValue: () => ({ ...BLANK }),
    coerce: (value) => coerceEntries([value])[0] || { ...BLANK },
    coerceList: coerceEntries,
    format: (value) => (value && value.kind) || "\u2014",
  },
};

// A picture that came as an address on the ComfyUI server is not one the
// board can keep: fetched and kept as a file of the library's.
const isTransient = (value) => typeof value === "string" && /^\/api\/comfy\/view\?/.test(value);
const asDataUrl = async (src) => {
  const blob = await (await fetch(src)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

const withoutEntry = (entries, id) => coerceEntries(entries).filter((one) => one.id !== id);

// Whether the board holds nothing yet: its drop strip is tall then.
export const derived = {
  "scratch.empty": (api, item, { read }) => !(read("entries") || []).length,
};

export const actions = {
  "scratch.put": {
    async run({ entries, value, kind }) {
      return { entries: [...coerceEntries(entries), { id: newId(), kind, value: copy(value) }] };
    },
  },
  "scratch.remove": {
    async run({ entries, id }) {
      return { entries: withoutEntry(entries, id) };
    },
  },
  // Kept as a preset of the type the board shows it as, under a name asked for.
  "scratch.keep": {
    async run({ entries, id, type }, { api, prompt, status }) {
      const name = String((await prompt("mu.prompt.presetName", {}, { title: "mu.action.keepAsPreset" })) || "").trim();
      if (!name) return {};
      const one = coerceEntries(entries).find((other) => other.id === id);
      if (!one) return {};
      try {
        await api.store.save({ type, name, value: copy(one.value) });
        status("mu.status.kept", { name });
      } catch (error) {
        status("scratch.status.failed", { error: error.message || error });
      }
      return {};
    },
  },
  // Pictures and videos that came as addresses on the ComfyUI server, one after another; what is
  // on the board is read again before each is put back, so nothing put down meanwhile is lost.
  "scratch.settle": {
    async run({ entries }, { api, read, write, status }) {
      const failed = new Set();
      let latest = coerceEntries(entries);
      for (;;) {
        const next = latest.find((one) => (one.kind === "image" || one.kind === "video") && isTransient(one.value) && !failed.has(one.value));
        if (!next) return { entries: latest };
        const from = next.value;
        try {
          const kept = await api.store.keepFile(await asDataUrl(from));
          latest = coerceEntries(read("entries")).map((one) => (one.value === from ? { ...one, value: kept } : one));
          write({ entries: latest });
        } catch (error) {
          failed.add(from);
          status("scratch.status.failed", { error: error.message || error });
          latest = coerceEntries(read("entries"));
        }
      }
    },
  },
};

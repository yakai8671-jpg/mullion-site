/* Scratch Board declarative scripts */

export const copy = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

// A thing on the board: what kind it is and the value. The board keeps each as { id, value }.
const BLANK = { kind: "text", value: null };
const coerceThing = (one) =>
  one && typeof one === "object" && typeof one.kind === "string" && one.kind ? { kind: one.kind, value: one.value === undefined ? null : one.value } : { ...BLANK };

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
    coerce: coerceThing,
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

// Whether the board holds nothing yet: its drop strip is tall then.
export const derived = {
  "scratch.empty": (api, item, { read }) => !(read("entries") || []).length,
};

export const actions = {
  "scratch.put": {
    async run({ entries, value, kind }) {
      return { entries: [...(Array.isArray(entries) ? entries : []), { kind, value: copy(value) }] };
    },
  },
  // Pictures and videos that came as addresses on the ComfyUI server, one after another; what is
  // on the board is read again before each is put back, so nothing put down meanwhile is lost.
  // Handed the board as it keeps it ({ id, value }: `entries`), so a thing settled keeps its id.
  "scratch.settle": {
    async run({ entries }, { api, read, write, status }) {
      const failed = new Set();
      const things = (list) => (Array.isArray(list) ? list : []).filter((one) => one && typeof one.id === "string");
      let latest = things(entries);
      for (;;) {
        const next = latest.find((one) => (one.value?.kind === "image" || one.value?.kind === "video") && isTransient(one.value.value) && !failed.has(one.value.value));
        if (!next) return { entries: latest };
        const from = next.value.value;
        try {
          const kept = await api.store.keepFile(await asDataUrl(from));
          latest = things(read("entries")).map((one) => (one.value?.value === from ? { ...one, value: { ...one.value, value: kept } } : one));
          write({ entries: latest });
        } catch (error) {
          failed.add(from);
          status("scratch.status.failed", { error: error.message || error });
          latest = things(read("entries"));
        }
      }
    },
  },
};

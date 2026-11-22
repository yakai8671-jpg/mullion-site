import { ACC, chordOf, noteOf } from "./note.js";
import { abcDocument, abcOf, contextFor, documentOf, sectionsOf } from "./sections.js";
import * as score from "./score.js";
import { createPlayer } from "./player.js";

// A lyric section, and a list of them, are their own kinds; text goes into and
// comes out of them as the lyrics are written out ([Verse] and its words).
export function lyricFromText(text) {
  const taken = sectionsOf(String(text ?? ""), false);
  if (taken.length === 1) return { id: "", name: taken[0].name, text: taken[0].text };
  return { id: "", name: "", text: taken.length ? documentOf(taken, false) : "" };
}

export function initialize(api) {
  const core = api.core;
  core.registerPortConversion("yue2.lyric", "text", (value) => documentOf([value], false));
  core.registerPortConversion("text", "yue2.lyric", lyricFromText);
  core.registerPortConversion("list:yue2.lyric", "text", (value) => documentOf(value, false));
  core.registerPortConversion("text", "list:yue2.lyric", (text) => sectionsOf(String(text ?? ""), false));
}

export const types = {
  "yue2.note": {
    coerce: noteOf,
    format: (value) => {
      const v = noteOf(value);
      return v ? `${v.layer} · ${v.letter}${ACC[v.alt] ?? ""}${v.oct}` : "";
    },
  },
  "yue2.chord": {
    coerce: chordOf,
    format: (value) => {
      const v = chordOf(value);
      return v ? `${v.root}${v.quality}${v.bass ? `/${v.bass}` : ""}` : "";
    },
  },
  "yue2.lyric": {
    list: {
      methods: {
        text: (p) => documentOf(p.get(), false),
        setText: (p, value) => p.set(sectionsOf(value, false)),
      },
    },
    coerce: (value) => sectionsOf([value], false)[0] || { id: "", name: "", text: "" },
    coerceList: (value) => sectionsOf(value, false),
    format: (value) => (value && value.name) || "—",
    // Carried as the section it is. Text put into one comes through the
    // conversion below; text that names no section keeps the entry's name.
    portWrite: (value, _kind, entry, fromKind) => {
      if (!entry) return value;
      const taken = sectionsOf([value], false)[0] || { name: "", text: "" };
      return { ...entry, name: fromKind === "text" && !taken.name ? entry.name : taken.name, text: taken.text };
    },
  },
  "yue2.part": {
    coerce: (value) => sectionsOf([value], true)[0] || { id: "", name: "", text: "" },
    coerceList: (value) => sectionsOf(value, true),
    format: (value) => (value && value.name) || "—",
    portRead: (value) => documentOf([value], true),
    portWrite: (value, _kind, entry) => {
      if (!entry) return value;
      const taken = sectionsOf(String(value ?? ""), true);
      if (taken.length === 1 && taken[0].name) return { ...entry, name: taken[0].name, text: taken[0].text };
      return { ...entry, text: taken.length ? documentOf(taken, true) : "" };
    },
  },
  "yue2.abc": {
    coerce: abcOf,
    format: (value) => `${abcOf(value).sections.length}`,
    portRead: (value) => abcDocument(value),
    methods: {
      text: (p) => abcDocument(p.get()),
      setText: (p, value) => p.set(abcOf(value)),
    },
  },
};

const selectedPart = (read) => {
  const parts = sectionsOf(read("parts"), true);
  const index = Math.max(0, parts.findIndex((entry) => entry.id === read("part")));
  return { parts, index, selected: parts[index] };
};
export const derived = {
  scoreText: (_api, _item, { read }) => selectedPart(read).selected?.text || "",
  scorePart: (_api, _item, { read }) => selectedPart(read).selected?.id || "",
  scoreParts: (_api, _item, { read }) => selectedPart(read).parts.map((entry) => ({ value: entry.id, label: entry.name || "—" })),
  scoreContext: (_api, _item, { read }) => { const { parts, index } = selectedPart(read); return contextFor(read("header") || "", parts, index); },
  ...rollDerived(),
};

// ---- the piano roll's bars (the score editor's own values, read by its bars) --------------------------
// The roll as the score editor holds it: the open part's text and context, its model, the selection.
function rollOf(read) {
  const { parts, index, selected: entry } = selectedPart(read);
  const text = entry?.text || "";
  const ctx = contextFor(read("header") || "", parts, index);
  const parsed = score.parse(text, ctx);
  const model = parsed.ok ? parsed.model : null;
  const layers = score.layersOf(score.LAYERS.filter((layer) => read(`show${layer}`) !== false));
  const selected = read("selected");
  // What is selected in a layer not shown is not selected.
  let found = score.find(model, selected);
  if (found && !layers.has(found.kind === "chord" ? score.CHORDS : found.voice)) found = null;
  return { parts, index, part: entry?.id || "", text, ctx, model, layers, selected: found ? selected : null, found, position: Number(read("position")) || 0 };
}
const propsReader = (item) => (key) => item.props?.[key];
// A derived value's write goes to the item's own properties through its API, so what reads them is drawn again.
const setProp = (api, item, key, value) => {
  if (api?.items?.set) api.items.set(item.id, key, value);
  else item.props[key] = value;
};

function rollDerived() {
  const R = (fn) => (_api, _item, { read, t }) => fn(rollOf(read), t || ((k) => k));
  return {
    rollId: (_api, item) => item.id,
    rollLayerList: R((r) => [...r.layers]),
    selectedNote: {
      read: (_api, item) => {
        const f = rollOf(propsReader(item)).found;
        return f && f.kind === "note" ? { layer: f.voice, letter: f.note.letter, alt: f.note.alt, oct: f.note.oct, len: f.note.d } : null;
      },
      write: (_api, value, item) => {
        const r = rollOf(propsReader(item));
        const done = score.setNote(r.text, r.ctx, r.selected, value);
        if (!done) return;
        setProp(_api, item, "selected", done.selected);
        setProp(_api, item, "parts", score.withText(r.parts, r.part, done.text));
        score.blip(done.midi);
      },
    },
    selectedChord: {
      read: (_api, item) => {
        const f = rollOf(propsReader(item)).found;
        return f && f.kind === "chord" ? score.parseChord(f.chord.text) || { root: "C", quality: "", bass: "" } : null;
      },
      write: (_api, value, item) => {
        const r = rollOf(propsReader(item));
        const done = score.setChord(r.text, r.ctx, r.selected, value);
        if (done) setProp(_api, item, "parts", score.withText(r.parts, r.part, done.text));
      },
    },
    rollLengths: R((r) => ({ len: score.lengthOptions(r.ctx, r.found && r.found.kind === "note" ? r.found.note.d : 0) })),
    rollChordLead: R((_r, t) => [{ key: "layer", label: t("yue2.roll.layer"), value: t("yue2.roll.layerChords") }]),
    rollZoomOutOff: (_api, _item, { read }) => (Number(read("zoom")) || 100) <= score.ZOOM_MIN,
    rollZoomInOff: (_api, _item, { read }) => (Number(read("zoom")) || 100) >= score.ZOOM_MAX,
    rollNoteShown: R((r) => !(r.found && r.found.kind === "chord")),
    rollChordShown: R((r) => Boolean(r.found && r.found.kind === "chord")),
    rollBackTitle: R((r, t) => t(r.position > 0 || r.index <= 0 ? "yue2.roll.toStart" : "yue2.roll.prevPart")),
    rollBackOff: R((r) => !(r.position > 0 || r.index > 0)),
    rollPrevBarOff: R((r) => !r.model || !r.model.bars.length || r.position <= 0),
    rollNextBarOff: R((r) => !r.model || !r.model.bars.length || score.barAt(r.model, r.position) >= r.model.bars.length - 1),
    rollNextPartOff: R((r) => r.index >= r.parts.length - 1),
    rollPrevNoteOff: R((r) => {
      const { list, at } = score.neighbours(r.model, r.selected, r.layers);
      return at < 0 ? !list.length : at <= 0;
    }),
    rollNextNoteOff: R((r) => {
      const { list, at } = score.neighbours(r.model, r.selected, r.layers);
      return at < 0 ? !list.length : at >= list.length - 1;
    }),
    rollPlayTitle: R((r, t) => {
      const entry = r.parts[r.index];
      return entry ? `${t("yue2.abc.play")} · ${entry.name || "—"} (${r.index + 1}/${r.parts.length})` : t("yue2.abc.play");
    }),
    rollPlayOff: R((r) => !r.model || !(score.VOICES.some((v) => r.layers.has(v) && r.model.notes[v].length) || (r.layers.has(score.CHORDS) && r.model.chords.length))),
    rollNoMeasure: R((r) => !r.model || !r.model.bars.length),
  };
}

// The inputs every roll action is handed, as rollOf reads them.
const rollIn = (inputs) => rollOf((key) => inputs[key]);

export const actions = {
  // What the canvas did: the text (a note put down, moved, a chord, a measure moved), the selection, the
  // place playing starts from, the zoom -- whichever it says.
  "yue2.roll.edit": {
    run: ({ parts, part, edit }) => {
      const out = {};
      const e = edit && typeof edit === "object" ? edit : {};
      if (typeof e.text === "string") out.parts = score.withText(parts, part, e.text);
      if (Object.hasOwn(e, "selected")) out.selected = e.selected || null;
      if (Number.isFinite(e.position)) out.position = Math.max(0, e.position);
      if (Number.isFinite(e.zoom)) out.zoom = e.zoom;
      return out;
    },
  },
  "yue2.roll.zoom": {
    run: ({ zoom, direction }) => ({ zoom: score.zoomStep(zoom, direction) }),
  },
  "yue2.roll.step": {
    run: (inputs) => {
      const r = rollIn(inputs);
      const done = score.step(r.text, r.ctx, r, inputs.by, Number(inputs.direction) || 1);
      if (!done) return {};
      if (done.part === undefined) {
        score.blip(done.midi);
        return { selected: done.selected ?? null, position: done.position };
      }
      // Another song part: opened at its start, its first note selected.
      const target = r.parts[r.index + done.part];
      if (!target) return {};
      const ctx = contextFor(inputs.header || "", r.parts, r.index + done.part);
      const parsed = score.parse(target.text, ctx);
      const first = parsed.ok ? score.firstNoteIn(parsed.model, r.layers, 0, Infinity) : null;
      return { part: target.id, selected: first, position: 0 };
    },
  },
  "yue2.roll.remove": {
    run: (inputs) => {
      const r = rollIn(inputs);
      const done = score.remove(r.text, r.ctx, r.selected);
      return done ? { parts: score.withText(r.parts, r.part, done.text), selected: null } : {};
    },
  },
  "yue2.roll.measure": {
    run: (inputs) => {
      const r = rollIn(inputs);
      const done = inputs.op === "delete" ? score.deleteMeasure(r.text, r.ctx, r.position) : score.addMeasure(r.text, r.ctx, r.position);
      return done ? { parts: score.withText(r.parts, r.part, done.text), selected: null, position: done.position } : {};
    },
  },
  // Plays the layers shown from the place, until it ends or is stopped; the canvas draws where it is.
  "yue2.roll.play": {
    run: (inputs, { signal }) => {
      const r = rollIn(inputs);
      if (!r.model) return {};
      const sound = score.soundOf(r.model, r.ctx, r.layers);
      if (!sound.notes.length) return {};
      const id = inputs.id;
      return new Promise((resolve) => {
        let player = null;
        const finish = () => {
          if (player) player.stop();
          score.PLAYING.delete(id);
          resolve({});
        };
        player = createPlayer({
          onTick: (whole) => {
            const at = score.PLAYING.get(id);
            if (at) at.tick = whole * 1024;
          },
          onEnd: finish,
        });
        score.PLAYING.set(id, { tick: r.position });
        signal?.addEventListener("abort", finish, { once: true });
        player.start(sound, new Set(), r.position / 1024);
      });
    },
  },
};

/* The piano roll's score, apart from any drawing: what the canvas (roll.js), the score editor's derived
 * values and its actions (scripts.js) all read the same way.
 *
 * A section's text is parsed into the dialect's model (abcmodel.js) and written back whole. What is
 * selected is named by where it is, not held: { kind: "note", voice, t } (a voice is monophonic, so one
 * note begins at a tick) or { kind: "chord", t }. The place playing starts from is a tick (`position`), and
 * the measure selected is the one it is in.
 */
import {
  TICKS_PER_QUARTER,
  VOICES,
  parseBody,
  serializeBody,
  placeNote,
  insertBar,
  deleteBar,
  midiOf,
  unitTicks,
  parseChord,
  chordText,
} from "./abcmodel.js";
import { sectionsOf } from "./sections.js";

export { VOICES };
// The layers of a roll: the two voices, and the chords over them.
export const CHORDS = "Chords";
export const LAYERS = [...VOICES, CHORDS];

// How far the zoom goes (percent), and a step of it: a quarter as much again, on the tens.
export const ZOOM_MIN = 40;
export const ZOOM_MAX = 340;
export const zoomStep = (zoom, direction) => {
  const now = Number(zoom) || 100;
  const next = Math.round((direction > 0 ? now * 1.25 : now / 1.25) / 10) * 10;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next === now ? now + Math.sign(direction) * 10 : next));
};

// What a chord is made of, as steps over its root.
const CHORD_STEPS = {
  "": [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
  dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], sus4: [0, 5, 7], sus2: [0, 2, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9],
  "7sus4": [0, 5, 7, 10], "m(maj7)": [0, 3, 7, 11],
};
const rootSemitone = (name) => ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[name[0]] + (name[1] === "#" ? 1 : name[1] === "b" ? -1 : 0) + 12) % 12;

// ---- the text ----------------------------------------------------------------------------------------------
// Parsed once per text and context: every derived value and every draw asks.
const parsedCache = new Map();
export function parse(text, ctx) {
  const key = `${text}\u0000${JSON.stringify(ctx)}`;
  let parsed = parsedCache.get(key);
  if (!parsed) {
    parsed = parseBody(String(text || ""), ctx || {});
    parsedCache.set(key, parsed);
    if (parsedCache.size > 40) parsedCache.delete(parsedCache.keys().next().value);
  }
  return parsed;
}

// A fresh model to change (the cached one is shared).
export function modelOf(text, ctx) {
  const parsed = parseBody(String(text || ""), ctx || {});
  return parsed.ok ? parsed.model : null;
}

export const write = (model, ctx) => {
  model.chords.sort((a, b) => a.t - b.t);
  return serializeBody(model, ctx);
};

export const endOf = (model) => (model.bars.length ? model.bars[model.bars.length - 1].t + model.bars[model.bars.length - 1].len : 0);
export const barAt = (model, tick) => {
  let at = 0;
  model.bars.forEach((bar, i) => {
    if (bar.t <= tick) at = i;
  });
  return at;
};
export const keyAt = (model, tick, ctx) =>
  (model.bars.find((b) => tick >= b.t && tick < b.t + b.len) || model.bars[model.bars.length - 1] || { key: ctx.key }).key;

// ---- the layers ------------------------------------------------------------------------------------------
export const layersOf = (value) => {
  const list = Array.isArray(value) ? value.filter((one) => LAYERS.includes(one)) : LAYERS;
  return new Set(list);
};
// The voice a new note goes to: the selected note's, else the first shown.
export const activeVoice = (layers, selected) =>
  (selected && selected.kind === "note" && layers.has(selected.voice) ? selected.voice : VOICES.find((v) => layers.has(v)) || null);

// ---- the selection ---------------------------------------------------------------------------------------
export const noteRef = (voice, note) => ({ kind: "note", voice, t: note.t });
export const chordRef = (chord) => ({ kind: "chord", t: chord.t });

// What a selection names in a model: { kind: "note", voice, note } | { kind: "chord", chord } | null.
export function find(model, selected) {
  if (!model || !selected || typeof selected !== "object") return null;
  if (selected.kind === "chord") {
    const chord = model.chords.find((c) => c.t === selected.t);
    return chord ? { kind: "chord", chord } : null;
  }
  if (selected.kind === "note" && VOICES.includes(selected.voice)) {
    const note = model.notes[selected.voice].find((n) => n.t === selected.t);
    return note ? { kind: "note", voice: selected.voice, note } : null;
  }
  return null;
}

// The ones a selection moves among: the chords when a chord is selected, else the notes of the selected
// note's voice (the voice a new note would go to when nothing is).
export function neighbours(model, selected, layers) {
  const found = find(model, selected);
  if (!model) return { list: [], at: -1 };
  if (found && found.kind === "chord") {
    const list = [...model.chords].sort((a, b) => a.t - b.t);
    return { kind: "chord", list, at: list.indexOf(found.chord) };
  }
  const voice = found ? found.voice : activeVoice(layers, null);
  if (!voice) return { list: [], at: -1 };
  const list = [...model.notes[voice]].sort((a, b) => a.t - b.t);
  return { kind: "note", voice, list, at: found ? list.indexOf(found.note) : -1 };
}

// The first note of the layers shown that begins in [from, to).
export function firstNoteIn(model, layers, from, to) {
  let best = null;
  for (const voice of VOICES) {
    if (!layers.has(voice)) continue;
    for (const n of model.notes[voice]) if (n.t >= from && n.t < to && (!best || n.t < best.t)) best = noteRef(voice, n);
  }
  return best;
}

// ---- a note's lengths ----------------------------------------------------------------------------------
// The lengths this score can be written in: whole units of its L:.
export function lengthOptions(ctx, len) {
  const unit = unitTicks(ctx);
  const label = { 4: "1", 3: "1/2.", 2: "1/2", 1.5: "1/4.", 1: "1/4", 0.75: "1/8.", 0.5: "1/8", 0.375: "1/16.", 0.25: "1/16", 0.1875: "1/32.", 0.125: "1/32", 0.0625: "1/64" };
  const list = Object.keys(label)
    .map(Number)
    .sort((a, b) => b - a)
    .map((q) => ({ value: Math.round(q * TICKS_PER_QUARTER), label: label[q] }))
    .filter((one) => one.value % unit === 0);
  if (len && !list.some((one) => one.value === len)) list.push({ value: len, label: `${len / unit}` });
  return list;
}

// ---- edits that write the text --------------------------------------------------------------------------
// Each takes the text and context and gives back { text, selected? , position? } (or null: nothing changed).
export function setNote(text, ctx, selected, value) {
  const model = modelOf(text, ctx);
  const found = find(model, selected);
  if (!found || found.kind !== "note" || !value) return null;
  const n = found.note;
  let voice = found.voice;
  if (value.layer && value.layer !== voice && VOICES.includes(value.layer)) {
    model.notes[voice] = model.notes[voice].filter((one) => one !== n);
    voice = value.layer;
  }
  Object.assign(n, { letter: value.letter, alt: Number(value.alt) || 0, oct: Number(value.oct) });
  n.d = Math.max(unitTicks(ctx), Math.min(Number(value.len) || n.d, endOf(model) - n.t));
  placeNote(model, voice, n);
  return { text: write(model, ctx), selected: noteRef(voice, n), midi: midiOf(n) };
}

export function setChord(text, ctx, selected, value) {
  const model = modelOf(text, ctx);
  const found = find(model, selected);
  if (!found || found.kind !== "chord" || !value) return null;
  found.chord.text = chordText(value);
  return { text: write(model, ctx) };
}

export function remove(text, ctx, selected) {
  const model = modelOf(text, ctx);
  const found = find(model, selected);
  if (!found) return null;
  if (found.kind === "note") model.notes[found.voice] = model.notes[found.voice].filter((n) => n !== found.note);
  else model.chords = model.chords.filter((c) => c !== found.chord);
  return { text: write(model, ctx), selected: null };
}

// A measure of rests after the one the place is in (the first, with none).
export function addMeasure(text, ctx, position) {
  const model = modelOf(text, ctx);
  if (!model) return null;
  const at = model.bars.length ? barAt(model, position) + 1 : 0;
  const bar = insertBar(model, at, ctx);
  return { text: write(model, ctx), selected: null, position: bar.t };
}

export function deleteMeasure(text, ctx, position) {
  const model = modelOf(text, ctx);
  if (!model || !model.bars.length) return null;
  const index = barAt(model, position);
  deleteBar(model, index);
  const left = model.bars.length;
  return { text: write(model, ctx), selected: null, position: left ? model.bars[Math.min(index, left - 1)].t : 0 };
}

// ---- moving the place ---------------------------------------------------------------------------------
// direction -1 / 1 over "note" (the selection's neighbours), "bar" (the measures) or "part" (the start of
// this part, else the parts: the caller moves among parts when `part` comes back).
export function step(text, ctx, { selected, position, layers }, by, direction) {
  const model = parse(text, ctx).ok ? parse(text, ctx).model : null;
  if (!model) return by === "part" ? { part: direction } : null;
  if (by === "note") {
    const { kind, voice, list, at } = neighbours(model, selected, layers);
    const target = list[at < 0 ? (direction > 0 ? 0 : list.length - 1) : at + direction];
    if (!target) return null;
    return { selected: kind === "chord" ? chordRef(target) : noteRef(voice, target), position: target.t, midi: kind === "chord" ? null : midiOf(target) };
  }
  if (by === "bar") {
    const bars = model.bars;
    if (!bars.length) return null;
    const at = barAt(model, position);
    const target = direction > 0 ? bars[at + 1] : position > bars[at].t ? bars[at] : bars[at - 1];
    if (!target) return null;
    return { position: target.t, selected: firstNoteIn(model, layers, target.t, target.t + target.len) };
  }
  if (by === "part") {
    if (direction < 0 && position > 0) return { position: 0, selected: firstNoteIn(model, layers, 0, Infinity) };
    return { part: direction };
  }
  return null;
}

// ---- playing ----------------------------------------------------------------------------------------------
// The roll's notes as the player takes them (whole notes): the two voices and the chords as three tracks --
// the layers shown, and only those. A chord sounds as its notes held until the next chord.
export function soundOf(model, ctx, layers) {
  const secondsPerWhole = 240 / (Number(ctx.bpm) || 120);
  const notes = VOICES.flatMap((voice, track) => (layers.has(voice) ? model.notes[voice] : []).map((n) => ({
    start: n.t / 1024, duration: n.d / 1024, pitch: midiOf(n), volume: 90, track,
  })));
  if (layers.has(CHORDS)) {
    const chords = [...model.chords].sort((a, b) => a.t - b.t);
    chords.forEach((chord, i) => {
      const parts = parseChord(chord.text);
      if (!parts) return;
      const stop = i + 1 < chords.length ? chords[i + 1].t : endOf(model);
      const pitches = (CHORD_STEPS[parts.quality] || CHORD_STEPS[""]).map((s) => 48 + rootSemitone(parts.root) + s);
      if (parts.bass) pitches.push(36 + rootSemitone(parts.bass));
      for (const pitch of pitches) notes.push({ start: chord.t / 1024, duration: (stop - chord.t) / 1024, pitch, volume: 60, track: VOICES.length });
    });
  }
  notes.sort((a, b) => a.start - b.start);
  return { voices: LAYERS, notes, secondsPerWhole, seconds: (endOf(model) / 1024) * secondsPerWhole };
}

// What is playing, by score editor: the place it has reached (ticks) for the canvas to draw.
export const PLAYING = new Map();

// One shared voice for hearing a note as it is put down.
let AUDIO = null;
export function blip(midi) {
  if (!Number.isFinite(midi)) return;
  try {
    AUDIO = AUDIO || new AudioContext();
    AUDIO.resume();
    const at = AUDIO.currentTime;
    const osc = AUDIO.createOscillator();
    const gain = AUDIO.createGain();
    osc.type = "triangle";
    osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.18, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.3);
    osc.connect(gain).connect(AUDIO.destination);
    osc.start(at);
    osc.stop(at + 0.32);
  } catch {
    /* no sound is not an error */
  }
}

// The parts, as the score editor keeps them, with one part's text replaced.
export const withText = (parts, part, text) =>
  sectionsOf(parts, true).map((entry) => (entry.id === part ? { ...entry, text } : entry));

export { midiOf, parseChord, unitTicks };

/* yue2.roll -- a section of YuE2's ABC as a piano roll, drawn on the shell's canvas (control `yue2.roll`,
 * `extends: "canvas"`).
 *
 * Time runs along, pitch up, the two voices in two colours, the measures drawn from the meter, their
 * numbers in a row over them and the chords in a lane under that. What it edits is the section's text, and
 * it hands the text back whole through `onEdit` (score.js / abcmodel.js write the tokens, so what is drawn
 * cannot be written wrongly); with it the selection and the place playing starts from.
 *
 *   click a bare place     a note there, as long as the last one (or the grid)
 *   drag a bare place      a note as long as the drag
 *   drag a note            move it in time and pitch;  its right edge: its length
 *   click the chord lane   a chord there; drag one to move it
 *   a measure's number     playing starts from it;  its grip (left end): drag to move the measure
 *   the wheel              along the score (Ctrl: the zoom)
 *   Delete / arrows        remove / move the selected one ([ ] shorten, lengthen; Shift: an octave)
 *
 * The layers shown, the zoom, the transport and the selected note's card are the score editor's bars; the
 * values they and this drawing share are the item's (layers, zoom, selected, position).
 *
 * Params: itemId, text (the section's body), ctx ({den, meter, key, bpm} where it begins), layers, zoom,
 * selected ({kind, voice, t}), position (ticks), readonly, onEdit({ value: { text?, selected?, position?, zoom? } }).
 */
import { TICKS_PER_QUARTER, VOICES, placeNote, moveBar as moveBarTo, spell } from "./abcmodel.js";
import * as score from "./score.js";

const ROW_H = 12;
const GUTTER_W = 44;
const BARS_H = 24;
const CHORDS_H = 24;
const HEAD_H = BARS_H + CHORDS_H;
const SCROLLBAR_H = 8;
const GRIP_W = 14;
// How wide a quarter note is at 100%, and how far the zoom goes (percent).
const ZOOM_BASE = 48;
const { ZOOM_MIN, ZOOM_MAX } = score;
// The narrowest a grid step may be drawn, in pixels: the grid follows the zoom.
const SNAP_MIN_PX = 10;
const SNAPS = [1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1];
const SHARPS = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const BLACK = new Set([1, 3, 6, 8, 10]);
const ACC = { "-2": "\u{1d12b}", "-1": "♭", 0: "", 1: "♯", 2: "\u{1d12a}" };
const INS_COLOR = "#d9822b";

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const noteName = (n) => `${n.letter}${ACC[n.alt] ?? ""}${n.oct}`;

let t = (key) => key;
export function initialize({ core }) {
  t = core.t;
}

// ---- what is drawn from ------------------------------------------------------------------------------
function paramsOf(surface) {
  const p = surface.params || {};
  return {
    itemId: p.itemId || "",
    text: String(p.text || ""),
    ctx: p.ctx && typeof p.ctx === "object" ? p.ctx : { den: 32, meter: [4, 4], key: "C" },
    layers: score.layersOf(p.layers),
    zoom: clamp(Number(p.zoom) || 100, ZOOM_MIN, ZOOM_MAX),
    selected: p.selected || null,
    position: Math.max(0, Number(p.position) || 0),
    readonly: Boolean(p.readonly),
    onEdit: typeof p.onEdit === "function" ? p.onEdit : null,
  };
}

const px = (p) => (ZOOM_BASE * p.zoom) / 100 / TICKS_PER_QUARTER; // ticks → pixels

// The coarsest grid every note and measure of this score sits on, not coarser than an eighth.
function autoSnap(model, ctx) {
  const unit = score.unitTicks(ctx);
  let g = 0;
  for (const bar of model.bars) g = gcd(g, bar.len);
  for (const voice of VOICES) for (const n of model.notes[voice]) g = gcd(gcd(g, n.t), n.d);
  for (const c of model.chords) g = gcd(g, c.t);
  const fits = SNAPS.filter((s) => s % unit === 0 && (g === 0 || g % s === 0) && s <= 128);
  return fits[0] || unit;
}

// The grid notes are placed on follows the zoom: the finest step still wide enough to aim at, never
// coarser than what the score itself sits on.
function snapOf(st, p) {
  const unit = score.unitTicks(p.ctx);
  const steps = SNAPS.filter((s) => s % unit === 0 || s === unit).reverse();
  const wide = steps.find((s) => s * px(p) >= SNAP_MIN_PX) || steps[steps.length - 1] || unit;
  return Math.min(st.auto, wide);
}

function pitches(model) {
  return VOICES.flatMap((v) => model.notes[v]).map(score.midiOf);
}

function fitRange(st, model) {
  const all = pitches(model);
  if (!all.length) {
    st.lo = 55;
    st.hi = 79;
    return;
  }
  let lo = Math.min(...all) - 4;
  let hi = Math.max(...all) + 4;
  if (hi - lo < 24) {
    const mid = Math.round((hi + lo) / 2);
    lo = mid - 12;
    hi = mid + 12;
  }
  st.lo = Math.max(0, lo);
  st.hi = Math.min(127, hi);
}

// After an edit the range only widens, so the picture does not shift under the pointer.
function growRange(st, model) {
  const all = pitches(model);
  if (!all.length) return;
  st.lo = Math.max(0, Math.min(st.lo, Math.min(...all) - 2));
  st.hi = Math.min(127, Math.max(st.hi, Math.max(...all) + 2));
}

// The model the drawing shows: the one being dragged, else the one just written (until the text comes
// back), else the text's.
function modelFor(st, p) {
  if (st.drag && st.drag.model) return st.drag.model;
  if (st.pending && st.pending.text !== p.text && st.pending.base === st.seenText) return st.pending.model;
  st.pending = null;
  const parsed = score.parse(p.text, p.ctx);
  return parsed.ok ? parsed.model : null;
}

// What the drawing names as selected: the drag's, the pending one's, or the item's.
const selectedFor = (st, p) => (st.drag && st.drag.selected !== undefined ? st.drag.selected : st.pending ? st.pending.selected : p.selected);

// ---- geometry ------------------------------------------------------------------------------------------
function geometry(surface, st, p, model) {
  const k = px(p);
  const end = model ? score.endOf(model) : 0;
  const width = surface.size.width;
  const plotW = Math.max(1, width - GUTTER_W);
  const content = Math.max(40, end * k);
  st.scrollX = clamp(st.scrollX, 0, Math.max(0, content - plotW + 24));
  return {
    k,
    end,
    plotW,
    content,
    x: (tick) => GUTTER_W + tick * k - st.scrollX,
    tickAt: (x) => (x - GUTTER_W + st.scrollX) / k,
    y: (midi) => HEAD_H + (st.hi - midi) * ROW_H,
    midiAt: (y) => st.hi - Math.floor((y - HEAD_H) / ROW_H),
    bottom: HEAD_H + (st.hi - st.lo + 1) * ROW_H,
  };
}

// The roll is as tall as its rows, with room for its scroll bar under them.
function fitHeight(surface, st) {
  const height = HEAD_H + (st.hi - st.lo + 1) * ROW_H + SCROLLBAR_H + 2;
  if (st.height !== height) {
    st.height = height;
    surface.setHeight(height);
  }
}

function revealTick(st, g, tick, width = 0) {
  const x = tick * g.k;
  if (x < st.scrollX) st.scrollX = Math.max(0, x - 20);
  else if (x + width * g.k > st.scrollX + g.plotW) st.scrollX = x + width * g.k - g.plotW + 20;
}

// ---- drawing ---------------------------------------------------------------------------------------------
function draw(surface) {
  const st = surface.roll;
  const p = paramsOf(surface);
  const theme = surface.theme();
  const ctxSig = `${p.itemId}\u0000${JSON.stringify(p.ctx)}`;
  const parsed = score.parse(p.text, p.ctx);
  // A text that cannot be drawn says why, in the middle.
  if (!parsed.ok && !(st.drag && st.drag.model)) {
    surface.setNote(t("yue2.roll.unsupported", { reason: parsed.reason || "" }));
    surface.setHeight(0);
    st.height = 0;
    const g = surface.canvas.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, surface.canvas.width, surface.canvas.height);
    return;
  }
  surface.setNote("");
  if (p.text !== st.seenText) {
    const model = parsed.model;
    st.auto = autoSnap(model, p.ctx);
    if (ctxSig !== st.ctxSig) {
      fitRange(st, model);
      st.scrollX = 0;
    } else growRange(st, model);
    st.ctxSig = ctxSig;
    st.seenText = p.text;
  }
  const model = modelFor(st, p);
  if (!model) return;
  fitHeight(surface, st);
  const playing = score.PLAYING.get(p.itemId);
  const g = geometry(surface, st, p, model);
  // The place moved from outside (a button of the bar): brought into sight.
  if (p.position !== st.seenPosition) {
    st.seenPosition = p.position;
    revealTick(st, g, p.position);
  }
  if (playing) {
    const x = playing.tick * g.k;
    if (x < st.scrollX || x > st.scrollX + g.plotW - 24) st.scrollX = Math.max(0, x - g.plotW / 3);
    if (!st.frame) st.frame = surface.nextFrame(() => {
      st.frame = 0;
      surface.requestDraw();
    });
  } else if (st.wasPlaying) surface.requestDraw();
  st.wasPlaying = Boolean(playing);

  const { width, height, ratio } = surface.size;
  const c = surface.canvas.getContext("2d");
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, width, height);
  c.fillStyle = theme.bg;
  c.fillRect(0, 0, width, height);
  const font = (size, weight = "") => `${weight} ${size}px ${theme.sans}`.trim();
  const tint = (color, alpha) => {
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = color;
    return () => c.restore();
  };
  const selected = selectedFor(st, p);
  const found = score.find(model, selected);
  const measure = model.bars.length ? score.barAt(model, p.position) : -1;

  // The plot, clipped right of the keys and under the head.
  c.save();
  c.beginPath();
  c.rect(GUTTER_W, HEAD_H, width - GUTTER_W, g.bottom - HEAD_H);
  c.clip();
  for (let m = st.hi; m >= st.lo; m--) {
    const pc = ((m % 12) + 12) % 12;
    if (BLACK.has(pc)) {
      const done = tint(theme.muted, 0.07);
      c.fillRect(GUTTER_W, g.y(m), width, ROW_H);
      done();
    }
    if (pc === 0) {
      const done = tint(theme.border, 1);
      c.fillRect(GUTTER_W, g.y(m) + ROW_H - 1, width, 1);
      done();
    }
  }
  model.bars.forEach((bar, i) => {
    const x0 = g.x(bar.t);
    const w = bar.len * g.k;
    if (i % 2) {
      const done = tint(theme.muted, 0.05);
      c.fillRect(x0, HEAD_H, w, g.bottom);
      done();
    }
    if (i === measure) {
      const done = tint(theme.accent, st.drag && st.drag.kind === "bar" && st.drag.index === i ? 0.2 : 0.1);
      c.fillRect(x0, HEAD_H, w, g.bottom);
      done();
    }
    c.fillStyle = theme.border;
    c.fillRect(Math.round(x0), HEAD_H, 1, g.bottom);
    const beat = tint(theme.border, 0.5);
    for (let b = TICKS_PER_QUARTER; b < bar.len; b += TICKS_PER_QUARTER) c.fillRect(Math.round(g.x(bar.t + b)), HEAD_H, 1, g.bottom);
    beat();
  });
  // Notes: the voice a new note would go to is not dimmed (with two shown).
  const active = score.activeVoice(p.layers, selected);
  const twoShown = VOICES.filter((v) => p.layers.has(v)).length > 1;
  const voiceColor = (voice) => (voice === "Vocal" ? theme.accent : INS_COLOR);
  const noteBox = (n) => ({ x: g.x(n.t), y: g.y(score.midiOf(n)) + 1, w: Math.max(3, n.d * g.k - 1), h: ROW_H - 2 });
  for (const voice of VOICES) {
    if (!p.layers.has(voice)) continue;
    for (const n of model.notes[voice]) {
      const midi = score.midiOf(n);
      if (midi < st.lo || midi > st.hi) continue;
      const box = noteBox(n);
      if (box.x + box.w < GUTTER_W || box.x > width) continue;
      const isSel = found && found.kind === "note" && found.note === n;
      c.save();
      c.globalAlpha = twoShown && active !== voice ? 0.4 : 1;
      c.fillStyle = voiceColor(voice);
      c.beginPath();
      c.roundRect(box.x, box.y, box.w, box.h, 2);
      c.fill();
      if (isSel) {
        c.lineWidth = 2;
        c.strokeStyle = theme.fg;
        c.stroke();
      }
      if (box.w > 30) {
        c.fillStyle = "#ffffff";
        c.font = font(9);
        c.textBaseline = "middle";
        c.fillText(noteName(n), box.x + 3, box.y + box.h / 2, box.w - 6);
      }
      c.restore();
    }
  }
  // The note being drawn.
  if (st.drag && st.drag.kind === "create") {
    const d = st.drag;
    c.save();
    c.globalAlpha = 0.55;
    c.fillStyle = voiceColor(d.voice);
    c.beginPath();
    c.roundRect(g.x(d.t0), g.y(d.midi) + 1, Math.max(3, d.d * g.k - 1), ROW_H - 2, 2);
    c.fill();
    c.restore();
  }
  c.restore();

  // The keys.
  c.fillStyle = theme.bg;
  c.fillRect(0, HEAD_H, GUTTER_W, g.bottom - HEAD_H);
  c.font = font(9);
  c.textBaseline = "middle";
  for (let m = st.hi; m >= st.lo; m--) {
    const pc = ((m % 12) + 12) % 12;
    if (BLACK.has(pc)) {
      const done = tint(theme.muted, 0.18);
      c.fillRect(0, g.y(m), GUTTER_W * 0.6, ROW_H);
      done();
      continue;
    }
    c.fillStyle = pc === 0 ? theme.fg : theme.muted;
    c.fillText(`${SHARPS[pc]}${pc === 0 ? Math.floor(m / 12) - 1 : ""}`, 4, g.y(m) + ROW_H / 2);
  }
  c.fillStyle = theme.border;
  c.fillRect(GUTTER_W - 1, HEAD_H, 1, g.bottom - HEAD_H);

  // The head: measure numbers, then the chord lane.
  c.save();
  c.beginPath();
  c.rect(GUTTER_W, 0, width - GUTTER_W, HEAD_H);
  c.clip();
  model.bars.forEach((bar, i) => {
    const x0 = g.x(bar.t);
    const w = bar.len * g.k;
    if (i === measure) {
      const done = tint(theme.accent, 0.14);
      c.fillRect(x0, 0, w, BARS_H);
      done();
    }
    c.fillStyle = theme.border;
    c.fillRect(Math.round(x0), 0, 1, HEAD_H);
    c.fillStyle = i === measure ? theme.accent : theme.muted;
    c.font = font(11, i === measure ? "600" : "");
    c.textBaseline = "middle";
    c.textAlign = "center";
    c.fillText(String(i + 1), x0 + w / 2, BARS_H / 2);
    c.textAlign = "start";
    // The grip a measure is moved by.
    if (!p.readonly && w >= 44) {
      c.fillStyle = i === measure ? theme.accent : theme.muted;
      for (let r = 0; r < 3; r++) for (let col = 0; col < 2; col++) c.fillRect(x0 + 4 + col * 4, 7 + r * 4, 2, 2);
    }
  });
  c.fillStyle = theme.border;
  c.fillRect(GUTTER_W, BARS_H - 1, width, 1);
  c.fillRect(GUTTER_W, HEAD_H - 1, width, 1);
  if (p.layers.has(score.CHORDS)) {
    for (const chord of model.chords) {
      const x0 = g.x(chord.t);
      const isSel = found && found.kind === "chord" && found.chord === chord;
      const known = Boolean(score.parseChord(chord.text));
      c.font = font(11, "600");
      const w = c.measureText(chord.text).width + 10;
      c.fillStyle = isSel ? theme.accent : theme.bg;
      c.strokeStyle = known ? (isSel ? theme.accent : theme.border) : "#d33";
      c.beginPath();
      c.roundRect(x0 + 1, BARS_H + 3, w, CHORDS_H - 7, 4);
      c.fill();
      c.stroke();
      c.fillStyle = isSel ? "#ffffff" : theme.fg;
      c.textBaseline = "middle";
      c.fillText(chord.text, x0 + 6, BARS_H + CHORDS_H / 2 - 0.5);
      chord.__w = w;
    }
  }
  c.restore();

  // Where a measure taken by its grip may go: the halves of the others.
  if (st.drag && st.drag.kind === "bar") {
    for (const target of st.drag.targets) {
      const bar = model.bars[target.bar];
      const half = (bar.len * g.k) / 2;
      const x0 = g.x(bar.t) + (target.side === "left" ? 0 : half);
      const over = st.drag.over && st.drag.over.bar === target.bar && st.drag.over.side === target.side;
      const done = tint(theme.accent, over ? 0.35 : 0.12);
      c.fillRect(x0 + 1, 0, half - 2, g.bottom);
      done();
      c.fillStyle = theme.accent;
      c.font = font(13, "600");
      c.textAlign = "center";
      c.fillText(target.side === "left" ? "←" : "→", x0 + half / 2, BARS_H / 2);
      c.textAlign = "start";
    }
  }

  // The playhead: where playing is, else where it starts.
  const head = playing ? playing.tick : p.position;
  const hx = g.x(head);
  if (hx >= GUTTER_W) {
    c.fillStyle = theme.accent;
    c.fillRect(Math.round(hx) - 1, 0, 2, g.bottom);
  }

  // The corner and the scroll bar.
  c.fillStyle = theme.bg;
  c.fillRect(0, 0, GUTTER_W - 1, HEAD_H);
  if (g.content > g.plotW) {
    const trackW = g.plotW;
    const thumbW = Math.max(24, (trackW * g.plotW) / (g.content + 24));
    const thumbX = GUTTER_W + ((trackW - thumbW) * st.scrollX) / Math.max(1, g.content + 24 - g.plotW);
    const done = tint(theme.muted, 0.35);
    c.beginPath();
    c.roundRect(thumbX, g.bottom + 1, thumbW, SCROLLBAR_H - 2, 3);
    c.fill();
    done();
    st.thumb = { x: thumbX, w: thumbW, track: trackW };
  } else st.thumb = null;
  st.geometry = g;
  st.model = model;
}

// ---- writing back ------------------------------------------------------------------------------------------
// The text (when the model changed), the selection, the place: handed to the item, and drawn as it will be
// until the text comes back.
function commit(surface, model, { selected, position } = {}) {
  const st = surface.roll;
  const p = paramsOf(surface);
  const edit = {};
  if (model) {
    edit.text = score.write(model, p.ctx);
    st.pending = { text: edit.text, model, selected, base: p.text };
    st.seenText = p.text;
    growRange(st, model);
  }
  if (selected !== undefined) edit.selected = selected;
  if (position !== undefined) edit.position = position;
  if (p.onEdit) p.onEdit({ value: edit });
  surface.requestDraw();
}

const editable = (st, p) => !p.readonly && st.model;

// A fresh copy of the model shown, for a drag to change.
const workingModel = (p) => score.modelOf(p.text, p.ctx);

// ---- the pointer -----------------------------------------------------------------------------------------
function noteAt(st, p, x, y) {
  const g = st.geometry;
  const model = st.model;
  for (const voice of [...VOICES].reverse()) {
    if (!p.layers.has(voice)) continue;
    for (const n of model.notes[voice]) {
      const nx = g.x(n.t);
      const ny = g.y(score.midiOf(n));
      if (x >= nx && x <= nx + Math.max(3, n.d * g.k) && y >= ny && y < ny + ROW_H) return { voice, note: n, edge: nx + n.d * g.k - x < 7 };
    }
  }
  return null;
}

function chordAt(st, p, x) {
  if (!p.layers.has(score.CHORDS)) return null;
  const g = st.geometry;
  return [...st.model.chords].reverse().find((c) => x >= g.x(c.t) && x <= g.x(c.t) + (c.__w || 30)) || null;
}

function pointer(surface, e) {
  const st = surface.roll;
  const p = paramsOf(surface);
  const g = st.geometry;
  if (!g || !st.model) return;
  if (e.kind === "wheel") {
    if (e.ctrlKey) {
      const zoom = score.zoomStep(p.zoom, e.deltaY < 0 ? 1 : -1);
      if (zoom !== p.zoom && p.onEdit) p.onEdit({ value: { zoom } });
      return;
    }
    st.scrollX += e.deltaX || e.deltaY;
    surface.requestDraw();
    return;
  }
  if (e.kind === "move" && !st.drag) return hover(surface, st, p, e);
  if (e.kind === "down") return press(surface, st, p, e);
  if (e.kind === "move") return dragTo(surface, st, p, e);
  if (e.kind === "up") return release(surface, st, p, false);
  if (e.kind === "cancel") return release(surface, st, p, true);
}

function hover(surface, st, p, e) {
  const g = st.geometry;
  let cursor = "";
  if (st.thumb && e.y > g.bottom) cursor = "default";
  else if (e.y < BARS_H && e.x > GUTTER_W && !p.readonly) {
    const bar = st.model.bars[score.barAt(st.model, Math.max(0, g.tickAt(e.x)))];
    cursor = bar && e.x - g.x(bar.t) < GRIP_W ? "grab" : "pointer";
  } else if (e.y >= HEAD_H && e.x > GUTTER_W && !p.readonly) {
    const hit = noteAt(st, p, e.x, e.y);
    cursor = hit ? (hit.edge ? "ew-resize" : "move") : "crosshair";
  }
  if (cursor !== st.cursor) {
    st.cursor = cursor;
    surface.setCursor(cursor);
  }
}

function press(surface, st, p, e) {
  if (e.button !== 0) return;
  const g = st.geometry;
  const snap = snapOf(st, p);
  const snapDown = (ticks) => Math.floor(ticks / snap + 1e-9) * snap;
  // The scroll bar.
  if (e.y > g.bottom) {
    if (st.thumb) st.drag = { kind: "scroll", x0: e.x, from: st.scrollX };
    return;
  }
  if (e.x < GUTTER_W) return;
  const tick = g.tickAt(e.x);
  const model = st.model;
  // The measures' row: a measure's grip takes it to move; elsewhere, playing starts from it.
  if (e.y < BARS_H) {
    if (!model.bars.length || tick > g.end) return;
    const index = score.barAt(model, Math.max(0, tick));
    const bar = model.bars[index];
    if (!p.readonly && e.x - g.x(bar.t) < GRIP_W && bar.len * g.k >= 44) {
      const targets = [];
      model.bars.forEach((_one, i) => {
        if (i === index) return;
        if (i !== index + 1) targets.push({ bar: i, side: "left" });
        if (i !== index - 1) targets.push({ bar: i, side: "right" });
      });
      st.drag = { kind: "bar", index, targets, over: null };
      surface.setCursor("grabbing");
      commit(surface, null, { position: bar.t });
      return;
    }
    commit(surface, null, { position: bar.t });
    return;
  }
  // The chord lane: a chord is taken (selected, to drag); a bare place gets one.
  if (e.y < HEAD_H) {
    if (p.readonly || !p.layers.has(score.CHORDS)) return;
    const chip = chordAt(st, p, e.x);
    if (chip) {
      const work = workingModel(p);
      const chord = work.chords.find((c) => c.t === chip.t);
      st.drag = { kind: "chord", model: work, chord, x0: e.x, t: chord.t, moved: false, selected: score.chordRef(chord) };
      commit(surface, null, { selected: score.chordRef(chord), position: chord.t });
      return;
    }
    const at = Math.min(snapDown(tick), g.end - score.unitTicks(p.ctx));
    if (at < 0) return;
    const work = workingModel(p);
    const before = [...work.chords].filter((c) => c.t <= at).pop();
    work.chords = work.chords.filter((c) => c.t !== at);
    const chord = { t: at, text: before ? before.text : "C" };
    work.chords.push(chord);
    commit(surface, work, { selected: score.chordRef(chord), position: at });
    return;
  }
  if (p.readonly) return;
  // A note: taken to move (or to change its length, by its right edge).
  const hit = noteAt(st, p, e.x, e.y);
  if (hit) {
    const work = workingModel(p);
    const n = work.notes[hit.voice].find((one) => one.t === hit.note.t);
    const was = Boolean(p.selected && p.selected.kind === "note" && p.selected.voice === hit.voice && p.selected.t === n.t);
    st.drag = {
      kind: hit.edge ? "resize" : "move", model: work, voice: hit.voice, n, x0: e.x, y0: e.y, t: n.t, d: n.d,
      midi: score.midiOf(n), orig: { letter: n.letter, alt: n.alt, oct: n.oct }, moved: false, was, selected: score.noteRef(hit.voice, n),
    };
    return;
  }
  // A bare place: a note is drawn there.
  if (tick >= g.end || tick < 0) return;
  const voice = score.activeVoice(p.layers, p.selected);
  if (!voice) return;
  st.drag = { kind: "create", voice, t0: snapDown(tick), midi: clamp(g.midiAt(e.y), 0, 127), x0: e.x, d: st.lastLen || snap, moved: false, selected: null };
  surface.requestDraw();
}

function dragTo(surface, st, p, e) {
  const d = st.drag;
  const g = st.geometry;
  const snap = snapOf(st, p);
  const snapDown = (ticks) => Math.floor(ticks / snap + 1e-9) * snap;
  const end = g.end;
  if (d.kind === "scroll") {
    const span = Math.max(1, g.content + 24 - g.plotW);
    st.scrollX = clamp(d.from + ((e.x - d.x0) * span) / Math.max(1, st.thumb.track - st.thumb.w), 0, span);
  } else if (d.kind === "bar") {
    const tick = g.tickAt(e.x);
    const bars = st.model.bars;
    d.over = null;
    if (tick >= 0 && tick <= end && bars.length) {
      const at = score.barAt(st.model, tick);
      const side = tick - bars[at].t < bars[at].len / 2 ? "left" : "right";
      if (d.targets.some((one) => one.bar === at && one.side === side)) d.over = { bar: at, side };
    }
  } else if (d.kind === "chord") {
    if (Math.abs(e.x - d.x0) > 3) d.moved = true;
    if (!d.moved) return;
    d.chord.t = clamp(d.t + Math.round((e.x - d.x0) / g.k / snap) * snap, 0, end - score.unitTicks(p.ctx));
    d.selected = score.chordRef(d.chord);
  } else if (d.kind === "create") {
    if (Math.abs(e.x - d.x0) > 4) d.moved = true;
    if (d.moved) d.d = Math.max(snap, snapDown(g.tickAt(e.x)) + snap - d.t0);
    d.d = Math.min(d.d, end - d.t0);
  } else if (d.kind === "move") {
    if (Math.abs(e.x - d.x0) > 3 || Math.abs(e.y - d.y0) > 3) d.moved = true;
    if (!d.moved) return;
    const dt = Math.round((e.x - d.x0) / g.k / snap) * snap;
    d.n.t = clamp(d.t + dt, 0, end - d.n.d);
    const dm = -Math.round((e.y - d.y0) / ROW_H);
    if (dm === 0) Object.assign(d.n, d.orig);
    else Object.assign(d.n, spell(clamp(d.midi + dm, 0, 127), score.keyAt(d.model, d.n.t, p.ctx)));
    d.selected = score.noteRef(d.voice, d.n);
  } else if (d.kind === "resize") {
    d.moved = true;
    const stop = snapDown(g.tickAt(e.x)) + snap;
    d.n.d = Math.max(snap, Math.min(end - d.n.t, stop - d.n.t));
  }
  surface.requestDraw();
}

function release(surface, st, p, cancelled) {
  const d = st.drag;
  st.drag = null;
  st.cursor = null;
  surface.setCursor("");
  if (!d) return;
  if (cancelled) return surface.requestDraw();
  if (d.kind === "scroll") return;
  if (d.kind === "bar") {
    if (!d.over) return surface.requestDraw();
    const work = workingModel(p);
    const at = moveBarTo(work, d.index, d.over.side === "left" ? d.over.bar : d.over.bar + 1);
    if (at >= 0) commit(surface, work, { selected: null, position: work.bars[at].t });
    else surface.requestDraw();
    return;
  }
  if (d.kind === "chord") {
    if (!d.moved) return surface.requestDraw();
    d.model.chords = d.model.chords.filter((c) => c === d.chord || c.t !== d.chord.t);
    commit(surface, d.model, { selected: score.chordRef(d.chord), position: d.chord.t });
    return;
  }
  if (d.kind === "create") {
    if (d.d < score.unitTicks(p.ctx)) return surface.requestDraw();
    const work = workingModel(p);
    const note = { t: d.t0, d: d.d, ...spell(d.midi, score.keyAt(work, d.t0, p.ctx)) };
    placeNote(work, d.voice, note);
    st.lastLen = d.d;
    commit(surface, work, { selected: score.noteRef(d.voice, note), position: note.t });
    score.blip(score.midiOf(note));
    return;
  }
  // A note taken: moved or lengthened, written; pressed again while selected (not moved), let go of.
  if (d.moved) {
    placeNote(d.model, d.voice, d.n);
    st.lastLen = d.n.d;
    commit(surface, d.model, { selected: score.noteRef(d.voice, d.n), position: d.n.t });
    score.blip(score.midiOf(d.n));
  } else if (d.was) commit(surface, null, { selected: null });
  else {
    commit(surface, null, { selected: d.selected, position: d.n.t });
    score.blip(score.midiOf(d.n));
  }
}

// ---- the keyboard ------------------------------------------------------------------------------------------
function key(surface, e) {
  const st = surface.roll;
  const p = paramsOf(surface);
  if (!editable(st, p)) return false;
  if (e.key === "Escape") {
    if (!p.selected) return false;
    commit(surface, null, { selected: null });
    return true;
  }
  const work = workingModel(p);
  const found = score.find(work, p.selected);
  if (!found) return false;
  const snap = snapOf(st, p);
  const end = score.endOf(work);
  if (e.key === "Delete" || e.key === "Backspace") {
    const done = score.remove(p.text, p.ctx, p.selected);
    if (done) commit(surface, score.modelOf(done.text, p.ctx), { selected: null });
    return true;
  }
  if (found.kind === "note") {
    const n = found.note;
    if (e.key === "ArrowLeft") n.t = Math.max(0, n.t - snap);
    else if (e.key === "ArrowRight") n.t = Math.min(end - n.d, n.t + snap);
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const by = (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 12 : 1);
      Object.assign(n, spell(clamp(score.midiOf(n) + by, 0, 127), score.keyAt(work, n.t, p.ctx)));
    } else if (e.key === "[") n.d = Math.max(snap, n.d - snap);
    else if (e.key === "]") n.d = Math.min(end - n.t, n.d + snap);
    else return false;
    placeNote(work, found.voice, n);
    commit(surface, work, { selected: score.noteRef(found.voice, n), position: n.t });
    score.blip(score.midiOf(n));
    return true;
  }
  const chord = found.chord;
  if (e.key === "ArrowLeft") chord.t = Math.max(0, chord.t - snap);
  else if (e.key === "ArrowRight") chord.t = Math.min(end - score.unitTicks(p.ctx), chord.t + snap);
  else return false;
  work.chords = work.chords.filter((c) => c === chord || c.t !== chord.t);
  commit(surface, work, { selected: score.chordRef(chord), position: chord.t });
  return true;
}

export const canvases = {
  "yue2.roll": {
    attach(surface) {
      surface.roll = { scrollX: 0, lo: 55, hi: 79, auto: 128, lastLen: 0, drag: null, pending: null, seenText: null, seenPosition: null, ctxSig: null, height: 0, frame: 0 };
    },
    draw,
    pointer,
    key,
    detach(surface) {
      if (surface.roll && surface.roll.frame) surface.cancelFrame(surface.roll.frame);
      delete surface.roll;
    },
  },
};

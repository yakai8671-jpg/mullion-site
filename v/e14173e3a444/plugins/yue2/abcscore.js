/* The score view of the ABC card (yue2.abccard): the song plan drawn as a score that can be played.
 *
 * YuE2 plans a song before it sings it: a first pass writes the melody (and the chords, in "full" mode) as ABC,
 * one voice for the vocal line and one for the instruments. The card is the shell's text card holding that ABC,
 * with two views (the item's layout says them): the text, and this.
 *
 *   yue2.abcscore   the view: the shell's nodes -- a bar (how long it plays and its tempo, the transport, the
 *                   layers) and the score under it, with what abcjs could not read
 *   yue2.abcsheet   the score: the shell's document, a page (one staff line) of SVG at a time; a note clicked
 *                   is where playing starts, and the notes sounding are marked as it plays
 *
 * The score is made by abcjs (vendor/abcjs-mullion.js: abcjs 6.4.4 with Mullion's change, see
 * vendor/README.md) in the shell's inert document (core.markup), its text measured on an OffscreenCanvas,
 * and handed to the document as markup: nothing here touches the page. Playing is a few oscillators per note
 * (player.js), so nothing is fetched.
 */
import ABCJS from "./vendor/abcjs-mullion.js";
import { createPlayer } from "./player.js";
import { abcDocument } from "./sections.js";

// The width a score is laid out at, whatever the card: wide enough for four measures to a line (narrower,
// abcjs fits as many as it can -- 3, 5, 8 -- and the lines come out different). It is scaled to the card after.
const SCORE_WIDTH = 1100;
const OPTIONS = {
  add_classes: true,
  staffwidth: SCORE_WIDTH,
  // Four measures to a line, whatever they hold: a narrow limit on the spacing made abcjs even the lines out
  // instead (3, 4, 3 ...).
  wrap: { minSpacing: 1.0, maxSpacing: 6, preferredMeasuresPerLine: 4 },
  paddingleft: 0,
  paddingright: 0,
  paddingtop: 4,
  paddingbottom: 4,
};

let core = null;
const t = (key, vars) => (core ? core.t(key, vars) : key);

// ---- abcjs, apart from the page ---------------------------------------------------------------
let ready = false;
function useAbcjs() {
  if (ready) return;
  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1).getContext("2d") : null;
  ABCJS.setEnvironment({
    elementsIn: core.markup.element("div").ownerDocument,
    measure(text, attr) {
      const size = parseFloat(attr["font-size"]) || 12;
      if (!canvas) return { width: text.length * size * 0.55, height: size * 1.2 };
      canvas.font = `${attr["font-style"] || "normal"} ${attr["font-weight"] || "normal"} ${size}px ${attr["font-family"] || "serif"}`;
      const metrics = canvas.measureText(text);
      return { width: metrics.width, height: metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent || size * 1.2 };
    },
  });
  ready = true;
}

// m:ss
const clockOf = (seconds) => {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

// What abcjs is given is not quite the document's text, in two ways. A score's margin is narrow for "Vocal
// Melody": the staves are drawn with the voice's own id as their name ("Vocal", "Ins"). And a rest of several
// measures ("Z4") is written out as that many rests of one ("Z|Z|Z|Z|"): abcjs plays "Z4" as four measures but
// draws it one measure wide, so the voices that follow it were drawn under the wrong notes of the other voice.
function shortNames(text) {
  return text
    .split("\n")
    .map((line) => {
      const voice = /^V:[ \t]*(\S+)([^\n]*)$/.exec(line);
      if (voice) {
        if (!/(?:name|snm)=/.test(voice[2])) return line;
        const clef = /clef=\S+/.exec(voice[2]);
        return `V: ${voice[1]}${clef ? ` ${clef[0]}` : ""} name="${voice[1]}" snm="${voice[1]}"`;
      }
      // Music lines only: not the information fields ("T:", "W:"...) or comments.
      if (/^(?:[A-Za-z]:|%)/.test(line)) return line;
      return line.replace(/(?<![A-Za-z0-9"!])Z(\d+)\|/g, (match, count) => {
        const n = Number(count);
        return n < 1 || n > 64 ? match : "Z|".repeat(n);
      });
    })
    .join("\n");
}

// What abcjs says it could not read comes as HTML.
const plain = (html) => String(html || "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

// The tune as notes to play: what abcjs's own audio would play, read from the same timing (start and length
// in whole notes), one list over all the voices, in time order.
function notesOf(tune) {
  const audio = tune.setUpAudio({});
  const secondsPerWhole = 240 / (Number(audio.tempo) || 120);
  const voices = [];
  const notes = [];
  // abcjs makes one more track of its own from the chord symbols: it has no staff and no name, and it is
  // the chords, played.
  const chordTracks = new Set();
  audio.tracks.forEach((track, index) => {
    let name = "";
    for (const event of track) {
      if (event.cmd === "text" && event.type === "name" && !name) name = String(event.text || "");
      if (event.cmd === "note" && Number.isFinite(event.pitch)) notes.push({ ...event, track: index });
    }
    if (!name) chordTracks.add(index);
    voices.push(name || `#${index + 1}`);
  });
  notes.sort((a, b) => a.start - b.start);
  return { notes, voices, chordTracks, secondsPerWhole, seconds: (Number(audio.totalDuration) || 0) * secondsPerWhole, tempo: audio.tempo };
}

// The elements abcjs drew for each note and rest, said by where its letters are (data-key "n<char>", picked by
// a click: data-pick), and the chord symbols, each with the time it sounds (data-key "c<index>").
function markScore(tune, sound, timings) {
  const times = new Map();
  for (const event of timings) {
    if (Number.isFinite(event.startChar) && Number.isFinite(event.milliseconds) && !times.has(event.startChar)) times.set(event.startChar, event.milliseconds);
  }
  const chords = [];
  for (const line of tune.lines || []) {
    for (const staff of line.staff || []) {
      for (const voice of staff.voices || []) {
        for (const element of voice) {
          if (!Number.isFinite(element.startChar) || (element.el_type !== "note")) continue;
          const nodes = (element.abselem && element.abselem.elemset) || [];
          for (const node of nodes) {
            if (!node || !node.setAttribute) continue;
            node.setAttribute("data-key", `n${element.startChar}`);
            node.setAttribute("data-pick", String(element.startChar));
          }
          if (!element.chord || !element.chord.length || !times.has(element.startChar)) continue;
          const node = nodes[0];
          const svg = node && node.closest && node.closest("svg");
          if (!svg) continue;
          const places = [...node.classList].filter((name) => /^abcjs-(l|m|v)\d+$/.test(name));
          const symbols = [...svg.querySelectorAll(".abcjs-chord")].filter((one) => (
            places.every((name) => one.classList.contains(name)) && Math.abs(parseFloat(one.getAttribute("x")) - element.abselem.x) < 0.5
          ));
          if (!symbols.length) continue;
          const key = `c${chords.length}`;
          for (const one of symbols) one.setAttribute("data-key", key);
          chords.push({ key, start: times.get(element.startChar) / 1000 / sound.secondsPerWhole });
        }
      }
    }
  }
  return chords.sort((a, b) => a.start - b.start);
}

// The score cut into its lines: each group abcjs drew says where it begins and ends (data-top, data-bottom), and
// each is a picture of its own, the same width. Where each line with notes begins, in whole notes, is read from
// the elements that sound on it; a line with nothing that sounds goes with the page of the line before it.
function linesOf(box, sound, timings) {
  const svg = box.querySelector("svg");
  if (!svg) return { rows: [], starts: [] };
  const width = Number(svg.getAttribute("width")) || SCORE_WIDTH;
  const style = svg.querySelector("style");
  const groups = [...svg.children].filter((one) => one.getAttribute && one.hasAttribute("data-top"));
  const index = new Map(groups.map((group, i) => [group, i]));
  const startOf = new Array(groups.length).fill(null);
  for (const event of timings) {
    if (!Number.isFinite(event.milliseconds)) continue;
    for (const element of (event.elements || []).flat()) {
      const group = element && element.closest ? element.closest("g[data-top]") : null;
      const i = group ? index.get(group) : undefined;
      if (i !== undefined && (startOf[i] === null || startOf[i] > event.milliseconds)) startOf[i] = event.milliseconds;
    }
  }
  const rows = [];
  const starts = [];
  let page = -1;
  groups.forEach((group, i) => {
    const noted = Boolean(group.querySelector(".abcjs-note, .abcjs-rest"));
    if (noted) {
      page++;
      const at = startOf[i] === null ? (starts.length ? starts[starts.length - 1] : 0) : startOf[i] / 1000 / sound.secondsPerWhole;
      starts.push(Math.max(at, starts.length ? starts[starts.length - 1] : 0));
    }
    const top = Number(group.getAttribute("data-top")) || 0;
    const height = Math.max(1, (Number(group.getAttribute("data-bottom")) || top) - top);
    const picture = core.markup.element("div");
    picture.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" role="img" fill="currentColor" stroke="currentColor" viewBox="0 ${top} ${width} ${height}" preserveAspectRatio="xMinYMin meet"></svg>`;
    const one = picture.firstElementChild;
    if (style) one.append(style.cloneNode(true));
    one.append(group.cloneNode(true));
    rows.push({ page: Math.max(0, page), html: picture.innerHTML });
  });
  return { rows, starts };
}

// The score of a text, made once per text.
function scoreOf(text) {
  if (!text.trim()) return { text, tune: null, sound: null, rows: [], starts: [], chords: [], problems: [] };
  useAbcjs();
  try {
    const box = core.markup.element("div");
    const tune = ABCJS.renderAbc(box, shortNames(text), OPTIONS)[0] || null;
    if (!tune) return { text, tune: null, sound: null, rows: [], starts: [], chords: [], problems: [] };
    const problems = (tune.warnings || []).map(plain);
    const sound = notesOf(tune);
    let timings = [];
    try {
      timings = new ABCJS.TimingCallbacks(tune, {}).noteTimings || [];
    } catch {
      timings = [];
    }
    const chords = markScore(tune, sound, timings);
    const { rows, starts } = linesOf(box, sound, timings);
    if (!starts.length && sound.notes.length) starts.push(sound.notes[0].start);
    return { text, tune, sound, rows, starts, chords, problems };
  } catch (error) {
    return { text, tune: null, sound: null, rows: [], starts: [], chords: [], problems: [error.message || String(error)] };
  }
}

// ---- one card's playing, kept while it is shown -----------------------------------------------
// By the item and the card's key: where playing starts from, where it is, which layers sound.
const CARDS = new Map();
function cardOf(id) {
  let card = CARDS.get(id);
  if (!card) {
    card = { id, score: null, from: 0, position: 0, muted: new Set(), lit: [], page: 0, redraw: null };
    card.player = createPlayer({
      onTick: (position) => {
        card.position = position;
        const page = pageAt(card, position);
        const lit = litAt(card, position);
        const pageMoved = page !== card.page;
        const litMoved = lit.join() !== card.lit.join();
        card.page = page;
        card.lit = lit;
        // A new page is the bar's too (the play button says it); else only the score is drawn again.
        if (pageMoved) core.refreshItems();
        else if (litMoved && card.redraw) card.redraw();
      },
      onEnd: () => {
        card.lit = [];
        card.page = pageAt(card, card.from);
        core.refreshItems();
      },
    });
    CARDS.set(id, card);
  }
  return card;
}

function lineAt(card, position) {
  const starts = (card.score && card.score.starts) || [];
  let index = 0;
  while (index + 1 < starts.length && starts[index + 1] <= position + 0.01) index++;
  return index;
}
const pageAt = (card, position) => lineAt(card, position);
const pageCount = (card) => Math.max(1, ((card.score && card.score.starts) || []).length);

// The notes sounding at `position`, and the chord symbol sounding.
function litAt(card, position) {
  const { sound, chords } = card.score || {};
  if (!sound) return [];
  const now = [];
  for (const note of sound.notes) {
    if (note.start > position) break;
    if (note.start + note.duration > position && !card.muted.has(note.track)) now.push(`n${note.startChar}`);
  }
  if (chords.length && [...sound.chordTracks].some((track) => !card.muted.has(track))) {
    let chord = null;
    for (const mark of chords) if (mark.start <= position + 1e-6) chord = mark.key;
    if (chord) now.push(chord);
  }
  return now;
}

function setScore(card, text) {
  if (card.score && card.score.text === text) return;
  card.player.stop();
  card.score = scoreOf(text);
  card.from = 0;
  card.position = 0;
  card.lit = [];
  card.page = 0;
  const voices = card.score.sound ? card.score.sound.voices.length : 0;
  card.muted = new Set([...card.muted].filter((index) => index < voices));
}

// ---- what the card does ---------------------------------------------------------------------------
function moveTo(card, at) {
  const playing = card.player.playing();
  card.from = at;
  card.position = at;
  card.page = pageAt(card, at);
  if (playing) card.player.start(card.score.sound, card.muted, at);
  core.refreshItems();
}

function skipLine(card, direction) {
  const starts = card.score.starts;
  if (!starts.length) return;
  const position = card.player.playing() ? card.position : card.from;
  const index = lineAt(card, position);
  const target = direction > 0 ? index + 1 : position > starts[index] + 0.01 ? index : index - 1;
  moveTo(card, starts[Math.max(0, Math.min(starts.length - 1, target))]);
}

function togglePlay(card) {
  if (card.player.playing()) {
    card.player.stop();
    card.lit = [];
    card.page = pageAt(card, card.from);
  } else if (card.score && card.score.sound && card.score.sound.notes.length) {
    card.position = card.from;
    card.player.start(card.score.sound, card.muted, card.from);
  }
  core.refreshItems();
}

// ---- the view: the shell's nodes ------------------------------------------------------------------
function scoreNodes(desc) {
  const { NODES } = core;
  const p = desc.params;
  const id = `${p.itemId || ""}:${desc.key || "score"}`;
  const card = cardOf(id);
  setScore(card, abcDocument(p.abc));
  const { sound, starts, problems } = card.score;
  const playing = card.player.playing();
  const position = playing ? card.position : card.from;
  const index = lineAt(card, position);
  const pages = pageCount(card);
  // How long it plays, its tempo, and the page (staff line) shown of the pages there are.
  const facts = sound
    ? `${t("yue2.abc.facts", { length: clockOf(sound.seconds), bpm: Math.round(Number(sound.tempo) || 0), voices: sound.voices.length })}${pages > 1 ? `・${card.page + 1}/${pages}` : ""}`
    : t(card.score.text.trim() ? "yue2.abc.unread" : "yue2.abc.empty");
  const none = !starts.length;
  const playTitle = t(playing ? "yue2.abc.stop" : card.from ? "yue2.abc.playFrom" : "yue2.abc.play", {
    at: clockOf((card.from || 0) * (sound ? sound.secondsPerWhole : 0)),
  });
  const buttons = [
    { key: "first", icon: "skip-backward-fill", title: t("yue2.abc.toStart"), disabled: none || !(index > 0 || position > starts[0] + 0.01), run: () => moveTo(card, starts[0]) },
    { key: "previous", icon: "skip-start-fill", title: t("yue2.abc.prevLine"), disabled: none || !(index > 0 || position > starts[index] + 0.01), run: () => skipLine(card, -1) },
    {
      key: "play",
      icon: playing ? "stop-fill" : "play-fill",
      title: playTitle,
      active: playing,
      disabled: !playing && !(sound && sound.notes.length),
      run: () => togglePlay(card),
    },
    { key: "next", icon: "skip-end-fill", title: t("yue2.abc.nextLine"), disabled: none || index >= starts.length - 1, run: () => skipLine(card, 1) },
    { key: "last", icon: "skip-forward-fill", title: t("yue2.abc.toEnd"), disabled: none || index >= starts.length - 1, run: () => moveTo(card, starts[starts.length - 1]) },
  ];
  const names = sound ? sound.voices : [];
  const bar = [
    NODES.props("facts", [core.row("facts", t("yue2.abc.song"), facts)]),
    NODES.control("transport", { control: "toolbuttons", buttons }),
    ...(names.length ? [NODES.control("layers", {
      control: "popupchecklist",
      icon: "layers",
      label: t("yue2.abc.layers"),
      title: t("yue2.abc.layersTitle"),
      // "Vocal Melody" is the staff's long name; the layer says the voice. The chord track has no name of its
      // own, nor a staff: it is the chords.
      items: names.map((name, i) => ({
        value: i,
        label: sound.chordTracks.has(i) ? t("yue2.abc.chordVoice") : name.replace(/\s*Melody$/i, ""),
        checked: !card.muted.has(i),
      })),
      onChange: (values) => {
        names.forEach((_, i) => {
          const muted = !values.includes(i);
          if (muted === card.muted.has(i)) return;
          if (muted) card.muted.add(i);
          else card.muted.delete(i);
          card.player.mute(i, muted);
        });
        core.refreshItems();
      },
    })] : []),
  ];
  return [
    NODES.bar("transport", bar),
    ...(problems.length ? [NODES.control("problem", { control: "notice", text: t("yue2.abc.problems", { n: problems.length, first: problems[0] }), error: true })] : []),
    NODES.control("sheet", { control: "yue2.abcsheet", card: id }),
  ];
}

// ---- the score: the shell's document ----------------------------------------------------------------
function sheetView(desc) {
  const card = CARDS.get(desc.params.card);
  if (!card || !card.score) return { html: "" };
  const { rows, sound } = card.score;
  const page = card.page;
  const shown = rows.filter((row) => row.page === page).map((row) => row.html).join("");
  const muted = [...card.muted].join(" ");
  const chordsMuted = Boolean(sound) && sound.chordTracks.size > 0 && [...sound.chordTracks].every((track) => card.muted.has(track));
  return {
    html: `<div class="yue2-abc-paper" data-mute="${muted}"${chordsMuted ? " data-mute-chords=\"1\"" : ""}>${shown}</div>`,
    key: `${card.score.text.length}:${page}`,
    current: card.lit,
    pick: true,
  };
}

// A note clicked: where playing starts.
function sheetPick(id, desc) {
  const card = CARDS.get(desc.params.card);
  if (!card || !card.score || !card.score.sound) return;
  const note = card.score.sound.notes.find((one) => String(one.startChar) === String(id));
  moveTo(card, note ? note.start : 0);
}

export function initialize(api) {
  core = api.core;
}

export const nodes = {
  "yue2.abcscore": () => (desc) => scoreNodes(desc),
};

export const documents = {
  "yue2.abcsheet": () => ({
    view: sheetView,
    pick: sheetPick,
    watch(desc, redraw) {
      const card = CARDS.get(desc.params.card);
      if (!card) return () => {};
      card.redraw = redraw;
      return () => {
        if (card.redraw === redraw) card.redraw = null;
      };
    },
  }),
};

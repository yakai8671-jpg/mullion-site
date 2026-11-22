/* The voices of a song as oscillators, scheduled a little ahead: what the ABC card and the piano roll play
 * with. No page of its own -- the sound only.
 */

// The sound of each voice, by its place: the vocal line first, then the
// instruments, then the chords abcjs makes from the chord symbols. The levels
// were set by measuring the output beside the vocal (the instrument's notes are
// short, so its level is read at its peaks): at 0.16 the instrument's peaks were
// a third of the vocal's and its notes, short and quiet, were lost beside it.
const TIMBRES = [
  { type: "triangle", level: 0.5 },
  { type: "square", level: 0.4 },
  { type: "sine", level: 0.35 },
];
const timbreOf = (track) => TIMBRES[Math.min(track, TIMBRES.length - 1)];
const LOOKAHEAD_S = 0.4;
const PUMP_MS = 50;

const frequencyOf = (pitch) => 440 * 2 ** ((pitch - 69) / 12);

// Also what the piano roll plays with (roll.js): `start` takes {voices, notes
// ({start, duration, pitch, volume, track} in whole notes), secondsPerWhole,
// seconds}.
export function createPlayer({ onTick, onEnd }) {
  let context = null;
  let state = null;

  function sound(note, at, length) {
    const { type, level } = timbreOf(note.track);
    const peak = (Math.min(127, Number(note.volume) || 90) / 127) * level;
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequencyOf(note.pitch);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(peak, at + 0.01);
    envelope.gain.setTargetAtTime(peak * 0.6, at + 0.01, 0.12);
    envelope.gain.setTargetAtTime(0, at + Math.max(0.02, length - 0.03), 0.03);
    oscillator.connect(envelope).connect(state.tracks[note.track]);
    oscillator.start(at);
    oscillator.stop(at + length + 0.2);
    state.sources.add(oscillator);
    oscillator.onended = () => state && state.sources.delete(oscillator);
  }

  function pump() {
    const now = context.currentTime;
    const { notes, secondsPerWhole, t0 } = state;
    while (state.next < notes.length) {
      const note = notes[state.next];
      const at = t0 + note.start * secondsPerWhole;
      if (at > now + LOOKAHEAD_S) break;
      state.next++;
      if (at >= now - 0.02) sound(note, at, Math.max(0.04, note.duration * secondsPerWhole));
    }
    // Never before where it began: the first ticks come ahead of the first note
    // (the start is scheduled a little in front, and a context that was
    // suspended is slow to run), and a place just before the start of a line
    // is the end of the line before -- which showed the page before.
    const position = Math.max(state.from, (now - t0) / secondsPerWhole);
    onTick(position);
    if (now > t0 + state.length + 0.3) {
      stop();
      onEnd();
    }
  }

  // `from` is in whole notes, as abcjs counts.
  function start(tune, muted, from = 0) {
    stop();
    context = context || new AudioContext();
    context.resume();
    const master = context.createGain();
    master.gain.value = 0.3;
    master.connect(context.destination);
    const tracks = tune.voices.map((_, index) => {
      const gain = context.createGain();
      gain.gain.value = muted.has(index) ? 0 : 1;
      gain.connect(master);
      return gain;
    });
    const first = tune.notes.findIndex((note) => note.start >= from - 1e-6);
    state = {
      notes: tune.notes,
      secondsPerWhole: tune.secondsPerWhole,
      t0: context.currentTime + 0.08 - from * tune.secondsPerWhole,
      length: tune.seconds,
      from,
      next: first < 0 ? tune.notes.length : first,
      master,
      tracks,
      sources: new Set(),
      timer: setInterval(pump, PUMP_MS),
    };
    pump();
  }

  function stop() {
    if (!state) return;
    clearInterval(state.timer);
    for (const source of state.sources) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
    }
    state.master.disconnect();
    state = null;
    context.suspend().catch(() => {});
  }

  function mute(track, muted) {
    if (state && state.tracks[track]) state.tracks[track].gain.value = muted ? 0 : 1;
  }

  return { start, stop, mute, playing: () => Boolean(state) };
}

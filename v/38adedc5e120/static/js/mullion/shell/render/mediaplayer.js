/* The shell's media player: what an audio or a video card plays its value with, in the shell's look rather than
 * the browser's. A video shows its picture; a sound shows its spectrum where the picture would be (flat bars
 * while it is still). Under either, one bar: play / pause, the seek bar (the shell's slider: its number is the
 * time, typed into when pressed), the length, mute.
 *
 *   const player = mediaPlayer("audio" | "video", { loop, muted })
 *   player.el            what is put in the card
 *   player.setSrc(src)   the address played ("" for none); kept when it is the same, so a redraw does not restart it
 *   player.pause()
 */
import { document, window, requestAnimationFrame, cancelAnimationFrame, getComputedStyle, ResizeObserver } from "./deps.js";
import { t, verbOf } from "./deps.js";
import { partSlider } from "./parts.js";

const el = (tag, className, props = {}) => Object.assign(document.createElement(tag), className ? { className } : {}, props);
const icon = (name) => el("i", `bi bi-${name}`);
const clock = (seconds) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`;
};

// One audio context for every player; a sound is routed through an analyser only once it is played (a browser
// starts a context only after a press).
let context = null;
const contextOf = () => {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!context && Context) context = new Context();
  return context;
};

const BARS = 48;

export function mediaPlayer(kind, { loop = false, muted = false } = {}) {
  const video = kind === "video";
  const media = el(video ? "video" : "audio", "mu-mediaplayer-media", { preload: "metadata", loop, muted, playsInline: true });
  const box = el("div", `mu-mediaplayer is-${video ? "video" : "audio"}`);
  const screen = el("div", "mu-mediaplayer-screen");
  const canvas = video ? null : el("canvas", "mu-mediaplayer-spectrum");
  if (video) screen.append(media);
  else screen.append(canvas, media);

  const play = el("button", "mu-icon-button mu-mediaplayer-play", { type: "button" });
  play.append(icon(verbOf("play").icon));
  let seeking = false;
  const seek = partSlider({
    min: 0,
    max: 1,
    step: 0.01,
    value: 0,
    text: clock,
    time: true,
    className: "mu-mediaplayer-seek",
    onInput: (n) => {
      if (Number.isFinite(media.duration)) media.currentTime = n;
    },
  });
  seek.el.addEventListener("pointerdown", () => (seeking = true));
  seek.el.addEventListener("pointerup", () => (seeking = false));
  seek.el.addEventListener("pointercancel", () => (seeking = false));
  const length = el("span", "mu-mediaplayer-time", { textContent: "0:00" });
  const mute = el("button", "mu-icon-button mu-mediaplayer-mute", { type: "button" });
  mute.append(icon(muted ? "volume-mute-fill" : "volume-up-fill"));
  const bar = el("div", "mu-mediaplayer-bar");
  bar.append(play, seek.el, length, mute);
  box.append(screen, bar);

  const paint = () => {
    const playing = !media.paused && !media.ended;
    // The verbs play and pause: their icons are the shell's.
    play.firstElementChild.className = `bi bi-${verbOf(playing ? "pause" : "play").icon}`;
    play.title = t(playing ? "mu.player.pause" : "mu.player.play");
    mute.firstElementChild.className = `bi bi-${media.muted ? "volume-mute-fill" : "volume-up-fill"}`;
    mute.title = t(media.muted ? "mu.player.unmute" : "mu.player.mute");
    const total = Number.isFinite(media.duration) ? media.duration : 0;
    length.textContent = clock(total);
    seek.range(0, total || 1, 0.01);
    if (!seeking) seek.set(media.currentTime);
    seek.disable(!total);
    play.disabled = !media.getAttribute("src");
  };

  // The spectrum: bars of the analyser's frequencies while it plays, flat bars while it does not.
  let analyser = null;
  let frame = 0;
  const route = () => {
    if (video || analyser) return;
    const ctx = contextOf();
    if (!ctx) return;
    try {
      const source = ctx.createMediaElementSource(media);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      source.connect(analyser);
      analyser.connect(ctx.destination);
    } catch {
      analyser = null;
    }
  };
  const draw = () => {
    if (video) return;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const g = canvas.getContext("2d");
    if (!g) return;
    const style = getComputedStyle(box);
    const on = style.getPropertyValue("--accent").trim() || "#4c8dff";
    const off = style.getPropertyValue("--fg-muted").trim() || "#888";
    g.clearRect(0, 0, width, height);
    const bins = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    if (bins) analyser.getByteFrequencyData(bins);
    const gap = Math.max(1, Math.round(2 * ratio));
    const w = (width - gap * (BARS - 1)) / BARS;
    const playing = !media.paused && !media.ended;
    g.fillStyle = playing ? on : off;
    for (let i = 0; i < BARS; i += 1) {
      // The lower frequencies are where a voice is: the bars read the first two thirds of the bins.
      const level = bins && playing ? bins[Math.floor((i / BARS) * bins.length * 0.66)] / 255 : 0;
      const h = Math.max(2 * ratio, level * height);
      g.fillRect(Math.round(i * (w + gap)), Math.round((height - h) / 2), Math.max(1, Math.floor(w)), Math.round(h));
    }
  };
  const loop_ = () => {
    draw();
    frame = !media.paused && !media.ended ? requestAnimationFrame(loop_) : 0;
  };
  const start = () => {
    if (!frame) frame = requestAnimationFrame(loop_);
  };

  play.addEventListener("click", () => {
    if (!media.getAttribute("src")) return;
    if (media.paused || media.ended) {
      route();
      context?.resume?.();
      media.play().catch(() => paint());
    } else media.pause();
  });
  if (video) media.addEventListener("click", () => play.click());
  mute.addEventListener("click", () => {
    media.muted = !media.muted;
    paint();
  });
  for (const name of ["play", "pause", "ended", "timeupdate", "loadedmetadata", "durationchange", "volumechange", "emptied"]) {
    media.addEventListener(name, paint);
  }
  media.addEventListener("play", start);
  media.addEventListener("pause", () => (cancelAnimationFrame(frame), (frame = 0), draw()));
  media.addEventListener("ended", () => (cancelAnimationFrame(frame), (frame = 0), draw()));
  media.addEventListener("loadedmetadata", draw);
  paint();
  // Drawn again when its room changes (it is drawn at its size, in device pixels).
  if (!video && ResizeObserver) new ResizeObserver(() => draw()).observe(canvas);
  if (!video) requestAnimationFrame(draw);

  return {
    el: box,
    media,
    setSrc(src) {
      const next = src || "";
      if ((media.getAttribute("src") || "") === next) return;
      if (next) media.setAttribute("src", next);
      else {
        media.pause();
        media.removeAttribute("src");
        media.load();
      }
      paint();
      draw();
    },
    pause: () => media.pause(),
  };
}

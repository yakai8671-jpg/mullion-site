/* bubbles + player: a conversation read as speech bubbles, and the bar buttons that play it through
 * (with its options behind a gear: mute, and the speed it is played at).
 * The two meet in a player, named by the output card (`<item id>:<key>`): which entry is current, whether
 * it plays, and the one audio element that sounds. An entry with no audio is shown for a while that
 * grows with its text, then the next one comes. */

let paintCardTools, t, look;
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const el = (tag, className, props = {}) => Object.assign(document.createElement(tag), className ? { className } : {}, props);

const players = new Map();
function playerOf(id) {
  if (!players.has(id)) {
    const audio = new Audio();
    const one = { id, entries: [], cursor: 0, playing: false, touched: false, muted: false, rate: 1, audio, timer: 0, views: new Set() };
    audio.addEventListener("ended", () => advance(one));
    audio.addEventListener("error", () => one.playing && advance(one));
    players.set(id, one);
  }
  return players.get(id);
}
const paint = (one) => one.views.forEach((view) => view(one));
function halt(one) {
  clearTimeout(one.timer);
  one.audio.pause();
}
function sound(one) {
  halt(one);
  if (!one.playing) return;
  const entry = one.entries[one.cursor];
  if (!entry) {
    one.playing = false;
    return;
  }
  if (entry.audio) {
    one.audio.src = entry.audio;
    one.audio.currentTime = 0;
    one.audio.muted = one.muted;
    one.audio.playbackRate = one.rate;
    one.audio.play().catch(() => advance(one));
  } else {
    one.timer = setTimeout(() => advance(one), Math.max(1500, String(entry.text || "").length * 120) / one.rate);
  }
}
function advance(one) {
  if (!one.playing) return;
  if (one.cursor >= one.entries.length - 1) {
    one.playing = false;
    halt(one);
  } else {
    one.cursor += 1;
    sound(one);
  }
  paint(one);
}
function go(one, to, { play } = {}) {
  one.touched = true;
  one.cursor = Math.max(0, Math.min(one.entries.length - 1, to));
  if (play !== undefined) one.playing = play;
  sound(one);
  paint(one);
}
// Another conversation in the player (made again, deleted): it stops and starts from the top.
function hold(one, entries) {
  if (JSON.stringify(one.entries.map((e) => e.id)) !== JSON.stringify(entries.map((e) => e.id))) {
    one.playing = false;
    one.touched = false;
    one.cursor = 0;
    halt(one);
  }
  one.entries = entries;
  one.cursor = Math.min(one.cursor, Math.max(0, entries.length - 1));
}

function attach(host, id) {
  if (host.__player?.id === id) return;
  host.__player?.views.delete(host.__view);
  host.__player = id ? playerOf(id) : null;
  host.__player?.views.add(host.__view);
}

function bubbles() {
  const mark = (host) => {
    const one = host.__player;
    for (const row of host.children) {
      const at = Boolean(one && one.touched && Number(row.dataset.index) === one.cursor);
      row.classList.toggle("is-current", at);
      if (at && one.playing && row.__shownAt !== one.cursor) row.scrollIntoView({ block: "nearest", behavior: "smooth" });
      row.__shownAt = at && one.playing ? one.cursor : -1;
    }
  };
  const draw = (host) => {
    const entries = host.__entries || [];
    host.replaceChildren(
      ...entries.map((entry, index) => {
        const kind = ["speech", "thought", "narration"].includes(entry.kind) ? entry.kind : "speech";
        const row = el("div", `mu-bubble-row is-${kind} is-${entry.side === "right" ? "right" : "left"}`);
        row.dataset.index = String(index);
        const bubble = el("div", "mu-bubble");
        if (kind !== "narration" && entry.name) bubble.append(el("span", "mu-bubble-name", { textContent: entry.name }));
        bubble.append(el("span", "mu-bubble-text", { textContent: entry.text || "" }));
        if (entry.audio) bubble.append(el("i", "bi bi-volume-up mu-bubble-sound"));
        row.append(bubble);
        return row;
      })
    );
    if (!entries.length && host.__empty) host.append(el("div", "mu-bubbles-empty", { textContent: host.__empty }));
    mark(host);
  };
  const update = (host, desc) => {
    const entries = (desc.property?.bubbles?.() || []).filter((one) => one && typeof one === "object");
    host.__empty = desc.params.empty || "";
    attach(host, desc.params.player || "");
    const signature = JSON.stringify(entries);
    if (host.__signature !== signature) {
      host.__signature = signature;
      host.__entries = entries;
      draw(host);
      if (host.__player) {
        hold(host.__player, entries);
        paint(host.__player);
      }
    }
  };
  return {
    render(desc) {
      const host = el("div", "mu-bubbles");
      host.__view = () => mark(host);
      host.addEventListener("click", (event) => {
        const row = event.target.closest(".mu-bubble-row");
        if (row && host.__player) go(host.__player, Number(row.dataset.index), { play: true });
      });
      update(host, desc);
      return host;
    },
    update,
  };
}

// The options, in a popup under the gear: open while it is pressed in, closed by a press outside or Escape.
let options = null;
function closeOptions() {
  options?.el.remove();
  options = null;
}
function paintOptions() {
  if (!options) return;
  const { el: box, one } = options;
  box.querySelector("input").checked = one.muted;
  box.querySelector("select").value = String(one.rate);
}
function openOptions(anchor, one) {
  const again = options?.anchor === anchor;
  closeOptions();
  if (again) return;
  const box = el("div", "mu-popcheck-popup mu-player-options");
  const mute = el("label", "mu-popcheck-row");
  const check = el("input", "mu-prop-check", { type: "checkbox" });
  check.addEventListener("change", () => {
    one.muted = check.checked;
    one.audio.muted = one.muted;
    paint(one);
  });
  mute.append(check, el("span", "mu-popcheck-text", { textContent: t("mu.player.mute") }));
  const speed = el("label", "mu-popcheck-row");
  const select = el("select", "input mu-prop-input");
  select.append(...RATES.map((rate) => el("option", "", { value: String(rate), textContent: `${rate}×` })));
  select.addEventListener("change", () => {
    one.rate = Number(select.value) || 1;
    one.audio.playbackRate = one.rate;
    if (one.playing && !one.entries[one.cursor]?.audio) sound(one);
    paint(one);
  });
  speed.append(el("span", "mu-popcheck-text", { textContent: t("mu.player.rate") }), select);
  box.append(mute, speed);
  document.body.append(box);
  options = { el: box, anchor, one };
  paintOptions();
  const at = anchor.getBoundingClientRect();
  const size = box.getBoundingClientRect();
  const left = Math.max(4, Math.min(at.right - size.width, window.innerWidth - size.width - 4));
  const top = at.bottom + 4 + size.height > window.innerHeight - 4 ? Math.max(4, at.top - size.height - 4) : at.bottom + 4;
  look.set(box, { left: `${Math.round(left)}px` });
  look.set(box, { top: `${Math.round(top)}px` });
}
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (event) => {
    if (options && !options.el.contains(event.target) && !options.anchor.contains(event.target)) closeOptions();
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && options) {
      event.stopPropagation();
      closeOptions();
    }
  }, true);
}

function player({ core }) {
  ({ paintCardTools, t, look } = core);
  const tools = (one, host) => {
    const none = !one.entries.length;
    const last = one.entries.length - 1;
    return [
      { key: "first", verb: "first", title: t("mu.player.first"), disabled: none || one.cursor <= 0, run: () => go(one, 0) },
      { key: "prev", verb: "prev", title: t("mu.player.prev"), disabled: none || one.cursor <= 0, run: () => go(one, one.cursor - 1) },
      one.playing
        ? { key: "stop", verb: "stop", title: t("mu.player.stop"), active: true, run: () => go(one, one.cursor, { play: false }) }
        : { key: "play", verb: "play", title: t("mu.player.play"), disabled: none, run: () => go(one, one.cursor, { play: true }) },
      { key: "next", verb: "next", title: t("mu.player.next"), disabled: none || one.cursor >= last, run: () => go(one, one.cursor + 1) },
      { key: "last", verb: "last", title: t("mu.player.last"), disabled: none || one.cursor >= last, run: () => go(one, last) },
      { key: "options", verb: "settings", title: t("mu.player.options"), active: one.muted || one.rate !== 1,
        run: () => openOptions(host.querySelector('[data-tool-key="options"]') || host, one) },
    ];
  };
  const update = (host, desc) => {
    attach(host, desc.params.player || "");
    paintCardTools(host, host.__player ? tools(host.__player, host) : []);
    paintOptions();
  };
  return {
    render(desc) {
      const host = el("div", "mu-card-tools mu-player");
      host.__view = (one) => paintCardTools(host, tools(one, host));
      update(host, desc);
      return host;
    },
    update,
  };
}

export const controls = { bubbles, player };

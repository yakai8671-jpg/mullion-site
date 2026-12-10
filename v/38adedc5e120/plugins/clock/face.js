/* Clock -- the face (control `clock.face`, declared in controls/face.json).
 *
 * A drawing on the shell's canvas (`extends: "canvas"`): the shell hands the canvas and the room it has,
 * this draws the time on it -- digital text or an analog dial, the caption and the time zone under it --
 * and asks for a draw once a second. It touches no element of the page: the settings button is the
 * shell's, over the canvas's corner (surface.setTools).
 *
 * Deliberately *stateful*: it holds an interval, so it only behaves if attach/detach are honoured. Close
 * its window and the timer has to stop; a leaked interval here would be a leaked terminal or a leaked
 * file watcher in a bigger plugin.
 */

let t = (key) => key;
export function initialize({ core }) {
  t = core.t;
}

const settingsOf = (p) => ({
  mode: p.mode === "analog" ? "analog" : "digital",
  hours: p.hours === "h12" ? "h12" : "h24",
  seconds: p.seconds !== false,
});

const digitalText = (now, settings) =>
  now.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: settings.seconds ? "2-digit" : undefined,
    hour12: settings.hours === "h12",
  });

function drawAnalog(g, now, settings, theme, cx, cy, r) {
  g.lineCap = "round";
  g.strokeStyle = theme.border;
  g.lineWidth = r * 0.03;
  g.beginPath();
  g.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0;
    const a = (i * Math.PI) / 30;
    const inner = r * (major ? 0.8 : 0.88);
    g.strokeStyle = major ? theme.fg : theme.muted;
    g.lineWidth = r * (major ? 0.032 : 0.016);
    g.beginPath();
    g.moveTo(cx + Math.sin(a) * inner, cy - Math.cos(a) * inner);
    g.lineTo(cx + Math.sin(a) * r * 0.92, cy - Math.cos(a) * r * 0.92);
    g.stroke();
  }
  const s = now.getSeconds();
  const m = now.getMinutes() + s / 60;
  const h = (now.getHours() % 12) + m / 60;
  const hand = (turns, length, width, color) => {
    const a = turns * Math.PI * 2;
    g.strokeStyle = color;
    g.lineWidth = r * width;
    g.beginPath();
    g.moveTo(cx - Math.sin(a) * r * 0.08, cy + Math.cos(a) * r * 0.08);
    g.lineTo(cx + Math.sin(a) * r * length, cy - Math.cos(a) * r * length);
    g.stroke();
  };
  hand(h / 12, 0.48, 0.064, theme.fg);
  hand(m / 60, 0.72, 0.044, theme.fg);
  if (settings.seconds) hand(s / 60, 0.8, 0.02, theme.accent);
  g.fillStyle = theme.accent;
  g.beginPath();
  g.arc(cx, cy, r * 0.04, 0, Math.PI * 2);
  g.fill();
}

export const canvases = {
  "clock.face": {
    attach(surface) {
      // What changes between the draws is the clock: it asks for the next one itself.
      surface.timer = setInterval(() => surface.requestDraw(), 1000);
    },
    draw(surface) {
      const p = surface.params;
      const settings = settingsOf(p);
      const { width, height, ratio } = surface.size;
      const theme = surface.theme();
      const g = surface.canvas.getContext("2d");
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      surface.setTools([{ key: "settings", verb: "settings", title: t("clock.action.settings"), hidden: typeof p.settings !== "function", run: () => p.settings() }]);

      const now = new Date();
      const small = theme.fontSize;
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      const lines = [p.caption ? { text: p.caption, size: small * 1.15, color: theme.fg } : null, zone ? { text: zone, size: small, color: theme.muted } : null].filter(Boolean);
      const under = lines.reduce((sum, one) => sum + one.size * 1.5, 0);
      const room = Math.max(0, height - under);
      let bottom;
      g.textAlign = "center";
      g.textBaseline = "middle";
      if (settings.mode === "analog") {
        const r = Math.max(4, Math.min(width * 0.48, room * 0.46));
        const cy = (room - 2 * r) / 2 + r;
        drawAnalog(g, now, settings, theme, width / 2, cy, r);
        bottom = cy + r;
      } else {
        // Sized by the room: wide enough for the whole time, and not taller than a share of it.
        const text = digitalText(now, settings);
        let size = Math.max(small * 1.5, Math.min(width * 0.15, room * 0.4));
        g.font = `${size}px ${theme.mono}`;
        const wide = g.measureText(text).width;
        if (wide > width * 0.94) size *= (width * 0.94) / wide;
        g.font = `${size}px ${theme.mono}`;
        g.fillStyle = theme.fg;
        g.fillText(text, width / 2, room / 2);
        bottom = room / 2 + size * 0.6;
      }
      for (const one of lines) {
        g.font = `${one.size}px ${theme.sans}`;
        g.fillStyle = one.color;
        bottom += one.size * 1.5;
        g.fillText(one.text, width / 2, bottom - one.size * 0.75);
      }
    },
    detach(surface) {
      clearInterval(surface.timer);
    },
  },
};

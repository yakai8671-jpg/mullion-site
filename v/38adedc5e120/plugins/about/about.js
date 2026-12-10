/* About Mullion: what it is and runs on (GET /api/about), its logo, the software it carries. */

const FACTS = ["version", "commit", "data", "plugins", "python", "system", "dataDir"];

// One answer for every source that reads from it, asked again when they are.
let asked = null;
let askedAt = 0;
function info(api) {
  if (!asked || Date.now() - askedAt > 5000) {
    askedAt = Date.now();
    asked = api.about.info();
    asked.catch(() => { asked = null; });
  }
  return asked;
}
const fact = (read) => async (api) => String(read((await info(api)) || {}) ?? "");

// What is carried in static/vendor and the plugins' vendor folders.
const SOFTWARE = [
  { name: "Bootstrap Icons 1.11.3", license: "MIT", copyright: "2019-2024 The Bootstrap Authors" },
  { name: "three.js r185", license: "MIT", copyright: "2010-2026 three.js authors" },
  { name: "three-vrm, three-vrm-animation 3.5.5", license: "MIT", copyright: "2019-2026 pixiv Inc." },
  { name: "abcjs 6.4.4 (modified)", license: "MIT", copyright: "2009-2024 Paul Rosen and Gregory Dyke" },
];

export const sources = {
  "about.version": fact((one) => one.version),
  "about.commit": fact((one) => [one.commit, one.date].filter(Boolean).join(" · ")),
  "about.data": fact((one) => one.data),
  "about.python": fact((one) => one.python),
  "about.system": fact((one) => one.system),
  "about.dataDir": fact((one) => one.dataDir),
  "about.plugins": (api, { t }) => {
    const all = api.plugins.list();
    return t("about.value.plugins", { on: all.filter((one) => one.status === "loaded").length, all: all.length });
  },
  // Kept by the list as { id, value }: each named by its name.
  "about.software": () => SOFTWARE.map((one) => ({ id: one.name, value: one })),
};

export const actions = {
  "about.copy": {
    async run(inputs, { api, t, status }) {
      const text = ["Mullion", ...FACTS.filter((key) => inputs[key]).map((key) => `${t(`about.prop.${key}`)}: ${inputs[key]}`)].join("\n");
      status((await api.clipboard.writeText(text)) ? "about.status.copied" : "about.status.copyFailed");
      return {};
    },
  },
};

const HEIGHT = 168;

// The favicon's shape (backend/icons.py), on its 32 x 32 tile, in the theme's colours.
function drawLogo(g, theme, left, top, size) {
  g.save();
  g.translate(left, top);
  g.scale(size / 32, size / 32);
  g.fillStyle = theme.accent;
  g.beginPath();
  g.roundRect(0, 0, 32, 32, 7);
  g.fill();
  g.strokeStyle = theme.bg;
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(6, 7, 20, 18, 2);
  g.moveTo(16, 7);
  g.lineTo(16, 25);
  g.moveTo(16, 16);
  g.lineTo(26, 16);
  g.stroke();
  g.restore();
}

export const canvases = {
  "about.logo": {
    attach(surface) {
      surface.setHeight(HEIGHT);
    },
    draw(surface) {
      const { width, height, ratio } = surface.size;
      const theme = surface.theme();
      const g = surface.canvas.getContext("2d");
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      const size = 80;
      const name = theme.fontSize * 1.9;
      const small = theme.fontSize;
      const version = surface.params.version ? `v${surface.params.version}` : "";
      const top = Math.max(0, (height - size - 12 - name * 1.2 - small * 1.5) / 2);
      drawLogo(g, theme, (width - size) / 2, top, size);
      g.textAlign = "center";
      g.textBaseline = "top";
      g.fillStyle = theme.fg;
      g.font = `600 ${name}px ${theme.sans}`;
      g.fillText("Mullion", width / 2, top + size + 12);
      g.fillStyle = theme.muted;
      g.font = `${small}px ${theme.sans}`;
      g.fillText(version, width / 2, top + size + 12 + name * 1.25);
    },
  },
};

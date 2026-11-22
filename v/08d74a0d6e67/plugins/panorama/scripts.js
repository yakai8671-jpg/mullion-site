import { coercePanorama } from "./value.js";

const PANORAMA = "panorama";

export const types = {
  panorama: {
    coerce: (value) => coercePanorama(value),
    defaultValue: (p) => coercePanorama(p?.default),
    format: (value, params, { t } = {}) => {
      const held = coercePanorama(value);
      if (!held) return t ? t("mu.value.noImage") : "No image";
      return held.depth
        ? (t ? t("panorama.value.withDepth") : "With depth")
        : (t ? t("panorama.value.noDepth") : "Picture only");
    },
    portWrite: (value, kind) =>
      kind === PANORAMA ? coercePanorama(value) : coercePanorama({ image: typeof value === "string" ? value : "" }),
    methods: {
      src: (p) => (coercePanorama(p.get()) || {}).image || "",
      hasDepth: (p) => Boolean((coercePanorama(p.get()) || {}).depth),
    },
    supplies: {
      image: (value, params, { t }) => {
        const held = coercePanorama(value);
        return held
          ? [{ name: held.name || (t ? t("panorama.vtype.panorama") : "Panorama"), value: held.image }]
          : [];
      },
    },
  },
};

let t = (key) => key;
export function initialize({ core }) {
  t = core.t;
}

// A whole-sphere picture as a card, drawn on the shell's canvas (control `panorama.card`, `extends:
// "canvas"`): the picture, covering a 2:1 box with rounded corners, and a chip saying it has its depth.
// Nothing chosen: no box at all.
export const canvases = {
  "panorama.card": {
    attach(surface) {
      surface.setAspect(2);
      surface.picture = { src: "", bitmap: null };
    },
    draw(surface) {
      const held = coercePanorama(surface.value);
      const src = (held && held.image) || "";
      surface.setHidden(!src);
      const shown = surface.picture;
      if (src !== shown.src) {
        shown.src = src;
        shown.bitmap = null;
        if (src) {
          surface.loadImage(src).then((bitmap) => {
            if (shown.src !== src) return;
            shown.bitmap = bitmap;
            surface.requestDraw();
          }).catch(() => {});
        }
      }
      const { width, height, ratio } = surface.size;
      const theme = surface.theme();
      const g = surface.canvas.getContext("2d");
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      g.save();
      g.beginPath();
      g.roundRect(0, 0, width, height, 6);
      g.clip();
      g.fillStyle = theme.border;
      g.fillRect(0, 0, width, height);
      const bitmap = shown.bitmap;
      if (bitmap) {
        // Covering the box, as object-fit: cover does.
        const k = Math.max(width / bitmap.width, height / bitmap.height);
        const w = bitmap.width * k;
        const h = bitmap.height * k;
        g.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
      }
      g.restore();
      if (held && held.depth) {
        const words = t("panorama.value.withDepth");
        const size = theme.fontSize * 0.9;
        g.font = `${size}px ${theme.sans}`;
        const pad = size * 0.5;
        const w = g.measureText(words).width + pad * 2;
        const h = size * 1.6;
        g.fillStyle = "rgb(0 0 0 / 0.6)";
        g.beginPath();
        g.roundRect(4, height - h - 4, w, h, 4);
        g.fill();
        g.fillStyle = "#eee";
        g.textBaseline = "middle";
        g.fillText(words, 4 + pad, height - 4 - h / 2);
      }
    },
  },
};

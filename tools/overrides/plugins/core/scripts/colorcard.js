/* colorcard: a colour (type `color`, "#rrggbb", "#rrggbbaa" when it is not fully opaque, or "" for the
 * theme's own), as a card.
 * The shell's card header (grip, name, presets -- where the colours that were the only
 * choices now are), and in the body: a colour circle (hue round it, strength out from the
 * middle, at the brightness the colour has), the colour as a bar with the eyedropper beside it, a slider for
 * each of red, green, blue and alpha (0 clear, 255 solid), one for its brightness (the circle's shade, 0-100),
 * and the code. Every change is the value; the card redraws from it.
 *
 * (Changed for the Pages site by tools/slim.mjs, from the build's own colorcard.js: alpha, the eyedropper,
 * and the card's least width.)
 */

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;

// "#rgb" / "#rgba" / "#rrggbb" / "#rrggbbaa" (with or without "#") -> "#rrggbb", or "#rrggbbaa" when not
// fully opaque; anything else -> null.
function normalColor(text) {
  let s = String(text || "").trim().toLowerCase();
  if (!s) return "";
  if (!s.startsWith("#")) s = `#${s}`;
  if (/^#[0-9a-f]{3,4}$/.test(s)) s = `#${[...s.slice(1)].map((c) => c + c).join("")}`;
  if (!HEX.test(s)) return null;
  return s.length === 9 && s.endsWith("ff") ? s.slice(0, 7) : s;
}

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const alphaOf = (hex) => (HEX.test(hex || "") && hex.length === 9 ? parseInt(hex.slice(7, 9), 16) : 255);
const byte = (n) => Math.max(0, Math.min(255, Math.round(n)));
const toHex = (rgb, alpha = 255) =>
  `#${rgb.map((n) => byte(n).toString(16).padStart(2, "0")).join("")}${byte(alpha) < 255 ? byte(alpha).toString(16).padStart(2, "0") : ""}`;

function rgbToHsv([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max / 255 };
}

function hsvToRgb({ h, s, v }) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

// The eyedropper, one for the page: started from a colour card's button (or a canvas's own key), it waits for
// the next press. A canvas that can give the colour where it was pressed (paint's) takes it there, by
// `take(hex)`, in its own pointer handler; a press anywhere else, or Escape, ends it with nothing picked.
const DROPPER =
  globalThis.__muEyedropper ||
  (globalThis.__muEyedropper = (() => {
    let now = null;
    const root = () => document.documentElement;
    const stop = () => {
      if (!now) return;
      const was = now;
      now = null;
      root().classList.remove("mu-eyedropping");
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      if (was.done) was.done();
    };
    // Seen before anything else has the press; if no canvas took it by the time it is over, picking ends.
    const onDown = () => {
      const was = now;
      setTimeout(() => {
        if (now === was) stop();
      }, 0);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      stop();
    };
    return {
      get active() {
        return Boolean(now);
      },
      owner: () => (now ? now.owner : null),
      start(put, { owner = null, done = null } = {}) {
        stop();
        now = { put, owner, done };
        root().classList.add("mu-eyedropping");
        window.addEventListener("pointerdown", onDown, true);
        window.addEventListener("keydown", onKey, true);
      },
      stop,
      take(hex) {
        if (!now) return false;
        const { put } = now;
        stop();
        put(hex);
        return true;
      },
    };
  })());

function colorcard({ core, card }) {
  const { t } = core;
  const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
  // What the card shows of `hex`, without a write (the circle's marker, the sliders, the code).
  function paint(host, hex) {
    const { shade, marker, sample, sliders, alpha, light, code } = host.__parts;
    const set = HEX.test(hex);
    const rgb = set ? toRgb(hex) : [0, 0, 0];
    const a = set ? alphaOf(hex) : 255;
    const hsv = rgbToHsv(rgb);
    marker.hidden = !set;
    const angle = (hsv.h * Math.PI) / 180;
    core.look.set(marker, {
      left: `${50 + Math.sin(angle) * hsv.s * 50}%`,
      top: `${50 - Math.cos(angle) * hsv.s * 50}%`,
      "--colorcard-pick": set ? toHex(rgb) : "transparent",
    });
    core.look.set(shade, { opacity: set ? String(1 - hsv.v) : "0" });
    core.look.set(sample, { "--colorcard-pick": set ? hex : "var(--accent)" });
    sample.classList.toggle("is-default", !set);
    sample.title = set ? hex : t("mu.tint.default");
    for (const one of sliders) one.slider.set(rgb["rgb".indexOf(one.key)]);
    alpha.slider.set(a);
    core.look.set(alpha.row, { "--slider-accent": set ? toHex(rgb) : "var(--accent)" });
    // Black has no hue of its own: the bar keeps the one it was darkened from.
    if (set && hsv.v > 0) host.__hs = { h: hsv.h, s: hsv.s };
    const hs = host.__hs || { h: 0, s: 0 };
    light.slider.set(Math.round(hsv.v * 100));
    core.look.set(light.row, { "--slider-accent": toHex(hsvToRgb({ ...hs, v: 1 })) });
    if (document.activeElement !== code) code.value = hex;
  }
  const hooks = {
    render(desc, onChange) {
      const host = card.frame("mu-imagecard mu-colorcard");
      // The least width the card is used in (the shell's window keeps at least it), also where a property
      // table draws the card and it is no control of its own.
      host.dataset.minWidth = "180";
      const parts = card.buildHead("mu-imagecard");
      const body = el("div", "mu-colorcard-body is-kept-shrunk");
      // The circle: hue round it, strength out from the middle; darkened to the colour's brightness.
      const wheel = el("div", "mu-colorcard-wheel");
      const shade = el("div", "mu-colorcard-shade");
      const marker = el("div", "mu-colorcard-marker");
      wheel.append(shade, marker);
      const side = el("div", "mu-colorcard-side");
      // The colour as a bar (over a checkerboard, so what alpha leaves clear shows), the eyedropper at its right.
      const sampleRow = el("div", "mu-colorcard-samplerow");
      const sample = el("div", "mu-colorcard-sample");
      const dropper = el("button", "mu-icon-button mu-colorcard-dropper", { type: "button", title: t("mu.colorcard.eyedropper") });
      dropper.setAttribute("aria-label", t("mu.colorcard.eyedropper"));
      dropper.append(el("i", "bi bi-eyedropper", { ariaHidden: "true" }));
      sampleRow.append(sample, dropper);
      const rgbaOf = () => (HEX.test(host.__value || "") ? { rgb: toRgb(host.__value), a: alphaOf(host.__value) } : { rgb: [0, 0, 0], a: 255 });
      // Each channel on the shell's slider (its number pressed takes one typed).
      const sliders = ["r", "g", "b"].map((key) => {
        const row = el("div", `mu-colorcard-slider is-${key}`);
        const name = el("span", "mu-colorcard-channel", { textContent: key.toUpperCase() });
        const slider = card.slider({
          min: 0,
          max: 255,
          step: 1,
          onInput: (n) => {
            const { rgb, a } = rgbaOf();
            rgb["rgb".indexOf(key)] = n;
            write(toHex(rgb, a));
          },
        });
        row.append(name, slider.el);
        side.append(row);
        return { key, row, slider };
      });
      // Alpha: how solid the colour is, 0 (clear) to 255 (solid).
      const alphaRow = el("div", "mu-colorcard-slider is-a");
      const alphaSlider = card.slider({
        min: 0,
        max: 255,
        step: 1,
        onInput: (n) => {
          const { rgb } = rgbaOf();
          write(toHex(rgb, n));
        },
      });
      alphaRow.append(el("span", "mu-colorcard-channel", { textContent: "A" }), alphaSlider.el);
      side.append(alphaRow);
      const alpha = { row: alphaRow, slider: alphaSlider };
      // Brightness: the colour's hue and strength kept, darker or lighter.
      const lightRow = el("div", "mu-colorcard-slider is-light");
      const lightSlider = card.slider({
        min: 0,
        max: 100,
        step: 1,
        onInput: (n) => {
          const { a } = rgbaOf();
          const now = HEX.test(host.__value || "") ? rgbToHsv(toRgb(host.__value)) : null;
          const hs = now && now.v > 0 ? { h: now.h, s: now.s } : host.__hs || { h: 0, s: 0 };
          write(toHex(hsvToRgb({ ...hs, v: n / 100 }), a));
        },
      });
      lightRow.append(el("span", "mu-colorcard-channel", { textContent: t("mu.colorcard.light") }), lightSlider.el);
      side.append(lightRow);
      const light = { row: lightRow, slider: lightSlider };
      const code = el("input", "input mu-colorcard-code", { type: "text", spellcheck: false, maxLength: 9 });
      side.prepend(sampleRow);
      side.append(code);
      body.append(wheel, side);
      host.append(parts.head, body);
      host.__parts = { ...parts, wheel, shade, marker, sample, dropper, sliders, alpha, light, code };

      const write = (hex) => {
        if (host.__desc.readonly || hex === host.__value) return;
        host.__value = hex;
        paint(host, hex);
        onChange(hex);
      };
      // The brightness the circle picks at: the colour's own, or full for none yet / black.
      const pickAt = (event) => {
        const box = wheel.getBoundingClientRect();
        const dx = event.clientX - (box.left + box.width / 2);
        const dy = event.clientY - (box.top + box.height / 2);
        const radius = box.width / 2;
        const s = Math.min(1, Math.hypot(dx, dy) / radius);
        const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
        const now = HEX.test(host.__value || "") ? rgbToHsv(toRgb(host.__value)) : null;
        const v = now && now.v > 0.05 ? now.v : 1;
        write(toHex(hsvToRgb({ h, s, v }), rgbaOf().a));
      };
      wheel.addEventListener("pointerdown", (event) => {
        if (host.__desc.readonly) return;
        event.preventDefault();
        event.stopPropagation();
        wheel.setPointerCapture(event.pointerId);
        pickAt(event);
      });
      wheel.addEventListener("pointermove", (event) => {
        if (wheel.hasPointerCapture(event.pointerId)) pickAt(event);
      });
      // The eyedropper: pressed, the next press on a canvas picks the colour there (alpha too); pressed again,
      // a press elsewhere or Escape, it stops.
      const toggleDropper = () => {
        if (DROPPER.owner() === host) return DROPPER.stop();
        if (host.__desc.readonly) return;
        dropper.classList.add("is-active");
        DROPPER.start((hex) => write(normalColor(hex) || host.__value || ""), { owner: host, done: () => dropper.classList.remove("is-active") });
      };
      dropper.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        toggleDropper();
      });
      // From the keyboard (a press of the pointer was taken above).
      dropper.addEventListener("click", (event) => {
        if (event.detail === 0) toggleDropper();
      });
      code.addEventListener("pointerdown", (event) => event.stopPropagation());
      const fromCode = () => {
        const hex = normalColor(code.value);
        if (hex === null) code.value = host.__value || "";
        else write(hex);
      };
      code.addEventListener("change", fromCode);
      code.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Enter") fromCode();
      });
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      const value = normalColor(desc.value) || "";
      host.__value = value;
      const { wheel, sliders, alpha, dropper, code } = host.__parts;
      const readonly = Boolean(desc.readonly);
      host.__port = card.portOf(desc);
      // Shrunk (the shell's size button), the card is its code only: its body stays, the CSS hides the rest.
      card.syncHead(host, host.__parts, {
        port: host.__port,
        name: desc.label || "",
        sizeKey: `color:${desc.place || desc.key}`,
        presets: readonly ? null : (anchor) => core.openValuePicker(desc, anchor),
      });
      wheel.classList.toggle("is-readonly", readonly);
      for (const one of sliders) one.slider.disable(readonly);
      alpha.slider.disable(readonly);
      host.__parts.light.slider.disable(readonly);
      dropper.hidden = readonly;
      if (readonly && DROPPER.owner() === host) DROPPER.stop();
      code.readOnly = readonly;
      code.placeholder = t("mu.tint.default");
      paint(host, value);
      core.fitCardHead(host.__parts.head);
    },
  };
  return hooks;
}

export const controls = { colorcard };

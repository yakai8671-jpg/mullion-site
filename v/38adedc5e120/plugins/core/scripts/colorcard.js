/* colorcard: a colour (type `color`, "#rrggbb", or "" for the theme's own), as a card.
 * The shell's card header (grip, name, presets -- where the colours that were the only
 * choices now are), and in the body: a colour circle (hue round it, strength out from the
 * middle, at the brightness the colour has), a slider for each of red, green and blue, one
 * for its brightness (the circle's shade, 0-100), and the code. Every change is the value; the card redraws from it.
 */

const HEX = /^#[0-9a-f]{6}$/;

// "#rgb" / "#rrggbb" (with or without "#") -> "#rrggbb"; anything else -> null.
function normalColor(text) {
  let s = String(text || "").trim().toLowerCase();
  if (!s) return "";
  if (!s.startsWith("#")) s = `#${s}`;
  if (/^#[0-9a-f]{3}$/.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return HEX.test(s) ? s : null;
}

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("")}`;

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

function colorcard({ core, card }) {
  const { t } = core;
  const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
  // What the card shows of `hex`, without a write (the circle's marker, the sliders, the code).
  function paint(host, hex) {
    const { shade, marker, sample, sliders, light, code } = host.__parts;
    const set = HEX.test(hex);
    const rgb = set ? toRgb(hex) : [0, 0, 0];
    const hsv = rgbToHsv(rgb);
    marker.hidden = !set;
    const angle = (hsv.h * Math.PI) / 180;
    core.look.set(marker, {
      left: `${50 + Math.sin(angle) * hsv.s * 50}%`,
      top: `${50 - Math.cos(angle) * hsv.s * 50}%`,
      "--colorcard-pick": set ? hex : "transparent",
    });
    core.look.set(shade, { opacity: set ? String(1 - hsv.v) : "0" });
    core.look.set(sample, { "--colorcard-pick": set ? hex : "var(--accent)" });
    sample.classList.toggle("is-default", !set);
    sample.title = set ? hex : t("mu.tint.default");
    for (const one of sliders) one.slider.set(rgb["rgb".indexOf(one.key)]);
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
      const parts = card.buildHead("mu-imagecard");
      const body = el("div", "mu-colorcard-body is-kept-shrunk");
      // The circle: hue round it, strength out from the middle; darkened to the colour's brightness.
      const wheel = el("div", "mu-colorcard-wheel");
      const shade = el("div", "mu-colorcard-shade");
      const marker = el("div", "mu-colorcard-marker");
      wheel.append(shade, marker);
      const side = el("div", "mu-colorcard-side");
      const sample = el("div", "mu-colorcard-sample");
      // Each channel on the shell's slider (its number pressed takes one typed).
      const sliders = ["r", "g", "b"].map((key) => {
        const row = el("div", `mu-colorcard-slider is-${key}`);
        const name = el("span", "mu-colorcard-channel", { textContent: key.toUpperCase() });
        const slider = card.slider({
          min: 0,
          max: 255,
          step: 1,
          onInput: (n) => {
            const rgb = HEX.test(host.__value || "") ? toRgb(host.__value) : [0, 0, 0];
            rgb["rgb".indexOf(key)] = n;
            write(toHex(rgb));
          },
        });
        row.append(name, slider.el);
        side.append(row);
        return { key, row, slider };
      });
      // Brightness: the colour's hue and strength kept, darker or lighter.
      const lightRow = el("div", "mu-colorcard-slider is-light");
      const lightSlider = card.slider({
        min: 0,
        max: 100,
        step: 1,
        onInput: (n) => {
          const now = HEX.test(host.__value || "") ? rgbToHsv(toRgb(host.__value)) : null;
          const hs = now && now.v > 0 ? { h: now.h, s: now.s } : host.__hs || { h: 0, s: 0 };
          write(toHex(hsvToRgb({ ...hs, v: n / 100 })));
        },
      });
      lightRow.append(el("span", "mu-colorcard-channel", { textContent: t("mu.colorcard.light") }), lightSlider.el);
      side.append(lightRow);
      const light = { row: lightRow, slider: lightSlider };
      const code = el("input", "input mu-colorcard-code", { type: "text", spellcheck: false, maxLength: 7 });
      side.prepend(sample);
      side.append(code);
      body.append(wheel, side);
      host.append(parts.head, body);
      host.__parts = { ...parts, wheel, shade, marker, sample, sliders, light, code };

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
        write(toHex(hsvToRgb({ h, s, v })));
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
      const { wheel, sliders, code } = host.__parts;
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
      host.__parts.light.slider.disable(readonly);
      code.readOnly = readonly;
      code.placeholder = t("mu.tint.default");
      paint(host, value);
      core.fitCardHead(host.__parts.head);
    },
  };
  return hooks;
}

export const controls = { colorcard };

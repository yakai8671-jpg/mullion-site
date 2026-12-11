// Makes the version folder that index.html loads lighter for GitHub Pages.
//
// Run it after every new build is copied in (the build itself comes from the
// main Mullion repository and does not do this):
//
//   npm install --prefix tools     (once; installs esbuild)
//   node tools/slim.mjs
//
// What it does, all in place:
//  0. Puts in the files of tools/overrides/ in place of the build's own (see
//     tools/overrides/overrides.json): changes too big to make as a patch
//     of minified code -- the colour card's alpha and eyedropper, paint's,
//     and the shell's slider (a track shorter than what may be typed).
//  1. Minifies every .js and .css file and compacts every .json file under
//     v/<version>/ (comments and spaces only; the module layout stays the same,
//     so relative paths and import.meta.url keep working).
//  2. Makes theme-boot.js go straight to the in-page backend. On Pages there is
//     never a Mullion server, so the blocking request to /api/settings that it
//     made on every load only ever came back 404.
//  3. Makes the shell read the saved settings, and so the last window layout,
//     every time it starts (see 2b below).
//  3b. Fixes in the build itself, until the main repository has them (2c-2g):
//     the colour card's least width and centred circle, and the on/off look of
//     a card's primary switch (the paint layer edit window's "Enable"); the
//     colour card's alpha, eyedropper and presets, and the paint windows' words
//     and presets that go with them; the ranges of the layer edit window's
//     transform (position and scale); the paint brush types, the tool
//     settings' brush size slider and the eyedropper's popup, and the brush
//     type's link in a paint app placed before it (2g).
//  4. Lists every script the start needs in index.html as
//     <link rel="modulepreload">, so the browser fetches them all at once
//     instead of discovering them one import (and one plugin) at a time.
// Running it again is safe: step 1 runs once per version folder (it leaves a
// .slim file there, because minifying minified code renames its variables
// again and would change every file for nothing), the patches see that they
// are already in, and the preload list between the two markers is replaced.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const esbuild = require("esbuild");

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const indexPath = path.join(site, "index.html");
let html = fs.readFileSync(indexPath, "utf8");
const bootSrc = /<script type="module" src="([^"]+)"><\/script>/.exec(html)?.[1];
if (!bootSrc) throw new Error("index.html: no module script for boot.js");
const version = /^v\/[^/]+/.exec(bootSrc)?.[0];
if (!version) throw new Error(`index.html: boot.js is not under v/<version>/: ${bootSrc}`);
const root = path.join(site, version);

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const files = walk(root);
const before = files.reduce((n, f) => n + fs.statSync(f).size, 0);

const sha256 = (text) => require("node:crypto").createHash("sha256").update(text).digest("hex");
const minifyJs = (text) => esbuild.transformSync(text, { loader: "js", minify: true, target: "esnext", legalComments: "none", charset: "utf8" }).code;
const slimMark = path.join(root, ".slim");

// 0. our own versions of some of the build's files
// On a build not minified yet, each file must still be the one its override was
// made from (else stop: the build changed it, and the change has to be made
// again by hand); it is replaced and then minified with the rest in step 1.
// On a folder minified already, the override goes in minified, so a change to
// it reaches the file.
{
  const dir = path.join(site, "tools/overrides");
  const { files: overrides } = JSON.parse(fs.readFileSync(path.join(dir, "overrides.json"), "utf8"));
  const fresh = !fs.existsSync(slimMark);
  for (const [rel, { base }] of Object.entries(overrides)) {
    const target = path.join(root, rel);
    const ours = fs.readFileSync(path.join(dir, rel), "utf8");
    const now = fs.readFileSync(target, "utf8");
    if (fresh) {
      if (now === ours) continue;
      if (sha256(now) !== base) throw new Error(`${rel}: the build's file is not the one tools/overrides/${rel} was made from; make the change again by hand`);
      fs.writeFileSync(target, ours);
    } else {
      const out = minifyJs(ours);
      if (now !== out) fs.writeFileSync(target, out);
    }
  }
}

// 1. minify (once: see the note at the top)
for (const file of fs.existsSync(slimMark) ? [] : files) {
  const ext = path.extname(file);
  const text = fs.readFileSync(file, "utf8");
  let out = null;
  if (ext === ".js") {
    out = minifyJs(text);
  } else if (ext === ".css") {
    out = esbuild.transformSync(text, { loader: "css", minify: true, legalComments: "none", charset: "utf8" }).code;
  } else if (ext === ".json") {
    // A few declaration files carry comments; nothing at run time reads those, so they stay as they are.
    try {
      out = JSON.stringify(JSON.parse(text));
    } catch {
      out = null;
    }
  }
  if (out !== null && out !== text) fs.writeFileSync(file, out);
}

fs.writeFileSync(slimMark, "Minified by tools/slim.mjs. Delete this file to minify this folder again.\n");

// 2. no /api/settings request on Pages
const themeBoot = path.join(root, "static/js/theme-boot.js");
{
  const text = fs.readFileSync(themeBoot, "utf8");
  const ask = /if\(\/\[\?&\]backend=standalone\(&\|\$\)\/\.test\(location\.search\)\)return (\w+)\(\);/;
  const m = ask.exec(text);
  if (m) fs.writeFileSync(themeBoot, text.replace(m[0], `return ${m[1]}();`));
  else if (!/XMLHttpRequest/.test(text) || /\}return \w+\(\);try\{/.test(text)) {
    // already done
  } else throw new Error("theme-boot.js: did not find the ?backend=standalone test; check it by hand");
}

// 2b. bring back the last window layout on Pages
// The shell saves the layout (open windows, their splits and sizes, bays) into
// the settings as mullion.layout, and the in-page backend keeps the settings in
// IndexedDB. But at start the shell only reads the settings when the copy that
// theme-boot.js handed it is empty, and on Pages that copy is the theme, skin
// and language kept in localStorage, which is there from the first save on. So
// from the second visit the saved layout was never read and a fresh one was
// drawn over it. On Pages, read the settings every time.
const bootJs = path.join(root, "static/js/mullion/shell/boot/boot.js");
{
  const text = fs.readFileSync(bootJs, "utf8");
  const ask = /if\(!Object\.keys\((\w+)\.cache\)\.length\)try\{await \1\.refresh\(\)\}catch\{\}/;
  const m = ask.exec(text);
  if (m) {
    const fix = `if(!Object.keys(${m[1]}.cache).length||globalThis.__MU_BACKEND__==="standalone")try{await ${m[1]}.refresh()}catch{}`;
    fs.writeFileSync(bootJs, text.replace(m[0], fix));
  } else if (text.includes("__MU_BACKEND__")) {
    // already done
  } else throw new Error("boot.js: did not find the settings refresh in init(); check it by hand");
}

// 2c. the colour card gets a least width
// A control may say the least room it can be used in (minSize in its
// declaration); a window holding it is then never made narrower than that.
// The colour card said nothing, so it was taken to need 120 px, less than its
// 132 px circle: in a narrow window the circle was cut off and the R, G, B and
// Light sliders shrank to nothing. 180 px keeps the circle whole with room for
// the sliders under it. The declaration is read from the snapshot
// (static/standalone.json); the file beside it is changed too, to stay the same.
const COLORCARD_MIN = { width: 180 };
{
  const file = path.join(root, "plugins/core/controls/colorcard.json");
  const decl = JSON.parse(fs.readFileSync(file, "utf8"));
  if (decl.minSize?.width !== COLORCARD_MIN.width) fs.writeFileSync(file, JSON.stringify({ ...decl, minSize: COLORCARD_MIN }));
  const snapPath = path.join(root, "static/standalone.json");
  const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));
  const entry = snap.plugins?.find((p) => p.id === "core")?.declarations?.controls?.find((c) => c.file === "controls/colorcard.json");
  if (!entry?.data) throw new Error("standalone.json: no colorcard control in the core plugin; check it by hand");
  if (entry.data.minSize?.width !== COLORCARD_MIN.width) {
    entry.data.minSize = COLORCARD_MIN;
    fs.writeFileSync(snapPath, JSON.stringify(snap));
  }
}
// minSize only reaches a control placed on its own. In a property table (the
// paint tool settings window) the card is drawn by the table, which is not a
// control, so the window had nothing to go by and could be squeezed to its bar.
// So the card says its least width on itself too (data-min-width), and the
// window's least-width count reads every element that says one, not only
// controls (frames.js; the only elements that said one before were controls).
const colorcardJs = path.join(root, "plugins/core/scripts/colorcard.js");
{
  const text = fs.readFileSync(colorcardJs, "utf8");
  const ask = /(\w+)=(\w+)\.frame\("mu-imagecard mu-colorcard"\)/;
  const m = ask.exec(text);
  if (text.includes("dataset.minWidth")) {
    // already done
  } else if (m) {
    const fix = `${m[1]}=(e=>(e.dataset.minWidth="${COLORCARD_MIN.width}",e))(${m[2]}.frame("mu-imagecard mu-colorcard"))`;
    fs.writeFileSync(colorcardJs, text.replace(m[0], fix));
  } else throw new Error("colorcard.js: did not find the card's frame in render(); check it by hand");
}
const framesJs = path.join(root, "static/js/mullion/shell/render/frames.js");
{
  const text = fs.readFileSync(framesJs, "utf8");
  const ask = /querySelectorAll\("\[data-control-name\]"\)(\.forEach\(\w+=>\{if\(\w+\.closest\("\.mu-window"\)!==\w+\|\|!\w+\.getClientRects\(\)\.length\|\|\w+\.closest\("\.mu-nodecard-body\.is-lined)/;
  const m = ask.exec(text);
  if (text.includes('querySelectorAll("[data-control-name],[data-min-width]")')) {
    // already done
  } else if (m) fs.writeFileSync(framesJs, text.replace(m[0], `querySelectorAll("[data-control-name],[data-min-width]")${m[1]}`));
  else throw new Error("frames.js: did not find the parts loop in the window's least size; check it by hand");
}

// 2d. a card's primary button that is an on/off switch shows which it is
// The layer edit window's steps (new empty layer, image, transform, filters)
// each have an "Enable" button at the front of their card. Pressing it did
// turn the step on and off, but a primary button is always drawn as a filled
// pill and the verb's icon is always the "off" switch, so on and off looked the
// same and the button seemed dead. Mark such a button (one whose spec says
// `active`) as a switch, show the "on" icon while it is on, and draw it as an
// outline while it is off (the CSS is in 2e).
const viewJs = path.join(root, "static/js/mullion/shell/render/view.js");
{
  const text = fs.readFileSync(viewJs, "utf8");
  const ask = /(\w+)\.classList\.toggle\("is-active",!!(\w+)\.active\),wireToolHint\(/;
  const m = ask.exec(text);
  if (text.includes('"is-toggle"')) {
    // already done
  } else if (m) {
    const [, el, spec] = m;
    const fix = `${el}.classList.toggle("is-active",!!${spec}.active),${el}.classList.toggle("is-toggle",${spec}.active!==void 0),` +
      `${spec}.active&&${el}.firstElementChild.className==="bi bi-toggle-off"&&(${el}.firstElementChild.className="bi bi-toggle-on"),wireToolHint(`;
    fs.writeFileSync(viewJs, text.replace(m[0], fix));
  } else throw new Error("view.js: did not find the card tools' is-active toggle in paintCardTools; check it by hand");
}

// 2g. a paint app placed before the brush types gets its brush type too
// A paint app's canvas and its tools window share the tool, colour, size and
// tolerance (the links in plugins/paint/apps/canvas.json, made when the app is
// placed). The brush type (2f) is one more such link, but an app placed before
// it keeps the links it was made with, so its tool settings set a brush type
// that its canvas never saw. When the shares are read back, a pair of windows
// that shares those four and not the brush type gets that one too.
const sharesJs = path.join(root, "static/js/mullion/shell/shares/shares.js");
{
  const text = fs.readFileSync(sharesJs, "utf8");
  const ask = /(\w+)=\(Array\.isArray\((\w+)\)\?\2:\[\]\)\.map\((\w+)=>\(\{to:(\w+)\(\3&&\3\.to\),from:\4\(\3&&\3\.from\),[^;]*?\.filter\((\w+)=>\5\.to&&\5\.from&&\w+\(\5\.to\.item\)&&\w+\(\5\.from\)\)/;
  const m = ask.exec(text);
  if (text.includes('["tool","color","size","tolerance"]')) {
    // already done
  } else if (m) {
    const [whole, list, , , address] = m;
    const fix = whole + `;{const k=new Map;for(const e of ${list})if(!e.through&&e.to.key===e.from.key){const i=e.to.item+"\\n"+e.from.item;k.has(i)||k.set(i,new Set);k.get(i).add(e.to.key)}` +
      `for(const[i,n]of k)if(["tool","color","size","tolerance"].every(x=>n.has(x))&&!n.has("brush")){const[a,b]=i.split("\\n");${list}.push({to:${address}({item:a,key:"brush"}),from:${address}({item:b,key:"brush"})})}}`;
    fs.writeFileSync(sharesJs, text.replace(whole, fix));
  } else throw new Error("shares.js: did not find where the saved shares are read back; check it by hand");
}

// 2f. the declarations and words that go with the overrides (step 0)
// Each declaration is read from the snapshot (static/standalone.json); the file
// beside it is changed too, to stay the same.
// - The colour picker is no paint tool any more (it is the colour card's
//   eyedropper): not among the tools, and no settings of its own.
// - Each step of the paint layer edit window's stack has presets on its header
//   (keep its values, load kept ones), as the colour card has.
// - "New empty layer" is "New empty canvas"; the on/off switch at the front of
//   each step says "有効" rather than "有効にする"; the colour presets are
//   white and black in the place of the theme's own; the eyedropper's words.
// - The transform step of the layer edit window ("基本操作"): its position
//   sliders go from where the layer is wholly off the sheet on one side to
//   where it is on the other (-W to +W, -H to +H: the paint scripts give each
//   step reachX and reachY, which the sliders read as their `range`; parts.js
//   in the overrides lets a slider take a range), its scale slider from 0 to
//   400%; a number typed is not held to the slider (position: any, scale: from
//   0), the slider then stands at its end.
{
  const snapPath = path.join(root, "static/standalone.json");
  const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));
  let snapChanged = false;
  const pluginOf = (id) => snap.plugins?.find((p) => p.id === id) || (() => { throw new Error(`standalone.json: no ${id} plugin; check it by hand`); })();
  // `change(data)` changes the declaration in place and says whether it did; it runs on the snapshot's copy and the file's.
  const edit = (plugin, file, entryOf, change) => {
    const entry = entryOf(pluginOf(plugin).declarations || {});
    if (!entry?.data) throw new Error(`standalone.json: no ${file} in the ${plugin} plugin; check it by hand`);
    if (change(entry.data)) snapChanged = true;
    const full = path.join(root, "plugins", plugin, file);
    const data = JSON.parse(fs.readFileSync(full, "utf8"));
    if (change(data)) fs.writeFileSync(full, JSON.stringify(data));
  };
  const decl = (plugin, kind, file, change) => edit(plugin, file, (d) => d[kind]?.find((one) => one.file === file), change);
  const words = (plugin, set) =>
    edit(plugin, "i18n.json", (d) => d.translations, (data) => {
      let changed = false;
      for (const [lang, table] of Object.entries(set)) {
        for (const [key, value] of Object.entries(table)) {
          if (!data[lang]) throw new Error(`${plugin}/i18n.json: no ${lang}; check it by hand`);
          if (data[lang][key] !== value) (data[lang][key] = value), (changed = true);
        }
      }
      return changed;
    });

  decl("paint", "types", "types/tool.json", (data) => {
    const options = data.defaults?.options;
    if (!Array.isArray(options)) throw new Error("paint types/tool.json: no options; check it by hand");
    const at = options.findIndex((one) => one.value === "picker");
    return at >= 0 && Boolean(options.splice(at, 1));
  });
  decl("paint", "items", "items/toolsettings.json", (data) => {
    const cases = data.layout?.[0]?.layout?.find((one) => one.key === "settings")?.cases;
    if (!cases) throw new Error("paint items/toolsettings.json: no settings by tool; check it by hand");
    return "picker" in cases && delete cases.picker;
  });
  decl("paint", "items", "items/edit.json", (data) => {
    const find = (nodes) => {
      for (const one of nodes || []) {
        if (one.control === "card" && one.key === "mod") return one;
        for (const sub of [one.layout, ...Object.values(one.cases || {}), ...Object.values(one.slots || {})]) {
          const got = find(sub);
          if (got) return got;
        }
      }
      return null;
    };
    const card = find(data.layout);
    if (!card?.options) throw new Error("paint items/edit.json: no card for each step; check it by hand");
    if (card.options.presets === true) return false;
    card.options.presets = true;
    return true;
  });
  decl("paint", "types", "types/modifier.json", (data) => {
    const f = data.fields;
    if (!f?.x || !f?.y || !f?.scale) throw new Error("paint types/modifier.json: no x, y, scale; check it by hand");
    let changed = false;
    for (const key of ["x", "y"]) {
      if ("min" in f[key] || "max" in f[key]) (delete f[key].min, delete f[key].max, (changed = true));
    }
    if (f.scale.min !== 0 || "max" in f.scale) (f.scale.min = 0, delete f.scale.max, (changed = true));
    const reach = (axis) => ({ type: "vector", label: `paint.prop.${axis}`, axes: ["min", "max"], step: 1, default: axis === "x" ? [-1024, 1024] : [-768, 768] });
    for (const [key, axis] of [["reachX", "x"], ["reachY", "y"]]) {
      if (JSON.stringify(f[key]) !== JSON.stringify(reach(axis))) (f[key] = reach(axis)), (changed = true);
    }
    return changed;
  });
  decl("paint", "items", "items/edit.json", (data) => {
    const find = (nodes) => {
      for (const one of nodes || []) {
        if (one.key === "mod-rows" && one.cases?.transform) return one.cases.transform;
        for (const sub of [one.layout, ...Object.values(one.cases || {}), ...Object.values(one.slots || {})]) {
          const got = find(sub);
          if (got) return got;
        }
      }
      return null;
    };
    const rows = find(data.layout);
    if (!rows) throw new Error("paint items/edit.json: no transform rows; check it by hand");
    const ranges = { x: { bind: "mod.reachX" }, y: { bind: "mod.reachY" }, scale: [0, 400] };
    let changed = false;
    for (const [key, range] of Object.entries(ranges)) {
      const row = rows.find((one) => one.key === key && one.control === "slider");
      if (!row?.options) throw new Error(`paint items/edit.json: no ${key} slider in the transform rows; check it by hand`);
      if (JSON.stringify(row.options.range) !== JSON.stringify(range)) (row.options.range = range), (changed = true);
    }
    return changed;
  });
  // The tool settings window: no row naming the tool (the tool window shows it); the brush size (the
  // eraser's too) on a slider, its track 1 to 100 (a number typed goes up to the 400 the size takes); the
  // brush type, kept in the tool window with the tool's other settings and shared with the canvas, which
  // paints with it (canvas.js in the overrides: round, pencil, airbrush, marker, calligraphy, spray).
  const BRUSH = {
    type: "enum",
    label: "paint.prop.brush",
    default: "round",
    options: ["round", "pencil", "airbrush", "marker", "calligraphy", "spray"].map((value) => ({ value, label: `paint.brush.${value}` })),
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  decl("paint", "items", "items/toolsettings.json", (data) => {
    const card = data.layout?.find((one) => one.key === "settings-card");
    const cases = card?.layout?.find((one) => one.key === "settings")?.cases;
    if (!cases?.brush || !cases?.eraser || !data.derived) throw new Error("paint items/toolsettings.json: no settings card; check it by hand");
    let changed = false;
    const at = card.layout.findIndex((one) => one.key === "tool-row");
    if (at >= 0) (card.layout.splice(at, 1), (changed = true));
    const slider = (key) => ({ control: "slider", key, row: true, options: { value: { bind: "size" }, step: 1, range: [1, 100] } });
    const want = {
      brush: [{ control: "props", key: "brush-type", options: { entries: ["brush"] } }, slider("brush-size"), { control: "props", key: "brush-props", options: { entries: ["color"] } }],
      eraser: [slider("eraser-size")],
    };
    for (const [tool, layout] of Object.entries(want)) if (!same(cases[tool], layout)) (cases[tool] = layout), (changed = true);
    const derived = { ...BRUSH, writable: true, from: { script: "paint.linked.brush" } };
    delete derived.default;
    if (!same(data.derived.brush, derived)) (data.derived.brush = derived), (changed = true);
    return changed;
  });
  decl("paint", "items", "items/tools.json", (data) => {
    if (!data.properties?.size) throw new Error("paint items/tools.json: no properties; check it by hand");
    if (same(data.properties.brush, BRUSH)) return false;
    data.properties.brush = BRUSH;
    return true;
  });
  decl("paint", "items", "items/canvas.json", (data) => {
    const find = (nodes) => {
      for (const one of nodes || []) {
        if (one.control === "paint.canvas") return one;
        for (const sub of [one.layout, ...Object.values(one.cases || {}), ...Object.values(one.slots || {})]) {
          const got = find(sub);
          if (got) return got;
        }
      }
      return null;
    };
    const surface = find(data.layout);
    if (!data.properties?.size || !surface?.options) throw new Error("paint items/canvas.json: no canvas; check it by hand");
    let changed = false;
    if (!same(data.properties.brush, BRUSH)) (data.properties.brush = BRUSH), (changed = true);
    if (!same(surface.options.brush, { bind: "brush" })) (surface.options.brush = { bind: "brush" }), (changed = true);
    return changed;
  });
  decl("paint", "controls", "controls/canvas.json", (data) => {
    if (!data.params?.size) throw new Error("paint controls/canvas.json: no params; check it by hand");
    let changed = false;
    if (!same(data.params.brush, { type: "string", bind: "read" })) (data.params.brush = { type: "string", bind: "read" }), (changed = true);
    if (data.sampleParams && data.sampleParams.brush !== "round") (data.sampleParams.brush = "round"), (changed = true);
    return changed;
  });
  decl("paint", "apps", "apps/canvas.json", (data) => {
    const links = data.layout?.links;
    if (!Array.isArray(links)) throw new Error("paint apps/canvas.json: no links; check it by hand");
    if (links.some((one) => one.to?.at === "+tools" && one.to?.key === "brush")) return false;
    const at = links.findIndex((one) => one.to?.at === "+tools" && one.to?.key === "size");
    links.splice(at + 1, 0, { to: { at: "+tools", key: "brush" }, from: { at: "self", key: "brush" }, share: true });
    return true;
  });
  words("paint", {
    en: {
      "paint.mod.create": "New empty canvas",
      "paint.prop.brush": "Brush type",
      "paint.brush.round": "Round",
      "paint.brush.pencil": "Pencil",
      "paint.brush.airbrush": "Airbrush",
      "paint.brush.marker": "Marker",
      "paint.brush.calligraphy": "Calligraphy",
      "paint.brush.spray": "Spray",
    },
    ja: {
      "paint.mod.create": "空のキャンバス作成",
      "paint.prop.brush": "ブラシの種類",
      "paint.brush.round": "丸ペン",
      "paint.brush.pencil": "鉛筆",
      "paint.brush.airbrush": "エアブラシ",
      "paint.brush.marker": "マーカー",
      "paint.brush.calligraphy": "カリグラフィ",
      "paint.brush.spray": "スプレー",
    },
  });
  words("core", {
    en: {
      "mu.tint.white": "White",
      "mu.tint.black": "Black",
      "mu.colorcard.eyedropper": "Eyedropper: press, then press anywhere on the screen to take the colour there",
      "mu.colorcard.eyedropperHint": "Click to take · Esc to cancel",
    },
    ja: {
      "mu.tint.white": "ホワイト",
      "mu.tint.black": "ブラック",
      "mu.colorcard.eyedropper": "スポイト：押してから画面のどこかを押すと、そこの色を取る",
      "mu.colorcard.eyedropperHint": "クリックで取得 · Escでやめる",
    },
  });
  if (snapChanged) fs.writeFileSync(snapPath, JSON.stringify(snap));

  // The shell's own words (static/js/i18n.js): the "enable" verb is said only by
  // that switch.
  const i18nJs = path.join(root, "static/js/i18n.js");
  const text = fs.readFileSync(i18nJs, "utf8");
  if (!text.includes('"mu.verb.enable":"有効"')) {
    if (!text.includes('"mu.verb.enable":"有効にする"')) throw new Error('i18n.js: did not find "mu.verb.enable" in Japanese; check it by hand');
    fs.writeFileSync(i18nJs, text.replace('"mu.verb.enable":"有効にする"', '"mu.verb.enable":"有効"'));
  }
}

// 2e. CSS for the fixes above
// - The colour card is never drawn narrower than its least width (2c). A card
//   in a property table is not a control of its own there, so the window
//   finds its least width from what will not give way, and this is that.
// - The colour card's circle is centred: once the sliders go under it, it
//   stood at the left edge ("safe": where there is less room than the
//   circle, it keeps to the left rather than being cut on both sides).
// - A primary on/off button that is off is an outline, not a filled pill.
// - The colour card's bar with the eyedropper at its right; the bar over a
//   checkerboard, so what alpha leaves clear shows; the alpha slider; and,
//   while the eyedropper waits, a crosshair over the whole page and the popup
//   by the pointer with the colour under it (hover hints hidden meanwhile).
const mullionCss = path.join(root, "static/css/mullion.css");
{
  const MARK = "/* slim: fixes */";
  const add = MARK +
    `.mu-colorcard:not(.is-shrunk){min-width:${COLORCARD_MIN.width}px}` +
    ".mu-colorcard-body{justify-content:safe center}" +
    ".mu-icon-button.is-primary.is-toggle:not(.is-active){background:transparent;color:var(--fg-muted);box-shadow:inset 0 0 0 1px var(--border)}" +
    ".mu-icon-button.is-primary.is-toggle:not(.is-active):hover:where(:not(:disabled)){background:var(--bg-hover);color:var(--fg);filter:none}" +
    ".mu-colorcard-samplerow{display:flex;align-items:center;gap:var(--space-1)}" +
    ".mu-colorcard-samplerow>.mu-colorcard-sample{flex:1 1 auto;min-width:0}" +
    ".mu-colorcard-samplerow>.mu-colorcard-dropper{flex:0 0 auto}" +
    ".mu-colorcard-sample:not(.is-default){background:linear-gradient(var(--colorcard-pick),var(--colorcard-pick)),repeating-conic-gradient(#d8d8d8 0 25%,#fff 0 50%) 0 0/10px 10px}" +
    ".mu-colorcard-slider.is-a{--slider-accent:var(--fg-muted)}" +
    ".mu-colorcard.is-shrunk .mu-colorcard-samplerow{display:none}" +
    "html.mu-eyedropping,html.mu-eyedropping *{cursor:crosshair!important}" +
    // Every element can be looked at by the eyedropper (some are left out of the pointer's way otherwise),
    // all but its own popup.
    "html.mu-eyedropping *{pointer-events:auto!important}" +
    "html.mu-eyedropping .mu-eyedropper-pop,html.mu-eyedropping .mu-eyedropper-pop *{pointer-events:none!important}" +
    // Hover hints would stand over what is being looked at.
    "html.mu-eyedropping .mu-hint-popup{display:none!important}" +
    ".mu-eyedropper-pop{position:fixed;z-index:2147483647;display:flex;align-items:center;gap:8px;padding:6px 10px 6px 6px;" +
    "border-radius:var(--radius,6px);background:var(--bg-elevated);color:var(--fg);border:1px solid var(--border-strong);" +
    "box-shadow:var(--shadow,0 4px 16px rgba(0,0,0,.35));font-family:var(--font-sans);font-size:12px;line-height:1.35;pointer-events:none;white-space:nowrap}" +
    ".mu-eyedropper-pop[hidden]{display:none}" +
    ".mu-eyedropper-swatch{flex:0 0 auto;width:36px;height:36px;border-radius:4px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--border-strong);" +
    "background:repeating-conic-gradient(#d8d8d8 0 25%,#fff 0 50%) 0 0/10px 10px}" +
    ".mu-eyedropper-fill{display:block;width:100%;height:100%}" +
    ".mu-eyedropper-text{display:flex;flex-direction:column}" +
    ".mu-eyedropper-code{font-family:var(--font-mono);font-weight:600;font-size:13px}" +
    ".mu-eyedropper-rgb{font-family:var(--font-mono);color:var(--fg-muted);font-size:11px;white-space:pre}" +
    ".mu-eyedropper-hint{color:var(--fg-muted);font-size:10px}\n";
  // Everything from the mark on is ours: replaced each run, so a change here reaches the file.
  const text = fs.readFileSync(mullionCss, "utf8");
  const at = text.indexOf(MARK);
  const base = at < 0 ? text.replace(/\n?$/, "\n") : text.slice(0, at);
  if (base + add !== text) fs.writeFileSync(mullionCss, base + add);
}

// 3. preload every module the start imports
const importRe = /(?:^|[;}\n])\s*(?:import|export)\s*(?:[\w*{}\s,$]+?\s*from\s*)?["']([^"']+)["']/g;
const modules = new Set();
const crawl = (file) => {
  file = path.normalize(file);
  if (modules.has(file) || !file.endsWith(".js")) return;
  modules.add(file);
  const text = fs.readFileSync(file, "utf8");
  for (const [, spec] of text.matchAll(importRe)) if (spec.startsWith(".")) crawl(path.join(path.dirname(file), spec));
};
crawl(path.join(site, bootSrc));
const snapshot = JSON.parse(fs.readFileSync(path.join(root, "static/standalone.json"), "utf8"));
for (const plugin of snapshot.plugins || []) {
  if (plugin.enabled === false) continue;
  for (const script of plugin.declarations?.scripts || []) crawl(path.join(root, "plugins", plugin.id, script));
}
const missing = [...modules].filter((f) => !fs.existsSync(f));
if (missing.length) throw new Error(`imported but not there: ${missing.join(", ")}`);
const START = "<!-- slim: preload -->";
const END = "<!-- /slim: preload -->";
const links = [...modules].map((f) => `<link rel="modulepreload" href="${path.relative(site, f).split(path.sep).join("/")}" />`).join("\n");
html = html.replace(new RegExp(`\\n?${START}[\\s\\S]*?${END}`), "");
html = html.replace("</head>", `${START}\n${links}\n${END}\n</head>`);
fs.writeFileSync(indexPath, html);

const after = walk(root).reduce((n, f) => n + fs.statSync(f).size, 0);
console.log(`${version}: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB, ${modules.size} modules preloaded`);

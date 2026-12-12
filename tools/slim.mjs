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
//     AviUtl's layer operations, first and second batches (the keys, colour
//     correction, blurs, edges, light, raster and ripple, and the subtract,
//     colour difference, shade and light-dark blends), in the layer edit
//     window (2h).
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
  // 2h. AviUtl's layer operations, first batch (paint scripts.js in the overrides does them): the transform
  // step gets the aspect ratio, the middle it turns about, flips across and down, and "clip by the layer
  // above" (cut to the shape of the layer drawn before it); the blends get add and luminance; a layer can be
  // hidden (a switch at the top of the layer edit window, "hidden" beside it in the layer list); and new
  // steps: monochrome, gradient, mosaic, clipping, diagonal clipping, mask, expand area, mirror, image loop,
  // and a shadow with its own offset, density, spread and colour.
  {
    // (Second batch: the colour keys, colour corrections, sharpening, edges, blurs, lights and distortions
    // below, and the blends subtract, colour difference, shadow and light-dark.)
    const KINDS = ["create", "image", "transform", "brightness", "contrast", "saturate", "hue", "tone", "extcolor", "colorrange", "monochrome", "gradient", "invert", "grayscale", "sepia", "chromakey", "colorkey", "lumakey", "blur", "edgeblur", "dirblur", "radialblur", "mosaic", "sharpen", "edges", "emboss", "colorshift", "noise", "glowlight", "diffuse", "glow", "light", "shadow", "border", "clip", "slant", "mask", "expand", "raster", "ripple", "mirror", "loop"];
    const BLENDS = [["source-over", "normal"], ["lighter", "add"], ["subtract", "subtract"], ["multiply", "multiply"], ["screen", "screen"], ["overlay", "overlay"], ["darken", "darken"], ["lighten", "lighten"], ["color-dodge", "dodge"], ["color-burn", "burn"], ["difference", "difference"], ["luminosity", "luminosity"], ["color-diff", "colorDiff"], ["linear-burn", "shade"], ["linear-light", "lightDark"]];
    const n = (label, more) => ({ type: "number", label: `paint.prop.${label}`, step: 1, ...more });
    const b = (label, value = false) => ({ type: "boolean", label: `paint.prop.${label}`, default: value });
    const c = (label, value) => ({ type: "color", label: `paint.prop.${label}`, default: value });
    const e = (label, head, values, value) => ({ type: "enum", label: `paint.prop.${label}`, default: value, options: values.map((one) => ({ value: one, label: `paint.${head}.${one}` })) });
    const FIELDS = {
      aspect: n("aspect", { min: -100, max: 100, default: 0 }),
      cx: n("cx", { default: 0 }),
      cy: n("cy", { default: 0 }),
      flipX: b("flipX"),
      flipY: b("flipY"),
      clip: b("clip"),
      dx: n("dx", { default: 4 }),
      dy: n("dy", { default: 4 }),
      density: n("density", { min: 0, max: 100, default: 60 }),
      spread: n("spread", { min: 0, default: 8 }),
      color: c("color", "#000000"),
      strength: n("strength", { min: 0, max: 100, default: 100 }),
      keepLuma: b("keepLuma", true),
      angle: n("angle", { min: -360, max: 360, default: 0 }),
      band: n("band", { min: 0, default: 100 }),
      form: e("form", "form", ["line", "circle"], "line"),
      colorA: c("colorA", "#ffffff"),
      colorB: c("colorB", "#000000"),
      span: n("span", { min: 0, default: 100 }),
      top: n("top", { min: 0, default: 0 }),
      bottom: n("bottom", { min: 0, default: 0 }),
      left: n("left", { min: 0, default: 0 }),
      right: n("right", { min: 0, default: 0 }),
      soft: n("soft", { min: 0, default: 0 }),
      figure: e("figure", "figure", ["circle", "rect", "triangle", "pentagon", "hexagon", "star"], "circle"),
      maskInvert: b("maskInvert"),
      edgeFill: b("edgeFill"),
      side: e("side", "side", ["top", "bottom", "left", "right"], "bottom"),
      decay: n("decay", { min: 0, max: 100, default: 0 }),
      gap: n("gap", { default: 0 }),
      nx: n("nx", { min: 1, max: 64, default: 2 }),
      ny: n("ny", { min: 1, max: 64, default: 2 }),
      keyHue: n("keyHue", { min: 0, max: 180, default: 24 }),
      keySat: n("keySat", { min: 0, max: 100, default: 50 }),
      despill: b("despill", true),
      keyRange: n("keyRange", { min: 0, max: 100, default: 10 }),
      level: n("level", { min: 0, max: 100, default: 50 }),
      keyMode: e("keyMode", "keyMode", ["dark", "light"], "dark"),
      bright: n("bright", { min: 0, default: 100 }),
      contrastPct: n("contrastPct", { min: 0, default: 100 }),
      hueTurn: n("hueTurn", { min: -360, max: 360, default: 0 }),
      luma: n("luma", { min: 0, default: 100 }),
      sat: n("sat", { min: 0, default: 100 }),
      saturateClip: b("saturateClip"),
      red: n("red", { min: -255, max: 255, default: 0 }),
      green: n("green", { min: -255, max: 255, default: 0 }),
      blue: n("blue", { min: -255, max: 255, default: 0 }),
      hueShift: n("hueShift", { min: -360, max: 360, default: 0 }),
      satShift: n("satShift", { min: -100, max: 100, default: 0 }),
      valShift: n("valShift", { min: -100, max: 100, default: 0 }),
      fromColor: c("fromColor", "#ff0000"),
      toColor: c("toColor", "#0000ff"),
      power: n("power", { min: 0, default: 100 }),
      range: n("range", { min: 0, default: 20 }),
      threshold: n("threshold", { min: 0, max: 100, default: 50 }),
      shift: n("shift", { min: 0, default: 5 }),
      pair: e("pair", "pair", ["rb", "rg", "gb"], "rb"),
      grain: n("grain", { min: 1, max: 256, default: 1 }),
      mono: b("mono"),
      target: e("target", "target", ["color", "alpha"], "color"),
      seed: n("seed", { min: 0, max: 99999, default: 0 }),
      keepSize: b("keepSize"),
      tint: b("tint"),
      glowShape: e("glowShape", "glowShape", ["soft", "cross", "star", "across", "down"], "soft"),
      wave: n("wave", { min: 0, max: 1000, default: 10 }),
      period: n("period", { min: 1, default: 40 }),
      phase: n("phase", { min: -360, max: 360, default: 0 }),
      vertical: b("vertical"),
    };
    decl("paint", "types", "types/modifier.json", (data) => {
      const f = data.fields;
      if (!f?.kind?.options || !f?.blend?.options) throw new Error("paint types/modifier.json: no kind or blend options; check it by hand");
      let changed = false;
      const kinds = KINDS.map((value) => ({ value, label: `paint.mod.${value}` }));
      if (!same(f.kind.options, kinds)) (f.kind.options = kinds), (changed = true);
      const blends = BLENDS.map(([value, label]) => ({ value, label: `paint.blend.${label}` }));
      if (!same(f.blend.options, blends)) (f.blend.options = blends), (changed = true);
      for (const [key, field] of Object.entries(FIELDS)) if (!same(f[key], field)) (f[key] = field), (changed = true);
      return changed;
    });
    decl("paint", "types", "types/layer.json", (data) => {
      if (!data.fields?.modifiers) throw new Error("paint types/layer.json: no modifiers; check it by hand");
      const hidden = { type: "boolean", label: "paint.layer.hidden", default: false };
      if (same(data.fields.hidden, hidden)) return false;
      data.fields.hidden = hidden;
      return true;
    });
    const row = (control, key, more = {}) => ({ control, key, row: true, options: { value: { bind: `mod.${key}` }, ...more } });
    const slider = (key, range) => row("slider", key, range ? { range } : {});
    const pickRow = (key) => row("select", key);
    const check = (key) => row("checkbox", key);
    const card = (key) => ({ control: "colorcard", key, options: { value: { bind: `mod.${key}` } } });
    const NEAR = [-500, 500];
    const SIDES = ["top", "bottom", "left", "right"].map((key) => slider(key, [0, 500]));
    const CASES = {
      shadow: [slider("dx", [-100, 100]), slider("dy", [-100, 100]), slider("density"), slider("spread", [0, 100]), card("color")],
      monochrome: [slider("strength"), check("keepLuma"), card("color")],
      gradient: [slider("strength"), pickRow("form"), slider("cx", NEAR), slider("cy", NEAR), slider("angle"), slider("band", [0, 1000]), pickRow("blend"), card("colorA"), card("colorB")],
      mosaic: [slider("span", [1, 200])],
      clip: SIDES,
      slant: [slider("cx", NEAR), slider("cy", NEAR), slider("angle"), slider("soft", [0, 200])],
      mask: [pickRow("figure"), slider("cx", NEAR), slider("cy", NEAR), slider("angle"), slider("span", [0, 2000]), slider("aspect"), slider("soft", [0, 200]), check("maskInvert")],
      expand: [...SIDES, check("edgeFill")],
      mirror: [pickRow("side"), slider("opacity"), slider("decay"), slider("gap", [-200, 200])],
      loop: [slider("nx"), slider("ny")],
      chromakey: [card("color"), slider("keyHue"), slider("keySat"), slider("soft", [0, 90]), check("despill")],
      colorkey: [card("color"), slider("keyRange"), slider("soft", [0, 100])],
      lumakey: [slider("level"), pickRow("keyMode"), slider("soft", [0, 100])],
      tone: [slider("bright", [0, 200]), slider("contrastPct", [0, 200]), slider("hueTurn", [-180, 180]), slider("luma", [0, 200]), slider("sat", [0, 200]), check("saturateClip")],
      extcolor: [slider("red"), slider("green"), slider("blue"), slider("hueShift", [-180, 180]), slider("satShift"), slider("valShift")],
      colorrange: [card("fromColor"), card("toColor"), slider("keyHue"), slider("keySat"), slider("soft", [0, 90])],
      sharpen: [slider("power", [0, 500]), slider("range", [0, 20])],
      edges: [slider("strength"), slider("threshold"), card("color")],
      emboss: [slider("range", [0, 50]), slider("power", [0, 500]), slider("angle", [-180, 180])],
      border: [slider("span", [0, 100]), slider("soft", [0, 100]), card("color")],
      edgeblur: [slider("range", [0, 100])],
      colorshift: [slider("shift", [0, 100]), slider("angle", [-180, 180]), slider("strength"), pickRow("pair")],
      noise: [slider("strength"), slider("grain", [1, 50]), pickRow("target"), check("mono"), slider("seed", [0, 1000])],
      dirblur: [slider("range", [0, 256]), slider("angle", [-180, 180]), check("keepSize")],
      radialblur: [slider("range"), slider("cx", NEAR), slider("cy", NEAR)],
      glowlight: [slider("power", [0, 500]), slider("range", [0, 200]), slider("threshold"), check("tint"), card("color")],
      diffuse: [slider("strength"), slider("range", [0, 200])],
      glow: [slider("power", [0, 500]), slider("range", [0, 128]), slider("threshold"), pickRow("glowShape"), check("tint"), card("color")],
      light: [slider("power", [0, 500]), slider("range", [1, 2000]), slider("cx", NEAR), slider("cy", NEAR), card("color")],
      raster: [slider("wave", [0, 200]), slider("period", [1, 500]), slider("phase", [-180, 180]), check("vertical")],
      ripple: [slider("wave", [0, 100]), slider("period", [1, 500]), slider("phase", [-180, 180]), slider("cx", NEAR), slider("cy", NEAR)],
    };
    const TRANSFORM_MORE = [slider("aspect"), slider("cx", NEAR), slider("cy", NEAR), check("flipX"), check("flipY"), check("clip")];
    decl("paint", "items", "items/edit.json", (data) => {
      const find = (nodes, test) => {
        for (const one of nodes || []) {
          if (test(one)) return one;
          for (const sub of [one.layout, ...Object.values(one.cases || {}), ...Object.values(one.slots || {})]) {
            const got = find(sub, test);
            if (got) return got;
          }
        }
        return null;
      };
      const rows = find(data.layout, (one) => one.key === "mod-rows" && one.cases?.transform);
      const held = find(data.layout, (one) => one.key === "held" && one.cases?.["paint.layer"]);
      if (!rows || !held || !data.derived) throw new Error("paint items/edit.json: no step rows or layer case; check it by hand");
      let changed = false;
      const transform = rows.cases.transform;
      const at = transform.findIndex((one) => one.key === "blend");
      if (at < 0) throw new Error("paint items/edit.json: no blend row in the transform; check it by hand");
      const want = [...transform.slice(0, at).filter((one) => !TRANSFORM_MORE.some((more) => more.key === one.key)), ...TRANSFORM_MORE, ...transform.slice(at).filter((one) => !TRANSFORM_MORE.some((more) => more.key === one.key))];
      if (!same(transform, want)) (rows.cases.transform = want), (changed = true);
      for (const [kind, layout] of Object.entries(CASES)) if (!same(rows.cases[kind], layout)) (rows.cases[kind] = layout), (changed = true);
      const visible = { type: "boolean", label: "paint.prop.visible", writable: true, from: { script: "paint.layer.visible" } };
      if (!same(data.derived.visible, visible)) (data.derived.visible = visible), (changed = true);
      const layerCase = held.cases["paint.layer"];
      const props = { control: "props", key: "layer-props", options: { entries: ["visible"] } };
      if (!same(layerCase[0], props)) (layerCase.splice(0, layerCase[0]?.key === "layer-props" ? 1 : 0, props), (changed = true));
      return changed;
    });
    words("paint", {
      en: {
        "paint.mod.monochrome": "Monochrome",
        "paint.mod.gradient": "Gradient",
        "paint.mod.mosaic": "Mosaic",
        "paint.mod.clip": "Clipping",
        "paint.mod.slant": "Diagonal clipping",
        "paint.mod.mask": "Mask",
        "paint.mod.expand": "Expand area",
        "paint.mod.mirror": "Mirror",
        "paint.mod.loop": "Image loop",
        "paint.blend.add": "Add",
        "paint.blend.luminosity": "Luminosity",
        "paint.prop.aspect": "Aspect ratio",
        "paint.prop.cx": "Centre X",
        "paint.prop.cy": "Centre Y",
        "paint.prop.flipX": "Flip left-right",
        "paint.prop.flipY": "Flip upside down",
        "paint.prop.clip": "Clip by the layer above",
        "paint.prop.dx": "X",
        "paint.prop.dy": "Y",
        "paint.prop.density": "Density (%)",
        "paint.prop.spread": "Spread",
        "paint.prop.strength": "Strength (%)",
        "paint.prop.keepLuma": "Keep the lightness",
        "paint.prop.angle": "Angle (°)",
        "paint.prop.band": "Width",
        "paint.prop.form": "Shape",
        "paint.form.line": "Line",
        "paint.form.circle": "Circle",
        "paint.prop.colorA": "Start colour",
        "paint.prop.colorB": "End colour",
        "paint.prop.span": "Size",
        "paint.prop.top": "Top",
        "paint.prop.bottom": "Bottom",
        "paint.prop.left": "Left",
        "paint.prop.right": "Right",
        "paint.prop.soft": "Blur",
        "paint.prop.figure": "Shape",
        "paint.figure.circle": "Circle",
        "paint.figure.rect": "Square",
        "paint.figure.triangle": "Triangle",
        "paint.figure.pentagon": "Pentagon",
        "paint.figure.hexagon": "Hexagon",
        "paint.figure.star": "Star",
        "paint.prop.maskInvert": "Invert the mask",
        "paint.prop.edgeFill": "Fill with the edge colours",
        "paint.prop.side": "Side",
        "paint.side.top": "Top",
        "paint.side.bottom": "Bottom",
        "paint.side.left": "Left",
        "paint.side.right": "Right",
        "paint.prop.decay": "Fade (%)",
        "paint.prop.gap": "Seam",
        "paint.prop.nx": "Across",
        "paint.prop.ny": "Down",
        "paint.prop.visible": "Shown",
        "paint.mod.tone": "Colour correction",
        "paint.mod.extcolor": "Extended colour settings",
        "paint.mod.colorrange": "Colour range conversion",
        "paint.mod.chromakey": "Chroma key",
        "paint.mod.colorkey": "Colour key",
        "paint.mod.lumakey": "Luminance key",
        "paint.mod.edgeblur": "Edge blur",
        "paint.mod.dirblur": "Directional blur",
        "paint.mod.radialblur": "Radial blur",
        "paint.mod.sharpen": "Sharpen",
        "paint.mod.edges": "Edge extraction",
        "paint.mod.emboss": "Emboss",
        "paint.mod.colorshift": "Colour shift",
        "paint.mod.noise": "Noise",
        "paint.mod.glowlight": "Luminescence",
        "paint.mod.diffuse": "Diffused light",
        "paint.mod.glow": "Glow",
        "paint.mod.light": "Light",
        "paint.mod.border": "Border",
        "paint.mod.raster": "Raster",
        "paint.mod.ripple": "Ripple",
        "paint.blend.subtract": "Subtract",
        "paint.blend.colorDiff": "Colour difference",
        "paint.blend.shade": "Shadow",
        "paint.blend.lightDark": "Light and dark",
        "paint.prop.keyHue": "Hue range (°)",
        "paint.prop.keySat": "Saturation range (%)",
        "paint.prop.despill": "Colour correction",
        "paint.prop.keyRange": "Colour range (%)",
        "paint.prop.level": "Base lightness (%)",
        "paint.prop.keyMode": "Clear",
        "paint.keyMode.dark": "Darker parts",
        "paint.keyMode.light": "Lighter parts",
        "paint.prop.bright": "Brightness (%)",
        "paint.prop.contrastPct": "Contrast (%)",
        "paint.prop.hueTurn": "Hue (°)",
        "paint.prop.luma": "Lightness (%)",
        "paint.prop.sat": "Saturation (%)",
        "paint.prop.saturateClip": "Saturate",
        "paint.prop.red": "Red",
        "paint.prop.green": "Green",
        "paint.prop.blue": "Blue",
        "paint.prop.hueShift": "Hue (°)",
        "paint.prop.satShift": "Saturation (%)",
        "paint.prop.valShift": "Value (%)",
        "paint.prop.fromColor": "Colour before",
        "paint.prop.toColor": "Colour after",
        "paint.prop.power": "Strength (%)",
        "paint.prop.range": "Range",
        "paint.prop.threshold": "Threshold (%)",
        "paint.prop.shift": "Shift",
        "paint.prop.pair": "Type",
        "paint.pair.rb": "Red and blue",
        "paint.pair.rg": "Red and green",
        "paint.pair.gb": "Green and blue",
        "paint.prop.grain": "Grain size",
        "paint.prop.mono": "Grey",
        "paint.prop.target": "On",
        "paint.target.color": "Colour",
        "paint.target.alpha": "Transparency",
        "paint.prop.seed": "Seed",
        "paint.prop.keepSize": "Keep the size",
        "paint.prop.tint": "Light in one colour",
        "paint.prop.glowShape": "Shape",
        "paint.glowShape.soft": "Soft",
        "paint.glowShape.cross": "Cross",
        "paint.glowShape.star": "Star",
        "paint.glowShape.across": "Across",
        "paint.glowShape.down": "Down",
        "paint.prop.wave": "Amplitude",
        "paint.prop.period": "Wavelength",
        "paint.prop.phase": "Phase (°)",
        "paint.prop.vertical": "Down the columns",
      },
      ja: {
        "paint.mod.monochrome": "単色化",
        "paint.mod.gradient": "グラデーション",
        "paint.mod.mosaic": "モザイク",
        "paint.mod.clip": "クリッピング",
        "paint.mod.slant": "斜めクリッピング",
        "paint.mod.mask": "マスク",
        "paint.mod.expand": "領域拡張",
        "paint.mod.mirror": "ミラー",
        "paint.mod.loop": "画像ループ",
        "paint.blend.add": "加算",
        "paint.blend.luminosity": "輝度",
        "paint.prop.aspect": "縦横比",
        "paint.prop.cx": "中心X",
        "paint.prop.cy": "中心Y",
        "paint.prop.flipX": "左右反転",
        "paint.prop.flipY": "上下反転",
        "paint.prop.clip": "上のレイヤでクリッピング",
        "paint.prop.dx": "X",
        "paint.prop.dy": "Y",
        "paint.prop.density": "濃さ (%)",
        "paint.prop.spread": "拡散",
        "paint.prop.strength": "強さ (%)",
        "paint.prop.keepLuma": "輝度を保持する",
        "paint.prop.angle": "角度 (°)",
        "paint.prop.band": "幅",
        "paint.prop.form": "形状",
        "paint.form.line": "線",
        "paint.form.circle": "円",
        "paint.prop.colorA": "開始色",
        "paint.prop.colorB": "終了色",
        "paint.prop.span": "サイズ",
        "paint.prop.top": "上",
        "paint.prop.bottom": "下",
        "paint.prop.left": "左",
        "paint.prop.right": "右",
        "paint.prop.soft": "ぼかし",
        "paint.prop.figure": "図形",
        "paint.figure.circle": "円",
        "paint.figure.rect": "四角形",
        "paint.figure.triangle": "三角形",
        "paint.figure.pentagon": "五角形",
        "paint.figure.hexagon": "六角形",
        "paint.figure.star": "星型",
        "paint.prop.maskInvert": "マスクの反転",
        "paint.prop.edgeFill": "端の色で塗りつぶす",
        "paint.prop.side": "向き",
        "paint.side.top": "上側",
        "paint.side.bottom": "下側",
        "paint.side.left": "左側",
        "paint.side.right": "右側",
        "paint.prop.decay": "減衰 (%)",
        "paint.prop.gap": "境目調整",
        "paint.prop.nx": "横回数",
        "paint.prop.ny": "縦回数",
        "paint.prop.visible": "表示する",
        "paint.mod.tone": "色調補正",
        "paint.mod.extcolor": "拡張色設定",
        "paint.mod.colorrange": "特定色域変換",
        "paint.mod.chromakey": "クロマキー",
        "paint.mod.colorkey": "カラーキー",
        "paint.mod.lumakey": "ルミナンスキー",
        "paint.mod.edgeblur": "境界ぼかし",
        "paint.mod.dirblur": "方向ブラー",
        "paint.mod.radialblur": "放射ブラー",
        "paint.mod.sharpen": "シャープ",
        "paint.mod.edges": "エッジ抽出",
        "paint.mod.emboss": "凸エッジ",
        "paint.mod.colorshift": "色ずれ",
        "paint.mod.noise": "ノイズ",
        "paint.mod.glowlight": "発光",
        "paint.mod.diffuse": "拡散光",
        "paint.mod.glow": "グロー",
        "paint.mod.light": "ライト",
        "paint.mod.border": "縁取り",
        "paint.mod.raster": "ラスター",
        "paint.mod.ripple": "波紋",
        "paint.blend.subtract": "減算",
        "paint.blend.colorDiff": "色差",
        "paint.blend.shade": "陰影",
        "paint.blend.lightDark": "明暗",
        "paint.prop.keyHue": "色相範囲 (°)",
        "paint.prop.keySat": "彩度範囲 (%)",
        "paint.prop.despill": "色彩補正",
        "paint.prop.keyRange": "色の範囲 (%)",
        "paint.prop.level": "基準輝度 (%)",
        "paint.prop.keyMode": "透過する部分",
        "paint.keyMode.dark": "暗い部分",
        "paint.keyMode.light": "明るい部分",
        "paint.prop.bright": "明るさ (%)",
        "paint.prop.contrastPct": "コントラスト (%)",
        "paint.prop.hueTurn": "色相 (°)",
        "paint.prop.luma": "輝度 (%)",
        "paint.prop.sat": "彩度 (%)",
        "paint.prop.saturateClip": "飽和する",
        "paint.prop.red": "R",
        "paint.prop.green": "G",
        "paint.prop.blue": "B",
        "paint.prop.hueShift": "色相 (°)",
        "paint.prop.satShift": "彩度 (%)",
        "paint.prop.valShift": "明度 (%)",
        "paint.prop.fromColor": "変換前の色",
        "paint.prop.toColor": "変換後の色",
        "paint.prop.power": "強さ (%)",
        "paint.prop.range": "範囲",
        "paint.prop.threshold": "しきい値 (%)",
        "paint.prop.shift": "ずれ幅",
        "paint.prop.pair": "種類",
        "paint.pair.rb": "赤と青",
        "paint.pair.rg": "赤と緑",
        "paint.pair.gb": "緑と青",
        "paint.prop.grain": "粒の大きさ",
        "paint.prop.mono": "単色",
        "paint.prop.target": "かける先",
        "paint.target.color": "色",
        "paint.target.alpha": "透明度",
        "paint.prop.seed": "シード",
        "paint.prop.keepSize": "サイズ固定",
        "paint.prop.tint": "光色を指定する",
        "paint.prop.glowShape": "形状",
        "paint.glowShape.soft": "通常",
        "paint.glowShape.cross": "十字",
        "paint.glowShape.star": "十字（斜めも）",
        "paint.glowShape.across": "横方向",
        "paint.glowShape.down": "縦方向",
        "paint.prop.wave": "振幅",
        "paint.prop.period": "周期",
        "paint.prop.phase": "位相 (°)",
        "paint.prop.vertical": "縦方向",
      },
    });
  }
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

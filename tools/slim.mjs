// Makes the version folder that index.html loads lighter for GitHub Pages.
//
// Run it after every new build is copied in (the build itself comes from the
// main Mullion repository and does not do this):
//
//   npm install --prefix tools     (once; installs esbuild)
//   node tools/slim.mjs
//
// What it does, all in place:
//  1. Minifies every .js and .css file and compacts every .json file under
//     v/<version>/ (comments and spaces only; the module layout stays the same,
//     so relative paths and import.meta.url keep working).
//  2. Makes theme-boot.js go straight to the in-page backend. On Pages there is
//     never a Mullion server, so the blocking request to /api/settings that it
//     made on every load only ever came back 404.
//  3. Makes the shell read the saved settings, and so the last window layout,
//     every time it starts (see 2b below).
//  3b. Fixes in the build itself, until the main repository has them (2c-2e):
//     the colour card's least width and centred circle, and the on/off look of
//     a card's primary switch (the paint layer edit window's "Enable").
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

// 1. minify (once: see the note at the top)
const slimMark = path.join(root, ".slim");
for (const file of fs.existsSync(slimMark) ? [] : files) {
  const ext = path.extname(file);
  const text = fs.readFileSync(file, "utf8");
  let out = null;
  if (ext === ".js") {
    out = esbuild.transformSync(text, { loader: "js", minify: true, target: "esnext", legalComments: "none", charset: "utf8" }).code;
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

// 2e. CSS for the two above
// - The colour card is never drawn narrower than its least width (2c). A card
//   in a property table is not a control of its own there, so the window
//   finds its least width from what will not give way, and this is that.
// - The colour card's circle is centred: once the sliders go under it, it
//   stood at the left edge ("safe": where there is less room than the
//   circle, it keeps to the left rather than being cut on both sides).
// - A primary on/off button that is off is an outline, not a filled pill.
const mullionCss = path.join(root, "static/css/mullion.css");
{
  const MARK = "/* slim: fixes */";
  const add = MARK +
    `.mu-colorcard:not(.is-shrunk){min-width:${COLORCARD_MIN.width}px}` +
    ".mu-colorcard-body{justify-content:safe center}" +
    ".mu-icon-button.is-primary.is-toggle:not(.is-active){background:transparent;color:var(--fg-muted);box-shadow:inset 0 0 0 1px var(--border)}" +
    ".mu-icon-button.is-primary.is-toggle:not(.is-active):hover:where(:not(:disabled)){background:var(--bg-hover);color:var(--fg);filter:none}\n";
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

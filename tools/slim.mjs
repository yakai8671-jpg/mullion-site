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

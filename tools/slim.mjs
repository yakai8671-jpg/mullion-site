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
//  3. Lists every script the start needs in index.html as
//     <link rel="modulepreload">, so the browser fetches them all at once
//     instead of discovering them one import (and one plugin) at a time.
// Running it again is safe: minified files stay the same, and the preload
// list between the two markers is replaced.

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

// 1. minify
for (const file of files) {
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

// 2. no /api/settings request on Pages
const themeBoot = path.join(root, "static/js/theme-boot.js");
{
  const text = fs.readFileSync(themeBoot, "utf8");
  const ask = /if\(\/\[\?&\]backend=standalone\(&\|\$\)\/\.test\(location\.search\)\)return (\w+)\(\);/;
  const m = ask.exec(text);
  if (m) fs.writeFileSync(themeBoot, text.replace(m[0], `return ${m[1]}();`));
  else if (!/XMLHttpRequest/.test(text)) {
    // already done
  } else throw new Error("theme-boot.js: did not find the ?backend=standalone test; check it by hand");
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

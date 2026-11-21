# abcjs, changed for Mullion

`abcjs-mullion.js` is [abcjs](https://github.com/paulrosen/abcjs) 6.4.4 (MIT, `LICENSE.md`) with Mullion's change
(`abcjs-6.4.4-mullion.patch`), bundled as an ES module. The score view of the ABC card (`../abcscore.js`) uses it.

## What the change is

abcjs made its SVG in the page's document and measured text with `getBBox`, which needs the SVG laid out on the
page. A Mullion plugin touches no page (tests/boundaries.mjs), so the change lets both be handed in:

```js
ABCJS.setEnvironment({ elementsIn, measure });
//   elementsIn   the document the SVG is made in (the shell's inert document, core.markup)
//   measure      (text, attr) -> { width, height }   (abcscore.js: an OffscreenCanvas's measureText)
```

- `src/write/environment.js` (new): the two, and `setEnvironment`, exported from `index.js`.
- `src/write/svg.js`: elements are made in `elementsIn`; `getTextSize` and `guessWidth` use `measure`.
- `src/write/draw/text.js`: a boxed text is sized by `getTextSize`, not `getBBox`.
- `src/write/draw/draw.js`: each group of the score says where it begins and ends (`data-top`, `data-bottom`),
  so the score can be cut into its lines without measuring the drawing.
- `src/api/abc_tunebook_svg.js`: the hidden box for a tune drawn nowhere is made in `elementsIn`.

Without `setEnvironment` abcjs behaves as before. Compared with the original on the three fixtures in
`tests/fixtures/yue2` (2026-11-19): the same lines and elements, notes at most 3.9 px apart on an 1100 px line.

## Building it again

```powershell
npm pack abcjs@6.4.4
tar xzf abcjs-6.4.4.tgz
cd package
git apply ..\abcjs-6.4.4-mullion.patch
npx esbuild@0.24.0 index.js --bundle --format=esm --minify --legal-comments=inline --outfile=abcjs-mullion.js
```

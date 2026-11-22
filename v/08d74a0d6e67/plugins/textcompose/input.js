/* compose.input -- the shell's text card, with variables in the text.
 *
 * It is the shell's text card with its features (find and replace, tidying, display options, line numbers,
 * ...; `features` is passed through); the variables are its marks (the shell's textmarks): what a variable
 * is in the text is a run of characters (see vars.js) that the textarea holds like any others, drawn by
 * the shell as a badge over them, whose handle carries it elsewhere in the text. The caret never stops
 * inside one, and Backspace / Delete next to one takes the whole of it. Here is only what they are:
 *
 *   - the text shown is the stored text with each run given its variable's name (`expand`);
 *   - what is typed is taken back (`reconcile`) into the text and the list of variables embedded in it,
 *     so a badge cut or copied is a variable removed or copied;
 *   - what copying takes is what the text comes to, and where the caret is (in the stored text) is told
 *     to lib.js for the catalog to put a variable at.
 *
 * Given by whoever places it: `embeds` (the variables in the text, in the order they stand; written back
 * when the list changes) and `sources` (what the connected items offer, from which a variable's name and
 * what the text comes to are made).
 */

import { HANDLE, expand, reconcile, runsOf, toCompactOffset } from "./vars.js";
import { coerceEmbeds, composed, labelFor, setCaret } from "./lib.js";

export default function createInput() {
  const labelOf = (desc) => labelFor(coerceEmbeds(desc.params.embeds), desc.params.sources);
  const itemOf = (desc) => (desc.property && desc.property.item) || desc.item || null;
  return {
    display: (desc) => expand(String(desc.value ?? ""), labelOf(desc)),
    store(display, desc) {
      const embeds = coerceEmbeds(desc.params.embeds);
      const { text, embeds: next } = reconcile(display, embeds, labelOf(desc));
      if (JSON.stringify(next) !== JSON.stringify(embeds) && desc.set) desc.set("embeds", next);
      return text;
    },
    // A badge from the run's first character to its last; its handle is the handle character in it.
    marks: (display) =>
      runsOf(display).map((run) => {
        const at = run.from + display.slice(run.from, run.to).indexOf(HANDLE);
        return { from: run.from, to: run.to, grip: [at, at + HANDLE.length], atom: [run.from, run.to] };
      }),
    copy: (desc) => composed(desc.value, desc.params.embeds, desc.params.sources),
    caret(desc, offset, display) {
      const item = itemOf(desc);
      if (item) setCaret(item.id, toCompactOffset(display, offset));
    },
  };
}

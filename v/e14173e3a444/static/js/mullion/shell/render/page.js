/* render's way to the browser page: `document`, `window` and the browser's screen
 * functions, read once from the globals at setup (index.js) and handed to the
 * rest of render through deps.js. This is the one file of the shell that names
 * them as globals (tests/boundaries.mjs); outside a browser -- the Node tests --
 * each is what the global is then: undefined, or what a test put there. Where
 * the page is, and the browser's other offers, are env's. */

export function pageOf(scope = globalThis) {
  return {
    document: scope.document,
    window: scope.window,
    requestAnimationFrame: scope.requestAnimationFrame ? (fn) => scope.requestAnimationFrame(fn) : undefined,
    cancelAnimationFrame: scope.cancelAnimationFrame ? (id) => scope.cancelAnimationFrame(id) : undefined,
    MutationObserver: scope.MutationObserver,
    ResizeObserver: scope.ResizeObserver,
    getComputedStyle: scope.getComputedStyle ? (el, pseudo) => scope.getComputedStyle(el, pseudo) : undefined,
    Element: scope.Element,
    HTMLVideoElement: scope.HTMLVideoElement,
    // CSS.escape for a value put in a selector.
    CSS: scope.CSS,
  };
}

/* env: what the browser offers besides the page's DOM -- where the page is
 * (location), its history entry, and the browser itself (navigator: the
 * clipboard). Modules that need these take them from here; only render takes
 * the DOM (page). Outside a browser (the Node tests) each is what the global is
 * then: undefined, or what a test put there before starting the shell. */
export function envOf(scope = globalThis) {
  return {
    location: scope.location,
    history: scope.history,
    navigator: scope.navigator,
  };
}

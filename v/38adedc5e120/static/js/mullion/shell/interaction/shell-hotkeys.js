// Which app's binding a key is, and the order app frames are asked in: the one the focus is in
// first, then the one worked in last. Keys come as plain facts ({ code, ctrlKey, altKey,
// shiftKey }), never the page's event.
export function createShellHotkeys({ hotkeyCombo, outerAppFrames, outerAppFrame, appFramesAround, appFramesIn, resolveHotkeyAddress, appDef }) {
  const order = (frames, { focusedId = null, lastFrameId = null } = {}) => {
    const focused = focusedId ? outerAppFrame(focusedId) : null;
    return [...frames].sort((a, b) => {
      const rank = (one) => (one === focused ? 0 : one.id === lastFrameId ? 1 : 2);
      return rank(a) - rank(b);
    });
  };
  return {
    orderAppFrames: order,
    // { combo, action, target } for the first app (in that order) that binds the key to an
    // action with something to point at; null when none does. `combo` is null for a key no
    // binding can name. Inside the app being worked in, the app nearest the focus is asked
    // first and the ones round it after; then the apps inside each app frame, in order.
    appHotkey(keys, where = {}) {
      const combo = hotkeyCombo(keys);
      if (!combo) return null;
      const around = where.focusedId ? appFramesAround(where.focusedId) : [];
      const asked = [];
      for (const outer of order(outerAppFrames(), where)) {
        if (around.length && around[around.length - 1] === outer) asked.push(...around);
        for (const one of appFramesIn(outer)) if (!asked.includes(one)) asked.push(one);
      }
      for (const frame of asked) {
        const def = appDef(frame.app);
        const binding = def && (def.hotkeys || []).find((one) => one.key === combo);
        if (!binding) continue;
        const target = resolveHotkeyAddress(frame, binding.at);
        if (!target) continue;
        return { combo, action: binding.action, target };
      }
      return null;
    },
  };
}

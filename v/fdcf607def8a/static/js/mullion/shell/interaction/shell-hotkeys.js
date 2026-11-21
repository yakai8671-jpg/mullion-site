// Which app's binding a key is, and the order app frames are asked in: the one the focus is in
// first, then the one worked in last. Keys come as plain facts ({ code, ctrlKey, altKey,
// shiftKey }), never the page's event.
export function createShellHotkeys({ hotkeyCombo, outerAppFrames, outerAppFrame, resolveHotkeyAddress, appDef }) {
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
    // binding can name.
    appHotkey(keys, where) {
      const combo = hotkeyCombo(keys);
      if (!combo) return null;
      for (const frame of order(outerAppFrames(), where)) {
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

// Convert domain changes into the drawing scope needed to present them.
// A value write retains its property identity for partial redraw. Other
// changes may affect arbitrary derived properties, so require full redraw.
//
// The screen hears every change it draws from here (render deps, 2026-11-15): besides values,
// items, ports, shares and sources, what apps, bays, hotkeys and the server say is turned into what is
// to be drawn again --
//   { scope: "property", itemId, key }  one property's readers
//   { scope: "all", origin }            every window's body
//   { scope: "items", origin }          the items again, the frames as they are
//   { scope: "look", origin }           the page's language, theme and skin, then the frames
//   { scope: "theme" }                  the profile's theme and skin, and the icons drawn in it
//   { scope: "sash", sash }             a bay showing another sash ({ frame, ahead, wasShut })
export function invalidationsFor(origin, change = {}) {
  if (origin === "values") return [{ scope: "property", itemId: change.itemId, key: change.key }];
  if (["items", "ports", "shares", "sources"].includes(origin)) return [{ scope: "all", origin }];
  if (origin === "apps") {
    const out = [];
    if (change.settings) out.push({ scope: "look", origin });
    if (change.redraw === "all") out.push({ scope: "all", origin });
    else if (change.redraw === "items") out.push({ scope: "items", origin });
    return out;
  }
  if (origin === "bays") {
    const out = [];
    if (change.sash) out.push({ scope: "sash", sash: change.sash });
    if (change.touched) out.push({ scope: "items", origin });
    return out;
  }
  if (origin === "hotkeys") return [{ scope: "items", origin }];
  // Another tab changed the shared profile (incoming): the language may have changed too.
  if (origin === "server") return change.incoming ? [{ scope: "theme" }, { scope: "look", origin }] : [{ scope: "theme" }];
  throw new Error(`unknown presentation change origin: ${origin}`);
}

// The one scope of a change from values, items, ports or sources.
export function invalidationFor(origin, change) {
  if (!["values", "items", "ports", "shares", "sources"].includes(origin)) throw new Error(`unknown presentation change origin: ${origin}`);
  return invalidationsFor(origin, change)[0];
}

export function observeInvalidations(listen, emit) {
  for (const origin of Object.keys(listen)) {
    listen[origin]((change) => {
      for (const one of invalidationsFor(origin, change)) emit("invalidate", one);
    });
  }
}

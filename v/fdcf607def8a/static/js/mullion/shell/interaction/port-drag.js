// What a port's grip carries and where it can be put down: the value as text for a drop outside
// the shell, the places on screen that take it and what each does there (asked of carry), and
// what a place that only takes a value (a list's add button) is handed. The guides, the drag
// and the drop are render's.
export function createPortDrag({ portSpec, kindAt, routeFor, readPort, portValue, samePort, writable, portLabel, carriedPort, offersFor }) {
  return {
    // null when the address leads nowhere; else { kind, value, text } (text: the value as text,
    // when it can be read as one).
    carriedValue(from) {
      const found = from && from.item && portSpec(from);
      if (!found) return null;
      const kind = kindAt(found);
      const route = routeFor(kind, ["text"]);
      const value = readPort(found, from);
      const text = route ? route.convert(value) : typeof value === "string" ? value : "";
      return { kind, value, text };
    },
    // What a port carried from `from` is: its kind, its value, the type it was declared as and
    // what it is called (for a place that keeps following it).
    carriedFacts(from) {
      const source = portSpec(from);
      return { kind: kindAt(source), value: portValue(from), sourceType: source && source.spec ? source.spec.type : "", label: portLabel(from) };
    },
    // For each address on screen (in `places`, by index), what it offers the carried port:
    // null for nothing, { refused: true } where it cannot be written, else { guides } -- each
    // guide's `run(held)` does what it says with the port held at the drop.
    portOffers(from, places) {
      const carried = carriedPort(from);
      return places.map((to) => {
        if (!to || !to.item || samePort(to, from)) return null;
        const guides = offersFor(carried, to);
        if (!guides.length) return null;
        if (!writable(portSpec(to))) return { refused: true };
        return { guides: guides.map((offer) => ({ ...offer, run: (held) => offer.run(carriedPort(held)) })) };
      });
    },
  };
}

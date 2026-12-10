// What a port's grip carries and where it can be put down: the value as text for a drop outside
// the shell, the places on screen that take it and what each does there (asked of carry), and
// what a place that only takes a value (a list's add button) is handed. The guides, the drag
// and the drop are render's.
export function createPortDrag({ portSpec, kindAt, routeFor, readPort, portValue, samePort, within, stepsOf, writable, portLabel, carriedPort, offersFor, canPutKind, putValue, keepFile }) {
  return {
    // A file carried in from outside the shell (dragged from the desktop), as `kind` ("image"): for each address
    // on screen, whether it takes one -- what a port's paste would be offered for a port of that kind. Only the
    // innermost of places one inside the other (an image list's picture, not the list around it).
    fileOffers(kind, places) {
      const takes = places.map((to) => Boolean(to && to.item) && canPutKind(to, kind));
      const depth = (to) => stepsOf(to.path).length;
      return takes.map((one, i) => one && !places.some((other, j) => takes[j] && within(other, places[i]) && depth(other) > depth(places[i])));
    },
    // The file's bytes (a data URL) kept by the server (backend/blobs.py) and its address put into `to`, as a
    // paste. Resolves to whether it was put there.
    async putFile(to, dataUrl, kind) {
      const address = await keepFile(dataUrl).catch(() => dataUrl);
      return putValue(to, address, kind);
    },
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
    // What goes only as what it holds (a variable as its value) is not offered inside a place that takes it as
    // itself: the Preview that takes the variable, not the variable's name row within it.
    portOffers(from, places) {
      const carried = carriedPort(from);
      const kind = kindAt(portSpec(from));
      const asItself = (to) => {
        const target = portSpec(to);
        if (!target) return false;
        const held = target.heldKinds ? target.heldKinds() : [];
        const ownKinds = target.accepts().filter((one) => !held.includes(one) || one === kindAt(target));
        return Boolean(routeFor(kind, ownKinds));
      };
      const answers = places.map((to) => {
        if (!to || !to.item || samePort(to, from)) return null;
        const guides = offersFor(carried, to);
        if (!guides.length) return null;
        if (!writable(portSpec(to))) return { refused: true };
        return { to, itself: asItself(to), guides: guides.map((offer) => ({ ...offer, run: (held) => offer.run(carriedPort(held)), ...(offer.make ? { make: (held) => offer.make(carriedPort(held)) } : {}) })) };
      });
      const whole = answers.filter((one) => one && one.itself);
      return answers.map((one) => {
        if (!one || !one.to) return one;
        const { to, itself, ...answer } = one;
        // Nor at a place that takes it only into what it holds, when a place inside it takes it as it is (a text
        // goes into a layer block's variable card's text, not over the card).
        const depth = stepsOf(to.path).length;
        const inside = !itself && whole.some((other) => within(other.to, to) && stepsOf(other.to.path).length !== depth);
        if (!inside) return answer;
        // What adds to a list (or to a layer's top) stands over its add button, not over the cards inside: it stays.
        const adding = (answer.guides || []).filter((one) => one.place === "add");
        return adding.length ? { ...answer, guides: adding } : null;
      });
    },
  };
}

// What a port (an address a card or a row stands for) says to the screen: its key, whether it is
// an entry of a list, whether it leads anywhere, can be written, what kind of value it holds,
// whether it follows a link, the steps of its path, its label and what ports says of it. Each is
// worked out when it is read, so asking for the key costs no more than the key.
export function createPortFacts({ portKey, portIsEntry, portSpec, writable, kindAt, linkOf, stepsOf, portLabel, portInfo }) {
  return {
    presentPort(address) {
      const spec = () => (address && address.item ? portSpec(address) : null);
      return {
        get key() { return address ? portKey(address) : ""; },
        get entry() { return Boolean(address) && portIsEntry(address); },
        get held() { return Boolean(spec()); },
        // An entry of a list, as ports found it (an element of a list value).
        get element() { const found = spec(); return Boolean(found && found.element); },
        get writable() { const found = spec(); return Boolean(found) && writable(found); },
        get kind() { const found = spec(); return found ? kindAt(found) : null; },
        get linked() { return Boolean(address && address.item) && Boolean(linkOf(address)); },
        get steps() { return address ? stepsOf(address.path) : []; },
        get label() { return address ? portLabel(address) : ""; },
        // ports' portInfo, or null where it cannot say (an address that leads nowhere).
        get info() {
          try {
            return address && address.item ? portInfo(address) : null;
          } catch {
            return null;
          }
        },
      };
    },
  };
}

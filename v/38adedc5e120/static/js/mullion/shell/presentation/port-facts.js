// What a port (an address a card or a row stands for) says to the screen: its key, whether it is
// an entry of a list, whether it leads anywhere, can be written, what kind of value it holds,
// whether it follows a link, the steps of its path, its label and what ports says of it. Each is
// worked out when it is read, so asking for the key costs no more than the key.
export function createPortFacts({ portKey, portIsEntry, portSpec, writable, kindAt, linkOf, stepsOf, portLabel, portInfo, types = {}, t = (key) => key }) {
  const named = (def) => (def && def.label ? t(def.label) : "");
  // What a value type is called; a type that holds whatever it is given (portKindOf) goes by what it holds
  // now: the type carried as that kind, or its own name while it holds nothing.
  const typeName = (type, kind) => {
    const def = types[type];
    if (def && !def.portKindOf) return named(def);
    const held = kind === "text" ? types.string : types[kind]?.port === kind ? types[kind] : Object.values(types).find((one) => one.port === kind);
    return (kind && named(held)) || named(def);
  };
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
        // What its card's header says (see syncCardHead): the name of the type of the value in it. "" for a
        // list and an entry of one, which are named their own way.
        get typeName() {
          const info = this.info;
          return !info || info.isList || this.entry || this.element ? "" : typeName(info.type, info.kind);
        },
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

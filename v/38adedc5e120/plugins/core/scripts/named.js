/* 名前付きバリュー (`named`): a name and one value of a kind, {name, kind, value}. A type built on it
 * (`"base": "named"`) says which kinds its value may be in `defaults.accepts` (port kinds: "text", "image",
 * "video", "audio", ...; none said: any). Its port takes those kinds as they are: a value dropped or linked
 * where one is wanted becomes one with an empty name (on a list's add button, a new entry).
 *
 * The hooks are methods (`this` is the type they are called on): a type built on this one shares them, and
 * each reads its own `accepts`. */

let core, describe, valueTypes;
const LIST_KINDS = ["list:text", "list:number", "list:picture"];
const copy = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));
const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function initialize(api) {
  core = api.core;
  describe = api.describe;
  valueTypes = api.valueTypes;
}

// The type that carries a kind (a value type whose `stash` or `port` it is).
export function shownAs(kind) {
  const types = Object.entries(valueTypes || {});
  const found = types.find(([, def]) => def.stash === kind) || types.find(([, def]) => def.port === kind);
  return found ? found[0] : kind === "number" || kind === "boolean" ? kind : null;
}
// A kind's value as a property spec: the type that carries it, or a list of those.
export function specOfKind(kind) {
  if (typeof kind === "string" && kind.startsWith("list:")) {
    const each = kind === "list:picture" ? "picture" : shownAs(kind.slice(5));
    return each ? { type: "list", each: { type: each } } : null;
  }
  const type = shownAs(kind);
  return type ? { type } : null;
}
export function kindLabel(kind) {
  const t = core?.t || ((key) => key);
  if (typeof kind === "string" && kind.startsWith("list:")) return t("mu.named.listOf", { type: kindLabel(kind === "list:picture" ? "image" : kind.slice(5)) });
  const type = shownAs(kind);
  const def = type ? valueTypes[type] : null;
  return def && def.label ? t(def.label) : kind || "";
}
// Every kind a value may be of, where a type accepts any.
export function kindsHeld(except = []) {
  return [
    ...new Set([
      "number",
      "boolean",
      ...LIST_KINDS,
      ...Object.entries(valueTypes || {})
        .filter(([id, def]) => id !== "named" && !(def.ancestors || []).includes("named"))
        .flatMap(([, def]) => [def.stash, def.port])
        .filter((one) => typeof one === "string" && !one.startsWith("list:named") && !except.includes(one)),
    ]),
  ];
}

// The kinds a type built on this one takes (its `defaults.accepts`), or null for any.
function acceptsOf(def) {
  const accepts = def && def.defaults && def.defaults.accepts;
  return Array.isArray(accepts) && accepts.length ? accepts : null;
}
// One with no name given the type's default name and the first number not taken in the list.
export function withDefaultNames(def, list) {
  const key = def && def.defaults && def.defaults.defaultName;
  if (typeof key !== "string" || !key) return list;
  const base = core?.t ? core.t(key) : key;
  const taken = new Set(list.map((one) => one && one.name).filter(Boolean));
  let n = 0;
  return list.map((one) => {
    if (!one || one.name) return one;
    let name;
    do name = `${base} ${(n += 1)}`;
    while (taken.has(name));
    taken.add(name);
    return { ...one, name };
  });
}

// Its own kinds: the type's port, and the ports of what it is built on (a value of those is carried whole).
const ownKinds = (def) => new Set([def?.port, "named"].filter(Boolean));

// Drawn where it is (the card it stands in names it, and renames it from its header): its value alone, as it is
// -- a text to type in, a picture or a video on a stage, a sound in the player -- in no card of its own. A value
// of its kind is put in by dropping or pasting it on that card (its port takes the kinds it accepts).
function namedNodes({ api, value, set, prefix }) {
  const { NODES, t } = core;
  const entry = isRecord(value) ? value : { name: "", kind: "", value: null };
  const held = entry.value;
  const empty = t("mu.named.dropHere", { type: kindLabel(entry.kind) });
  if (entry.kind === "text") {
    return [
      NODES.control(`${prefix}-text`, {
        control: "texteditor",
        bare: true,
        desc: describe(
          { type: "string", readonly: !set, read: () => (typeof held === "string" ? held : ""), write: (_api, next) => set && set({ ...entry, value: String(next ?? "") }) },
          { api, key: `${prefix}-text`, label: entry.name || kindLabel(entry.kind) }
        ),
      }),
    ];
  }
  if (entry.kind === "image" || entry.kind === "video") {
    return [NODES.control(`${prefix}-stage`, { control: "imagestage", images: typeof held === "string" && held ? [held] : [], showSize: false, fill: true, empty })];
  }
  if (entry.kind === "audio") {
    return [NODES.control(`${prefix}-sound`, { control: "mediaelement", kind: "audio", value: typeof held === "string" ? held : "", alt: entry.name || "", empty })];
  }
  // A kind whose value has fields (a profile: a text and a sound): each field edited in a card of its own kind,
  // named by the field (a text in the text card, a sound in the sound card with its own upload).
  const typeId = shownAs(entry.kind);
  const fields = typeId && valueTypes[typeId] && valueTypes[typeId].fields;
  if (fields) {
    const record = isRecord(held) ? held : {};
    // As rows of the value's fields: each field's card, named outside it by the field (a profile's
    // プロフィール and 声), as a property's card is.
    const rows = Object.entries(fields)
      .filter(([, spec]) => spec && spec.type && valueTypes[spec.type])
      .map(([field, spec]) =>
        describe(
          { ...spec, ...(spec.type === "string" ? { control: "texteditor" } : {}), readonly: !set, read: () => record[field], write: (_api, next) => set && set({ ...entry, value: { ...record, [field]: next } }) },
          { api, key: `${prefix}-${field}`, label: spec.label ? t(spec.label) : field }
        )
      );
    return [NODES.props(`${prefix}-fields`, rows)];
  }
  // Any other kind: shown as Preview shows it.
  return core.kindNodes({ kind: entry.kind, value: held, set: set ? (next) => set({ ...entry, value: copy(next) }) : null, api, prefix: `${prefix}-value`, label: kindLabel(entry.kind), compact: true }) || [];
}

// The controls that draw it: a type built on `named` declares them as its preview (`preview.control` shows it,
// `preview.edit` writes it), so what draws a named value is a control with a name like any other.
// Two controls, as a control is one that writes the value or one that shows it: the one that shows it draws the
// value alone and takes nothing in, the one that writes it (the type's `preview.edit`) draws it to be edited.
export const nodes = {
  namedvalue: () => (desc) => namedNodes({ api: desc.api, value: desc.property.get(), set: null, prefix: desc.key }),
  namededitor: () => (desc) => namedNodes({ api: desc.api, value: desc.property.get(), set: (next) => desc.property.set(next), prefix: desc.key }),
};

export const types = {
  named: {
    defaultValue(params) {
      // A property's own `default`, as every other type takes it.
      if (params && params.default !== undefined) return this.coerce(params.default);
      const accepts = acceptsOf(this);
      return { name: "", kind: accepts ? accepts[0] : "", value: null };
    },
    coerce(value) {
      const one = isRecord(value) ? value : {};
      const accepts = acceptsOf(this);
      const given = typeof one.kind === "string" ? one.kind : "";
      const kind = accepts && !accepts.includes(given) ? accepts[0] : given;
      return {
        name: typeof one.name === "string" ? one.name : "",
        kind,
        value: kind === given ? (one.value === undefined ? null : one.value) : null,
      };
    },
    // A list of them: each as the type keeps it, and -- where the type says a default name
    // (`defaults.defaultName`, a translation key) -- one with no name is given that name and the first number not
    // taken ("Reference 1", "Reference 2", ...).
    coerceList(value) {
      const list = (Array.isArray(value) ? value : []).map((one) => this.coerce(one));
      return withDefaultNames(this, list);
    },
    format(value) {
      return (value && (value.name || (typeof value.value === "string" ? value.value : kindLabel(value.kind)))) || "—";
    },
    // Its value is of its kind: a port into the field is of that kind's type.
    fieldSpec(entry, field) {
      return field === "value" && entry && entry.kind ? specOfKind(entry.kind) : null;
    },
    // Carried as itself where one is taken, else as what it holds.
    portUnwrap(entry) {
      return entry && typeof entry.kind === "string" && entry.kind ? { kind: entry.kind, value: entry.value } : null;
    },
    // One of its own kind is it now; a value of a kind it takes is a new one with no name yet, or the value of one of
    // that kind.
    portWrite(value, kind, entry) {
      if (ownKinds(this).has(kind)) return value;
      const accepts = acceptsOf(this);
      if (accepts && !accepts.includes(kind)) return entry || value;
      const held = value === undefined ? null : copy(value);
      // The kind an entry has stays: only a value of that kind goes into it.
      if (entry && isRecord(entry)) return entry.kind === kind ? { ...entry, value: held } : entry;
      return { name: "", kind, value: held };
    },
    fromWords(text) {
      const accepts = acceptsOf(this);
      return !accepts || accepts.includes("text") ? { name: "", kind: "text", value: String(text ?? "") } : null;
    },
    // One to a kind, for a list's add button: none yet of that kind.
    offers() {
      return (acceptsOf(this) || kindsHeld()).map((kind) => ({ id: `kind:${kind}`, name: kindLabel(kind), value: { name: "", kind, value: null } }));
    },
  },
};

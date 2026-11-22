/* Character Editor declarative scripts */
import { actionId, characterOf, coerceActions as characterActions, isDirty, isEmpty } from "./editor.js";
import { YIELDS, coerceAction, coerceCharacter, coerceReference, findCharacter, newUid } from "./model.js";
import {
  coerceMedia,
  hasMedia,
  isVideoMedia,
  portKindOf as mediaPortKindOf,
  portRead as mediaPortRead,
  portWrite as mediaPortWrite,
  shownOf,
} from "./media.js";

const TYPE = "character";
const MEDIA = "character.media";
const ACTION = "character.action";
const ACTIONS = "character.actions";

const firstPicture = (c) => c?.references?.find((one) => one.kind === "image" && one.data)?.data || "";

function summaryOf(c, t = core.t || ((k) => k)) {
  return {
    name: c?.name || t("character.value.unnamed"),
    detail: [
      t("character.references.count", { n: c?.references?.length || 0 }),
      t("character.value.actionCount", { n: c?.actions?.length || 0 }),
    ]
      .filter(Boolean)
      .join(" · "),
    thumb: firstPicture(c),
  };
}

let core;
export function initialize(api) {
  core = api.core;
  // So a character can be dropped where words or pictures are wanted: on a text prompt it is the sentence a
  // run would get, on a list of pictures its sheet.
  try {
    const conv = core.registerPortConversion;
    if (conv) {
      conv(TYPE, "text", (value) => YIELDS["value.prompt_single"](value));
      conv(TYPE, "list:picture", (value) =>
        coerceCharacter(value)
          .references.filter((one) => one.kind === "image" && one.data)
          .map((one, i) => ({ id: String(i), src: one.data }))
      );
    }
  } catch {
    // Ignore in environments where already registered
  }
}

export const types = {
  "character.reference": {
    defaultValue: () => coerceReference({}),
    coerce: coerceReference,
    // Each with an id of its own, as the character reads them (the editor's list repeats them by it).
    coerceList: (val) => coerceCharacter({ references: Array.isArray(val) ? val : [] }).references,
    format: (value) => coerceReference(value).name || "—",
    // A picture or video reference is edited with the media card: its `data` is the media.
    methods: { mediaEditor: (p) => mediaEditorOf(p, (one) => ({ kind: one.kind === "text" ? "image" : one.kind, media: one.data }), (one, media) => ({ ...one, kind: media.media ? media.kind : one.kind, data: media.media })) },
  },
  // An action as the editor holds it: with an id that stays with it when the list is reordered (a character's
  // own actions are named by their names). Carried as an action.
  "character.move": {
    defaultValue: () => ({ id: actionId(), ...coerceAction({}) }),
    coerce: (value) => characterActions([value])[0],
    coerceList: (value) => characterActions(value),
    format: (value) => coerceAction(value).name || "—",
    portText: (value) => coerceAction(value).name || "",
    portRead: (value) => coerceAction(value),
    portWrite: (value, _kind, entry) => ({ id: entry?.id || actionId(), ...coerceAction(value) }),
    methods: { mediaEditor: (p) => mediaEditorOf(p, (one) => ({ kind: one.kind, media: one.media }), (one, media) => ({ ...one, kind: media.kind, media: media.media })) },
  },
  "character.action": {
    defaultValue: () => coerceAction({}),
    coerce: coerceAction,
    coerceList: (value) => (Array.isArray(value) ? value.map(coerceAction) : []),
    format: (value) => coerceAction(value).name || "—",
    portText: (value) => coerceAction(value).name || "",
  },
  character: {
    defaultValue: (p) => coerceCharacter(p?.default),
    coerce: (value) => coerceCharacter(value),
    format: (value) => {
      const t = core.t || ((k) => k);
      return coerceCharacter(value).name || t("character.value.unnamed");
    },
    yields: YIELDS,
    supplies: {
      "prompt.sentence": (value) => {
        const c = coerceCharacter(value);
        const t = core.t || ((k, vars) => `${vars?.name || ""}`);
        const who = c.name || t("character.value.unnamed");
        const own = YIELDS["value.prompt_single"](c);
        return own
          ? [
              {
                name: t("character.supply.description", { name: who }),
                value: { name: t("character.supply.description", { name: who }), text: own },
                tags: [who],
              },
            ]
          : [];
      },
      image: (value) => {
        const c = coerceCharacter(value);
        const t = core.t || ((k, vars) => `${vars?.name || ""}`);
        const who = c.name || t("character.value.unnamed");
        return [
          ...c.references
            .filter((one) => one.kind === "image" && one.data)
            .map((one, i) => ({ name: `${who}: ${one.name || i + 1}`, value: one.data })),
        ];
      },
    },
    methods: {
      summary: (p) => summaryOf(coerceCharacter(p.get())),
      character: (p) => coerceCharacter(p.get()),
      src: (p) => firstPicture(coerceCharacter(p.get())),
    },
  },
  "character.media": {
    portKindOf: (value) => mediaPortKindOf(value),
    portRead: (value) => mediaPortRead(value),
    portWrite: (value, held) => mediaPortWrite(value, held),
    defaultValue: () => coerceMedia({}),
    coerce: (value) => coerceMedia(value),
    coerceList: (value) => (Array.isArray(value) ? value.map(coerceMedia) : []),
    format: (value) => {
      const one = coerceMedia(value);
      const t = core.t || ((k) => k);
      return one.kind ? `${t(`character.value.media.${one.kind}` || one.kind)}` : t("character.value.noMedia");
    },
    methods: {
      mediaEditor: (p) => mediaEditorFor(p),
      hasMedia: (p) => hasMedia(coerceMedia(p.get())),
      isVideo: (p) => isVideoMedia(coerceMedia(p.get())),
      shown: (p) => shownOf(coerceMedia(p.get()), { store: core.store }),
    },
  },
};

// The media card's editor over a media value (`p`: get/set).
function mediaEditorFor(p) {
  return ({
        view(allowCharacter) {
          const one = coerceMedia(p.get());
          const showing = shownOf(one);
          const actions = one.kind === "character" && one.character ? one.character.actions : [];
          const t = core.t || (key => key);
          const options = [{ value: "", label: t("character.value.ownAction", { name: actions[0] ? actions[0].name || t("character.value.actionN", { n: 1 }) : "" }) }, ...actions.map((a, index) => ({ value: a.name, label: a.name || t("character.value.actionN", { n: index + 1 }) }))];
          return { filled: hasMedia(one), ...showing, empty: t(allowCharacter ? "character.value.noMediaOrCharacter" : "character.value.noMedia"), actions: actions.length ? options : [], selected: actions.some(a => a.name === one.action) ? one.action : "", actionLabel: t("character.field.action"), upload: t("character.action.uploadMedia"), uploadTitle: t("character.action.uploadMediaTitle"), remove: t("character.action.removeMedia"), characterTitle: t("character.action.pick"), presetTitle: t("mu.action.presets", { type: t("character.value.media.image") }) };
        },
        clear: () => p.set(coerceMedia({})),
        setFile: (media) => p.set(coerceMedia({ media })),
        setAction: (action) => p.set({ ...coerceMedia(p.get()), action }),
        picker(kind) {
          if (kind === "character") return { label: core.t("character.vtype.character"), spec: { type: "character", read: () => coerceMedia(p.get()).character || coerceCharacter({}), write: (_api, value) => p.set({ kind: "character", media: "", character: coerceCharacter(value), action: "" }) } };
          return { label: core.t("character.value.media.image"), spec: { type: "image", read: () => { const one = coerceMedia(p.get()); return one.kind === "image" ? one.media : ""; }, write: (_api, value) => p.set({ kind: "image", media: String(value || ""), character: null, action: "" }) } };
        },
      });
}

// The same over a record that keeps its media in fields of its own (a reference, an action): read out as a media
// value and written back into the record.
function mediaEditorOf(p, read, write) {
  return mediaEditorFor({
    get: () => read(p.get() || {}),
    set: (media) => p.set(write(p.get() || {}, coerceMedia(media))),
  });
}

// The screens: each the body of an item.
export const screens = {
  // The preview window: the references or the actions of the character, one gallery at a time.
  "character.preview": (fw) => {
    const { NODES, t } = fw.core;
    return {
      body(s) {
        const p = s.props;
        const itemId = s.item.id;
        const mode = p.mode === "actions" ? "actions" : "references";
        const view = fw.describe(
          {
            type: "enum",
            control: "segments",
            labels: "all",
            options: () => [
              { value: "references", label: t("character.references.title"), icon: "bookmark" },
              { value: "actions", label: t("character.section.actions"), icon: "play-btn" },
            ],
            read: () => (s.read("mode") === "actions" ? "actions" : "references"),
            write: (_api, value) => {
              if (value === "references" || value === "actions") s.set("mode", value);
            },
          },
          { api: s.api, key: `${itemId}-preview-mode`, label: t("character.item.preview") }
        );
        const character = coerceCharacter(p.character);
        const entries = mode === "actions" ? character.actions : character.references;
        const cards = entries.map((entry, index) => {
          const title = entry.name || t(mode === "actions" ? "character.value.actionN" : "character.references.itemN", { n: index + 1 });
          const value = mode === "actions" ? entry.media : entry.data;
          const empty = entry.kind === "text" ? t("character.preview.noContent") : t("character.preview.noMedia");
          return NODES.card(`entry-${entry.id || index}`, title, [NODES.control("content", { control: "mediaelement", kind: entry.kind, value: value || "", alt: entry.name || "", empty })], []);
        });
        return [
          NODES.card(
            "character-preview",
            "",
            [NODES.control(mode, { control: "nodegrid", nodes: cards, empty: t(mode === "actions" ? "character.preview.noActions" : "character.preview.noReferences"), grow: true })],
            [],
            { port: { item: itemId, key: "character" }, bar: [NODES.control("view", { desc: view })] }
          ),
        ];
      },
    };
  },
};

// ---- what it does ------------------------------------------------------------------------------
const OWN = ["uid", "name", "references", "actions"];
export const actions = {
  // The editor's two lists: `of` says which ("references" or "actions"), so a new entry has that list's shape.
  "character.list.add": {
    run: ({ list, of }) => ({ list: [...(list || []), freshEntry(of)] }),
  },
  "character.list.remove": {
    run: ({ list, id }) => ({ list: (list || []).filter((one) => one && one.id !== id) }),
  },
  // The entry at the top: an action there is the character's own.
  "character.list.top": {
    run: ({ list, id }) => {
      const all = list || [];
      return { list: [...all.filter((one) => one && one.id === id), ...all.filter((one) => one && one.id !== id)] };
    },
  },
  // An entry dropped on the add button: one of the list's own kind, kept as it is under an id of its own.
  "character.list.put": {
    run: ({ list, of, value }) => ({ list: [...(list || []), { ...freshEntry(of, value), id: actionId() }] }),
  },
  // The character the editor holds, kept in the library: under a name (asked for when it has none), as the
  // same character, or -- as new -- as another.
  "character.save": {
    async run({ uid, name, references, actions: moves, asNew }, { api, prompt, status }) {
      const held = characterOf({ uid, name, references, actions: moves });
      let named = held.name.trim();
      if (!named) {
        named = String((await prompt("character.prompt.name", {}, { title: "character.action.save" })) || "").trim();
        if (!named) return {};
      }
      const draft = { ...held, name: named };
      const kept = asNew || !draft.uid ? newUid() : draft.uid;
      const existing = asNew ? null : findCharacter(api, kept);
      try {
        await api.store.save({ id: existing ? existing.id : null, type: TYPE, name: named, value: { ...draft, name: named, uid: kept } });
        status("character.status.saved", { name: named });
        return { uid: kept, name: named };
      } catch (error) {
        status("character.status.failed", { error: error.message || String(error) });
        return { name: named };
      }
    },
  },
  // Another character in its place -- loaded, or a new one. Changes nobody kept are asked about before they are
  // thrown away.
  "character.replace": {
    async run({ uid, name, references, actions: moves, value, title }, { api, confirm }) {
      const held = characterOf({ uid, name, references, actions: moves });
      if (isDirty(api, held).dirty && !isEmpty(held)) {
        const ok = await confirm("character.prompt.discard", {}, { title: title || "" });
        if (!ok) return {};
      }
      const c = coerceCharacter(value);
      return { uid: c.uid, name: c.name, references: c.references.map((one) => ({ ...one })), actions: c.actions.map((one) => ({ id: actionId(), ...one })) };
    },
  },
};

function freshEntry(of, value = {}) {
  return of === "references" ? { ...coerceReference(value), id: actionId() } : { id: actionId(), ...coerceAction(value) };
}

// The character the editor holds is read from, and written back to, its own properties: so it can be
// edited, carried and loaded where it is shown. Typing is not saving: a character every app refers to
// changes when it is saved.
export const derived = {
  // Whether the character held was kept before (it can then be kept as another), and whether there is anything
  // to throw away for a new one: what the editor's tools show by.
  editorSaved: (api, item) => Boolean(isDirty(api, characterOf(item ? item.props : {})).saved),
  editorFilled: (_api, item) => !isEmpty(characterOf(item ? item.props : {})),
  editorCharacter: {
    read: (_api, item) => {
      const props = item ? item.props : {};
      return coerceCharacter({
        uid: props.uid,
        name: props.name,
        references: props.references,
        description: props.description,
        outfits: props.outfits,
        sheet: props.sheet,
        actions: characterActions(props.actions).map(({ id: _id, ...rest }) => rest),
      });
    },
    write: (_api, value, item) => {
      if (!item) return;
      const c = coerceCharacter(value);
      item.props.uid = c.uid;
      item.props.name = c.name;
      item.props.references = c.references.map((one) => ({ ...one }));
      item.props.actions = c.actions.map((one) => ({ id: actionId(), ...one }));
    },
  },
};

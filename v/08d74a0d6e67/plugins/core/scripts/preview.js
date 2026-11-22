/* Preview (type id `preview`) -- whatever is carried to it, shown the way its
 * kind is shown (moved from shell/builtins/preview.js).
 *
 * A window of its own for looking at something another window makes. It holds
 * one value and the kind it came as ({kind, value}, a `portvalue`), and takes
 * any kind -- by the grip, pasted once or linked so that it follows. A picture
 * or a video in an image card, a list of pictures as that card's grid, a voice
 * in an audio card, a file by its path, and anything else as the text it reads
 * as. Its card is a port in its own right.
 *
 * Also here: `kindNodes`, the nodes that show a value by its kind, handed to the
 * shell (setKindNodes) for the plugins that show one (core.kindNodes), and the
 * conversions between pictures, lists of pictures and paths to files.
 *
 * A value type that carries a kind may draw it itself, with `portNodes`
 * ({api, item, ctx, port, value, set, clear, openChild} -> nodes).
 */

let CORE = null;
let describe = null;
export function initialize({ core, describe: describeFn }) {
  CORE = core;
  describe = describeFn;
  // One picture is a list of one, and a list read as one picture is its first.
  core.registerPortConversion("image", "list:picture", (src) => (typeof src === "string" && src ? [{ id: "0", src }] : []));
  core.registerPortConversion("list:picture", "image", (list) => (core.coerceImageList(list)[0] || {}).src || "");
  // A path to a file is a way to it: the address the server hands the file out at.
  for (const media of ["image", "video", "audio"]) core.registerPortConversion("filepath", media, (path) => servedAt(path, media));
  core.registerPortConversion("filepath", "list:picture", (path) => {
    const src = servedAt(path, "image");
    return src ? [{ id: "0", src }] : [];
  });
  core.setKindNodes(kindNodes);
}

// What a file is, read off its name; a path to something else (a folder, a text) is no picture, video or voice.
const servedAt = (path, media) => {
  const name = typeof path === "string" ? path.trim() : "";
  return name && CORE.mediaOfName(name).media === media ? CORE.diskAddress(name) : "";
};

// What a kind is called, when nothing that holds it gives a name of its own: the name
// of the type that carries it -- a list by its element's ("… list") -- else the kind itself.
function kindLabel(kind) {
  const { t } = CORE;
  if (kind === "text") return t("mu.vtype.string");
  if (typeof kind === "string" && kind.startsWith("list:")) {
    const element = CORE.VALUE_TYPES[kind.slice("list:".length)];
    return t("mu.vtype.listOf", { name: element && element.label ? t(element.label) : kind.slice("list:".length) });
  }
  const type = CORE.portTypes().map(([, def]) => def).find((def) => def.port === kind);
  return type && type.label ? t(type.label) : kind;
}

// The value type that declares a preview for `kind`, or a previewable type `kind`
// converts into (when `kind` has no preview or `portText` of its own).
function resolvePreview(kind, value) {
  if (!kind) return null;
  const types = CORE.portTypes();
  const direct = types.find(([, def]) => def.port === kind && def.preview);
  if (direct) return { typeName: direct[0], typeDef: direct[1], kind, value };
  if (types.some(([, def]) => def.port === kind && typeof def.portText === "function")) return null;
  for (const [typeName, typeDef] of types) {
    if (!typeDef.port || !typeDef.preview) continue;
    const converted = CORE.portConvert(value, kind, typeDef.port);
    if (converted !== null && converted !== undefined && converted !== "" && (!Array.isArray(converted) || converted.length > 0)) {
      return { typeName, typeDef, kind: typeDef.port, value: converted };
    }
  }
  return null;
}

// A value shown the way its kind is shown, read-only (unless its type's preview
// declares `editable: true` and `set` is given). `port` is where the card's grip
// takes it from, `clear` what its close button does, `prefix` keeps the keys of
// two of these apart, `name` leads the keys of its nodes; `label` is what the
// card is called, where the kind's name is not the one wanted.
export function kindNodes({ kind, value, port, clear = null, set = null, api = null, prefix = "", name = "", empty = "", compact = false, label = null, readText = null }) {
  const { NODES, t, CONTROLS } = CORE;
  const nodes = [];
  const resolved = resolvePreview(kind, value);
  if (resolved) {
    const { typeName, typeDef, kind: shownKind, value: shownValue } = resolved;
    const preview = typeDef.preview;
    const writable = Boolean(preview.editable && typeof set === "function" && shownKind === kind);
    if (typeof preview.build === "function") {
      return preview
        .build({ api, value: shownValue, port, clear, set: writable ? set : null, readonly: !writable, prefix: `${prefix}-${name}${shownKind}`, label: label ?? kindLabel(shownKind) })
        .map((node) => (name ? { ...node, key: `${name}${node.key}` } : node));
    }
    const controlName = preview.control;
    if (controlName === "imagecard") {
      const images = shownKind === "list:picture" ? CORE.coerceImageList(shownValue).map((one) => one.src) : typeof shownValue === "string" && shownValue ? [shownValue] : [];
      nodes.push(
        NODES.control(`${name}picture`, {
          control: "imagecard",
          port,
          images,
          showSize: false,
          fill: !compact,
          // The picture itself takes the room when the card fills the window.
          grow: true,
          // Looking at it is what this window is for: open large unless shrunk by hand (not where it is one part of a window).
          defaultFull: !compact,
          empty: empty || t(shownKind ? "mu.preview.nothing" : "mu.preview.empty"),
          onClear: shownKind ? clear : null,
        })
      );
      return nodes;
    }
    if (controlName === "audiocard") {
      nodes.push(NODES.control(`${name}audio`, { control: "audiocard", port, src: typeof shownValue === "string" ? shownValue : "", empty: empty || t("mu.preview.nothing"), onClear: clear }));
      return nodes;
    }
    const control = CONTROLS[controlName];
    const allowed = new Set(CORE.paramNames(control));
    const options = {};
    for (const [k, v] of Object.entries(preview.options || {})) if (k !== "value") options[k] = v;
    const key = controlName === "multitext" ? `${name}text` : `${name}preview`;
    const descKey = controlName === "multitext" ? `${prefix}-text-${shownKind}` : `${prefix}-preview-${shownKind}`;
    nodes.push(
      NODES.control(key, {
        control: controlName,
        ...(allowed.has("port") ? { port } : {}),
        ...(clear && allowed.has("onDiscard") ? { onDiscard: clear } : {}),
        ...(clear && !allowed.has("onDiscard") && allowed.has("onClear") ? { onClear: clear } : {}),
        ...(empty && allowed.has("empty") ? { empty } : {}),
        ...(allowed.has("fill") && options.fill === undefined ? { fill: !compact } : {}),
        ...(allowed.has("defaultFull") && options.defaultFull === undefined ? { defaultFull: !compact } : {}),
        ...options,
        grow: true,
        readonly: !writable,
        desc: describe(
          { ...(typeDef.defaults || {}), type: typeName, readonly: !writable, read: () => shownValue, ...(writable ? { write: (_api, next) => set(next) } : {}) },
          { api, key: descKey, label: label ?? kindLabel(shownKind) }
        ),
      })
    );
    return nodes;
  }

  // Anything else, as the text it reads as. A kind may say how it reads for
  // showing (`portText`), apart from how it reads as text when carried.
  const shown = CORE.portTypes().map(([, def]) => def).find((def) => def.port === kind && typeof def.portText === "function");
  const text = typeof value === "string" ? value : shown ? shown.portText(value) : (CORE.portConvert(value, kind, "text") ?? JSON.stringify(value, null, 2) ?? "");
  nodes.push(
    NODES.control(`${name}text`, {
      control: "texteditor",
      port,
      onDiscard: clear,
      grow: true,
      // Read-only: what is shown is what was carried, changed by carrying something else here.
      desc: describe({ type: "string", readonly: true, read: () => String(readText ? readText() : text) }, { key: `${prefix}-text-${kind}`, label: label ?? kindLabel(kind) }),
    })
  );
  return nodes;
}

// A path is a place, not its contents: the file kinds the preview can show. A video a
// browser does not play (a .mov, a .mkv) is not among them.
const PLAYED = new Set(["mp4", "webm", "m4v"]);
function filePreviewKind(path) {
  const { media, ext } = CORE.mediaOfName(typeof path === "string" ? path : "");
  return media === "video" && !PLAYED.has(ext) ? "" : media;
}

// What a preview holding a path has read of the file, by item: { path, file, message }.
const files = new Map();

// Read the file a path names when the path is new; draw again once it is read.
function fileOf(screen, path) {
  const { t } = CORE;
  const { api, item, ctx } = screen;
  const known = files.get(item.id);
  if (known && known.path === path) return known;
  const state = { path, file: null, message: path ? t("mu.preview.fileUnsupported") : t("mu.preview.nothing") };
  files.set(item.id, state);
  const kind = filePreviewKind(path);
  if (kind === "text") {
    state.message = t("mu.preview.fileLoading");
    api.fs
      .read(path)
      .then((result) => {
        if (files.get(item.id) !== state) return;
        state.file = { kind, value: result.content };
        ctx.refresh();
      })
      .catch((error) => {
        if (files.get(item.id) !== state) return;
        state.message = error.message || String(error);
        ctx.refresh();
      });
  } else if (kind) {
    state.file = { kind, value: api.fs.downloadUrl(path) };
  }
  return state;
}

export const screens = {
  "core.preview": () => ({
    destroy(item) {
      files.delete(item.id);
    },
    body(screen) {
      const { NODES, t } = CORE;
      const { api, item, ctx } = screen;
      const port = { item: item.id, key: "input" };
      const held = screen.read("input") || { kind: "", value: null };
      const kind = held.kind || "";
      // The heading is what holds the value: the port it follows, else the preview's own property.
      const following = CORE.portLink ? CORE.portLink(port) : null;
      const heading = following && following.label ? following.label : t("mu.prop.preview.input");
      // Empty again: what it follows let go of, too.
      const clear = () => {
        CORE.unlinkPort(port);
        ctx.set("input", { kind: "", value: null });
      };

      if (kind === "filepath") {
        const current = typeof held.value === "string" ? held.value : "";
        const state = fileOf(screen, current);
        if (!state.file) {
          return [NODES.card("file-guide", t("mu.prop.preview.input"), [], [], { port, onDiscard: clear, empty: state.message || t("mu.preview.nothing") })];
        }
        return kindNodes({
          kind: state.file.kind,
          value: state.file.value,
          port,
          clear,
          prefix: item.id,
          label: heading,
          readText: state.file.kind === "text" ? () => String(state.file.value ?? "") : null,
        });
      }

      // A kind whose type says how it is shown (`portNodes`) draws itself; what it changes is written back as the same kind.
      const own = kind && CORE.portTypes().map(([, def]) => def).find((def) => def.port === kind && typeof def.portNodes === "function");
      if (own) {
        return own.portNodes({
          api,
          item,
          ctx,
          port,
          value: held.value,
          set: (value) => ctx.set("input", { kind, value }),
          clear,
          // A kind's editing screens are opened one step along this window's path, connected to this preview.
          openChild: (type) => api.window.openScreen(type, { preview: item.id }),
        });
      }

      // Nothing in it: a card that says what to do -- the preview's port like any card here.
      if (!kind) return [NODES.card("guide", t("mu.prop.preview.input"), [], [], { icon: "eye", port, empty: t("mu.preview.empty") })];

      return kindNodes({ kind, value: held.value, port, clear, set: (value) => ctx.set("input", { kind, value }), api, prefix: item.id, label: heading });
    },
  }),
};

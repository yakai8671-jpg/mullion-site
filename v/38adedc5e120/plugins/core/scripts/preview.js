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
 * A value type that carries a kind says how it is shown by its `preview` (a control it names, or a layout); the
 * control draws nodes of its own when the value needs it (`extends: "nodes"`).
 */

let CORE = null;
let describe = null;
export function initialize({ core, describe: describeFn }) {
  CORE = core;
  describe = describeFn;
  // One picture is a list of one, and a list read as one picture is its first.
  // (A list of pictures keeps each as { id, value: { src } }.)
  core.registerPortConversion("image", "list:picture", (src) => (typeof src === "string" && src ? [{ id: "0", value: { src } }] : []));
  core.registerPortConversion("list:picture", "image", (list) => core.imageSrcsOf(list)[0] || "");
  // Pictures at frames are pictures (the frames left behind), and pictures go at the default frame.
  core.registerPortConversion("list:keyframe", "image", (list) => core.imageSrcsOf(list)[0] || "");
  core.registerPortConversion("list:keyframe", "list:picture", (list) => (Array.isArray(list) ? list : []).map((one, index) => ({ id: String(one?.id ?? index), value: { src: core.imageSrcsOf([one])[0] || "" } })));
  core.registerPortConversion("list:picture", "list:keyframe", (list) => (Array.isArray(list) ? list : []).map((one, index) => ({ id: String(one?.id ?? index), value: { src: core.imageSrcsOf([one])[0] || "", frame: 24 } })));
  // A path to a file is a way to it: the address the server hands the file out at.
  for (const media of ["image", "video", "audio"]) core.registerPortConversion("filepath", media, (path) => servedAt(path, media));
  core.registerPortConversion("filepath", "list:picture", (path) => {
    const src = servedAt(path, "image");
    return src ? [{ id: "0", value: { src } }] : [];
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
  // A plain text is shown as the text it is, not turned into another kind of text (a multilingual one).
  if (kind === "text") return null;
  for (const [typeName, typeDef] of types) {
    if (!typeDef.port || !typeDef.preview) continue;
    const converted = CORE.portConvert(value, kind, typeDef.port);
    if (converted !== null && converted !== undefined && converted !== "" && (!Array.isArray(converted) || converted.length > 0)) {
      return { typeName, typeDef, kind: typeDef.port, value: converted };
    }
  }
  return null;
}

// A value shown the way its kind is shown: edited where `set` is given (whoever shows it has a place to write it
// back), read-only where it is not or where it is shown as another kind (converted). What its card can edit is
// the card's control's own. `port` is where the card's grip
// takes it from, `clear` what its close button does, `prefix` keeps the keys of
// two of these apart, `name` leads the keys of its nodes; `label` is what the
// card is called, where the kind's name is not the one wanted. `own`: only a card
// of the kind's own (its type's preview, or the text card for a text) -- none when
// it would be shown as another kind or as the text it reads as, so whoever asks
// can edit it with its own control (a number, a list of numbers).
// The control a kind's value is drawn with in a Preview: chosen by the shell (docs/media-cards-split-proposal.md
// 4.2) from the preview's own -- the one that writes it (`edit`) where it may be written, the one that shows it
// first -- and the type's default; a type the chooser has no answer for keeps the preview's as it says.
function previewControl(typeName, typeDef, writable) {
  const preview = typeDef.preview;
  const prefer = (writable ? [preview.edit, preview.control] : [preview.control]).filter(Boolean);
  const chosen = CORE.chooseControl({ ...(typeDef.defaults || {}), type: typeName }, { writable, prefer });
  return chosen.name && CORE.CONTROLS[chosen.name] ? chosen.name : writable && preview.edit ? preview.edit : preview.control;
}

export function kindNodes({ kind, value, port, at = null, clear = null, set = null, api = null, prefix = "", name = "", empty = "", compact = false, label = null, readText = null, own = false }) {
  const { NODES, t, CONTROLS } = CORE;
  const nodes = [];
  const resolved = resolvePreview(kind, value);
  if (own && (resolved ? resolved.kind !== kind : kind !== "text")) return [];
  if (resolved) {
    const { typeName, typeDef, kind: shownKind, value: shownValue } = resolved;
    const preview = typeDef.preview;
    const writable = Boolean(typeof set === "function" && shownKind === kind);
    if (typeof preview.build === "function") {
      return preview
        .build({ api, value: shownValue, port, clear, set: writable ? set : null, readonly: !writable, prefix: `${prefix}-${name}${shownKind}`, label: label ?? kindLabel(shownKind) })
        .map((node) => (name ? { ...node, key: `${name}${node.key}` } : node));
    }
    const controlName = previewControl(typeName, typeDef, writable);
    // A sound or a video that may be written: its input (carried to it, a file dropped on it, upload, delete), as a
    // picture's is.
    const media = controlName === "audioinput" ? "audio" : controlName === "videoinput" ? "video" : "";
    if (media) {
      const desc = describe(
        { type: media, control: `${media}input`, read: () => (typeof shownValue === "string" ? shownValue : ""), write: (_api, next) => set(next ?? "") },
        { api, key: `${prefix}-${name}${media}`, label: label ?? kindLabel(shownKind) }
      );
      if (port) desc.params = { ...desc.params, port };
      nodes.push(NODES.control(`${name}${media}`, { desc }));
      return nodes;
    }
    // One picture that may be written: the image input (a picture carried to it, a file dropped on it, upload,
    // delete), over the value given.
    if (controlName === "imageinput") {
      const desc = describe(
        { type: "image", control: "imageinput", read: () => (typeof shownValue === "string" ? shownValue : ""), write: (_api, next) => set(next ?? "") },
        { api, key: `${prefix}-${name}picture`, label: label ?? kindLabel(shownKind) }
      );
      if (port) desc.params = { ...desc.params, port };
      nodes.push(NODES.control(`${name}picture`, { desc }));
      return nodes;
    }
    // A list of pictures (or of keyframes) that may be written: a list as any other, each picture on its own image
    // input (the element type's element control: upload, drop, carry, take away) -- a variable's, a layer add's value
    // to add. (Read as it is held: a picture just added is empty until one is put on its card, and is shown so.)
    const pictureList = shownKind === "list:picture" || shownKind === "list:keyframe";
    if (controlName === "listof" && pictureList) {
      const desc = describe(
        { type: "list", each: { type: shownKind.slice(5) }, control: "listof", read: () => (Array.isArray(value) ? value : Array.isArray(shownValue) ? shownValue : []), write: (_api, next) => set(Array.isArray(next) ? next : []) },
        { api, key: `${prefix}-${name}pictures`, label: label ?? kindLabel(shownKind) }
      );
      if (port) desc.params = { ...desc.params, port };
      nodes.push(NODES.control(`${name}pictures`, { desc }));
      return nodes;
    }
    // A list of pictures is looked at one at a time, turned by a pager (it is edited as a list, `listof`).
    if (controlName === "imagecard") {
      const pictures = shownKind === "list:picture" || shownKind === "list:keyframe";
      const images = pictures ? CORE.imageSrcsOf(shownValue) : typeof shownValue === "string" && shownValue ? [shownValue] : [];
      nodes.push(
        NODES.control(`${name}picture`, {
          control: "imagecard",
          port,
          images,
          paged: pictures,
          showSize: false,
          fill: !compact,
          // The picture itself takes the room when the card fills the window.
          grow: true,
          // Placed to grow, it is never shrunk (its card has no size button): drawn whole, also where it is one part of a
          // window (`compact` only keeps it from filling the window).
          defaultFull: true,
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
        // A control that draws nodes of its own is told where the value is (`at`), also where the card around it is
        // the port (a value that is not a list), so what it draws can be a port of its parts.
        ...(allowed.has("port") ? { port: control.nestedNodes && at ? at : port } : {}),
        ...(clear && allowed.has("onDiscard") ? { onDiscard: clear } : {}),
        ...(clear && !allowed.has("onDiscard") && allowed.has("onClear") ? { onClear: clear } : {}),
        ...(empty && allowed.has("empty") ? { empty } : {}),
        ...(allowed.has("fill") && options.fill === undefined ? { fill: !compact } : {}),
        // Placed to grow, so never shrunk (see the picture above): drawn whole.
        ...(allowed.has("defaultFull") && options.defaultFull === undefined ? { defaultFull: true } : {}),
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
  // Nothing held reads as nothing, not as "null".
  const text = typeof value === "string" ? value : value === null || value === undefined ? "" : shown ? shown.portText(value) : (CORE.portConvert(value, kind, "text") ?? JSON.stringify(value, null, 2) ?? "");
  nodes.push(
    NODES.control(`${name}text`, {
      control: "texteditor",
      port,
      onDiscard: clear,
      grow: true,
      // A plain text is edited where it can be written back (`set`); any other kind read as text is read-only.
      desc: kind === "text" && typeof set === "function" && !readText
        ? describe({ type: "string", read: () => text, write: (_api, next) => set(String(next ?? "")) }, { api, key: `${prefix}-text-${kind}`, label: label ?? kindLabel(kind) })
        : describe({ type: "string", readonly: true, read: () => String(readText ? readText() : text) }, { key: `${prefix}-text-${kind}`, label: label ?? kindLabel(kind) }),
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

// ---- the card bar: what the value is, and what shows it ----------------------------------------------------
// The value type a kind is carried as (a list: the list of its element type), with the spec it is described by.
function typeOfKind(kind) {
  if (!kind) return null;
  const string = kind === "text" && CORE.VALUE_TYPES.string ? ["string", CORE.VALUE_TYPES.string] : null;
  // Of the types that carry the kind, the one that says how it is shown (a picture: `image`, not `picture`).
  const carriers = CORE.portTypes().filter(([, def]) => def.port === kind);
  const found = string || carriers.find(([, def]) => def.preview) || carriers[0];
  if (!found) return null;
  const [typeName, def] = found;
  return { typeName, def, spec: { ...(def.defaults || {}), type: typeName } };
}

// The value of a view chosen on the card bar that is the picture stage, beside the controls that edit it.
const VIEW = "view";

// The name of the control a node was drawn with (the one it was declared by), or "" for a node that is not one.
function controlNameOf(node) {
  if (!node || node.kind !== "control") return "";
  const named = node.control || node.desc?.control;
  return (typeof named === "string" ? named : named && named.name) || "";
}

// The preview's body in one card (the window's: full view fills the window with it), its bar saying the value's
// type and offering the controls that can show it; the bar goes while the card fills the window. `standard`: the
// nodes the preview draws when nothing else is chosen, given the port to put on what it draws (or null).
// A list is no card's port but its own control's (a card whose port holds a list is a list card): the card then
// holds only the title, the close and the bar -- unless what draws it is drawn as the card's body (below), when
// this card is the list card.
// `standard(inner)` may give nothing (a kind with no card of its own, `own`): then the first control the type names
// that can show it (a list: the list card) stands in, and the text it reads as (`plain`) only where there is none.
function previewCard(screen, { kind, value, set, port, clear, heading, standard, plain = null }) {
  const { NODES, t } = CORE;
  const { api, item, ctx } = screen;
  const found = typeOfKind(kind);
  const views = screen.read("views") || {};
  const choices = found ? CORE.controlsFor(found.spec, { writable: typeof set === "function" }) : [];
  // Pictures are also looked at on a stage (paged, large): that is the preview's own control for them. Where the value
  // can be written the card that edits it is what is drawn, so the stage is offered beside it, by the name "view".
  const stageable = typeof set === "function" && ["image", "list:picture", "list:keyframe"].includes(kind);
  const chosen = choices.includes(views[kind]) || (stageable && views[kind] === VIEW) ? views[kind] : "";
  const isList = (typeof kind === "string" && kind.startsWith("list:")) || (found && found.typeName === "list");
  const inner = isList ? port : null;
  const choose = (name) => ctx.set("views", { ...(screen.read("views") || {}), [kind]: name || undefined });
  const typeLabel = kindLabel(kind);
  const controlLabel = (name) => (CORE.CONTROLS[name] && CORE.CONTROLS[name].label ? t(CORE.CONTROLS[name].label) : name);
  const drawWith = (name) => [NODES.control(`view-${name}`, {
    grow: true,
    ...(inner && CORE.paramNames(CORE.CONTROLS[name]).includes("port") ? { port: inner } : {}),
    desc: describe(
      { ...found.spec, control: name, readonly: typeof set !== "function", read: () => value, ...(typeof set === "function" ? { write: (_api, next) => set(next) } : {}) },
      { api, key: `${item.id}-view-${name}`, label: heading }
    ),
  })];
  const standing = () => {
    const drawn = standard(inner, false) || [];
    if (drawn.length || !plain) return drawn;
    const stand = [isList ? "listof" : "", ...(found ? CORE.ownControlsOf(found.spec) : [])].find((name) => name && choices.includes(name));
    return stand ? drawWith(stand) : plain(inner);
  };
  // What is drawn in the card: one control that can be drawn as a card's body (it takes `inCard`: a tag list's badges,
  // a text) is, and a picture only looked at is its stage: no card in the card. This card is then the value's port,
  // a list's too.
  const bodyOf = (drawn) => {
    const one = drawn.length === 1 && drawn[0] && drawn[0].kind === "control" ? drawn[0] : null;
    const oneName = one ? controlNameOf(one) : "";
    const asBody = !one ? null
      : oneName === "imagecard" && !one.desc && Array.isArray(one.params?.images)
        ? NODES.control(one.key, { control: "imagestage", images: one.params.images, showSize: false, fill: true, grow: true, empty: one.params.empty || "" })
        : CORE.CONTROLS[oneName] && CORE.paramNames(CORE.CONTROLS[oneName]).includes("inCard")
          ? { ...one, params: { ...(one.params || {}), inCard: true } }
          : null;
    return { body: asBody ? [asBody] : drawn, asBody };
  };
  // What each way of drawing it makes: the first choice of the bar is named by the control that draws the value
  // when none is chosen, read off what it drew (the name the control was declared with), not guessed beforehand.
  const stood = bodyOf(standing());
  const { body, asBody } = chosen === VIEW ? bodyOf(standard(inner, true) || []) : chosen ? bodyOf(drawWith(chosen)) : stood;
  const standingName = stood.body.length === 1 ? controlNameOf(stood.body[0]) : "";
  const bar = {
    start: [NODES.control("type", { control: "inforow", text: typeLabel, icon: (found && found.def.icon) || "" })],
    end: choices.length || stageable
      ? [NODES.control("view", {
          desc: describe(
            {
              type: "enum",
              control: "select",
              default: "",
              options: [
                // What a type draws by itself, or several controls, has no one name.
                { value: "", label: standingName ? controlLabel(standingName) : "–" },
                ...(stageable ? [{ value: VIEW, label: controlLabel("imagestage") }] : []),
                ...choices.filter((name) => name !== standingName).map((name) => ({ value: name, label: controlLabel(name) })),
              ],
              read: () => chosen,
              write: (_api, next) => choose(String(next || "")),
            },
            { api, key: `${item.id}-view`, label: t("mu.preview.view") }
          ),
        })]
      : [],
  };
  const own = { icon: "eye", onDiscard: clear, bars: [bar], fullBars: false };
  if (asBody && isList) return [NODES.listCard("value", body, { ...own, title: heading, port, portOnHead: true })];
  return [NODES.card("value", heading, body, [], { ...own, ...(isList && !asBody ? {} : { port, portOnHead: true }) })];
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
      // The heading is what holds the value: the port it follows or shares, else the preview's own property.
      const following = (CORE.portLink && CORE.portLink(port)) || (CORE.portShare && CORE.portShare(port)) || null;
      // A port's name may come in parts ({ key } to translate, and text): said as one line.
      const said = (m) => (Array.isArray(m) ? m.map(said).join("") : m && typeof m === "object" && m.key ? t(m.key, m.args || {}) : m == null ? "" : String(m));
      const heading = following && following.label ? said(following.label) : t("mu.prop.preview.input");
      // Empty again: what it follows let go of, too.
      const clear = () => {
        CORE.unlinkPort(port);
        if (CORE.unsharePort) CORE.unsharePort(port);
        ctx.set("input", { kind: "", value: null });
      };

      if (kind === "filepath") {
        const current = typeof held.value === "string" ? held.value : "";
        const state = fileOf(screen, current);
        if (!state.file) {
          return [NODES.card("file-guide", t("mu.prop.preview.input"), [], [], { port, onDiscard: clear, empty: state.message || t("mu.preview.nothing") })];
        }
        return previewCard(screen, {
          kind: state.file.kind, value: state.file.value, set: null, port, clear, heading,
          standard: (inner) => kindNodes({
            kind: state.file.kind,
            value: state.file.value,
            port: inner,
            prefix: item.id,
            label: heading,
            readText: state.file.kind === "text" ? () => String(state.file.value ?? "") : null,
          }),
        });
      }

      // Nothing in it: a card that says what to do -- the preview's port like any card here.
      if (!kind) return [NODES.card("guide", t("mu.prop.preview.input"), [], [], { icon: "eye", port, empty: t("mu.preview.empty") })];

      // Edited here unless it follows a link: what it follows is not written from here (a share is written both ways).
      const set = CORE.portEditable(port) ? (value) => ctx.set("input", { kind, value }) : null;
      return previewCard(screen, { kind, value: held.value, set, port, clear, heading, standard: (inner, view) => kindNodes({ kind, value: held.value, port: inner, at: port, set: view ? null : set, api, prefix: item.id, label: heading, own: true }),
        plain: (inner) => kindNodes({ kind, value: held.value, port: inner, set, api, prefix: item.id, label: heading }) });
    },
  }),
};

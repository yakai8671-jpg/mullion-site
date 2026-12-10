/* Simulation Game Maker.
 *
 * The game is one layer value: the project at the top (one only), its scenes under it, and under each scene
 * the objects in it -- sprites, dialogue, sounds -- in the order they are drawn (the last in front). A scene
 * holds its events, each a condition and an action; those of the scene shown are the ones at work. The scene
 * list owns the layer and answers the picked node as `object` ({ id, type, value, refs }: `refs` what its
 * events can name, the sprites of the scene and the scenes), which the object editor shares; the preview shares the layer and
 * plays it as the game's own page (game.js). */
import { GAME_PAGE } from "./game.js";

const KINDS = ["project", "scene", "sprite", "dialogue", "sound"];
let t = (key) => key;
let redraw = () => {};
let NODES;
let describe;
export function initialize({ core, describe: describeOf }) {
  NODES = core.NODES;
  describe = describeOf;
  t = core.t;
  redraw = () => core.refreshAll();
}

const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const text = (value) => String(value ?? "");
const number = (value, fallback) => (Number.isFinite(value) ? value : fallback);
const firstLine = (value) => text(value).split("\n").find((line) => line.trim()) || "";

const findNode = (nodes, id) => {
  for (const node of Array.isArray(nodes) ? nodes : []) {
    const found = node.id === id ? node : findNode(node.children, id);
    if (found) return found;
  }
  return null;
};
const setValue = (nodes, id, value) =>
  nodes.map((node) => (node.id === id ? { ...node, value } : { ...node, children: setValue(node.children || [], id, value) }));

const objectOf = (value) =>
  value && typeof value === "object" && typeof value.type === "string" && typeof value.id === "string" ? { id: value.id, type: value.type, value: record(value.value), refs: record(value.refs) } : null;

// ---- the game, as its page is told it -----------------------------------------------------------------
const nameOf = (node, index, word) => text(record(node.value).name).trim() || t(word, { n: index + 1 });
const sceneName = (node, index) => nameOf(node, index, "simgame.scene.unnamed");
const placeOf = (v) => ({ x: number(v.x, 640), y: number(v.y, 360), scale: number(v.scale, 100) });
const SHOWN = {
  "simgame.sprite": (v) => ({ kind: "sprite", src: text(v.image), ...placeOf(v) }),
  "simgame.dialogue": (v) => ({ kind: "dialogue", speaker: text(v.speaker), text: text(v.text), ...placeOf(v) }),
  "simgame.sound": (v) => ({ kind: "sound", src: text(v.audio), volume: number(v.volume, 100), loop: Boolean(v.loop) }),
};
const only = (nodes, type) => (Array.isArray(nodes) ? nodes : []).filter((node) => node && node.type === type);
const projectIn = (layer) => only(layer, "simgame.project")[0] || null;
const scenesIn = (layer) => only(projectIn(layer)?.children, "simgame.scene");
const eventOf = (value) => {
  const condition = record(record(value).condition);
  const action = record(record(value).action);
  return {
    condition: { ...condition, kind: text(condition.kind) || "spriteClick", sprite: text(condition.sprite) },
    action: { ...action, kind: text(action.kind) || "goScene", scene: text(action.scene) },
  };
};
// A scene keeps its events as { id, value }: the id is the list's (docs/list-ids-proposal.md).
const isEntry = (one) => one && typeof one === "object" && typeof one.id === "string" && Object.hasOwn(one, "value") && Object.keys(one).every((key) => key === "id" || key === "value");
const eventsOf = (scene) => {
  const seen = new Set();
  return (Array.isArray(record(scene).events) ? scene.events : []).map((one, index) => {
    let id = isEntry(one) && one.id ? one.id : `e${index}`;
    while (seen.has(id)) id = `${id}_`;
    seen.add(id);
    return { id, value: eventOf(isEntry(one) ? one.value : one) };
  });
};
const valuesOf = (events) => events.map((one) => one.value);
export const gameOf = (layer) => {
  const screen = record(projectIn(layer)?.value);
  return {
    width: number(screen.width, 1280),
    height: number(screen.height, 720),
    scenes: scenesIn(layer).map((node, index) => ({
      id: node.id,
      name: sceneName(node, index),
      objects: (node.children || []).filter((one) => SHOWN[one.type]).map((one) => ({ id: one.id, ...SHOWN[one.type](record(one.value)) })),
      events: valuesOf(eventsOf(node.value)),
    })),
  };
};

// The files its pictures and sounds are addresses of.
export const filesOf = (game) => [
  ...new Set(game.scenes.flatMap((scene) => scene.objects.map((one) => one.src)).filter((src) => src && !src.startsWith("data:"))),
];

// ---- values -------------------------------------------------------------------------------------------
export const types = {
  "simgame.object": {
    coerce: objectOf,
    format: (value) => (objectOf(value) ? t(value.type.replace("simgame.", "simgame.vtype.")) : "—"),
  },
  "simgame.scene": {
    layerText: (v) => text(record(v).name) || "—",
    // A copied scene's events wait for its own sprites.
    layerCopied: (v, ids) => ({
      ...record(v),
      events: eventsOf(v).map(({ id, value }) => ({ id, value: { ...value, condition: { ...value.condition, sprite: ids[value.condition.sprite] || value.condition.sprite } } })),
    }),
  },
  "simgame.project": { layerText: (v) => text(record(v).name) || "—" },
  "simgame.event": { coerce: (value) => eventOf(value), format: () => t("simgame.vtype.event") },
  // Nothing goes in what a scene has in it.
  "simgame.sprite": { layerHolds: () => false, layerText: (v) => text(record(v).name) || "—" },
  "simgame.dialogue": {
    layerHolds: () => false,
    layerText: (v) => [text(record(v).speaker), firstLine(record(v).text)].filter(Boolean).join(": ") || "—",
  },
  "simgame.sound": { layerHolds: () => false, layerText: (v) => text(record(v).name) || "—" },
};

// The object an editor holds: the one it shares, else its own. The share is the item's api's to give, so the
// last one is kept for a read or a write that comes without it (a grip's, a link's).
const shares = new Map();
const shareOf = (api, item) => {
  if (!api || !api.props) return shares.get(item.id) || null;
  const shared = api.props.shared("object") || null;
  shares.set(item.id, shared);
  return shared;
};
const heldObject = (api, item) => {
  const shared = shareOf(api, item);
  return objectOf(shared ? shared.read() : item.props.object);
};
const putObject = (api, item, object) => {
  const shared = shareOf(api, item);
  if (shared) shared.write(object);
  else item.props.object = object;
};

// A picture put in is kept as a file of the library's and the object holds its address: a layout full of
// pictures would be megabytes to save.
const PICTURE = { "simgame.sprite": "image" };
const keepPicture = (api, item, object) => {
  const field = PICTURE[object.type];
  const src = field ? text(object.value[field]) : "";
  if (!src.startsWith("data:") || !api || !api.store || !api.store.keepFile) return;
  api.store
    .keepFile(src)
    .then((address) => {
      const now = heldObject(api, item);
      if (!address || !now || now.id !== object.id || now.value[field] !== src) return;
      putObject(api, item, { ...now, value: { ...now.value, [field]: address } });
      redraw();
    })
    .catch(() => {});
};

const held = (kind) => ({
  read: (api, item) => {
    const object = heldObject(api, item);
    return object && object.type === `simgame.${kind}` ? object.value : {};
  },
  write: (api, value, item) => {
    const object = heldObject(api, item);
    if (!object || object.type !== `simgame.${kind}`) return;
    const next = { ...object, value: record(value) };
    putObject(api, item, next);
    keepPicture(api, item, next);
  },
});

export const derived = {
  "simgame.picked": {
    read: (_api, item) => {
      const node = findNode(item.props.scenes, item.props.picked);
      if (!node) return null;
      const choice = (word) => (one, index) => ({ value: one.id, label: nameOf(one, index, word) });
      const refs = node.type !== "simgame.scene" ? {} : {
        sprites: only(node.children, "simgame.sprite").map(choice("simgame.sprite.unnamed")),
        scenes: scenesIn(item.props.scenes).map(choice("simgame.scene.unnamed")),
      };
      return { id: node.id, type: node.type, value: node.value, refs };
    },
    // Written by the editor: the value of that node. (No object is letting go of the picked one.)
    write: (_api, value, item) => {
      const object = objectOf(value);
      if (!object) item.props.picked = "";
      else if (findNode(item.props.scenes, object.id)?.type === object.type) item.props.scenes = setValue(item.props.scenes, object.id, object.value);
    },
  },
  "simgame.kind": (api, item) => heldObject(api, item)?.type || "",
  ...Object.fromEntries(KINDS.map((kind) => [`simgame.${kind}`, held(kind)])),
  "simgame.refs": (api, item) => heldObject(api, item)?.refs || {},
  // The events of the scene held, as a list of their own.
  "simgame.events": {
    read: (api, item) => {
      const object = heldObject(api, item);
      return object && object.type === "simgame.scene" ? eventsOf(object.value) : [];
    },
    write: (api, value, item) => {
      const object = heldObject(api, item);
      if (object && object.type === "simgame.scene") putObject(api, item, { ...object, value: { ...object.value, events: eventsOf({ events: value }) } });
    },
  },
  // (Kept by the list as { id, value }: each named by its scene's node.)
  "simgame.choices": (_api, _item, { read }) =>
    scenesIn(read("scenes")).map((node, index) => ({ id: node.id, value: { value: node.id, label: `${index + 1}. ${sceneName(node, index)}`, icon: "film" } })),
  "simgame.any": (_api, _item, { read }) => scenesIn(read("scenes")).length > 0,
};

// ---- an event's rows --------------------------------------------------------------------------------------
// What each condition and each action asks for: the field it keeps it in, and which of the game's things.
const ASKS = {
  condition: { spriteClick: ["sprite", "sprites"] },
  action: { goScene: ["scene", "scenes"] },
};
export const nodes = {
  "simgame.event": () => (desc) => {
    const event = eventOf(desc.value);
    const refs = record(desc.params.refs);
    const enumRow = (part, field, label, options) =>
      describe(
        {
          type: "enum",
          options,
          readonly: Boolean(desc.readonly),
          read: () => event[part][field],
          write: (_api, value) => {
            const now = eventOf(desc.property.get());
            desc.property.set({ ...now, [part]: { ...now[part], [field]: String(value) } });
            redraw();
          },
        },
        { api: desc.api, key: `${desc.key}-${part}-${field}`, label: t(label) }
      );
    const partRows = (part) => {
      const kinds = Object.keys(ASKS[part]).map((kind) => ({ value: kind, label: t(`simgame.${part}.${kind}`) }));
      const [field, from] = ASKS[part][event[part].kind] || [];
      const things = Array.isArray(refs[from]) ? refs[from] : [];
      return [
        enumRow(part, "kind", `simgame.prop.${part}`, kinds),
        ...(field ? [enumRow(part, field, `simgame.prop.${field}`, [{ value: "", label: t("simgame.event.choose") }, ...things])] : []),
      ];
    };
    return [NODES.props("rows", [...partRows("condition"), ...partRows("action")])];
  },
};

// ---- the preview --------------------------------------------------------------------------------------
export const documents = {
  "simgame.stage": () => ({
    view: (desc) => {
      const game = gameOf(desc.params.scenes);
      return {
        html: GAME_PAGE,
        frame: true,
        run: true,
        flush: true,
        files: filesOf(game),
        send: { ...game, at: text(desc.params.at), turn: Number(desc.params.turn) || 0, empty: t("simgame.stage.empty") },
      };
    },
    // The game says which scene it shows.
    message: (data, desc) => {
      if (data && typeof data.at === "string" && data.at !== desc.params.at) desc.set("at", data.at);
    },
  }),
};

export const targetOf = ({ scenes, at, value, step }) => {
  const ids = scenesIn(scenes).map((node) => node.id);
  if (step === "restart") return ids[0] || "";
  if (step === "to") return ids.includes(value) ? value : "";
  const index = Math.max(0, ids.indexOf(at));
  return ids[index + (step === "next" ? 1 : -1)] || "";
};

export const actions = {
  "simgame.pick": { run: ({ value }) => ({ picked: text(value) }) },
  "simgame.event.add": {
    run: ({ events }) => ({ events: [...(events || []), eventOf({})] }),
  },
  // Where the preview goes: the scene, and a new turn, which is what makes the game go there.
  "simgame.jump": {
    ready: (inputs) => {
      if (!scenesIn(inputs.scenes).length) return ["simgame.status.noScene"];
      if (inputs.step === "to" || targetOf(inputs)) return [];
      return [inputs.step === "next" ? "simgame.status.last" : "simgame.status.first"];
    },
    run: (inputs) => {
      const at = targetOf(inputs);
      return at ? { at, turn: (Number(inputs.turn) || 0) + 1 } : {};
    },
  },
};

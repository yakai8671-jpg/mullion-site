/* Stage / Panorama plugin scripts */
import { loadStructure, pick } from "../panorama/structure.js";
import { DEFAULT_VIEW, FOV_MAX, FOV_MIN } from "../panorama/viewer.js";
import { legendOf, tipText } from "../panorama/readout.js";
import { TRIGGER } from "../panorama/templates.js";
import { PANORAMA_BYTES, coercePanorama } from "../panorama/value.js";
import { coerceMedia, hasMedia, nameOf, portWrite, shownOf } from "../character/media.js";
import { StageView, directionOf } from "./stageview.js";
import { asDataUrl, fitImage } from "../workflow/runner.js";

const APP = "panorama.editor";
const VIEW = "stage.view";
const SCENE = "stage.scene";
const PLACEMENT = "stage.placement";
const PLACEMENTS = "list:stage.placement";
const STAGE = "stage";
const PANORAMA = "panorama";
const MEDIA = "character.media";

const valueIn = (entry, key) => {
  if (!entry) return undefined;
  const prop = entry.properties?.find((one) => one.key === key);
  if (prop && prop.value !== undefined) return prop.value;
  return entry.props?.[key];
};
const number = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;

export const mediaOf = (placement) => shownOf(placement?.source);

export function coercePlacement(value) {
  const one = value && typeof value === "object" ? value : {};
  return {
    id: typeof one.id === "string" && one.id ? one.id : "",
    source: coerceMedia(one.source),
    height: clamp(number(one.height, 1.6), 0.01, 1000),
    azimuth: round(((((number(one.azimuth, 0) + 180) % 360) + 360) % 360) - 180, 2),
    distance: clamp(number(one.distance, 3), 0, 1000),
    lift: clamp(number(one.lift, 0), -100, 1000),
    scale: clamp(number(one.scale, 1), 0.01, 100),
  };
}

export const newObjectId = () => `o${Math.random().toString(36).slice(2, 8)}`;

export function coerceStage(value) {
  const one = value && typeof value === "object" ? value : {};
  const seen = new Set();
  const objects = (Array.isArray(one.objects) ? one.objects : []).map((raw, index) => {
    const object = coercePlacement(raw);
    let id = object.id || `o${index + 1}`;
    while (seen.has(id)) id = newObjectId();
    seen.add(id);
    return { ...object, id };
  });
  return { panorama: coercePanorama(one.panorama), objects };
}

const floorPoint = (placement) => {
  const turn = (placement.azimuth * Math.PI) / 180;
  return [Math.sin(turn) * placement.distance, placement.lift, -Math.cos(turn) * placement.distance];
};

const VOLATILE = /^\/api\/comfy\/view\?/;
const keeping = new Set();
async function keepPicture(api, sceneId, address) {
  if (keeping.has(address)) return;
  keeping.add(address);
  try {
    const kept = await fitImage(api, await asDataUrl(address), Math.floor((PANORAMA_BYTES * 4) / 3));
    const scene = api.items.get(sceneId);
    const now = coerceStage((scene.properties?.find((one) => one.key === "stage") || scene.props?.stage || {}).value ?? scene?.props?.stage);
    if (kept && now.panorama && now.panorama.image === address) {
      api.items.set(sceneId, "stage", { ...now, panorama: { ...now.panorama, image: kept } });
    }
  } catch (error) {
    console.warn("[mullion] the panorama could not be kept as a picture:", error);
  } finally {
    keeping.delete(address);
  }
}

const DEPTH_TRIED = new Map();
async function keepDepth(api, sceneId, depth) {
  const key = `${depth.type}/${depth.subfolder}/${depth.filename}`;
  if (Date.now() - (DEPTH_TRIED.get(key) || 0) < 60 * 1000) return;
  DEPTH_TRIED.set(key, Date.now());
  const src = await api.comfy?.keep?.(depth).catch(() => null);
  if (!src) return;
  const scene = api.items.get(sceneId);
  const now = coerceStage(valueIn(scene, "stage"));
  const same = now.panorama && now.panorama.depth && now.panorama.depth.filename === depth.filename;
  if (same) api.items.set(sceneId, "stage", { ...now, panorama: { ...now.panorama, depth: { ...now.panorama.depth, src } } });
}

// comfy:run's address for an output (initialize hands it in).
let viewUrl = () => "";
const address = (ref) => viewUrl(ref);
const panoramaOf = (results) => {
  const list = Array.isArray(results) ? results : [];
  const picture = list.find((one) => one.kind === "image" && one.ref);
  const mesh = list.find((one) => one.kind === "mesh" && one.ref);
  const depth = mesh ? { ...mesh.ref, ...(mesh.src ? { src: mesh.src } : {}) } : null;
  return picture ? { name: "", image: picture.src || address(picture.ref), depth } : null;
};

function resolveViewParams(api, desc) {
  const p = { ...desc?.params };
  if (p.itemId && api?.items) {
    const item = api.items.get(p.itemId);
    if (item) {
      const sceneId = valueIn(item, "scene");
      const scene = sceneId ? api.items.get(sceneId) : null;
      const stage = coerceStage(valueIn(scene, "stage"));
      const background = stage.panorama;
      if (sceneId && background && background.depth && !background.depth.src) {
        keepDepth(api, sceneId, background.depth);
      }
      const placements = stage.objects;
      const selectedId = String(valueIn(scene, "selected") || "");
      const selected = placements.findIndex((one) => one.id === selectedId);
      const sprites = placements
        .map((one, index) => ({ one, index, shown: mediaOf(one) }))
        .filter(({ shown }) => shown.src)
        .map(({ one, index, shown }) => ({
          src: shown.src,
          video: shown.kind === "video",
          at: floorPoint(one),
          height: one.height * one.scale,
          selected: index === selected,
        }));
      p.src = background ? background.image : "";
      p.structure = background && background.depth ? background.depth.src || api.comfy?.viewUrl?.(background.depth) || "" : "";
      p.sprites = sprites;
      p.selected = selected;
      p.view = { yaw: valueIn(item, "yaw") ?? DEFAULT_VIEW.yaw, pitch: valueIn(item, "pitch") ?? DEFAULT_VIEW.pitch, fov: valueIn(item, "fov") ?? DEFAULT_VIEW.fov };
      p.overlay = valueIn(item, "showStructure");
      p.depth = valueIn(item, "showDepth");
      p.blend = valueIn(item, "blend");
      p.auto = valueIn(item, "autoRotate");
      p.empty = p.empty || (core ? core.t("stage.value.empty") : "stage.value.empty");
      p.onView = (view) => {
        api.items.set(item.id, "yaw", Math.round(view.yaw * 10) / 10);
        api.items.set(item.id, "pitch", Math.round(view.pitch * 10) / 10);
        api.items.set(item.id, "fov", Math.round(view.fov * 10) / 10);
      };
      p.onOverlay = (on) => api.items.set(item.id, "showStructure", on);
      p.onDepth = (on) => api.items.set(item.id, "showDepth", on);
      p.onBlend = (on) => api.items.set(item.id, "blend", on);
      p.onAuto = (on) => api.items.set(item.id, "autoRotate", on);
      p.onPlace = (where) => {
        if (!sceneId || !(selected >= 0) || selected >= placements.length) return;
        const next = placements.map((one, index) => (index === selected ? { ...one, ...where } : one));
        api.items.set(sceneId, "stage", { ...stage, objects: next });
      };
    }
  }
  return p;
}

// The shell's translator, for the formats of the value types (which are not handed one).
let core;
export function initialize(api) {
  core = api.core;
  viewUrl = api.granted("comfy:run").viewUrl;
}

export const types = {
  "stage.placement": {
    portRead: (value) => coercePlacement(value),
    defaultValue: (p) => coercePlacement(p?.default),
    coerce: (value) => coercePlacement(value),
    format: (value, api) => {
      const t = api?.t || core?.t || ((k) => k);
      const one = coercePlacement(value);
      const name = nameOf(one.source) || (hasMedia(one.source) ? t("stage.value.picture") : t("stage.value.noSource"));
      return `${name} · ${one.azimuth}° · ${one.distance} m`;
    },
  },
  stage: {
    defaultValue: (p) => coerceStage(p?.default),
    coerce: (value) => coerceStage(value),
    format: (value, api) => {
      const t = api?.t || core?.t || ((k) => k);
      const one = coerceStage(value);
      const room = one.panorama ? t("stage.value.withPanorama") : t("stage.value.noPanorama");
      return `${room} · ${t("stage.value.objectCount", { n: one.objects.length })}`;
    },
    methods: {
      src: (p) => (coerceStage(p.get()).panorama || {}).image || "",
    },
  },
};

// The room as a drawing on the shell's canvas (control `stage.view`, `extends: "canvas"`): the view is
// WebGL on the canvas the shell hands it; the buttons over its corner, the note, the status line, the
// legend and the tip beside the pointer are the shell's, asked for through the surface.
const TOOLS = [
  ["auto", "arrow-repeat"],
  ["overlay", "layers"],
  ["depth", "layers-half"],
  ["blend", "sun"],
  ["zoomIn", "zoom-in"],
  ["zoomOut", "zoom-out"],
  ["reset", "compass"],
  ["fullscreen", "arrows-fullscreen"],
];

function stateOf(surface) {
  return surface.stage;
}

function showTip(surface, at, e) {
  const state = stateOf(surface);
  const p = state.resolvedParams;
  let text = "";
  if (p.overlay) text = tipText(state.loaded, at, core.t);
  else if (p.depth && state.loaded && at) {
    const found = pick(state.loaded.result, at.u, at.v);
    if (found && found.distance > 0) text = `${round(found.distance, 1)} m`;
  }
  surface.setTip(text, e ? e.x : 0, e ? e.y : 0);
}

function showNote(surface) {
  const state = stateOf(surface);
  const t = core.t;
  const p = state.resolvedParams;
  const text =
    (state.failed && !state.view ? `${state.failed} ${state.retryTimer ? "" : t("stage.value.retryWebgl")}` : state.failed) ||
    (state.pending ? t("mu.value.loading") : p.src ? "" : p.empty || "");
  const retry = state.failed && !state.view && !state.retryTimer;
  surface.setNote(text, {
    loading: Boolean(state.pending) && !state.failed,
    onClick: retry ? () => { state.tries = 0; start(surface); } : null,
  });
  const hint =
    state.loadError ||
    (state.wanted && !state.loaded ? t("panorama.structure.loading") : p.src && p.selected >= 0 ? t("stage.value.clickToPlace") : "");
  surface.setStatus(hint, { error: Boolean(state.loadError) });
}

function place(surface, at) {
  const state = stateOf(surface);
  const p = state.resolvedParams;
  if (!at || !p.onPlace || !(p.selected >= 0) || !state.view) return;
  const view = state.view;
  const direction = directionOf(at);
  const found = state.loaded ? pick(state.loaded.result, at.u, at.v) : null;
  let point = null;
  let lift = null;
  if (found && !found.sky && found.distance > 0) {
    point = view.toFloor(direction.map((one) => one * found.distance));
    const kind = found.entry ? found.entry.kind : "";
    lift = kind !== "floor" && (kind === "top" || point[1] < -0.3) ? round(point[1], 2) : 0;
  } else {
    const { up, ex, ez } = view.floorAxes();
    const down = -(direction[0] * up[0] + direction[1] * up[1] + direction[2] * up[2]);
    if (down < 0.01) return;
    const reach = view.floor.eye / down;
    const flat = direction.map((one) => one * reach);
    point = [flat[0] * ex[0] + flat[1] * ex[1] + flat[2] * ex[2], 0, flat[0] * ez[0] + flat[1] * ez[1] + flat[2] * ez[2]];
  }
  const across = Math.hypot(point[0], point[2]) * 0.97;
  const azimuth = (Math.atan2(point[0], -point[2]) * 180) / Math.PI;
  p.onPlace({ azimuth: round(azimuth, 1), distance: round(across, 2), ...(lift === null ? {} : { lift }) });
}

function start(surface) {
  const state = stateOf(surface);
  state.retryTimer = 0;
  if (!surface.stage) return;
  try {
    state.view = new StageView(surface.canvas, {
      size: () => surface.size,
      loadImage: surface.loadImage,
      loadVideo: surface.loadVideo,
      nextFrame: surface.nextFrame,
      cancelFrame: surface.cancelFrame,
      onCursor: surface.setCursor,
      onView: (view) => {
        state.sent = JSON.stringify(view);
        if (state.resolvedParams.onView) state.resolvedParams.onView(view);
      },
      onClick: (at) => place(surface, at),
      onHover: (at, e) => showTip(surface, at, e),
    });
  } catch (error) {
    state.view = null;
    state.failed = core.t("panorama.value.noWebgl", { error: error.message || error });
    state.tries = (state.tries || 0) + 1;
    if (state.tries < 8) state.retryTimer = setTimeout(() => start(surface), 1500);
    surface.requestDraw();
    return;
  }
  Object.assign(state, { tries: 0, failed: "", requested: null, wanted: "", loaded: null, shownOverlay: null, sent: undefined, applied: undefined });
  surface.requestDraw();
}

// What the view shows, brought in step with what the placement says now (the old update).
function apply(surface) {
  const state = stateOf(surface);
  const t = core.t;
  state.resolvedParams = resolveViewParams(surface.api, { params: surface.params });
  const p = state.resolvedParams;
  const flags = { overlay: p.overlay, depth: p.depth, auto: p.auto, blend: p.blend !== false };
  const run = {
    auto: () => p.onAuto && p.onAuto(!p.auto),
    overlay: () => p.onOverlay && p.onOverlay(!p.overlay),
    depth: () => p.onDepth && p.onDepth(!p.depth),
    blend: () => p.onBlend && p.onBlend(p.blend === false),
    zoomIn: () => state.view && (state.view.setView({ fov: state.view.view.fov / 1.25 }), state.view.settled()),
    zoomOut: () => state.view && (state.view.setView({ fov: state.view.view.fov * 1.25 }), state.view.settled()),
    reset: () => state.view && (state.view.setView(DEFAULT_VIEW), state.view.settled()),
    fullscreen: () => surface.toggleFullscreen(),
  };
  surface.setTools(
    TOOLS.map(([key, icon]) => ({
      key,
      icon,
      title: t(`stage.action.${key}`),
      active: key in flags ? Boolean(flags[key]) : false,
      hidden: (key === "overlay" || key === "depth") && !p.structure,
      run: run[key],
    })),
    { onPicture: true }
  );
  if (!state.view) return showNote(surface);
  state.view.resize();
  const view = { ...DEFAULT_VIEW, ...(p.view || {}) };
  const key = JSON.stringify(view);
  if (key !== state.sent && key !== state.applied) state.view.setView(view);
  state.applied = key;

  if ((p.src || "") !== state.requested) {
    const src = p.src || "";
    state.requested = src;
    state.pending = src;
    state.failed = "";
    state.view
      .setImage(src)
      .then(() => {
        if (state.requested !== src) return;
        state.pending = "";
        showNote(surface);
      })
      .catch((error) => {
        if (state.requested !== src) return;
        state.pending = "";
        state.failed = t("panorama.value.loadFailed", { error: error.message || error });
        showNote(surface);
      });
  }
  const wanted = p.structure || "";
  if (wanted !== state.wanted) {
    state.wanted = wanted;
    state.loaded = null;
    state.loadError = "";
    state.view.setDepth(null);
    state.view.setOverlay(null, null);
    if (wanted) {
      loadStructure(wanted)
        .then((loaded) => {
          if (state.wanted !== wanted || !state.view) return;
          state.loaded = loaded;
          state.view.setDepth(loaded.result);
          state.shownOverlay = null;
          surface.requestDraw();
        })
        .catch((error) => {
          if (state.wanted !== wanted) return;
          state.loadError = t("panorama.structure.loadFailed", { error: error.message || error });
          showNote(surface);
        });
    }
  }
  if (state.loaded && Boolean(p.overlay) !== state.shownOverlay) {
    state.shownOverlay = Boolean(p.overlay);
    state.view.setOverlay(p.overlay ? state.loaded.overlay : null, p.overlay ? state.loaded.lines : null);
    const legend = p.overlay ? legendOf(state.loaded, t) : null;
    surface.setLegend(legend && legend.rows, legend && legend.note);
  }
  state.view.setAuto(Boolean(p.auto));
  state.view.setShowDepth(p.depth);
  state.view.setBlend(p.blend);
  state.view.setSprites(p.sprites || []);
  showNote(surface);
}

export const canvases = {
  "stage.view": {
    attach(surface) {
      surface.stage = { resolvedParams: resolveViewParams(surface.api, { params: surface.params }), view: null, wanted: "", loaded: null, requested: null };
      start(surface);
    },
    draw(surface) {
      apply(surface);
    },
    pointer(surface, e) {
      const state = stateOf(surface);
      if (state.view) state.view.input(e);
    },
    lost(surface) {
      const state = stateOf(surface);
      if (state.view) state.view.dispose();
      state.view = null;
      surface.renewCanvas();
      state.failed = core.t("stage.value.contextLost");
      state.tries = 0;
      surface.requestDraw();
      state.retryTimer = setTimeout(() => start(surface), 400);
    },
    detach(surface) {
      const state = stateOf(surface);
      clearTimeout(state.retryTimer);
      if (state.view) state.view.dispose();
      delete surface.stage;
    },
  },
};

export const derived = {
  "stage.panorama": {
    read: (api, item) => coerceStage(item.props?.stage).panorama,
    write: (api, value, item) => {
      item.props.stage = { ...coerceStage(item.props?.stage), panorama: coercePanorama(value) };
    },
  },
  "stage.objects": {
    read: (api, item) => coerceStage(item.props?.stage).objects,
    write: (api, value, item) => {
      item.props.stage = { ...coerceStage(item.props?.stage), objects: Array.isArray(value) ? value : [] };
    },
  },
};


export const items = {
  "stage.editor": ({ core }) => {
    const t = core?.t || ((k) => k);
    return {
      properties: {
        panorama: {
          read: (_api, item) => panoramaOf(item.props?.results),
        },
      },
      supplies: {
        prepare: () => ({ parts: { prompts: [{ text: TRIGGER, weight: 1 }] } }),
      },
      output: {
        type: "panorama",
        overlay: "depth_image",
        port: "panorama",
        note: "stage.value.keepPanorama",
        value: async (api, { results, name }) => {
          const picture = results.find((one) => one.kind === "image" && one.ref);
          const mesh = results.find((one) => one.kind === "mesh" && one.ref);
          if (!picture) throw new Error(t("stage.value.noPanoramaYet"));
          const image = await fitImage(api, await asDataUrl(picture.src || api.comfy.viewUrl(picture.ref)), Math.floor((PANORAMA_BYTES * 4) / 3));
          return { name, image, depth: mesh ? { ...mesh.ref, ...(mesh.src ? { src: mesh.src } : {}) } : null };
        },
      },
    };
  },
};

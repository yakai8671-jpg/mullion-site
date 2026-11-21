/* The pose editor's view (control `pose2img.viewport`, `extends: "canvas"`): a three.js scene drawn on the
 * shell's canvas. The library takes the canvas (its renderer, and the orbit and gizmo controls that listen on
 * it); everything around it -- the gizmo's three modes over the corner, the note while the model loads -- is
 * the shell's, asked for through the surface.
 */
import { SceneView, loadLibs } from "./scene.js";
import { LIVE, sceneOf } from "./hooks.js";

let t = (key) => key;
export function initialize({ core }) {
  t = core.t;
}

const MODES = [
  ["translate", "arrows-move"],
  ["rotate", "arrow-repeat"],
  ["scale", "arrows-angle-expand"],
];

const valueIn = (entry, key) => {
  if (!entry) return undefined;
  const prop = entry.properties?.find((one) => one.key === key);
  if (prop && prop.value !== undefined) return prop.value;
  return entry.props?.[key];
};

// What the view draws, read from the scene item it is placed in (sceneId) and the app that item
// belongs to (the picture's shape); what the person does is written back to the scene item.
function paramsOf(surface) {
  const p = { ...(surface.params || {}) };
  const api = surface.api;
  const id = p.sceneId;
  const entry = id && api?.items ? api.items.get(id) : null;
  if (!entry) return p;
  const read = (key) => valueIn(entry, key);
  const set = (key, value) => api.items.set(id, key, value);
  if (p.scene === undefined) p.scene = sceneOf(read);
  if (p.mode === undefined) p.mode = read("mode");
  if (p.aspect === undefined) {
    const appId = read("app");
    const app = typeof appId === "string" ? api.items.get(appId) : null;
    const size = valueIn(app, "size");
    if (Array.isArray(size) && size[0] > 0 && size[1] > 0) p.aspect = size[0] / size[1];
  }
  p.onEdit = p.onEdit || ((patch) => {
    if (patch.actor) {
      set("position", patch.actor.position);
      set("rotation", patch.actor.rotation);
      set("scale", patch.actor.scale);
    }
    if (patch.camera) {
      set("cameraPosition", patch.camera.position);
      set("cameraTarget", patch.camera.target);
      set("fov", patch.camera.fov);
    }
  });
  p.onMode = p.onMode || ((mode) => set("mode", mode));
  p.onShot = p.onShot || ((picture, angle) => {
    set("snapshot", picture);
    set("angle", angle);
  });
  return p;
}

// A picture of what is framed, for the app's output card: once the editing has stopped for a moment.
function report(surface) {
  const state = surface.pose;
  clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    const view = state.view;
    const p = paramsOf(surface);
    if (!view || !view.vrm || !p?.onShot) return;
    const aspect = Number(p.aspect) || 1;
    const w = aspect >= 1 ? 256 : Math.round(256 * aspect);
    const h = aspect >= 1 ? Math.round(256 / aspect) : 256;
    const picture = view.capturePreview(w, h, "image/jpeg");
    const angle = view.describeCamera();
    const key = JSON.stringify(angle) + picture.length + picture.slice(-64);
    if (key === state.shot) return;
    state.shot = key;
    p.onShot(picture, angle);
  }, 250);
}

export const canvases = {
  "pose2img.viewport": {
    attach(surface) {
      const state = { view: null, shot: "", timer: 0, key: "", aspect: undefined };
      surface.pose = state;
      surface.setNote(t("pose2img.value.loading"));
      loadLibs()
        .then((libs) => {
          if (!surface.pose) return;
          state.view = new SceneView(libs, surface.canvas, {
            live: true,
            ratio: surface.size.ratio,
            nextFrame: surface.nextFrame,
            cancelFrame: surface.cancelFrame,
            onEdit: (patch) => {
              const p = paramsOf(surface);
              if (p?.onEdit) p.onEdit(patch);
              report(surface);
            },
            onLoaded: (error) => {
              const shown = !error && Boolean(state.view && state.view.vrm);
              surface.setNote(shown ? "" : error ? t("pose2img.value.loadFailed", { error: error.message || error }) : t("pose2img.value.noModel"));
              report(surface);
            },
          });
          if (surface.params.sceneId) LIVE.set(surface.params.sceneId, state.view);
          surface.requestDraw();
        })
        .catch((error) => {
          surface.setNote(t("pose2img.value.loadFailed", { error: error.message || error }));
        });
    },
    draw(surface) {
      const state = surface.pose;
      const p = paramsOf(surface);
      const aspect = Number(p.aspect) || 1;
      surface.setAspect(aspect);
      surface.setTools(
        MODES.map(([mode, icon]) => ({
          key: mode,
          icon,
          title: t(`pose2img.mode.${mode}`),
          active: mode === (p.mode || "translate"),
          run: () => p.onMode && p.onMode(mode),
        })),
        { onPicture: true }
      );
      if (!state.view) return;
      // Letterboxed inside its box: the renderer sizes the canvas to the picture's shape.
      const { width, height } = surface.room;
      if (width > 0 && height > 0) state.view.fit(width, height, aspect);
      if (!p.scene) return;
      state.view.setMode(p.mode || "translate");
      const key = JSON.stringify(p.scene);
      if (key !== state.key) {
        state.key = key;
        state.view.apply(p.scene).catch(() => {});
        report(surface);
      }
      if (p.aspect !== state.aspect) {
        state.aspect = p.aspect;
        report(surface);
      }
    },
    detach(surface) {
      const state = surface.pose;
      clearTimeout(state.timer);
      if (state.view) {
        const id = surface.params?.sceneId;
        if (id && LIVE.get(id) === state.view) LIVE.delete(id);
        state.view.dispose();
      }
      delete surface.pose;
    },
  },
};

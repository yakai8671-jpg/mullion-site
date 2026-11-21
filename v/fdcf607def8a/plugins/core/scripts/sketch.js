/* A pad drawn on with the pointer. A widget: it owns its DOM, so it gets
 * mount/unmount instead of render. The strokes it draws still live in the
 * list property it is bound to. Moved from shell/controls (BUILT_IN);
 * docs/core-controls-inventory.md. */

// The strokes a sketch pad holds: the property's value, which is data -- an
// array of strokes, each an array of points -- and not a list of values.
// The shell's way to how things look (core.look), taken when the control is made.
let look;

function strokesOf(desc) {
  const value = desc.property.get();
  // Only what is a stroke -- a list of [x, y] -- is drawn: a value that is
  // something else, whoever wrote it, is no reason for the pad to throw.
  const point = (one) => Array.isArray(one) && Number.isFinite(one[0]) && Number.isFinite(one[1]);
  return Array.isArray(value) ? value.filter((stroke) => Array.isArray(stroke) && stroke.every(point)) : [];
}

function paintSketch(canvas, state) {
  const host = canvas.parentElement;
  const width = Math.max(1, Math.round(host.clientWidth));
  const height = Math.max(1, Math.round(host.clientHeight));
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
    canvas.width = width * dpr;
    canvas.height = height * dpr;
  }
  look.set(canvas, { width: `${width}px` });
  look.set(canvas, { height: `${height}px` });

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = look.read(canvas, "color").color;
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const draw = (stroke) => {
    if (!stroke || stroke.length < 2) return;
    ctx.beginPath();
    stroke.forEach(([x, y], i) => {
      const px = x * width;
      const py = y * height;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  };

  state.strokes.forEach(draw);
  draw(state.drawing);
}

function sketch({ core }) {
  ({ look } = core);
  return {
    mount(host, desc, onChange) {
      host.classList.add("mu-sketch");
      const canvas = document.createElement("canvas");
      host.append(canvas);

      const state = { strokes: strokesOf(desc), drawing: null, onChange };
      host.__sketch = state;

      const point = (event) => {
        const rect = canvas.getBoundingClientRect();
        return [
          Math.min(1, Math.max(0, (event.clientX - rect.left) / (rect.width || 1))),
          Math.min(1, Math.max(0, (event.clientY - rect.top) / (rect.height || 1))),
        ];
      };

      state.onPointerDown = (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        canvas.setPointerCapture(event.pointerId);
        state.drawing = [point(event)];
        paintSketch(canvas, state);
      };
      state.onPointerMove = (event) => {
        if (!state.drawing) return;
        state.drawing.push(point(event));
        paintSketch(canvas, state);
      };
      state.onPointerUp = () => {
        if (!state.drawing) return;
        // Only a finished stroke reaches the property -- mid-drag points
        // would rewrite the layout file on every pointer move.
        const stroke = state.drawing;
        state.drawing = null;
        if (stroke.length > 1) state.onChange([...state.strokes, stroke]);
        else paintSketch(canvas, state);
      };

      canvas.addEventListener("pointerdown", state.onPointerDown);
      canvas.addEventListener("pointermove", state.onPointerMove);
      canvas.addEventListener("pointerup", state.onPointerUp);
      canvas.addEventListener("pointercancel", state.onPointerUp);

      state.observer = new ResizeObserver(() => paintSketch(canvas, state));
      state.observer.observe(host);
      paintSketch(canvas, state);
    },

    update(host, desc) {
      const state = host.__sketch;
      if (!state) return;
      state.strokes = strokesOf(desc);
      paintSketch(host.querySelector("canvas"), state);
    },

    unmount(host) {
      const state = host.__sketch;
      if (!state) return;
      state.observer.disconnect();
      const canvas = host.querySelector("canvas");
      canvas.removeEventListener("pointerdown", state.onPointerDown);
      canvas.removeEventListener("pointermove", state.onPointerMove);
      canvas.removeEventListener("pointerup", state.onPointerUp);
      canvas.removeEventListener("pointercancel", state.onPointerUp);
      delete host.__sketch;
    },
  };
}

export const controls = { sketch };

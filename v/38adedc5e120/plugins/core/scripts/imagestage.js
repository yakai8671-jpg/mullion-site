/* imagestage: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * What a run made, the way promptmanager shows it: a dark stage, and on
 * it a canvas the shape of the output -- the size the run was asked for
 * until there is a picture, then the picture's own -- over a checkerboard,
 * so what a background removal took away shows as missing rather than as
 * white. Nothing there yet, it says what will be, and how big. Several
 * pictures share the stage as a grid; one clicked fills it, and the round
 * buttons in the corner go back to the grid or open it in a tab.
 *
 * It owns its DOM because fitting the canvas is a measurement: the stage
 * is watched, and the canvas redrawn to the largest box of that shape
 * that fits whenever the stage changes size.
 *
 * `emptyAction` is a button in the middle of the empty canvas -- what
 * makes something to show, promptmanager's way -- and `onClear` puts a
 * round close button in the corner of what is shown, to take it away
 * again. Both are read off the descriptor when pressed, so a redraw that
 * changes nothing on screen still hands them the latest closure.
 *
 * `paged`: a list of pictures shown one at a time, the way a list is turned
 * through its pages: a bar of first / previous / n of N / next / last. The
 * stage draws that bar itself on top unless it is the body of an image card
 * (`bare`), which puts it in its own card bar (state.pager).
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let locate, t, look;

// Whether an output address is a video rather than a picture. Asked of the
// file's name (media.js reads it off the address) because a run's result is a
// reference to a file and nothing else says what kind.
export function isVideoSrc(src) {
  const found = locate(src);
  return Boolean(found) && found.media === "video";
}

// A picture on its way: its box says so until it has arrived (or failed
// to), with the words in the box's data-loading for the stylesheet.
function loadingWhile(box, media, loading, event = "load") {
  if (!box) return;
  box.dataset.loading = t("mu.value.loading");
  box.classList.toggle("mu-is-loading", loading);
  if (!loading) return;
  const done = () => box.classList.remove("mu-is-loading");
  media.addEventListener(event, done, { once: true });
  media.addEventListener("error", done, { once: true });
}

function imagestage({ core, card }) {
  ({ locate, t, look } = core);
  const hooks = {
    mount(host, desc) {
      host.classList.add("mu-imagestage");
      const canvas = document.createElement("div");
      canvas.className = "mu-imagestage-canvas";
      const actions = document.createElement("div");
      actions.className = "mu-imagestage-actions";
      // The stage's own pager bar, when it is paged and no card around it has one.
      const pager = card.pager();
      pager.classList.add("mu-imagestage-pager");
      pager.hidden = true;
      host.append(canvas, actions, pager);

      const state = { desc, zoom: null, natural: null, key: "" };
      // Paints the pager of a paged stage into `row` (a card bar row); whether there is one to paint.
      state.pager = (row) => {
        const count = (state.images || []).length;
        if (!state.desc.params.paged || count < 2) return false;
        card.paintPager(row, (state.zoom ?? 0) + 1, count, (index) => {
          state.zoom = index;
          state.natural = null;
          hooks.update(host, state.desc);
          if (state.onTurn) state.onTurn();
        });
        return true;
      };
      host.__stage = state;
      state.fit = () => {
        const p = state.desc.params;
        const grid = state.images.length > 1 && state.zoom === null;
        if (grid) {
          look.set(canvas, { width: "100%" });
          look.set(canvas, { height: "100%" });
          return;
        }
        const [w, h] = state.natural || [Number(p.width) || 1024, Number(p.height) || 1024];
        // The room inside the stage's border, not its outside: measured by
        // the bounding box, the canvas came out a border wider and taller
        // than the stage and stuck out past it by a pixel.
        const room = { width: host.clientWidth, height: host.clientHeight };
        // Not laid out yet: guessing from zero would write a 1px canvas and
        // make it jump on the next redraw. The observer calls again.
        if (room.width <= 0 || room.height <= 0) return;
        const ratio = w / h;
        const wide = room.width / room.height > ratio;
        look.set(canvas, { width: `${wide ? room.height * ratio : room.width}px` });
        look.set(canvas, { height: `${wide ? room.height : room.width / ratio}px` });
      };
      state.observer = new ResizeObserver(() => state.fit());
      state.observer.observe(host);
      hooks.update(host, desc);
    },

    update(host, desc) {
      const state = host.__stage;
      if (!state) return;
      state.desc = desc;
      const p = desc.params;
      const images = (Array.isArray(p.images) ? p.images : []).filter(Boolean);
      if (state.zoom !== null && state.zoom >= images.length) state.zoom = null;
      // Paged: always one picture, the first until turned.
      if (p.paged && images.length && state.zoom === null) state.zoom = 0;
      host.classList.toggle("is-filling", Boolean(p.fill));

      // Redrawn only when something it shows changed: an item refreshes on
      // every edit anywhere, and rebuilding the pictures each time would
      // make them flicker as they are decoded again.
      const act = p.emptyAction || null;
      const overlay = typeof p.overlay === "string" ? p.overlay : "";
      const key = JSON.stringify([
        images, overlay, Boolean(state.overlayOn), state.zoom, p.width, p.height, p.showSize, p.empty, p.busy,
        act && [act.label, act.title, Boolean(act.disabled)], Boolean(p.onClear), p.clearTitle, Boolean(p.bare), Boolean(p.paged),
      ]);
      if (key === state.key) return;
      if (JSON.stringify(images) !== JSON.stringify(state.images || [])) state.natural = null;
      state.key = key;
      state.images = images;

      const [canvas, actions, pager] = host.children;
      pager.hidden = !(!p.bare && state.pager(pager));
      host.classList.toggle("has-pager", !pager.hidden);
      canvas.replaceChildren();
      actions.replaceChildren();
      host.classList.toggle("has-results", images.length > 0);
      host.classList.toggle("is-busy", Boolean(p.busy));

      const shown = state.zoom !== null ? [images[state.zoom]] : images;
      if (images.length) {
        const grid = document.createElement("div");
        grid.className = shown.length > 1 ? "mu-imagestage-results is-grid" : "mu-imagestage-results";
        shown.forEach((src, index) => {
          // A video on its own sits in a plain box: its controls are
          // buttons, and a button cannot hold buttons.
          const cell = document.createElement(shown.length === 1 && isVideoSrc(src) ? "div" : "button");
          if (cell.tagName === "BUTTON") cell.type = "button";
          cell.className = "mu-imagestage-result";
          // A video is drawn as one: playing, looping, silent -- what a
          // run made is looked at over and over while deciding whether to
          // keep it. Controls only when it fills the stage; in a grid a
          // click is what zooms, and the controls would take it.
          const video = isVideoSrc(src);
          const img = document.createElement(video ? "video" : "img");
          loadingWhile(cell, img, true, video ? "loadeddata" : "load");
          img.src = src;
          if (video) {
            Object.assign(img, { autoplay: true, loop: true, muted: true, playsInline: true, controls: shown.length === 1 });
          } else {
            img.alt = "";
            img.decoding = "async";
          }
          img.draggable = false;
          // One picture sets the canvas to its own shape once it is known.
          if (shown.length === 1) {
            img.addEventListener(video ? "loadedmetadata" : "load", () => {
              state.natural = video ? [img.videoWidth, img.videoHeight] : [img.naturalWidth, img.naturalHeight];
              state.fit();
            });
          }
          cell.append(img);
          if (overlay && shown.length === 1 && !video) {
            const over = document.createElement("img");
            over.className = "mu-imagestage-overlay";
            over.src = overlay;
            over.alt = "";
            over.decoding = "async";
            over.draggable = false;
            over.hidden = !state.overlayOn;
            cell.classList.add("has-overlay");
            cell.append(over);
          }
          if (shown.length > 1) {
            cell.title = t("mu.action.zoomImage");
            cell.addEventListener("click", (event) => {
              event.stopPropagation();
              state.zoom = index;
              state.natural = null;
              hooks.update(host, state.desc);
            });
          }
          grid.append(cell);
        });
        canvas.append(grid);

        const action = (icon, title, run) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "mu-round-btn";
          button.title = title;
          button.setAttribute("aria-label", title);
          button.append(Object.assign(document.createElement("i"), { className: `bi bi-${icon}` }));
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            run();
          });
          actions.append(button);
        };
        if (overlay && shown.length === 1 && !isVideoSrc(shown[0])) {
          action("layers-half", t("mu.action.overlayImage"), () => {
            state.overlayOn = !state.overlayOn;
            hooks.update(host, state.desc);
          });
          actions.lastElementChild.classList.toggle("is-active", Boolean(state.overlayOn));
          actions.lastElementChild.setAttribute("aria-pressed", String(Boolean(state.overlayOn)));
        }
        if (state.zoom !== null && !p.paged) {
          action("grid-3x3-gap", t("mu.action.backToGrid"), () => {
            state.zoom = null;
            hooks.update(host, state.desc);
          });
        }
        // `bare`: a card around the stage has these on its header instead.
        if (p.onClear) {
          action("x-lg", p.clearTitle || t("mu.action.clearOutput"), () => {
            const clear = state.desc.params.onClear;
            if (clear) clear();
          });
          actions.lastElementChild.classList.add("is-danger");
        }
      } else {
        const empty = document.createElement("div");
        empty.className = "mu-imagestage-empty";
        empty.append(Object.assign(document.createElement("i"), { className: "bi bi-image mu-imagestage-icon" }));
        if (p.showSize !== false) {
          empty.append(
            Object.assign(document.createElement("span"), {
              className: "mu-imagestage-size",
              textContent: `${Number(p.width) || 1024} × ${Number(p.height) || 1024}`,
            })
          );
        }
        empty.append(
          Object.assign(document.createElement("span"), { className: "mu-imagestage-words", textContent: p.empty || t("mu.value.imageHere") })
        );
        if (act) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "mu-imagestage-run";
          button.textContent = act.label;
          button.title = act.title || act.label;
          button.disabled = Boolean(act.disabled);
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            const now = state.desc.params.emptyAction;
            if (now && now.run) now.run();
          });
          empty.append(button);
        }
        canvas.append(empty);
      }
      state.fit();
    },

    unmount(host) {
      const state = host.__stage;
      if (!state) return;
      state.observer.disconnect();
      delete host.__stage;
    },
  };
  return hooks;
}

export const controls = { imagestage };

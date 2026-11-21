/* imagebox: moved from shell/controls (BUILT_IN) as it was; docs/core-controls-inventory.md.
 * An image property: the picture itself, and a way to put one in. The
 * file picker reads the file here, in the browser, into the value -- the
 * picture is data, so taking one needs no filesystem permission and the
 * file can be gone afterwards. Too large a picture is refused with a
 * note rather than written and then refused by the library.
 *
 * Laid out the way promptmanager's image blocks are: with nothing in it,
 * one dashed button across the whole width that says what it does; with
 * a picture, the picture itself, with a round button to take it away
 * that shows when the pointer is over it. A file dropped anywhere on it
 * is taken the same as one picked.
 *
 * `compact` is the one-line form, for a property table: a small button,
 * a thumbnail and the note, side by side.
 */

// What of the shell it draws with, taken from the core it is handed (plugins.js OPEN / CORE_OPEN).
let blobToDataUrl, describeImage, formatBytes, t;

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

function imagebox({ core }) {
  ({ blobToDataUrl, describeImage, formatBytes, t } = core);
  const hooks = {
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-imagebox";

      const file = document.createElement("input");
      file.type = "file";
      file.accept = "image/*";
      file.hidden = true;

      const drop = document.createElement("button");
      drop.type = "button";
      drop.className = "mu-imagebox-drop";
      drop.append(
        Object.assign(document.createElement("i"), { className: "bi bi-upload" }),
        Object.assign(document.createElement("span"), { className: "mu-imagebox-drop-label" })
      );
      drop.addEventListener("click", (event) => {
        event.stopPropagation();
        file.click();
      });

      const preview = document.createElement("div");
      preview.className = "mu-imagebox-preview";
      const img = document.createElement("img");
      img.className = "mu-imagebox-img";
      img.draggable = false;
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "mu-round-btn is-danger mu-imagebox-clear";
      clear.title = t("mu.action.clearImage");
      clear.setAttribute("aria-label", t("mu.action.clearImage"));
      clear.append(Object.assign(document.createElement("i"), { className: "bi bi-x-lg" }));
      clear.addEventListener("click", (event) => {
        event.stopPropagation();
        onChange("");
      });
      preview.append(img, clear);

      const note = document.createElement("span");
      note.className = "mu-imagebox-note";

      const hold = (text) => {
        note.textContent = text;
        wrap.__noteHeld = true;
      };
      const take = async (chosen) => {
        if (!chosen) return;
        // Read off the element: the descriptor this was rendered with may be
        // many redraws old by the time a file is chosen.
        const limit = wrap.__maxBytes;
        if (limit && chosen.size > limit) {
          return hold(t("mu.value.imageTooLarge", { size: formatBytes(chosen.size), max: formatBytes(limit) }));
        }
        if (chosen.type && !chosen.type.startsWith("image/")) {
          return hold(t("mu.value.notAnImage", { name: chosen.name }));
        }
        try {
          wrap.__noteHeld = false;
          onChange(await blobToDataUrl(chosen, chosen.name));
        } catch (error) {
          hold(error.message || String(error));
        }
      };
      file.addEventListener("change", () => {
        const chosen = file.files && file.files[0];
        file.value = "";
        take(chosen);
      });

      // Files only: a window's handle being dragged across is text, and is
      // the layout's business, not this box's.
      const carriesFile = (event) =>
        Boolean(event.dataTransfer && [...event.dataTransfer.types].includes("Files"));
      wrap.addEventListener("dragover", (event) => {
        if (!carriesFile(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        wrap.classList.add("is-dragover");
      });
      wrap.addEventListener("dragleave", () => wrap.classList.remove("is-dragover"));
      wrap.addEventListener("drop", (event) => {
        if (!carriesFile(event)) return;
        event.preventDefault();
        wrap.classList.remove("is-dragover");
        take(event.dataTransfer.files[0]);
      });

      wrap.append(drop, preview, note, file);
      hooks.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      const src = desc.property.src ? desc.property.src() : desc.value || "";
      const facts = desc.property.facts();
      const compact = Boolean(desc.params.compact);
      el.__maxBytes = desc.property.maxBytes();
      el.classList.toggle("is-compact", compact);
      el.classList.toggle("has-image", Boolean(src));

      const label = el.querySelector(".mu-imagebox-drop-label");
      const wanted = t(compact ? "mu.action.pickImage" : "mu.action.uploadImage");
      if (label.textContent !== wanted) label.textContent = wanted;

      const img = el.querySelector(".mu-imagebox-img");
      // Compared as written: img.src is absolute, and setting it again would
      // decode the picture again on every redraw.
      if (img.getAttribute("src") !== src) {
        // Said while it arrives: a picture put back from the history or a
        // preset can take a while, and an old one sitting there meanwhile
        // looks like nothing happened.
        loadingWhile(img.parentElement, img, Boolean(src));
        if (src) img.setAttribute("src", src);
        else img.removeAttribute("src");
      }

      const note = el.querySelector(".mu-imagebox-note");
      // A refusal stays until something else happens to the value.
      if (el.__noteHeld && el.__lastSrc === src) return;
      el.__noteHeld = false;
      el.__lastSrc = src;
      const text = facts ? describeImage(facts) : compact ? t("mu.value.noImage") : "";
      if (note.textContent !== text) note.textContent = text;
    },
  };
  return hooks;
}

export const controls = { imagebox };

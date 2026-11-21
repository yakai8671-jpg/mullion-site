/* A list of pictures as an input: the pictures as tiles -- each with a grip
 * of its own that carries it as a picture, and its remove -- and the way to
 * more: upload (several at once), or files dropped on the list. The list's
 * own grip, in its header, carries all of them as a list. Anything that is a
 * list of pictures (`list:picture`) is edited with this. Moved from
 * shell/controls (BUILT_IN); docs/core-controls-inventory.md. */
function imagelistinput({ core, card }) {
  const { ICONS, t, listCard, attachPort, portLink, unlinkPort, fitCardHead } = core;
  const hooks = {
    // Draws as a card, and has no header to put a name in (see unnamedCardsIn).
    cardName: () => "",
    render(desc) {
      const grid = Object.assign(document.createElement("div"), { className: "mu-imagelist" });
      const wrap = listCard(grid, { key: `imagelist:${desc.key || ""}` });
      const head = wrap.firstElementChild;
      const upload = card.button({ icon: ICONS.upload || "upload", primary: true, className: "mu-imagelist-upload" });
      head.insertBefore(upload, head.querySelector(":scope > .mu-card-gap"));
      const file = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", multiple: true, hidden: true });
      wrap.append(file);
      const empty = Object.assign(document.createElement("div"), { className: "mu-imagelist-empty" });
      grid.append(empty);

      const take = async (files) => {
        const current = wrap.__desc;
        const added = [];
        for (const chosen of Array.from(files || [])) {
          if (!chosen || !/^image\//.test(chosen.type)) continue;
          const dataUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => resolve("");
            reader.readAsDataURL(chosen);
          });
          if (!dataUrl) continue;
          const kept =
            current.api && current.api.store && current.api.store.keepFile ? await current.api.store.keepFile(dataUrl).catch(() => dataUrl) : dataUrl;
          added.push({ id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, src: kept });
        }
        if (added.length) current.property.set([...current.property.items(), ...added]);
      };
      upload.addEventListener("click", (event) => {
        event.stopPropagation();
        file.click();
      });
      file.addEventListener("change", () => {
        take(file.files);
        file.value = "";
      });
      grid.addEventListener("dragover", (event) => {
        if (event.dataTransfer && [...event.dataTransfer.types].includes("Files")) event.preventDefault();
      });
      grid.addEventListener("drop", (event) => {
        const files = event.dataTransfer && event.dataTransfer.files;
        if (!files || !files.length) return;
        event.preventDefault();
        take(files);
      });
      wrap.__parts = { grid, upload, empty, tiles: new Map() };
      update(wrap, desc);
      return wrap;
    },
    update(wrap, desc) {
      wrap.__desc = desc;
      const { grid, upload, empty, tiles } = wrap.__parts;
      const items = desc.property.items();
      const item = desc.property && desc.property.item;
      const base = desc.params.port || (item ? { item: item.id, key: desc.property.key } : null);
      const readonly = Boolean(desc.readonly);
      attachPort(wrap, wrap.__grip, base);
      wrap.__grip.title = t("mu.port.grip");
      upload.hidden = readonly;
      upload.lastElementChild.textContent = t("mu.action.addPictures");
      upload.title = t("mu.action.addPicturesTitle");
      empty.textContent = t("mu.value.noPictures");
      empty.hidden = items.length > 0;

      const keep = new Set();
      const nodes = items.map((one) => {
        keep.add(one.id);
        let tile = tiles.get(one.id);
        if (!tile) {
          const box = Object.assign(document.createElement("div"), { className: "mu-imagelist-tile" });
          const img = Object.assign(document.createElement("img"), { alt: "", draggable: false });
          const grip = card.grip("mu-imagelist-grip");
          const remove = card.button({ icon: ICONS.close || "x", className: "mu-imagelist-remove" });
          box.append(img, grip, remove);
          tile = { box, img, grip, remove, id: one.id };
          tiles.set(one.id, tile);
        }
        if (tile.img.getAttribute("src") !== one.src) tile.img.setAttribute("src", one.src);
        attachPort(tile.box, tile.grip, base ? { ...base, path: [...(base.path || []), one.id] } : null);
        tile.grip.title = t("mu.port.grip");
        tile.remove.hidden = readonly;
        tile.remove.title = t("mu.action.discard");
        tile.remove.onclick = (event) => {
          event.stopPropagation();
          // What is linked would be written back at the next redraw, so
          // taking a picture out stops the following first.
          if (base && portLink(base)) unlinkPort(base);
          wrap.__desc.property.set(wrap.__desc.property.items().filter((other) => other.id !== one.id));
        };
        return tile.box;
      });
      for (const id of [...tiles.keys()]) if (!keep.has(id)) tiles.delete(id);
      const wanted = [...nodes, empty];
      const settled = grid.childNodes.length === wanted.length && wanted.every((node, i) => grid.childNodes[i] === node);
      if (!settled) grid.replaceChildren(...wanted);
      fitCardHead(wrap.firstElementChild);
    },
  };
  const update = (...args) => hooks.update(...args);
  return hooks;
}

export const controls = { imagelistinput };

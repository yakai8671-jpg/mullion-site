// A shared card for a carried value or an entry that exposes heldValue().
const shownAs = (kind, valueTypes = {}) => {
  const types = Object.entries(valueTypes);
  const found = types.find(([, def]) => def.stash === kind) || types.find(([, def]) => def.port === kind);
  if (found) return { type: found[0] };
  // A number or a switch is carried as itself: no type says it is its kind.
  return kind === "number" || kind === "boolean" ? { type: kind } : null;
};
const el = (tag, className, props = {}) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return Object.assign(node, props);
};
const isVideo = (src) => /^data:video\//i.test(src || "") || /\.(webm|mp4|m4v|mov)($|[?&#])/i.test(src || "");

export const controls = {
  valuecard: (api) => {
    const fw = api || {};
    const core = fw.core || {};
    const t = fw.t || core.t || ((k) => k);

    // A thing put down on a board is the whole entry ({ id, kind, value }); the shell's preset maker
    // gives the card a bare value and says its kind.
    const asked = new Set();
    function openPresets(card, shown, anchor) {
      const held = () => card.__desc.property.heldValue();
      const def = fw.valueTypes?.[shown.type];
      const desc = fw.describe(
        { type: shown.type, read: () => held().value, write: (_api, value) => card.__onChange && card.__onChange({ ...held(), value }) },
        { api: card.__desc.api, key: `${card.__desc.key}:presets`, label: def?.label ? t(def.label) : shown.type }
      );
      core.openValuePicker(desc, anchor);
    }
    function updateCard(card, desc) {
      card.__desc = desc;
      const p = desc.params || {};
      const [head, nameRow, body] = card.children;
      const entry = typeof desc.property?.heldValue === "function" ? desc.property.heldValue() : null;
      const kind = entry ? entry.kind : p.kind;
      const value = entry ? entry.value : desc.value;
      const shown = entry ? shownAs(kind, fw.valueTypes) : { type: desc.type };
      const empty = p.empty || (entry && !shown ? t("mu.value.unknownKind", { kind }) : "");
      const onDiscard = p.discard ? () => p.discard({ id: entry?.id }) : p.onDiscard;
      // A thing on a board has its type's presets: the chooser over the value it holds.
      const presets = entry && shown ? (anchor) => openPresets(card, shown, anchor) : null;
      card.__onDiscard = onDiscard;
      card.classList.toggle("is-bare", Boolean(p.bare));
      if (head) head.hidden = Boolean(p.bare);
      if (p.sink) {
        core.attachSink?.(card, p.sink);
      } else {
        card.classList.remove("mu-port-sink");
        card.__sink = null;
      }
      const def = (shown && fw.valueTypes && fw.valueTypes[shown.type]) || {};
      const caption = !kind && empty ? desc.label : def.label ? t(def.label) : kind || "";
      if (nameRow) {
        nameRow.hidden = !p.onName || Boolean(p.bare);
        const nameField = nameRow.firstElementChild;
        if (nameField) {
          nameField.placeholder = caption;
          if (document.activeElement !== nameField && nameField.value !== String(p.name || "")) nameField.value = String(p.name || "");
        }
      }
      // Its size, by where it stands (the shell's placeKey); by its port or key where that is not known.
      const key = desc.place ? `scratch:${desc.place}` : p.port ? core.portKey?.(p.port, "scratch") : `scratch:${desc.key}`;
      card.__key = key;
      const shrunk = !p.bare && core.cardIsShrunk?.(key);
      core.setCardSizeClass?.(card, shrunk);
      fw.card?.syncHead?.(card, card.__parts, {
        port: p.port && typeof p.port === "object" ? p.port : null,
        name: caption,
        presets,
        onDiscard,
        size: {
          full: !shrunk,
          title: t(shrunk ? "mu.action.growCard" : "mu.action.shrinkCard"),
          toggle: () => {
            core.setCardShrunk?.(key, !shrunk);
            updateCard(card, card.__desc);
          },
        },
      });
      if (head) core.fitCardHead?.(head);

      if (!kind && empty) {
        body.__shown = undefined;
        body.replaceChildren(el("div", "mu-valuecard-said is-empty", { textContent: empty }));
        return;
      }
      if (entry && !shown) {
        body.__shown = undefined;
        body.replaceChildren(el("div", "mu-valuecard-said is-empty", { textContent: empty }));
        return;
      }
      if (kind === "text") {
        let area = body.querySelector(":scope > textarea");
        if (!area) {
          area = el("textarea", "input mu-valuecard-text", { spellcheck: false, rows: 3 });
          area.addEventListener("input", () => {
            const current = typeof card.__desc?.property?.heldValue === "function" ? card.__desc.property.heldValue() : null;
            if (card.__onChange) card.__onChange(current ? { ...current, value: area.value } : area.value);
          });
          body.replaceChildren(area);
        }
        area.readOnly = Boolean(desc.readonly);
        if (document.activeElement !== area && area.value !== String(value ?? "")) area.value = String(value ?? "");
        return;
      }
      const media = kind === "image" || kind === "video";
      // What the type says of the value: its picture and how it reads.
      const reading = !media && shown.type && fw.describe ? fw.describe({ type: shown.type, read: () => value, readonly: true }, { api: desc.api, key: `${desc.key}:reading` }).property : null;
      const picture = media ? value : reading && reading.src ? reading.src() : "";
      const said = media ? "" : core.portConvert?.(value, kind, "text") ?? (reading && reading.format ? reading.format() : "");
      if (media && p.settle && desc.property?.needsSettling?.() && !asked.has(value)) {
        asked.add(value);
        p.settle();
      }
      const shownKey = JSON.stringify([picture, said]);
      if (body.__shown === shownKey) return;
      body.__shown = shownKey;
      const parts = [];
      if (picture) {
        const mediaEl = isVideo(picture)
          ? el("video", "", { src: picture, muted: true, loop: true, autoplay: true, playsInline: true })
          : el("img", "", { src: picture, alt: "", draggable: false });
        const frame = el("div", "mu-valuecard-picture");
        frame.append(mediaEl);
        parts.push(frame);
      }
      if (said) parts.push(el("div", "mu-valuecard-said", { textContent: String(said) }));
      if (!parts.length) parts.push(el("div", "mu-valuecard-said is-empty", { textContent: t("mu.value.nothingIn") }));
      body.replaceChildren(...parts);
    }

    return {
      render(desc, onChange) {
        const card = fw.card.frame("mu-valuecard");
        const parts = fw.card?.buildHead?.("mu-valuecard", {
          onDiscard: () => card.__onDiscard && card.__onDiscard(),
        }) || { head: el("div", "mu-card-head") };
        const head = parts.head;
        card.__parts = parts;
        const nameRow = el("div", "mu-valuecard-name");
        const name = el("input", "input mu-prop-input", { type: "text", spellcheck: false });
        nameRow.append(name);
        name.addEventListener("change", () => {
          if (card.__desc?.params?.onName) card.__desc.params.onName(name.value.trim());
        });
        name.addEventListener("keydown", (event) => {
          if (event.key === "Enter") name.blur();
        });
        const body = el("div", "mu-valuecard-body");
        card.append(head, nameRow, body);
        card.__onChange = onChange;
        updateCard(card, desc);
        return card;
      },
      update: updateCard,
    };
  },
};

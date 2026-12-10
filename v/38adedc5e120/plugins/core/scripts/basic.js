/* The shell's small controls: a value said in a line, a button that hands
 * its press on, a list of checks. Moved from shell/controls (BUILT_IN) as
 * they were; docs/core-controls-inventory.md. */

const el = (tag, className, props = {}) => Object.assign(document.createElement(tag), className ? { className } : {}, props);

// A short value said in a bar, with nothing to change: "3/12" between the buttons that move
// through pages. `title` says what it is.
function readout() {
  const update = (span, desc) => {
    const p = desc.params;
    if (span.textContent !== String(p.text ?? "")) span.textContent = String(p.text ?? "");
    span.title = p.title || "";
  };
  return {
    render(desc) {
      const span = el("span", "mu-prop-static mu-readout");
      update(span, desc);
      return span;
    },
    update,
  };
}

// A few sentences in the body: wrapped to its width, no box of their own.
function prose() {
  const update = (box, desc) => {
    const text = String(desc.params.text ?? "");
    if (box.textContent !== text) box.textContent = text;
    // "center": a line or two in the middle of its place (a tile-like card's name).
    box.classList.toggle("is-center", desc.params.align === "center");
  };
  return {
    render(desc) {
      const box = el("p", "mu-prose");
      update(box, desc);
      return box;
    },
    update,
  };
}

// A few short names as pills, to read at a glance: [{label, title?}].
function badgelist() {
  const update = (box, desc) => {
    const list = Array.isArray(desc.params.badges) ? desc.params.badges : [];
    const same = box.children.length === list.length && list.every((one, i) => box.children[i].textContent === String(one.label ?? ""));
    if (!same) box.replaceChildren(...list.map((one) => el("span", "mu-badge", { textContent: String(one.label ?? ""), title: one.title || String(one.label ?? "") })));
  };
  return {
    render(desc) {
      const box = el("div", "mu-badges");
      update(box, desc);
      return box;
    },
    update,
  };
}

// A property to be picked off an app on screen: a dashed button like a
// list's add, which hands the press to whoever asked (`onPick`) -- who
// covers the controls with guides and takes the answer. Once picked (`badge`, with `text` beside it), what is picked
// stands in one line as a layer's picked node does: its card (pressed, picked again) and a button that lets it go
// (`onClear`).
function propertypick({ core, card }) {
  const { t } = core;
  const make = (tag, className, props) => Object.assign(document.createElement(tag), { className, ...props });
  const pick = (host, anchor) => {
    const now = host.__desc && host.__desc.params.onPick;
    if (now) now(anchor);
  };
  const draw = (host) => {
    const p = host.__desc.params;
    const label = p.label || "";
    if (!p.badge) {
      const button = card.button({ add: true, icon: "cursor", label: label || " ", className: "mu-nodecard-add mu-propertypick", run: (anchor) => pick(host, anchor) });
      button.title = p.title || label;
      host.replaceChildren(button);
      return;
    }
    const side = card.buildSide("mu-layer-node mu-layernode");
    const row = make("div", "mu-layer-row");
    row.append(make("span", "mu-layer-badge", { textContent: p.badge }), make("span", "mu-layer-text mu-inforow-text", { textContent: p.text || "" }));
    side.body.append(row);
    side.card.title = p.title || label;
    side.card.addEventListener("click", (event) => {
      event.stopPropagation();
      pick(host, side.card);
    });
    const parts = [side.card];
    if (typeof p.onClear === "function") parts.push(card.button({ verb: "release", title: t("mu.block.unpick"), run: () => host.__desc.params.onClear() }));
    host.replaceChildren(...parts);
  };
  return {
    render(desc) {
      const host = make("div", "mu-layernode-host");
      host.__desc = desc;
      draw(host);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      const p = desc.params;
      const sign = JSON.stringify([p.label, p.title, p.badge, p.text, typeof p.onClear === "function"]);
      if (host.__sign === sign) return;
      host.__sign = sign;
      draw(host);
    },
  };
}

//   checks: [{key, label, state: ok|warn|error|checking, summary, detail}]
function checklist({ core }) {
  const { t, hintButton } = core;
  const STATES = {
    ok: "check-circle-fill",
    warn: "exclamation-triangle-fill",
    error: "x-octagon-fill",
    checking: "hourglass-split",
  };
  const update = (list, desc) => {
    const checks = desc.params.checks || [];
    // Keyed, so that a hint somebody opened stays open while the state
    // behind it changes -- which is exactly when it is being read.
    const existing = new Map();
    for (const li of Array.from(list.children)) existing.set(li.dataset.check, li);
    const kept = new Set();
    let cursor = list.firstElementChild;
    for (const check of checks) {
      let li = existing.get(check.key);
      if (!li) {
        li = document.createElement("li");
        li.dataset.check = check.key;
        li.append(el("i", "bi"), el("span", "mu-checklist-name"), el("span", "mu-checklist-said"), hintButton());
      }
      const [icon, name, said, hint] = li.children;
      li.dataset.state = check.state;
      const wanted = `bi bi-${STATES[check.state] || STATES.checking}`;
      if (icon.className !== wanted) icon.className = wanted;
      if (name.textContent !== check.label) name.textContent = check.label;
      if (said.textContent !== check.summary) said.textContent = check.summary;
      // Nothing more to say, nothing to press.
      hint.setHint(check.detail || "", t("mu.checklist.hint", { name: check.label }));
      kept.add(check.key);
      if (li === cursor) cursor = cursor.nextElementSibling;
      else list.insertBefore(li, cursor);
    }
    existing.forEach((li, key) => {
      if (!kept.has(key)) li.remove();
    });
  };
  return {
    render(desc) {
      const list = el("ul", "mu-checklist");
      update(list, desc);
      return list;
    },
    update,
  };
}

// A line of text that only says something: what `say(desc)` gives.
const saying = (say) => () => ({
  render(desc) {
    const span = el("span", "mu-prop-static");
    span.textContent = say(desc);
    return span;
  },
  update(span, desc) {
    const said = say(desc);
    if (span.textContent !== said) span.textContent = said;
  },
});

// The item a reference points at.
const reflabel = saying((desc) => {
  const target = desc.property.target();
  return target ? `${target.id} · ${target.type}` : "—";
});
// How many a list holds; and any value, as its type formats it.
const listcount = saying((desc) => desc.property.format());
const summary = saying((desc) => desc.property.format());

// A value supplies the words and warning state; the shell supplies the presentation.
const detailsummary = () => {
  const update = (host, desc) => {
    const detail = desc.property.summaryDetails() || {};
    host.firstElementChild.textContent = detail.name || "";
    host.lastElementChild.textContent = detail.detail || "";
    host.classList.toggle("has-problems", Boolean(detail.warning));
  };
  return {
    render(desc) {
      const host = el("div", "mu-detail-summary");
      host.append(el("span", "mu-detail-summary-name"), el("span", "mu-detail-summary-meta"));
      update(host, desc);
      return host;
    },
    update,
  };
};

// A thumbnail and the two lines supplied by a value's summary method.
const imagesummary = () => {
  const update = (host, desc) => {
    const summary = desc.property.summary() || {};
    const [picture, text] = host.children;
    picture.hidden = !summary.thumb;
    if (summary.thumb) picture.setAttribute("src", summary.thumb);
    else picture.removeAttribute("src");
    text.firstElementChild.textContent = summary.name || "";
    text.lastElementChild.textContent = summary.detail || "";
  };
  return {
    render(desc) {
      const host = el("div", "mu-image-summary");
      const picture = el("img", "mu-image-summary-picture", { draggable: false, alt: "" });
      const text = el("div", "mu-image-summary-text");
      text.append(el("span", "mu-image-summary-name"), el("span", "mu-image-summary-detail"));
      host.append(picture, text);
      update(host, desc);
      return host;
    }, update,
  };
};

// A thumbnail and text lines supplied by the value.
const mediadetails = () => {
  const update = (host, desc) => {
    const data = desc.property.previewDetails?.() || {};
    const signature = JSON.stringify(data);
    if (host.__signature === signature) return;
    host.__signature = signature;
    const thumb = el("div", "mu-media-details-thumb");
    if (data.thumb) {
      const video = /[?&]filename=[^&]*\.(webm|mp4|m4v|mov|mkv)(&|$)/i.test(data.thumb);
      thumb.append(video ? el("video", "", { src: data.thumb, muted: true, preload: "metadata" }) : el("img", "", { src: data.thumb, alt: "", loading: "lazy" }));
    } else thumb.append(el("i", "bi bi-card-text"));
    const text = el("div", "mu-media-details-text");
    text.append(el("span", "mu-media-details-title", { textContent: data.title || "" }));
    for (const [index, line] of (data.lines || []).entries()) if (line) text.append(el("span", `mu-media-details-line${index ? " is-output" : ""}`, { textContent: line, title: line }));
    host.replaceChildren(thumb, text);
  };
  return { render(desc) { const host = el("div", "mu-media-details"); update(host, desc); return host; }, update };
};

// A compact label and description, with an optional decorative icon.
const inforow = () => {
  const update = (host, desc) => {
    const p = desc.params;
    const [icon, label, text] = host.children;
    icon.hidden = !p.icon;
    icon.title = p.iconTitle || "";
    icon.firstElementChild.className = `bi bi-${p.icon || ""}`;
    label.textContent = p.label || "";
    text.textContent = p.text || "";
  };
  return {
    render(desc) {
      const host = el("div", "mu-inforow");
      // Only an icon: nothing to press.
      const icon = el("span", "mu-inforow-icon");
      icon.append(el("i", "bi"));
      host.append(icon, el("span", "mu-inforow-label"), el("span", "mu-inforow-text"));
      update(host, desc);
      return host;
    }, update,
  };
};

// A grouped dropdown beside an action button.
const choicebutton = ({ core }) => {
  const update = (host, desc) => {
    const p = desc.params;
    host.__params = p;
    const [select, button] = host.children;
    const signature = JSON.stringify([p.groups, p.placeholder]);
    if (select.__signature !== signature) {
      select.__signature = signature;
      select.replaceChildren(el("option", "", { value: "", textContent: p.placeholder || "" }));
      for (const entry of p.groups || []) {
        const group = el("optgroup", "", { label: entry.label || "" });
        for (const option of entry.options || []) group.append(el("option", "", { value: option.value, textContent: option.label }));
        select.append(group);
      }
    }
    // The chosen one is the control's value (options.value is its main value, handed as desc.value).
    select.value = String(desc.value ?? p.value ?? "");
    button.firstElementChild.className = `bi bi-${core.ICONS[p.icon] || p.icon || "hand-index"}`;
    button.lastElementChild.textContent = p.text || "";
    button.title = p.title || "";
    button.classList.toggle("is-active", Boolean(p.active));
    button.classList.toggle("is-empty", Boolean(p.empty));
    host.classList.toggle("is-missing", Boolean(p.warning));
  };
  return {
    render(desc) {
      const host = el("div", "mu-choicebutton");
      const select = el("select", "select mu-choicebutton-select");
      const button = el("button", "mu-item-button mu-choicebutton-button", { type: "button" });
      button.append(el("i", "bi"), el("span", "mu-choicebutton-text"));
      host.append(select, button);
      select.addEventListener("change", () => host.__params.change?.({ key: select.value }));
      button.addEventListener("click", event => { event.stopPropagation(); host.__params.pick?.(); });
      update(host, desc);
      return host;
    }, update,
  };
};

// A selection whose choices arrive from a source; refresh when opened.
const loadedselect = () => {
  // A choice is its value, or { value, label } when what it is called is not what is kept.
  const choiceOf = (one) => (one && typeof one === "object" ? { value: String(one.value ?? ""), label: String(one.label ?? one.value ?? "") } : { value: String(one ?? ""), label: String(one ?? "") });
  const choicesOf = (desc) => (Array.isArray(desc.params.choices) ? desc.params.choices : []).map(choiceOf).filter((one) => one.value);
  const update = (select, desc) => {
    select.__desc = desc;
    const listed = choicesOf(desc);
    const choices = listed.map((one) => one.value);
    const current = String(desc.value || "");
    const shown = listed.length ? listed : current ? [{ value: current, label: current }] : [];
    const signature = JSON.stringify(shown);
    if (select.__signature !== signature) {
      select.__signature = signature;
      select.replaceChildren(...shown.map(({ value, label }) => el("option", "", { value, textContent: label })));
    }
    const chosen = choices.length ? (choices.includes(current) ? current : choices[0]) : current;
    select.value = chosen;
    select.disabled = Boolean(desc.readonly);
    if (choices.length && chosen !== current && !desc.readonly && select.__pending !== chosen) {
      select.__pending = chosen;
      queueMicrotask(() => {
        if (select.__pending !== chosen) return;
        select.__pending = null;
        const latest = select.__desc;
        const available = choicesOf(latest).map((one) => one.value);
        const value = String(latest.value || "");
        if (!latest.readonly && available.includes(chosen) && !available.includes(value)) select.__onChange(chosen);
      });
    }
  };
  return {
    render(desc, onChange) {
      const select = el("select", "input mu-prop-input");
      select.__onChange = onChange;
      // `picked`: an action run after the person picks another one (not when the first is taken by
      // itself); the value is written first. (`change` would run instead of the write.)
      select.addEventListener("change", () => {
        select.__onChange(select.value);
        const picked = select.__desc.params.picked;
        if (picked) queueMicrotask(() => picked());
      });
      select.addEventListener("focus", () => select.__desc.params.refresh?.());
      update(select, desc);
      return select;
    }, update,
  };
};

// Edit the text member of a structured value.
const membertext = ({ core }) => {
  const update = (area, desc) => {
    area.__desc = desc;
    area.readOnly = Boolean(desc.readonly);
    const params = { ...desc.property.params, ...desc.params };
    area.placeholder = params.placeholder ? core.t(params.placeholder) : "";
    area.rows = params.lines || 3;
    const value = String(desc.property.text() ?? "");
    if (document.activeElement !== area && area.value !== value) area.value = value;
  };
  return {
    render(desc) {
      const area = el("textarea", "input mu-prop-note");
      area.addEventListener("input", () => area.__desc.property.setText(area.value));
      update(area, desc);
      return area;
    }, update,
  };
};

// A small, non-interactive picture for a card body.
const picturepreview = () => {
  const update = (host, desc) => {
    const src = desc.params.src || "";
    const image = host.firstElementChild;
    if (image.getAttribute("src") !== src) image.setAttribute("src", src);
  };
  return { render(desc) {
    const host = el("div", "mu-picture-preview");
    host.append(el("img", "", { alt: "" }));
    update(host, desc);
    return host;
  }, update };
};

// Read-only media or text, for the body of a declared card.
let mediaPlayer = null;
const mediaelement = ({ core } = {}) => {
  mediaPlayer = core?.mediaPlayer || null;
  const update = (host, desc) => {
    const p = desc.params;
    const signature = JSON.stringify([p.kind, p.value, p.alt, p.empty]);
    if (host.__signature === signature) return;
    host.__signature = signature;
    const value = p.value || "";
    if (!value) host.replaceChildren(el("div", "mu-mediaelement-empty", { textContent: p.empty || "" }));
    else if (p.kind === "text") host.replaceChildren(el("div", "mu-mediaelement-text", { textContent: value }));
    else if (p.kind === "video") {
      const video = el("video", "mu-mediaelement-media", { src: value, muted: true, loop: true, autoplay: true, playsInline: true, preload: "metadata" });
      video.setAttribute("aria-label", p.alt || "");
      host.replaceChildren(video);
    } else if (p.kind === "audio" && mediaPlayer) {
      const player = mediaPlayer("audio");
      player.setSrc(value);
      host.replaceChildren(player.el);
    } else host.replaceChildren(el("img", "mu-mediaelement-media", { src: value, alt: p.alt || "", draggable: false, loading: "lazy" }));
  };
  return { render(desc) { const host = el("div", "mu-mediaelement"); update(host, desc); return host; }, update };
};

// A brief status line with an optional error state.
const notice = () => {
  const update = (host, desc) => {
    const p = desc.params;
    host.dataset.state = p.error ? "error" : "ok";
    host.firstElementChild.className = `bi bi-${p.error ? "exclamation-triangle" : "check-circle"}`;
    host.lastElementChild.textContent = p.text || "";
  };
  return { render(desc) { const host = el("div", "mu-notice"); host.append(el("i", "bi"), el("span", "")); update(host, desc); return host; }, update };
};

// Text can be read as one line or as weighted pieces.
const textparts = ({ core }) => {
  const update = (host, desc) => {
    const p = desc.params;
    const text = p.text || "";
    const parts = (p.parts || []).filter(one => one.text);
    const cards = p.view === "cards" && parts.length > 0;
    const signature = JSON.stringify([text, parts, cards, p.empty]);
    if (host.__signature === signature) return;
    host.__signature = signature;
    host.classList.toggle("is-empty", !text);
    host.classList.toggle("is-cards", Boolean(text && cards));
    if (!text || !cards) { host.textContent = text || (p.empty ? core.t(p.empty) : ""); return; }
    host.replaceChildren(...parts.map(part => {
      const card = el("span", "mu-textparts-part");
      card.append(el("span", "", { textContent: part.text }));
      if (part.weight !== 1) card.append(el("span", "mu-textparts-weight", { textContent: String(part.weight) }));
      return card;
    }));
  };
  return { render(desc) { const host = el("div", "mu-textparts"); update(host, desc); return host; }, update };
};

// One entry's text, on a line: what its type reads as text (a tag's words, a plain text in a list).
function entrytext() {
  const update = (input, desc) => {
    input.__desc = desc;
    input.readOnly = Boolean(desc.readonly);
    const text = desc.property.text();
    if (document.activeElement !== input && input.value !== text) input.value = text;
  };
  return {
    render(desc) {
      const input = el("input", "input", { type: "text" });
      input.addEventListener("input", () => input.__desc.property.setText(input.value));
      update(input, desc);
      return input;
    },
    update,
  };
}

export const controls = { readout, prose, badgelist, propertypick, checklist, reflabel, listcount, summary, detailsummary, imagesummary, mediadetails, inforow, choicebutton, loadedselect, membertext, picturepreview, mediaelement, notice, textparts, entrytext };

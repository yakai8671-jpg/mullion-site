/* Prompt Editor -- promptmanager's main screen, ported. (Called the
 * Prompt Assembler until 2026-10; the type id is still prompt.assembler.)
 *
 * A prompt is built out of parts. A part is a name and some tags, saved in
 * the library, carrying its own category. A template is a
 * list of slots, and a slot is one part with a weight and a note of which
 * categories to look in when picking another. Assembling is then just:
 * take each slot's part, and
 * join the tags.
 *
 * Two items, because there are two jobs. The document -- the template --
 * lives on `prompt.slots`, which is where it is edited; `prompt.assembler`
 * owns one of those and shows the result. Put the editor in its own window
 * and you have the sidebar-and-preview arrangement of the original, two
 * windows onto one document.
 *
 * The parts a slot holds are copies, not references: a slot is a decision
 * about what to say, and it should not change under you because somebody
 * edited the saved part. Templates are the other way round -- they are saved
 * and loaded as a whole, through the preset control on `slots`.
 */

// What a prompt generator's run is kept as: a line of the run history.
import { keepRun, runKind } from "../workflow/runner.js";
import { coerceTag, coerceTags, newTagId, retag, tagEntries, tagTexts } from "./tags.js";
import { candidateLines, indexOf as tagIndexOf, retrieve, snapAll } from "./rag.js";

export default function createPrompt(api) {
  const { core, describe, describeProperty } = api;
  // How the plugin's values behave, for the plugin's scripts to hand to the shell (`export const types`).
  const typeHooks = {};
  const registerValueType = (id, def) => {
    typeHooks[id] = def;
  };
  const { NODES, row, t } = core;
  const { groupsIn } = api.grouping;

  // ---- the values ------------------------------------------------------
  // Both records are repaired rather than trusted: a value may come from a
  // saved layout, from the database, or from a control mid-edit, and coerce
  // is the one door all three go through.
  const coercePart = (value) => {
    const from = value && typeof value === "object" ? value : {};
    return {
      name: typeof from.name === "string" ? from.name : "",
      tags: coerceTags(from.tags),
      // Which sort of part this is: an expression, a pose. It is in the
      // value because it is a fact about this part, and because the
      // library has nowhere else to put it -- a saved value is addressed
      // by its type and its name and nothing more.
      category: typeof from.category === "string" ? from.category : "",
    };
  };

  // A sentence: the same record as a part with a line of prose where the
  // tags were. For a model that reads language rather than tags -- Wan's
  // umt5, Qwen -- where "a girl walks toward the camera, then waves" says
  // what a list of tags cannot: who does what, in which order.
  const coerceSentence = (value) => {
    const from = value && typeof value === "object" ? value : {};
    return {
      name: typeof from.name === "string" ? from.name : "",
      text: typeof from.text === "string" ? from.text : "",
      category: typeof from.category === "string" ? from.category : "",
    };
  };
  const SENTENCE = "sentence";

  // ---- one prompt ------------------------------------------------------
  // A tag list or a line of text, and how much it weighs. That is all a
  // prompt is now: what was a slot -- a part copied out of the library,
  // the categories to look in for another, a name -- became more than one
  // row could show, and choosing is done elsewhere and carried here (see
  // ports in core.js). The id is what keeps an entry of a list the same
  // entry while the list is reordered, so a link to it stays put.
  const TAGS = "tags";
  const TEXT = "text";
  let promptSeq = 0;
  const newPromptId = () => `p${Date.now().toString(36)}${(promptSeq++).toString(36)}`;
  const splitTags = (line) =>
    String(line ?? "")
      .split(",")
      .map((one) => one.trim())
      .filter(Boolean);

  // Every shape a prompt has been saved in reads: a slot holding a part or
  // a sentence, a shortlist with an index, and this.
  const coerceSlot = (value, fallbackId = "") => {
    const from = value && typeof value === "object" ? value : {};
    let old = from.part && typeof from.part === "object" ? from.part : null;
    if (!old && Array.isArray(from.parts) && from.parts.length) {
      const chosen = Number(from.chosen);
      old = from.parts[Number.isInteger(chosen) && chosen >= 0 && chosen < from.parts.length ? chosen : 0] || null;
    }
    const oldIsText = Boolean(old && typeof old.text === "string" && !Array.isArray(old.tags));
    const kind = from.kind === TEXT || from.kind === SENTENCE || (!from.kind && oldIsText) ? TEXT : TAGS;
    const tags = Array.isArray(from.tags) ? from.tags : old && Array.isArray(old.tags) ? old.tags : [];
    const text = typeof from.text === "string" ? from.text : old && typeof old.text === "string" ? old.text : "";
    const weight = Number(from.weight);
    return {
      id: typeof from.id === "string" && from.id ? from.id : fallbackId,
      kind,
      tags: kind === TAGS ? coerceTags(tags) : [],
      text: kind === TEXT ? text : "",
      weight: Number.isFinite(weight) && weight > 0 ? weight : 1,
    };
  };

  // A list of them, each with an id of its own. One read before it was
  // ever written gets one from its place, which it keeps once written.
  const coercePrompts = (list) => {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).map((raw, index) => {
      const one = coerceSlot(raw, `p${index}`);
      if (!one.id || seen.has(one.id)) one.id = `p${index}`;
      while (seen.has(one.id)) one.id = newPromptId();
      seen.add(one.id);
      return one;
    });
  };

  const promptText = (one) => (one.kind === TEXT ? one.text.trim() : tagTexts(one.tags).join(", "));
  // The tags a prompt says, as entries: a text prompt is the one tag it is.
  const promptTags = (one) => (one.kind === TEXT ? tagEntries([one.text]) : one.tags);
  // What typing into a row does: text is kept as typed, a tag list is the
  // tags the line holds.

  const partName = (part) => {
    if (part && typeof part.text === "string" && !Array.isArray(part.tags)) {
      const one = coerceSentence(part);
      return one.name || one.text || t("prompt.value.empty");
    }
    const one = coercePart(part);
    return one.name || tagTexts(one.tags).join(", ") || t("prompt.value.empty");
  };

  // One prompt part: what it is called, the tags it contributes, and what
  // sort of part it is. All three are in the value, including the name --
  // a slot holds a copy of a part, and a copy that lost its name would be
  // unreadable.
  registerValueType("prompt.part", {
    label: "prompt.vtype.part",
    icon: "tag",
    params: ["default"],
    sample: {
      default: { name: "blue eyes", tags: tagEntries(["blue eyes", "detailed eyes"]), category: "character" },
    },
    // This type divides its own values, and this is the whole of how the
    // shell learns that. Nothing else in Mullion knows what a category is:
    // the picker's filter, the library's listing and the inventory all work
    // from this declaration, which is why they need no prompt-specific code
    // and why the database can stay one flat table.
    groups: {
      label: "prompt.field.category",
      of: (value) => (value && typeof value === "object" ? value.category : ""),
    },
    // The properties a part's value holds. A field keeps how it is shown
    // beside its type: the frame decides that, not the place that uses it.
    // The tags carry no control here: what a tag card needs (a model to write
    // them with, what to start from) comes from where it stands, so
    // presetEditor sets that field up itself.
    fields: {
      name: { type: "string" },
      category: {
        type: "prompt.category",
        control: "preset",
        inner: "textbox",
        placeholder: "prompt.placeholder.category",
      },
      tags: { type: "list", each: { type: "prompt.tag", placeholder: "prompt.placeholder.oneTag" } },
    },
    defaultControl: "taggedrecord",
    // A part carries its own name, so a preset of one is called what the
    // part is called -- the maker asks for no second name.
    presetName: (value) => coercePart(value).name,
    // Made as three rows rather than the compact editor: the name, the
    // category -- with its own presets, so an existing one is picked
    // rather than retyped -- and the tags as a list, one per row.
    presetEditor: (desc) => {
      // A field the part declares, drawn as the property it is.
      const inField = (key, label, params = null) =>
        describeProperty(desc.property.field(key), { key: `${desc.key}-${key}`, label: t(label), params });
      return {
        fields: [
          inField("name", "prompt.field.name"),
          inField("category", "prompt.field.oneCategory"),
          {
            ...inField("tags", "prompt.field.tags", { control: "cardgrid" }),
            // Across the whole screen: two columns of cards in half a row
            // left each tag a quarter of it.
            wide: true,
          },
        ],
      };
    },
    defaultValue: (p) => coercePart(p.default),
    coerce: (value) => coercePart(value),
    format: (value) => partName(value),
    methods: {
      name: (p) => coercePart(p.get()).name,
      setName: (p, name) => p.set({ ...coercePart(p.get()), name: String(name) }),
      // The tags as words, for the chips: setting them again keeps the
      // entry of every word that is still there.
      tags: (p) => tagTexts(coercePart(p.get()).tags),
      setTags: (p, texts) => {
        const part = coercePart(p.get());
        return p.set({ ...part, tags: retag(texts, part.tags) });
      },
      category: (p) => coercePart(p.get()).category,
      categoryChoices: () => groupsIn("prompt.part").map(one => one.id).filter(Boolean),
      setCategory: (p, category) =>
        p.set({ ...coercePart(p.get()), category: String(category || "") }),
      // What this part contributes to the assembled prompt.
      text: (p) => tagTexts(coercePart(p.get()).tags).join(", "),
    },
  });

  // A part's category, as a value of its own: a word, but one that can be
  // kept as a preset and picked from a chooser rather than retyped. What
  // the chooser offers is what is kept of it, and every category parts are
  // already filed under besides -- those exist whether anyone kept them.
  registerValueType("prompt.category", {
    base: "string",
    label: "prompt.vtype.category",
    icon: "bookmark",
    sample: { default: "" },
    presetName: (value) => String(value || ""),
    // The categories parts and sentences are already filed under: one
    // list, since "camera" is a category whichever way it is said.
    offers: () => {
      const seen = new Set();
      return [...groupsIn("prompt.part"), ...groupsIn("prompt.sentence")]
        .filter((one) => one.id && !seen.has(one.id) && seen.add(one.id))
        .map((one) => ({ id: `category:${one.id}`, name: one.label, value: one.id }));
    },
  });

  // ---- a sentence --------------------------------------------------------
  // Saved and grouped the way a part is -- by its own category -- and edited
  // as three rows: a name, a category, and the sentence itself in a box
  // big enough to read it in.
  registerValueType("prompt.sentence", {
    label: "prompt.vtype.sentence",
    icon: "chat-quote",
    params: ["default"],
    sample: {
      default: { name: "slow push-in", text: "The camera slowly pushes in toward her face.", category: "camera" },
    },
    groups: {
      label: "prompt.field.category",
      of: (value) => (value && typeof value === "object" ? value.category : ""),
    },
    defaultControl: "membertext",
    presetName: (value) => coerceSentence(value).name,
    presetEditor: (desc) => {
      const one = () => coerceSentence(desc.property.get());
      const set = (patch) => desc.property.set({ ...one(), ...patch });
      const field = (key, label, spec, read, write) =>
        describe(
          { ...spec, read: () => read(one()), write: (_api, value) => write(value) },
          { api: desc.api, key: `${desc.key}-${key}`, label: t(label) }
        );
      return {
        fields: [
          field("name", "prompt.field.name", { type: "string" }, (v) => v.name, (v) => set({ name: String(v) })),
          field(
            "category",
            "prompt.field.oneCategory",
            { type: "prompt.category", control: "preset", inner: "textbox", placeholder: "prompt.placeholder.category" },
            (v) => v.category,
            (v) => set({ category: String(v || "") })
          ),
          {
            ...field(
              "text",
              "prompt.field.sentence",
              {
                type: "string",
                control: "aidedtext",
                labels: { manual: "prompt.opt.sentenceManual", ai: "prompt.opt.tagsAi", field: "prompt.field.sentence", placeholder: "prompt.placeholder.sentence", instruction: "prompt.placeholder.sentenceInstruction", generating: "prompt.action.generatingSentence", improve: "prompt.action.improveSentence", generate: "prompt.action.generateSentence", noModel: "prompt.status.noModel", noInstruction: "prompt.status.noInstruction", failed: "prompt.status.ollamaFailed", empty: "prompt.status.nothingWritten" },
                // Written by a model from a description, which starts as
                // the preset name and its category -- as a part's tags are.
                instruction: () => [one().name, one().category].filter(Boolean).join(" / "),
                models: async () => ((await desc.api.ollama.status()) || {}).models || [],
                generate: async ({ instruction, model, current }) => {
                  const reply = await desc.api.ollama.generate({
                    model,
                    system: SENTENCE_SYSTEM,
                    prompt: current ? `${instruction}\n\nCurrent text to improve:\n${current}` : instruction,
                    format: SENTENCE_FORMAT,
                  });
                  return sentenceFromResponse(reply && reply.response);
                },
              },
              (v) => v.text,
              (v) => set({ text: String(v ?? "") })
            ),
            wide: true,
          },
        ],
      };
    },
    defaultValue: (p) => coerceSentence(p.default),
    coerce: (value) => coerceSentence(value),
    format: (value) => partName(coerceSentence(value)),
    methods: {
      name: (p) => coerceSentence(p.get()).name,
      setName: (p, name) => p.set({ ...coerceSentence(p.get()), name: String(name) }),
      category: (p) => coerceSentence(p.get()).category,
      setCategory: (p, category) => p.set({ ...coerceSentence(p.get()), category: String(category || "") }),
      text: (p) => coerceSentence(p.get()).text,
      setText: (p, text) => p.set({ ...coerceSentence(p.get()), text: String(text ?? "") }),
    },
  });

  // What the model is asked to do: prose for a model that reads prose. Wan
  // and its kind were trained on captions of video, so what helps is what
  // a caption says -- who, doing what, in which order, how the camera
  // moves -- and not tags, weights or a list.
  const SENTENCE_SYSTEM = [
    "You write one passage of a prompt for a text-to-video / image model that reads natural language (Wan 2.2, Qwen-Image).",
    "The user describes one element of the scene, possibly in Japanese. Write it in English.",
    "Use plain present-tense sentences: the subject, what it does in order, and, if relevant, how the camera moves and the look of the shot.",
    "One to three sentences. No tags, no lists, no weights or brackets, no quotation marks, no preamble.",
    "If a current text is given, rewrite it to follow the user's description, keeping what still fits.",
    "Reply with JSON only: {\"text\": \"...\"}.",
  ].join("\n");

  const SENTENCE_FORMAT = {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
  };

  function sentenceFromResponse(response) {
    const raw = String(response || "").trim();
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          parsed = JSON.parse(match[0]);
        } catch (inner) {
          parsed = null;
        }
      }
    }
    // A model that ignored the format usually still wrote the sentence.
    const text = parsed && typeof parsed.text === "string" ? parsed.text : raw;
    return text.replace(/^["'\s]+|["'\s]+$/g, "").replace(/\s+/g, " ").trim();
  }

  // One prompt (see coerceSlot): a tag list or a line of text, and its
  // weight. Carried as a "prompt"; text or a tag list put into one becomes
  // its content (conversions below).
  registerValueType("prompt.slot", {
    label: "prompt.vtype.slot",
    icon: "chat-left-text",
    port: "prompt",
    identity: "id",
    // A prompt put over one brings its own weight; text or tags put into an
    // entry take the weight the entry already had.
    portWrite: (value, _kind, entry, fromKind) => {
      if (!entry) return value;
      const incoming = coerceSlot(value, entry.id);
      return { ...incoming, id: entry.id, weight: fromKind === "prompt" ? incoming.weight : entry.weight };
    },
    params: ["default"],
    sample: { default: { kind: TAGS, tags: tagEntries(["blue eyes"]), weight: 1 } },
    defaultControl: "prompt.promptline",
    defaultValue: (p) => coerceSlot(p.default, "p0"),
    coerce: (value) => coerceSlot(value, "p0"),
    coerceList: coercePrompts,
    preset: { list: { label: "prompt.vtype.template", icon: "list-columns-reverse" } },
    list: { defaultControl: "listof", presetEditor: (_desc, { itemId }) => ({ control: "listof", itemId }) },
    format: (value) => {
      const one = coerceSlot(value);
      const text = promptText(one) || t("prompt.value.empty");
      return one.weight === 1 ? text : `${text} × ${one.weight}`;
    },
    methods: {
      weight: (p) => coerceSlot(p.get()).weight,
      setWeight: (p, weight) => p.set({ ...coerceSlot(p.get()), weight }),
      text: (p) => promptText(coerceSlot(p.get())),
      kind: (p) => coerceSlot(p.get()).kind,
    },
  });

  // One tag: {id, text}. The id keeps it the same tag while the list around
  // it is edited or carried, which is what lets a tag be a property of its
  // own, with a port of its own. Its one field is its text.
  registerValueType("prompt.tag", {
    label: "prompt.vtype.tag",
    icon: "tag",
    port: "tag",
    identity: "id",
    params: ["default", "placeholder"],
    fields: { text: { type: "string" } },
    sample: { default: { id: "t0", text: "blue eyes" } },
    defaultControl: "entrytext",
    defaultValue: () => ({ id: newTagId(), text: "" }),
    coerce: (value) => coerceTag(value),
    coerceList: coerceTags,
    preset: { list: { label: "prompt.vtype.tags", icon: "tags" } },
    list: { preview: { control: "badges", options: { value: { bind: "value" } } }, each: { placeholder: "prompt.placeholder.oneTag" } },
    format: (value) => coerceTag(value).text || "\u2014",
    methods: {
      text: (p) => coerceTag(p.get()).text,
      setText: (p, text) => p.set({ ...coerceTag(p.get()), text: String(text ?? "") }),
    },
  });

  // What the AI generator is asked for, in words. A type of its own so the
  // descriptions saved as presets are a shelf of their own, not every
  // string in the library.
  registerValueType("prompt.description", {
    base: "string",
    label: "prompt.vtype.description",
    icon: "chat-square-text",
  });

  // A prompt's text, saved on a shelf of its own: what the preset button
  // of a text prompt loads and saves (a tag prompt uses prompt.tags).
  registerValueType("prompt.text", {
    base: "string",
    label: "prompt.vtype.text",
    icon: "text-paragraph",
  });

  // ---- how one kind is read as another ---------------------------------
  // So that the place a value lands does not have to be the same kind as
  // where it came from: a prompt list linked into a run's text prompt is
  // the prompt it adds up to, a line of text pasted into a row is that row's
  // text. One step each; the ids a conversion makes are fixed, so a link
  // through one does not see a new list on every pass.
  {
    const conv = core.registerPortConversion;
    const asPrompt = (kind, body) => ({ id: "p0", kind, tags: [], text: "", weight: 1, ...body });
    conv("list:prompt.tag", "text", (tags) => tagTexts(tags).join(", "));
    conv("text", "list:prompt.tag", (text) => tagEntries(splitTags(text)));
    conv("prompt", "text", (one) => assemble([one], ", "));
    conv("prompt", "list:prompt.tag", (one) => tagEntries(tagTexts(promptTags(coerceSlot(one)))));
    conv("text", "prompt", (text) => asPrompt(TEXT, { text: String(text ?? "") }));
    conv("list:prompt.tag", "prompt", (tags) => asPrompt(TAGS, { tags: coerceTags(tags) }));
    conv("list:prompt.slot", "text", (list) => assemble(list, ", "));
    conv("list:prompt.slot", "list:prompt.tag", (list) => tagEntries(coercePrompts(list).flatMap((one) => tagTexts(promptTags(one)))));
    // One tag, and the words it says.
    conv("tag", "text", (tag) => coerceTag(tag).text);
    conv("text", "tag", (text) => ({ id: "t0", text: String(text ?? "").trim() }));
    // Nothing becomes a whole prompt list but a prompt list: text or tags
    // dropped on a list go into one prompt, or onto its add button.
  }

  // ---- the controls ----------------------------------------------------
  // The sidebar: every slot as a card, in order. Bound to the list,
  // because reordering and removing rewrite it.
  //
  // A card has no selected state. It used to open a panel below with the
  // slot's details in it; the details are screens of their own now -- the
  // chooser, reached from the badge and from the body -- so selecting a
  // card would mark something and change nothing.
  // ---- a prompt, as a card ---------------------------------------------------
  // A side card of the shell's: its grip carries the prompt (or the entry of the list it is in), its
  // header holds the shell's close button and the presets button, and its body is what the prompt says --
  // the tags as badges or the text as text -- over its weight. Its content comes from a preset or from
  // something carried in; there is no typing in place. A link to it is the card's own badge.
  //
  // The presets button opens a menu of the two kinds a prompt can hold, tags and text: choosing one opens
  // that kind's presets, and loading one makes the prompt that kind. Where the prompt can be kept as a
  // preset (`onKeep`), that is in the menu too.
  function openPresetMenu(anchor, { one, api, onContent, onKeep }) {
    const entries = [TAGS, TEXT].map((kind) => ({
      icon: kind === TEXT ? "text-paragraph" : "tags",
      label: t(kind === TEXT ? "prompt.kind.text" : "prompt.kind.taglist"),
      run: () => {
        const type = kind === TEXT ? "prompt.text" : "prompt.tags";
        const desc = describe(
          {
            type: kind === TEXT ? type : "list",
            ...(kind === TEXT ? {} : { each: { type: "prompt.tag", placeholder: "prompt.placeholder.oneTag" } }),
            control: "preset",
            inner: "none",
            read: () => (kind === TEXT ? promptText(one) : promptTags(one)),
            write: (_api, value) => onContent && onContent(kind, value),
          },
          { api, key: `preset-${type}-${one.id}`, label: t(kind === TEXT ? "prompt.kind.text" : "prompt.kind.taglist") }
        );
        core.openValuePicker(desc, anchor);
      },
    }));
    if (onKeep) entries.push({ icon: "preset", label: t("mu.action.keepAsPreset"), run: () => onKeep() });
    core.openMenu(anchor, entries);
  }

  // What putting content into a prompt does: it becomes that kind, and
  // keeps its weight.
  const withContent = (one, kind, value) =>
    kind === TEXT
      ? { ...one, kind: TEXT, text: String(value ?? ""), tags: [] }
      : { ...one, kind: TAGS, tags: Array.isArray(value) ? coerceTags(value) : tagEntries(splitTags(value)), text: "" };

  // One prompt property on its own (control `prompt.promptline`, `extends: "nodes"`): the card, as nodes.
  function promptNodes(desc) {
    const one = coerceSlot(desc.value);
    const item = desc.property && desc.property.item;
    const port = desc.params && Object.hasOwn(desc.params, "port") ? desc.params.port : (item ? { item: item.id, key: desc.property.key } : null);
    const following = core.portLink(port);
    const locked = Boolean(desc.readonly) || Boolean(following);
    const write = (value) => desc.property.set(value);
    const onContent = locked ? null : (kind, value) => write(withContent(one, kind, value));
    const onKeep = desc.params && desc.params.onKeep;
    const text = promptText(one);
    let said;
    // Text, or nothing yet, as a read-only row; tags as badges.
    if (!text) said = NODES.props("said", [row(`${desc.key}-said`, t("prompt.kind.taglist"), t("prompt.value.emptyPrompt"))]);
    else if (one.kind === TEXT) said = NODES.props("said", [row(`${desc.key}-said`, t("prompt.kind.text"), one.text)]);
    else {
      said = NODES.control("said", {
        control: "badges",
        desc: describe(
          { type: "list", each: { type: "prompt.tag" }, control: "badges", bare: true, readonly: true, read: () => one.tags },
          { api: desc.api, key: `${desc.key}-tags`, label: t("prompt.kind.taglist"), params: { bare: true } }
        ),
      });
    }
    // The presets (the two kinds a prompt holds, and keeping it): the shell's tool button, which hands
    // itself to the menu as where it opens.
    const presets = locked && !onKeep ? null : NODES.control("presets", {
      control: "toolbuttons",
      buttons: [{ key: "presets", icon: "preset", title: t("prompt.action.presets"), run: (anchor) => openPresetMenu(anchor, { one, api: desc.api, onContent, onKeep }) }],
    });
    // The weight as the shell's vector control with one axis: the same label-and-value that opens into a
    // stepper as everywhere else.
    const weight = NODES.control("weight", {
      desc: describe(
        {
          type: "vector",
          axes: ["W"],
          min: 0.1,
          max: 10,
          step: 0.1,
          readonly: locked,
          read: () => [one.weight],
          write: (_api, value) => {
            const next = Number(value && value[0]);
            if (!locked && Number.isFinite(next) && next > 0) write({ ...one, weight: next });
          },
        },
        { api: desc.api, key: `${desc.key}-weight`, label: t("prompt.field.weight") }
      ),
    });
    return [
      NODES.card(desc.key || "prompt", "", [presets ? NODES.bar("said", [said, presets]) : said, weight], [], {
        side: true,
        port,
        readonly: Boolean(desc.readonly),
        onDiscard: desc.params && !desc.readonly ? desc.params.onDiscard || null : null,
      }),
    ];
  }

  // ---- assembling ------------------------------------------------------
  // The one place the output format is decided. The types know nothing
  // about it: a weight written as (tag:1.2) is a convention of the thing
  // being written for, not a property of the value.
  //
  // A sentence is joined to its neighbours with a space, not the separator:
  // "She waves., The camera pans." is not how anyone writes.
  function assemble(slots, separator) {
    let out = "";
    let last = null;
    for (const one of coercePrompts(Array.isArray(slots) ? slots : [slots])) {
      const text = promptText(one);
      if (!text) continue;
      const piece = one.weight === 1 ? text : `(${text}:${one.weight})`;
      if (last) out += one.kind === TEXT || last.kind === TEXT ? " " : separator;
      out += piece;
      last = one;
    }
    return out;
  }

  // ---- asking Ollama ------------------------------------------------------
  // One request per kind of answer. JSON, with a schema, because a small
  // model asked for "a list of tags" returns prose about tags.
  const parseJson = (raw) => {
    const text = String(raw || "");
    try {
      return JSON.parse(text);
    } catch (_error) {
      const match = text.match(/\{[\s\S]*\}/);
      return match ? JSON.parse(match[0]) : null;
    }
  };
  const TAG_RULES = "Write concise English tags for an image model, one idea per tag, most important first.";
  const ASKS = {
    text: {
      system: [
        "Write one image-generation prompt as natural, descriptive English prose: one paragraph saying who or what is there, what they do, where, the light and the camera.",
        "The request may be in Japanese.",
        'Return JSON only: {"text":"..."}',
      ],
      format: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      read: (json) => String((json && json.text) || "").trim(),
    },
    // YuE2's style prompt: the genre, voice, tempo, instruments and feel of a
    // song, as one line of English words (its own examples are written so).
    style: {
      system: [
        "Write the style prompt of a song for a music model, as one line of comma-separated English descriptors.",
        "Cover, in this order when the request gives them: language of the lyrics, genre, vocal (gender, timbre), mood, tempo in BPM, instruments, and the feel of the rhythm and the diction.",
        "Example: English, warm female vocal, contemporary pop, 96 BPM, piano, rounded electric bass, restrained drums, clear diction",
        "Musical instructions only: no lyrics, no title, no sentences.",
        "The request may be in Japanese.",
        'Return JSON only: {"style":"..."}',
      ],
      format: { type: "object", properties: { style: { type: "string" } }, required: ["style"] },
      read: (json) => {
        const { style = "" } = json || {};
        return String(style || "").replace(/\s+/g, " ").trim();
      },
    },
    taglist: {
      system: [TAG_RULES, "The request may be in Japanese.", 'Return JSON only: {"tags":["tag"]}'],
      format: { type: "object", properties: { tags: { type: "array", items: { type: "string" } } }, required: ["tags"] },
      read: (json) => tagEntries(splitTags(((json && json.tags) || []).join(","))),
    },
    prompt: {
      system: [
        TAG_RULES,
        "All of it is one prompt: one coherent concern.",
        "The request may be in Japanese.",
        'Return JSON only: {"tags":["tag"]}',
      ],
      format: { type: "object", properties: { tags: { type: "array", items: { type: "string" } } }, required: ["tags"] },
      read: (json) => {
        const tags = splitTags(((json && json.tags) || []).join(","));
        return tags.length ? { id: "p0", kind: TAGS, tags: tagEntries(tags), text: "", weight: 1 } : null;
      },
    },
    promptlist: {
      system: [
        "Build an image-generation prompt as an ordered list of prompts, one concern each: subject, appearance, pose, setting, lighting, camera, style.",
        TAG_RULES,
        "The request may be in Japanese.",
        'Return JSON only: {"parts":[{"tags":["tag"],"weight":1}]}',
        "Omit empty parts.",
        // Small models read "weight" as a ranking and counted down from
        // 10, which as (tags:10) wrecks a picture. It is emphasis.
        "weight is emphasis, not order: use 1 for almost every part, 1.1-1.4 only to stress one, 0.6-0.9 to soften one.",
      ],
      format: {
        type: "object",
        properties: {
          parts: {
            type: "array",
            items: {
              type: "object",
              properties: { tags: { type: "array", items: { type: "string" } }, weight: { type: "number" } },
              required: ["tags", "weight"],
            },
          },
        },
        required: ["parts"],
      },
      read: (json) =>
        coercePrompts(
          ((json && json.parts) || [])
            .map((part, index) => ({ id: `p${index}`, kind: TAGS, tags: tagEntries(part.tags), weight: part.weight }))
            .filter((one) => one.tags.length)
        ),
    },
  };

  // ---- looking the tags up first (RAG) -----------------------------------------
  // The kinds that answer in tags can be shown the dictionary's own tags for the request: a
  // first, short question has the model say what the request is made of as English keywords;
  // those and the request's own words are searched in the tag dictionary (./rag.js); the best
  // few dozen come with their definitions into the question proper, and what is written is put
  // back on the dictionary's spelling.
  const TAG_KINDS = ["taglist", "prompt", "promptlist"];
  const KEYWORDS_ASK = {
    system: [
      "List what an image request is made of, as English search keywords for a Danbooru-style tag database.",
      "Cover the subject (1girl, 2boys ...), hair, eyes, clothes, expression, pose, setting, lighting, camera and style when the request gives them.",
      "Each keyword is one to three words, as a tag would be written: blue eyes, school uniform, looking back.",
      "The request may be in Japanese.",
      'Return JSON only: {"keywords":["keyword"]}',
    ],
    format: { type: "object", properties: { keywords: { type: "array", items: { type: "string" } } }, required: ["keywords"] },
  };
  const FROM_DICTIONARY =
    "The request is followed by candidate tags from the tag dictionary, each with its meaning. Write a candidate exactly as given when the request calls for what it means, and leave out one it does not call for. Add a tag of your own only for something the request asks for that no candidate covers.";
  const CANDIDATES = 40;

  // The tags of an answer, put on the dictionary's spelling: {tags: [...]} or {parts: [{tags}]}.
  function snapJson(index, json, unknown) {
    if (!json || typeof json !== "object") return json;
    const fix = (tags) => {
      const done = snapAll(index, tags);
      unknown.push(...done.unknown);
      return done.tags;
    };
    if (Array.isArray(json.tags)) json.tags = fix(json.tags);
    if (Array.isArray(json.parts)) for (const part of json.parts) if (part && Array.isArray(part.tags)) part.tags = fix(part.tags);
    return json;
  }

  // Looks the request up in the tag dictionary: {index, prompt, rule} -- `prompt` is the request
  // with its candidates, `rule` the line telling the model what they are (empty when nothing was
  // found), `index` null when there is no dictionary (`info.missing` says so). `info` is told
  // what happened ({keywords, candidates}) and `info.onPhase` hears when the search is over.
  async function lookUp(api, model, instruction, info = {}) {
    const index = await tagIndexOf(api).catch(() => null);
    if (!index) {
      info.missing = true;
      return { index: null, prompt: instruction, rule: "" };
    }
    info.phase = "search";
    if (info.onPhase) info.onPhase("search");
    let keywords = [];
    try {
      const first = await api.ollama.generate({ model, system: KEYWORDS_ASK.system.join("\n"), prompt: instruction, format: KEYWORDS_ASK.format });
      const said = parseJson(first && first.response);
      keywords = ((said && said.keywords) || []).map(String);
    } catch (_error) {
      // Without the keywords the request's own words are still searched.
    }
    const hits = retrieve(index, { description: instruction, keywords, limit: CANDIDATES });
    info.keywords = keywords;
    info.candidates = hits.map((hit) => hit.name);
    info.phase = "ask";
    if (info.onPhase) info.onPhase("ask");
    if (!hits.length) return { index, prompt: instruction, rule: "" };
    return { index, prompt: `Request:\n${instruction}\n\nCandidate tags:\n${candidateLines(hits)}`, rule: FROM_DICTIONARY };
  }

  // `use` is whether to look the tags up; `info` as for `lookUp`, and `info.unknown` is the tags
  // written that the dictionary does not have.
  async function askFor(api, kind, instruction, model, use = false, info = {}) {
    const ask = ASKS[kind];
    const found = use && TAG_KINDS.includes(kind) ? await lookUp(api, model, instruction, info) : { index: null, prompt: instruction, rule: "" };
    const index = found.index;
    const prompt = found.prompt;
    const system = ask.system.slice();
    if (found.rule) system.splice(1, 0, found.rule);
    const reply = await api.ollama.generate({ model, system: system.join("\n"), prompt, format: ask.format });
    const json = parseJson(reply && reply.response);
    const unknown = [];
    if (index) snapJson(index, json, unknown);
    info.unknown = [...new Set(unknown)];
    return ask.read(json);
  }

  const listAdapter = {
    blank: () => ({ id: newPromptId(), kind: TAGS, tags: [], text: "", weight: 1 }),
    addLabel: () => "prompt.action.addPrompt",
    dropKinds: () => [TEXT, "list:prompt.tag", "prompt"],
    dropEntry: (_p, value, kind) => {
      const one = kind === TEXT ? { kind: TEXT, text: String(value ?? "") } : kind === "list:prompt.tag" ? { kind: TAGS, tags: coerceTags(value) } : coerceSlot(value);
      return { id: newPromptId(), kind: one.kind, tags: one.tags || [], text: one.text || "", weight: 1 };
    },
  };
  return { askFor, assemble, listAdapter, promptNodes, types: typeHooks };
}

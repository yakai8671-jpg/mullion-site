// Text editing with an optional asynchronous writing assistant.
let tagModel = "";
let knownModels = null;
function aidedtext({ core, controls, describe }) {
  const { t } = core;
  const word = (card, key, args) => t(card.__desc.params.labels?.[key] || "", args);
  // The models, asked once per session and when the sentence card's AI view first opens.
  function loadModels(card) {
    if (knownModels || card.__loading) return;
    const models = card.__desc.params.models;
    if (typeof models !== "function") return;
    card.__loading = true;
    Promise.resolve(models())
      .then((list) => {
        knownModels = (Array.isArray(list) ? list : []).map(String).filter(Boolean);
      })
      .catch((error) => {
        knownModels = [];
        card.__note = word(card, "failed", { error: error.message || error });
      })
      .finally(() => {
        card.__loading = false;
        hooks.update(card, card.__desc);
      });
  }

  const hooks = {
    render(desc, onChange) {
      const card = document.createElement("div");
      card.className = "mu-aidedtext mu-aidedtext-card";
      card.__desc = desc;
      card.__onChange = onChange;
      card.__view = "manual";

      const head = document.createElement("div");
      head.className = "mu-aidedtext-head";
      const viewDesc = describe(
        {
          type: "enum",
          control: "segments",
          labels: "selected",
          options: () => [
            { value: "manual", label: word(card, "manual"), icon: "pencil" },
            { value: "ai", label: word(card, "ai"), icon: "stars" },
          ],
          read: () => card.__view,
          write: (_api, value) => {
            card.__view = value === "ai" ? "ai" : "manual";
            hooks.update(card, card.__desc);
            if (card.__view === "ai") loadModels(card);
          },
        },
        { key: `${desc.key}-view`, label: word(card, "field") }
      );
      card.__viewDesc = viewDesc;
      head.append(controls.segments.render(viewDesc, (value) => viewDesc.property.set(value)));

      const manual = document.createElement("div");
      manual.className = "mu-aidedtext-body";
      const area = document.createElement("textarea");
      area.className = "input mu-aidedtext-text";
      area.rows = 5;
      area.placeholder = t(desc.params.placeholder || desc.params.labels?.placeholder || "");
      area.addEventListener("input", () => card.__onChange(area.value));
      manual.append(area);

      const ai = document.createElement("div");
      ai.className = "mu-aidedtext-body mu-aidedtext-ai";
      const model = document.createElement("select");
      model.className = "input mu-aidedtext-model";
      model.addEventListener("change", () => {
        tagModel = model.value;
      });
      const instruction = document.createElement("textarea");
      instruction.className = "input mu-aidedtext-instruction";
      instruction.rows = 3;
      instruction.placeholder = word(card, "instruction");
      instruction.addEventListener("input", () => {
        card.__instruction = instruction.value;
      });
      const row = document.createElement("div");
      row.className = "mu-item-actions";
      const run = document.createElement("button");
      run.type = "button";
      run.className = "mu-item-button mu-aidedtext-run";
      run.addEventListener("click", () => generateSentence(card));
      const note = document.createElement("span");
      note.className = "mu-aidedtext-note";
      row.append(run, note);
      ai.append(model, instruction, row);

      card.append(head, manual, ai);
      hooks.update(card, desc);
      return card;
    },
    update(card, desc) {
      card.__desc = desc;
      const canAsk = typeof desc.params.generate === "function";
      if (!canAsk) card.__view = "manual";
      const [head, manual, ai] = card.children;
      head.hidden = !canAsk;
      controls.segments.update(head.firstElementChild, { ...card.__viewDesc, value: card.__view });
      manual.hidden = card.__view !== "manual";
      ai.hidden = card.__view !== "ai";
      const area = manual.firstElementChild;
      const text = String(desc.value ?? "");
      if (document.activeElement !== area && area.value !== text) area.value = text;

      const [model, instruction, row] = ai.children;
      if (card.__instruction === undefined && desc.params.instruction) {
        const start = desc.params.instruction();
        if (document.activeElement !== instruction && instruction.value !== start) instruction.value = start;
      }
      const models = knownModels || [];
      const wanted = models.includes(tagModel) ? tagModel : models[0] || "";
      const shown = Array.from(model.options).map((one) => one.value);
      if (shown.join("\u0000") !== models.join("\u0000")) {
        model.replaceChildren(
          ...models.map((name) => Object.assign(document.createElement("option"), { value: name, textContent: name }))
        );
      }
      if (model.value !== wanted) model.value = wanted;
      model.disabled = !models.length;
      const [runButton, note] = row.children;
      runButton.textContent = card.__busy
        ? word(card, "generating")
        : word(card, text.trim() ? "improve" : "generate");
      runButton.disabled = Boolean(card.__busy) || !models.length;
      note.textContent = card.__note || (knownModels && !models.length ? word(card, "noModel") : "");
    },
  };
  async function generateSentence(card) {
    const desc = card.__desc;
    const [, , ai] = card.children;
    const [model, instruction] = ai.children;
    const asked = instruction.value.trim();
    if (!asked) {
      card.__note = word(card, "noInstruction");
      hooks.update(card, desc);
      return;
    }
    card.__busy = true;
    card.__note = "";
    hooks.update(card, desc);
    try {
      const current = String(desc.value ?? "").trim();
      const written = await desc.params.generate({ instruction: asked, model: model.value, current });
      if (!written) throw new Error(word(card, "empty"));
      card.__view = "manual";
      card.__onChange(written);
    } catch (error) {
      card.__note = word(card, "failed", { error: error.message || error });
    } finally {
      card.__busy = false;
      hooks.update(card, card.__desc);
    }
  }

  return hooks;
}
export const controls = { aidedtext };

/* Novel Writer: the prompt, the generating loop and the model (KoboldCpp). */

// How each family of models is told an instruction, and where it would begin to speak for the
// other side: by a part of the model's name.
const SEQUENCES = [
  { names: ["Vecteus", "Kagemusya"], instruct: "", stop: [] },
  { names: ["LightChatAssistant", "ArrowPro", "japanese-starling"], instruct: "[INST] <<SYS>>\n<</SYS>>\n\n{0} [/INST]", stop: ["[INST]", "[/INST]", "</s><s>"] },
  { names: ["SniffyOtter", "Antler", "Japanese-Chat-Umievo"], instruct: "[INST] {0} [/INST]", stop: ["[INST]", "[/INST]"] },
  { names: ["Japanese-TextGen", "Japanese-Chat-Evolve"], instruct: "SYSTEM: \nUSER: {0}\nASSISTANT: ", stop: ["USER:", "ASSISTANT:", "</s>"] },
  { names: ["Ninja", "Shadows"], instruct: "</s>\nUSER: {0}\nASSISTANT: ", stop: ["USER:", "ASSISTANT:", "</s>"] },
  { names: ["Fugaku"], instruct: "### 指示:\n{0}\n\n### 応答:\n", stop: ["### 指示:", "### 応答:"] },
  {
    names: ["command-r", "CommandR"],
    instruct: "<BOS_TOKEN><|START_OF_TURN_TOKEN|><|SYSTEM_TOKEN|><|END_OF_TURN_TOKEN|>\n<|START_OF_TURN_TOKEN|><|USER_TOKEN|>{0}<|END_OF_TURN_TOKEN|><|START_OF_TURN_TOKEN|><|CHATBOT_TOKEN|>",
    stop: ["<|END_OF_TURN_TOKEN|>"],
  },
];
export const sequenceOf = (model) =>
  SEQUENCES.find((one) => one.names.some((name) => String(model).toLowerCase().includes(name.toLowerCase()))) || { instruct: "", stop: [] };

const POLL_MS = 500;
// A large model on a slow disk takes minutes; longer than this, something is wrong.
const LOAD_MS = 15 * 60 * 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let sequence = 0;
const newId = () => `${Date.now().toString(36)}${(sequence += 1).toString(36)}`;

// What is sent: the introductions in use, then the text, without the lines that are comments.
export function promptOf({ intros = [], text = "", charName = "", userName = "" }) {
  const plain = (one) => String(one || "").replace(/\r\n/g, "\n").split("\n").filter((line) => !line.startsWith("//")).join("\n");
  const before = intros.filter((one) => one.on !== false && one.text).map((one) => {
    const said = plain(one.text);
    return said && !said.endsWith("\n") ? `${said}\n` : said;
  });
  let prompt = before.join("") + plain(text);
  if (charName) prompt = prompt.replaceAll("{char_name}", charName);
  if (userName) prompt = prompt.replaceAll("{user_name}", userName);
  return prompt;
}

// One generation, its text so far told to `onText`; stopped in KoboldCpp too when the signal is.
async function generateOnce(api, request, signal, onText) {
  const key = `mullion${newId()}`;
  const stop = () => { api.kobold.abort(key).catch(() => {}); };
  signal.addEventListener("abort", stop, { once: true });
  let over = false;
  const answer = api.kobold.generate({ ...request, key }).finally(() => { over = true; });
  // Handled below; a failure while it is being watched is not an unhandled one.
  answer.catch(() => {});
  try {
    while (!over && !signal.aborted) {
      await Promise.race([sleep(POLL_MS), answer.catch(() => {})]);
      if (over || signal.aborted) break;
      const soFar = await api.kobold.check(key).catch(() => null);
      if (!over && !signal.aborted && soFar) onText(soFar);
    }
    if (signal.aborted) return null;
    return (await answer).text;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

const without = (list, id) => (list || []).filter((one) => one.id !== id);

// The items being written by now: what is still being written is not put into the text yet.
const writing = new Set();
const clock = () => new Date().toTimeString().slice(0, 8);

export const sources = {
  "novel.models": async (api) => (await api.kobold.models()).map((one) => one.name),
};

export const actions = {
  "novel.generate": {
    async run(inputs, { api, itemId, signal, read, write, status, progress }) {
      const { model, context } = await api.kobold.status();
      writing.add(itemId);
      try {
        const stop = sequenceOf(model).stop;
        while (!signal.aborted) {
          // Asked afresh each time: what is edited while it runs is what the next one is written from.
          const now = Object.fromEntries(Object.keys(inputs).map((name) => [name, read(name)]));
          const prompt = promptOf(now);
          if (!prompt) return;
          const started = Date.now();
          const seconds = () => Math.round((Date.now() - started) / 1000);
          const room = Number(context) || 0;
          const length = room && now.maxLength >= room ? Math.floor(room / 2) : now.maxLength;
          write({ draft: "" });
          progress("novel.status.writing", { n: 0, s: 0 }, { on: "koboldcpp" });
          const made = await generateOnce(api, {
            prompt, stop, max_length: length, ...(room ? { max_context_length: room } : {}),
            temperature: now.temperature, top_p: now.topP, top_k: now.topK, min_p: now.minP, rep_pen: now.repPen, rep_pen_range: 320, rep_pen_slope: 0.7,
          }, signal, (text) => {
            write({ draft: text });
            progress("novel.status.writing", { n: text.length, s: seconds() }, { on: "koboldcpp" });
          });
          if (made === null || signal.aborted) return;
          if (!made.trim()) {
            write({ draft: "" });
            status("novel.status.empty");
            return;
          }
          const title = `${clock()}  ${made.trim().split("\n")[0].slice(0, 24)}`;
          const outputs = [{ id: newId(), title, text: made }, ...(read("outputs") || [])].slice(0, Math.max(1, read("keep") || 1));
          const mode = read("mode");
          write({ draft: "", outputs, ...(mode === "continue" ? { text: (read("text") || "") + made } : {}) });
          status("novel.status.done", { s: seconds(), n: made.length });
          if (mode === "once") return;
        }
      } finally {
        writing.delete(itemId);
      }
    },
    cancel() {},
  },

  // KoboldCpp holds one model for as long as it runs: loading one is starting it with that one.
  "novel.load": {
    async run({ model: chosen, gpuLayers, contextSize }, { api, signal, status, progress, confirm }) {
      const models = await api.kobold.models();
      // Nothing chosen yet: the first, which is what the field shows.
      const model = chosen || models[0]?.name || "";
      const found = models.find((one) => one.name === model);
      if (!found) {
        status("novel.status.notFound", { name: model || "*.gguf" });
        return;
      }
      const entry = async () => (await api.services.status()).find((one) => one.id === "koboldcpp");
      const before = await entry();
      if (before.running || before.managed) {
        const held = before.running ? (await api.kobold.status().catch(() => ({ model: "" }))).model : "";
        if (!(await confirm("novel.confirm.reload", { model: held || "—", name: model }, { title: "novel.action.load", danger: true }))) return;
        await api.services.stop("koboldcpp");
      }
      const port = new URL(before.url || "http://127.0.0.1:5001").port || "5001";
      const layers = Number(gpuLayers) < 0 ? "" : ` --gpulayers ${Number(gpuLayers)}`;
      await api.services.configure("koboldcpp", {
        args: `--model "${found.path}" --contextsize ${Number(contextSize)}${layers} --port ${port} --usecublas --skiplauncher --quiet`,
      });
      const started = Date.now();
      const seconds = () => Math.round((Date.now() - started) / 1000);
      progress("novel.status.loading", { s: 0 }, { on: "koboldcpp" });
      await api.services.start("koboldcpp");
      while (!signal.aborted && Date.now() - started < LOAD_MS) {
        await sleep(1000);
        const one = await entry();
        if (one.running) {
          status("novel.status.loaded", { name: model });
          return;
        }
        if (!one.managed) {
          status("novel.status.stopped");
          return;
        }
        progress("novel.status.loading", { s: seconds() }, { on: "koboldcpp" });
      }
    },
  },

  "novel.wrap": {
    async run({ text }, { api, read, status }) {
      const { model } = await api.kobold.status();
      const { instruct } = sequenceOf(model);
      if (!instruct) {
        status("novel.status.noTags", { name: model });
        return;
      }
      return { text: instruct.replace("{0}", () => read("text") ?? text) };
    },
  },

  "novel.adopt": {
    run({ text, outputs, id }) {
      const one = (outputs || []).find((entry) => entry.id === id);
      return one ? { text: (text || "") + one.text } : {};
    },
  },
  "novel.adoptdraft": {
    ready: (_inputs, { itemId, t }) => (writing.has(itemId) ? [t("novel.value.writing")] : []),
    run: ({ text, draft }) => ({ text: (text || "") + draft, draft: "" }),
  },
  "novel.remove": { run: ({ outputs, id }) => ({ outputs: without(outputs, id) }) },
  "novel.clear": {
    async run(_inputs, { confirm }) {
      return (await confirm("novel.confirm.clear", {}, { title: "novel.action.clear", danger: true })) ? { outputs: [] } : {};
    },
  },
  "novel.intro.add": { run: ({ intros }, { t }) => ({ intros: [...(intros || []), { id: newId(), on: true, name: t("novel.value.newIntro"), text: "" }] }) },
  "novel.intro.remove": { run: ({ intros, id }) => ({ intros: without(intros, id) }) },
  "novel.intro.move": {
    run({ intros, id, direction }) {
      const next = [...(intros || [])];
      const at = next.findIndex((one) => one.id === id);
      const to = at + direction;
      if (at < 0 || to < 0 || to >= next.length) return {};
      [next[at], next[to]] = [next[to], next[at]];
      return { intros: next };
    },
  },
  "novel.refreshmodels": { run: () => ({}) },
};

// What a plugin is handed under the namespaces that reach the backend's services and the
// server itself (permissions hands them out; services:read gets its detail screen there).
import { fetchJSON, qs, settings } from "./server.js";

export const serverGrants = {
  // ---- capabilities ---------------------------------------------------
  // These wrap endpoints the server already had. The point of routing them
  // through permissions is not new power -- it is that a type's declaration
  // now says what it can reach, and the manifest of the plugin providing it
  // has to agree (see plugins.js).
  //
  // Paths are whatever the server accepts; containment and size limits stay
  // where they were, in backend/security.py and config.MAX_FILE_SIZE. An
  // error from the server arrives as a thrown Error with its message.
  "fs:read": () => ({
    list: (path = "") => fetchJSON(`/api/fs/list?${qs({ path })}`),
    read: (path) => fetchJSON(`/api/fs/read?${qs({ path })}`),
    // For handing a file to an <img>/<a>, rather than reading it as text.
    downloadUrl: (path) => `/api/fs/download?${qs({ path })}`,
  }),
  "fs:write": () => ({
    write: (path, content) =>
      fetchJSON("/api/fs/write", { method: "POST", body: { path, content } }),
    mkdir: (parent, name) =>
      fetchJSON("/api/fs/mkdir", { method: "POST", body: { path: parent, name } }),
    remove: (path) => fetchJSON("/api/fs/delete", { method: "POST", body: { path } }),
    rename: (path, newName) =>
      fetchJSON("/api/fs/rename", { method: "POST", body: { path, new_name: newName } }),
  }),

  // One shell command per call, with the working directory passed in and
  // handed back: a shell item keeps its cwd in its own properties, which is
  // what lets several of them live in one tab and survive a reload.
  "shell:exec": () => ({
    run: (command, { cwd } = {}) =>
      fetchJSON("/api/shell/exec", { method: "POST", body: { command, cwd } }),
    program: () => settings.get("shell.program", "cmd"),
  }),

  // The ComfyUI and Ollama servers named in the profile, through the relay
  // in backend/handlers/ai_api.py. The item never says where they are --
  // that is the profile's -- only what to send.
  "comfy:run": () => ({
    // A ComfyUI that is not running answers (running: false), and is thrown
    // here as what it is, so every caller reads "down" the one way.
    status: () =>
      fetchJSON("/api/comfy/status").then((info) => {
        if (info && info.running === false) throw new Error(info.error || "ComfyUI is not running");
        return info;
      }),
    queue: (graph, { clientId } = {}) =>
      fetchJSON("/api/comfy/prompt", { method: "POST", body: { graph, client_id: clientId } }),
    history: (promptId) => fetchJSON(`/api/comfy/history?${qs({ prompt_id: promptId })}`),
    queueState: () => fetchJSON("/api/comfy/queue"),
    // Which nodes this ComfyUI has, by class_type: what a graph asks for
    // is either among them or the run is going to fail.
    nodes: () => fetchJSON("/api/comfy/nodes"),
    // What a node input can be set to, from the node's definition.
    options: (classType, inputKey) =>
      fetchJSON(`/api/comfy/options?${qs({ class_type: classType, input_key: inputKey })}`),
    interrupt: () => fetchJSON("/api/comfy/interrupt", { method: "POST", body: {} }),
    // A picture as a data URL in; the name a LoadImage node takes out. A
    // file of a dataset folder (a picture, or its caption as text/plain) says
    // where it goes -- `subfolder` "mullion_lora/<name>", `filename` without
    // its extension -- and is put there over what was there.
    upload: (dataUrl, { subfolder = "", filename = "" } = {}) =>
      fetchJSON("/api/comfy/upload", { method: "POST", body: { data_url: dataUrl, subfolder, filename } }),
    // An output copied to where this keeps its own files: the address it is
    // kept at, or null when ComfyUI could not hand it over (not running, the
    // file gone). What a run made is kept so that showing it later needs
    // nothing from ComfyUI.
    keep: ({ filename, subfolder = "", type = "output" }) =>
      fetchJSON("/api/comfy/keep", { method: "POST", body: { filename, subfolder, type } }).then((answer) => (answer && answer.src) || null),
    // For an <img>: an output image, by the reference ComfyUI's history gave.
    viewUrl: ({ filename, subfolder = "", type = "output" }) =>
      `/api/comfy/view?${qs({ filename, subfolder, type })}`,
  }),
  "ollama:run": () => ({
    status: () => fetchJSON("/api/ollama/status"),
    generate: (request) => fetchJSON("/api/ollama/generate", { method: "POST", body: request }),
  }),
  // The voice engines named in the profile (backend/handlers/speech_api.py).
  // What a synthesis returns is the address the audio is kept at, not the
  // audio itself.
  "speech:run": () => ({
    voicevox: {
      status: () => fetchJSON("/api/voicevox/status"),
      speakers: () => fetchJSON("/api/voicevox/speakers"),
      // `signal` lets a caller stop waiting; the engine finishes regardless.
      synthesize: (request, { signal } = {}) =>
        fetchJSON("/api/voicevox/synthesize", { method: "POST", body: request, signal }),
    },
    irodori: {
      status: () => fetchJSON("/api/irodori/status"),
      synthesize: (request, { signal } = {}) =>
        fetchJSON("/api/irodori/synthesize", { method: "POST", body: request, signal }),
    },
  }),
  // KoboldCpp, named in the profile (backend/handlers/koboldcpp_api.py). A generation is
  // asked for under a key of the caller's, by which its text so far is read and it is stopped.
  "kobold:run": () => ({
    status: () => fetchJSON("/api/koboldcpp/status"),
    models: () => fetchJSON("/api/koboldcpp/models").then((body) => body.models),
    generate: (request) => fetchJSON("/api/koboldcpp/generate", { method: "POST", body: request }),
    check: (key) => fetchJSON("/api/koboldcpp/check", { method: "POST", body: { key } }).then((body) => body.text),
    abort: (key) => fetchJSON("/api/koboldcpp/abort", { method: "POST", body: { key } }),
  }),
  // The programs Mullion works with (backend/services.py): whether each is
  // answering, and, with the second grant, starting and stopping them and
  // saying how they are started. Apart because it runs programs.
  "services:read": () => ({
    status: () => fetchJSON("/api/services/status", { cache: "no-store" }).then((body) => body.services),
    log: (id) => fetchJSON(`/api/services/log?${qs({ id })}`, { cache: "no-store" }).then((body) => body.log),
  }),
  "services:write": () => ({
    start: (id) => fetchJSON("/api/services/start", { method: "POST", body: { id } }).then((body) => body.service),
    stop: (id) => fetchJSON("/api/services/stop", { method: "POST", body: { id } }).then((body) => body.service),
    configure: (id, config) =>
      fetchJSON("/api/services/config", { method: "POST", body: { id, ...config } }).then((body) => body.service),
  }),
  // What this Mullion is: its version, and what it runs on (backend/about.py).
  "about:read": () => ({
    info: () => fetchJSON("/api/about", { cache: "no-store" }),
  }),
  // The processes on this PC with the ports each has open, and ending one
  // (backend/processes.py). Apart from services because it reaches every program.
  "processes:read": () => ({
    list: () => fetchJSON("/api/processes", { cache: "no-store" }).then((body) => body.processes),
  }),
  "processes:write": () => ({
    kill: (pid, { tree = false } = {}) => fetchJSON("/api/processes/kill", { method: "POST", body: { pid, tree } }),
  }),
  // Reddit's JSON, through the relay in backend/handlers/reddit_api.py,
  // which fixes the host, allows only the board / thread / morechildren
  // paths, and attaches the session from the reddi2ch app's settings.
  "reddit:read": () => ({
    status: () => fetchJSON("/api/reddit/status"),
    get: (path, params = {}) => fetchJSON("/api/reddit/fetch", { method: "POST", body: { path, params } }),
  }),

  // The server process itself: stopping it, and starting it again (see
  // backend/handlers/control_api.py). Apart from app:write because it ends
  // the session for every tab, not just changes a setting.
  "app:control": () => ({
    quit: () => fetchJSON("/api/control/quit", { method: "POST", body: {} }),
    // The profiles (backend/profiles.py): where the data is kept, one directory each.
    // Switching is a restart: it resolves with the id of the server that was asked,
    // like `restart`, and waitBack(id) says when the other one answers.
    profiles: () => fetchJSON("/api/profiles", { cache: "no-store" }),
    // `dir`: a full path to keep it in; left out, it is made under profiles/ beside the server.
    createProfile: (name, dir = "") => fetchJSON("/api/profiles/create", { method: "POST", body: { name, dir } }),
    renameProfile: (id, name) => fetchJSON("/api/profiles/rename", { method: "POST", body: { id, name } }),
    removeProfile: (id) => fetchJSON("/api/profiles/remove", { method: "POST", body: { id } }),
    // The one a server opens when a page does not ask for another: nothing restarts.
    setDefaultProfile: (id) => fetchJSON("/api/profiles/default", { method: "POST", body: { id } }),
    // Open one: the server starts again with it asked for (the default is not changed).
    switchProfile: (id) =>
      fetchJSON("/api/profiles/activate", { method: "POST", body: { id } }).then((body) => body.boot),
    // Resolves with the id of the server that was asked; waitBack(id) then
    // resolves true once a server with another id answers, false when none
    // does within `timeout` ms.
    restart: () =>
      fetchJSON("/api/control/restart", { method: "POST", body: {} }).then((body) => body.boot),
    waitBack: async (was, { timeout = 90000, interval = 500 } = {}) => {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, interval));
        try {
          const body = await fetchJSON("/api/control/status", { cache: "no-store" });
          if (body && body.boot && body.boot !== was) return true;
        } catch {
          // Down between the old server and the new one: keep asking.
        }
      }
      return false;
    },
  }),
};

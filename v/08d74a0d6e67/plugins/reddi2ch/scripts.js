/* reddi2ch -- declarative scripts
 *
 * Reddit read as a 5ch board: subject lists, momentum, thread flattening, >>N popup anchors, and Ollama translations.
 * The values the screens read are made in state.js and handed out here (`derived`); what they do is `actions`; the
 * screens themselves are in screens.js, and the controls that draw a page are below.
 */

import { escapeHtml } from "./core/format.js";
import { renderThread, renderThreadList } from "./core/render.js";
import { createScreens } from "./screens.js";
import { DEFAULT_STYLE } from "./translate.js";
import {
  APP, BOARD, THREAD, VIEW, SETTINGS, COMMENT_SORTS, MODELS, REDDIT, appOf, askAgain, boardView, moreBoard, reloadBoard, reloadThread,
  retryTranslation, sessionText, services, showWindow, tr, threadPathOf, threadView, useCore, windowTiles,
} from "./state.js";

const SORTS = ["hot", "new", "top", "rising"];
const TOP_SPANS = ["day", "week", "month", "year", "all"];

const choices = (values, prefix) => () => values.map((value) => ({ value, label: tr(`${prefix}.${value}`) }));

// ---- the app's settings: about this machine, kept per type -----------------
const APP_SETTINGS = {
  redditCookie: { label: "reddi2ch.prop.redditCookie", type: "string", default: "", control: "textbox", secret: true },
  redditUserAgent: { label: "reddi2ch.prop.redditUserAgent", type: "string", default: "" },
  commentSort: {
    label: "reddi2ch.prop.commentSort",
    type: "enum",
    default: "confidence",
    options: choices(COMMENT_SORTS, "reddi2ch.csort"),
  },
  limit: { label: "reddi2ch.prop.limit", type: "number", min: 1, max: 500, default: 500 },
  expandMore: { label: "reddi2ch.prop.expandMore", type: "boolean", default: true },
  maxRequests: { label: "reddi2ch.prop.maxRequests", type: "number", min: 1, max: 100, default: 40 },
  ollamaModel: {
    label: "reddi2ch.prop.ollamaModel",
    type: "enum",
    default: "",
    options: () => [
      { value: "", label: tr("reddi2ch.value.firstModel") },
      ...MODELS.map((name) => ({ value: name, label: name })),
    ],
  },
};

const APP_SETTING_SECTIONS = [
  ["reddit", ["redditCookie", "redditUserAgent"]],
  ["fetch", ["commentSort", "limit", "expandMore", "maxRequests"]],
  ["translate", ["ollamaModel"]],
];

// ---- the view settings: how this app is reading, kept on the item ----------
const VIEW_SETTINGS = {
  nameMode: {
    label: "reddi2ch.prop.nameMode",
    type: "enum",
    default: "author",
    options: choices(["author", "anon"], "reddi2ch.name"),
  },
  anonName: { label: "reddi2ch.prop.anonName", type: "string", default: "名無しさん@お腹いっぱい。" },
  idScope: {
    label: "reddi2ch.prop.idScope",
    type: "enum",
    default: "subreddit",
    options: choices(["subreddit", "thread"], "reddi2ch.idscope"),
  },
  dropAutoModerator: { label: "reddi2ch.prop.dropAutoModerator", type: "boolean", default: true },
  dropDeleted: { label: "reddi2ch.prop.dropDeleted", type: "boolean", default: false },
  useMinScore: { label: "reddi2ch.prop.useMinScore", type: "boolean", default: false },
  minScore: { label: "reddi2ch.prop.minScore", type: "number", min: -10000, max: 100000, default: 1 },
  maxRes: { label: "reddi2ch.prop.maxRes", type: "number", min: 0, max: 5000, default: 0 },
  order: {
    label: "reddi2ch.prop.order",
    type: "enum",
    default: "time",
    options: choices(["time", "thread"], "reddi2ch.order"),
  },
  highlight: { label: "reddi2ch.prop.highlight", type: "boolean", default: true },
  showImages: { label: "reddi2ch.prop.showImages", type: "boolean", default: true },
  translateStyle: {
    label: "reddi2ch.prop.translateStyle",
    type: "reddi2ch.style",
    control: "preset",
    default: DEFAULT_STYLE,
  },
  translateMax: { label: "reddi2ch.prop.translateMax", type: "number", min: 0, max: 5000, default: 30 },
};

const VIEW_SECTIONS = [
  ["names", ["nameMode", "anonName", "idScope"]],
  ["filter", ["dropAutoModerator", "dropDeleted", "useMinScore", "minScore", "maxRes"]],
  ["look", ["order", "highlight", "showImages"]],
  ["translate", ["translateStyle", "translateMax"]],
];




let core = null;

export function initialize(api) {
  core = api.core;
  useCore(api.core);
  try {
    const { fetchJSON } = api.backend;
    api.registerPermission("threadstore:access", () => ({
      discussion: (id) => fetchJSON("discussion", { query: { id } }),
      saveDiscussion: (discussion) => fetchJSON("discussion", { body: { discussion } }),
      discussions: () => fetchJSON("discussions"),
      translation: (id, key) => fetchJSON("translation", { query: { id, key } }),
      saveTranslation: (id, key, translation) => fetchJSON("translation", { body: { id, key, translation } }),
      titles: (key, ids) => fetchJSON("titles", { body: { key, ids } }),
      saveTitle: (key, id, title) => fetchJSON("title", { body: { key, id, title } }),
    }));
  } catch (error) {
    // Built a second time in one process (a test that builds the plugin again): the
    // permission is there already. Anything else is a real failure and is said.
    if (!/is already registered/.test(String(error && error.message))) throw error;
  }
}


// ---- the values the screens read ---------------------------------------------------------------
export const derived = {
  appTiles: (api, _item, { read }) => windowTiles(api, read),
  // The board and the thread: what the window shows, for the app it is connected to.
  boardReport: (api, _item, { read }) => boardView(api, read),
  threadReport: (api, item) => threadView(api, item.props.app),
};

// Values from outside every item, carried into the item's properties by its app (shell/sources).
export const sources = {
  // The app: what it works with (Reddit's session, Ollama's models, what is stored), and its windows.
  "reddi2ch.facts": (api) => {
    const state = services(api);
    return [
      { key: "reddit", label: tr("reddi2ch.fact.reddit"), value: sessionText(state.session) },
      {
        key: "ollama",
        label: tr("reddi2ch.fact.ollama"),
        value:
          state.models === null
            ? tr("reddi2ch.status.checking")
            : state.models.length
              ? tr("reddi2ch.value.models", { n: state.models.length, model: core.typeSettingValue?.(APP, "ollamaModel", "") || state.models[0] })
              : tr("reddi2ch.status.noModel"),
      },
      {
        key: "stored",
        label: tr("reddi2ch.fact.stored"),
        value: state.stored === null ? tr("reddi2ch.status.checking") : tr("reddi2ch.value.storedThreads", { n: state.stored.length }),
      },
    ];
  },
};

// ---- what it does ------------------------------------------------------------------------------
const appValue = (api, appId, key) => appOf(api, appId)?.values?.[key];

export const actions = {
  "reddi2ch.again": {
    async run(_inputs, { api }) {
      askAgain(api);
      return {};
    },
  },
  // A window of the app is brought forward; one that is not there is opened beside it.
  "reddi2ch.show": {
    async run({ key, board, thread }, { api, itemId }) {
      const id = key === "board" ? board : thread;
      if (id && api.items.get(id)) showWindow(api, id);
      else api.window.openScreen(key === "board" ? BOARD : THREAD, { app: itemId });
      return {};
    },
  },
  // A thread is picked in the board (or a link of a thread): it is what the app reads now, and its window is shown.
  "reddi2ch.open": {
    async run({ app, permalink }, { api }) {
      if (!app || !api.items.get(app)) return {};
      api.items.set(app, "current", permalink);
      const thread = appValue(api, app, "thread");
      if (thread) showWindow(api, thread);
      else api.window.openScreen(THREAD, { app });
      return {};
    },
  },
  "reddi2ch.setcurrent": {
    async run({ app, path }, { api }) {
      if (app && api.items.get(app)) api.items.set(app, "current", path);
      return {};
    },
  },
  // Translate what is shown, or show the original: the app's, for the board and the thread alike.
  "reddi2ch.translate": {
    async run({ app }, { api }) {
      if (app && api.items.get(app)) api.items.set(app, "translated", !appValue(api, app, "translated"));
      return {};
    },
  },
  "reddi2ch.reloadboard": {
    async run({ subreddit, sort, span }, { api }) {
      await reloadBoard(api, subreddit, sort, span);
      return {};
    },
  },
  "reddi2ch.moreboard": {
    async run({ subreddit, sort, span }, { api }) {
      await moreBoard(api, subreddit, sort, span);
      return {};
    },
  },
  "reddi2ch.reloadthread": {
    async run({ app }, { api }) {
      await reloadThread(api, app);
      return {};
    },
  },
  "reddi2ch.retry": {
    async run({ app }, { api }) {
      retryTranslation(api, app);
      return {};
    },
  },
};

// ---- the screens ---------------------------------------------------------------------------------
const built = new WeakMap();
const screenOf = (id) => (fw) => {
  if (!built.has(fw)) built.set(fw, createScreens(fw, { APP_SETTINGS, APP_SETTING_SECTIONS, VIEW_SETTINGS, VIEW_SECTIONS }));
  return built.get(fw)[id];
};

export const screens = Object.fromEntries(["app", "board", "thread", "view", "settings"].map((n) => [`reddi2ch.${n}`, screenOf(`reddi2ch.${n}`)]));

export const types = {
  "reddi2ch.style": {
    defaultValue: () => DEFAULT_STYLE,
    coerce: (value) => String(value ?? ""),
  },
};

// The board and the thread are documents: their markup (core/render.js), shown by the shell's document
// control. A row of the board is its thread's (data-key, data-href: a click anywhere on it opens it),
// and a >>N anchor of the thread peeks at that post (data-peek).
const messageHtml = (text, kind = "loading") => `<div class="r2c-root"><div class="r2c-${kind}">${escapeHtml(text)}</div></div>`;
const postKey = (path) => (String(path || "").match(/\/comments\/([a-z0-9]+)/i) || [])[1] || "";

function followLink(desc, href, mods) {
  const path = threadPathOf(href);
  const open = desc.params.onOpen;
  if (path && open && !mods.ctrlKey && !mods.metaKey && !mods.shiftKey) {
    open(path);
    return true;
  }
  try {
    core.markup.open(new URL(href, REDDIT).href);
  } catch {
    // not an address
  }
  return true;
}

export const documents = {
  "reddi2ch.thread": ({ core }) => {
    let cache = { thread: null, html: "", box: null };
    const shown = (thread) => {
      if (cache.thread !== thread) {
        const box = core.markup.parse(renderThread(thread, { showSource: true }));
        for (const a of box.querySelectorAll(".r2c-anchor[data-target]")) a.setAttribute("data-peek", a.getAttribute("data-target"));
        cache = { thread, html: box.innerHTML, box };
      }
      return cache;
    };
    return {
      view(desc) {
        const p = desc.params;
        if (p.error) return { html: messageHtml(p.error, "error"), key: `error:${p.error}` };
        if (p.loading) return { html: messageHtml(p.loading), key: "loading" };
        if (!p.thread) return { html: messageHtml(p.empty || ""), key: "empty" };
        return { html: shown(p.thread).html, key: p.thread.id };
      },
      open: (href, mods, desc) => followLink(desc, href, mods),
      peek(no) {
        const res = cache.box && [...cache.box.querySelectorAll(".r2c-res[data-no]")].find((el) => el.getAttribute("data-no") === String(no));
        return `<div class="r2c-root r2c-peek">${res ? res.outerHTML : `<div class="r2c-note">&gt;&gt;${escapeHtml(no)} は取得済みのレスにありません</div>`}</div>`;
      },
    };
  },

  "reddi2ch.board": ({ core }) => {
    let cache = { list: null, html: "" };
    return {
      view(desc) {
        const p = desc.params;
        if (p.error) return { html: messageHtml(p.error, "error"), key: `error:${p.error}` };
        if (!p.list) return { html: messageHtml(p.loading || ""), key: "loading" };
        if (cache.list !== p.list) {
          const box = core.markup.parse(renderThreadList(p.list, { threadHref: (it) => `${REDDIT}${it.permalink}` }));
          for (const row of box.querySelectorAll(".r2c-row")) {
            const link = row.querySelector(".r2c-rowlink");
            const href = link ? link.getAttribute("href") : "";
            const key = postKey(threadPathOf(href));
            if (key) row.setAttribute("data-key", key);
            if (href) row.setAttribute("data-href", href);
          }
          cache = { list: p.list, html: box.innerHTML };
        }
        return { html: cache.html, key: "list", current: postKey(p.current) };
      },
      open: (href, mods, desc) => followLink(desc, href, mods),
    };
  },
};

/* Tutorial: lessons on Mullion's basics. Starting one keeps the layout there was
 * (in the guide item of the lesson's layout) and loads the lesson's; each step
 * circles what to use (guide:show) and moves on when the layout shows the person
 * did it; ending puts the kept layout back. */
import { LESSONS } from "./lessons.js";

const lessonOf = (id) => LESSONS.find((one) => one.id === id) || null;

// ---- reading the layout ----------------------------------------------------

function leavesOf(node, out = []) {
  if (!node) return out;
  if (node.type === "leaf") out.push(node);
  else (node.children || []).forEach((child) => leavesOf(child, out));
  return out;
}

function factsOf(text) {
  const layout = JSON.parse(text);
  const byId = new Map((layout.items || []).map((item) => [item.id, item]));
  const leaves = leavesOf(layout.root);
  const shown = leaves.map((leaf) => byId.get(leaf.path[leaf.path.length - 1])?.type).filter(Boolean);
  const typeOf = (address) => byId.get(address && address.item)?.type;
  const propOf = (id, key) => byId.get(id)?.props?.[key];
  // What the person changed: everything but the guide's own values.
  const rest = JSON.stringify({
    root: layout.root,
    items: (layout.items || []).filter((item) => item.type !== "tutorial.guide"),
    links: layout.links,
    shares: layout.shares,
    bays: layout.bays,
  });
  return { layout, shown, windows: leaves.length, typeOf, propOf, rest };
}

const filled = (value) => (Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && String(value).trim() !== "");

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// What the step began with: the layout, how many of each kind of value were kept,
// and how many keys were bound to each action.
function baseOf(api, until, now) {
  const saved = {};
  const hotkeys = {};
  for (const type of countedIn(until, "savedMore")) saved[type] = savedCount(api, type);
  for (const action of countedIn(until, "hotkeyMore")) hotkeys[action] = hotkeyCount(api, action);
  return { rest: now.rest, saved, hotkeys };
}

function countedIn(until, kind) {
  if (!until) return [];
  if (until.all || until.any) return (until.all || until.any).flatMap((one) => countedIn(one, kind));
  return until[kind] ? [until[kind]] : [];
}

// What the shell keeps outside the layout (the library, the hotkeys) moves nothing on the stage.
const outsideLayout = (until) => countedIn(until, "savedMore").length + countedIn(until, "hotkeyMore").length > 0;

// Keys bound (a key chosen) to the action.
function hotkeyCount(api, action) {
  try {
    return (api.hotkeys.list() || []).filter((one) => one.action === action && one.key).length;
  } catch {
    return 0;
  }
}

function savedCount(api, type) {
  try {
    return (api.store.saved(type) || []).length;
  } catch {
    return 0;
  }
}

function met(until, now, base, api) {
  if (!until || until.manual) return false;
  if (until.all) return until.all.every((one) => met(one, now, base, api));
  if (until.any) return until.any.some((one) => met(one, now, base, api));
  if (until.prop) {
    const value = now.propOf(until.prop.item, until.prop.key);
    if (until.prop.nonEmpty) return filled(value);
    if (until.prop.empty) return !filled(value);
    return value === until.prop.equals;
  }
  if (until.savedMore) return savedCount(api, until.savedMore) > (base.saved[until.savedMore] || 0);
  if (until.hotkeyMore) return hotkeyCount(api, until.hotkeyMore) > (base.hotkeys[until.hotkeyMore] || 0);
  if (until.bay) return (now.layout.bays || []).some((bay) => bay.id === until.bay.id && bay.active === until.bay.active);
  if (until.collapsed) return Boolean(findNode(now.layout.root, until.collapsed)?.collapsed);
  if (until.noLink) return !(now.layout.links || []).length;
  if (until.shown) return now.shown.includes(until.shown);
  if (until.notShown) return !now.shown.includes(until.notShown);
  if (until.windows !== undefined) return now.windows === until.windows;
  if (until.windowsAtLeast !== undefined) return now.windows >= until.windowsAtLeast;
  if (until.changed) return now.rest !== base.rest;
  if (until.link) return (now.layout.links || []).some((link) => now.typeOf(link.to) === until.link.to);
  return false;
}

// ---- running a lesson --------------------------------------------------------

function start(screen, lesson) {
  const api = screen.api;
  const running = Boolean(screen.read("lesson"));
  const saved = running ? screen.read("saved") : api.layout.text();
  const savedFile = running ? screen.read("savedFile") : api.layout.summary().file || "";
  const layout = JSON.parse(JSON.stringify(lesson.layout));
  const guide = layout.items.find((item) => item.type === "tutorial.guide");
  guide.props = { lesson: lesson.id, step: 0, saved, savedFile };
  api.layout.load(JSON.stringify(layout), savedFile || undefined);
}

function finish(screen) {
  const saved = screen.read("saved");
  const file = screen.read("savedFile") || undefined;
  if (saved) screen.api.layout.load(saved, file);
  else {
    screen.set("lesson", "");
    screen.set("step", 0);
  }
}

// One guide is on screen at a time; what it circles, and the layout each step began with.
let owner = null;
const bases = new Map(); // `${itemId}:${lesson}:${step}` -> the layout's `rest` then
let timer = 0;
let poll = 0;
let circled = "";
const POLL_MS = 1000;

function stepOf(screen) {
  const lesson = lessonOf(screen.read("lesson"));
  if (!lesson) return { lesson: null, step: null, index: 0 };
  const index = Math.max(0, Math.min(lesson.steps.length - 1, Number(screen.read("step")) || 0));
  return { lesson, step: lesson.steps[index], index };
}

function look(screen) {
  if (owner !== screen) return;
  const { lesson, step, index } = stepOf(screen);
  if (!lesson) return;
  let now;
  try {
    now = factsOf(screen.api.layout.text());
  } catch {
    return;
  }
  const key = `${screen.item.id}:${lesson.id}:${index}`;
  if (!bases.has(key)) bases.set(key, baseOf(screen.api, step.until, now));
  if (met(step.until, now, bases.get(key), screen.api) && index < lesson.steps.length - 1) go(screen, index + 1);
}

function go(screen, index) {
  const { lesson } = stepOf(screen);
  if (lesson) bases.delete(`${screen.item.id}:${lesson.id}:${index}`);
  screen.set("step", index);
}

function lookSoon(screen) {
  clearTimeout(timer);
  timer = setTimeout(() => owner && look(owner), 150);
}

// What the step circles: told again at every redraw, drawn again only when it changes.
function circle(screen) {
  if (owner !== screen) return;
  const { lesson, step, index } = stepOf(screen);
  const now = lesson ? `${lesson.id}:${index}` : "";
  if (now === circled) return;
  circled = now;
  clearInterval(poll);
  if (!step) return screen.api.guide.hide();
  // The screen is handed again at every redraw: what is told looks at the latest one.
  const targets = Array.isArray(step.target) ? step.target : step.target ? [step.target] : [];
  screen.api.guide.show(targets, () => owner && lookSoon(owner));
  // What is kept in the library moves nothing on the stage: looked at now and then.
  if (outsideLayout(step.until)) poll = setInterval(() => owner && look(owner), POLL_MS);
  lookSoon(screen);
}

export const screens = {
  "tutorial.guide": (fw) => {
    const { NODES, row, t } = fw.core;
    return {
      mount(screen) {
        owner = screen;
        circled = null;
        circle(screen);
      },
      unmount(screen) {
        if (owner !== screen) return;
        owner = null;
        circled = "";
        clearTimeout(timer);
        clearInterval(poll);
        screen.api.guide.hide();
      },
      body(screen) {
        if (owner && owner.item.id === screen.item.id) owner = screen;
        circle(screen);
        const { lesson, step, index } = stepOf(screen);
        if (!lesson) {
          // The lessons are the elements of one list card: each an element card, its title in the header.
          return [
            NODES.section("lessons", t("tutorial.section.lessons"), [
              NODES.listCard(
                "lessons",
                LESSONS.map((one) =>
                  NODES.card(
                    `lesson-${one.id}`,
                    t(one.title),
                    [NODES.control(`summary-${one.id}`, { control: "prose", text: t(one.summary) })],
                    [{ key: "start", primary: true, icon: "play-fill", label: t("tutorial.action.start"), run: () => start(screen, one) }],
                    { icon: one.icon }
                  )
                ),
                { icon: "mortarboard" }
              ),
            ]),
          ];
        }
        const last = index === lesson.steps.length - 1;
        const tools = [];
        if (step.until && step.until.manual && !last) {
          tools.push({ key: "next", icon: "arrow-right", primary: true, label: t("tutorial.action.next"), run: () => go(screen, index + 1) });
        }
        if (last) tools.push({ key: "done", icon: "check-lg", primary: true, label: t("tutorial.action.done"), run: () => finish(screen) });
        if (index > 0) tools.push({ key: "back", icon: "arrow-left", title: t("tutorial.action.back"), run: () => go(screen, index - 1) });
        if (!last) tools.push({ key: "quit", icon: "box-arrow-right", title: t("tutorial.action.quit"), run: () => finish(screen) });
        // The step is one card: its words in the body, Next/Done in the header, Back/Quit in its bar.
        return [
          NODES.section("lesson", t(lesson.title), [
            NODES.props("where", [row("step", t("tutorial.prop.step"), t("tutorial.value.step", { n: index + 1, total: lesson.steps.length }))]),
            // Titled, so it is drawn as a card even on a step with no Next (nothing else in its header).
            NODES.card("step", t("tutorial.prop.text"), [NODES.control("text", { control: "prose", text: t(step.text) })], tools, { icon: lesson.icon }),
          ]),
        ];
      },
    };
  },
};

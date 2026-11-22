/* The lessons: what each loads, and its steps. A layout is the saved form
 * (version 4); the window whose item has id "tutorial" shows this app, and is
 * given the lesson, the step and the layout to go back to when the lesson starts.
 *
 * A step: `text` (a translation key), `target` (what is circled: { item: type } or { itemId },
 * with `node` a key the layout gives, `tool` a title bar button, `part` "grip", "primary" or "link";
 * a list circles several), and
 * `until` (what the person has to have done, read off the layout):
 *   { manual: true }                 a Next button
 *   { shown: type } / { notShown: type }
 *   { windows: n } / { windowsAtLeast: n }
 *   { changed: true }                anything but this window, since the step began
 *   { link: { to: type } } / { noLink: true }
 *   { prop: { item: id, key, nonEmpty | empty | equals } }   a value of an item of the lesson
 *   { savedMore: type }              one more value of that type kept than when the step began
 *   { hotkeyMore: action }           one more key bound to that action than when the step began
 *   { bay: { id, active } }          that sash of the bay on show
 *   { collapsed: id }                that window or group folded to its title bar
 *   { all: [ ... ] } / { any: [ ... ] }
 */

const guideLeaf = { type: "leaf", id: "w-tutorial", path: ["tutorial"], app: "tutorial.guide" };
const guideItem = { id: "tutorial", type: "tutorial.guide", props: {} };
const home = { id: "home", type: "dashboard", props: { view: "grid", search: "", mode: "choose" } };

// The guide on the left, what the lesson is about on the right.
const beside = (items, right, ratio = 0.32) => ({
  version: 4,
  items: [guideItem, ...items],
  root: {
    type: "group",
    id: "root",
    defaultItem: "dashboard",
    children: [{ type: "split", dir: "row", ratio, children: [guideLeaf, right] }],
  },
  links: [],
  shares: [],
  bays: [],
  folds: [],
  cardSizes: [],
  controlStates: [],
});

export const LESSONS = [
  {
    id: "windows",
    icon: "layout-split",
    title: "tutorial.windows.title",
    summary: "tutorial.windows.summary",
    layout: beside([home], { type: "leaf", id: "w-home", path: ["home"] }),
    steps: [
      { text: "tutorial.windows.s1", target: { item: "dashboard" }, until: { manual: true } },
      { text: "tutorial.windows.s2", target: { item: "dashboard", node: "notepad.editor" }, until: { shown: "notepad.editor" } },
      { text: "tutorial.windows.s3", target: { item: "notepad.editor" }, until: { changed: true } },
      { text: "tutorial.windows.s4", target: { item: "notepad.editor", tool: "menu" }, until: { notShown: "notepad.editor" } },
      { text: "tutorial.windows.s5", target: null, until: { shown: "notepad.editor" } },
      { text: "tutorial.windows.s6", target: null, until: { manual: true } },
    ],
  },
  {
    id: "presets",
    icon: "bookmarks",
    title: "tutorial.presets.title",
    summary: "tutorial.presets.summary",
    // Notepad on top; the preset maker and the presets below it.
    layout: beside(
      [
        { id: "note", type: "notepad.editor", props: { text: "" } },
        { id: "maker", type: "presetcreate", props: {} },
        { id: "shelf", type: "presetlist", props: {} },
      ],
      {
        type: "split",
        dir: "col",
        ratio: 0.4,
        children: [
          { type: "leaf", id: "w-note", path: ["note"], detailed: true },
          { type: "split", dir: "row", ratio: 0.5, children: [{ type: "leaf", id: "w-maker", path: ["maker"], detailed: true }, { type: "leaf", id: "w-shelf", path: ["shelf"] }] },
        ],
      }
    ),
    steps: [
      { text: "tutorial.presets.s1", target: { item: "notepad.editor", node: "buffer" }, until: { manual: true } },
      { text: "tutorial.presets.s2", target: { item: "notepad.editor", node: "buffer" }, until: { prop: { item: "note", key: "text", nonEmpty: true } } },
      { text: "tutorial.presets.s3", target: [{ item: "notepad.editor", node: "buffer", part: "grip" }, { item: "presetcreate" }], until: { prop: { item: "maker", key: "type", nonEmpty: true } } },
      { text: "tutorial.presets.s4", target: [{ item: "presetcreate", node: "preset-name-maker" }, { item: "presetcreate", part: "primary" }], until: { savedMore: "string" } },
      { text: "tutorial.presets.s5", target: { item: "presetlist", node: "string" }, until: { shown: "chooser" } },
      { text: "tutorial.presets.s6", target: { item: "chooser" }, until: { manual: true } },
    ],
  },
  {
    id: "grips",
    icon: "grip-vertical",
    title: "tutorial.grips.title",
    summary: "tutorial.grips.summary",
    // Two notepads, one above the other: the upper one has something to carry.
    layout: beside(
      [
        { id: "from", type: "notepad.editor", props: { text: "Mullion" } },
        { id: "to", type: "notepad.editor", props: { text: "" } },
      ],
      {
        type: "split",
        dir: "col",
        ratio: 0.5,
        children: [
          { type: "leaf", id: "w-from", path: ["from"], detailed: true },
          { type: "leaf", id: "w-to", path: ["to"], detailed: true },
        ],
      }
    ),
    steps: [
      { text: "tutorial.grips.s1", target: { itemId: "from", node: "buffer", part: "grip" }, until: { manual: true } },
      { text: "tutorial.grips.s2", target: [{ itemId: "from", node: "buffer", part: "grip" }, { itemId: "to", node: "buffer" }], until: { prop: { item: "to", key: "text", nonEmpty: true } } },
      { text: "tutorial.grips.s3", target: { itemId: "to", node: "buffer" }, until: { prop: { item: "to", key: "text", empty: true } } },
      { text: "tutorial.grips.s4", target: [{ itemId: "from", node: "buffer", part: "grip" }, { itemId: "to", node: "buffer" }], until: { link: { to: "notepad.editor" } } },
      { text: "tutorial.grips.s5", target: { itemId: "from", node: "buffer" }, until: { manual: true } },
      { text: "tutorial.grips.s6", target: { itemId: "to", node: "buffer", part: "link" }, until: { noLink: true } },
      { text: "tutorial.grips.s7", target: null, until: { manual: true } },
    ],
  },
  {
    id: "bays",
    icon: "collection",
    title: "tutorial.bays.title",
    summary: "tutorial.bays.summary",
    // A bay with two sashes (Notepad on show, Clock kept aside) above the Hotkeys app; their windows
    // wear the sash buttons (hidden on a window nobody has set up). The bay is in a frame of the tutorial app: a
    // hotkey is the app's round the bay, so the one made here is kept with the tutorial, not with an app the person uses.
    layout: {
      ...beside(
        [
          { id: "note", type: "notepad.editor", props: { text: "" } },
          { id: "clock", type: "clock.face", props: {} },
          { id: "keys", type: "hotkeys.manager", props: {} },
        ],
        {
          type: "split",
          dir: "col",
          ratio: 0.55,
          children: [
            { type: "group", id: "g-app", app: "tutorial.guide", children: [{ type: "group", id: "g-bay", bay: "b1", children: [{ type: "leaf", id: "w-note", path: ["note"], hiddenTools: ["close", "pin", "presets", "detail", "settings"] }] }] },
            { type: "leaf", id: "w-keys", path: ["keys"] },
          ],
        }
      ),
      bays: [
        {
          id: "b1",
          name: "",
          active: "s1",
          slide: "auto",
          sashes: [
            { id: "s1", name: "", content: null },
            { id: "s2", name: "", content: { type: "leaf", id: "w-clock", path: ["clock"], hiddenTools: ["close", "pin", "presets", "detail", "settings"] } },
          ],
        },
      ],
    },
    steps: [
      { text: "tutorial.bays.s1", target: { item: "notepad.editor" }, until: { manual: true } },
      { text: "tutorial.bays.s2", target: { item: "notepad.editor", tool: "next-sash" }, until: { bay: { id: "b1", active: "s2" } } },
      { text: "tutorial.bays.s3", target: { item: "hotkeys.manager" }, until: { hotkeyMore: "nextSash" } },
      { text: "tutorial.bays.s4", target: { item: "clock.face" }, until: { bay: { id: "b1", active: "s1" } } },
      { text: "tutorial.bays.s5", target: { item: "notepad.editor", tool: "collapse" }, until: { any: [{ collapsed: "g-app" }, { collapsed: "g-bay" }, { collapsed: "w-note" }] } },
      { text: "tutorial.bays.s6", target: null, until: { manual: true } },
    ],
  },
];

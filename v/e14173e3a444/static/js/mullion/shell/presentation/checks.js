/* The rules of the screen, checked on the nodes a body builds -- before they
 * are drawn, not while drawing (docs/single-dom-module-proposal.md, 描画モジュールに
 * 入れないもの). Moved out of view (2026-11-13).
 *
 * Two walks over one set of rules:
 *   light -- what is cheap enough to ask before every draw (the rules drawing
 *            used to apply as it went);
 *   full  -- everything, for the start-up gate (mount's bodyProblems), which
 *            also asks what needs a control's descriptor built.
 *
 * A problem found while the shell runs is a mistake of the spec, said the way
 * the start-up gate says it (the handler mount sets: the problem page). */

export function createChecks({ ITEM_TYPES, CONTROLS, paramNames }) {
  // What the screen side lends: how a control node is described, whether a
  // card is a list, whether an address is an entry of one, and whether the
  // shell is up (before that, problems are only collected).
  const helpers = { describe: null, cardIsList: () => false, isEntry: () => false, ready: () => false };
  const setCheckHelpers = (given) => Object.assign(helpers, given);

  // ---- saying a problem -------------------------------------------------
  const designProblems = [];
  const runtimeProblems = [];
  let designHandler = null;
  let buildingType = "";

  // The item type whose body is being built (its problems are said as its).
  const setBuildingType = (type) => {
    buildingType = type;
  };
  // Told when a body breaks the spec while the shell is already running.
  const setDesignHandler = (handler) => {
    designHandler = handler;
  };

  function reportDesign(message) {
    const type = buildingType;
    const found = { source: (type && ITEM_TYPES[type] && ITEM_TYPES[type].source) || "core", kind: "spec", message: type ? `item type "${type}": ${message}` : message };
    runtimeProblems.push(found);
    console.error(`[mullion] ${found.source}: ${found.message}`);
    if (designHandler) designHandler(runtimeProblems.slice());
  }

  function designProblem(message) {
    if (designProblems.includes(message)) return;
    designProblems.push(message);
    if (helpers.ready()) reportDesign(message);
  }

  // ---- rules, one node at a time ----------------------------------------
  const SECTION_TOOLS = (key) => `section "${key}" cannot have buttons or tools; put actions on a card or in its body`;

  function sectionToolsProblem(node) {
    if (typeof node?.sectionError === "string") return node.sectionError;
    if (node && (Object.hasOwn(node, "tools") || Object.hasOwn(node, "buttons") || Object.hasOwn(node, "actions"))) return SECTION_TOOLS(node.key);
    return "";
  }

  // Said as a node is made (NODES.section / NODES.card): a section is only the top level of a body.
  function noSectionsIn(kind, key, children) {
    for (const one of (children || []).filter(Boolean)) {
      if (one.kind === "section") designProblem(`a section ("${one.key}") inside a ${kind} ("${key}"): sections are only the top level of a body`);
    }
    return {};
  }

  // A card's port is an address: {item, key, path?}. Any other name in it is read by nobody.
  function cardPortProblem(key, port) {
    if (port && typeof port === "object") {
      const odd = Object.keys(port).filter((name) => !["item", "key", "path"].includes(name));
      if (odd.length) designProblem(`card "${key}" has a port with ${odd.map((name) => `"${name}"`).join(", ")}: a port is {item, key, path}; an entry of a list is its \`path\``);
    }
    return {};
  }

  // A list is made one way: NODES.listCard (a declaration's `list` control). A card that is a list all
  // the same, and is not an entry of a list, was made with NODES.card.
  function listCardProblem(node, parent) {
    if (!node || node.kind !== "card" || node.listCard || node.side || !helpers.cardIsList(node)) return "";
    const entry = Boolean(parent && helpers.cardIsList(parent));
    return entry ? "" : `card "${node.key}" is a list made with NODES.card; make it with NODES.listCard (a list control in a declaration)`;
  }

  // A control node may only be handed what its control takes and what the shell itself reads off the node.
  const SHELL_NODE_PARAMS = new Set(["control", "desc", "grow", "readonly", "sink", "binds", "states", "slotNodes", "viewNodes", "valueAdapter"]);

  function unknownParamsProblem(node, control) {
    if (!node || node.kind !== "control" || !control || !node.params) return "";
    const declared = paramNames(control);
    const unknown = Object.keys(node.params).filter((name) => !SHELL_NODE_PARAMS.has(name) && !declared.includes(name));
    if (unknown.length) return `control "${node.key}" (${control.name}) is given ${unknown.map((name) => `"${name}"`).join(", ")}, which it does not take`;
    // Only arguments that declare binding may read from an item property.
    const table = Array.isArray(control.params) ? {} : control.params || {};
    const unbindable = Object.keys(node.params.binds || {}).filter((name) => !table[name] || !["read", "readwrite"].includes(table[name].bind));
    return unbindable.length ? `control "${node.key}" (${control.name}) binds ${unbindable.map((name) => `"${name}"`).join(", ")}, which it does not declare as bindable` : "";
  }

  const describeQuietly = (node, ctx) => {
    if (!helpers.describe) return null;
    try {
      return helpers.describe(node, ctx);
    } catch {
      return null; // a node that cannot be resolved without a window is the window's to report
    }
  };

  // The rule of card labels (2026-10-15, user): a name goes in a card's header only when the card is an
  // entry of a list; a control that draws as a card says its name (`cardName`).
  function headerNameProblem(node, ctx) {
    if (!node || node.kind !== "control") return "";
    const desc = describeQuietly(node, ctx);
    if (!desc || desc.conversionError) return "";
    const control = desc.control;
    if (!control || control.mount || typeof control.cardName !== "function") return "";
    if ((node.params && "caption" in node.params) || (desc.params && "caption" in desc.params)) return `control "${node.key}" is given a caption: there is none -- a card is named by its label (the descriptor's), and only an entry of a list wears it in its header`;
    const name = String(control.cardName(desc) || "").trim();
    if (!name || name === "bare") return "";
    if (helpers.isEntry(desc.params && desc.params.port)) return "";
    return `control "${node.key}" draws a card with "${name}" in its header, but is not an entry of a list: name it in the section's title or the row's label`;
  }

  // A card with no name among two or more things in a section, from what the controls declare (`cardName`).
  function unnamedCardsIn(section, ctx) {
    const kids = (section.children || []).filter(Boolean);
    if (kids.length < 2) return "";
    const unnamed = kids.filter((kid) => {
      if (kid.kind !== "control") return false;
      const desc = describeQuietly(kid, ctx);
      const control = desc && desc.control;
      return Boolean(control && !control.mount && typeof control.cardName === "function" && !String(control.cardName(desc) || "").trim());
    });
    return unnamed.length ? `a card among ${kids.length} things in the section "${section.key}" has no name; name it, or put it in a row` : "";
  }

  // The control a node names itself (light walk: no descriptor is built).
  const namedControl = (node) => (node.params && typeof node.params.control === "string" ? CONTROLS[node.params.control] || null : null);

  // Every rule for one node; `full` adds the ones that build a control's descriptor.
  function nodeProblems(node, parent, ctx, { full = false, unnamed = true } = {}) {
    const found = [];
    if (node.kind === "pinned" && parent) found.push(`pinned controls ("${node.key}") must be at the top level of an item`);
    if (node.kind === "section" && parent) found.push(`a section ("${node.key}") inside a ${parent.kind} ("${parent.key}"): sections are only the top level of a body`);
    if (node.kind === "section") {
      const tools = sectionToolsProblem(node);
      if (tools) found.push(tools);
      if (full && unnamed) {
        const nameless = unnamedCardsIn(node, ctx);
        if (nameless) found.push(nameless);
      }
    }
    if (node.kind === "card") {
      for (const tool of node.tools || []) {
        if (tool && tool.hint && !/exclamation/.test(String(tool.icon || ""))) {
          found.push(`card "${node.key}" has a hint button (${tool.key}); a hint stands in a section's title or a value's label, not in a card's header`);
        }
      }
      // A card that only holds another card is a wrapper, made to carry what a section could not (its tools).
      if (/-content$/.test(String(node.key)) && !node.title && (node.children || []).length === 1 && node.children[0] && node.children[0].kind === "card") {
        found.push(`card "${node.key}" only wraps another card; give the inner card the tools, and drop the wrapper`);
      }
      const list = listCardProblem(node, parent);
      if (list) found.push(list);
    }
    if (node.kind === "control") {
      if (full) {
        const named = headerNameProblem(node, ctx);
        if (named) found.push(named);
      }
      const control = full ? (describeQuietly(node, ctx) || {}).control || null : namedControl(node);
      const unknown = unknownParamsProblem(node, control);
      if (unknown) found.push(unknown);
    }
    return found;
  }

  // The problems of a tree of nodes. `more(node)` gives what a node holds besides its children and bar
  // (a control's slot nodes).
  function checkNodes(nodes, ctx, { full = false, unnamed = true, more = () => [] } = {}) {
    const found = [];
    const walk = (node, parent) => {
      if (!node) return;
      for (const message of nodeProblems(node, parent, ctx, { full, unnamed })) if (!found.includes(message)) found.push(message);
      for (const child of [...(node.children || []), ...(node.bar || []), ...more(node)]) walk(child, node);
    };
    (Array.isArray(nodes) ? nodes : []).forEach((node) => walk(node, null));
    return found;
  }

  // Before a draw: the light rules, each problem said once.
  function checkBeforeDraw(nodes, ctx, options = {}) {
    for (const message of checkNodes(nodes, ctx, { ...options, full: false })) designProblem(message);
  }

  return {
    setCheckHelpers,
    designProblems,
    runtimeProblems,
    setBuildingType,
    setDesignHandler,
    reportDesign,
    designProblem,
    sectionToolsProblem,
    noSectionsIn,
    cardPortProblem,
    listCardProblem,
    unknownParamsProblem,
    headerNameProblem,
    unnamedCardsIn,
    checkNodes,
    checkBeforeDraw,
  };
}

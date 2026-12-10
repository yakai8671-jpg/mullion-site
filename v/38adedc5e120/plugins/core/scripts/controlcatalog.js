/* Control Catalog -- what a value can be edited with, and what it looks like
 * when it is (moved from shell/builtins/controlcatalog.js).
 *
 * The other catalogs describe things; this one has to *show* its subject,
 * because a control is nothing but the way something appears. So it keeps one
 * sample property of each value type and draws each control, in its own card of
 * a list card, over whichever sample fits it. The controls are a source
 * (`core.controls`, the registry through props:read) its app feeds into
 * `controls`; the value type filter's choices are the registry's too, so the
 * screen makes that editor itself.
 */

let CORE = null;
let describe = null;
export function initialize({ core, describe: describeFn }) {
  CORE = core;
  describe = describeFn;
}

// One sample per value type, in the order the preview should prefer them.
const SAMPLES = [
  ["sampleString", "string"],
  ["sampleNumber", "number"],
  ["samplePercent", "percent"],
  ["sampleBoolean", "boolean"],
  ["sampleEnum", "enum"],
  ["sampleVector", "vector"],
  ["sampleList", "list"],
  ["sampleGroups", "groupset"],
  ["sampleRef", "ref"],
  ["sampleNamed", "named"],
];

export const sources = {
  // Kept by the list as { id, value }: each named by its control name.
  "core.controls": (api) => api.props.controls().map((one) => ({ id: one.name, value: one })),
};

export const screens = {
  "core.controlcatalog": () => ({
    body(screen) {
      const { NODES, row, t, VALUE_TYPES } = CORE;
      const { item, ctx } = screen;
      const needle = String(screen.read("search") || "").trim().toLowerCase();
      const valueType = String(screen.read("valueType") || "");
      const controls = (screen.read("controls") || []).map((one) => one.value).filter(
        (control) => (!valueType || control.accepts.includes(valueType)) && (!needle || control.label.toLowerCase().includes(needle) || control.name.toLowerCase().includes(needle))
      );
      const dash = t("mu.value.dash");
      // Which value type to narrow to: every type the registry holds.
      const typeFilter = describe(
        {
          type: "enum",
          control: "select",
          default: "",
          options: [
            { value: "", label: t("mu.value.allTypes") },
            ...Object.entries(VALUE_TYPES)
              .filter(([, def]) => !def.legacy)
              .map(([name, def]) => ({ value: name, label: def.label ? `${t(def.label)} (${name})` : name })),
          ],
          read: () => valueType,
          write: (_api, value) => ctx.set("valueType", String(value || "")),
        },
        { key: `${item.id}-valueType`, label: t("mu.prop.controlValueType") }
      );

      const card = (control) => {
        // The sample parameters as the control registered them: they may hold functions, which a
        // value carried in from the source (kept as data) does not.
        const shipped = (CORE.CONTROLS[control.name] || {}).sampleParams || control.sampleParams;
        const sampleParams = shipped || {};
        // A bound control is shown over the first sample it accepts; a standalone one over the sample parameters it ships with.
        // Only a sample whose type can answer what the control needs of it (the same check that allows a pairing).
        const answers = (type) => (control.needs || []).every((method) => typeof VALUE_TYPES[type]?.methods?.[method] === "function");
        // A standalone control that ships none and is the preview of a type built on a sampled one (a named value's,
        // a variable's) reads a value: it is shown over that sample.
        const previews = (type) => !shipped && Object.entries(VALUE_TYPES).some(
          ([id, def]) => (id === type || (def.ancestors || []).includes(type)) && [def.preview?.control, def.preview?.edit].includes(control.name)
        );
        const sample = SAMPLES.find(([, type]) => (control.standalone ? previews(type) : control.accepts.includes(type)) && answers(type));
        const demo = sample
          ? NODES.control(`demo-${control.name}`, sample[0], { control: control.name, ...sampleParams })
          : control.standalone
            ? NODES.control(`demo-${control.name}`, { control: control.name, ...sampleParams })
            : null;
        // One that cannot be drawn says so in its card, and one that grows does not squeeze the list.
        if (demo) demo.sample = true;
        return NODES.card(
          `control-${control.name}`,
          control.label,
          [
            demo,
            NODES.props(`fields-${control.name}`, [
              row("id", t("mu.field.id"), control.name),
              row("source", t("mu.field.source"), control.source),
              row("boundTo", t("mu.field.boundTo"), sample ? t("mu.value.previewOver", { type: sample[1] }) : control.standalone ? t("mu.value.standalone") : dash),
              // The contract: what a property must be able to answer for this control to be allowed on it.
              row("needs", t("mu.field.needs"), control.needs.join(", ") || t("mu.value.none")),
              row("requiresParams", t("mu.field.requiresParams"), control.requiresParams.join(", ") || dash),
              row("params", t("mu.field.params"), (control.params || []).join(", ") || dash),
              row("accepts", t("mu.field.accepts"), control.standalone ? t("mu.value.standalone") : control.accepts.join(", ") || t("mu.value.none")),
              row("widget", t("mu.field.ownsDom"), t(control.widget ? "mu.value.yes" : "mu.value.no")),
              // Only a plugin's own control has a reason to give.
              ...(control.source !== "core" ? [row("why", t("mu.field.why"), control.why || t("mu.value.noReason"))] : []),
            ]),
          ].filter(Boolean),
          [],
          { icon: "toggles" }
        );
      };

      return [
        NODES.listCard("controls", controls.map(card), {
          port: { item: item.id, key: "controls" },
          // Searched here: named by how many were found.
          count: controls.length,
          icon: "toggles",
          bar: [NODES.control("search", "search"), NODES.control("valueType", { desc: typeFilter })],
        }),
      ];
    },
  }),
};

/* layeradd -- what to put into a layer value, at the place its control's guide was pressed.
 *
 * Opened by the layer control (core.openLayerAdd) as a grant screen, like the value
 * picker: the grant is the layer property, and its query carries the place ({parent,
 * index, depth}). Each type that depth takes is a section: a new one (the type's
 * default) and its presets (what is saved of it and what the type offers). Taking
 * one puts it in and steps back.
 */

let CORE = null;
let describe = null;
export function initialize({ core, describe: describeFn }) {
  CORE = core;
  describe = describeFn;
}

export const screens = {
  "core.layeradd": () => ({
    body(screen) {
      const { api, item, ctx } = screen;
      const { NODES, t } = CORE;
      const target = api.grant.target();
      const place = target && target.query.place;
      if (!target || !place) return [NODES.section("none", t("mu.item.layeradd"), [], { empty: t("mu.value.noTarget") })];
      const layer = describe(
        { ...target.spec, type: target.type, read: () => target.value, write: (_api, value) => api.grant.set(value) },
        { api, key: `layeradd-${target.key}`, label: target.label }
      ).property;
      const needle = String(item.props.search || "").trim().toLowerCase();
      const label = (type) => {
        const def = CORE.presetTypeDef(type);
        return def && def.label ? t(def.label) : type;
      };
      const put = (type, value) => {
        layer.insert(place, layer.blank(type, value));
        api.window.back();
      };
      // Every value that may go there, of every type that depth takes: a new one (where the type starts as
      // something) and its presets -- each with what provides it: the plugin that says it offers it (`from`), the
      // plugin of its type for a new one or one the type offers, the library for one that is saved.
      let names = new Map();
      try {
        names = new Map(api.plugins.list().map((one) => [one.id, one.name || one.id]));
      } catch (error) {
        names = new Map();
      }
      const LIBRARY = "library";
      const entries = [];
      const typesHere = layer.typesAt(Number(place.depth) || 0, { room: true, parent: place.parent || "" });
      for (const type of typesHere) {
        const def = CORE.presetTypeDef(type) || {};
        const own = def.source || "core";
        if (layer.blank(type).value != null && layer.fits(type, layer.blank(type).value)) {
          entries.push({ key: `new-${type}`, label: typesHere.length > 1 ? label(type) : t("mu.action.layerNew"), name: `${label(type)} ${t("mu.action.layerNew")}`, icon: "plus-lg", title: t("mu.action.layerNewTitle", { type: label(type) }), from: own, run: () => put(type) });
        }
        let offered = new Set();
        try {
          offered = new Set((def.offers ? def.offers({ itemId: target.itemId || "" }) || [] : []).map((one) => String(one.id)));
        } catch (error) {
          offered = new Set();
        }
        for (const entry of api.store.candidates({ type }, { for: target.itemId || "" })) {
          if (!layer.fits(type, entry.value)) continue;
          const from = entry.from || (offered.has(String(entry.id)) ? own : LIBRARY);
          entries.push({ key: `${type}-${entry.id}`, label: entry.name, name: entry.name, icon: CORE.ICONS.preset, title: `${label(type)}: ${entry.name}`, from, run: () => put(type, entry.value) });
        }
      }
      const groupName = (id) => (id === LIBRARY ? t("mu.section.library") : names.get(id) || id);
      // The providers, as Home lays out its groups: by name, the library last.
      const groups = [...new Set(entries.map((one) => one.from))].sort((a, b) => (a === LIBRARY) - (b === LIBRARY) || groupName(a).localeCompare(groupName(b)));
      const chosen = Array.isArray(item.props.groups) ? item.props.groups.filter((one) => groups.includes(one)) : [];
      const showing = chosen.length ? chosen : groups;
      const found = entries.filter((one) => !needle || one.name.toLowerCase().includes(needle) || one.title.toLowerCase().includes(needle));
      const sections = showing
        .map((id) => ({ id, inGroup: found.filter((one) => one.from === id) }))
        .filter(({ inGroup }) => inGroup.length)
        .map(({ id, inGroup }) =>
          NODES.section(`group-${id}`, `${groupName(id)} (${inGroup.length})`, [
            NODES.gallery(`entries-${id}`, inGroup.map(({ key, label: text, icon, title, run }) => ({ key, label: text, icon, title, run })), "list"),
          ])
        );
      // The search and the filter over the providers: what the screen pins (its root card's bar).
      const filter = groups.length > 1
        ? [NODES.control("filter", {
            control: "popupchecklist",
            icon: "funnel",
            title: t("mu.prop.groups"),
            items: groups.map((id) => ({ value: id, label: groupName(id), checked: showing.includes(id) })),
            // All of them, and none, are no filter.
            onChange: (checked) => ctx.set("groups", checked.length === groups.length ? [] : checked),
          })]
        : [];
      return [
        NODES.pinned("top", [NODES.bar("find", [NODES.control("search", "search"), ...filter])]),
        ...(sections.length ? sections : [NODES.section("types", t("mu.section.layerTypes"), [], { empty: t("mu.value.layerNoTypes") })]),
      ];
    },
  }),
};

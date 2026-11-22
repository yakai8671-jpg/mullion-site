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
      const { api, item } = screen;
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
      const types = layer.typesAt(Number(place.depth) || 0).filter((type) => !needle || label(type).toLowerCase().includes(needle) || type.includes(needle));
      const put = (type, value) => {
        layer.insert(place, layer.blank(type, value));
        api.window.back();
      };
      const sections = types.map((type) => {
        const saved = api.store.candidates({ type });
        return NODES.section(`type-${type}`, label(type), [
          NODES.gallery(
            `entries-${type}`,
            [
              // A new one only where the type starts as something (a type whose default is nothing has only its presets).
              ...(layer.blank(type).value == null ? [] : [{ key: "new", label: t("mu.action.layerNew"), icon: "plus-lg", title: t("mu.action.layerNewTitle", { type: label(type) }), run: () => put(type) }]),
              ...saved.map((entry) => ({ key: String(entry.id), label: entry.name, icon: CORE.ICONS.preset, title: entry.name, run: () => put(type, entry.value) })),
            ],
            "list"
          ),
        ]);
      });
      return [
        NODES.section("find", t("mu.item.layeradd"), [NODES.bar("find", [NODES.control("search", "search")])]),
        ...(sections.length ? sections : [NODES.section("types", t("mu.section.layerTypes"), [], { empty: t("mu.value.layerNoTypes") })]),
      ];
    },
  }),
};

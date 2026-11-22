/* Chooser -- browse what is saved, and copy one into a property.
 *
 * This is the only way a saved value reaches an item, and it does one
 * thing: load a value from the database and copy it in. There is no second
 * mechanism that links instead of copying. There was -- a `reusable` type
 * that held a row id so that editing the row would reach everything
 * pointing at it -- and nothing ever wanted it: the only live link in the
 * shell was a demo property, while most uses were a picker remembering
 * which row had been clicked. So a copy is all there is, which is why a
 * saved value can be deleted without breaking anything.
 *
 * Choosing from the library is not a thing one app does. Any item with a
 * property whose type has values saved can want it, and the screen is the
 * same every time: narrow to the groups you care about, find the one you
 * want, take it. So it is one item rather than a section inside each app
 * that needs it -- and a screen rather than a dropdown, because a list that
 * grows past a handful is not something to pick from a dropdown.
 *
 * What makes it generic is that the *target* says what it wants. The
 * chooser asks its API what it is choosing for, and offers what is saved of
 * that type. It never names the property itself -- it cannot: the shell
 * recorded a grant against this item when a control opened it, and
 * `grant:write` only ever answers about the grant made to whoever is
 * asking. It never knows what the value means either -- it hands it over,
 * and the property's coercion and write hook decide what happens next.
 */

// Moved from shell/builtins/chooser.js. The shell is reached through the item's
// api: grant:write (what it is choosing for, the value handed over, the picker's
// remembered view), store:read (what may be taken), window:write (the preset maker).

import { blankOf, previewCard, shapeOf, tagsRow, useCore } from "./presetview.js";

let CORE = null;
let describe = null;
let GROUPING = null;
export function initialize({ core, describe: describeFn, grouping }) {
  CORE = core;
  GROUPING = grouping;
  describe = describeFn;
  useCore(core, describeFn, grouping);
}

// What each open chooser shows as the value now. Read once, when the screen
// first draws: a run's settings are a snapshot of several windows, which is
// more than should be taken again on every key typed into the search.
const nows = new Map();

export const screens = {
  "core.chooser": () => ({
    // What this screen is choosing for, in the window's facts: the one thing
    // here that never changes while the screen is open.
    facts(screen) {
      const { api, item } = screen;
      const { t } = CORE;
      const target = api.grant.target();
      if (!target && item && item.props.type) return [{ label: t("mu.field.type"), value: item.props.type }];
      if (!target) return [{ label: t("mu.section.chooser"), value: t("mu.value.noTarget") }];
      return [
        { label: t("mu.field.deliverTo"), value: `${target.itemId}.${target.key}` },
        { label: t("mu.field.type"), value: target.type },
        { label: t("mu.field.value"), value: describe({ ...target.spec, type: target.type, read: () => target.value }, {}).property.format() },
      ];
    },
    // Sets itself up from what it was handed: where to start looking, and the
    // layout the last picker was left in. Through the accessors: the item is
    // drawn straight after mount, and a set() here would redraw every window first.
    mount(screen) {
      const { api, ctx } = screen;
      const target = api.grant.target();
      ctx.property("view").set(api.grant.view());
      if (!target) return;
      ctx.property("groups").set(target.query.groups);
      ctx.property("search").set(target.query.text);
    },
    destroy(item) {
      nows.delete(item.id);
    },
    body(screen) {
      const { api, item, ctx } = screen;
      const { NODES, ICONS, t } = CORE;
      const target = api.grant.target();
      // What is being chosen: the granted property's type, or -- opened from
      // Home -- the type this screen was pointed at, with nowhere to put it.
      const type = target ? target.type : item.props.type;
      if (!type) {
        return [
          NODES.section("none", t("mu.section.chooser"), [], { empty: t("mu.value.noTarget") }),
        ];
      }
      const spec = target ? { ...target.spec, type } : CORE.presetSpecOf(type) || { type };

      const view = item.props.view === "list" ? "list" : "grid";
      // This screen does not live long enough to remember anything, so the
      // choice between tiles and rows is handed back to the shell for the
      // next one. See openValuePicker().
      api.grant.rememberView(view);

      // The filter, over the groups this type divides its values into. Built here rather than declared, because
      // `of` -- whose groups these are -- is whatever the target asked for.
      const filter = describe(
        {
          type: "groupset",
          of: type,
          read: () => item.props.groups,
          write: (_api, value) => ctx.set("groups", value),
        },
        { api, key: "groups-" + type, label: t("mu.field.groups") }
      );

      // What may be taken: everything saved that this property would accept
      // unchanged, narrowed to the groups being looked at. The reusable type
      // used to answer this; now the spec does, through the same filter the
      // loader button uses.
      const offered = filter.property.offered();
      const showing = filter.property.showing();
      const needle = String(item.props.search || "").trim().toLowerCase();
      // Read-only: there is nothing to load into, only something to keep.
      const fixed = Boolean(target && target.spec.readonly);
      const savedType = target ? CORE.presetTypeFor(target.spec) : type;
      const entries = api.store.candidates(fixed ? { ...spec, readonly: false } : spec)
        .filter((one) => !showing.length || GROUPING.groupsOf(type, one).some((id) => showing.includes(id)))
        .filter((one) => !needle || one.name.toLowerCase().includes(needle));

      // Handed over through the API, which copies it at the boundary and
      // writes through the property's own accessor. See grant:write.
      const take = (entry) => {
        // A saved value of this very type is remembered: it can be overwritten from here. What a type offers or
        // another type supplies is no row of the library.
        const row = typeof entry.id === "number" && entry.type === savedType && api.store.value(entry.id) ? { id: entry.id, type: entry.type } : null;
        if (api.grant.set(entry.value, row)) {
          nows.delete(item.id);
          // Opened to add one (a list's add button): done once one is taken, back where it was opened from.
          if (target && target.query && target.query.once && api.window.back()) return;
          ctx.status(t("mu.status.tookValue", { name: entry.name }));
        }
      };
      // From Home there is no property: a preset is made and edited on a screen of its own.
      const edit = (from = null) => api.window.openScreen("presetmaker", { type, from: from ? String(from.id) : "" });

      const typeDef = CORE.presetTypeDef(target ? CORE.presetTypeFor(spec) : type) || CORE.presetTypeDef(type);
      const typeLabel = typeDef && typeDef.label ? t(typeDef.label) : type;

      // The value as it is now -- the property's, or what its preset would
      // keep -- and, from Home where there is no property, the type's blank.
      if ((!target || target.derivedPreset) && !nows.has(item.id)) {
        const kept = target ? api.grant.capture() : null;
        nows.set(item.id, kept ?? (target ? target.value : blankOf(shapeOf(type, null))));
      }
      // A property's own value is read as it is; only what is worked out (a run's snapshot) is kept from the first draw.
      const now = target && !target.derivedPreset ? target.value : nows.get(item.id);

      // Loaded from a saved value: the primary act is to overwrite that one with what there is now.
      const found = target && !fixed ? api.grant.origin() : null;
      const origin = found && found.type === savedType ? found : null;
      // The tags a preset is made with, or those of the one loaded: what is put on it here is kept with the rest,
      // and a loaded one's are saved as they are changed. Drafts of one preset are nothing to another.
      const tagsFor = origin ? `${origin.id}` : "";
      const draftTags = item.props.tags && item.props.tags.for === tagsFor ? item.props.tags.words : null;
      const tags = origin ? origin.tags : draftTags || (target && target.suggestedTags) || [];
      const setTags = async (words) => {
        if (!origin) return ctx.property("tags").set({ for: tagsFor, words });
        const row = api.store.value(origin.id);
        try {
          await api.store.save({ id: row.id, type: row.type, name: row.name, value: row.value, tags: words });
          CORE.refreshAll();
          ctx.status(t("mu.status.presetTagged", { name: row.name }));
        } catch (error) {
          ctx.status(t("mu.status.presetFailed", { error: error.message || error }));
        }
      };
      const keep = async (id, name, value) => {
        try {
          await api.store.save({ id, type: savedType, name, value, ...(id === null ? { tags } : {}) });
          nows.delete(item.id);
          ctx.property("name").set("");
          ctx.property("tags").set(null);
          CORE.refreshAll();
          ctx.status(t(id === null ? "mu.status.presetSaved" : "mu.status.presetOverwritten", { name }));
        } catch (error) {
          ctx.status(t("mu.status.presetFailed", { error: error.message || error }));
        }
      };
      const def = typeDef || {};
      // A value with a name of its own (a prompt part) is kept under it; its name is what is typed here, too.
      const ownName = (value) => String((typeof def.presetName === "function" && def.presetName(value)) || "").trim();
      const named = (value, name) => (typeof def.presetName === "function" && value && typeof value === "object" && "name" in value ? { ...value, name } : value);
      const overwrite = async () => {
        const value = api.grant.capture();
        if (value === null) return ctx.status(t("mu.status.presetNothing"));
        return keep(origin.id, ownName(value) || origin.name, value);
      };
      // Under the name typed, else the value's own, else the type's with a number not taken yet.
      const taken = (name) => api.store.saved(savedType).some((entry) => entry.name === name);
      const freeName = () => {
        let n = 1;
        while (taken(`${typeLabel} ${n}`)) n += 1;
        return `${typeLabel} ${n}`;
      };
      // A value that is its own name (a category) has no other.
      const fixedName = typeof def.presetName === "function" && typeof now !== "object";
      const nameFor = (value) => (fixedName ? "" : String(item.props.name || "").trim()) || ownName(value) || (target && target.suggestedName) || "";
      const create = async () => {
        const value = api.grant.capture();
        if (value === null) return ctx.status(t("mu.status.presetNothing"));
        const name = nameFor(value) || freeName();
        if (taken(name)) return ctx.status(t("mu.status.presetNameTaken", { name }));
        // The list is to show it: what it is narrowed to goes where that would hide the new one.
        ctx.property("search").set("");
        if (showing.length && !GROUPING.groupsOf(type, { value, tags }).some((id) => showing.includes(id))) ctx.property("groups").set([]);
        return keep(null, name, named(value, name));
      };
      const creates = !(typeDef && typeDef.presetNew === false);
      // The name a new one gets, or the one that would be overwritten.
      const nameRow = origin
        ? CORE.row("name", t("mu.prop.presetName"), origin.name)
        : describe(
            { type: "string", placeholder: nameFor(now) || freeName(), read: () => item.props.name, write: (_api, value) => ctx.property("name").set(String(value ?? "")) },
            { api, key: `preset-name-${item.id}`, label: t("mu.prop.presetName") }
          );

      return [
        // What there is now, and the way to keep it: a new preset, or -- loaded from one -- that one overwritten.
        // Not for a type whose choices are only what it offers (see `presetNew` on the type).
        previewCard({
          key: "now",
          title: t("mu.section.previewEmpty"),
          typeName: t("mu.item.chooser"),
          type,
          shape: target ? spec : shapeOf(type, null),
          value: now,
          inCard: true,
          content: target && creates
            ? [NODES.props("name", [...(fixedName ? [] : [nameRow]), tagsRow({ api, key: `preset-tags-${item.id}-${tagsFor}`, type: savedType, read: () => tags, write: setTags })])]
            : [],
          primary: !creates
            ? null
            : origin
              ? { key: "overwrite", icon: "save", label: t("mu.action.presetOverwrite"), title: t("mu.action.presetOverwriteTitle", { name: origin.name }), run: overwrite }
              : { key: "make", icon: ICONS.presetSave, label: t("mu.action.presetMake"), title: t("mu.action.newPresetTitle", { type: typeLabel }), run: target ? create : () => edit() },
        }),
        // The values themselves. Each tile says what it holds, in the type's
        // own words, so what is about to be copied in can be read first --
        // which is the reason this is a screen and not a dropdown.
        NODES.listCard(
          "entries",
          [
            NODES.gallery(
              "entries",
              entries.map((entry) => ({
                key: String(entry.id),
                label: entry.name,
                icon: target ? "box-arrow-in-down" : ICONS.preset,
                title: target
                  ? `${describe({ ...spec, read: () => entry.value }, {}).property.format()} → ${target.key}`
                  : `${describe({ ...spec, read: () => entry.value }, {}).property.format()} · ${t("mu.action.editPreset")}`,
                active: Boolean(origin && entry.id === origin.id),
                run: () => (fixed ? ctx.status(t("mu.status.presetReadonly")) : target ? take(entry) : edit(entry)),
              })),
              view
            ),
          ],
          {
            title: t("mu.list.count", { n: entries.length.toLocaleString(), type: t("mu.item.chooser") }),
            // What to look for, which groups to look in -- only where the type or a tag divides them -- and how
            // to lay out what turns up.
            bars: [[
              NODES.control("search", "search"),
              ...(offered.length
                ? [
                    NODES.control("filter", {
                      control: "popupchecklist",
                      icon: "funnel",
                      title: t("mu.prop.presetTags"),
                      items: offered.map((one) => ({ value: one.id, label: one.label, checked: showing.includes(one.id) })),
                      // All of them, and none, are no filter.
                      onChange: (checked) => ctx.set("groups", checked.length === offered.length ? [] : checked),
                    }),
                  ]
                : []),
              NODES.control("view", "view"),
            ]],
          }
        ),
      ];
    },
  }),
};

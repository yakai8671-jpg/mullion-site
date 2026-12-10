import * as store from "./store.js";
import { createActions } from "./actions.js";

const { connect, ...api } = store;

export default {
  setup(ctx) {
    const registry = ctx.use("registry");
    const values = ctx.use("values");
    // What items tells the person (an item's label, a property's name, an action's question,
    // status and progress, a refusal) is a message ({ key, args }), said where it is shown.
    // The one text made here is the plugin's own: the t its action is handed, through the slot
    // presentation fills. Until it is filled a key stands for itself.
    const say = ctx.slot("say", (message) => (message && typeof message === "object" ? message.key : String(message ?? "")));
    const t = (key, args) => say(args ? { key, args } : { key });
    connect(registry, values);
    const emit = ctx.emitter();
    const actions = createActions({
      registry,
      values,
      t,
      getItem: api.getItem,
      host: ctx.slot("actionHost"),
      emit,
    });
    // The items `keep` says no to leave: their jobs end, their type lets go
    // of them (destroy), and items says which went (`remove`).
    function removeItems(keep) {
      const gone = api.keepItems(keep);
      for (const item of gone) {
        actions.retireItem(item);
        registry.ITEM_TYPES[item.type]?.destroy?.(item);
      }
      if (gone.length) emit("remove", { ids: gone.map((item) => item.id) });
      return gone;
    }
    // Values the shell sets on an item itself, not through a property (a screen's own fields,
    // a body check's samples): `props` is { key: value }, `by` who wrote them.
    function writeProps(item, props, by) {
      for (const [key, value] of Object.entries(props)) values.writeValue(item, key, value, { by });
    }
    return { ...api, ...actions, removeItems, writeProps };
  },
};

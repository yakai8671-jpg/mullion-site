// Confirmation is supplied by the caller; no page elements enter this module.
export function createBayActions({ bayRecord, bayList, removeBay, addSash, removeSash, presentFrameMessage, presentBay, stepSash }) {
  return id => ({
    step(direction) {
      if (direction !== "next" && direction !== "previous") return false;
      return stepSash(id, direction === "next" ? 1 : -1);
    },
    // A new empty sash after the others, on show at once (the bay shows its placeholder, ready for windows).
    addSash() {
      if (!bayRecord(id)) return false;
      return Boolean(addSash(id));
    },
    // The sash on show, when it holds no window: the bay goes on to the next one (or shows its placeholder).
    removeSash() {
      const record = bayRecord(id);
      if (!record || !record.active) return false;
      return removeSash(id, record.active);
    },
    async remove(confirm) {
      const record = bayRecord(id);
      if (!record) return false;
      const kept = bayList().find(one => one.id === id);
      const windows = kept ? kept.sashes.reduce((n, one) => n + one.windows, 0) : 0;
      if (windows && !(await confirm(presentFrameMessage("removeBay", { name: presentBay(id).name, count: windows }), { title: presentBay(id).name, danger: true }))) return false;
      if (!bayRecord(id)) return false;
      return removeBay(id);
    },
  });
}

// Confirmation is supplied by the caller; no page elements enter this module.
export function createBayActions({ bayRecord, bayList, removeBay, presentFrameMessage, presentBay, stepSash }) {
  return id => ({
    step(direction) {
      if (direction !== "next" && direction !== "previous") return false;
      return stepSash(id, direction === "next" ? 1 : -1);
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

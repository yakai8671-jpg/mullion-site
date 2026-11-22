// The box model of an element, drawn as a box: the fields outside it (top, start, end, bottom: a margin, say), the
// box itself -- the element's edge, where a border is -- and the fields inside it (innerTop ...: a padding), then
// two optional rows of shorthands under it. Centred in its place.
function edgeform({ controls }) {
  const OUTER = ["top", "start", "end", "bottom"];
  const INNER = ["innerTop", "innerStart", "innerEnd", "innerBottom"];
  const ROWS = ["first", "second"];
  const stacked = (name) => /top|bottom/i.test(name);
  const hooks = {
    render(desc) {
      const host = document.createElement("div");
      host.className = "mu-edgeform";
      host.__forms = {};
      const part = (name, parent) => {
        const form = controls.fieldform.render({ params: { fields: [], layout: "row" } });
        form.classList.add("mu-edgeform-part", `is-${name}`);
        host.__forms[name] = form;
        parent.append(form);
      };
      const ring = document.createElement("div");
      ring.className = "mu-edgeform-ring";
      OUTER.forEach((name) => part(name, ring));
      // The element's edge: a dashed box with the inner fields inside it, round what it holds.
      const box = document.createElement("div");
      box.className = "mu-edgeform-box";
      INNER.forEach((name) => part(name, box));
      const center = document.createElement("div");
      center.className = "mu-edgeform-center";
      box.append(center);
      ring.append(box);
      host.append(ring);
      ROWS.forEach((name) => part(name, host));
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      const groups = desc.params.groups || {};
      for (const [name, form] of Object.entries(host.__forms)) {
        const fields = groups[name] || [];
        form.hidden = !fields.length;
        controls.fieldform.update(form, { params: { fields, layout: stacked(name) ? "stack" : "row" } });
      }
    },
  };
  return hooks;
}
export const controls = { edgeform };

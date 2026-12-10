/* A record as a side card of field choices. */
function recordcard({ core, card: cardApi, controls }) {
  const { t } = core;
  const hooks = {
    render(desc) {
      const { card, body, grip } = cardApi.buildSide("mu-recordcard");
      const form = controls.fieldform.render({ params: { fields: [] } });
      const remove = cardApi.button({ verb: "delete", className: "mu-recordcard-remove" });
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        if (card.__remove) card.__remove();
      });
      body.append(form, remove);
      card.__parts = { grip, form, remove };
      hooks.update(card, desc);
      return card;
    },
    update(card, desc) {
      const p = desc.params;
      const { form, remove, grip } = card.__parts;
      const readonly = Boolean(desc.readonly);
      const value = desc.value;
      const fields = (p.lead || []).map((one) => ({ key: one.key, kind: "readout", label: one.label, value: one.value }));
      if (value === null || value === undefined) {
        fields.push({ key: "empty", kind: "readout", label: p.emptyLabel ? t(p.emptyLabel) : "", value: p.empty ? t(p.empty) : "" });
      } else {
        for (const name of desc.property.fields()) {
          const field = desc.property.field(name);
          const given = (p.options && p.options[name]) || (typeof field.options === "function" ? field.options() : null);
          // A field with nothing to choose from (a word, a number) is typed into.
          if (!given) {
            fields.push({
              key: name,
              label: t(field.params.label || name),
              kind: "text",
              value: value[name] ?? "",
              onChange: (raw) => desc.property.set({ ...desc.property.get(), [name]: raw }),
            });
            continue;
          }
          const choices = given.map((one) => [one.value, one.label]);
          fields.push({
            key: name,
            label: t(field.params.label || name),
            value: value[name],
            options: choices,
            // The option's own value, not the select's text: a number stays one.
            onChange: (raw) => {
              const found = choices.find(([option]) => String(option) === String(raw));
              if (found) desc.property.set({ ...desc.property.get(), [name]: found[0] });
            },
          });
        }
      }
      controls.fieldform.update(form, { params: { fields, readonly } });
      // Nothing selected: the guide alone -- no header, no delete.
      const empty = value === null || value === undefined;
      card.classList.toggle("is-empty", empty);
      remove.hidden = empty;
      card.__remove = p.onRemove || null;
      remove.title = t(p.removeTitle || "mu.action.delete");
      remove.setAttribute("aria-label", t(p.removeTitle || "mu.action.delete"));
      remove.disabled = readonly || !p.onRemove || empty;
      grip.title = t("mu.port.grip");
    },
  };
  return hooks;
}

export const controls = { recordcard };

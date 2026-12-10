/* Profiles (backend/profiles.py): where the data is kept, and which of them the
 * server opens. Moved from shell/builtins/profilelist.js: the list is a source
 * (`core.profiles`, asked of the server; shell/sources), linked into the
 * Profiles item by its app; its buttons are actions. */

let CORE = null;
export function initialize({ core }) {
  CORE = core;
}

const size = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export const sources = {
  // One entry a profile, as the list shows it: what it is to the server is said
  // in words here, since the item only binds what it holds.
  "core.profiles": async (api, { t }) => {
    const state = await api.app.profiles();
    const locked = Boolean(state && state.locked);
    // Kept by the list as { id, value }: each named by the profile's id.
    return ((state && state.profiles) || []).map((one) => ({ id: one.id, value: {
      id: one.id,
      name: one.name || t("mu.profile.default"),
      dir: one.dir || "",
      state: [one.active ? t("mu.profile.inUse") : "", one.default ? t("mu.profile.isDefault") : ""].filter(Boolean).join(" · ") || t("mu.profile.idle"),
      data: one.hasData ? size(one.bytes) : t("mu.profile.noData"),
      icon: one.active ? "person-check" : "person",
      active: Boolean(one.active),
      default: Boolean(one.default),
      managed: Boolean(one.managed),
      editable: !locked,
      removable: !locked && !one.active && !one.default,
    } }));
  },
  // A server started on one data directory (MULLION_DATA_DIR): nothing here can be changed.
  "core.profiles.locked": async (api) => Boolean((await api.app.profiles())?.locked),
};

export const actions = {
  // The one a server opens when a page does not ask for another: nothing restarts.
  "core.profile.default": {
    async run({ id }, { api }) {
      await api.app.setDefaultProfile(id);
      return {};
    },
  },
  // Open it: the server starts again with it asked for (the default is left as it is).
  "core.profile.open": {
    async run({ id, name }, { api, confirm, status, t }) {
      const ok = await confirm("mu.profile.switchBody", { name }, { title: "mu.profile.switchTitle", okText: t("mu.profile.switchOk"), danger: true });
      if (!ok) return {};
      status("mu.status.restarting");
      const was = await api.app.switchProfile(id);
      if (await api.app.waitBack(was)) CORE.reloadPage();
      else status("mu.status.restartFailed");
      return {};
    },
  },
  // A new profile: the name, and where to keep it (empty: a folder of its own under
  // profiles/ beside the server). Made, the fields are emptied and the window goes
  // back to where it was opened from (the list, which asks the server again: an
  // action has run).
  "core.profile.create": {
    async run({ name, dir }, { api, status }) {
      const trimmed = String(name || "").trim();
      await api.app.createProfile(trimmed, String(dir || "").trim());
      status("mu.profile.created", { name: trimmed });
      api.window.back();
      return { name: "", dir: "" };
    },
  },
  "core.profile.rename": {
    async run({ id, name }, { api, prompt }) {
      const next = await prompt("mu.profile.renamePrompt", {}, { title: "mu.profile.rename", value: name || "" });
      if (next) await api.app.renameProfile(id, next);
      return {};
    },
  },
  // Taken out of the list: a profile made here keeps its directory, renamed; one kept elsewhere is not touched.
  "core.profile.remove": {
    async run({ id, name, managed }, { api, confirm, t }) {
      const ok = await confirm(managed ? "mu.profile.removeBody" : "mu.profile.removeOutsideBody", { name }, { title: "mu.profile.removeTitle", okText: t("mu.profile.removeOk"), danger: true });
      if (ok) await api.app.removeProfile(id);
      return {};
    },
  },
};

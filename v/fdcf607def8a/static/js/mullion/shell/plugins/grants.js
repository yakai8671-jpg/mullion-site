// What a plugin is handed under plugins:read and plugins:write (permissions hands it out).
import { loadedPlugins } from "./plugins.js";
import { fetchJSON } from "./deps.js";

export const pluginsGrants = {
  // What the shell loaded from outside itself, including what refused to
  // load. Read-only: installing is not something an item gets to do.
  "plugins:read": () => ({
    list: () =>
      loadedPlugins.map((entry) => ({
        id: entry.id,
        status: entry.status,
        error: entry.error || "",
        name: entry.manifest ? entry.manifest.name : entry.id,
        version: entry.manifest ? entry.manifest.version : "",
        permissions: entry.manifest ? entry.manifest.permissions : [],
        requires: entry.manifest ? entry.manifest.requires || [] : [],
        requiredBy: entry.manifest ? entry.manifest.requiredBy || [] : [],
        // Switched off by this profile, or off because a plugin it requires is.
        enabled: entry.status !== "disabled",
        // Part of the shell (manifest `core`): never switched off.
        core: Boolean(entry.manifest && entry.manifest.core),
        offBecause: entry.manifest && entry.manifest.off ? entry.manifest.off.because || [] : [],
      })),
  }),
  // Which plugins this profile uses. The shell loads plugins once, so a change is
  // taken up when the page is read again (the caller reloads it).
  "plugins:write": () => ({
    // {id, enabled, together}. Others that have to change with it, and `together` not
    // true: it rejects with `.conflict = {needs: "dependents" | "requirements", others: [{id, name}]}`
    // and nothing changed.
    setEnabled: async (id, enabled, together = false) => {
      try {
        return await fetchJSON("/api/plugins/enabled", { method: "POST", body: { id, enabled, together } });
      } catch (error) {
        if (error.status === 409 && error.body && error.body.needs) error.conflict = error.body;
        throw error;
      }
    },
  }),
};

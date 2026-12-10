// Providers supply data and subscriptions; this control owns the status row.
export const controls = {
  livestatus: (api) => ({
    mount(host, desc) {
      const provider = api.core.LIVE_PROVIDERS.get(desc.control.name);
      host.dataset.service = desc.params?.service || "";
      // Placed as itself (the control catalog's sample), with no provider: an idle row named by its service.
      // A plugin's control that extends it and lists a provider it did not register fails to load (plugins.js).
      if (!provider) {
        api.core.paintStatusRow(host, { name: desc.params?.service || "" });
        return;
      }
      host.__live = provider.build(api, desc, row => api.core.paintStatusRow(host, row));
    },
    update(host, desc) {
      host.dataset.service = desc.params?.service || "";
      host.__live?.update(desc);
    },
    unmount(host) { host.__live?.dispose(); host.__live = null; },
  }),
};

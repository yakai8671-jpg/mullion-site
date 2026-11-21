// Providers supply data and subscriptions; this control owns the status row.
export const controls = {
  livestatus: (api) => ({
    mount(host, desc) {
      const provider = api.core.LIVE_PROVIDERS.get(desc.control.name);
      if (!provider) throw new Error(`no live provider for "${desc.control.name}"`);
      host.dataset.service = desc.params?.service || "";
      host.__live = provider.build(api, desc, row => api.core.paintStatusRow(host, row));
    },
    update(host, desc) {
      host.dataset.service = desc.params?.service || "";
      host.__live?.update(desc);
    },
    unmount(host) { host.__live?.dispose(); host.__live = null; },
  }),
};

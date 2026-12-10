// Prepare transient screens and their narrowly scoped grants without page elements.
export function createScreenActions({ findLeaf, currentItemId, itemTypes, createItem, bindProperty, sharePort, grants }) {
  return {
    prepareGrantScreen(windowId, screenType, desc, query = {}) {
      const leaf = findLeaf(windowId);
      if (!leaf) return null;
      const itemId = currentItemId(leaf);
      if (!itemId) return null;
      const picker = createItem(screenType, null);
      grants.set(picker.id, {
        itemId, key: desc.key, label: desc.label, type: desc.type, spec: desc.params, api: desc.api,
        query: {
          groups: Array.isArray(query.groups) ? query.groups.map(String) : [],
          text: typeof query.text === "string" ? query.text : "",
          // Where in the value the screen puts what it makes (a layer's place), when it adds rather than replaces.
          place: query.place && typeof query.place === "object" ? { ...query.place } : null,
          // Opened to take one value and be done (a list's add): the screen goes back once one is taken.
          once: query.once === true,
        },
        // Where the value is, when it is at a port: the preset it is loaded from is remembered there.
        port: query.port && typeof query.port === "object" ? { ...query.port } : null,
      });
      return { windowId: leaf.id, itemId: picker.id };
    },
    prepareScreen(windowId, type, { props = {}, grantFrom = null, shares = [] } = {}) {
      const leaf = findLeaf(windowId);
      if (!leaf || !itemTypes[type]) return null;
      const screen = createItem(type, null);
      for (const [key, value] of Object.entries(props)) bindProperty(screen, key, null).set(value);
      for (const [key, from] of shares) sharePort({ item: screen.id, key }, from);
      const grant = grantFrom ? grants.get(grantFrom) : null;
      if (grant && grant.kind !== "subtree") {
        grants.set(screen.id, { ...grant, query: { ...grant.query, groups: [...grant.query.groups] } });
      }
      return { windowId: leaf.id, itemId: screen.id };
    },
  };
}

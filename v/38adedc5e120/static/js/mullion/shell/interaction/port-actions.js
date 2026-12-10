// What a card's copy button does, what a port follows (a link or a share) and the one way to stop following it, and a share made
// from a port the person pointed at. The badge that shows it is render's.
export function createPortActions({ portLink, unlinkPort, portShare, sharePort, unsharePort, writeText, presetOrigin, setPresetOrigin, ROOT_PRESET, savedValue }) {
  const followActions = (port) => {
    const following = port ? portLink(port) || portShare(port) : null;
    if (!following) return null;
    return { following, stop: () => (following.share ? unsharePort(port) : unlinkPort(port)) };
  };
  return {
    // A card's text to the system clipboard; true when it went (the browser may say no).
    copyText: (text) => writeText(String(text ?? "")),
    // null when the port follows nothing; else { following, stop }.
    ROOT_PRESET,
    followActions,
    // What a port's badge says: what it follows, else the preset it was loaded from (while that is
    // kept). Following locks the value; having come from a preset does not: hence the two.
    badgeActions(port) {
      const follow = followActions(port);
      if (follow || !port) return follow;
      const origin = presetOrigin(port);
      const kept = origin && savedValue(origin.id);
      if (!kept || kept.type !== origin.type) return null;
      return { following: { preset: true, label: kept.name }, stop: () => setPresetOrigin(port, null) };
    },
    // `found` is what the pointing gave ({ item, key, path }); the item's own property shares it.
    sharePicked(itemId, key, found) {
      return sharePort({ item: itemId, key }, { item: found.item, key: found.key, path: found.path });
    },
  };
}

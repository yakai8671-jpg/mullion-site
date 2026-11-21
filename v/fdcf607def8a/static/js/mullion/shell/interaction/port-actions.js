// What a card's copy button does, what a port follows (a link or a share) and the one way to stop following it, and a share made
// from a port the person pointed at. The badge that shows it is render's.
export function createPortActions({ portLink, unlinkPort, portShare, sharePort, unsharePort, writeText }) {
  return {
    // A card's text to the system clipboard; true when it went (the browser may say no).
    copyText: (text) => writeText(String(text ?? "")),
    // null when the port follows nothing; else { following, stop }.
    followActions(port) {
      const following = port ? portLink(port) || portShare(port) : null;
      if (!following) return null;
      return { following, stop: () => (following.share ? unsharePort(port) : unlinkPort(port)) };
    },
    // `found` is what the pointing gave ({ item, key, path }); the item's own property shares it.
    sharePicked(itemId, key, found) {
      return sharePort({ item: itemId, key }, { item: found.item, key: found.key, path: found.path });
    },
  };
}

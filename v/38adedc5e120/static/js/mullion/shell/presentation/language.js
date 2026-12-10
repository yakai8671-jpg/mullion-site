// Presentation remembers the language used for the last complete draw.
export function createLanguageTracker(language) {
  let last = null;
  return {
    start() { last = language(); },
    changed() {
      const now = language();
      if (now === last) return false;
      last = now;
      return true;
    },
  };
}

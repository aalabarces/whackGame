/**
 * localStorage, or something that behaves like it.
 *
 * Browsers expose window.localStorage and then throw on use: over file:// in
 * some browsers, in private modes, and whenever a user has blocked site data.
 * The only reliable test is a real write, which is what this does once at
 * startup -- see balloonGame/src/highscores.js, which learned the same lesson.
 *
 * Deliberately a copy of those twenty lines rather than an import. Importing
 * would make blocksGame/ depend on balloonGame/ for a helper, and the repo has
 * already ruled on this trade: debug/lidar-events.js duplicates a dozen lines
 * from client/touch-client.js on purpose so two front-ends stay independent.
 * Rule of three -- if a third consumer appears, promote it to client/.
 */
class StorageProbe {
  /**
   * @returns {{ getItem, setItem, removeItem, available: boolean }}
   *   `available` is false when the fallback is in play, so a caller can warn
   *   the operator that nothing will persist rather than failing silently.
   */
  static create(globalObj) {
    const g = globalObj || (typeof globalThis !== 'undefined' ? globalThis : null);
    const real = StorageProbe.probe(g);
    if (real) return { getItem: k => real.getItem(k), setItem: (k, v) => real.setItem(k, v), removeItem: k => real.removeItem(k), available: true };
    return StorageProbe.memory();
  }

  static probe(g) {
    if (!g) return null;
    try {
      const ls = g.localStorage;
      if (!ls) return null;
      const key = '__blocksgame_probe__';
      ls.setItem(key, '1');
      ls.removeItem(key);
      return ls;
    } catch (err) {
      // Not fatal, and not worth a console error on every load: the caller
      // reports it once, in the UI, where an operator will actually see it.
      return null;
    }
  }

  /** In-memory stand-in. Everything works; nothing survives a reload. */
  static memory() {
    const map = new Map();
    return {
      getItem: k => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { map.set(k, String(v)); },
      removeItem: k => { map.delete(k); },
      available: false,
    };
  }
}

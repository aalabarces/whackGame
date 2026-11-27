/**
 * The logo image, as a Blob in IndexedDB.
 *
 * IndexedDB rather than localStorage because localStorage caps around 5 MB and
 * only holds strings, so a logo would have to be base64'd -- inflating it by a
 * third to sit inside a budget shared with the settings. IndexedDB stores the
 * raw Blob at whatever size it is, and createObjectURL consumes a Blob directly.
 *
 * Deliberately Pixi-free, which is what lets dashboard/ reuse this class
 * verbatim to WRITE the logo. Blob -> Texture is texture-factory.js's job.
 *
 * The overriding design rule here: a DECORATIVE asset must never be able to stop
 * the game booting. Every method resolves rather than rejecting, `null` means
 * "no logo", and unavailability is memoised so a broken environment costs one
 * probe rather than one per call.
 */
class LogoStore {
  constructor(game) {
    this.game = game;
    this.dbPromise = null;
    this.unavailable = false;
  }

  static get DB_NAME() { return 'whackgame'; }
  static get DB_VERSION() { return 1; }
  static get STORE() { return 'assets'; }
  /** How long to wait for open() before giving up. See open(). */
  static get OPEN_TIMEOUT_MS() { return 3000; }

  static available() {
    try {
      return typeof indexedDB !== 'undefined' && !!indexedDB;
    } catch (err) {
      return false;
    }
  }

  /**
   * @returns Promise<IDBDatabase|null> -- never rejects.
   *
   * Four independent failure paths, all of which happen in the wild:
   *   1. indexedDB is undefined (Chrome blocks it entirely for file:// origins,
   *      which makes this the NORMAL double-click-to-play path, not an edge
   *      case -- see PlaceholderLogo).
   *   2. indexedDB.open() throws SYNCHRONOUSLY (Firefox private browsing).
   *   3. The request fires onerror.
   *   4. The request fires onblocked -- and with no other tab open that is a
   *      hang with no error at all, which is why the timeout below exists. It
   *      is the path people skip and the one that matters: a game that never
   *      boots because of a logo is the worst outcome available here.
   */
  open() {
    if (this.unavailable) return Promise.resolve(null);
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise(resolve => {
      if (!LogoStore.available()) { this.unavailable = true; resolve(null); return; }

      let settled = false;
      const finish = db => {
        if (settled) return;
        settled = true;
        if (!db) this.unavailable = true;
        resolve(db);
      };

      const timer = setTimeout(() => finish(null), LogoStore.OPEN_TIMEOUT_MS);

      let request;
      try {
        request = indexedDB.open(LogoStore.DB_NAME, LogoStore.DB_VERSION);
      } catch (err) {
        clearTimeout(timer);
        finish(null);
        return;
      }

      request.onupgradeneeded = () => {
        const db = request.result;
        // Guarded so a future version bump is additive rather than a rewrite.
        if (!db.objectStoreNames.contains(LogoStore.STORE)) {
          // No keyPath: out-of-line string keys. There is exactly one logo, and
          // a keyPath'd store invites a collection, which immediately needs a
          // "which one is active" pointer -- a second source of truth for no
          // gain. Per-difficulty logos would just be the key 'logo:hard'.
          db.createObjectStore(LogoStore.STORE);
        }
      };
      request.onsuccess = () => { clearTimeout(timer); finish(request.result); };
      request.onerror = () => { clearTimeout(timer); finish(null); };
      request.onblocked = () => { clearTimeout(timer); finish(null); };
    });

    return this.dbPromise;
  }

  transaction(mode) {
    return this.open().then(db => {
      if (!db) return null;
      try {
        return db.transaction(LogoStore.STORE, mode).objectStore(LogoStore.STORE);
      } catch (err) {
        return null;
      }
    });
  }

  /**
   * Store (or replace) the logo.
   *
   * Replacement needs no orphan cleanup by construction: same key, one
   * readwrite transaction.
   *
   * Metadata is stored ALONGSIDE the blob even though SettingsStore mirrors it
   * in localStorage, so IndexedDB alone is enough to rebuild that mirror if
   * localStorage is cleared. The two stores can then be temporarily out of sync
   * but never unrecoverably so.
   *
   * @returns Promise<meta|null> -- null means the write did not happen.
   */
  put(key, blob, meta) {
    const record = {
      blob: blob,
      name: (meta && meta.name) || '',
      type: (meta && meta.type) || (blob && blob.type) || '',
      bytes: (meta && meta.bytes) || (blob && blob.size) || 0,
      width: (meta && meta.width) || 0,
      height: (meta && meta.height) || 0,
      updatedAt: new Date().toISOString(),
    };
    return this.transaction('readwrite').then(store => {
      if (!store) return null;
      return new Promise(resolve => {
        let req;
        try { req = store.put(record, key); } catch (err) { resolve(null); return; }
        req.onsuccess = () => resolve(record);
        req.onerror = () => resolve(null);
      });
    }).catch(() => null);
  }

  /**
   * @returns Promise<record|null>
   *
   * `null` for "no logo yet" is deliberate rather than a rejection: a missing
   * OPTIONAL asset is a normal state, and rejecting would force every caller
   * into a try/catch whose body means "use the placeholder" -- control flow by
   * exception for the common case.
   */
  get(key) {
    return this.transaction('readonly').then(store => {
      if (!store) return null;
      return new Promise(resolve => {
        let req;
        try { req = store.get(key); } catch (err) { resolve(null); return; }
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    }).catch(() => null);
  }

  clear(key) {
    return this.transaction('readwrite').then(store => {
      if (!store) return false;
      return new Promise(resolve => {
        let req;
        try { req = store.delete(key); } catch (err) { resolve(false); return; }
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      });
    }).catch(() => false);
  }
}

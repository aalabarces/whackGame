/**
 * Blob -> PIXI.Texture, and the object-URL bookkeeping that goes with it.
 *
 * Split from LogoStore so that all the IndexedDB code stays Pixi-free and the
 * dashboard can reuse it. This half is the only place that knows about Pixi.
 */
class TextureFactory {
  constructor(game) {
    this.game = game;
    this.objectUrls = [];
  }

  /**
   * @returns Promise<PIXI.Texture> -- rejects, and the caller falls back to the
   *          placeholder. This is the one place a rejection is right: the caller
   *          has a concrete alternative and needs to know the load failed.
   */
  fromBlob(blob) {
    const url = URL.createObjectURL(blob);
    // Deliberately NOT revoked when the load resolves.
    //
    // Revoking immediately is the tempting move and it is a latent bug: Pixi's
    // texture source may re-read the URL on a GPU context loss or a renderer
    // re-upload, and a revoked URL silently produces a blank texture -- so the
    // logo vanishes minutes later with nothing in the console. One string per
    // session is not a leak worth chasing; Game.destroy() cleans up.
    this.objectUrls.push(url);
    // Blob URLs are unique per call, so Assets cannot serve a stale cached
    // texture when the dashboard changes the logo and the game re-reads it.
    // Assets.load works in v8 with no prior Assets.init().
    return PIXI.Assets.load({ src: url, loadParser: 'loadTextures' });
  }

  destroy() {
    for (let i = 0; i < this.objectUrls.length; i++) {
      try { URL.revokeObjectURL(this.objectUrls[i]); } catch (err) { /* nothing to do */ }
    }
    this.objectUrls.length = 0;
  }
}

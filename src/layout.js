/**
 * Fit the logical play area into the viewport, centred and letterboxed.
 *
 * The game is authored at a fixed logical resolution (CONFIG.screen) and the
 * whole scene is scaled to fit whatever display it lands on. That is what lets
 * the same build run on a laptop now and on the video wall later without
 * touching gameplay code, and it composes to the identity with
 * client/touch-client.js's `contain` mapping, so a wall pixel arrives as the
 * same logical pixel at any window size.
 */
class Layout {
  constructor(game, app, root, cfg) {
    this.game = game;
    this.app = app;
    this.root = root;
    this.cfg = cfg;
    this.W = cfg.screen.logicalWidthPx;
    this.H = cfg.screen.logicalHeightPx;
    this.appliedW = -1;
    this.appliedH = -1;
    this.scale = 1;
  }

  /**
   * Checked EVERY FRAME against the last applied size, rather than only on the
   * window resize event.
   *
   * At boot the renderer can report a pre-layout size (534x415 was observed for
   * a 1280x720 window) and, since no resize event follows, a one-shot layout
   * leaves the game stranded at the wrong scale forever -- with touches landing
   * on the wrong blocks and no way to recover but a reload. Comparing
   * dimensions makes it self-correcting and costs two integer compares a frame.
   */
  apply() {
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    if (sw === this.appliedW && sh === this.appliedH) return false;
    this.appliedW = sw;
    this.appliedH = sh;
    const scale = Math.min(sw / this.W, sh / this.H);
    this.scale = scale;
    this.root.scale.set(scale);
    this.root.x = (sw - this.W * scale) / 2;
    this.root.y = (sh - this.H * scale) / 2;
    return true;
  }

  /**
   * Client coordinates -> logical game coordinates.
   *
   * app.screen.* is in CSS pixels under autoDensity: true, which is the same
   * space getBoundingClientRect() reports, so devicePixelRatio does not appear
   * anywhere in this math. Putting it in would double-scale on a retina display.
   */
  toLogical(clientX, clientY) {
    const rect = this.app.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.root.x) / this.root.scale.x,
      y: (clientY - rect.top - this.root.y) / this.root.scale.y,
    };
  }
}

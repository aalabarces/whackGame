/**
 * A ring under every contact the game is acting on.
 *
 * Ported from balloonGame/src/render.js's drawPointers, and it exists for the
 * same reason: a glass wall gives no feedback of its own, so a contact the
 * tracker never confirmed looks exactly like one it did. A missed detection and
 * a mis-aimed swat become indistinguishable -- to a player, and to anyone tuning
 * detection/ in ../config.json. Drawing what the game actually sees separates
 * them.
 *
 * Drawn above everything on purpose, including the UI: "did the wall see me" is
 * a question you ask most on the attract screen, where nothing else moves in
 * response to a hand.
 */
class PointerOverlay {
  constructor(game, graphics, cfg) {
    this.game = game;
    this.g = graphics;
    this.cfg = cfg;
  }

  draw(pointers) {
    const g = this.g;
    g.clear();
    const p = this.cfg.pointer;
    if (!p.showIndicators) return;
    for (let i = 0; i < pointers.length; i++) {
      const c = pointers[i];
      // Deliberately smaller than a block: this marks where the wall thinks the
      // hand is, and drawing it block-sized would imply a precision the
      // +/-30 mm tracker does not have.
      g.circle(c.x, c.y, p.radiusPx)
        .fill({ color: this.cfg.colors.accent, alpha: p.fillAlpha })
        .stroke({ width: p.ringWidthPx, color: this.cfg.colors.accent, alpha: 0.9 });
      g.circle(c.x, c.y, p.coreRadiusPx)
        .fill({ color: this.cfg.colors.text, alpha: 0.95 });
    }
  }
}

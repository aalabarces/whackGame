/**
 * The mark used when no logo has been configured.
 *
 * Purely procedural -- no network, no IndexedDB, no asset file -- because Chrome
 * blocks IndexedDB entirely for file:// origins. That makes the placeholder the
 * NORMAL double-click-to-play experience rather than an edge case, so it has to
 * look deliberate.
 *
 * And it has to be a MARK, not an empty square. A flat coloured rectangle is
 * indistinguishable from "the logo failed to load", so the first question would
 * be "is the logo broken?". Drawing something obviously placeholder-shaped, plus
 * the notice the HUD shows alongside it, answers that before it is asked.
 */
class PlaceholderLogo {
  /**
   * Rendered once into a texture and shared by every block.
   *
   * One texture, N sprites. Re-drawing a Graphics per block would be N times the
   * geometry for an identical result, and at a 16x8 grid that is 128 copies.
   */
  static createTexture(renderer, cfg) {
    const S = 256;
    const g = new PIXI.Graphics();
    const inset = S * 0.10;
    const side = S - inset * 2;

    g.roundRect(inset, inset, side, side, S * 0.10)
      .stroke({ width: S * 0.045, color: cfg.colors.textDim, alpha: 0.85 });

    // A diagonal, so the shape reads as "nothing here" rather than as a frame.
    g.moveTo(inset + side * 0.18, inset + side * 0.82)
      .lineTo(inset + side * 0.82, inset + side * 0.18)
      .stroke({ width: S * 0.035, color: cfg.colors.textDim, alpha: 0.55 });

    g.circle(S / 2, S / 2, S * 0.045).fill({ color: cfg.colors.textDim, alpha: 0.9 });

    const label = new PIXI.Text({
      text: 'LOGO',
      style: {
        fontFamily: TextFactory.FONT,
        fontSize: S * 0.135,
        fill: cfg.colors.textDim,
        fontWeight: 'bold',
        letterSpacing: S * 0.012,
      },
    });
    label.anchor.set(0.5);
    label.x = S / 2;
    label.y = S * 0.78;

    const holder = new PIXI.Container();
    holder.addChild(g, label);

    const texture = renderer.generateTexture(holder);
    holder.destroy({ children: true });
    return texture;
  }
}

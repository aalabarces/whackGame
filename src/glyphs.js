/**
 * Small marks drawn in Graphics: the star on a special mole and the cross on a
 * bare bad square.
 *
 * (This used to live in team-chips.js, next to the colour-swatch chips the
 * attract and countdown screens showed. Those are gone -- the two team names now
 * sit in the screen's corners, see team-captions.js -- and the glyphs were the
 * only part anyone still called.)
 *
 * ------------------------------------------------------------------------
 * WHY THE GLYPHS ARE DRAWN AND NOT TYPED
 *
 * Inherited verbatim from role-indicators.js, because the argument has not
 * changed. The obvious implementation of the special marker is a PIXI.Text of
 * '★'. It is not in the font stack that TextFactory owns, so what actually
 * renders depends on the host's font fallback -- and the failure mode is a tofu
 * box sitting on a mole on a kiosk nobody is watching. Drawing it in Graphics
 * costs about twenty lines and cannot fail. PlaceholderLogo already sets the
 * precedent in this repo: draw it rather than trust an asset.
 *
 * WHY A GLYPH AT ALL, WHEN THERE IS A COLOUR
 *
 * A player who cannot distinguish the two team colours still gets an
 * unambiguous mark on a special, and a shape reads faster than a brightness
 * difference at kiosk distance. It is one of the three cues CONFIG.special
 * insists on: brightness fails at an angle, the ring fails at distance, the
 * glyph fails when a hand covers it -- so a special carries all three.
 *
 * The ORDINARY moles deliberately carry no glyph. Marking them would let a
 * player read the shape instead of the colour, and in SHARED mode the colour is
 * the entire game.
 * ------------------------------------------------------------------------
 */
class Glyphs {
  /**
   * One glyph, centred on (0, 0), sized against the tile it sits on.
   *
   * star  -> a special. Filled.
   * cross -> the bad square's X.
   * tick / bar are kept from role-indicators.js: they cost nothing and the first
   * thing a further mode will want is another mark.
   *
   * Drawn in a dark ink by default rather than white: both team colours are
   * mid-tones, so a white glyph on orange is lower contrast than a near-black
   * one on either. Pass `color` for a glyph that sits on something dark instead
   * (the bad square's face is).
   */
  static draw(kind, size, cfg, color) {
    const g = new PIXI.Graphics();
    const r = size * 0.28;
    const w = Math.max(3, size * 0.10);
    const inkColor = color === undefined ? cfg.colors.panel : color;
    const ink = { width: w, color: inkColor, alpha: color === undefined ? 0.92 : 1, cap: 'round' };

    if (kind === 'star') {
      // Filled rather than stroked: a stroked outline of a five-pointed star
      // closes up into a blob at this size once the line is thick enough to see
      // from two metres.
      const points = [];
      const inner = r * 0.46;
      for (let i = 0; i < 10; i++) {
        const radius = i % 2 === 0 ? r : inner;
        // Start at the top: a star with a point up is a star, and a star with a
        // flat edge up is a logo nobody recognises.
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        points.push(Math.cos(a) * radius, Math.sin(a) * radius);
      }
      g.poly(points).fill({ color: cfg.colors.panel, alpha: 0.92 });
      return g;
    }
    if (kind === 'tick') {
      g.moveTo(-r, r * 0.1).lineTo(-r * 0.25, r * 0.75).lineTo(r, -r * 0.7).stroke(ink);
    } else if (kind === 'bar') {
      g.moveTo(-r, 0).lineTo(r, 0).stroke(ink);
    } else {
      g.moveTo(-r, -r).lineTo(r, r).stroke(ink);
      g.moveTo(r, -r).lineTo(-r, r).stroke(ink);
    }
    return g;
  }
}

/**
 * The winner-screen confetti.
 *
 * The first version was a thin stream of pieces down ONE EDGE of the winner's
 * panel, which read as a rendering fault. This one fills the SCREEN: a burst
 * from the two top corners that fans out over the whole width, then a rain that
 * keeps falling from the top edge for CONFIG.confetti.rainMs.
 *
 * Pieces are rectangles, squares, discs and slivers, so it reads as paper
 * rather than as a particle effect. Rectangles tumble (their height scales with
 * the cosine of a flip phase) and every piece spins.
 *
 * Driven by the frame's dt like everything else: no timers, no tween per piece.
 * Randomness comes from a seeded Rng, not Math.random -- it is decoration, but
 * a repo whose games are reproducible should not make an exception for the one
 * thing that is hardest to compare by eye.
 */
class Confetti {
  constructor(game, cfg, layer) {
    this.game = game;
    this.cfg = cfg;
    this.layer = layer;
    this.pieces = [];
    this.rng = new Rng(1);
    this.colors = [0xffffff];
    this.rainLeftMs = 0;
    this.rainDebt = 0;
    this.active = false;
  }

  /**
   * Start a shower.
   *
   * @param colors  the palette to draw pieces from, as 0xRRGGBB. Repeats weight
   *                the draw: a colour listed twice is twice as common.
   */
  start(colors, seed) {
    this.clear();
    this.rng = new Rng(seed === undefined ? 12345 : seed);
    this.colors = colors && colors.length ? colors : [0xffffff];
    const c = this.cfg.confetti;
    this.rainLeftMs = c.rainMs;
    this.rainDebt = 0;
    this.active = true;

    const W = this.cfg.screen.logicalWidthPx;
    // Two cannons, one in each top corner, aimed at the far side of the screen.
    for (let i = 0; i < c.burst; i++) {
      const fromLeft = i % 2 === 0;
      const x = fromLeft ? 40 : W - 40;
      const y = -10;
      const speed = this.range(c.burstSpeedPxPerS);
      // Between nearly sideways and nearly straight down, pointing inward.
      const angle = (0.25 + this.rng.next() * 0.9) * (Math.PI / 2);
      const dir = fromLeft ? 1 : -1;
      this.spawn(x, y, Math.cos(angle) * speed * dir, Math.sin(angle) * speed * 0.8);
    }
  }

  range(pair) { return pair[0] + this.rng.next() * (pair[1] - pair[0]); }

  spawn(x, y, vx, vy) {
    const c = this.cfg.confetti;
    if (this.pieces.length >= c.maxPieces) return;
    const size = this.range(c.sizePx);
    const kind = this.rng.int(4);
    const g = new PIXI.Graphics();
    // White shapes, tinted: one property write for a colour, and no fill
    // commands per piece per frame.
    if (kind === 0) g.rect(-size / 2, -size * 0.3, size, size * 0.6);
    else if (kind === 1) g.rect(-size * 0.35, -size * 0.35, size * 0.7, size * 0.7);
    else if (kind === 2) g.circle(0, 0, size * 0.36);
    else g.ellipse(0, 0, size * 0.55, size * 0.16);
    g.fill({ color: 0xffffff });
    g.tint = this.colors[this.rng.int(this.colors.length)];
    g.x = x;
    g.y = y;
    this.layer.addChild(g);
    this.pieces.push({
      g, kind, vx, vy,
      fall: this.range(c.fallPxPerS),
      drift: this.range(c.driftPxPerS),
      rot: this.rng.next() * Math.PI * 2,
      spin: this.range(c.spinRadPerS),
      flip: this.rng.next() * Math.PI * 2,
      flipSpeed: 3 + this.rng.next() * 6,
    });
  }

  update(dtMs) {
    if (!this.active && this.pieces.length === 0) return;
    const c = this.cfg.confetti;
    const dt = dtMs / 1000;
    const W = this.cfg.screen.logicalWidthPx;
    const H = this.cfg.screen.logicalHeightPx;

    if (this.rainLeftMs > 0) {
      this.rainLeftMs -= dtMs;
      this.rainDebt += c.rainPerSecond * dt;
      while (this.rainDebt >= 1) {
        this.rainDebt -= 1;
        this.spawn(this.rng.next() * W, -20, 0, this.range(c.fallPxPerS) * 0.6);
      }
    } else {
      this.active = false;
    }

    // Relax toward (drift, fall): 1 - e^(-k dt) is the frame-rate independent form.
    const k = 1 - Math.exp(-c.settlePerS * dt);
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.vx += (p.drift - p.vx) * k;
      p.vy += (p.fall - p.vy) * k;
      p.g.x += p.vx * dt;
      p.g.y += p.vy * dt;
      p.rot += p.spin * dt;
      p.flip += p.flipSpeed * dt;
      p.g.rotation = p.rot;
      // Rectangles and slivers tumble; discs just spin.
      if (p.kind !== 2) p.g.scale.y = Math.max(0.12, Math.abs(Math.cos(p.flip)));
      if (p.g.y > H + 60 || p.g.x < -80 || p.g.x > W + 80) {
        p.g.destroy();
        this.pieces.splice(i, 1);
      }
    }
  }

  clear() {
    this.pieces.forEach(p => { if (!p.g.destroyed) p.g.destroy(); });
    this.pieces.length = 0;
    this.active = false;
    this.rainLeftMs = 0;
  }

  get count() { return this.pieces.length; }
}

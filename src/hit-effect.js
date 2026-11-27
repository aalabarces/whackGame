/**
 * The burst that plays where a block was touched: a ring, a few specks riding
 * it outward, and a "+1" / "-2" label at its top. Copied from the promo video
 * ("Atrapa y gana - Demo.mp4").
 *
 *   - The ring starts at about half the block's side and grows to about 1.9
 *     times it, fading. White for a score, red for a bad block.
 *   - `dots` specks, alternating white and the team's colour, ride the ring and
 *     drift a little further out as it fades.
 *   - The label sits on top of the ring and floats up with it. A score is white
 *     with a solid copy of the team's colour behind it; a bad block's is red.
 *
 * Presentation only, like every animation here: nothing reads from it, and the
 * score had already changed before it started. It is driven by the Tweener, so
 * Game.forceAttract's finishAll() runs its onComplete and destroys it -- there
 * is no timer of its own to leak.
 */
class HitFx {
  static nextId = 1;

  /**
   * @param game   the Game, for the tweener and the text factory
   * @param layer  the container the bursts live in (above the moles)
   * @param cfg    CONFIG
   */
  constructor(game, layer, cfg) {
    this.game = game;
    this.layer = layer;
    this.cfg = cfg;
    /** Every burst still playing, so a new round can wipe them in one call. */
    this.live = new Set();
  }

  /**
   * @param tweener  the Tweener to run on
   * @param x, y     where, in logical px: the block's centre
   * @param size     the block's side in px: everything scales from it
   * @param o        {label, color, bad}
   *   label  '+1', '−2', ...
   *   color  the team's colour (the specks and the label's solid shadow)
   *   bad    true for a bad block: red ring, red specks, red label
   */
  burst(tweener, x, y, size, o) {
    const cfg = this.cfg;
    const fx = cfg.hitFx;
    const bad = !!(o && o.bad);
    const team = o && o.color !== undefined ? o.color : cfg.colors.text;
    const ringColor = bad ? fx.badRing : cfg.colors.text;
    const tag = 'hitfx:' + (HitFx.nextId++);

    const root = new PIXI.Container();
    root.x = x;
    root.y = y;

    const ring = new PIXI.Graphics();
    root.addChild(ring);

    const dots = [];
    for (let i = 0; i < fx.dots; i++) {
      const dot = new PIXI.Graphics();
      const r = fx.dotMinPx + (fx.dotMaxPx - fx.dotMinPx) * ((i * 7) % 5) / 4;
      dot.circle(0, 0, r).fill({ color: 0xffffff });
      // Alternate, so the ring reads as white with the team's colour in it.
      dot.tint = i % 2 === 0 ? ringColor : (bad ? ringColor : team);
      // A fixed, uneven spread rather than random: the same hit looks the same.
      const angle = (i / fx.dots) * Math.PI * 2 + 0.35 + ((i * 5) % 3) * 0.07;
      dots.push({ dot, angle, spread: 0.85 + ((i * 3) % 4) * 0.1 });
      root.addChild(dot);
    }

    const label = this.game.textFactory.makeStacked({
      text: o && o.label !== undefined ? o.label : '',
      size: fx.labelSizePx,
      weight: 'bold',
      color: bad ? fx.badRing : cfg.colors.text,
      shadows: bad
        ? [{ color: cfg.colors.background, dx: 3, dy: 3 }]
        : [{ color: team, dx: 3, dy: 3 }],
    });
    root.addChild(label);

    this.layer.addChild(root);
    const entry = { root, tag };
    this.live.add(entry);

    const from = size * fx.ringFrom;
    const to = size * fx.ringTo;

    tweener.to({
      durationMs: fx.ringMs,
      easing: Easing.linear,
      tag: tag,
      onUpdate: (_, raw) => {
        if (root.destroyed) return;
        const grow = Easing.outCubic(raw);
        const r = from + (to - from) * grow;
        // Held, then fading: the ring is at full strength while it is the news
        // and gone by the time the label is.
        const alpha = 1 - Math.pow(raw, 1.6);

        ring.clear();
        ring.circle(0, 0, r).stroke({ width: fx.ringWidthPx, color: ringColor, alpha: alpha });

        const travel = size * fx.dotTravelRatio * grow;
        for (let i = 0; i < dots.length; i++) {
          const d = dots[i];
          const rr = (r + travel * d.spread);
          d.dot.x = Math.cos(d.angle) * rr;
          d.dot.y = Math.sin(d.angle) * rr;
          d.dot.alpha = alpha;
          d.dot.scale.set(1 - 0.5 * raw);
        }

        label.y = -r - fx.labelRisePx * grow;
        // Pops in from larger, lands at 1, and fades over the last 40%.
        const pop = Math.max(0, 1 - raw / 0.25);
        label.scale.set(1 + (fx.labelPopScale - 1) * pop);
        label.alpha = raw < 0.6 ? 1 : 1 - (raw - 0.6) / 0.4;
      },
      onComplete: () => { this.retire(entry); },
    });
    return entry;
  }

  retire(entry) {
    if (!this.live.has(entry)) return;
    this.live.delete(entry);
    if (!entry.root.destroyed) entry.root.destroy({ children: true });
  }

  /** Wipe every burst, cancelling its tween first. */
  clear() {
    const tweener = this.game && this.game.tweener;
    this.live.forEach(entry => {
      if (tweener) tweener.cancelByTag(entry.tag);
      if (!entry.root.destroyed) entry.root.destroy({ children: true });
    });
    this.live.clear();
  }
}

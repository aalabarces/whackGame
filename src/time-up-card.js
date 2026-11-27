/**
 * The tilted "¡TIEMPO!" card that lands when the clock reaches zero.
 *
 * A white rounded card, tilted a few degrees, with a solid copy of the LEADING
 * team's colour offset behind it (the video's was violet because violet was
 * ahead). A tie has no leader to take, so it gets the accent colour.
 *
 * Shown over the field and the HUD during TIME_UP, while the surviving moles
 * sweep off, and hidden again when the results arrive. Presentation only, like
 * CountdownScreen.playGo: nothing here may start a state change from an
 * onComplete, because Game.forceAttract runs every onComplete.
 */
class TimeUpCard {
  static get TAG() { return 'timeup'; }

  constructor(game, cfg, textFactory) {
    this.game = game;
    this.cfg = cfg;
    this.layer = new PIXI.Container();
    this.layer.visible = false;

    const W = cfg.screen.logicalWidthPx;
    const H = cfg.screen.logicalHeightPx;
    const c = cfg.timeUpCard;

    this.card = new PIXI.Container();
    this.card.x = W / 2;
    this.card.y = H / 2;
    this.card.rotation = c.tiltDeg * Math.PI / 180;

    // The card is 880 px wide, which is wider than a two-module wall's whole
    // canvas (~720). Its footprint once tilted must fit with a margin each side,
    // so it rests at `fit` rather than 1; on a wide canvas that is 1 and nothing
    // changes. The pop below animates TO this, not to 1.
    const tilt = Math.abs(c.tiltDeg) * Math.PI / 180;
    const footprint = c.wPx * Math.cos(tilt) + c.hPx * Math.sin(tilt);
    this.fit = Math.min(1, (W - 96) / footprint);

    this.shadow = new PIXI.Graphics();
    this.shadow.roundRect(-c.wPx / 2 + 10, -c.hPx / 2 + 16, c.wPx, c.hPx, 44)
      .fill({ color: 0xffffff });
    const face = new PIXI.Graphics();
    face.roundRect(-c.wPx / 2, -c.hPx / 2, c.wPx, c.hPx, 44).fill({ color: 0xffffff });

    this.label = textFactory.make({
      text: TEXTS.timeUp, size: c.textPx, weight: '900', color: cfg.colors.background,
      letterSpacing: 1,
    });
    this.card.addChild(this.shadow, face, this.label);
    this.layer.addChild(this.card);
  }

  /**
   * @param tweener  the Tweener, for the pop
   * @param color    the leader's colour (0xRRGGBB), or null for a tie
   */
  show(tweener, color) {
    // Re-read rather than built once: the card is made at boot and the operator
    // may have rewritten the word since.
    this.label.text = TEXTS.timeUp;
    this.shadow.tint = color === null || color === undefined ? this.cfg.colors.accent : color;
    this.layer.visible = true;
    tweener.cancelByTag(TimeUpCard.TAG);
    const spring = Easing.outBack(1.9);
    this.card.scale.set(0.1 * this.fit);
    tweener.to({
      durationMs: this.cfg.timeUpCard.popMs,
      easing: Easing.linear,
      tag: TimeUpCard.TAG,
      onUpdate: (_, raw) => {
        this.card.scale.set(this.fit * (0.1 + 0.9 * spring(raw)));
        this.layer.alpha = Math.min(1, raw * 4);
      },
      onComplete: () => { this.card.scale.set(this.fit); this.layer.alpha = 1; },
    });
  }

  hide() {
    this.layer.visible = false;
    this.layer.alpha = 1;
  }
}

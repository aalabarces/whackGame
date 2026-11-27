/**
 * One mole's Pixi objects, and its four animations.
 *
 * The body is drawn ONCE as a white rounded square and coloured via `tint`.
 * That is the same trick balloonGame/src/render.js and blocksGame/src/
 * block-view.js use, and it is what makes an interpolated colour cost a single
 * property write instead of re-issuing Graphics fill commands every frame.
 *
 * Every animation is built as Tweens and advanced by the Tweener in Game.tick.
 * Nothing here owns a timer or reads a clock, which is what keeps the curves and
 * the scheduling testable in Node while the ~15 lines that actually poke
 * container.rotation stay in one obvious place. In particular a mole's LIFETIME
 * is not a tween: it is a counter in MoleModel, for the reason that file's
 * header gives.
 *
 * ------------------------------------------------------------------------
 * HIT AND EXPIRY ARE ON TWO DIFFERENT AXES, DELIBERATELY
 *
 * At two metres, two similar animations are one animation. The same ruling
 * anim.penalty makes about anim.reject in blocksGame:
 *
 *   HIT     SNAPS shut in 150 ms and leaves a ring and a "+1" behind.
 *   EXPIRY  SINKS, shrinks and fades over 300 ms with nothing left behind.
 *
 * A player has to be able to tell "I got that one" from "that one got away"
 * without reading the score, because the score is 1740 px away at the other end
 * of the HUD.
 * ------------------------------------------------------------------------
 */
class MoleView {
  /**
   * Every tween a view owns carries this view's unique tag, so destroy() can
   * cancel all of them in one call.
   *
   * A per-INSTANCE id, NOT the cell index: a mole fading out of cell 5 and a
   * fresh one appearing in cell 5 both exist during the vacated cooldown, and
   * an index tag would let one cancel the other's animation.
   */
  static nextTagId = 1;

  /**
   * @param game      the Game, for the back-reference
   * @param model     the MoleModel this view shows
   * @param geometry  the GridGeometry, for position and size
   * @param texture   the shared logo texture (a bad square gets the operator's
   *                  image instead, or null for none)
   * @param cfg       CONFIG
   */
  constructor(game, model, geometry, texture, cfg) {
    this.game = game;
    this.model = model;
    this.cfg = cfg;
    this.size = geometry.size;
    this.tag = 'mole:' + (MoleView.nextTagId++);
    this.destroyed = false;
    this.animating = false;

    const center = geometry.centerOf(model.cell);
    this.baseX = center.x;
    this.baseY = center.y;
    this.col = geometry.colOf(model.cell);

    const container = new PIXI.Container();
    container.x = center.x;
    container.y = center.y;
    this.container = container;

    const half = geometry.size / 2;
    const radius = geometry.size * cfg.block.cornerRadiusRatio;

    // White, then tinted. See the file header.
    const body = new PIXI.Graphics();
    body.roundRect(-half, -half, geometry.size, geometry.size, radius)
      .fill({ color: 0xffffff });
    this.body = body;

    // A bad square wears a BORDER in the operator's colour (and a dark face);
    // everything else gets the faint dark edge.
    const isBad = model.role === MoleModel.ROLE.BAD;
    const edge = new PIXI.Graphics();
    edge.roundRect(-half, -half, geometry.size, geometry.size, radius)
      .stroke(isBad
        ? { width: cfg.block.badBorderPx, color: model.color, alpha: 1 }
        : { width: cfg.block.edgeWidthPx, color: cfg.block.edgeColor, alpha: cfg.block.edgeAlpha });
    this.edge = edge;

    // A soft halo under a team's block, in its own colour: two bigger, fainter
    // copies of the body. The promo video's blocks glow; a bad square does not.
    this.glow = null;
    if (!isBad) {
      const glow = new PIXI.Container();
      [[1.10, 0.16], [1.22, 0.08]].forEach(([grow, alpha]) => {
        const g = new PIXI.Graphics();
        const s = geometry.size * grow;
        g.roundRect(-s / 2, -s / 2, s, s, radius * grow).fill({ color: 0xffffff, alpha });
        g.tint = model.color;
        glow.addChild(g);
      });
      this.glow = glow;
    }

    // `texture` is null for a bad square the operator gave no image: the
    // sprite stays (everything below writes to it) but draws nothing.
    const logo = new PIXI.Sprite(texture || PIXI.Texture.EMPTY);
    logo.anchor.set(0.5);
    // Fit the longer edge, aspect preserved, so a wide logo is not stretched.
    const fit = geometry.size * cfg.block.logoFitRatio;
    const tw = (texture && texture.width) || 1;
    const th = (texture && texture.height) || 1;
    const scale = fit / Math.max(tw, th);
    logo.scale.set(scale);
    logo.visible = !!texture;
    this.logo = logo;
    this.logoScale = scale;

    if (this.glow) container.addChild(this.glow);
    container.addChild(body, logo, edge);

    this.ring = null;
    this.glyph = null;
    if (model.special) this.applySpecialMarking(geometry);
    if (model.role === MoleModel.ROLE.BAD) this.applyBadMarking(geometry, !!texture);

    this.applyRestingAppearance();
  }

  /**
   * The three cues that mark a special, applied together.
   *
   * Together, because any one of them alone fails for somebody: brightness
   * fails at an angle, the ring fails at distance, the glyph fails when a hand
   * covers it. And all three are the TEAM'S OWN COLOUR made unmistakable rather
   * than a fourth colour -- see CONFIG.special. A neutral gold special would be
   * a third colour on a field whose entire readable content is "which of two
   * colours is this", and in SHARED it would have no owner at all.
   */
  applySpecialMarking(geometry) {
    const cfg = this.cfg;
    const half = geometry.size / 2;
    const gap = cfg.special.ringGapPx;

    const ring = new PIXI.Graphics();
    ring.roundRect(-half - gap, -half - gap,
                   geometry.size + gap * 2, geometry.size + gap * 2,
                   geometry.size * cfg.block.cornerRadiusRatio + gap)
      .stroke({ width: cfg.special.ringWidthPx, color: cfg.colors.text, alpha: 1 });
    this.ring = ring;

    const glyph = Glyphs.draw(cfg.special.glyph, geometry.size * 0.52, cfg);
    // In the CORNER, not over the middle, and that is two decisions at once.
    // The middle is where the logo is, and the logo is a client's brand mark --
    // stamping a star through it is exactly the kind of thing that gets
    // noticed. The middle is also where a HAND lands, and the glyph is the cue
    // that has to survive a hand being on the tile.
    glyph.x = -half + geometry.size * 0.21;
    glyph.y = -half + geometry.size * 0.21;
    this.glyph = glyph;

    // Ring UNDER the body so the body's own edge stroke stays crisp against it;
    // glyph over everything, for the reason above.
    this.container.addChildAt(ring, 0);
    this.container.addChild(glyph);
  }

  /**
   * The cross on a bare bad square.
   *
   * The operator can make it ANY colour, including one that looks like a
   * team's, so colour alone cannot say "not this one" -- the large central
   * cross does, drawn rather than typed for the reason glyphs.js gives for
   * its glyphs. When the operator gives it a picture, the picture is the face
   * of the square and there is NO cross: they chose what it looks like.
   */
  applyBadMarking(geometry, hasImage) {
    if (hasImage) return;
    // White on the dark face, like the video's: ink-coloured would vanish.
    const glyph = Glyphs.draw(
      this.cfg.bad.glyph, geometry.size * 0.46, this.cfg, this.cfg.colors.text
    );
    this.glyph = glyph;
    this.container.addChild(glyph);
  }

  /**
   * The tint a resting mole wears. Cached because the warning pulse and the
   * ring pulse both interpolate away from it every frame.
   */
  get baseTint() {
    const cfg = this.cfg;
    const m = this.model;
    // A bad square's FACE is dark whatever colour the operator chose: the colour
    // is its border (see the constructor).
    if (m.role === MoleModel.ROLE.BAD) return cfg.colors.badFill;
    if (m.spent) {
      // A spent TRAP. Dimmed toward the background but keeping a trace of its
      // own hue rather than going flat slate: a player who wants to know what
      // just cost them a point has to be able to see WHICH colour it was.
      return TextFactory.mixColor(m.color, cfg.colors.background, cfg.colors.spentMix);
    }
    if (m.special) {
      return TextFactory.mixColor(m.color, 0xffffff, cfg.special.brighten);
    }
    return m.color;
  }

  applyRestingAppearance() {
    const cfg = this.cfg;
    const m = this.model;
    this.container.rotation = 0;
    this.container.scale.set(1);
    this.container.x = this.baseX;
    this.container.y = this.baseY;
    this.container.alpha = 1;
    this.logo.rotation = 0;
    this.body.tint = this.baseTint;
    this.logo.alpha = m.spent ? cfg.block.logoAlphaCleared * 0.6 : cfg.block.logoAlphaLive;
    if (this.glyph) this.glyph.alpha = m.spent ? 0.3 : 0.95;
  }

  /**
   * Everything that is driven by elapsed time rather than by a tween: the
   * breathing, the special's ring pulse, and the expiry warning.
   *
   * All three are time-driven rather than tweened because none of them ENDS --
   * they run for as long as the mole is on screen, and a tween per mole per
   * frame-shaped behaviour would be a lifecycle to cancel on every exit path.
   * AttractScreen's prompt pulse takes the same approach.
   */
  update(elapsedS, attract) {
    if (this.destroyed) return;
    const cfg = this.cfg;

    // The ring writes only its own alpha, so it is safe to run even while a
    // tween owns the container's transform.
    if (this.ring) {
      const t = ((elapsedS * 1000) % cfg.special.ringPulseMs) / cfg.special.ringPulseMs;
      this.ring.alpha = 0.3 + 0.65 * Easing.pop(t);
    }

    // Two writers to container.scale would fight, so anything a tween is
    // driving is left alone.
    if (this.animating) return;
    // Breathing is the signal for "this tile will still do something if you
    // touch it", so a spent trap has to stop. MoleModel.live is that one
    // question; asking it here rather than spelling out the conditions keeps
    // the renderer from having its own opinion about what is in play.
    if (!this.model.live) return;

    if (this.model.warning) {
      // The mole is leaving. Without this telegraph, a mole that vanished a
      // frame before a hand arrived is indistinguishable from a missed
      // detection -- the one confusion this repository is organised around
      // avoiding. It pulses FASTER than the breathing rather than just dimming,
      // because at kiosk distance a change of rhythm is visible in peripheral
      // vision and a change of brightness is not.
      const t = ((elapsedS * 1000) % cfg.expiry.warnPulseMs) / cfg.expiry.warnPulseMs;
      const k = Easing.pop(t);
      this.body.tint = TextFactory.mixColor(
        this.baseTint, cfg.colors.background, cfg.expiry.warnDesaturate * k
      );
      this.container.scale.set(1 - 0.04 * k);
      return;
    }

    const amp = cfg.block.breatheAmplitude *
      (attract ? cfg.block.attractBreatheMultiplier : 1);
    const phase = (elapsedS / cfg.block.breathePeriodS) * Math.PI * 2 + this.model.phase;
    this.container.scale.set(1 + Math.sin(phase) * amp);
    this.body.tint = this.baseTint;
  }

  /**
   * A mole arrives: it pops up from nothing and overshoots.
   *
   * HITTABLE FROM FRAME ONE. The pop is presentation only and the model is on
   * the field before this is called -- 240 ms of un-hittable rise would be 16%
   * of a late-round mole's 1500 ms life, and a mole you cannot hit while it
   * looks hittable is the worst thing this game could do.
   */
  playSpawn(tweener) {
    const a = this.cfg.anim.spawn;
    const spring = Easing.outBack(a.overshoot);

    tweener.cancelByTag(this.tag);
    this.animating = true;
    this.container.scale.set(a.fromScale);
    this.container.alpha = 0;

    return tweener.to({
      durationMs: a.durationMs,
      easing: Easing.linear,
      tag: this.tag,
      onUpdate: (_, raw) => {
        if (this.destroyed) return;
        const s = spring(raw);
        this.container.scale.set(a.fromScale + (1 - a.fromScale) * s);
        // Alpha lands well before the scale settles, so the overshoot reads as
        // a spring rather than as a fade.
        this.container.alpha = Math.min(1, raw * 3);
      },
      onComplete: () => {
        if (this.destroyed) return;
        this.animating = false;
        this.applyRestingAppearance();
      },
    });
  }

  /**
   * A block was touched: it SHRINKS away, fast.
   *
   * Copied from the promo video, where a touched block collapses to a dot in a
   * few frames while HitFx plays a ring and a "+1" where it was. (The first
   * cut grew, turned a quarter and sprang, with the logo counter-rotating;
   * that is gone -- and with it the reason the logo had to counter-rotate.)
   *
   * It ends SMALLER than an expiry does and without the sink: an expiry sinks
   * and fades over 300 ms, a hit snaps shut in 150 and leaves a ring behind. Two
   * different silhouettes, so "I got that one" and "that one got away" still
   * read apart at two metres.
   *
   * Unlike blocksGame's playClear the mole does NOT stay: it was whacked, and
   * the model left the field on the frame it was hit. `onDone` is where the
   * view destroys itself -- see FieldView.hit. Used for a bad block too.
   */
  playHit(tweener, onDone) {
    const cfg = this.cfg;

    tweener.cancelByTag(this.tag);
    this.animating = true;
    const fromScale = this.container.scale.x;

    return tweener.to({
      durationMs: cfg.hitFx.shrinkMs,
      easing: Easing.linear,
      tag: this.tag,
      onUpdate: (_, raw) => {
        if (this.destroyed) return;
        // inCubic: slow to start, then it collapses -- the snap.
        const k = Easing.inCubic(raw);
        this.container.scale.set(Math.max(0.001, fromScale * (1 - k)));
        this.container.alpha = raw < 0.7 ? 1 : 1 - (raw - 0.7) / 0.3;
      },
      onComplete: () => {
        if (this.destroyed) return;
        this.animating = false;
        if (onDone) onDone(this);
      },
    });
  }

  /**
   * A mole timed out: it sinks, shrinks and fades, with NO rotation.
   *
   * On a different axis from playHit for the reason in the file header. Also
   * used, with a per-column delay, for the end-of-round sweep -- the same
   * animation means the same thing, and inventing a second "mole leaves" look
   * for the sweep would make the last four seconds of a round read as something
   * other than what they are.
   */
  playExpire(tweener, delayMs, onDone) {
    const a = this.cfg.anim.expire;

    tweener.cancelByTag(this.tag);
    this.animating = true;
    const fromScale = this.container.scale.x;

    return tweener.to({
      durationMs: a.durationMs,
      delayMs: delayMs || 0,
      easing: Easing.inCubic,
      tag: this.tag,
      onUpdate: eased => {
        if (this.destroyed) return;
        this.container.y = this.baseY + a.sinkPx * eased;
        this.container.scale.set(fromScale + (a.toScale - fromScale) * eased);
        this.container.alpha = a.fadeFrom * (1 - eased);
        if (this.ring) this.ring.alpha = 1 - eased;
      },
      onComplete: () => {
        if (this.destroyed) return;
        this.animating = false;
        if (onDone) onDone(this);
      },
    });
  }

  /**
   * An INERT mole was touched: shake and flash.
   *
   * Acknowledgement, never punishment -- see play-controller.js for why there is
   * no score or time penalty. Only the 'ignore' split policy plants these.
   *
   * Horizontal only, and small enough to stay inside the gutter at any legal
   * field size, so a shaking mole never visually collides with a neighbour;
   * there is a test measuring the real curve's peak against the real gutter.
   * The amplitude decay lives in Easing.shake and the tween runs on linear
   * easing, so the final sample is exactly zero and the mole lands back on its
   * centre.
   *
   * The one change from blocksGame's playReject: it flashes from the mole's OWN
   * colour rather than from the empty-cell slate, because an INERT mole here is
   * still wearing a team colour. Flashing from slate would repaint it mid-shake.
   */
  playReject(tweener) {
    const cfg = this.cfg;
    const a = cfg.anim.reject;
    const from = this.baseTint;

    // Restart, never stack: two shake tweens both writing container.x would
    // fight and leave the mole permanently off-centre.
    tweener.cancelByTag(this.tag);
    this.animating = true;

    return tweener.to({
      durationMs: a.durationMs,
      easing: Easing.linear,
      tag: this.tag,
      onUpdate: (_, raw) => {
        if (this.destroyed) return;
        this.container.x = this.baseX + a.amplitudePx * Easing.shake(raw, a.cycles);
        const flash = Easing.pop(raw) * a.flashPeak;
        this.body.tint = TextFactory.mixColor(from, 0xffffff, flash);
        this.logo.alpha = cfg.block.logoAlphaLive;
      },
      onComplete: () => {
        if (this.destroyed) return;
        this.animating = false;
        this.applyRestingAppearance();
      },
    });
  }

  /**
   * A TRAP was touched: it drops, flashes red, and stays down.
   *
   * A DIFFERENT AXIS from playReject on purpose. Reject shakes horizontally and
   * means "the wall saw you, there was nothing to collect"; this means "that
   * cost your side a point". On a glass wall with no tactile feedback those two
   * have to be distinguishable at a glance from two metres, and two horizontal
   * shakes would not be -- so this one moves vertically and settles low, which
   * reads as the mole being knocked down rather than buzzing.
   *
   * Ends in the SPENT resting appearance rather than back where it started,
   * because the mole really has changed state: it will never charge again, and
   * it visibly stops breathing. That is the bound made visible.
   */
  playPenalty(tweener) {
    const cfg = this.cfg;
    const a = cfg.anim.penalty;
    const from = this.model.color;

    tweener.cancelByTag(this.tag);
    this.animating = true;

    return tweener.to({
      durationMs: a.durationMs,
      easing: Easing.linear,
      tag: this.tag,
      onUpdate: (_, raw) => {
        if (this.destroyed) return;
        this.container.y = this.baseY + a.dropPx * Easing.pop(raw);
        this.container.scale.set(1 - a.squashPeak * Easing.pop(raw));
        const flash = Easing.pop(raw) * a.flashPeak;
        const sunk = Easing.outCubic(raw) * cfg.colors.spentMix;
        this.body.tint = TextFactory.mixColor(
          TextFactory.mixColor(from, cfg.colors.background, sunk),
          cfg.colors.danger, flash
        );
      },
      onComplete: () => {
        if (this.destroyed) return;
        this.animating = false;
        this.container.y = this.baseY;
        this.applyRestingAppearance();
      },
    });
  }

  /**
   * Tear down the view AND every tween writing to it.
   *
   * Cancelling first is the whole point, and it fixes a real class of crash: a
   * mole's 340 ms hit tween is still running when the end-of-round sweep
   * destroys the view, leaving a live tween writing container.scale on a
   * container Pixi has already nulled the fields of. The next frame throws
   * inside the ticker and the game stops dead with an error box.
   *
   * The `destroyed` guard in every onUpdate above is belt and braces on top of
   * this. It is redundant while the cancel is correct -- but the failure mode is
   * a kiosk showing a stack trace instead of a game, which is worth two lines of
   * paranoia.
   */
  destroy(tweener) {
    if (this.destroyed) return;
    this.destroyed = true;
    const tw = tweener || (this.game && this.game.tweener);
    if (tw) tw.cancelByTag(this.tag);
    this.container.destroy({ children: true });
  }
}

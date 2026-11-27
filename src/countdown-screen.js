/**
 * The three-second countdown between "touch to start" and the clock running.
 *
 * ------------------------------------------------------------------------
 * WHY THIS EXISTS, AND THE HONEST VERSION OF ITS JUSTIFICATION HERE
 *
 * blocksGame's argument was airtight: the touch that started a round landed on
 * a LIVE GRID, so the start gesture was almost always also a touch on a block.
 * TouchResolver.prime was not enough on its own -- it records where a contact
 * already is so its arrival is not a hit, but a hand that then SHIFTS by a
 * couple of centimetres, which is what a hand does after pressing a wall,
 * ENTERS a new cell, and entering is what fires a hit.
 *
 * Here that argument is WEAKER, and it is worth saying so rather than inheriting
 * the reasoning unexamined. The field is EMPTY at t=0 -- moles arrive on a
 * schedule, the first of them CONFIG.spawn.firstSpawnDelayMs after the clock
 * starts -- and Spawner.candidateCells will not plant one under a contact
 * anyway. So the priming this screen does is a belt on a second belt.
 *
 * It stays for three reasons:
 *
 *   1. The mechanism is one line (PlayController.holdContacts) and the failure
 *      it prevents is SILENT: a phantom first hit looks exactly like a real one.
 *   2. The first spawn delay is a config value someone may reasonably shorten.
 *      The countdown does not care what it is set to.
 *   3. In SPLIT these three seconds are the only chance a player gets to learn
 *      WHICH HALF IS THEIRS before the clock starts. The screen is split down
 *      the middle in the two team colours and each team's name is in its own
 *      corner, with nothing moving yet. A player who works that out during the
 *      round has already lost it.
 *
 * It is deliberately NOT skippable -- the contact that would skip it is the one
 * it exists to absorb.
 * ------------------------------------------------------------------------
 *
 * THE LOOK is the promo video's: the page split into the two teams' tinted
 * halves, a dark disc in the middle with the digit in it (white, with a violet
 * and an orange copy behind), and a white arc around the disc that fills
 * clockwise over the whole countdown. The go word is "¡YA!" in the same style.
 *
 * Owns its own millisecond counter, like WinnerScreen's hold. Nothing here
 * reads a clock -- Game.tick feeds it the frame's dt.
 */
class CountdownScreen {
  constructor(game, cfg, textFactory) {
    this.game = game;
    this.cfg = cfg;
    this.textFactory = textFactory;
    this.layer = new PIXI.Container();
    this.layer.visible = false;
    this.remainingMs = 0;
    this.shown = -1;
    this.popMs = 0;
    this.drawnProgress = null;

    const W = cfg.screen.logicalWidthPx;
    const H = cfg.screen.logicalHeightPx;
    const c = cfg.countdown;
    this.W = W;
    this.H = H;

    // Everything that fades out when play begins lives in `panel`, so the fade
    // is one property write.
    //
    // It is NOT see-through: the field behind it is empty anyway (see above),
    // and the promo's countdown is two flat halves, not a dimmed scene.
    const panel = new PIXI.Container();
    this.halves = new PIXI.Graphics();
    this.disc = new PIXI.Graphics();
    this.arc = new PIXI.Graphics();
    panel.addChild(this.halves, this.disc, this.arc);
    this.layer.addChild(panel);
    this.panel = panel;

    this.label = textFactory.make({
      text: TEXTS.countdown.ready, size: 26, weight: '700', font: 'body',
      color: cfg.colors.textDim, x: W / 2, y: H / 2 - c.discRadiusPx - 64,
      letterSpacing: 8,
    });

    this.captions = new TeamCaptions(game, cfg, textFactory);

    this.number = textFactory.makeStacked({
      text: '3', size: 230, weight: '900', color: cfg.colors.text,
      x: W / 2, y: H / 2 + 8, shadows: [],
    });
    this.go = textFactory.makeStacked({
      text: TEXTS.countdown.go, size: 250, weight: '900', color: cfg.colors.text,
      x: W / 2, y: H / 2 + 6, shadows: [],
    });
    this.go.visible = false;

    this.teams = SettingsStore.resolveTeams(null, cfg);
    this.backgroundColor = cfg.colors.background;
    // The stacks need the teams' colours, so build them in setTeams.
    this.layer.addChild(this.label, this.captions.layer, this.number, this.go);
    this.setTeams(this.teams, this.backgroundColor);
  }

  /**
   * The operator's team names and colours, and the page colour the tinted halves
   * sit over.
   *
   * The two digits' shadows ARE the teams' colours, so changing a team's colour
   * has to rebuild them: StackedText layers are created once, so the digit and
   * the go word are replaced rather than recoloured.
   */
  setTeams(teams, backgroundColor) {
    this.teams = teams || this.teams;
    if (backgroundColor !== undefined) this.backgroundColor = backgroundColor;
    this.captions.setTeams(this.teams);
    // The operator's wording arrives on the same beat as their colours: this is
    // the rebuild Game.applyTeams triggers, and the words are re-read here.
    this.label.text = TEXTS.countdown.ready;

    const T = this.cfg.typeStyle;
    const shadows = [
      { color: this.teams[1] ? this.teams[1].color : this.cfg.colors.textDim,
        dx: T.stackDx * 3, dy: T.stackDy * 3 },
      { color: this.teams[0] ? this.teams[0].color : this.cfg.colors.textDim,
        dx: T.stackDx * 1.5, dy: T.stackDy * 1.5 },
    ];
    // The digit keeps whatever it was showing; the go word is re-read, because
    // unlike a digit it is a string the operator can have just rewritten.
    [['number', 230, this.number.text || '3'],
     ['go', 250, TEXTS.countdown.go]].forEach(([key, size, text]) => {
      const old = this[key];
      const visible = old.visible;
      const index = this.layer.getChildIndex(old);
      const fresh = this.textFactory.makeStacked({
        text: text, size: size, weight: '900', color: this.cfg.colors.text,
        x: old.x, y: old.y, shadows: shadows,
      });
      fresh.visible = visible;
      // The word is 250 px tall type, ~1000 px wide: wider than a two-module
      // wall's whole canvas. Its animation scales from this resting fit, not 1.
      if (key === 'go') {
        const w = fresh.getLocalBounds().width;
        this.goFit = w > 0 ? Math.min(1, (this.W - 80) / w) : 1;
      }
      this.layer.addChildAt(fresh, index);
      this.layer.removeChild(old);
      old.destroy({ children: true });
      this[key] = fresh;
    });
    this.drawHalves();
  }

  /**
   * The page, split in two: each half is the page colour with a fifth of its
   * team's colour over it. Opaque, so the dimmed attract field and the empty
   * round field behind it do not show through.
   */
  drawHalves() {
    const g = this.halves;
    const W = this.W;
    const H = this.H;
    g.clear();
    g.rect(0, 0, W, H).fill({ color: this.backgroundColor });
    this.teams.slice(0, 2).forEach((team, i) => {
      g.rect(i === 0 ? 0 : W / 2, 0, W / 2, H).fill({ color: team.color, alpha: 0.2 });
    });
  }

  /** The disc and the ring track, which do not change; the arc is drawn per frame. */
  drawDisc() {
    const c = this.cfg.countdown;
    const g = this.disc;
    g.clear();
    g.circle(this.W / 2, this.H / 2, c.discRadiusPx).fill({ color: this.cfg.colors.disc });
    g.circle(this.W / 2, this.H / 2, c.discRadiusPx + c.ringWidthPx)
      .stroke({ width: c.ringWidthPx, color: this.cfg.colors.text, alpha: 0.16 });
  }

  /** @param tweener optional; kept for the caller's sake. */
  show(tweener) {
    this.remainingMs = this.cfg.countdown.durationMs;
    this.shown = -1;
    this.popMs = 0;
    this.drawnProgress = null;
    this.drawDisc();
    this.panel.visible = true;
    this.panel.alpha = 1;
    this.label.visible = true;
    this.number.visible = true;
    this.number.alpha = 1;
    this.go.visible = false;
    this.captions.visible = true;
    this.captions.layer.alpha = 1;
    this.layer.alpha = 1;
    this.layer.visible = true;
    this.render();
  }

  /** Whole seconds still to wait: 3, then 2, then 1. */
  get secondsLeft() { return Math.ceil(this.remainingMs / 1000); }

  get expired() { return this.remainingMs <= 0; }

  update(dtMs) {
    if (!this.layer.visible) return;
    this.remainingMs -= dtMs;
    this.popMs += dtMs;
    this.render();
  }

  render() {
    const secs = Math.max(0, this.secondsLeft);
    if (secs !== this.shown) {
      // A new digit: restart the pop. Driven off a counter rather than a tween
      // because it restarts three times in three seconds and a tween per digit
      // would be three lifecycles to cancel on an early exit. AttractScreen's
      // prompt pulse takes the same approach.
      this.shown = secs;
      this.popMs = 0;
      this.number.text = String(secs);
      // One beep per digit: this is the one place a digit change is detected.
      if (secs >= 1 && this.game.sfx) this.game.sfx.beep();
    }
    const c = this.cfg.countdown;
    const t = Math.min(1, this.popMs / c.popMs);
    // Lands at exactly 1, so a digit that sits for the rest of its second is
    // not left mid-animation.
    this.number.scale.set(1 + (c.popScale - 1) * (1 - Easing.outCubic(t)));

    // The arc fills clockwise over the WHOLE countdown, not once a second: by
    // the digit 1 it is most of the way round, which is how the video's reads.
    const progress = 1 - Math.max(0, Math.min(1, this.remainingMs / c.durationMs));
    if (this.drawnProgress === null || Math.abs(progress - this.drawnProgress) > 0.003) {
      this.drawnProgress = progress;
      const g = this.arc;
      g.clear();
      if (progress > 0.001) {
        const r = c.discRadiusPx + c.ringWidthPx;
        g.moveTo(this.W / 2, this.H / 2 - r);
        g.arc(this.W / 2, this.H / 2, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress)
          .stroke({ width: c.ringWidthPx, color: this.cfg.colors.text, cap: 'round' });
      }
    }
  }

  /**
   * Hand over to the live round: swap the number for the go word and fade the
   * two halves out from under it.
   *
   * Presentation only, and it must stay that way -- Game.forceAttract calls
   * tweener.finishAll(), which runs every onComplete, so a state change here
   * would fire from ATTRACT and StateMachine would throw inside the ticker.
   * Same rule MoleView's animations record.
   */
  playGo(tweener) {
    tweener.cancelByTag(CountdownScreen.TAG);
    this.number.visible = false;
    this.label.visible = false;
    this.go.visible = true;
    this.go.scale.set(this.goFit);
    this.layer.visible = true;
    this.layer.alpha = 1;

    const spring = Easing.outBack(2.2);
    tweener.to({
      durationMs: this.cfg.countdown.goHoldMs,
      easing: Easing.linear,
      tag: CountdownScreen.TAG,
      onUpdate: (_, raw) => {
        // The halves and the captions go first and faster than the word, so the
        // field is clear to play on while the go signal is still readable over it.
        this.panel.alpha = 1 - Math.min(1, raw * 2.2);
        this.captions.layer.alpha = 1 - Math.min(1, raw * 2.2);
        this.go.scale.set(this.goFit * (0.6 + 0.4 * spring(Math.min(1, raw * 2.5)) + 0.12 * raw));
        this.go.alpha = 1 - Easing.inCubic(raw);
      },
      onComplete: () => {
        // Explicitly reset rather than left at the tween's last sample, so
        // finishAll() during a forced return to attract cannot leave a
        // half-faded word on the screen.
        this.hide();
      },
    });
  }

  static get TAG() { return 'countdown'; }

  hide() {
    this.layer.visible = false;
    this.go.visible = false;
    this.go.alpha = 1;
    this.go.scale.set(this.goFit);
    this.panel.alpha = 1;
    this.number.alpha = 1;
    this.captions.layer.alpha = 1;
  }
}

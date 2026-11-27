/**
 * Per-frame play logic: the clock, the spawns, the expiries and the hits.
 *
 * Owns the field model, the geometry, the spawner, the resolver and the timer
 * for one round. Game routes frames here while the state is PLAYING and
 * otherwise leaves it alone, which keeps "what happens during a round" in one
 * file.
 *
 * ------------------------------------------------------------------------
 * WHERE prime() IS CALLED, AND THE ONE SITE THAT IS DELIBERATELY ABSENT
 *
 * blocksGame primed on every refill frame because the model under a resting
 * hand was being replaced while hit-testing was off. Here the geometry never
 * changes mid-round and hit-testing never stops, so the resolver's
 * pointerId -> cell memory is continuously correct and a mole materialising
 * under a motionless hand fires nothing.
 *
 * That is the RULING, not luck: the player did not touch that mole, the mole
 * came to them. The cost is that a parked hand collects nothing until it moves
 * -- which is also the fix for four hands parked on four cells.
 *
 * The obligation it creates is on the SPAWNER: a cell currently under a contact
 * must never be chosen, or a mole is planted where it cannot be collected. See
 * Spawner.candidateCells, and note that the exclusion set is computed HERE,
 * from this frame's pointers through geometry.cellAt, which is what keeps
 * touch-resolver.js byte-identical to blocksGame's.
 *
 * So there are exactly two prime sites and no third: holdContacts(), called
 * every frame of the countdown, and the primePending frame at the top of
 * update(). A third one appearing is either dead code or a bug about to be
 * written; there is a test counting them.
 *
 * ------------------------------------------------------------------------
 * THE PENALTY ARGUMENT, INHERITED AND BOUNDED THE SAME WAY
 *
 * Touching an empty cell costs nothing -- not points, not time, ever. The
 * tracker is accurate to about +/-30 mm and generates false positives from
 * sleeves, hair, coat edges and reflections off the glass. A player standing at
 * the wall cannot tell a false positive from their own mis-aim, so penalising
 * would charge them for the hardware's mistakes at a rate they cannot control
 * or even perceive.
 *
 * Empty cells do not even shake: blocksGame shook an INERT block because THERE
 * WAS A BLOCK THERE, and here a touch on bare background and a touch on an
 * empty cell are the same event. The answer to "did the wall see me" is
 * pointer-overlay.js, which draws a ring under every contact the game is acting
 * on. Rejects ARE counted, for diagnostics -- 200 rejects against 12 hits is a
 * detection problem, not two bad players.
 *
 * The ONE penalty in the game is the 'self-penalty' split policy, and the
 * hardware argument is exactly why it is CAPPED BY CONSTRUCTION rather than by
 * a cooldown: a TRAP charges once and is then spent (MoleModel.consume). The
 * worst a round can lose to false positives is one point per trap planted,
 * which is bounded, statable to a client, and printed on the winner screen as a
 * line item. A cooldown would only have bounded the RATE -- a sleeve resting on
 * a trap for ten seconds would still have drained ten points for one touch the
 * player made once.
 * ------------------------------------------------------------------------
 */
class PlayController {
  constructor(game, cfg, spawner, fieldView, timer, scores, resolver, badSpawner) {
    this.game = game;
    this.cfg = cfg;
    this.spawner = spawner;
    this.badSpawner = badSpawner;
    this.fieldView = fieldView;
    this.timer = timer;
    this.scores = scores;
    this.resolver = resolver;

    this.settings = null;
    this.geometry = null;
    this.fieldModel = null;
    this.texture = null;
    // The operator's look for this round, resolved in prepare() and held with
    // the rest of it: names and colours per team, and the bad square's colour.
    this.teams = SettingsStore.resolveTeams(null, cfg);
    this.bad = SettingsStore.resolveBad(null, cfg);
    /**
     * config.js with the operator's tuning over it, rebuilt in prepare().
     *
     * THE ROUND RUNS ON THIS ONE, not on `this.cfg`: the spawn interval, the
     * special cadence, the points and the bad square's cost and cadence are
     * the operator's, and everything else in it is config.js by reference. The
     * schedulers never learn that -- they take a cfg per round and this is the
     * cfg they are given.
     *
     * `this.cfg` stays config.js itself, for geometry and decoration. The two
     * agree about every number neither tab can touch.
     */
    this.roundCfg = SettingsStore.resolvePlay(null, cfg);
    this.primePending = false;
  }

  /** The active mode's tunables, falling back to split's. */
  get modeCfg() {
    const key = this.settings && this.settings.mode;
    return this.cfg.modes[key] || this.cfg.modes.split;
  }

  /**
   * Build a round without starting its clock.
   *
   * Split from begin() for the pre-round countdown: the field decoration, the
   * HUD and the team chips all have to be on screen and correct while the
   * countdown runs, and the clock must not move until it finishes.
   *
   * The settings are captured here and NOT re-read again until the next attract
   * screen, so nothing can change under a player's hands.
   */
  prepare(settings, texture, badTexture) {
    this.settings = settings;
    this.texture = texture;
    this.teams = SettingsStore.resolveTeams(settings, this.cfg);
    this.bad = SettingsStore.resolveBad(settings, this.cfg);
    this.roundCfg = SettingsStore.resolvePlay(settings, this.cfg);

    this.geometry = new GridGeometry(this.game, settings.cols, settings.rows, this.cfg);
    this.fieldModel = new FieldModel(this.game);
    // Decoration only: the divider and the half wash in SPLIT, nothing in
    // SHARED. The field is EMPTY through the whole countdown, which is the
    // second belt under the resting-hand case -- see countdown-screen.js.
    this.fieldView.begin(
      this.geometry, texture, settings.mode, this.teams, badTexture,
      SettingsStore.resolveBackground(settings, this.cfg).color,
      SettingsStore.resolveField(settings, this.cfg)
    );
    this.fieldView.setAttractMode(false);

    const rng = Rng.seedFrom(Date.now());
    // The ROUND's cfg, not config.js: this is the one line that carries the
    // operator's tempo, cadence and points into the two schedulers.
    this.spawner.reset(rng, settings, this.roundCfg);
    // Forks the round's seed rather than drawing from it, so the pair schedule
    // above is untouched. See bad-spawner.js.
    this.badSpawner.reset(rng, settings, this.roundCfg);
    this.scores.reset(this.cfg.teams.length);
    this.resolver.reset();
    // Loaded, not started. begin() releases it.
    this.timer.arm(settings.sessionSeconds);
  }

  /**
   * Release the clock. The round is live from here.
   *
   * primePending is still set even though the countdown has been priming the
   * resolver on every one of its frames, and the redundancy is deliberate: it
   * costs one frame of hit-testing and it is the only thing standing between a
   * future refactor that drops the countdown's holdContacts call and a game
   * that hands out a free mole on frame one.
   */
  begin() {
    this.primePending = true;
    this.timer.resume();
  }

  /**
   * Track where the contacts are WITHOUT hit-testing them.
   *
   * Used by the pre-round countdown, and it is the mechanism that makes the
   * countdown work rather than merely delay things: every frame it records each
   * contact's cell, so when hit-testing switches on, a hand that is already on
   * the glass is not seen as having just arrived anywhere. See
   * TouchResolver.prime.
   */
  holdContacts(pointers) {
    if (!this.geometry) return;
    this.resolver.prime(pointers, this.geometry);
  }

  /**
   * The cells under a contact right now.
   *
   * Computed here rather than inside the spawner so that the spawner takes a
   * plain set of cell indices and stays a pure scheduler, and so that
   * touch-resolver.js and grid-geometry.js are untouched copies of
   * blocksGame's. See the header: this is ruling 3's obligation being paid.
   */
  contactCells(pointers) {
    const cells = new Set();
    if (!this.geometry || !pointers) return cells;
    for (let i = 0; i < pointers.length; i++) {
      const cell = this.geometry.cellAt(pointers[i].x, pointers[i].y);
      if (cell >= 0) cells.add(cell);
    }
    return cells;
  }

  /**
   * One frame of a live round.
   *
   * @param nowMs  monotonic ms since boot, for the per-mole reject cooldown
   */
  update(dtMs, pointers, nowMs) {
    this.timer.update(dtMs);

    if (this.primePending) {
      this.resolver.prime(pointers, this.geometry);
      this.primePending = false;
      return null;
    }

    const tweener = this.game.tweener;
    // Sound is optional: absent in any harness that builds a PlayController alone.
    const sfx = this.game.sfx;

    // 1. EXPIRY, BEFORE hit-testing, so a hit and an expiry can never both fire
    //    on the same mole in the same frame. FieldModel.update removes each
    //    expired mole in the same call that reports it, so by the time step 3
    //    runs there is nothing left to hit.
    const gone = this.fieldModel.update(dtMs);
    for (let i = 0; i < gone.length; i++) {
      const mole = gone[i];
      this.fieldView.expire(mole.cell, tweener);
      this.spawner.noteVacated(mole.cell);
      this.scores.addExpired(mole.teamIndex);
      if (sfx) sfx.expire();
    }

    // 2. SPAWN.
    const plans = this.spawner.update(dtMs, {
      field: this.fieldModel,
      blocked: this.contactCells(pointers),
      timer: this.timer,
    });
    // `true`: announce arrivals with a sound. The attract preview does not.
    for (let i = 0; i < plans.length; i++) this.plantPlan(plans[i], tweener, true);

    // 2b. THE BAD SQUARE. Its own schedule, after the pairs, so a cell the pair
    //     step just took is already in the field's occupied set and cannot be
    //     chosen. SPLIT only; BadSpawner decides.
    const bad = this.badSpawner.update(dtMs, {
      field: this.fieldModel,
      blocked: this.contactCells(pointers),
      vacated: this.spawner.vacated,
      timer: this.timer,
    });
    if (bad) this.plantPlan(bad, tweener, true);

    // 3. HITS.
    const entered = this.resolver.resolve(pointers, this.geometry);
    for (let i = 0; i < entered.length; i++) {
      const cell = entered[i];
      // Read BEFORE registerHit: a collected mole leaves the field in the same
      // call, so afterwards there is nothing to ask what it was worth.
      const mole = this.fieldModel.moleAt(cell);
      const result = this.fieldModel.registerHit(cell, nowMs, this.roundCfg);

      if (result === 'hit') {
        // Score on hit REGISTRATION, not on tween completion. A 340 ms lag on
        // the HUD number feels broken, and tying score to an animation callback
        // means a cancelled tween silently eats a point.
        this.scores.addHit(mole.teamIndex, mole.points, mole.special);
        this.fieldView.hit(cell, tweener, { label: '+' + mole.points, color: mole.color });
        if (sfx) { if (mole.special) sfx.special(mole.teamIndex); else sfx.hit(mole.teamIndex); }
        this.spawner.noteVacated(cell);
      } else if (result === 'bad') {
        // Charged to the owner of the half it was planted in, once: the model
        // removed it in registerHit. See CONFIG.bad.
        this.scores.addPenalty(mole.chargeTeam, mole.points, true);
        this.fieldView.bad(cell, tweener, { label: '\u2212' + mole.points });
        // The whole screen jolts sideways, so a bad touch is felt as well as
        // seen -- copied from the promo video.
        if (this.game && this.game.shake) this.game.shake();
        if (sfx) sfx.bad(mole.chargeTeam);
        this.spawner.noteVacated(cell);
      } else if (result === 'penalty') {
        this.scores.addPenalty(mole.chargeTeam, this.roundCfg.points.selfPenalty);
        this.fieldView.penalty(cell, tweener);
        if (sfx) sfx.penalty(mole.chargeTeam);
      } else if (result === 'reject') {
        this.scores.addReject();
        this.fieldView.reject(cell, tweener);
        if (sfx) sfx.reject();
      } else {
        // null: an empty cell, an already-collected mole, a spent trap, or an
        // INERT mole still inside its reject cooldown. An empty cell is counted
        // for diagnostics and does nothing else -- see the header.
        if (!mole) this.scores.addReject();
      }
    }

    return null;
  }

  /**
   * The attract field: update() minus step 3.
   *
   * It runs expiry and spawning and NEVER CALLS resolver.resolve, which makes
   * "the attract field cannot be played" a property of the code rather than of
   * a boolean somebody might set wrong. For about six lines the idle screen
   * shows a live, correctly-configured field at the round's opening tempo.
   *
   * The clock is not touched: there is no round running, and the HUD is hidden.
   */
  updateAttract(dtMs) {
    if (!this.fieldModel) return;
    const tweener = this.game.tweener;

    const gone = this.fieldModel.update(dtMs);
    for (let i = 0; i < gone.length; i++) {
      this.fieldView.expire(gone[i].cell, tweener);
      this.spawner.noteVacated(gone[i].cell);
    }

    const plans = this.spawner.update(dtMs, {
      field: this.fieldModel,
      blocked: null,
      timer: null,
      // The attract field is a PREVIEW, and a preview of the endgame is a lie.
      // Nothing resets it -- the idle watchdog does not cover ATTRACT -- so
      // without this a wall left alone for two minutes would advertise a tempo
      // no player is about to get. See Spawner.update.
      freezeProgress: true,
    });
    for (let i = 0; i < plans.length; i++) this.plantPlan(plans[i], tweener);
  }

  /**
   * Turn a spawn plan into a mole on the field and on the screen.
   *
   * The colour is stamped HERE, from the round's resolved look, because the
   * schedulers are pure and know nothing of the operator's settings: a team's
   * mole wears that team's resolved colour, the bad square the bad colour.
   *
   * `announce` is true only from a live round: a special or a bad square
   * arriving gets a small cue so it is noticed. The attract preview plants
   * through here too and must stay silent, so it is opt-in.
   */
  plantPlan(plan, tweener, announce) {
    const isBad = plan.role === MoleModel.ROLE.BAD;
    const team = isBad ? null : this.teams[plan.teamIndex];
    const colored = Object.assign({}, plan, {
      color: isBad ? this.bad.color : (team ? team.color : undefined),
    });
    const mole = new MoleModel(this.game, colored, this.roundCfg);
    this.fieldModel.plant(mole);
    this.fieldView.plant(mole, tweener);
    const sfx = announce ? this.game.sfx : null;
    if (sfx) { if (isBad) sfx.badAppear(); else if (mole.special) sfx.specialAppear(); }
    return mole;
  }

  /**
   * The round is over.
   *
   * pause(), NOT stop(): stop() zeroes the clock, and the HUD stays on screen
   * through the sweep. Today a round only ever ends on the clock, so the two
   * would print the same 0 -- but the moment a future mode ends one early, the
   * HUD would say the time ran out, which is precisely the wrong explanation.
   * blocksGame learned this from its death block.
   */
  end() {
    this.timer.pause();
    this.resolver.reset();
  }

  /**
   * Every surviving mole leaves, staggered by column.
   *
   * The model is emptied FIRST so nothing can be hit during the sweep, and the
   * views are then handed to FieldView to animate out and destroy themselves.
   *
   * @returns how long the sweep will take, in ms.
   */
  sweep(tweener) {
    if (this.fieldModel) this.fieldModel.clear();
    return this.fieldView.sweep(tweener);
  }
}

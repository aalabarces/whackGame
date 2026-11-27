/**
 * When and where the bad square appears. Pure: no Pixi, no DOM, no clock.
 *
 * ------------------------------------------------------------------------
 * A SEPARATE SCHEDULER WITH ITS OWN RANDOM STREAM, AND WHY
 *
 * Spawner's header states the draw-order doctrine: a successful event consumes
 * exactly teamCount + 1 draws and an abandoned one consumes none, and seeded
 * tests pin both. Bolting the bad square on as "one more draw inside
 * Spawner.update" would have moved every expectation in that suite -- and
 * would have tied two unrelated schedules together, so that a field too full to
 * plant a pair also silently delayed a hazard.
 *
 * So this owns a FORK of the round's Rng (Rng.fork reads the seed and consumes
 * nothing from the parent). The same doctrine applies inside it, on a smaller
 * scale: a successful event consumes exactly THREE draws (which half, which
 * cell, how long until the next one) and an abandoned event consumes none.
 *
 * SPLIT ONLY. The cost lands on the owner of the half the square appeared in,
 * for the reason play-controller.js gives for the self-penalty policy: the
 * lidar reports contacts, not people, so the HALF is the only presumption
 * about who touched it. In SHARED there is no half to blame, so the square
 * never exists there rather than charging somebody arbitrary.
 *
 * ONE AT A TIME, with the gap (7-15% of the round) counted from when the last
 * one LEFT. Two on the
 * field at once stops being "a hazard that turns up now and then" and starts
 * being a second game.
 * ------------------------------------------------------------------------
 */
class BadSpawner {
  /** Fork salt. Arbitrary, fixed, and distinct from any other stream's. */
  static get SALT() { return 0xbad; }

  /** How long to wait before retrying an event that had no legal cell. */
  static get RETRY_MS() { return 1000; }

  /** No new square this close to the final bell: it would leave unseen. */
  static get CUTOFF_MS() { return 1500; }

  constructor(game, cfg) {
    this.game = game;
    this.cfg = cfg;
    this.reset(null, null, cfg);
  }

  /**
   * Load a round.
   *
   * @param rng       the round's base Rng (forked here; never drawn from), or
   *                  null on the attract screen's first frame
   * @param settings  the round's settings: needs mode, cols, rows, badEnabled
   */
  reset(rng, settings, cfg) {
    this.cfg = cfg || this.cfg;
    this.settings = settings || null;
    this.rng = rng ? rng.fork(BadSpawner.SALT) : null;

    const s = this.settings;
    this.cols = s ? s.cols : 0;
    this.rows = s ? s.rows : 0;
    this.teamCount = this.cfg.teams.length;
    this.enabled = !!s && s.mode === 'split' && s.badEnabled !== false;

    this.sessionMs = s ? s.sessionSeconds * 1000 : 0;
    this.nextInMs = this.cfg.bad.firstDelayRatio * this.sessionMs;
    this.skipped = 0;
    this.planted = 0;
    return this;
  }

  /**
   * Is a bad square planted right now? The one question the schedule asks of
   * the field, so a square that was hit or expired reopens the timer on the
   * very next frame.
   */
  static alive(field) {
    return !!field && field.hasRole(MoleModel.ROLE.BAD);
  }

  /**
   * Advance the schedule.
   *
   * @param dtMs  this frame's delta
   * @param ctx   {field: FieldModel, blocked: Iterable<cell>, vacated: Map,
   *               timer: SessionTimer}
   *              The same exclusion inputs Spawner uses, built by the caller:
   *              a cell that is occupied, still cooling down after a mole left
   *              it, or under a contact RIGHT NOW is never chosen -- a square
   *              planted under a resting hand could not be avoided (or hit)
   *              until the hand moved.
   * @returns a spawn plan, or null. The plan has no colour: PlayController
   *          resolves that from the operator's settings.
   */
  update(dtMs, ctx) {
    if (!this.enabled || !this.rng) return null;
    const field = ctx && ctx.field;
    if (BadSpawner.alive(field)) return null;

    this.nextInMs -= dtMs;
    if (this.nextInMs > 0) return null;

    const timer = ctx && ctx.timer;
    if (timer && typeof timer.remainingMs === 'number' &&
        timer.remainingMs < BadSpawner.CUTOFF_MS) {
      return null;
    }

    const cfg = this.cfg;
    const excluded = new Set();
    if (field) field.occupiedCells().forEach(c => excluded.add(c));
    if (ctx && ctx.vacated && typeof ctx.vacated.forEach === 'function') {
      ctx.vacated.forEach((_left, cell) => excluded.add(cell));
    }
    if (ctx && ctx.blocked && typeof ctx.blocked.forEach === 'function') {
      ctx.blocked.forEach(c => excluded.add(c));
    }

    const neutralOnOdd = cfg.modes.split.neutralColumnOnOdd;
    const opts = {
      mode: 'split',
      teamCount: this.teamCount,
      crossHalf: false,
      neutralOnOdd: neutralOnOdd,
    };
    const halves = [];
    for (let t = 0; t < this.teamCount; t++) {
      const cells = Spawner.candidateCells(t, this.cols, this.rows, excluded, opts);
      if (cells.length) halves.push({ team: t, cells: cells });
    }

    // ABANDON, consuming no randomness. The wait is short and fixed so a wall
    // with hands resting on it does not push the next square a whole interval
    // away.
    if (!halves.length) {
      this.skipped += 1;
      this.nextInMs = BadSpawner.RETRY_MS;
      return null;
    }

    // --- from here down, exactly three draws, unconditionally ---
    const half = halves[this.rng.int(halves.length)];
    const cell = half.cells[this.rng.int(half.cells.length)];
    // 7-15% of the round, so the schedule scales with the round length.
    const gap = cfg.bad.intervalRatio;
    this.nextInMs = this.sessionMs * (gap.min + this.rng.next() * (gap.max - gap.min));
    this.planted += 1;

    return {
      cell: cell,
      teamIndex: -1,
      special: false,
      lifetimeMs: cfg.bad.lifetimeMs,
      role: MoleModel.ROLE.BAD,
      chargeTeam: half.team,
      points: cfg.bad.penalty,
    };
  }

  /** For game.debug(). */
  snapshot() {
    return {
      enabled: this.enabled,
      nextInMs: Math.round(this.nextInMs),
      planted: this.planted,
      skipped: this.skipped,
    };
  }
}

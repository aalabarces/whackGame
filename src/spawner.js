/**
 * When a mole appears, where, whose it is, and whether it is special.
 *
 * Replaces blocksGame's grid-generator.js and follows its split exactly: PURE
 * STATICS THAT TAKE THEIR RANDOMNESS AS A PARAMETER, plus a thin instance
 * holding only genuine session state. Everything about "what the next event
 * looks like" is therefore a pure function of (settings, field, seed), which is
 * what makes it testable without a renderer and reproducible in a seeded test.
 *
 * ------------------------------------------------------------------------
 * THE DRAW-ORDER DOCTRINE, INHERITED FROM GridGenerator.pickPercent
 *
 * Its header states the rule: "if the call were conditional or came after cell
 * selection, the two modes would leave the stream at different positions and
 * every seeded expectation would depend on which mode was active."
 *
 * Here the hazard is the ABANDONED EVENT. A spawn event is atomic -- one mole
 * per team or none at all -- so an event that cannot be completed must consume
 * EXACTLY ZERO randomness, or the random stream would advance by an amount that
 * depends on how many contacts happened to be resting on the wall. So:
 *
 *   emptiness and the alive-cap are tested BEFORE ANY DRAW.
 *
 * A successful event consumes exactly teamCount + 1 draws: one cell per team,
 * in team order, and one for the next interval's jitter. An abandoned one
 * consumes none and leaves the Rng byte-identical. Both are pinned by tests.
 *
 * The alternative -- draw, find the cell illegal, redraw -- is the rejection
 * loop GridGenerator.chooseCells exists to avoid: it consumes an unbounded,
 * result-dependent slice of the stream, so no seeded test can pin what comes
 * after it.
 *
 * The cross-half decision is DETERMINISTIC (a fixed cadence on pairIndex) for
 * the same reason. A random share buys nothing a fixed cadence does not, and it
 * would cost a draw whose presence depends on the policy.
 *
 * ------------------------------------------------------------------------
 * THE OBLIGATION RULING 3 PUTS ON THIS FILE
 *
 * TouchResolver keys on the CELL: a hand parked on cell 37 already has
 * last.get(id).cell === 37, so a mole appearing there fires nothing. That is
 * correct -- the player did not touch that mole, the mole came to them -- but
 * it means a mole planted under a resting hand CANNOT BE COLLECTED until the
 * hand moves off and back. So cells currently under a contact are excluded from
 * spawning, alongside occupied and just-vacated ones. See candidateCells.
 * ------------------------------------------------------------------------
 */
class Spawner {
  constructor(game, cfg) {
    this.game = game;
    this.cfg = cfg;
    this.reset(null, null, cfg);
  }

  /**
   * Load a round. `rng` may be null on the attract screen's first frame; the
   * spawner simply produces nothing until it has one.
   */
  reset(rng, settings, cfg) {
    this.cfg = cfg || this.cfg;
    this.rng = rng || null;
    this.settings = settings || null;

    const s = this.settings;
    this.cols = s ? s.cols : 0;
    this.rows = s ? s.rows : 0;
    this.cellCount = this.cols * this.rows;
    this.mode = s ? s.mode : 'shared';
    this.sessionMs = s ? s.sessionSeconds * 1000 : 0;
    this.teamCount = this.cfg.teams.length;

    this.elapsedMs = 0;
    this.sinceSpawnMs = 0;
    // The FIRST interval is the opening delay, not a full interval. It is also
    // a second belt on the resting-hand case: the field is empty for the first
    // quarter second of a round, so the hand that started it has time to leave.
    this.nextIntervalMs = this.cfg.spawn.firstSpawnDelayMs;

    this.pairIndex = 0;
    this.specialCount = 0;
    this.specialsGiven = new Array(this.teamCount).fill(0);
    /** cell -> ms still to wait before it may be re-used. */
    this.vacated = new Map();
    this.skipped = 0;
    return this;
  }

  // ------------------------------------------------------------ the ramp ----

  /**
   * Linear interpolation on the round's own progress.
   *
   * Two lines, and a file's worth of reasoning in CONFIG.ramp: interval and
   * lifetime shrink TOGETHER and by similar factors, so the expected number of
   * moles on screen stays roughly constant and the round gets FASTER rather
   * than more crowded. With ramp.enabled false both are pinned at `.start`,
   * which is why this takes the flag rather than the caller branching -- a
   * caller that forgot would silently ramp anyway.
   */
  static rampValue(range, progress, enabled) {
    if (!enabled) return range.start;
    const t = Math.min(1, Math.max(0, progress));
    return range.start + (range.end - range.start) * t;
  }

  static intervalAt(cfg, progress) {
    return Spawner.rampValue(cfg.ramp.intervalMs, progress, cfg.ramp.enabled);
  }

  static lifetimeAt(cfg, progress) {
    return Spawner.rampValue(cfg.ramp.lifetimeMs, progress, cfg.ramp.enabled);
  }

  // --------------------------------------------------------- the specials ----

  static specialDue(pairIndex, everyN) { return everyN > 0 && pairIndex % everyN === 0; }

  /**
   * Refuse to START a special rotation that cannot be completed.
   *
   * Alternation alone gives 6 specials to one team and 5 to the other whenever a
   * round ends on an odd count -- a real advantage decided by nothing the players
   * did. A special is only granted when there is time for every OTHER team to
   * receive theirs too, estimated at the current interval; conservative, because
   * the interval only ever shrinks.
   *
   * Invariant, two tests: at every instant max(given) - min(given) <= 1, and at
   * the end of any round max(given) - min(given) === 0.
   */
  static canStartSpecialPair(timeLeftMs, intervalMs, everyN, teamCount, specialsGiven) {
    if (Math.max.apply(null, specialsGiven) - Math.min.apply(null, specialsGiven) > 0) return true;
    return timeLeftMs >= (teamCount - 1) * everyN * intervalMs;
  }

  // ------------------------------------------------------------- the cells ----

  /**
   * Is this pair planted across the midline?
   *
   * DETERMINISTIC, not drawn -- see the draw-order doctrine in the header. A
   * share of 0.25 becomes "every 4th pair". Zero or a policy of 'never-spawn'
   * is never.
   */
  static crossHalfDue(pairIndex, share, policy) {
    if (policy === 'never-spawn') return false;
    if (!(share > 0)) return false;
    const period = Math.max(1, Math.round(1 / share));
    return pairIndex % period === 0;
  }

  /**
   * Which cells team `teamIndex` may legally be planted in, ASCENDING.
   *
   * Ascending so a test can assert an exact array rather than comparing sets --
   * the contract GridGenerator.chooseCells holds itself to.
   *
   * `excluded` carries three disjoint reasons and all three are needed:
   *   - a live mole is already there (one per cell; FieldModel.plant throws),
   *   - the cell was vacated less than vacatedCooldownMs ago (stops the strobe,
   *     and guarantees no new mole lands on top of a fading one),
   *   - a contact is on it RIGHT NOW (ruling 3, above).
   *
   * In SPLIT the opponent is (teamIndex + 1) % teamCount. With two teams that
   * is the only reading; with three it is a choice, and this one keeps the
   * rotation symmetric so no team is everybody's victim.
   */
  static candidateCells(teamIndex, cols, rows, excluded, opts) {
    const cellCount = cols * rows;
    const out = [];
    const shared = !opts || opts.mode !== 'split';
    let wanted = teamIndex;
    if (!shared && opts.crossHalf) {
      wanted = (teamIndex + 1) % Math.max(1, opts.teamCount);
    }
    for (let cell = 0; cell < cellCount; cell++) {
      if (excluded.has(cell)) continue;
      if (!shared) {
        const col = cell % cols;
        const owner = SplitField.ownerOfColumn(col, cols, opts.teamCount, opts.neutralOnOdd);
        if (owner !== wanted) continue;
      }
      out.push(cell);
    }
    return out;
  }

  /**
   * What a touch on this mole will MEAN, decided here and only here.
   *
   * CONFIG.modes.split.opponentBlockPolicy is read exactly once, on this line,
   * and collapses into a MoleModel.ROLE. FieldModel.registerHit never learns
   * the enum exists -- the same ruling block-model.js makes about modes.
   *
   *   policy             planted in the opponent's half   role
   *   'never-spawn'      nothing is ever planted there    --
   *   'ignore'           acknowledges, does nothing       INERT
   *   'opponent-scores'  an ordinary mole of its colour   SCORE
   *   'self-penalty'     charges the half's owner once    TRAP
   *
   * @returns {role, chargeTeam, points}
   */
  static roleFor(policy, crossHalf, teamIndex, halfOwner, special, cfg) {
    const ROLE = MoleModel.ROLE;
    const normal = special ? cfg.points.special : cfg.points.normal;
    if (!crossHalf) {
      return { role: ROLE.SCORE, chargeTeam: -1, points: normal };
    }
    if (policy === 'ignore') {
      return { role: ROLE.INERT, chargeTeam: -1, points: 0 };
    }
    if (policy === 'self-penalty') {
      return { role: ROLE.TRAP, chargeTeam: halfOwner, points: 0 };
    }
    // 'opponent-scores', and the fallback for anything unrecognised: an
    // ordinary mole. Falling back to the harmless role rather than throwing is
    // deliberate -- a typo'd policy must not be able to stop a round starting.
    return {
      role: ROLE.SCORE,
      chargeTeam: -1,
      points: special ? cfg.points.special : cfg.points.opponentAward,
    };
  }

  // -------------------------------------------------------------- the loop ----

  /** A cell has just been emptied; hold it closed for the cooldown. */
  noteVacated(cell) {
    this.vacated.set(cell, this.cfg.spawn.vacatedCooldownMs);
  }

  decayVacated(dtMs) {
    if (this.vacated.size === 0) return;
    const done = [];
    this.vacated.forEach((left, cell) => {
      const next = left - dtMs;
      if (next <= 0) done.push(cell);
      else this.vacated.set(cell, next);
    });
    for (let i = 0; i < done.length; i++) this.vacated.delete(done[i]);
  }

  /**
   * Feasibility, tested before any draw is made.
   *
   * Each team is picked in order and a cell picked by an earlier team is
   * removed from every later team's list. So team t's list has to survive the
   * loss of one cell per EARLIER TEAM WHOSE LIST IT OVERLAPS -- which is zero
   * in SPLIT, where the lists are disjoint by construction, and t in SHARED,
   * where they are identical.
   *
   * Counting the overlaps rather than assuming the worst is what keeps a 2x4
   * SPLIT field playable: team 1's four cells are none of team 0's, so it needs
   * one free cell, not two.
   */
  static feasible(candidates) {
    for (let t = 0; t < candidates.length; t++) {
      let overlaps = 0;
      for (let e = 0; e < t; e++) {
        if (Spawner.intersects(candidates[e], candidates[t])) overlaps += 1;
      }
      if (candidates[t].length <= overlaps) return false;
    }
    return true;
  }

  static intersects(a, b) {
    if (a.length === 0 || b.length === 0) return false;
    const set = new Set(a);
    for (let i = 0; i < b.length; i++) if (set.has(b[i])) return true;
    return false;
  }

  /**
   * Advance the schedule and, when one is due, produce a whole spawn event.
   *
   * @param dtMs  this frame's delta
   * @param ctx   {field: FieldModel, blocked: Iterable<cell>, timer: SessionTimer}
   *              `blocked` is computed by the CALLER, from this frame's pointers
   *              through geometry.cellAt -- which is what keeps
   *              touch-resolver.js byte-identical to blocksGame's.
   * @returns SpawnPlan[] of length 0 or teamCount. Never anything between: a
   *          pair is atomic, so the on-screen count per team is equal at every
   *          instant by construction rather than by a balancing heuristic.
   */
  update(dtMs, ctx) {
    // `elapsedMs` exists only to drive the ramp, so the attract field freezes
    // it. Without that, a wall nobody touches for two minutes would show its
    // preview at the ENDGAME tempo -- faster and shorter-lived than anything a
    // player who then walks up will actually get. The preview has to be of the
    // round's opening, indefinitely.
    if (!(ctx && ctx.freezeProgress)) this.elapsedMs += dtMs;
    this.decayVacated(dtMs);
    if (!this.rng || !this.settings) return [];

    this.sinceSpawnMs += dtMs;
    if (this.sinceSpawnMs < this.nextIntervalMs) return [];

    const cfg = this.cfg;
    const field = ctx && ctx.field;
    const progress = this.sessionMs > 0
      ? Math.min(1, Math.max(0, this.elapsedMs / this.sessionMs)) : 0;
    const intervalMs = Spawner.intervalAt(cfg, progress);
    const lifetimeMs = Spawner.lifetimeAt(cfg, progress);

    // The exclusion set, built once and shared by every team's candidate list.
    const excluded = new Set();
    if (field) {
      const occupied = field.occupiedCells();
      for (let i = 0; i < occupied.length; i++) excluded.add(occupied[i]);
    }
    this.vacated.forEach((_left, cell) => excluded.add(cell));
    if (ctx && ctx.blocked) {
      const blocked = ctx.blocked;
      if (typeof blocked.forEach === 'function') blocked.forEach(c => excluded.add(c));
    }

    const policy = cfg.modes.split.opponentBlockPolicy;
    const crossHalf = this.mode === 'split' && Spawner.crossHalfDue(
      this.pairIndex, cfg.modes.split.opponentSpawnShare, policy
    );
    const opts = {
      mode: this.mode,
      teamCount: this.teamCount,
      crossHalf: crossHalf,
      neutralOnOdd: cfg.modes.split.neutralColumnOnOdd,
    };

    const candidates = [];
    for (let t = 0; t < this.teamCount; t++) {
      candidates.push(Spawner.candidateCells(t, this.cols, this.rows, excluded, opts));
    }

    // ABANDON THE WHOLE EVENT, consuming no randomness. Retried at the next
    // interval; `skipped` is reported by game.debug() because a round that
    // skipped half its events is a field that is too small or a wall with
    // hands resting on it, and both are worth being able to see.
    let full = false;
    if (field) {
      for (let t = 0; t < this.teamCount; t++) {
        if (field.aliveFor(t) >= cfg.spawn.maxAlivePerTeam) { full = true; break; }
      }
    }
    if (full || !Spawner.feasible(candidates)) {
      this.skipped += 1;
      this.sinceSpawnMs = 0;
      return [];
    }

    const everyN = cfg.special.everyNPairs;
    const timeLeftMs = ctx && ctx.timer && typeof ctx.timer.remainingMs === 'number'
      ? ctx.timer.remainingMs
      : Math.max(0, this.sessionMs - this.elapsedMs);
    const due = Spawner.specialDue(this.pairIndex, everyN) &&
      Spawner.canStartSpecialPair(timeLeftMs, intervalMs, everyN,
                                  this.teamCount, this.specialsGiven);
    const recipient = this.specialCount % this.teamCount;

    // --- from here down, exactly teamCount + 1 draws, unconditionally ---
    const plans = [];
    const taken = new Set();
    for (let t = 0; t < this.teamCount; t++) {
      const list = candidates[t].filter(c => !taken.has(c));
      const cell = list[this.rng.int(list.length)];
      taken.add(cell);

      const special = due && t === recipient;
      const col = cell % this.cols;
      const halfOwner = this.mode === 'split'
        ? SplitField.ownerOfColumn(col, this.cols, this.teamCount, opts.neutralOnOdd)
        : -1;
      const role = Spawner.roleFor(policy, crossHalf && this.mode === 'split',
                                   t, halfOwner, special, cfg);

      plans.push({
        cell: cell,
        teamIndex: t,
        special: special,
        // A special ramps with everything else and is strictly shorter than its
        // partner's, which is the whole trade: worth more, gone sooner.
        lifetimeMs: special ? lifetimeMs * cfg.special.lifetimeScale : lifetimeMs,
        role: role.role,
        chargeTeam: role.chargeTeam,
        points: role.points,
      });
    }

    const jitter = (this.rng.next() * 2 - 1) * cfg.spawn.intervalJitterRatio;

    this.pairIndex += 1;
    if (due) {
      this.specialCount += 1;
      this.specialsGiven[recipient] += 1;
    }

    // MINUS, not = 0. A frame is 16.7 ms, so zeroing here throws away up to one
    // frame per event; over 70 events in a round that is more than a second of
    // drift, and a round that fires 68 pairs instead of 70 is a round the two
    // halves of a tournament do not share.
    this.sinceSpawnMs -= this.nextIntervalMs;
    this.nextIntervalMs = intervalMs * (1 + jitter);

    return plans;
  }

  /** For game.debug(). The honest answer to "what is it doing". */
  snapshot() {
    return {
      pairIndex: this.pairIndex,
      specialsGiven: this.specialsGiven.slice(),
      skipped: this.skipped,
      nextIntervalMs: Math.round(this.nextIntervalMs),
      sinceSpawnMs: Math.round(this.sinceSpawnMs),
      vacated: this.vacated.size,
    };
  }
}

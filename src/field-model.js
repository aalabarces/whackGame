/**
 * The moles currently on the field: a sparse Map of cell -> MoleModel.
 *
 * Replaces blocksGame's grid-model.js, and shares no code with it. That file is
 * about a FIXED set of cells carrying a role permutation; this is a sparse,
 * timed active set over an invisible grid. The only thing the two have in
 * common is the word "grid" -- unoccupied cells here render nothing and hold no
 * object at all.
 *
 * ------------------------------------------------------------------------
 * THERE IS NO PER-FINGER TEAM IDENTITY. THIS IS THE RULING EVERYTHING ELSE
 * FOLLOWS FROM.
 *
 * The lidar tracker reports CONTACTS, not people. It cannot tell which team a
 * hand belongs to, and no amount of geometry recovers it -- two players standing
 * shoulder to shoulder produce two indistinguishable blobs.
 *
 * So the question "who scored?" is never answered by looking at the toucher:
 *
 *   SHARED  the mole's COLOUR decides who scores, regardless of who touched
 *           it. There is consequently NO "wrong colour" concept in this mode
 *           and no tunable for one. Touching the other team's mole scores for
 *           them; that IS the game.
 *   SPLIT   the mole's HALF decides who is presumed to have touched it, which
 *           is what makes a self-penalty meaningful at all.
 *
 * There is no third path, and that is why registerHit() below takes NO TEAM
 * ARGUMENT AND NO MODE ARGUMENT. It reads the mole's role, and the role was
 * decided at spawn time by Spawner.roleFor(). A registerHit that took a team
 * would be asking a question the hardware cannot answer, and every caller would
 * have to invent a plausible lie to fill it in.
 * ------------------------------------------------------------------------
 */
class FieldModel {
  constructor(game) {
    this.game = game;
    /** cell -> MoleModel. Only occupied cells appear. */
    this.moles = new Map();
  }

  get aliveCount() { return this.moles.size; }

  moleAt(cell) {
    const m = this.moles.get(cell);
    return m === undefined ? null : m;
  }

  /**
   * Put a mole on the field.
   *
   * THROWS on an occupied cell rather than replacing. One mole per cell is the
   * invariant the whole view layer rests on -- two models on one cell means two
   * MoleViews fighting over one container position, and a hit that resolves to
   * whichever the Map happened to hold. A spawner bug that produced it would
   * otherwise show up as an occasional flicker nobody could reproduce.
   */
  plant(mole) {
    if (this.moles.has(mole.cell)) {
      throw new Error('FieldModel: cell ' + mole.cell + ' is already occupied');
    }
    this.moles.set(mole.cell, mole);
    return mole;
  }

  /**
   * Advance every mole's lifetime and harvest the ones that just ran out.
   *
   * The expired moles are REMOVED IN THE SAME CALL that reports them, so a mole
   * cannot be hit while it is animating out. Its view moves to FieldView's
   * `expiring` list and destroys itself there. That is why
   * CONFIG.spawn.vacatedCooldownMs >= CONFIG.anim.expire.durationMs is a pinned
   * invariant: the cell has to stay closed for at least as long as the fading
   * view occupies it, or a fresh mole pops in on top of one that is leaving.
   *
   * @returns MoleModel[] the moles that expired on this frame, in cell order.
   */
  update(dtMs) {
    if (this.moles.size === 0) return [];
    const done = [];
    this.moles.forEach(mole => {
      mole.tick(dtMs);
      if (mole.expired) done.push(mole);
    });
    for (let i = 0; i < done.length; i++) this.moles.delete(done[i].cell);
    return done;
  }

  /**
   * What does a touch on `cell` mean?
   *
   * Decided entirely by the mole's ROLE. No mode, no team -- see the file
   * header.
   *
   * @returns 'hit'      a SCORE mole was collected. It is removed from the
   *                     field by this call, so read the mole BEFORE calling.
   *          'penalty'  a TRAP was touched for the first time; it is now spent
   *                     and will never charge again.
   *          'bad'      the BAD square was touched. Removed by this call, like
   *                     a hit -- read the mole BEFORE calling.
   *          'reject'   an INERT mole, and its cooldown allows feedback.
   *          null       nothing happened: an EMPTY CELL, a spent trap, or an
   *                     INERT mole still inside its reject cooldown.
   *
   * AN EMPTY CELL RETURNS null, NOT 'reject'. blocksGame shook an INERT block
   * because there WAS a block there. Here a touch on bare background and a
   * touch on an empty cell are the same event, and the answer to "did the wall
   * see me" is pointer-overlay.js, which draws a ring under every contact the
   * game is acting on. Empty-cell entries are still counted into
   * TeamScores.rejects for diagnostics.
   */
  registerHit(cell, nowMs, cfg) {
    const ROLE = MoleModel.ROLE;
    const mole = this.moleAt(cell);
    if (!mole) return null;

    if (mole.role === ROLE.SCORE) {
      if (mole.hit) return null;
      mole.hit = true;
      // Off the field immediately. The view is still on screen playing its hit
      // animation, but the model is gone, so a second contact entering the same
      // cell during those 340 ms finds nothing.
      this.moles.delete(cell);
      return 'hit';
    }

    if (mole.role === ROLE.BAD) {
      // Gone on the first touch, exactly like a collected mole, so a contact
      // jittering over it charges ONCE. The view plays its own animation.
      if (mole.hit) return null;
      mole.hit = true;
      this.moles.delete(cell);
      return 'bad';
    }

    if (mole.role === ROLE.TRAP) {
      // Charges once. See MoleModel.consume and the header of
      // play-controller.js: the penalty is bounded per mole on purpose, because
      // the tracker's false positives are not the player's fault.
      return mole.consume() ? 'penalty' : null;
    }

    if (!mole.canReject(nowMs, cfg.anim.reject.cooldownMs)) return null;
    mole.markReject(nowMs);
    return 'reject';
  }

  /** Is any mole with this ROLE on the field right now? */
  hasRole(role) {
    let found = false;
    this.moles.forEach(m => { if (m.role === role) found = true; });
    return found;
  }

  /** How many of `teamIndex`'s moles are on the field right now. */
  aliveFor(teamIndex) {
    let n = 0;
    this.moles.forEach(m => { if (m.teamIndex === teamIndex) n += 1; });
    return n;
  }

  /** Every occupied cell, ASCENDING, so a test can assert an exact array. */
  occupiedCells() {
    const out = [];
    this.moles.forEach((_m, cell) => out.push(cell));
    return out.sort((a, b) => a - b);
  }

  /** Every mole still on the field, in cell order. For the end-of-round sweep. */
  list() {
    return this.occupiedCells().map(c => this.moles.get(c));
  }

  clear() { this.moles.clear(); }
}

/**
 * One mole's logical state. No Pixi, no coordinates.
 *
 * Coordinates live in GridGeometry and pixels live in MoleView, so this is the
 * only thing a rule needs to look at to decide what a touch means -- which is
 * what makes the rules testable without a renderer.
 *
 * ------------------------------------------------------------------------
 * ROLES, NOT MODE FLAGS
 *
 * A mole's ROLE is what a touch on it means, and it is decided ONCE, at spawn
 * time, by Spawner.roleFor(). FieldModel.registerHit then reads the role and
 * never branches on the game mode or on CONFIG.modes.split.opponentBlockPolicy
 * -- it does not know either exists. blocksGame's block-model.js makes exactly
 * this ruling and the reasoning is unchanged: a mode check inside the rules
 * would be a second source of truth about the same question, and the two would
 * eventually disagree.
 *
 * THE LIFETIME IS A COUNTER, AND IT IS NEVER A TWEEN
 *
 * `remainingMs -= dtMs` in tick(), driven by FieldModel.update, driven by
 * PlayController.update, driven by the one app.ticker.add. No mole owns a tween
 * whose onComplete removes it. That would be two clocks for one fact -- and
 * Tweener.finishAll(), which Game.forceAttract calls, would expire every mole
 * on the field from ATTRACT. Same rule BlockView.playDeath records.
 * ------------------------------------------------------------------------
 */
class MoleModel {
  /**
   * SCORE  points for teamIndex. The ordinary mole in both modes, and also
   *        what 'opponent-scores' plants -- that policy needs no new role.
   * TRAP   chargeTeam loses points.selfPenalty, ONCE. Then spent.
   * INERT  it shakes and nothing else. Only 'ignore' plants these.
   * BAD    the bad square. Touching it removes it and charges chargeTeam
   *        `points` -- once, because it is gone. Planted by BadSpawner only,
   *        and only in SPLIT.
   */
  static get ROLE() {
    return { SCORE: 'score', TRAP: 'trap', INERT: 'inert', BAD: 'bad' };
  }

  /** A team's colour, resolved from its palette INDEX so the pair cannot drift. */
  static teamColor(cfg, teamIndex) {
    const team = cfg.teams[teamIndex];
    return team ? cfg.palette[team.paletteIndex] : cfg.colors.cellEmpty;
  }

  /**
   * @param game  the Game, for the back-reference
   * @param plan  a Spawner.update() plan:
   *              {cell, teamIndex, special, lifetimeMs, role, chargeTeam, points}
   * @param cfg   CONFIG
   */
  constructor(game, plan, cfg) {
    this.game = game;
    this.cfg = cfg;
    this.cell = plan.cell;
    this.teamIndex = plan.teamIndex;
    this.role = plan.role || MoleModel.ROLE.SCORE;
    this.special = !!plan.special;
    this.points = plan.points === undefined ? cfg.points.normal : plan.points;

    this.lifetimeMs = plan.lifetimeMs;
    this.remainingMs = plan.lifetimeMs;

    // Which team a TRAP charges: the owner of the half it was planted in, not
    // the colour it is wearing. Meaningless for the other two roles and left
    // as -1 there rather than defaulted to teamIndex, so a misread is a visibly
    // wrong answer instead of a plausible one.
    this.chargeTeam = plan.chargeTeam === undefined ? -1 : plan.chargeTeam;

    // The plan's colour wins when it has one: the operator can recolour the
    // teams and the bad square, and PlayController resolves those. teamColor
    // is the fallback, which is what a plan from a bare Spawner gets.
    this.color = plan.color === undefined
      ? MoleModel.teamColor(cfg, this.teamIndex) : plan.color;
    this.warnFraction = cfg.expiry.warnFraction;

    // A TRAP charges its penalty ONCE and is then spent. See the header of
    // play-controller.js: the tracker throws false positives from sleeves, hair
    // and reflections, so an unbounded penalty per mole would let one jittery
    // contact drain a whole score for something the player did not do.
    this.spent = false;
    // Set when a SCORE mole is collected. FieldModel removes it in the same
    // call, so nothing should ever see this true -- which is exactly why it is
    // here: `live` asks one question and a future path that forgets to remove
    // shows up as a mole that stops breathing rather than as a double score.
    this.hit = false;

    // Per-mole reject cooldown. Without it a hand resting near a gutter edge
    // has a centroid that jitters in and out of the cell, re-triggering the
    // edge detector, and an INERT mole buzzes continuously.
    this.lastRejectAtMs = -Infinity;
    // Per-mole phase so moles do not breathe in unison, which reads as a
    // pulsing screen rather than as individual live tiles.
    this.phase = 0;
  }

  /** Advance the lifetime. The ONLY thing that moves a mole toward expiry. */
  tick(dtMs) {
    this.remainingMs -= dtMs;
    return this.remainingMs;
  }

  get expired() { return this.remainingMs <= 0; }

  /**
   * Is this mole still worth touching?
   *
   * The one question MoleView.updateBreathing asks. Breathing is the signal for
   * "this tile will still do something if you touch it", so a spent trap has to
   * stop -- a mole that is visibly alive but inert is a lie the player will act
   * on. Asking one question here rather than spelling out three conditions in
   * the renderer keeps the view from having its own opinion about what is in
   * play.
   */
  get live() { return !this.hit && !this.spent && !this.expired; }

  /**
   * The last stretch of the life, when the mole starts to leave.
   *
   * Without a telegraph, a mole that vanished a frame before a hand arrived is
   * indistinguishable from a missed detection -- the one confusion this
   * repository is organised around avoiding.
   */
  get warning() {
    if (!this.live) return false;
    return this.remainingMs <= this.lifetimeMs * this.warnFraction;
  }

  /** 0 at spawn, 1 at expiry. Presentation only. */
  get progress() {
    if (!(this.lifetimeMs > 0)) return 1;
    const used = (this.lifetimeMs - this.remainingMs) / this.lifetimeMs;
    return Math.min(1, Math.max(0, used));
  }

  /** Charge a TRAP's penalty. False if it was already spent, or not a TRAP. */
  consume() {
    if (this.role !== MoleModel.ROLE.TRAP || this.spent) return false;
    this.spent = true;
    return true;
  }

  canReject(nowMs, cooldownMs) {
    return nowMs - this.lastRejectAtMs >= cooldownMs;
  }

  markReject(nowMs) {
    this.lastRejectAtMs = nowMs;
  }
}

/**
 * The round's tally, one row per team.
 *
 * Replaces blocksGame's score-keeper.js AND its high-score-table.js, and the
 * second of those has no successor on purpose -- see the header of
 * winner-screen.js. A two-team score is not comparable between rounds, so there
 * is nothing to store.
 *
 * The score CAN GO NEGATIVE under the self-penalty policy, and it is displayed
 * that way. The alternative is clamping at zero, which quietly makes the first
 * few penalties free and turns "I am losing" into "nothing is happening" for
 * exactly the player who most needs to notice. blocksGame made the same call
 * for triad and the reasoning is unchanged.
 *
 * `rejects` is counted but NEVER penalised -- see play-controller.js for why.
 * It is a diagnostic: a round with 200 rejects and 12 hits is a detection
 * problem, not two bad players, and being able to see that is the point. It is
 * deliberately NOT per team: a touch on an empty cell tells you nothing about
 * who made it, which is the same ruling field-model.js's header makes.
 */
class TeamScores {
  constructor(game, teamCount) {
    this.game = game;
    this.reset(teamCount);
  }

  reset(teamCount) {
    const n = Math.max(1, teamCount || (this.teams ? this.teams.length : 1));
    this.teams = [];
    for (let i = 0; i < n; i++) {
      this.teams.push({
        points: 0,
        hits: 0,
        specials: 0,
        // Points LOST, as a positive number, so the winner screen can print
        // "-3 en contra" without the caller having to remember the sign.
        penalties: 0,
        // Bad squares charged to this team: a COUNT, where `penalties` is points.
        // The winner screen prints both teams' counts.
        bads: 0,
        // Moles of this team's colour that timed out untouched. Not shown to
        // players -- it is the number that says whether the field is too big
        // for the crowd in front of it.
        expired: 0,
      });
    }
    this.rejects = 0;
  }

  get teamCount() { return this.teams.length; }

  /**
   * Where the lead bar's split sits: team 0's fraction of its length.
   * Lives here, with the scores it is computed from, so it is pure and tested.
   *
   * The DIFFERENCE in score, not each team's share of the total. A share would
   * answer the wrong question -- 1-0 is a 100% share and a 1 point lead -- and
   * the bar would be full after the first hit. Here level is dead centre, every
   * point of lead moves the split by 1 / (2 * fullAtDiff) of the bar, and a
   * lead of `fullAtDiff` points (CONFIG.leadBar) paints the whole bar one
   * colour. Beyond that it stays full: there is nowhere further to go.
   *
   * A plain difference, so a team that has gone negative under a penalty
   * needs no special case.
   */
  static leadSplit(scoreA, scoreB, fullAtDiff) {
    const full = fullAtDiff > 0 ? fullAtDiff : 10;
    const f = 0.5 + 0.5 * ((scoreA - scoreB) / full);
    return Math.min(1, Math.max(0, f));
  }

  at(teamIndex) {
    return teamIndex >= 0 && teamIndex < this.teams.length ? this.teams[teamIndex] : null;
  }

  /**
   * @param teamIndex whose colour the mole was
   * @param points    what this mole was worth; from the mole, not recomputed
   * @param special   for the breakdown line only -- the points already say so
   */
  addHit(teamIndex, points, special) {
    const row = this.at(teamIndex);
    if (!row) return;
    row.hits += 1;
    if (special) row.specials += 1;
    row.points += points === undefined ? 1 : points;
  }

  /**
   * @param points the cost, as a POSITIVE number. Subtracted here.
   * @param bad    true when the cost is a bad square (counted in `bads`), false
   *               for a trap's self-penalty
   */
  addPenalty(teamIndex, points, bad) {
    const row = this.at(teamIndex);
    if (!row) return;
    const cost = points === undefined ? 1 : points;
    if (bad) row.bads += 1;
    row.penalties += cost;
    row.points -= cost;
  }

  addExpired(teamIndex) {
    const row = this.at(teamIndex);
    if (row) row.expired += 1;
  }

  addReject() { this.rejects += 1; }

  scoreFor(teamIndex) {
    const row = this.at(teamIndex);
    return row ? row.points : 0;
  }

  /**
   * The winning team's index, or -1 when the top score is shared.
   *
   * -1 rather than the first of the tied teams, because "NARANJA wins" and
   * "EMPATE" are different sentences and the screen must not have to infer
   * which one it is from a count it does not have.
   */
  get leader() {
    let best = -Infinity;
    let at = -1;
    let ties = 0;
    for (let i = 0; i < this.teams.length; i++) {
      const p = this.teams[i].points;
      if (p > best) { best = p; at = i; ties = 1; } else if (p === best) { ties += 1; }
    }
    return ties > 1 ? -1 : at;
  }

  /** True when the top score is shared, INCLUDING at 0-0 and at equal negatives. */
  get tied() { return this.leader === -1; }

  snapshot() {
    return {
      teams: this.teams.map(t => ({
        points: t.points, hits: t.hits, specials: t.specials,
        penalties: t.penalties, bads: t.bads, expired: t.expired,
      })),
      leader: this.leader,
      tied: this.tied,
      rejects: this.rejects,
    };
  }
}

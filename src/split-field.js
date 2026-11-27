/**
 * Which columns belong to which team in SPLIT mode. Pure: no Pixi, no state.
 *
 * ONE GRID, NOT TWO. There is a single GridGeometry over the whole field and
 * this file slices it by column. The alternative -- two GridGeometry instances
 * over half-rects -- was rejected for four reasons, and the first settles it on
 * its own:
 *
 *   1. TouchResolver takes exactly one geometry and keeps exactly one
 *      pointerId -> {cell, x, y} map. Two geometries means two resolvers with
 *      independent memories, and a hand sweeping across the midline would be
 *      ENTERING cells in both -- double hits, or a hit in the half it just
 *      left. The class's whole correctness argument rests on one continuous
 *      cell memory per contact.
 *   2. pitch = min(field.w / cols, field.h / rows). Halving field.w would draw
 *      smaller moles in SPLIT than in SHARED at the same `cols`, for no reason,
 *      and cross the 96 px floor sooner.
 *   3. SettingsStore.limits() derives cols's maximum from GridGeometry.maxCols,
 *      which reads the full field. With half-fields, `cols` would mean "per
 *      team" in one mode and "total" in the other -- exactly the drift
 *      settings-store.js's header exists to prevent.
 *   4. cellAt, centerOf, colOf, blockMm and their tests stay byte-identical.
 *
 * The divider is DRAWN, NOT MODELLED: a line at dividerXs() plus a faint wash
 * per region. It has zero effect on hit-testing.
 *
 * ------------------------------------------------------------------------
 * WHY THIS IS A FILE AND NOT THREE LINES AT ITS CALL SITE
 *
 * The same reason stagger.js is: the obvious inline version is wrong in a way
 * nobody notices. `col < cols / 2` looks like a column split and silently hands
 * the extra column to one team at every ODD column count -- a 7-wide field
 * where one team owns 4 columns and the other 3. That is an unfair field an
 * operator would have no way of noticing they had configured, and it would only
 * ever show up as "the left always wins". With neutralColumnOnOdd the leftover
 * is given to NOBODY and never spawned in, so both teams own floor(cols / n)
 * columns -- equal by construction rather than by inspection.
 * ------------------------------------------------------------------------
 */
class SplitField {
  /**
   * How many columns each team owns. The same number for every team, which is
   * the whole point.
   */
  static columnsPerTeam(cols, teamCount) {
    const n = Math.max(1, teamCount || 1);
    return Math.max(0, Math.floor(cols / n));
  }

  /** How many columns are left over and therefore owned by nobody. */
  static neutralCount(cols, teamCount, neutralOnOdd) {
    if (neutralOnOdd === false) return 0;
    const n = Math.max(1, teamCount || 1);
    return cols - SplitField.columnsPerTeam(cols, teamCount) * n;
  }

  /**
   * Where each team's block of columns starts.
   *
   * Leftover columns become gaps BETWEEN teams rather than being appended to
   * anyone. With two teams there is exactly one gap and every leftover column
   * sits in it, in the middle of the field. With more teams the leftover is
   * spread as evenly as it can be across the n-1 gaps, extras going to the
   * central gaps first, so the arrangement stays symmetric.
   *
   * @returns number[] of length teamCount: the first column index per team.
   */
  static starts(cols, teamCount, neutralOnOdd) {
    const n = Math.max(1, teamCount || 1);
    const per = SplitField.columnsPerTeam(cols, teamCount);
    const gapCount = n - 1;
    const leftover = SplitField.neutralCount(cols, teamCount, neutralOnOdd);

    const gaps = new Array(Math.max(0, gapCount)).fill(0);
    if (gapCount > 0 && leftover > 0) {
      const base = Math.floor(leftover / gapCount);
      let extra = leftover % gapCount;
      for (let i = 0; i < gapCount; i++) gaps[i] = base;
      // Extras to the most central gaps first, so an odd leftover does not
      // quietly bias one side of the wall.
      const order = [];
      for (let i = 0; i < gapCount; i++) order.push(i);
      const mid = (gapCount - 1) / 2;
      order.sort((a, b) => (Math.abs(a - mid) - Math.abs(b - mid)) || (a - b));
      for (let i = 0; i < order.length && extra > 0; i++) { gaps[order[i]] += 1; extra -= 1; }
    }

    const out = [];
    let at = 0;
    for (let t = 0; t < n; t++) {
      out.push(at);
      at += per;
      if (t < gapCount) at += gaps[t];
    }
    return out;
  }

  /**
   * The columns team `teamIndex` owns, ASCENDING.
   *
   * Ascending so a test can assert an exact array rather than comparing sets --
   * the same contract GridGenerator.chooseCells holds itself to in blocksGame.
   */
  static columnsFor(teamIndex, cols, teamCount, neutralOnOdd) {
    const n = Math.max(1, teamCount || 1);
    if (!(teamIndex >= 0) || teamIndex >= n) return [];
    const per = SplitField.columnsPerTeam(cols, teamCount);
    const start = SplitField.starts(cols, teamCount, neutralOnOdd)[teamIndex];
    const out = [];
    for (let i = 0; i < per; i++) out.push(start + i);
    return out;
  }

  /**
   * Which team owns a column, or -1 for the neutral middle.
   *
   * Computed from the same starts() the column lists come from rather than
   * being derived independently, so the two cannot disagree. There is a test
   * checking them against each other at every column count from 2 to 16.
   */
  static ownerOfColumn(col, cols, teamCount, neutralOnOdd) {
    const n = Math.max(1, teamCount || 1);
    if (!(col >= 0) || col >= cols) return -1;
    const per = SplitField.columnsPerTeam(cols, teamCount);
    const starts = SplitField.starts(cols, teamCount, neutralOnOdd);
    for (let t = 0; t < n; t++) {
      if (col >= starts[t] && col < starts[t] + per) return t;
    }
    return -1;
  }

  /**
   * X positions for the drawn dividers: one per boundary between two teams,
   * through the middle of whatever sits between them.
   *
   * With a neutral column that is the neutral column's own centre, which is
   * what makes an odd field read as "nobody owns that stripe" rather than as a
   * line drawn slightly off true.
   */
  static dividerXs(geometry, teamCount, neutralOnOdd) {
    const n = Math.max(1, teamCount || 1);
    const cols = geometry.cols;
    const per = SplitField.columnsPerTeam(cols, teamCount);
    const starts = SplitField.starts(cols, teamCount, neutralOnOdd);
    const out = [];
    for (let t = 0; t + 1 < n; t++) {
      const lastOfThis = starts[t] + per - 1;
      const firstOfNext = starts[t + 1];
      const midCol = (lastOfThis + firstOfNext) / 2;
      out.push(geometry.originX + midCol * geometry.pitch);
    }
    return out;
  }

  /**
   * The rectangle each team's columns occupy, for the faint half wash.
   *
   * Full field height, and stretched to the field edges at the outside so the
   * wash does not stop short of the wall -- a wash that ends at the first
   * column's edge reads as a panel rather than as "this side is yours".
   */
  static regionRects(geometry, teamCount, neutralOnOdd) {
    const n = Math.max(1, teamCount || 1);
    const per = SplitField.columnsPerTeam(geometry.cols, teamCount);
    const starts = SplitField.starts(geometry.cols, teamCount, neutralOnOdd);
    const field = geometry.field;
    const out = [];
    for (let t = 0; t < n; t++) {
      const first = starts[t];
      const last = first + per - 1;
      let x0 = geometry.originX + first * geometry.pitch - geometry.pitch / 2;
      let x1 = geometry.originX + last * geometry.pitch + geometry.pitch / 2;
      if (t === 0) x0 = field.x;
      if (t === n - 1) x1 = field.x + field.w;
      out.push({ x: x0, y: field.y, w: x1 - x0, h: field.h, teamIndex: t });
    }
    return out;
  }
}

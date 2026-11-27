/**
 * Contacts -> block hits, edge-triggered.
 *
 * This is the class that makes the difference between "a wall you touch" and "a
 * wall you smear". A lidar contact is continuous: while a hand is in the scan
 * plane the tracker reports it 30 times a second at the same coordinates. If
 * every frame were a hit, one stationary hand would clear a block on frame one
 * and then produce 29 more hits a second on the same cell.
 *
 * So a hit fires only when a pointer ENTERS a cell. Entry is judged along the
 * path a contact travelled since the last frame, not merely from where it ended
 * up: contacts are sampled once per animation frame, and a hand moving fast
 * enough to cross a block between two samples was never over it on any frame,
 * so the block never fired. That made the failure worse the harder someone
 * swept, which is exactly backwards. Consequences worth knowing:
 *
 *   - Holding still on a block registers exactly once.
 *   - Dragging a hand across the grid registers each block it enters, once.
 *     This is intended: sweeping a row is a legitimate way to play, and a
 *     tracker with +/-30 mm accuracy cannot reliably distinguish a deliberate
 *     sweep from four separate taps anyway.
 *   - Leaving a cell and coming back registers again.
 *   - A contact that disappears (hand withdrawn) forgets its cell, so the next
 *     contact with a recycled pointer id starts clean.
 *
 * The gutter counts as "no cell", so sliding across a gutter and back onto the
 * same block does re-trigger. That is correct: the hand genuinely left the
 * block's drawn area.
 */
class TouchResolver {
  // Bounds the work when a contact jumps: a cap, not a tuning knob.
  static MAX_STEPS = 64;

  constructor(game) {
    this.game = game;
    // pointerId -> { cell, x, y } as of last frame. The position is kept, not
    // just the cell, so a sweep can be reconstructed between samples.
    this.last = new Map();

    const cfg = (game && game.cfg) || (typeof CONFIG !== 'undefined' ? CONFIG : null);
    const input = (cfg && cfg.input) || {};
    this.interpolate = input.interpolateSweeps !== false;
    this.sweepStepRatio = input.sweepStepRatio || 0.5;
    this.sweepMaxPx = input.sweepMaxPx || 900;
  }

  /**
   * @param pointers  [{id, x, y}] in logical coordinates, this frame
   * @param geometry  the GridGeometry to hit-test against
   * @returns number[] cell indices entered this frame, in pointer order
   */
  resolve(pointers, geometry) {
    const entered = [];
    const seen = new Set();

    for (let i = 0; i < pointers.length; i++) {
      const p = pointers[i];
      seen.add(p.id);
      const previous = this.last.get(p.id);
      let cell = previous ? previous.cell : -1;

      // Walk the segment from last frame's position to this one, rather than
      // only testing where the contact ended up. Contacts are sampled once per
      // animation frame, so a hand moving fast enough to cross a block between
      // two samples was never over it on any frame and the block never fired --
      // the faster and more confidently someone swept, the more they missed.
      // Stepping at half a block guarantees a sample inside anything the path
      // properly crosses. Clipping a corner can still miss, which is the right
      // answer: the hand barely touched it.
      let steps = 1;
      let fromX = p.x;
      let fromY = p.y;
      if (previous && this.interpolate) {
        const span = Math.hypot(p.x - previous.x, p.y - previous.y);
        // Past the cap these two samples are not one movement, and joining
        // them would rake a line of hits across everything in between. The cap
        // is sized for a dropped frame rather than a single tracker step: see
        // config.input.sweepMaxPx.
        if (span > 0 && span <= this.sweepMaxPx) {
          const stride = Math.max(1, geometry.size * this.sweepStepRatio);
          steps = Math.min(TouchResolver.MAX_STEPS,
                           Math.max(1, Math.ceil(span / stride)));
          fromX = previous.x;
          fromY = previous.y;
        }
      }

      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const at = geometry.cellAt(fromX + (p.x - fromX) * t,
                                   fromY + (p.y - fromY) * t);
        if (at !== cell) {
          cell = at;
          if (at >= 0) entered.push(at);
        }
      }
      this.last.set(p.id, { cell: cell, x: p.x, y: p.y });
    }

    // Forget pointers that are gone, or the map grows without bound over a long
    // kiosk day and a recycled pointer id would inherit a stale cell.
    //
    // The size comparison is a sufficient test, not just a fast path, and the
    // reason is worth stating because it looks like a bug: every current id was
    // inserted into `lastCell` by the loop above *before* this runs, so the map
    // is a superset of `seen` and its size can only equal `seen`'s when there is
    // nothing stale in it. A contact leaving as another arrives in the same
    // frame is caught, because the arrival is already counted on both sides.
    if (this.last.size !== seen.size) {
      const stale = [];
      this.last.forEach((_value, id) => { if (!seen.has(id)) stale.push(id); });
      for (let j = 0; j < stale.length; j++) this.last.delete(stale[j]);
    }

    return entered;
  }

  /**
   * Record where every contact already is, WITHOUT emitting hits.
   *
   * This is the counterpart to reset(), and choosing between them is the whole
   * subtlety of this class. reset() forgets a contact's cell, which means the
   * very next resolve() sees it arrive -- so a hand that has not moved fires a
   * hit. That is right when the contact is genuinely new and wrong whenever a
   * hand is already resting on the wall:
   *
   *   - Session start. The hand that touched the wall to begin is still in the
   *     scan plane. Priming means it clears nothing until the player moves it.
   *   - The end of a refill. The new grid appears UNDER a resting hand. The
   *     player did not touch that block; the block came to them. Priming is the
   *     difference between that and a free point (or a lost one, when the block
   *     they were about to aim at clears itself).
   *
   * Called every frame during a refill as well, so the map stays current --
   * including pruning contacts that vanished mid-animation, which is what lets
   * a lift-and-replace during the wipe register properly afterwards.
   */
  prime(pointers, geometry) {
    this.resolve(pointers, geometry);
  }

  /**
   * Forget every contact's position, so the next frame treats each as new.
   *
   * Only correct when the contacts themselves are stale -- after input.clear(),
   * or when abandoning a session. Anywhere a hand may still be on the wall,
   * prime() is the one you want.
   */
  reset() {
    this.last.clear();
  }

  get trackedCount() { return this.last.size; }
}

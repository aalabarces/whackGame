/**
 * Easing curves. Pure functions of t in [0, 1], no state, no time.
 *
 * Separated from Tween on purpose: the curves are the part worth unit-testing
 * (monotonicity, endpoints, overshoot bounds) and the part most likely to be
 * tweaked by eye, while Tween is scheduling. Keeping them apart means a change
 * to how a block feels cannot break how animations are sequenced.
 */
class Easing {
  static linear(t) { return t; }

  static inCubic(t) { return t * t * t; }

  static outCubic(t) { const u = 1 - t; return 1 - u * u * u; }

  static inOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  /**
   * Overshoots past 1 and settles back. `k` is the overshoot strength; the
   * classic "back" constant is 1.70158, and the peak is roughly 1 + k * 0.1.
   * Returns a function so a call site can name its own strength.
   */
  static outBack(k) {
    const c = k === undefined ? 1.70158 : k;
    return function (t) {
      const u = t - 1;
      return 1 + (c + 1) * u * u * u + c * u * u;
    };
  }

  /** 0 -> 1 -> 0, peaking at the midpoint. For a scale pop. */
  static pop(t) {
    return Math.sin(Math.PI * t);
  }

  /**
   * A decaying oscillation in [-1, 1], `cycles` full swings, amplitude falling
   * linearly to exactly zero at t = 1.
   *
   * The decay lives here rather than in the easing passed to the Tween so the
   * shake can run on Easing.linear and still land the block back on its centre:
   * a tween whose easing is non-linear would sample this at uneven t and the
   * final value would not necessarily be the one that matters.
   */
  static shake(t, cycles) {
    return Math.sin(t * Math.PI * 2 * cycles) * (1 - t);
  }
}

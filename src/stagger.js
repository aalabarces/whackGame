/**
 * Column -> delay, over a FIXED span.
 *
 * The whole reason this is not a one-liner at its call site: the obvious
 * implementation is a constant per-column delay, and that makes a 16-wide grid
 * take twice as long to refill as an 8-wide one. Refills happen every few
 * seconds, so that inconsistency would be the single most annoying thing about
 * the game -- and it would only show up after someone changed the grid size in
 * the dashboard, far from the code that caused it.
 *
 * Dividing a fixed span by (count - 1) instead makes the total duration
 * independent of the column count. Per-column delay is then 25.7 ms at 8
 * columns and 12 ms at 16, and both wipes take the same 750 ms.
 */
class Stagger {
  /**
   * @param index  0-based column
   * @param count  number of columns
   * @param spanMs total time from the first column starting to the last starting
   */
  static delayMs(index, count, spanMs) {
    if (count <= 1) return 0;
    const i = Math.min(Math.max(index, 0), count - 1);
    return (i / (count - 1)) * spanMs;
  }
}

/**
 * Seeded pseudo-random numbers.
 *
 * The generator is the same LCG the balloon game's test helper already uses
 * (balloonGame/tests/run.js) so the repository has one PRNG rather than two.
 * `s * 1664525` peaks around 7.1e15, inside the 2^53 exact-integer range, so the
 * `>>> 0` truncation is well defined.
 *
 * Seeded rather than Math.random because grid generation is the game's only
 * source of randomness and it has to be reproducible in tests: "40% of a 4x5
 * grid picks these cells" is only a test if the same seed picks the same cells.
 */
class Rng {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.state = this.seed;
  }

  /** A fresh generator seeded from the clock. Production path. */
  static seedFrom(value) {
    return new Rng((value ^ 0x9e3779b9) >>> 0);
  }

  /** [0, 1) */
  next() {
    this.state = (this.state * 1664525 + 1013904223) >>> 0;
    return this.state / 4294967296;
  }

  /** Integer in [0, n). */
  int(n) {
    if (n <= 0) return 0;
    // The min() guards against next() ever returning exactly 1 -- it cannot
    // today, but an out-of-range index here would be a silent wrong answer
    // rather than a crash, which is the kind of bug that survives for years.
    return Math.min(n - 1, Math.floor(this.next() * n));
  }

  pick(list) {
    return list[this.int(list.length)];
  }

  /**
   * A substream, so grid n is reproducible independently of how much randomness
   * grids 0..n-1 happened to consume. Without this, adding one draw anywhere in
   * the generator would change every subsequent grid and invalidate every
   * seeded expectation in the test suite at once.
   */
  fork(salt) {
    return new Rng((this.seed ^ Math.imul(salt + 1, 2654435761)) >>> 0);
  }
}

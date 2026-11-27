/**
 * The one countdown.
 *
 * A millisecond counter fed by the frame's dt, not a Date or a setTimeout. That
 * makes it testable without waiting, and it means a backgrounded tab loses the
 * clamped remainder of one frame rather than the wall-clock minutes it was
 * asleep -- see CONFIG.loop.maxFrameMs.
 *
 * pause()/resume() serve two callers and nothing else. arm() loads the clock and
 * pauses it so the pre-round countdown can show the session length without it
 * ticking, and resume() releases it on the frame play begins. PlayController.end()
 * pauses rather than stops at the end of a round, so the HUD keeps showing the
 * time that was left -- which for a round that ended on the clock is zero anyway,
 * and stays honest if a future mode ever ends one early.
 *
 * There is NO equivalent of blocksGame's pauseClockDuringRefill, because there is
 * no refill: the field never resets mid-round, so the clock runs from the go word
 * to zero without ever being asked to stop.
 */
class SessionTimer {
  constructor(game) {
    this.game = game;
    this.totalMs = 0;
    this.remainingMs = 0;
    this.running = false;
  }

  start(seconds) {
    this.totalMs = seconds * 1000;
    this.remainingMs = this.totalMs;
    this.running = true;
  }

  /**
   * Load the full duration but do NOT start counting.
   *
   * For the pre-round countdown: the HUD is already on screen during it, so the
   * clock has to read the session length rather than whatever the last round
   * left behind -- and it must not tick until play actually begins.
   */
  arm(seconds) {
    this.start(seconds);
    this.pause();
  }

  update(dtMs) {
    if (!this.running) return;
    this.remainingMs -= dtMs;
    if (this.remainingMs <= 0) {
      this.remainingMs = 0;
      this.running = false;
    }
  }

  pause() { this.running = false; }

  /** Resuming a timer that already hit zero must not restart it. */
  resume() { if (this.remainingMs > 0) this.running = true; }

  stop() {
    this.running = false;
    this.remainingMs = 0;
  }

  get expired() { return this.remainingMs <= 0; }

  /** Whole seconds remaining, rounded up: a clock should show 1 until it is 0. */
  get secondsLeft() { return Math.ceil(this.remainingMs / 1000); }

  get elapsedMs() { return this.totalMs - this.remainingMs; }

  /** 0..1, for a progress bar. */
  get fraction() {
    return this.totalMs > 0 ? this.remainingMs / this.totalMs : 0;
  }
}

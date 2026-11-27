/**
 * The only animation clock in the game.
 *
 * Two classes in one file because they are useless apart: a Tween is a value
 * ramp with no way to advance itself, and a Tweener is a list of them.
 *
 * The rule this exists to enforce: nothing in src/ calls setTimeout,
 * requestAnimationFrame or performance.now(). Every animation and every timeout
 * is a millisecond counter advanced by the dtMs the ticker already hands us, in
 * exactly one place (Game.tick step 10). That is what makes animations testable
 * in Node with no browser, and what makes a backgrounded tab resume sanely
 * instead of firing a hundred queued callbacks at once.
 */
class Tween {
  /**
   * @param opts.durationMs  ramp length; 0 is legal and completes immediately
   * @param opts.delayMs     dead time before the ramp starts
   * @param opts.easing      t -> t, defaults to linear
   * @param opts.onUpdate    (eased, raw) -> void, called with 0 at the start of
   *                         the ramp and with exactly 1 at the end
   * @param opts.onComplete  () -> void
   * @param opts.tag         string, for cancelByTag
   */
  constructor(opts) {
    this.durationMs = Math.max(0, opts.durationMs || 0);
    this.delayMs = Math.max(0, opts.delayMs || 0);
    this.easing = opts.easing || Easing.linear;
    this.onUpdate = opts.onUpdate || null;
    this.onComplete = opts.onComplete || null;
    this.tag = opts.tag || null;
    this.elapsedMs = 0;
    this.done = false;
    this.started = false;
  }

  advance(dtMs) {
    if (this.done) return;
    this.elapsedMs += dtMs;
    if (this.elapsedMs < this.delayMs) return;

    const rampMs = this.elapsedMs - this.delayMs;
    // A zero-duration tween is a scheduled one-shot: it must still deliver
    // onUpdate(1) so a caller can use it to set a final state after a delay.
    const raw = this.durationMs === 0 ? 1 : Math.min(1, rampMs / this.durationMs);

    // Deliver the ramp's first frame at exactly 0 rather than wherever the frame
    // boundary happened to land. Without this a block popping in at scale 0
    // would visibly start at scale 0.2 on a slow frame.
    if (!this.started) {
      this.started = true;
      if (this.onUpdate && raw > 0) this.onUpdate(this.easing(0), 0);
    }

    if (this.onUpdate) this.onUpdate(this.easing(raw), raw);

    if (raw >= 1) {
      this.done = true;
      if (this.onComplete) this.onComplete();
    }
  }

  /** Jump to the end, running onUpdate(1) and onComplete. Idempotent. */
  finish() {
    if (this.done) return;
    this.done = true;
    if (this.onUpdate) this.onUpdate(this.easing(1), 1);
    if (this.onComplete) this.onComplete();
  }

  /** Stop without running onUpdate(1) or onComplete. */
  cancel() {
    this.done = true;
  }
}

class Tweener {
  constructor(game) {
    this.game = game;
    this.active = [];
  }

  add(tween) {
    this.active.push(tween);
    return tween;
  }

  /** Convenience: build and schedule in one call. */
  to(opts) {
    return this.add(new Tween(opts));
  }

  update(dtMs) {
    if (this.active.length === 0) return;
    // Iterate a snapshot: an onComplete is allowed to schedule the next tween
    // (the refill transition depends on it), and mutating the array we are
    // walking would either skip a tween or advance a brand new one by this
    // frame's dt before it has been seen at t=0.
    const list = this.active.slice();
    for (let i = 0; i < list.length; i++) list[i].advance(dtMs);

    let write = 0;
    for (let i = 0; i < this.active.length; i++) {
      if (!this.active[i].done) this.active[write++] = this.active[i];
    }
    this.active.length = write;
  }

  /**
   * Cancel every tween carrying `tag`, silently.
   *
   * Used before starting an animation that could already be running on the same
   * object: two shake tweens both writing container.x would fight and leave the
   * block permanently off-centre. Re-triggering must restart, never stack.
   */
  cancelByTag(tag) {
    let n = 0;
    for (let i = 0; i < this.active.length; i++) {
      if (this.active[i].tag === tag) { this.active[i].cancel(); n++; }
    }
    return n;
  }

  /**
   * Finish everything now, running every onComplete.
   *
   * Called when the idle watchdog force-exits a session mid-animation. Finishing
   * rather than cancelling matters because onComplete is where views get
   * destroyed and grid state gets swapped -- cancelling would leak both.
   */
  finishAll() {
    let guard = 0;
    // An onComplete can schedule more work, so drain rather than iterate once.
    // The guard turns a hypothetical animation cycle into a bounded bug instead
    // of a hung tab.
    while (this.active.length > 0 && guard++ < 100) {
      const list = this.active.slice();
      this.active.length = 0;
      for (let i = 0; i < list.length; i++) list[i].finish();
    }
    this.active.length = 0;
  }

  get count() { return this.active.length; }
}

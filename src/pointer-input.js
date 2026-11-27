/**
 * Input, normalised to a list of active contacts in logical coordinates.
 *
 * Native DOM Pointer Events rather than PixiJS's interaction system: it gives
 * raw pointerId values for real multi-touch, and keeps the game independent of
 * the one Pixi API most likely to shift between versions. Ported from
 * balloonGame/src/input.js, which has proved this out on real hardware.
 *
 * The lidar needs nothing special. ../../client/touch-client.js turns the
 * tracker's output into ordinary synthetic PointerEvents, so it arrives through
 * the listeners below exactly like a finger on a touchscreen.
 *
 * INVARIANT for anything synthesising events: onMove treats `buttons > 0` as
 * contact, so a move with buttons: 0 does not get ignored -- it ENDS the touch.
 *
 * What is new here versus the balloon game: stampActivity() and lastActivityMs,
 * which the idle watchdog reads. The keydown path matters and is easy to miss --
 * a player typing their initials on a physical keyboard generates no
 * PointerEvent at all, so without an explicit stamp the watchdog would dump
 * them back to the attract screen mid-name.
 */
class PointerInput {
  /**
   * @param game       the Game, for the back-reference
   * @param canvas     the Pixi canvas element
   * @param toLogical  (clientX, clientY) -> {x, y} in logical coordinates
   * @param cfg        CONFIG
   */
  constructor(game, canvas, toLogical, cfg) {
    this.game = game;
    this.canvas = canvas;
    this.toLogical = toLogical;
    this.cfg = cfg;
    this.mouseRequiresButton = cfg.input.mouseRequiresButton;

    this.pointers = new Map();
    this.taps = [];
    this.lastActivityMs = 0;
    this.nowMs = 0;

    this.onDown = this.handleDown.bind(this);
    this.onMove = this.handleMove.bind(this);
    this.onUp = this.handleUp.bind(this);
    this.onContextMenu = e => e.preventDefault();

    canvas.addEventListener('pointerdown', this.onDown, { passive: false });
    canvas.addEventListener('pointermove', this.onMove, { passive: false });
    canvas.addEventListener('pointerup', this.onUp, { passive: false });
    canvas.addEventListener('pointercancel', this.onUp, { passive: false });
    // A mouse leaving the canvas must stop counting as contact, or a block
    // would keep being touched by a pointer no longer over the game.
    canvas.addEventListener('pointerleave', this.onUp, { passive: false });
    // Suppress the long-press context menu on touch screens.
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  /** Called once a frame by Game.tick so listeners can timestamp activity. */
  setNow(nowMs) { this.nowMs = nowMs; }

  /**
   * Mark "a human did something just now".
   *
   * Called from the pointer listeners, and -- importantly -- from Game's keydown
   * handler, which is the only path that keeps the idle watchdog at bay while
   * someone types on a physical keyboard.
   */
  stampActivity() { this.lastActivityMs = this.nowMs; }

  record(event, isDown) {
    const local = this.toLogical(event.clientX, event.clientY);
    // A lidar wall has no notion of hover -- a finger in the scan plane simply
    // IS a touch. Treating an unpressed mouse the same way makes desktop play
    // behave like the finished installation, so tuning transfers.
    const active = isDown ||
      (event.pointerType === 'mouse' && !this.mouseRequiresButton);
    if (active) {
      this.pointers.set(event.pointerId, {
        id: event.pointerId, x: local.x, y: local.y,
      });
    } else {
      this.pointers.delete(event.pointerId);
    }
    return local;
  }

  handleDown(event) {
    const local = this.record(event, true);
    this.taps.push({ x: local.x, y: local.y, id: event.pointerId });
    this.stampActivity();
    // Keep receiving moves after the finger leaves the element.
    if (this.canvas.setPointerCapture) {
      try { this.canvas.setPointerCapture(event.pointerId); } catch (err) { /* not fatal */ }
    }
    event.preventDefault();
  }

  handleMove(event) {
    // `buttons` is set for touch and pen while in contact, so this one test
    // covers every pointer type; the mouse-without-button case is handled by
    // the hover rule inside record().
    this.record(event, event.buttons > 0);
    this.stampActivity();
    event.preventDefault();
  }

  handleUp(event) {
    this.pointers.delete(event.pointerId);
    this.stampActivity();
    event.preventDefault();
  }

  /** Active contact points this frame, in logical coordinates. */
  list() {
    const out = [];
    this.pointers.forEach(p => out.push(p));
    return out;
  }

  /** Drain discrete taps, for UI buttons and the start touch. */
  drainTaps() {
    const out = this.taps;
    this.taps = [];
    return out;
  }

  clear() {
    this.pointers.clear();
    this.taps.length = 0;
  }

  destroy() {
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
    this.canvas.removeEventListener('pointerleave', this.onUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }
}

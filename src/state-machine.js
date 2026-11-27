/**
 * Named states, a declared transition table, and a throw on anything else.
 *
 * The throw is the whole value. A game like this accumulates transitions --
 * "back to attract from here too", "skip the hold if tapped" -- and without a
 * declared table those arrive as scattered assignments that are individually
 * reasonable and collectively a state graph nobody can draw. An undeclared
 * transition failing loudly in development is far cheaper than a kiosk that
 * reaches a state where nothing responds to touch.
 *
 * timeInStateMs is here rather than in each screen because three of the states
 * (TIME_UP, SCORE, and the refill) are just "wait, then move on", and giving
 * every one of them its own counter is three places to forget to reset.
 */
class StateMachine {
  constructor(game, transitions, initial) {
    this.game = game;
    this.transitions = transitions;
    this.name = initial;
    this.timeInStateMs = 0;
    this.onEnter = null;
    this.onExit = null;
  }

  can(next) {
    const allowed = this.transitions[this.name];
    return !!allowed && allowed.indexOf(next) !== -1;
  }

  to(next) {
    if (next === this.name) return false;
    if (!this.transitions[next]) {
      throw new Error('StateMachine: unknown state "' + next + '"');
    }
    if (!this.can(next)) {
      throw new Error('StateMachine: illegal transition ' + this.name + ' -> ' + next);
    }
    const previous = this.name;
    if (this.onExit) this.onExit(previous, next);
    this.name = next;
    this.timeInStateMs = 0;
    if (this.onEnter) this.onEnter(next, previous);
    return true;
  }

  update(dtMs) {
    this.timeInStateMs += dtMs;
  }

  is(name) { return this.name === name; }
}

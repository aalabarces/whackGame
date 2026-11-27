/**
 * What the game is saying RIGHT NOW: the shipped words with the operator's
 * wording laid over them.
 *
 * Two objects, and the difference is the whole of this file:
 *
 *   STRINGS  strings.js. What the game says when nobody has typed anything.
 *            Reviewable by a translator, and the only place a phrase is
 *            WRITTEN. Read by the dashboard and by the validator.
 *   TEXTS    this. What the views DRAW. STRINGS resolved through
 *            SettingsStore.resolveTexts(settings), so an operator's title
 *            reaches the attract screen, the countdown and the results
 *            together or not at all.
 *
 * A LIVE BINDING, not a copy handed to each screen: `TEXTS = ...` in
 * Game.goAttract re-points it once per idle screen, and every view that reads
 * `TEXTS.winner.pill` on its next rebuild picks the new wording up. That is the
 * same arrangement the resolved TEAMS already have, minus the plumbing -- the
 * views already read one global for their words, and this changes which.
 *
 * WHAT MAKES A REBUILD HAPPEN is Game.applyTeams, whose cache key includes a
 * signature of the wording for exactly this reason: text that changed with no
 * colour change would otherwise sit on screen until something else moved. The
 * screens that build their text per show() (the pills, the winner's columns)
 * need nothing.
 *
 * `let`, not `const`: a top-level `let` in a classic script creates a global
 * LEXICAL binding -- visible to every later <script>, assignable from them, and
 * absent from `window` -- which is the same mechanism the bare classes in this
 * directory rely on (see the namespace note in config.js).
 */
let TEXTS = SettingsStore.resolveTexts(null);

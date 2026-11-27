# Topos

Two teams, sixty seconds, one wall. Moles of each team's colour pop up on an
invisible grid and vanish on a timer; touch yours before they go. The team with
the most points when the clock runs out wins.

The first **competitive** game in this repository. `blocksGame/`,
`balloonGame/` and `particles/` are all single-player, single-score, and almost
every design decision below follows from that one change.

Built for the lidar touch wall in this repository, but it plays with a mouse or
any touchscreen — the lidar arrives as ordinary `PointerEvent`s, so nothing in
`src/` knows it exists.

## Running it

```bash
python -u tools/devserver.py --port 8099
```

from the repository root, then open `http://localhost:8099/whackGame/`. Serving
the repository root is just how the repo's other games are run; this folder does
not need it (see *Hosting it on its own* below).

Double-clicking `index.html` also works, with two caveats: settings fall back to
their defaults and the logo falls back to the placeholder, because Chrome gives
every `file://` document its own opaque origin and disables IndexedDB there.
That is also why `src/config.js` is a `const CONFIG = {...}` and not a fetched
`.json`. The dashboard refuses to run over `file://` for the same reason — see
below.

With the wall:

```bash
python -m touch.server          # the websocket, port 8765
```

Or `python -u debug/fake_server.py` for three synthetic fingers with no hardware
(port 8766; add `?url=ws://127.0.0.1:8766` to the game's URL).

## Hosting it on its own

This folder is **self-contained**: it loads nothing from the rest of the
repository, so it can be uploaded by itself to any static host. `lib/` holds
byte-identical copies of `vendor/pixi.min.js`, `client/screen-fit.js` and
`client/touch-client.js` (the other games still load the originals), and the
tests fail if a copy drifts or a page reaches outside the folder.

**GitHub Pages:** put the *contents* of this folder in a repository (or keep the
folder inside one), turn on Pages for that branch, and open
`https://<user>.github.io/<repo>/` (the game) and `.../dashboard/` (the
operator's page). Every path is relative, so a project sub-path is fine. Touch
works as it is, and a real tap starts the sound, so the Chrome autoplay flag the
wall needs is not required.

Two things differ from the wall:

- **Settings are per browser.** The dashboard saves to that browser's
  `localStorage` and IndexedDB, so it only affects the device it was used on, and
  visitors on other devices get the defaults. The dashboard is public, but a
  stranger who opens it can only change their own copy. To give every visitor one
  configuration, the defaults would have to be shipped in the files.
- **`lib/touch-client.js` has nothing to talk to.** It retries its lidar
  WebSocket quietly and logs a connection error each time. For a phone / tablet /
  mouse-only site, delete its `<script>` tag in `index.html`.

## Playing

**The game is in Spanish.** Every word a player or an operator reads lives in
`src/strings.js` — one file, so the wording can be reviewed by a native speaker
without reading render code, and so the plural and gender agreement rules sit
next to each other instead of being reinvented on three screens. Code comments,
thrown errors and `game.debug()` stay in English: they are read by whoever
maintains this, not by anyone at the wall. The dialect is Argentine (voseo:
*tocá*), which is one file to change if the wall ships elsewhere.

### Starting a round

Touching the attract screen does **not** start play. It starts a three-second
countdown, and the round begins when that ends.

`blocksGame`'s argument for that pause was airtight: the touch that started a
round landed on a live grid, so the start gesture was almost always counted as a
block hit as well. **Here the argument is weaker and it is worth saying so.**
The field is empty at t=0 — moles arrive on a schedule, the first of them
250 ms after the clock starts — and the spawner will not plant one under a
contact anyway. The countdown's priming is a belt on a second belt.

It stays for three reasons. The mechanism is one line
(`PlayController.holdContacts`) and the failure it prevents is *silent*: a
phantom first hit looks exactly like a real one. The first-spawn delay is a
config value someone may reasonably shorten, and the countdown does not care
what it is set to. And in **SPLIT** those three seconds are the only chance a
player gets to learn which half is theirs — the screen is split down the middle
in the two team colours, each team's name sits in its own corner, and nothing is
moving yet.

It is deliberately **not skippable** — the contact that would skip it is the one
it exists to absorb.

### The two modes

The operator picks one in the dashboard; there is no player-facing menu, and the
attract screen still starts a round on any touch.

**SEPARADO (split).** Each team owns half the columns. Your moles only ever
appear on your side, so the game is a race within your own half and the midline
is a real boundary.

**COMPARTIDO (shared).** Both teams' moles appear anywhere. This is the mode the
next section is about.

### Nobody knows who touched what

The tracker reports **contacts, not people**. It cannot tell which team a hand
belongs to, and no amount of geometry recovers it — two players standing
shoulder to shoulder produce two indistinguishable blobs. Every rule in this
game is shaped by that one fact, and there is no third path:

| | who scores |
|---|---|
| **SHARED** | the mole's **colour**, regardless of who touched it |
| **SPLIT** | the mole's **half** decides who is presumed to have touched it |

So in SHARED, touching the other team's mole **scores for them**. That is not a
bug and there is no "wrong colour" penalty, because there is no way to know it
was wrong. It is also a better game: the field becomes a question of *which of
these is mine* rather than *how fast can I sweep*, and a sweeping hand hands the
other side points.

This is why `FieldModel.registerHit` takes **no team argument and no mode
argument**, and there is a test that reads the source to keep it that way. A
`registerHit` that took a team would be asking a question the hardware cannot
answer, and every caller would have to invent a plausible lie to fill it in.

### Specials

Every sixth pair carries one, alternating between the teams. A special is worth
**3** instead of 1 and lives about **62%** as long.

Specials are **team-coloured**, never neutral and never gold. A neutral special
would be a third colour on a field whose entire readable content is "which of
two colours is this", and in SHARED it would have no owner at all. So a special
is its team's own colour made unmistakable by **three cues at once** — brighter
body, pulsing white ring, star glyph — because any one of them alone fails for
somebody: brightness fails at an angle, the ring fails at distance, the glyph
fails when a hand covers it. The glyph sits in a corner rather than the middle,
which keeps the client's logo visible and keeps the mark out from under a hand.

The specials are **exactly equal** at the end of a round, not merely alternating.
Alternation alone gives 6 to one team and 5 to the other whenever a round ends
on an odd count — a real advantage decided by nothing the players did. A special
is only *started* when there is time for every other team to receive theirs too,
estimated at the current interval and conservative because the interval only
shrinks. See `Spawner.canStartSpecialPair`; two tests pin it.

### Moles spawn in pairs

One per team per event, so the on-screen count per team is equal at every
instant **by construction** rather than by a balancing heuristic. A pair is
**atomic**: if either team has no legal cell, or either is already at
`maxAlivePerTeam`, the whole event is skipped and retried at the next interval.

A skipped event consumes **exactly zero randomness**. That is the doctrine
`GridGenerator.pickPercent` set in `blocksGame` — *"if the call were conditional
or came after cell selection, the two modes would leave the stream at different
positions and every seeded expectation would depend on which mode was active"* —
applied to a new hazard. Here, how far the random stream advances would
otherwise depend on how many hands happened to be resting on the wall. So
emptiness is tested **before** any draw, and a successful event consumes exactly
`teams.length + 1` draws: one cell per team, one for the next interval's jitter.

### A mole that appears under your hand

`TouchResolver` keys on the **cell**. A hand parked on cell 37 already has
`last.get(id).cell === 37`, so a mole appearing there fires nothing at all.

That is the ruling, not luck: the player did not touch that mole, the mole came
to them. The cost is that a parked hand collects nothing until it moves — which
is also the fix for four hands parked on four cells. `blocksGame` needed to
re-`prime()` on every refill frame because the model under a resting hand was
being replaced; there is no refill here, so **no prime site was added and one
was deleted**. There is a test counting them.

The obligation that creates lands on the **spawner**: a cell currently under a
contact must never be chosen, or a mole is planted where it cannot be collected.
`PlayController` computes the contact cells from this frame's pointers and hands
them to `Spawner.candidateCells` as an exclusion, alongside occupied cells and
cells vacated less than 420 ms ago.

### The difficulty ramp

On by default. Over the round's own progress the interval falls 1100 → 600 ms
and the lifetime 2600 → 1500 ms.

Note what the ramp does **not** do. Both curves shrink together and by similar
factors, so the expected number of moles on screen stays at about 2.4 per team
throughout. **The round gets faster, not more crowded.** Crowding is what
`maxAlivePerTeam` and the field size control, and mixing the two into one knob
is how a late round becomes unreadable. `ramp.enabled: false` pins both at their
start values.

### Touching an empty cell

Nothing. Not points, not time, and **not even a shake**.

The tracker is accurate to about ±30 mm and produces false positives from
sleeves, hair and reflections; a player at the wall cannot tell one of those
from their own mis-aim, so a penalty would charge them for the hardware.
`blocksGame` shook an INERT block because *there was a block there*; here a
touch on bare background and a touch on an empty cell are the same event. The
answer to "did the wall see me" is `pointer-overlay.js`, which draws a ring
under every contact the game is acting on — which makes that file **load-bearing
in this game in a way it was not in the last one**, because most of the field is
empty most of the time.

Empty-cell entries are still counted as rejects for diagnostics: 200 rejects
against 12 hits is a detection problem, not two bad players.

### The one penalty, and why it is bounded by construction

`CONFIG.modes.split.opponentBlockPolicy` decides what happens to a mole planted
in the **other** team's half:

| policy | what a touch on it does |
|---|---|
| `never-spawn` | **shipped default** — no such mole is ever planted |
| `ignore` | it shakes and nothing else |
| `opponent-scores` | it scores for its own colour: you just helped them |
| `self-penalty` | the half's **owner** loses a point, **once** |

The enum is read exactly once, in `Spawner.roleFor()`, where it collapses into a
`MoleModel.ROLE` — `SCORE`, `TRAP` or `INERT`. `registerHit` never learns it
exists. Same ruling `block-model.js` makes about modes: a mode check inside the
rules is a second source of truth, and the two eventually disagree.

`self-penalty` is capped **by construction** rather than by a cooldown, for the
hardware reason above: a trap charges once and is then spent, and visibly stops
breathing. The worst a round can lose to tracker false positives is *one point
per trap planted* — bounded, statable to a client, and printed on the winner
screen as a line item. A cooldown would only have bounded the *rate*: a sleeve
resting on a trap for ten seconds would still have drained ten points.

### The bad square

Every so often a square in neither team's colour — red, with a cross — pops up,
and touching it costs **the owner of the half it appeared in** two points
(`CONFIG.bad`). It leaves when touched.

- **SPLIT only.** The lidar reports contacts, not people, so the *half* is the
  only presumption about who touched it — the same presumption `self-penalty`
  makes. In SHARED there is no half to blame, so it never exists there rather
  than charging somebody arbitrary.
- **Bounded by construction**, like a trap: a touch removes it, so a jittery
  contact can charge it once and no more (`FieldModel.registerHit` → `'bad'`,
  `MoleModel.ROLE.BAD`). The charge is itemised on the winner screen as
  `−2 en contra`.
- **One at a time**, with the gap counted from when the last one *left* and
  drawn at random between **7% and 15% of the round** (4.2–9 s in a 60 s round, so
  longer and shorter rounds get a proportional number of them). Nothing in the
  first tenth of the round and nothing in the last second and a half. Two at once
  would be a second game.
- **A cross, unless the operator gave it a picture.** The colour can be anything,
  including one that looks like a team's, so a bare square wears a large drawn
  cross to say "not this one". With an uploaded picture, the picture is the
  square's whole face and there is no cross.
- **Its own random stream.** `BadSpawner` forks the round's seed
  (`Rng.fork`) instead of drawing from it, so adding the square did not move a
  single draw in `Spawner`, whose seeded tests pin the draw order. A successful
  event consumes exactly three draws (which half, which cell, the next gap) and
  an abandoned one — no legal cell, e.g. hands resting everywhere — none.

The dashboard controls whether it appears, its colour and its picture. How often,
how long and how much stay in `config.js`.

### Hit and expiry look nothing alike

At two metres, two similar animations are one animation. A **hit** snaps shut
in 150 ms and leaves a ring behind. An **expiry** sinks, shrinks and fades over
300 ms with nothing left where it was.

A mole also telegraphs its last 30%: it pulses faster and desaturates. Without
that, a mole that vanished a frame before a hand arrived is indistinguishable
from a missed detection — the one confusion this whole repository is organised
around avoiding.

**The lifetime is a counter; the animation is a tween; they are never the same
object.** `remainingMs -= dtMs` in `MoleModel.tick`, driven by
`FieldModel.update`, driven by `PlayController.update`, driven by the one
`app.ticker.add`. No mole owns a tween whose `onComplete` removes it — that
would be two clocks for one fact, and `Tweener.finishAll()` (which
`Game.forceAttract` calls) would expire every mole on the field from `ATTRACT`.

### No leaderboard

The round ends on a winner screen. No name entry, no table, nothing written to
`localStorage`.

That is a consequence, not a cut. **A two-team score is not comparable between
rounds.** It depends on how many people were standing at each half, which the
game cannot see and did not choose; four people against one produces a scoreline
that looks like skill and is not. A table of such numbers would rank crowd size
and present it as a leaderboard, which is worse than no table — it would be
confidently wrong in a way nobody could audit. `blocksGame` keeps its
leaderboard because a single-player score *is* comparable: one person, one
clock, one grid size printed on the attract screen.

So `high-score-table.js`, `keypad.js` and `name-entry-screen.js` have no
successor here, and the `NAME_ENTRY` and `SCORE` phases collapse into one
`WINNER`.

## The dashboard

`http://localhost:8099/whackGame/dashboard/` has four tabs — **Juego** (what it
does), **Aspecto** (what it looks like), **Sonido** (what it sounds like: music
and effects on/off, two volumes, a *Probar sonido* button) and **Textos** (what
it says). Between them
they set the mode, the field size and the round length; the difficulty, and
behind its Personalizado level the tempo, the special cadence, the points and
the bad square's cost and cadence; the **look** of the
event (the mole logo, each team's name and colour, the background, the bad
square's colour and picture); and every **word** the game says to a player.

The panels only change visibility — `read()` reads every input on every
recompute and `save()` validates all of them, so a tab nobody opened is saved
exactly as if it were open. The one thing tabs break is native validation: a
control inside a hidden panel cannot be focused, so `reportValidity()` would
refuse the submit with nothing on screen explaining why. `revealFor()` opens the
offending panel first, and a tab holding a rejected field is marked in the strip.

### Difficulty

The Juego tab's first question is a **level**: Fácil, Normal, Difícil or
Personalizado. `settings.difficulty` holds the *choice*; `CONFIG.levels` holds
what each one *means*, the same division `mode` and `modes` already make, and
`normal: {}` is empty on purpose — it **is** the game `config.js` argues for, so
writing its numbers into the preset would be a second copy of them.

Difícil is deliberately a long way from Normal (1100→600 ms becomes 700→350):
the wall is not the only place this runs, and on a phone or tablet the hand
travels centimetres instead of a metre and a half, so a tempo that is frantic at
1700 mm is comfortable at 150. What no preset does is **pile moles up** — each
one moves interval and lifetime by the same factor, so every level sits at the
~2.4 moles per team the ramp is designed around. A test pins that for all three.

Personalizado, and only Personalizado, opens the ten raw numbers below. The
other levels hide them (and *disable* them, so a hidden box cannot fail native
validation where nobody can see it), but keep the readout — on Fácil or Difícil
that readout is the only place the level's numbers are stated.

**The list still stops somewhere, though it stops further out than it did.**
Behind Personalizado the Juego tab hands over ten numbers — **both ramps** (how
often a pair appears and how long a mole lives, at each end), the special
cadence, what an ordinary and a special mole are worth, and the bad square's
cost and cadence — because an operator running an event asked for them. Everything else that decides how the
game plays (the alive cap, the jitter, the cell cooldown, the special's
shortened life, the split policy, the cross-half share) is still a *design*
decision whose value was argued in a comment in `src/config.js`. Moving one of
those here would make the argument advisory: the reasoning would stay in the
file and the number would come from somewhere else.

The two ramps ship *moving together* — `CONFIG.ramp`'s whole argument is that
interval and lifetime shrink by similar factors, so a round gets **faster, not
more crowded**. Handing over both halves means they can be pulled apart, which
is exactly what the readout is there to make visible.

**The ten did not get a second copy of their value.** Each defaults to `null`,
`SettingsStore.resolvePlay()` reads `config.js` for the fallback, and the
dashboard shows that number as the box's *placeholder* — so there is still
exactly one copy of every number and one place its value is argued, and a wall
nobody tuned plays what `config.js` says even after `config.js` changes.
`config.js`'s rule therefore applies unchanged: *if a number appears in both
files, one of them is wrong and you will not know which.* **A test enforces it
mechanically** — a recursive key scan asserting no key name exists in both
`CONFIG` and `SettingsStore.DEFAULTS` — because this is the boundary that erodes
fastest.

`resolvePlay()` returns **the cfg the round runs on**: `config.js` with the
operator's ten numbers over it, built fresh per round and never written back.
That shape is why not one scheduling rule had to change — `Spawner` and
`BadSpawner` already took a cfg per round, and this is the cfg
`PlayController.prepare()` hands them. `game.debug().tuning` prints what the
current round is actually tuned to.

The Juego tab's readout is the part worth having: "cada 400 ms" means nothing on
its own, but **"en pantalla ≈ 8.7 → 1.7 por equipo (tope 4)"** tells an operator
they have just asked for a field that will silently skip spawns (and warns when
either ramp runs backwards, i.e. a round that gets *easier* as it goes), and the bad
square's cadence is restated in *seconds of this round* rather than as a
percentage. It is computed through `resolvePlay()` — the game's own arithmetic —
because a preview computed by different code is a preview that lies.

That rule is why every look field defaults to `null`, meaning "use the shipped
value from `CONFIG` / `STRINGS`": a literal orange here would be a second copy of
the one in `config.js`. It is also why the settings are `teamNames`,
`teamColors`, `backgroundColor` and `badColor` rather than the shorter names
`CONFIG` already uses. Everything that draws a team calls
`SettingsStore.resolveTeams()`, so an override reaches the HUD, the corner
captions, the panels, the moles and the winner screen together or not at all.

The game re-reads settings when it returns to its idle screen, so the loop is:
change something, let the round finish, the next round uses it. No reload, no
keyboard needed at the wall. Settings never change mid-round.

### Textos: the words are settings too

Every string a *player* reads is a box in the **Textos** section, grouped by the
screen it appears on. `strings.js` stays the one place a phrase is *written* —
the shipped wording is each box's **placeholder**, never its value, and an empty
box stores nothing at all. So a wall nobody typed on follows `strings.js` when
`strings.js` changes, and `settings.texts` holds only what somebody actually
rewrote (`{}` on a fresh install).

Two things are deliberately *not* editable. The dashboard's own chrome — its
labels, its validation messages, the mode blurbs — stays in `strings.js`: an
operator who can rewrite the message explaining their own mistake has been
handed a foot-gun. And **agreement is not wording**: counted things are two
boxes, a singular and a plural, and `SettingsStore.resolveTexts()` picks between
them, so no dashboard can produce "1 aciertos".

The resolution happens once per idle screen, into the `TEXTS` global
(`src/texts.js`), which is what every screen draws from — `STRINGS` is the
shipped source, `TEXTS` is what is on the wall. A test asserts that no view file
reads `STRINGS` directly, because a view that did would be one screen the
dashboard silently cannot reach. Adding an editable string is one line in
`SettingsStore.TEXT_FIELDS` plus its label; the form, the limits, the validation
and the fallback follow from it.

The idle screen used to print a line along the bottom restating the mode, the
grid, the round length, the per-team column split and the logo, as the
operator's check on what the next round would use. It is gone: the pills on the
idle screen say what a *player* needs (the round length, the team count, whether
traps are in), and the dashboard's own "Guardado" summary (`SettingsStore
.describe`) is where an operator reads the effective settings back.

**It must be served, not opened as a file.** Browsers give `file://` documents
opaque origins, so anything saved there would be invisible to the game while the
page still reported success. The dashboard detects that and hides the form.

Two storage layers, for one reason each:

| What | Where | Why |
|---|---|---|
| numbers, names, colours, wording | `localStorage`, key `whackgame.settings` | well under a kilobyte, needs to be readable synchronously at boot |
| the logo, the background picture, the bad square's picture | IndexedDB, db `whackgame`, store `assets`, keys `logo`, `background`, `badsquare` | localStorage caps around 5 MB and holds only strings, so an image would have to be base64'd into the same budget as the settings |

All three pictures are *decoration*, so every failure — nothing set, IndexedDB
unavailable, a corrupt blob — falls back (the placeholder mark; the plain
background colour; a bare coloured square with a cross) and never stops the game
booting. Settings saved before the look existed load with the shipped look and no
warning: adding a field needs no migration.

### The canvas follows the wall

The wall is made of 366×1032 modules (one to five across), so the logical canvas
is **not** always 1920×1080: `client/screen-fit.js` keeps the height at 1080 and
derives the width from the viewport (720 for two modules, 1532 for four; 16:9
displays stay exactly 1920×1080). It runs in `index.html` before `new Game`, and
leaves the result in localStorage `whackgame.screen` for the dashboard, whose
limits and block preview then match the wall's rather than the dashboard
window's. `SettingsStore.defaultsFor(cfg)` fits the default field to that
canvas (8×4 at 1920, 4×6 at 720); an operator's saved size is still clamped by
`limits()` as before. Narrow canvases (< 1100) change three things: the attract
screen shrinks its type and wraps its pills, the results stack as two bands
instead of two columns, and the TIEMPO card and GO word scale to fit. See the
root README's "Display modules" section for the full rules.

### Field limits are derived, not chosen

The wall is 1700 mm across 1920 logical px, so 0.885 mm/px, and the tracker is
accurate to ±30 mm — about 34 px. A mole has to be several times that to be
reliably hittable, so the floor is 96 px ≈ 85 mm, which works out at **16 × 8**.
The dashboard's `min`/`max` attributes come from `GridGeometry.maxCols/maxRows`
at render time rather than being typed into the HTML.

The HUD band **stays 120 px** for exactly this reason: `field.hudHeightPx` is
what `GridGeometry.field()` subtracts and what `SettingsStore.limits()` derives
the maxima from, so a taller band for a second score would silently shrink every
mole *and* move the dashboard's limits. Two scores and a clock fit in the band
`blocksGame` already had.

Defaults are 8 × 4 → 194 px ≈ 171 mm, and the **even** column count is
deliberate: it is what lets SPLIT halve the field with no wasted stripe.

### Odd column counts

A field an odd number of columns wide cannot be halved. The middle column is
given to **nobody** and never spawns, so each team gets `floor(cols / 2)`
columns — equal by construction. Handing the odd column to one team would be an
unfair field no operator would notice they had made, and it would only ever show
up as "the left side always wins". The dashboard warns about it, the attract
line reports it as `3 + 3 (1 neutral)`, and the two panels are drawn with the
neutral column's width of bare page between them, so the wall says the same
thing.

## Split geometry: one grid, not two

There is a **single** `GridGeometry` over the whole field, with a per-team
column range in `split-field.js`. Not two geometries over half-rects, and the
first of these four reasons settles it alone:

1. **`TouchResolver` takes exactly one geometry and keeps exactly one
   `pointerId → {cell, x, y}` map.** Two geometries means two resolvers with
   independent memories, and a hand sweeping across the midline would be
   *entering* cells in both — double hits, or a hit in the half it just left.
   The class's whole correctness argument rests on one continuous cell memory
   per contact.
2. `pitch = min(field.w / cols, field.h / rows)` — halving `field.w` would draw
   smaller moles in SPLIT than in SHARED at the same `cols`, for no reason, and
   cross the 96 px floor sooner.
3. `SettingsStore.limits()` derives `cols`'s maximum from
   `GridGeometry.maxCols(cfg)`, which reads the full field. With half-fields,
   `cols` would mean "per team" in one mode and "total" in the other — exactly
   the drift `settings-store.js`'s header exists to prevent.
4. `cellAt`, `centerOf`, `colOf`, `blockMm` and their tests stay byte-identical
   copies of `blocksGame`'s.

The two panels are **drawn, not modelled**. They have zero effect on
hit-testing.

## Architecture

One class per file, no ES modules, no build step. `index.html` loads classic
`<script>` tags in dependency order and then does the entire bootstrap:

```js
window.game = new Game(document.getElementById('app'), CONFIG);
```

Every object holds a `game` back-reference, so anything is reachable from the
console: `game.debug()`, `game.play.fieldModel.occupiedCells()`,
`game.spawner.snapshot()`, `game.tweener.count`.

Three things about this arrangement are worth knowing before editing it:

- **A top-level `class` is a lexical global, not a property of `window`.** Later
  `<script>` tags see earlier classes by bare name; `window.Game` is `undefined`.
  So **the script order in `index.html` is the dependency graph**, and a
  PascalCase class here shadows any same-named DOM global (`Animation`, `Range`,
  `Text`) for every script on the page. Hence `MoleView`, not `View`.
- **No ES modules, on purpose.** Module scripts are blocked by CORS over
  `file://`, which would break double-click-to-play.
- **`new Game()` is the initialization**, but PixiJS v8 requires
  `await app.init()` and constructors cannot be async — so the constructor wires
  everything synchronously and exposes the async tail as `game.ready`.

### One clock

Nothing in `src/` calls `setTimeout` or `requestAnimationFrame`. There is one
`app.ticker.add`, in `Game.tick`, and every animation, every timeout **and every
mole's lifetime** is a millisecond counter fed by that frame's `dt`.

Frame order, and two places where it is load-bearing:

```
layout.apply()          every frame -- see below
input.drainTaps()       taps BEFORE pointers, deliberately
input.list()
state.update(dt)
<per-state update>
idleWatchdog
tweener.update(dt)      ALL animation advances here, only here
fieldView.update()
hud.update()
pointerOverlay.draw()
```

`layout.apply()` runs every frame and compares against the last applied size
rather than only listening for `resize`. At boot the renderer can report a
pre-layout size — 534×415 was observed for a 1280×720 window — and no `resize`
event follows, so a one-shot layout strands the game at the wrong scale forever,
with touches landing on the wrong cells.

Taps are drained before pointers are sampled because a tap can start a round and
`goCountdown()` clears the pointer set; sampling first would act on contacts
that were just discarded.

Within a round the order inside `PlayController.update` is also load-bearing:
**expiry, then spawn, then hits.** Expiry runs first so a hit and an expiry can
never both fire on the same mole in the same frame — `FieldModel.update` removes
each expired mole in the same call that reports it.

### States and timers

```
LOADING → ATTRACT → COUNTDOWN → PLAYING → TIME_UP → WINNER
             ↑                                        │
             └──────────── JUGAR DE NUEVO ────────────┘
   every state except ATTRACT → ATTRACT   (idle watchdog, 120 s)
```

`PLAYING` is unreachable from `ATTRACT` and from `WINNER`: both entry points go
through `COUNTDOWN`, and because `StateMachine` throws on an undeclared
transition, a future edit that wires a start button straight to `goPlaying()`
fails loudly instead of quietly reintroducing the phantom first touch.

There is **no `REFILL` and no `DEAD`**, and both omissions are load-bearing. The
field never resets mid-round and nothing ends a round early; a future "sudden
death" mode has to declare itself in the table before it can transition
anywhere.

`TIME_UP` and `WINNER` are separate states so the end-of-round sweep, and the
tilted ¡TIEMPO! card that lands over it, run under a live HUD rather than under
the results screen. `TIME_UP` is skippable
by a tap immediately — there is no equivalent of `blocksGame`'s
`deathTapLockMs`, because a clock reaching zero needs no explanation and no
player's contact is sitting on its cause.

| Timer | Default | Reset by |
|---|---|---|
| pre-round countdown | 3 s | **nothing — deliberately not skippable** |
| go word | 0.52 s | — (overlaps live play; costs no clock) |
| round countdown | `sessionSeconds` (60) | nothing |
| first spawn delay | 250 ms | — |
| end-of-round sweep | 0.42 s span + 0.3 s | — |
| time-up hold | 1.8 s | a tap skips it |
| winner hold | 20 s | any tap that is not the button |
| idle watchdog | 120 s | any pointer activity **or any keypress** |

## The look

Copied from the promo video, *Atrapa y gana — Demo*, frame by frame. The
particulars, because each one is a number in `config.js` and not an accident:

- **Type.** Outfit (ExtraBold and Black) for anything big, DM Sans for the small
  spaced capitals, both in `fonts/` with their SIL OFL licences so the wall needs
  no network. `TextFactory.loadFonts()` waits for them before any text is built —
  Pixi draws a `Text` once and never redraws it when a font arrives late. If a
  file is missing the game falls back to the system face it used to use.
  Outfit's two heaviest weights are also shipped as static files: the variable
  font's glyphs are built from overlapping contours and those show as stray lines
  inside *outlined* letters.
- **Headline text** is white with one or two *solid* offset copies behind it in
  the team colours (`StackedText`), never a blurred drop shadow. Outlined words —
  the "y" of the title, "rápido." — are baked once into a sprite with the erase
  blend mode (`TextFactory.makeHollow`), so the inside of the letter is clear.
- **The field** is two rounded dark panels, each the page colour with a tenth of
  its team's colour in it (`CONFIG.modes.split.panelMix`), with a gap between;
  SHARED gets one neutral panel. Blocks are flat colour with a soft halo of their
  own colour.
- **Touching a block** shrinks it away in 150 ms while `HitFx` plays a ring that
  grows from about half the block's width to about 1.9 times it, fading, a few
  specks riding the ring, and a **+1** (or **+3**) at its top that floats up —
  white over the team's colour. A **bad block** gets the same with a red ring and
  a red **−2**, and **the whole screen shakes sideways** for about a quarter of a
  second (`Game.shake`, 12 px, four swings, dying away). Only the field and the UI
  move; the operator's background picture and the contact rings stay put, so a
  hand's ring never lags behind the hand.
- **A bad block** is dark with a border in the operator's colour and a white X; a
  picture replaces the X.
- **The countdown** is the two team-tinted halves of the screen with a dark disc
  in the middle holding the digit, and a white arc that fills clockwise over all
  three seconds. The go word is **¡YA!** in the same stacked style.
- **Time up** is a tilted white **¡TIEMPO!** card with the leading team's colour
  behind it (the accent colour on a tie), landing over the field while the
  survivors sweep off.
- **The results** flood the winner's side (62%) with the winner's colour: a white
  GANADOR pill, the name and a giant score in white over a dark offset copy,
  "puntos". The loser's side is the page, with the name in its own colour and the
  score in outline. A tie floods both halves and puts EMPATE on each.
- **The confetti** on that screen fills the *screen*. The first cut was a thin
  stream of pieces down one edge of the winner's panel, which looked like a
  rendering fault. Now two cannons in the top corners fan a burst across the whole
  width, then a rain falls from the top edge for five seconds
  (`CONFIG.confetti`). It is clipped to the design rectangle, so it never shows in
  the letterbox of a window that is not 16:9.
- **The attract screen** is the title card and the "Tocá rápido. Ganá tu lado."
  slide together, with pills that are read from the settings: the round length,
  the team count, and **OJO CON LAS TRAMPAS** only when a bad square will really
  appear.

The video's HUD is taller than ours; the band is still 120 px for the reason in
*The HUD* below, so it is laid out to fit.

## Sound

Everything is synthesised with Web Audio (`src/audio.js`, class `SoundFx`): there
are no audio files to ship or lose. **M** mutes everything.

| When | Sound |
|---|---|
| a round starts (touch, or JUGAR DE NUEVO) | arcade coin, then silence under the countdown |
| countdown 3, 2, 1 | a beep per digit |
| ¡YA! | a held high note over a rising sweep |
| an ordinary mole | a bright pluck that **climbs a pentatonic scale** while that team keeps hitting (resets after a 1.4 s gap or a bad square); team 2 sits two scale steps above team 1, so two players are told apart |
| a special mole | coin-style "ba-DING", a sparkle run and a shimmer; it also advances the streak |
| a special / bad square arriving | a small twinkle / a low warning blip |
| the bad square | a low buzz sliding down, a thump and a crunch (it lands with the screen shake); breaks that team's streak |
| a spent trap, a rejected mole | a softer "womp", a faint thud |
| a mole leaving uncollected | a very quiet blip (`CONFIG.audio.expireGain`, 0 = none) |
| the last 10 s (when the HUD clock turns red) | a tick per second, double for the last three |
| time up | buzzer and a falling tone |
| the result | winner fanfare (a shorter neutral one for a tie); the idle tune returns 3.5 s later |

Touching an empty cell stays silent, for the reason the penalty section gives.

**The music** is a 16th-note sequencer with two moods. `play` is the arcade one:
C major, I–V–vi–IV, four on the floor, a clap on 2 and 4, 16th hats, a bouncing
square bass and a square-wave lead; an arpeggio joins in the second half. Its
**tempo follows the round** (`CONFIG.audio.bpm`, 142 → 172 BPM, like the
difficulty ramp), and for the last 10 s the key lifts a tone and the last bar of
each phrase gets snare fills. `attract` is the same tune at half density and
124 BPM, under the idle screen and the results. Like every animation here the
music is advanced by `Game.tick()` (it schedules ~0.3 s ahead on the audio
clock); there is no timer.

**Browsers only start sound after a real click or key press.** Touches arriving
from the lidar bridge are synthetic events and do not count, so on the wall
launch Chrome with `--autoplay-policy=no-user-gesture-required` (the kiosk
shortcut), or press a key once after loading. `game.debug().sound` says whether
the audio context is running.

The operator's side is the Sonido tab: music on/off, effects on/off and a volume
for each (0–100; a volume left on the shipped level is stored as unset and
follows `CONFIG.audio.shippedPct`). They are applied at the idle screen, like
every other setting. The mix and the tempo range are `CONFIG.audio`; its key names
differ from the settings' on purpose (see *Two config layers*).

## The HUD

```
┌──────────────────────────────────────────────────────────────────────┐
│ NARANJA                         ╭────╮                       VIOLETA │
│ 23                              │ 47 │                           19 │
└─────────────────────────────────╰────╯──────────────────────────────┘
██████████████████████████████████████████┃▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓   lead bar
```

**The team name is the team's colour, and the score has a solid copy of it
behind the white digits.** Colour carries identity, not position — mandatory in
SHARED, where a mole's position means nothing at all. In SPLIT the left team is
also the left half, which reinforces it for free, but the layout must not be the
thing doing the work.

The **clock is a ring** with the seconds inside it: a dim track and a white arc
that starts full and shortens clockwise. The digits and the arc go red together
for the last `CONFIG.hud.redAtSeconds` (10). A negative score goes red too, for
the reason it always did: a bare `-3` is easy to read as `3`.

The **lead bar** is the one genuinely new element: a full-width line directly
*below* the band. Two numbers 1740 px apart cannot be compared at a glance from
two metres, and "who is winning" is the only question a player or a spectator is
actually asking.

It shows the **difference**, not the share (`TeamScores.leadSplit`). A share
would have answered the wrong question — 1-0 is a 100% share and a one-point
lead — so level is dead centre, each point of lead moves the split by
`1 / (2 × CONFIG.leadBar.fullAtDiff)` of the bar, and a lead of `fullAtDiff`
(10) points paints the whole bar one colour. 1-0 is a sliver; 10-0 is solid. It
eases toward its target over 260 ms so three quick hits read as momentum, and it
is redrawn only when the split moves more than half a pixel. A faint tick marks
the split, so a lead reads as distance from "level".

It is drawn in the gap `GridGeometry.field()` already leaves under the band
(`field.insetPx`), not inside the band, so the band stays 120 px and no mole or
dashboard limit moves. The winner screen draws the same bar, large, at its final
value.

The clock turns red in the last five seconds, and a negative score turns red and
gives up its team colour — a bare `-3` at a glance is easy to read as `3`, and a
team that thinks it is winning while losing will not change what it is doing.

## Layout

```
index.html              script load order (= the dependency graph), bootstrap
lib/pixi.min.js         PixiJS 8.19.0   (copy of ../vendor/pixi.min.js)
lib/touch-client.js     optional lidar bridge (copy of ../client/touch-client.js)

src/config.js           developer tunables + the difficulty presets (levels)
src/strings.js          every word a player or operator reads, AS SHIPPED
src/texts.js            TEXTS: the shipped words + the operator's, resolved
src/rng.js              seeded LCG with substreams          (verbatim)
src/easing.js           pure curves                         (verbatim)
src/stagger.js          column -> delay over a FIXED span   (verbatim)
src/tween.js            Tween, Tweener                      (verbatim)
src/storage-probe.js    write-probed localStorage           (verbatim)
src/grid-geometry.js    cols/rows -> pitch, size, cellAt()  (verbatim)
src/split-field.js      which columns belong to which team
src/settings-store.js   schema, limits, normalize/validate  (shared w/ dashboard)
src/mole-model.js       one mole: role, lifetime, spent
src/field-model.js      the sparse active set, registerHit()
src/spawner.js          when, where, whose, and how special
src/bad-spawner.js      when and where the bad square appears (own RNG stream)
src/touch-resolver.js   contacts -> edge-triggered hits     (verbatim)
src/session-timer.js    the one countdown
src/team-scores.js      per-team tallies, leader/tied, leadSplit()
src/state-machine.js    named states, throws otherwise      (verbatim)
src/logo-store.js       IndexedDB Blob in/out               (shared w/ dashboard)
src/pointer-input.js    PointerEvents -> contacts           (verbatim)
src/audio.js            SoundFx: synthesised effects + music (Web Audio, no files)
src/layout.js           scale-to-viewport + toLogical()     (verbatim)
lib/screen-fit.js       logical canvas from the viewport (copy of ../client/screen-fit.js)
src/text-factory.js     the fonts, stacked text, outlined text
src/placeholder-logo.js procedural fallback mark            (verbatim)
src/texture-factory.js  Blob -> PIXI.Texture                (verbatim)
src/glyphs.js           the star and the cross, drawn rather than typed
src/team-captions.js    "EQUIPO / name" in the two bottom corners
src/hit-effect.js       the ring, specks and "+1" / "-2" where a block was touched
src/time-up-card.js     the tilted ¡TIEMPO! card
src/confetti.js         the results-screen confetti, over the whole screen
src/mole-view.js        one mole's Pixi objects + 4 animations
src/field-view.js       owns MoleViews, draws the split decoration
src/pointer-overlay.js  a ring under every contact          (verbatim)
src/hud.js              two scores, clock, lead bar (below the band)
src/countdown-screen.js the 3 s pre-round countdown
src/attract-screen.js   idle screen: title, headline, pills, effective settings
src/winner-screen.js    result, breakdown, JUGAR DE NUEVO
src/play-controller.js  per-frame play logic
src/game.js             orchestrator, ticker, state routing

dashboard/index.html    the settings form (a laptop tool -- see above)
dashboard/dashboard.js  DOM wiring only; the schema lives in settings-store.js

tests/load.js           vm-based class loader
tests/run.js            hand-rolled runner, no dependencies
```

Thirteen of those files are **byte-identical copies** of `blocksGame/src/` — a
`diff` must be empty. That is deliberate: they are the parts that are about a
touch wall rather than about a game, and two diverging copies of
`touch-resolver.js` would be two different answers to the same hardware
question.

Everything from `config.js` to `state-machine.js` is free of both the DOM and
PixiJS, which is what makes it testable in Node.

## Tests

```bash
node whackGame/tests/run.js
```

179 tests, no browser and no dependencies. With no `module.exports` to
`require()`, `tests/load.js` evaluates the source files into one bare `vm`
context — separate scripts in a shared realm see each other's classes, exactly
as the `<script>` tags do — and a final script lifts the lexical bindings out.

That bare context does double duty: it is the loader **and** the enforcement
mechanism for "these files are DOM-free". Add a `document.getElementById` to
`spawner.js` and the suite fails at load.

Most of these tests pin a decision rather than checking that JavaScript works,
and the comment says which. The ones worth knowing about:

- No key name exists in both `CONFIG` and `SettingsStore.DEFAULTS`.
- A successful spawn event consumes exactly `teams.length + 1` random draws; an
  abandoned one consumes **zero** and leaves the `Rng` state byte-identical.
- An event is a whole pair or nothing — never one mole.
- SPLIT with `never-spawn` crosses the midline **zero** times over 500 events at
  8×4, 7×4 and 2×4, even with `opponentSpawnShare` cranked to 0.9.
- An odd width leaves exactly one unowned column and it is the middle one.
- 60 s at a 1 s interval fires **60** events, not 59 — the anti-drift rule.
- Over a whole round the two teams' special counts end **exactly** equal, and
  never differ by more than one at any instant.
- `registerHit` on an empty cell returns `null`, **not** `'reject'`.
- `registerHit` takes no mode and no team argument — checked against the source.
- A `TRAP` charges once and is then not live, so the view stops breathing.
- `plant()` into an occupied cell throws.
- The two team colours differ by ≥ 35 luminance and ≥ 90° hue, and neither is
  `colors.danger` or `colors.accent`.
- The reject shake and the penalty drop both stay inside the gutter at the
  tightest legal field, measured at the real curves' peaks.
- `goPlaying()` does not clear the input or reset the resolver, and
  `routeTaps` has no `COUNTDOWN` case — both omissions, both read out of the
  source.
- `play-controller.js` primes at exactly **two** sites.
- `updateAttract` never calls `resolver.resolve`.

Verified in a browser as well: full rounds in both modes; all four
`opponentBlockPolicy` values, including that a trap charges once and then stops
breathing; the hit, expiry, warning, spawn and sweep animations; a hand parked
on a cell, confirming through `game.debug()` that the spawner excludes it and
that 186 subsequent spawns never chose it; abandoning a round mid-countdown with
live tweens through `forceAttract()`; the dashboard round trip including odd and
degenerate field sizes; and the letterbox holding `toLogical` exact from 640×480
through 1920×1080.

## Two config layers, deliberately

`src/config.js` holds animation curves, timers, colours, geometry ratios, spawn
rates, points and the ramp — changing one is a code change.
`SettingsStore.DEFAULTS` holds the mode, the field size, the round length and
the logo — changing one is a Tuesday afternoon in the dashboard.

They must not merge. If a number appears in both files, one of them is wrong and
you will not know which.

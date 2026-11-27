/**
 * Developer tunables. NOT the operator-editable settings.
 *
 * There are deliberately two config layers and they must not merge:
 *
 *   CONFIG (this file)      animation curves, timers, colours, geometry ratios,
 *                           spawn rates, points, the difficulty ramp.
 *                           Changing one is a code change with a code review.
 *   SettingsStore.DEFAULTS   mode, grid size, round length, logo.
 *                           Changing one is a Tuesday afternoon in the dashboard.
 *
 * If a number appears in both files, one of them is wrong and you will not know
 * which. Grid size, round length and the selected mode live ONLY in
 * SettingsStore; this file must have no route to them. There are two tests
 * enforcing that mechanically -- a recursive key scan over CONFIG and its
 * converse over SettingsStore.DEFAULTS -- because this is the boundary that
 * erodes fastest.
 *
 * Namespace note: like blocksGame/, the files here declare bare top-level ES6
 * classes rather than hanging off a namespace object. A top-level `class`
 * creates a *lexical* global binding, not a property on `window`, so
 * `window.FieldModel` is undefined while a later <script> resolves `FieldModel`
 * fine. That means the script order in index.html IS the dependency graph, and
 * it also means a PascalCase name here shadows any same-named DOM global
 * (`Animation`, `Range`, `Text`, `Event`) for every script in the page -- hence
 * the deliberately specific names: MoleView, not View; SessionTimer, not Timer.
 */
const CONFIG = {
  screen: {
    // Design resolution. Everything is authored here and scaled to fit the real
    // display, letterboxed, so a different wall only changes these two numbers.
    logicalWidthPx: 1920,
    logicalHeightPx: 1080,

    // Physical scale of the wall, from ../config.json (screen.width_mm 1700 over
    // 1920 logical px). Used only to report mole size in millimetres, which is
    // the number that decides whether a field is playable -- see grid-geometry.js.
    mmPerPx: 1700 / 1920,
  },

  // hudHeightPx STAYS 120. GridGeometry.field() subtracts it and
  // SettingsStore.limits() derives the cols/rows maxima from what is left, so a
  // taller band for two scores would silently shrink every mole AND move the
  // dashboard's limits.
  field: { hudHeightPx: 120, insetPx: 40, gutterRatio: 0.12 },

  // Unchanged derivation: +/-30 mm tracker at 0.885 mm/px is ~34 px of
  // uncertainty; 96 px (~85 mm) is the floor. -> 16 x 8 maxima, as in blocks.
  grid: { minBlockPx: 96 },

  /**
   * The teams. The ARRAY is the source of truth for how many there are and what
   * colour each is; the NAME a player reads lives in STRINGS.teams, keyed by
   * `key`. Palette INDICES, not literals, so the pair cannot drift.
   *
   *   1 orange (luminance ~165, hue ~28 deg)
   *   5 violet (luminance ~125, hue ~250 deg)
   *
   * Separated in HUE (222 deg) and LUMINANCE (~40), which is what keeps them
   * apart at kiosk distance and under common colour-vision deficiencies. Teal
   * (7) lands within 1 luminance point of orange and blue (4) within 18 --
   * either would be a game where you cannot tell whose mole it is, which in
   * SHARED mode is the entire game. There is a test pinning the separation.
   *
   * palette[0] red is excluded: it is colors.danger. palette[2] yellow is
   * excluded: it IS colors.accent.
   *
   * A third team is this array plus one entry in STRINGS.teams; teamCount is
   * CONFIG.teams.length everywhere in src/.
   *
   * These are the DEFAULT look. The operator can rename and recolour each team
   * in the dashboard (SettingsStore.teamNames / teamColors, null = "use this");
   * every consumer reads the result of SettingsStore.resolveTeams() rather than
   * this array, so the override reaches the HUD, chips, wash and moles together.
   * The separation argument above is therefore about the SHIPPED pair only --
   * the dashboard warns when a chosen pair is too close.
   */
  teams: [
    { key: 'a', paletteIndex: 1 },
    { key: 'b', paletteIndex: 5 },
  ],

  modes: {
    split: {
      key: 'split',

      /**
       * What happens to a mole planted in the OTHER team's half.
       *
       *   'never-spawn'      DEFAULT, SHIPPED. No mole is ever planted outside
       *                      its own team's columns.
       *   'ignore'           it shakes (MoleView.playReject) and nothing else.
       *   'opponent-scores'  it scores for its own colour: you just helped them.
       *   'self-penalty'     the HALF'S OWNER loses points.selfPenalty, ONCE,
       *                      and the mole is then spent forever.
       *
       * Read exactly once, in Spawner.roleFor(); resolves into MoleModel.ROLE.
       * FieldModel.registerHit never learns it exists.
       *
       * SELF-PENALTY IS BOUNDED BY CONSTRUCTION, not by a cooldown, for the
       * reason play-controller.js spells out: the tracker throws false
       * positives from sleeves, hair and reflections and a player cannot tell
       * one from their own mis-aim. A TRAP charges once and is spent, so the
       * worst a round can lose to the hardware is one point per trap planted.
       */
      opponentBlockPolicy: 'never-spawn',

      // Fraction of a team's moles planted in the opponent's half. IGNORED
      // when the policy is 'never-spawn' -- there is a test pinning that it
      // produces zero cross-half moles at any share.
      opponentSpawnShare: 0.25,

      // An ODD column count cannot be halved. The middle column is given to
      // NOBODY and never spawns, so each team gets floor(cols/2) columns --
      // equal by construction. Handing the odd column to one team would be an
      // unfair field no operator would notice they had made.
      neutralColumnOnOdd: true,

      // Each team's half is a rounded dark PANEL tinted toward the team colour:
      // `panelMix` of the team colour over the page background, `panelGapPx`
      // of page between the two, corners `panelRadiusPx`. The tint is what
      // tells a player whose half is whose; there is no divider line.
      panelMix: 0.10,
      panelGapPx: 24,
      panelRadiusPx: 30,
    },

    // Nothing to tune. In SHARED a mole's COLOUR decides who scores regardless
    // of who touched it, because the lidar gives no per-finger team identity --
    // see the header of field-model.js. There is consequently NO "wrong colour"
    // concept in this mode and no tunable for one.
    shared: { key: 'shared' },
  },

  modeOrder: ['split', 'shared'],

  /**
   * Moles spawn in PAIRS -- one per team per event -- so the on-screen count
   * per team is equal at every instant by construction rather than by a
   * balancing heuristic. A pair is ATOMIC: if EITHER team has no legal cell the
   * whole event is skipped and retried at the next interval.
   */
  spawn: {
    maxAlivePerTeam: 4,

    // A cell may not be re-used for this long after its mole left. MUST be at
    // least anim.expire.durationMs or a fresh mole pops in on top of a fading
    // one and the two views fight over one cell. There is a test.
    vacatedCooldownMs: 420,

    // +/- this fraction, drawn once per SUCCESSFUL pair and applied to the NEXT
    // interval. A pure metronome is learnable in about fifteen seconds and the
    // game becomes a rhythm test.
    intervalJitterRatio: 0.18,

    // Gap between the clock starting and the first pair. Also a second belt on
    // the resting-hand case: the field is empty for the first quarter second.
    firstSpawnDelayMs: 250,
  },

  /**
   * The difficulty ramp. ON by default. Both curves interpolate linearly on the
   * round's own progress (elapsed / sessionSeconds), so a 30 s round and a 120 s
   * round each ramp over their whole length.
   *
   * Note what the ramp does NOT do: interval and lifetime shrink TOGETHER and by
   * similar factors, so the expected number of moles on screen stays at about
   * 2.4 per team throughout. The round gets FASTER, not more crowded --
   * crowding is what maxAlivePerTeam and the field size control, and mixing the
   * two into one knob is how a late round becomes unreadable.
   *
   * With enabled:false both values are pinned at `.start` for the whole round.
   */
  ramp: {
    enabled: true,
    intervalMs: { start: 1100, end: 600 },
    lifetimeMs: { start: 2600, end: 1500 },
  },

  /**
   * The three difficulty presets, and the shape of every one of them.
   *
   * The dashboard picks a LEVEL (SettingsStore.difficulty); the NUMBERS each
   * level means are here, because "how much faster is difícil" is a design
   * decision like every other number in this file, and config.js's rule has
   * not moved: the settings hold the CHOICE, this file holds the CONSEQUENCES.
   * The same division `mode` and `modes` already make.
   *
   *   normal     EMPTY ON PURPOSE. It is the game as argued for above, so
   *              writing its numbers here would be a second copy of them --
   *              and the first one to drift. Anything a level leaves out falls
   *              back to the value above it, which is the whole mechanism.
   *   facil      a little slower, moles stay a little longer, specials come
   *              round a little more often, the bad square is rarer and costs
   *              less. For a crowd that has not played before.
   *   dificil    quite a lot faster, and deliberately so: the wall is not the
   *              only place this runs, and on a phone or a tablet the hand
   *              travels centimetres instead of a metre and a half, so the
   *              tempo that is frantic at 1700 mm is comfortable at 150 mm.
   *
   * WHAT NO PRESET DOES is pile moles up. Each one moves interval and lifetime
   * BY THE SAME FACTOR, so the expected number on screen stays at the ~2.4 per
   * team the ramp block above argues for: a harder round is faster, never more
   * crowded. The dashboard's readout prints that figure for whatever is
   * selected, so a preset that broke the rule would be visible immediately.
   *
   * `custom` is a level with no entry here, and that is not an omission: its
   * numbers are the operator's, typed into the dashboard. See
   * SettingsStore.levelValues.
   */
  levels: {
    facil: {
      ramp: {
        intervalMs: { start: 1500, end: 1000 },
        lifetimeMs: { start: 3500, end: 2400 },
      },
      special: { everyNPairs: 5 },
      // The bad square stays a hazard, but a cheaper and rarer one: on an easy
      // round it is there to be noticed, not to decide the score.
      bad: { penalty: 1, intervalRatio: { min: 0.12, max: 0.22 } },
    },
    normal: {},
    dificil: {
      ramp: {
        intervalMs: { start: 700, end: 350 },
        lifetimeMs: { start: 1650, end: 840 },
      },
      special: { everyNPairs: 8 },
      bad: { penalty: 3, intervalRatio: { min: 0.05, max: 0.10 } },
    },
  },

  // Presentation order for the dashboard's picker, `custom` last because it is
  // the one that opens a form rather than choosing numbers.
  levelOrder: ['facil', 'normal', 'dificil', 'custom'],

  points: {
    normal: 1,
    // Worth three ordinary moles and lives about 62% as long. Worth reaching
    // for, not worth abandoning your half for.
    special: 3,
    // Costs exactly what an ordinary mole earns, so the two scores stay on one
    // scale -- the ruling CONFIG.modes.triad.badPenalty makes in blocksGame.
    selfPenalty: 1,
    // 'opponent-scores' awards the mole's own colour its ordinary value. Named
    // rather than reusing `normal` so the two can diverge without a hunt.
    opponentAward: 1,
  },

  /**
   * Specials are TEAM-COLOURED, never neutral and never gold.
   *
   * A neutral special would be a third colour on a field whose entire readable
   * content is "which of two colours is this", and in SHARED it would have no
   * owner at all. So a special is its team's colour made unmistakable by three
   * cues at once -- brighter, ringed, glyphed -- because any one alone fails for
   * someone: brightness fails at an angle, the ring fails at distance, the glyph
   * fails when a hand covers it.
   */
  special: {
    // Every Nth PAIR carries one. The recipient alternates, and a special pair
    // is only STARTED when there is time left for the partner -- see
    // Spawner.canStartSpecialPair. That guard is what makes the per-team
    // special count EXACTLY equal at the end of a round rather than off by one.
    everyNPairs: 6,
    lifetimeScale: 0.62,
    brighten: 0.22,
    ringWidthPx: 5,
    ringGapPx: 7,
    ringPulseMs: 900,
    glyph: 'star',
  },

  /**
   * The last stretch of a mole's life, when it starts to leave. Without a
   * telegraph, a mole that vanished a frame before a hand arrived is
   * indistinguishable from a missed detection -- the one confusion this
   * repository is organised around avoiding.
   */
  expiry: { warnFraction: 0.30, warnPulseMs: 260, warnDesaturate: 0.35 },

  /**
   * The lead bar: a full-width line between the HUD and the field showing the
   * score DIFFERENCE, not the score share.
   *
   * It starts split 50/50 and slides toward the leader by one `fullAtDiff`th of
   * half its length per point of lead, so 1-0 is a sliver in front and a lead of
   * `fullAtDiff` points paints the whole bar one colour. A SHARE would have
   * answered the wrong question: 1-0 is a 100% share and a 1 point lead.
   *
   * It lives in the gap GridGeometry.field() already leaves between the HUD and
   * the field (insetPx), so it moves no mole and no dashboard limit.
   */
  leadBar: { fullAtDiff: 10, heightPx: 8, markerWidthPx: 5 },

  /**
   * The bad square. SPLIT mode only, one at a time, every so often.
   *
   * Touching it costs the OWNER OF THE HALF it appeared in `penalty` points.
   * That is the same presumption the 'self-penalty' policy makes (the lidar
   * cannot say who touched it, so the half decides), which is why it does not
   * exist in SHARED: there is no half to blame.
   *
   * It is bounded by construction exactly like a TRAP, and for the same reason:
   * a touch removes it, so a jittery contact can charge it once and no more.
   * Whether it appears, its colour and its image are the operator's
   * (SettingsStore.badEnabled / badColor / badImage); how often, how long and
   * how much are design decisions and stay here.
   *
   * It uses its OWN random stream (BadSpawner) so that adding it did not move
   * a single draw in Spawner, whose seeded tests pin the draw order.
   */
  bad: {
    color: 0xd7354c,
    penalty: 2,
    lifetimeMs: 2200,
    // The gap between one bad square leaving and the next arriving, as a
    // FRACTION OF THE ROUND, drawn uniformly: 7-15% of the play time. A ratio
    // rather than seconds so a 30 s round and a 120 s round each get a
    // proportional number of them.
    intervalRatio: { min: 0.07, max: 0.15 },
    // Before the first one, the same idea: a tenth of the round, so nobody's
    // first touch of it can land on one.
    firstDelayRatio: 0.10,
    // Always drawn on top of the image: whatever the operator picks for a
    // colour or a picture, this is the cue that says "not this one".
    glyph: 'cross',
  },

  block: {
    cornerRadiusRatio: 0.17, logoFitRatio: 0.62,
    // The faint dark edge is off: the promo video's blocks are flat colour with
    // a glow (MoleView) rather than an outline. A bad square's BORDER is its
    // own colour at badBorderPx.
    edgeWidthPx: 3, edgeColor: 0x000000, edgeAlpha: 0,
    badBorderPx: 6,
    logoAlphaIdle: 0.30, logoAlphaLive: 0.95, logoAlphaCleared: 0.26,
    breatheAmplitude: 0.015, breathePeriodS: 2.6,
    attractBreatheMultiplier: 3, attractAlpha: 0.42,
  },

  anim: {
    // A mole arrives. Hittable from frame one -- the pop is presentation only.
    // 240 ms of un-hittable spawn would eat 16% of a late-round mole's life.
    spawn: { durationMs: 240, overshoot: 1.7, fromScale: 0.15 },

    // A mole times out. On a DIFFERENT AXIS from a hit, for the reason
    // anim.penalty gives about anim.reject: at two metres two similar
    // animations are one animation. A hit GROWS and turns a quarter; an expiry
    // SINKS and shrinks with no rotation at all.
    expire: { durationMs: 300, sinkPx: 22, toScale: 0, fadeFrom: 0.85 },

    hit:     { durationMs: 340, rotation: Math.PI / 2, scalePeak: 1.22, overshoot: 1.4 },
    reject:  { durationMs: 260, amplitudePx: 14, cycles: 3, flashPeak: 0.45, cooldownMs: 180 },
    penalty: { durationMs: 340, dropPx: 16, squashPeak: 0.10, flashPeak: 0.55 },

    // End-of-round: every surviving mole leaves left to right over a FIXED
    // span regardless of column count -- see stagger.js.
    sweep: { spanMs: 420 },

    chipPop: { durationMs: 420, scalePeak: 1.22 },
    leadBar: { followMs: 260 },
  },

  countdown: {
    durationMs: 3000, goHoldMs: 620, popMs: 260, popScale: 1.35,
    // The dark disc the digit sits in, and the ring around it that fills
    // clockwise over the whole countdown.
    discRadiusPx: 170, ringWidthPx: 12,
  },

  text: { outlineRatio: 0.08 },

  /**
   * The type, from the promo video. Outfit for anything big (the scores, the
   * digits, the headlines) and DM Sans for the small spaced capitals (team
   * names, pills, captions). Both are in ../fonts/ so the wall needs no network.
   *
   * Headline text is WHITE with one or two solid offset copies behind it in the
   * team colours -- the video's "3D" look -- rather than a blurred drop shadow.
   */
  typeStyle: {
    stackDx: 4, stackDy: 4,
    // Shadow offset on the results screen, where it is dark rather than coloured.
    darkShadow: 0x061525,
  },

  /**
   * What happens when a block is touched, copied from the video.
   *
   * The block SHRINKS away in `shrinkMs` while a ring leaves it: the ring
   * starts at about half the block's width and ends at about 1.9 times it
   * (`ringFrom` / `ringTo`, as a multiple of the block's side), fading, with
   * `dots` specks riding it outward and a "+1" / "-2" label at its top that
   * floats up. A bad block adds a short horizontal screen shake.
   */
  hitFx: {
    shrinkMs: 150,
    ringMs: 460,
    ringFrom: 0.5,
    ringTo: 0.95,
    ringWidthPx: 3,
    dots: 9,
    dotMinPx: 3, dotMaxPx: 6, dotTravelRatio: 0.18,
    labelSizePx: 46, labelRisePx: 26, labelPopScale: 1.3,
    // The bad-block ring, label and specks are this, not white.
    badRing: 0xd7354c,
  },

  shake: { amplitudePx: 12, durationMs: 280, cycles: 4 },

  /**
   * The clock in the HUD is a ring with the seconds inside it: a track, and a
   * white arc that shortens clockwise as time runs out. It and its digits turn
   * red for the last `redAtSeconds`.
   */
  hud: { redAtSeconds: 10, ringRadiusPx: 44, ringWidthPx: 7 },

  /** The tilted "¡TIEMPO!" card that lands when the clock reaches zero. */
  timeUpCard: { tiltDeg: -5, popMs: 360, wPx: 880, hPx: 230, textPx: 150 },

  /**
   * The winner-screen confetti. The first cut of it was a thin stream along one
   * edge of the winner's panel; this fills the SCREEN: a burst from the top
   * corners that fans out over the whole width, then a rain that keeps falling
   * for `rainMs`. Pieces are rectangles, squares, discs and slivers, mostly
   * white and navy like the video's, with a little of the winner's colour and
   * the accent.
   */
  confetti: {
    burst: 120, rainPerSecond: 90, rainMs: 5500, maxPieces: 420,
    sizePx: [12, 34], fallPxPerS: [240, 520], driftPxPerS: [-90, 90],
    // A burst piece leaves at this speed (up and outward) and relaxes toward its
    // own fall speed at `settlePerS` -- the fan-out, then the drift down.
    burstSpeedPxPerS: [700, 1500], settlePerS: 2.2,
    spinRadPerS: [-7, 7],
  },

  timers: {
    timeUpHoldMs: 1800, winnerHoldMs: 20000,
    globalIdleMs: 120000, attractPulseMs: 1400,
  },

  loop: { maxFrameMs: 250 },

  /**
   * Sound (audio.js): everything is synthesised with Web Audio, no files.
   *
   * The OPERATOR's side of it -- music on/off, effects on/off, the two volumes --
   * is in SettingsStore (musicOn, sfxOn, musicVolume, sfxVolume). The key names
   * here are different on purpose: no key name may exist in both trees (there is
   * a test), for the reason this file's header gives. `shippedPct` is what a
   * volume the operator never touched means, and the dashboard shows it as the
   * placeholder.
   *
   *   mixMusic / mixSfx   bus gain at 100% volume. The music sits well under the
   *                       effects so a hit is always heard over it.
   *   bpm                 the 'play' tune's tempo at the start and the end of a
   *                       round (it follows the round's progress, like the
   *                       difficulty ramp), and the calmer attract tempo.
   *   streakGapMs         a team's hit pluck climbs a scale while hits come
   *                       within this of each other, and starts over after a gap.
   *   expireGain          the faint blip when a mole leaves uncollected; 0 = none.
   */
  audio: {
    mixMusic: 0.22,
    mixSfx: 0.9,
    shippedPct: { music: 50, sfx: 80 },
    bpm: { start: 142, end: 172, attract: 124 },
    streakGapMs: 1400,
    expireGain: 0.05,
  },

  input: {
    mouseRequiresButton: false, interpolateSweeps: true,
    sweepStepRatio: 0.5, sweepMaxPx: 900,
  },

  pointer: {
    showIndicators: true, radiusPx: 42, coreRadiusPx: 5,
    ringWidthPx: 3.5, fillAlpha: 0.18,
  },

  // Entries 1 (orange) and 5 (violet) are the promo video's colours, sampled
  // from its frames: they are what the teams ship as.
  palette: [0xd7354c, 0xe6842f, 0xf5cf47, 0x5ec88a, 0x4fa8d8, 0x864dc5, 0xe268b0, 0x4ecdc4],

  // From the promo video ("Atrapa y gana - Demo.mp4"): a near-black navy page,
  // and the same red it uses for the bad blocks, the -2 and the last seconds.
  colors: {
    background: 0x061525, hudPanel: 0x061525, cellEmpty: 0x2b3444,
    moleCleared: 0x1b2331, text: 0xffffff, textDim: 0x93a0b4,
    accent: 0xf5cf47, good: 0x5ec88a, panel: 0x0d1420,
    // The panel a SHARED field sits on: one dark rounded rectangle, because
    // there is no team to tint it toward.
    fieldPanel: 0x0e1d2e,
    // The disc behind the countdown digit, and the blue-grey the loser's
    // outlined score is drawn in.
    disc: 0x0b1d33, hollow: 0x4a6a96,
    // What a bad square is filled with; its BORDER is the operator's colour.
    badFill: 0x141921,
    danger: 0xd7354c, spentMix: 0.78,
  },
};

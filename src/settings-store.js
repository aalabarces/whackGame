/**
 * Operator-editable settings: the schema, its limits, and how it persists.
 *
 * Shared verbatim by the game and by dashboard/, which is the point -- the
 * defaults, the limits, the clamping and the validation exist in exactly one
 * place. The dashboard's number inputs get their min/max attributes from
 * limits() at render time rather than having them typed into the HTML, because
 * the moment a limit exists in two places the second one drifts.
 *
 * The validate/normalize split is the crux of the design:
 *
 *   validate()   STRICT, no clamping. The dashboard's policy. An operator who
 *                typed 900 must be TOLD, not silently handed 16 -- silent
 *                clamping in an admin tool is how a wall gets configured wrong
 *                and nobody ever finds out.
 *   normalize()  CLAMPS, never fails. The game's policy. It has to boot from
 *                whatever is in storage, including something hand-edited in
 *                devtools at 2am. It cannot pop a dialog and it cannot refuse
 *                to start.
 *
 * Same limits, same file, two policies, two methods.
 *
 * ------------------------------------------------------------------------
 * WHY THIS SCHEMA IS STILL SHORT, AND WHAT IS ON THE OPERATOR'S SIDE OF IT
 *
 * Mode, field size, round length -- the LOOK of the event: the logo, the two
 * teams' names and colours, the background (colour, image, image opacity), and
 * the bad square's on/off, colour and image -- and, since the dashboard grew a
 * Textos section, every WORD the game says to a player (`texts`, resolved by
 * resolveTexts). Those are branding, not balance: nobody can break the game by
 * choosing them (the dashboard warns when two team colours are too close to
 * tell apart, which is the one way a look could).
 *
 * And, since an operator running an event asked for them, TEN NUMBERS THAT
 * CHANGE HOW IT PLAYS: both ramps (how often a pair appears and how long a mole
 * lives, at each end), the special cadence, what an ordinary and a special mole
 * are worth, and the bad square's cost and cadence. That is a deliberate hole
 * in the boundary below, not an accident, and it is kept to the smallest shape
 * that answers the request.
 *
 * Everything else that changes how the game PLAYS -- the alive cap, the spawn
 * jitter, the cell cooldown, the special's shortened life, the split policy,
 * the cross-half share -- is a DESIGN decision whose value was
 * argued in a comment in config.js. Moving one of them into a dashboard would
 * make that argument advisory: the reasoning would still be in the file and the
 * number would come from somewhere else. config.js's rule applies unchanged --
 * if a number appears in both files, one of them is wrong and you will not know
 * which -- and there are tests enforcing the boundary mechanically, because it
 * is the one that erodes fastest.
 *
 * THE TEN DID NOT BREAK THAT RULE, and the mechanism is the point: each one
 * defaults to `null` and resolvePlay() READS config.js for the fallback, so
 * there is still exactly one copy of every number and exactly one place its
 * value is argued. A wall nobody tuned plays precisely what config.js says,
 * including after config.js changes.
 *
 * That rule is why every look field defaults to `null`, meaning "use the
 * shipped value from CONFIG / STRINGS": a literal colour here would be a second
 * copy of one in config.js. It also means no KEY NAME may appear in both files,
 * so these are teamNames / teamColors / backgroundColor / badColor rather than
 * the shorter names CONFIG already uses (teams, colors, background, spawn).
 * ------------------------------------------------------------------------
 */
class SettingsStore {
  static get STORAGE_KEY() { return 'whackgame.settings'; }

  static get SCHEMA_VERSION() { return 1; }

  static get DEFAULTS() {
    return {
      version: 1,
      // Which ruleset. The KEY only -- every tunable that belongs to a mode
      // lives in CONFIG.modes, so this file holds the choice and that one holds
      // the consequences. There is deliberately no CONFIG.defaultMode to
      // disagree with this line.
      mode: 'split',
      // cols/rows, not width/height. The requirement says "width and height in
      // squares" and the dashboard LABELS say exactly that -- but this repo
      // already carries width_mm, width_px and logicalWidthPx, so the first
      // person to read `grid.width` in code would reasonably ask "pixels?".
      // Name the field for what it counts; label the input for what the
      // operator thinks.
      //
      // 8 x 4, not blocksGame's 8 x 5: an EVEN column count is what makes a
      // split field fair without a neutral stripe, and four rows keeps each
      // team's 16 cells reachable by one person standing in front of them.
      cols: 8,
      rows: 4,
      sessionSeconds: 60,
      // Which IndexedDB key holds the logo blob. One key today; named rather
      // than hard-coded so per-mode logos are a settings change later.
      logoKey: 'logo',
      // A CACHE of what LogoStore holds, so the dashboard can render
      // "acme.png, 34.2 KB, 512x512" on first paint without an async round
      // trip, and the game can skip opening IndexedDB at all when it is false.
      // LogoStore is the truth: present=true with an empty store MUST fall
      // through to the placeholder, never throw.
      logo: SettingsStore.EMPTY_ASSET,

      // ---- the look. null = "use CONFIG's / STRINGS' shipped value". ----
      // One slot per team, in CONFIG.teams order. Two entries here because the
      // shipped game has two teams; normalize() resizes to CONFIG.teams.length.
      teamNames: [null, null],
      teamColors: [null, null],
      backgroundColor: null,
      // Opacity of the background IMAGE over the background colour. Moot while
      // no image is set.
      backgroundAlpha: 0.5,
      backgroundImage: SettingsStore.EMPTY_ASSET,
      // The panel the blocks sit on, drawn OVER the background (colour and
      // picture). null = the shipped panel. Alpha 1 is the shipped look: opaque.
      fieldColor: null,
      fieldAlpha: 1,
      // The bad square is SPLIT-only and the game ignores this in SHARED.
      badEnabled: true,
      badColor: null,
      badImage: SettingsStore.EMPTY_ASSET,

      /**
       * ---- how it PLAYS ----
       *
       * The LEVEL first, because it decides whether the ten numbers below are
       * read at all: 'facil', 'normal' and 'dificil' take their numbers from
       * CONFIG.levels, and only 'custom' reads what the operator typed. The
       * key only, like `mode` -- the consequences of a level live in config.js
       * next to the ramp they modify.
       */
      difficulty: 'normal',

      /**
       * ---- the custom numbers. null = "use the number config.js argues
       * for". Read ONLY when difficulty is 'custom'. ----
       *
       * Asked for, and the exception to the boundary the header above draws, so
       * it is worth being exact about what changed and what did not.
       *
       * These ten numbers are now the operator's: BOTH RAMPS -- how often a
       * pair appears and how long a mole lives, at each end -- how often a
       * special comes round, what an ordinary and a special mole are worth,
       * what the bad square costs, and how far apart bad squares are.
       * Everything else that decides how the game plays -- the alive cap, the
       * jitter, the cooldown, the special's shortened life, the split policy,
       * the cross-half share -- is still a design decision living in config.js
       * with the argument for its value next to it.
       *
       * The two ramps were shipped MOVING TOGETHER on purpose (config.js's
       * ramp block: interval and lifetime shrink by similar factors, so a round
       * gets faster rather than more crowded). Handing over both halves means
       * they can now be pulled apart, so the dashboard states the consequence
       * in the units that matter -- expected moles on screen per team, against
       * the alive cap -- rather than leaving an operator to discover it at the
       * wall.
       *
       * null, like every look field, and for the same reason with more force:
       * a literal 1100 here would be a second copy of the number config.js
       * reasons about, and the first one to change would be the one nobody
       * edited. SettingsStore.resolvePlay() is where the two meet, and the
       * dashboard shows the shipped number as a PLACEHOLDER so an operator can
       * always see what they are departing from.
       */
      spawnStartMs: null,
      spawnEndMs: null,
      lifetimeStartMs: null,
      lifetimeEndMs: null,
      specialEveryNPairs: null,
      pointsNormal: null,
      pointsSpecial: null,
      badPenalty: null,
      badEveryMinPct: null,
      badEveryMaxPct: null,

      /**
       * What the game SAYS, keyed by SettingsStore.TEXT_FIELDS[].key.
       *
       * EMPTY by default, and that is the whole design: a key that is absent
       * (or blank) means "use the word strings.js ships", so the default
       * settings carry no copy of a single shipped phrase. The alternative --
       * seeding this with the 24 shipped strings -- would put every one of them
       * in two files, which is the mistake config.js's header is about, and it
       * would freeze the wording of every kiosk configured before a typo was
       * fixed.
       */
      texts: {},

      /**
       * ---- sound (audio.js). ----
       *
       * Two switches and two volumes, 0..100. The volumes are null = "use the
       * level config.js ships" (CONFIG.audio.shippedPct), like every other
       * number the operator can leave alone; the switches are plain booleans, like
       * badEnabled. The names differ from CONFIG.audio's on purpose: no key name
       * may appear in both trees.
       */
      musicOn: true,
      sfxOn: true,
      musicVolume: null,
      sfxVolume: null,
    };
  }

  /**
   * The two volume boxes: {key, shipped}, 0..100. Takes `cfg` because `shipped`
   * IS CONFIG.audio.shippedPct -- read, never copied.
   */
  static audioFields(cfg) {
    return [
      { key: 'musicVolume', range: [0, 100], shipped: cfg.audio.shippedPct.music },
      { key: 'sfxVolume', range: [0, 100], shipped: cfg.audio.shippedPct.sfx },
    ];
  }

  /**
   * What the sound should do this round: {music, sfx, musicVolume, sfxVolume},
   * the volumes 0..1. Tolerant of anything: it has to boot from whatever is in
   * storage, like resolvePlay.
   */
  static resolveAudio(settings, cfg) {
    const s = settings || {};
    const vol = f => {
      const raw = s[f.key];
      const n = Math.round(Number(raw));
      const pct = raw === null || raw === undefined || raw === '' || !Number.isFinite(n)
        ? f.shipped : Math.min(f.range[1], Math.max(f.range[0], n));
      return pct / 100;
    };
    const fields = SettingsStore.audioFields(cfg);
    return {
      music: s.musicOn === undefined ? SettingsStore.DEFAULTS.musicOn : !!s.musicOn,
      sfx: s.sfxOn === undefined ? SettingsStore.DEFAULTS.sfxOn : !!s.sfxOn,
      musicVolume: vol(fields[0]),
      sfxVolume: vol(fields[1]),
    };
  }

  /**
   * Every word a PLAYER reads, as an editable field: {key, group, max, shipped}.
   *
   * This is the list the dashboard builds its Textos section from and the list
   * resolveTexts() resolves; adding a line here is the whole of adding an
   * editable string. `group` is a dashboard heading (STRINGS.dashboard.texts),
   * `max` is the limit the wall's layout can take at the size that string is
   * drawn, and `shipped` is where the word comes from when nobody typed one.
   *
   * What is NOT here: the dashboard's own chrome, the validation messages, the
   * mode labels and blurbs. Those are read by an OPERATOR inside this tool, and
   * an operator who can rewrite the error messages that explain their own
   * mistakes has been handed a foot-gun, not a feature. They stay in strings.js
   * where a translator can review them.
   *
   * Counted things come in PAIRS (secondOne/secondMany, hitOne/hitMany): the
   * two words are the operator's, the rule that chooses between them is not.
   */
  static get TEXT_FIELDS() {
    const S = STRINGS;
    return [
      { key: 'title', group: 'attract', max: 28, shipped: S.title },
      { key: 'eyebrow', group: 'attract', max: 40, shipped: S.attract.eyebrow },
      // Written as a line and split on spaces, because the attract screen sets
      // each WORD separately (one is outlined, two take the team colours) and
      // asking an operator to fill one box per word would be a cruel form.
      { key: 'headlineTop', group: 'attract', max: 32,
        shipped: S.attract.headline[0].join(' ') },
      { key: 'headlineBottom', group: 'attract', max: 32,
        shipped: S.attract.headline[1].join(' ') },
      { key: 'secondOne', group: 'attract', max: 14, shipped: S.attract.pillSecond[0] },
      { key: 'secondMany', group: 'attract', max: 14, shipped: S.attract.pillSecond[1] },
      { key: 'teamOne', group: 'attract', max: 14, shipped: S.attract.pillTeam[0] },
      { key: 'teamMany', group: 'attract', max: 14, shipped: S.attract.pillTeam[1] },
      { key: 'pillTraps', group: 'attract', max: 32, shipped: S.attract.pillTraps },
      { key: 'prompt', group: 'attract', max: 16, shipped: S.attract.prompt },
      { key: 'captionTeam', group: 'attract', max: 14, shipped: S.caption.team },

      { key: 'ready', group: 'countdown', max: 16, shipped: S.countdown.ready },
      { key: 'go', group: 'countdown', max: 10, shipped: S.countdown.go },

      { key: 'timeUp', group: 'result', max: 14, shipped: S.timeUp },
      { key: 'winnerPill', group: 'result', max: 14, shipped: S.winner.pill },
      { key: 'winnerTie', group: 'result', max: 14, shipped: S.winner.tie },
      { key: 'winnerPoints', group: 'result', max: 14, shipped: S.winner.points },
      { key: 'winnerAgain', group: 'result', max: 20, shipped: S.winner.again },
      { key: 'hitOne', group: 'result', max: 16, shipped: S.units.hit[0] },
      { key: 'hitMany', group: 'result', max: 16, shipped: S.units.hit[1] },
      { key: 'specialOne', group: 'result', max: 16, shipped: S.units.special[0] },
      { key: 'specialMany', group: 'result', max: 16, shipped: S.units.special[1] },
      { key: 'badOne', group: 'result', max: 16, shipped: S.units.bad[0] },
      { key: 'badMany', group: 'result', max: 16, shipped: S.units.bad[1] },
      { key: 'against', group: 'result', max: 20, shipped: S.units.against },

      // Diagnostics, and editable like the rest: they are drawn on the wall in
      // front of the public, so an operator who wants them in their own words
      // -- or blanked down to something discreet -- is asking for a reasonable
      // thing. The CONDITIONS that show them are not editable.
      { key: 'noticeNoLogo', group: 'notices', max: 60, shipped: S.notices.noLogo },
      { key: 'noticeNoStorage', group: 'notices', max: 60, shipped: S.notices.noStorage },
    ];
  }

  /**
   * The tunable numbers, as editable fields: {key, group, range, shipped}.
   *
   * Takes `cfg` because every `shipped` IS the number from config.js -- read,
   * never copied -- so changing a default there moves the placeholder in the
   * dashboard and the value of every wall that never overrode it, together.
   *
   * `range` is a usability bound, not a correctness one: nothing here can
   * make the game throw, and the dashboard's readout is what warns that a legal
   * number is a bad idea (a 250 ms interval is allowed, and the readout says
   * the field will be permanently full).
   */
  static playFields(cfg) {
    const pct = v => Math.round(v * 100);
    return [
      // How often a PAIR appears, at each end of the ramp. Two boxes rather
      // than one "speed", because the ramp between them is the game's shape --
      // collapsing it to one number would quietly delete it.
      { key: 'spawnStartMs', group: 'rhythm', range: [250, 5000],
        shipped: cfg.ramp.intervalMs.start },
      { key: 'spawnEndMs', group: 'rhythm', range: [250, 5000],
        shipped: cfg.ramp.intervalMs.end },
      // How long a mole lives, at each end of the same ramp. The floor is well
      // above the spawn animation (240 ms) and the expiry telegraph, so even
      // the shortest legal life is a mole somebody can see arrive, react to
      // and watch leave.
      { key: 'lifetimeStartMs', group: 'rhythm', range: [600, 12000],
        shipped: cfg.ramp.lifetimeMs.start },
      { key: 'lifetimeEndMs', group: 'rhythm', range: [600, 12000],
        shipped: cfg.ramp.lifetimeMs.end },
      // 0 is "never", which Spawner.specialDue already means by everyN <= 0.
      { key: 'specialEveryNPairs', group: 'rhythm', range: [0, 40],
        shipped: cfg.special.everyNPairs },

      { key: 'pointsNormal', group: 'points', range: [0, 20],
        shipped: cfg.points.normal },
      { key: 'pointsSpecial', group: 'points', range: [0, 50],
        shipped: cfg.points.special },
      { key: 'badPenalty', group: 'points', range: [0, 20],
        shipped: cfg.bad.penalty },

      // A FRACTION OF THE ROUND, shown as a percentage: the gap has to scale
      // with the round length or a 30 s round gets one square and a 120 s round
      // gets sixteen. Two numbers because the gap is drawn uniformly between
      // them; equal values make it a metronome.
      { key: 'badEveryMinPct', group: 'bad', range: [1, 90],
        shipped: pct(cfg.bad.intervalRatio.min) },
      { key: 'badEveryMaxPct', group: 'bad', range: [1, 90],
        shipped: pct(cfg.bad.intervalRatio.max) },
    ];
  }

  /** The level whose numbers are the operator's rather than config.js's. */
  static get CUSTOM_LEVEL() { return 'custom'; }

  static isLevel(cfg, value) {
    return typeof value === 'string' && cfg.levelOrder.indexOf(value) !== -1;
  }

  /**
   * The levels, in presentation order, as {key, label} pairs.
   *
   * The dashboard builds its picker from this, for the same reason
   * modeOptions() exists: an option list that is typed into the HTML is an
   * option list that drifts from the one the game resolves.
   */
  static levelOptions(cfg) {
    return cfg.levelOrder.map(k => ({
      key: k,
      label: (STRINGS.levels[k] && STRINGS.levels[k].label) || k,
    }));
  }

  /**
   * What one LEVEL means, as a flat map keyed like the dashboard's boxes.
   *
   * The presets in CONFIG.levels are cfg-SHAPED (ramp.intervalMs.start, and so
   * on) rather than keyed like these fields, and that is not an accident: no
   * key name may exist in both config.js and this schema -- see the header --
   * so the translation between the two shapes has to live somewhere, and this
   * is it. Anything a preset leaves out falls through to config.js's own
   * value, which is what makes `normal: {}` the whole of "the game as argued
   * for" rather than a second copy of nine numbers.
   *
   * Preset values are NOT clamped to playFields' ranges: those are a usability
   * bound on what an operator may type, and config.js is reviewed code.
   */
  static levelValues(level, cfg) {
    const p = (cfg.levels && cfg.levels[level]) || {};
    const ramp = p.ramp || {};
    const interval = ramp.intervalMs || {};
    const life = ramp.lifetimeMs || {};
    const special = p.special || {};
    const points = p.points || {};
    const bad = p.bad || {};
    const gap = bad.intervalRatio || {};
    const or = (value, fallback) => (value === undefined ? fallback : value);
    return {
      spawnStartMs: or(interval.start, cfg.ramp.intervalMs.start),
      spawnEndMs: or(interval.end, cfg.ramp.intervalMs.end),
      lifetimeStartMs: or(life.start, cfg.ramp.lifetimeMs.start),
      lifetimeEndMs: or(life.end, cfg.ramp.lifetimeMs.end),
      specialEveryNPairs: or(special.everyNPairs, cfg.special.everyNPairs),
      pointsNormal: or(points.normal, cfg.points.normal),
      pointsSpecial: or(points.special, cfg.points.special),
      badPenalty: or(bad.penalty, cfg.bad.penalty),
      badEveryMinPct: or(gap.min, cfg.bad.intervalRatio.min) * 100,
      badEveryMaxPct: or(gap.max, cfg.bad.intervalRatio.max) * 100,
    };
  }

  /**
   * The cfg THIS ROUND RUNS ON: config.js with the operator's numbers over it.
   *
   * A cfg-shaped object rather than a bag of numbers, which is the whole
   * reason the schedulers did not change: Spawner and BadSpawner already take
   * a cfg per round (reset(rng, settings, cfg)), so handing them this one means
   * not a single scheduling rule had to learn that settings exist. Everything
   * they read that is not one of the eight overridable numbers comes through
   * untouched, by reference.
   *
   * CONFIG ITSELF IS NEVER MUTATED. The overlay is built fresh per round, so
   * two walls, the attract preview and the round can never disagree about which
   * copy is live -- there is only ever the one config.js and one derived cfg
   * that PlayController holds for the round it built.
   *
   * With nothing set it must deep-equal cfg. There is a test.
   */
  static resolvePlay(settings, cfg) {
    const s = settings || {};
    const level = SettingsStore.isLevel(cfg, s.difficulty)
      ? s.difficulty : SettingsStore.DEFAULTS.difficulty;
    const fields = SettingsStore.playFields(cfg);
    // One overlay, two sources: a preset's numbers, or the operator's boxes.
    // Which one is the ONLY thing the level decides -- below this line the two
    // are indistinguishable, so a preset cannot reach somewhere a custom
    // number does not, or the other way round.
    const preset = level === SettingsStore.CUSTOM_LEVEL
      ? null : SettingsStore.levelValues(level, cfg);
    const pick = key => {
      if (preset) return preset[key];
      const f = fields.filter(x => x.key === key)[0];
      const raw = s[key];
      const n = Math.round(Number(raw));
      if (raw === null || raw === undefined || raw === '' || !Number.isFinite(n)) {
        return f.shipped;
      }
      return Math.min(f.range[1], Math.max(f.range[0], n));
    };
    // Drawn uniformly between the two, so they have to be the right way round.
    // Sorting rather than refusing: resolvePlay has to boot a round from
    // whatever is stored, exactly like normalize().
    const lo = pick('badEveryMinPct');
    const hi = pick('badEveryMaxPct');
    return Object.assign({}, cfg, {
      ramp: Object.assign({}, cfg.ramp, {
        intervalMs: { start: pick('spawnStartMs'), end: pick('spawnEndMs') },
        lifetimeMs: { start: pick('lifetimeStartMs'), end: pick('lifetimeEndMs') },
      }),
      special: Object.assign({}, cfg.special, {
        everyNPairs: pick('specialEveryNPairs'),
      }),
      points: Object.assign({}, cfg.points, {
        normal: pick('pointsNormal'),
        special: pick('pointsSpecial'),
        // opponentAward is NOT tied to pointsNormal: it only exists under the
        // 'opponent-scores' policy, which the game does not ship, and inventing
        // a relationship between two numbers because they are both points is
        // how a setting acquires a side effect nobody expects.
      }),
      bad: Object.assign({}, cfg.bad, {
        penalty: pick('badPenalty'),
        intervalRatio: { min: Math.min(lo, hi) / 100, max: Math.max(lo, hi) / 100 },
      }),
    });
  }

  /** The groups, in presentation order, as they first appear in TEXT_FIELDS. */
  static textGroups() {
    const seen = [];
    SettingsStore.TEXT_FIELDS.forEach(f => {
      if (seen.indexOf(f.group) === -1) seen.push(f.group);
    });
    return seen;
  }

  /**
   * The metadata mirror of one stored image. The Blob itself lives in
   * IndexedDB under a key (see LogoStore); this is what the dashboard prints on
   * first paint and what the game checks before bothering to open the database.
   */
  static get EMPTY_ASSET() {
    return {
      present: false,
      name: '',
      type: '',
      bytes: 0,
      width: 0,
      height: 0,
      updatedAt: null,
    };
  }

  /** IndexedDB keys for the two images that are not the logo. */
  static get BACKGROUND_KEY() { return 'background'; }

  static get BAD_KEY() { return 'badsquare'; }

  static get MAX_NAME_LENGTH() { return 16; }

  /**
   * '#rrggbb' -> 0xrrggbb, or null for anything else.
   *
   * Strictly six digits. <input type=color> only ever produces that form, and
   * accepting '#fff' here would mean two spellings of one colour in storage.
   */
  static parseHex(text) {
    if (typeof text !== 'string') return null;
    const m = /^#([0-9a-fA-F]{6})$/.exec(text.trim());
    return m ? parseInt(m[1], 16) : null;
  }

  /** 0xrrggbb -> '#rrggbb'. The inverse of parseHex, lowercase. */
  static toHex(n) {
    return '#' + (Math.max(0, Math.min(0xffffff, n | 0))).toString(16).padStart(6, '0');
  }

  /**
   * 'LOS ROJOS' -> 'Los Rojos'. The HUD sets team names in capitals; the corner
   * captions and the results screen, like the promo video, set them in title
   * case. Resolved names are always upper case, so this only has to undo that.
   */
  static titleCase(name) {
    return String(name).toLowerCase().replace(/(^|[\s-])(\S)/g, (m, sep, ch) => sep + ch.toUpperCase());
  }

  /**
   * How far apart two colours read, as {luminance, hue}: Rec.601 luminance
   * (0..255) and the short way round the hue wheel (0..180 degrees).
   *
   * The two measures config.js pins for the SHIPPED team pair (35 and 90), here
   * so the dashboard can apply the same ruler to whatever pair the operator
   * picks. Luminance is what survives a monochrome wall or a colour-vision
   * deficiency; hue is what separates two colours of similar brightness.
   */
  static colorSeparation(a, b) {
    const lum = c => 0.299 * ((c >> 16) & 0xff) + 0.587 * ((c >> 8) & 0xff) + 0.114 * (c & 0xff);
    const hueOf = c => {
      const r = ((c >> 16) & 0xff) / 255, g = ((c >> 8) & 0xff) / 255, bl = (c & 0xff) / 255;
      const max = Math.max(r, g, bl), min = Math.min(r, g, bl), d = max - min;
      if (d === 0) return 0;
      let h;
      if (max === r) h = ((g - bl) / d) % 6;
      else if (max === g) h = (bl - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      return h < 0 ? h + 360 : h;
    };
    const dh = Math.abs(hueOf(a) - hueOf(b)) % 360;
    return {
      luminance: Math.abs(lum(a) - lum(b)),
      hue: dh > 180 ? 360 - dh : dh,
    };
  }

  /**
   * Would a player at kiosk distance mix these two colours up?
   *
   * Only when BOTH measures are weak: two colours of the same brightness are
   * still easy to tell apart if the hues are far apart, and the reverse. This
   * is a WARNING for the dashboard, never an error -- the operator may know
   * their wall -- which is why it is not part of validate().
   */
  static colorsConfusable(a, b) {
    const sep = SettingsStore.colorSeparation(a, b);
    return sep.luminance < 35 && sep.hue < 90;
  }

  // --------------------------------------------------- resolved look ----

  /**
   * The teams as they will be DRAWN: [{key, name, color}], colour as 0xrrggbb.
   *
   * The one function every consumer (HUD, chips, winner screen, half wash,
   * moles) calls, so an override cannot reach some of them and not others. A
   * null or unusable entry falls back to CONFIG / STRINGS, so settings written
   * before this existed resolve to exactly the look the game shipped with.
   * Names are upper-cased: every name in this game is, and the HUD and the
   * winner screen are laid out for it.
   */
  static resolveTeams(settings, cfg) {
    const s = settings || {};
    return cfg.teams.map((team, i) => {
      const typed = Array.isArray(s.teamNames) && typeof s.teamNames[i] === 'string'
        ? s.teamNames[i].trim() : '';
      const color = Array.isArray(s.teamColors) ? SettingsStore.parseHex(s.teamColors[i]) : null;
      return {
        key: team.key,
        name: (typed ? typed.slice(0, SettingsStore.MAX_NAME_LENGTH).toUpperCase() : '') ||
              STRINGS.teams[team.key] || team.key.toUpperCase(),
        color: color === null ? cfg.palette[team.paletteIndex] : color,
      };
    });
  }

  /** @returns {color, alpha, image} with colour as 0xrrggbb. */
  static resolveBackground(settings, cfg) {
    const s = settings || {};
    const color = SettingsStore.parseHex(s.backgroundColor);
    const alpha = Number(s.backgroundAlpha);
    return {
      color: color === null ? cfg.colors.background : color,
      alpha: Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha))
                                    : SettingsStore.DEFAULTS.backgroundAlpha,
      image: s.backgroundImage || SettingsStore.EMPTY_ASSET,
    };
  }

  /**
   * The panel the blocks sit on: @returns {color, alpha, custom}, colour as
   * 0xrrggbb. `custom` is whether the operator picked a colour; FieldView uses
   * it to keep the shipped look (team-tinted halves in SPLIT) when they did not.
   */
  static resolveField(settings, cfg) {
    const s = settings || {};
    const color = SettingsStore.parseHex(s.fieldColor);
    const alpha = Number(s.fieldAlpha);
    return {
      color: color === null ? cfg.colors.fieldPanel : color,
      custom: color !== null,
      alpha: s.fieldAlpha !== undefined && s.fieldAlpha !== null && Number.isFinite(alpha)
        ? Math.min(1, Math.max(0, alpha)) : SettingsStore.DEFAULTS.fieldAlpha,
    };
  }

  /**
   * @returns {enabled, color, image}
   *
   * `enabled` here is only the operator's switch. Whether a bad square can
   * appear at all also depends on the mode (SPLIT only) -- BadSpawner decides.
   */
  static resolveBad(settings, cfg) {
    const s = settings || {};
    const color = SettingsStore.parseHex(s.badColor);
    return {
      enabled: s.badEnabled === undefined ? SettingsStore.DEFAULTS.badEnabled : !!s.badEnabled,
      color: color === null ? cfg.bad.color : color,
      image: s.badImage || SettingsStore.EMPTY_ASSET,
    };
  }

  /**
   * Every word the game will SAY this round, shaped the way the views read it.
   *
   * The counterpart of resolveTeams, and the one function that applies an
   * operator's wording, so a rewritten word cannot reach one screen and not
   * another. A blank or missing entry falls back to strings.js, which means
   * settings written before this existed -- and a wall nobody has typed on --
   * resolve to exactly the text the game shipped with.
   *
   * The AGREEMENT RULES live here and are not editable. An operator supplies
   * the singular and the plural; choosing between them on the count, and the
   * minus sign in front of a penalty, are the game's job. Giving those away
   * would mean an operator could produce "1 aciertos" from the dashboard and
   * have no way to see why.
   *
   * Returned fresh each call, and the result is a snapshot: re-resolve after
   * the settings change (Game.goAttract does, once per idle screen).
   */
  static resolveTexts(settings) {
    const t = {};
    const typedMap = settings && settings.texts && typeof settings.texts === 'object'
      ? settings.texts : {};
    SettingsStore.TEXT_FIELDS.forEach(f => {
      const typed = typeof typedMap[f.key] === 'string' ? typedMap[f.key].trim() : '';
      t[f.key] = typed ? typed.slice(0, f.max) : f.shipped;
    });
    const one = (n, singular, plural) => (n === 1 ? singular : plural);
    const words = line => String(line).split(/\s+/).filter(w => w.length);
    const hits = n => one(n, t.hitOne, t.hitMany);
    const specials = n => one(n, t.specialOne, t.specialMany);
    const bads = n => one(n, t.badOne, t.badMany);
    return {
      title: t.title,
      notices: { noLogo: t.noticeNoLogo, noStorage: t.noticeNoStorage },
      attract: {
        eyebrow: t.eyebrow,
        // Word arrays, because the screen colours and outlines individual
        // words. An empty line would leave a row with nothing in it rather
        // than a crash, which is the right failure for a decoration.
        headline: [words(t.headlineTop), words(t.headlineBottom)],
        prompt: t.prompt,
        pillSeconds: n => n + ' ' + one(n, t.secondOne, t.secondMany),
        pillTeams: n => n + ' ' + one(n, t.teamOne, t.teamMany),
        pillTraps: t.pillTraps,
      },
      caption: { team: t.captionTeam },
      countdown: { ready: t.ready, go: t.go },
      timeUp: t.timeUp,
      winner: {
        pill: t.winnerPill, tie: t.winnerTie,
        points: t.winnerPoints, again: t.winnerAgain,
      },
      units: {
        hits: hits,
        specials: specials,
        // "20 aciertos, 1 especial", under each score on the winner screen.
        breakdown: (h, s) => h + ' ' + hits(h) + ', ' + s + ' ' + specials(s),
        bads: bads,
        // The same plus the bad squares touched, for BOTH teams on the results
        // screen: "20 aciertos, 1 especial, 2 malos".
        tally: (h, s, b) => h + ' ' + hits(h) + ', ' + s + ' ' + specials(s) + ', ' +
                            b + ' ' + bads(b),
        // Always with its minus sign, and on the MAGNITUDE: the caller passes
        // a count of points lost, not a signed score.
        against: n => '−' + Math.abs(n) + ' ' + t.against,
      },
    };
  }

  /**
   * The legal modes, in presentation order, as {key, label} pairs.
   *
   * The dashboard builds its <select> from this rather than having the options
   * typed into the HTML -- the same argument the number inputs already make for
   * their min/max attributes. The moment an option list exists in two places,
   * the second one drifts.
   */
  static modeOptions(cfg) {
    return cfg.modeOrder.map(k => ({ key: k, label: STRINGS.modes[k].label }));
  }

  static isMode(cfg, value) {
    return typeof value === 'string' && !!cfg.modes[value];
  }

  /**
   * The cols/rows maxima come from GridGeometry rather than being written here,
   * so changing the HUD height, the inset, the gutter or the tracker's assumed
   * accuracy moves the dashboard's limits with them.
   */
  static limits(cfg) {
    return {
      cols: [2, GridGeometry.maxCols(cfg)],
      rows: [2, GridGeometry.maxRows(cfg)],
      sessionSeconds: [15, 600],
    };
  }

  constructor(game, cfg, storage) {
    this.game = game;
    this.cfg = cfg;
    this.storage = storage || StorageProbe.create(
      typeof globalThis !== 'undefined' ? globalThis : null
    );
  }

  get available() { return this.storage.available; }

  // ------------------------------------------------------------- reading ----

  /**
   * @returns {{settings, warnings: Array, available: boolean}}
   *   Never throws, never returns null.
   */
  load() {
    let raw = null;
    const warnings = [];
    try {
      const text = this.storage.getItem(SettingsStore.STORAGE_KEY);
      if (text) raw = JSON.parse(text);
    } catch (err) {
      // Corrupt or foreign data: start from defaults rather than crashing the
      // game. Same decision blocksGame and balloonGame already made, and
      // consistency with an existing ruling in this codebase is itself a
      // reason to make it again.
      warnings.push({ path: '', message: STRINGS.validation.unreadable });
      raw = null;
    }
    if (!raw || typeof raw !== 'object') {
      return {
        settings: SettingsStore.defaultsFor(this.cfg),
        warnings: warnings,
        available: this.available,
      };
    }
    const migrated = SettingsStore.migrate(raw, warnings);
    const result = SettingsStore.normalize(migrated, this.cfg);
    return {
      settings: result.settings,
      warnings: warnings.concat(result.warnings),
      available: this.available,
    };
  }

  save(settings) {
    const check = SettingsStore.validate(settings, this.cfg);
    if (!check.ok) return { settings: null, errors: check.errors };
    const clean = SettingsStore.normalize(settings, this.cfg).settings;
    clean.version = SettingsStore.SCHEMA_VERSION;
    try {
      this.storage.setItem(SettingsStore.STORAGE_KEY, JSON.stringify(clean));
    } catch (err) {
      return {
        settings: clean,
        errors: [{ path: '', message: STRINGS.validation.writeFailed(err.message) }],
      };
    }
    return { settings: clean, errors: [] };
  }

  // ----------------------------------------------------------- migration ----

  /**
   * Renames, unit changes and semantic changes only.
   *
   * ADDING a field needs no migration at all: normalize() merges onto DEFAULTS,
   * so a v1 object read by v2 code picks up the new field's default and the
   * version is rewritten on the next save(). There is a test pinning exactly
   * that, because it is the promise this design rests on.
   *
   * The version field is in the schema from day one even though there is
   * nothing to migrate yet -- retrofitting one onto unversioned data means
   * GUESSING which shape you are looking at. One integer buys certainty.
   */
  static migrate(raw, warnings) {
    const out = SettingsStore.clone(raw);
    let v = Number(out.version);
    if (!Number.isFinite(v) || v < 1) v = 1;

    while (v < SettingsStore.SCHEMA_VERSION) {
      const step = SettingsStore.MIGRATIONS[v];
      if (!step) break;
      step(out);
      v += 1;
      out.version = v;
    }

    if (v > SettingsStore.SCHEMA_VERSION && warnings) {
      // A kiosk that ran a newer build and was then rolled back. Do NOT throw
      // and do NOT reset: normalize what is recognisable and leave unknown keys
      // sitting in the object so rolling forward again loses nothing.
      warnings.push({
        path: 'version',
        message: STRINGS.validation.newerVersion(v),
      });
    }
    return out;
  }

  static get MIGRATIONS() { return {}; }

  static clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  /**
   * DEFAULTS, with the field size fitted to the canvas this page actually has.
   *
   * The shipped 8 x 4 was chosen for a 1920 px field. The wall can be as narrow
   * as ~720 logical px (two 366x1032 modules, see client/screen-fit.js), where 8
   * columns would be 70 px blocks -- under the cfg.grid.minBlockPx floor, and
   * outside limits() -- so a fresh install there would start with a field the
   * dashboard itself would refuse to save.
   *
   *   cols  the shipped 8, or the widest EVEN count that keeps blocks at the
   *         floor. Even is what lets SPLIT halve the field with no neutral
   *         column (see the note on `cols` in DEFAULTS).
   *   rows  as many as fit the field's height at the pitch that cols implies,
   *         rounded to nearest, so the grid fills the field rather than
   *         floating in it.
   *
   * At 1920 x 1080 this returns 8 x 4 exactly, so every existing install and
   * every test that reads DEFAULTS is unchanged. Only cols/rows differ, and only
   * when the shipped value does not fit.
   */
  static defaultsFor(cfg) {
    const out = SettingsStore.clone(SettingsStore.DEFAULTS);
    const L = SettingsStore.limits(cfg);
    const field = GridGeometry.field(cfg);
    const evenMax = Math.max(2, Math.floor(L.cols[1] / 2) * 2);
    out.cols = Math.min(out.cols, evenMax);
    if (out.cols !== SettingsStore.DEFAULTS.cols) {
      const pitch = field.w / out.cols;
      out.rows = Math.max(L.rows[0], Math.min(L.rows[1], Math.round(field.h / pitch)));
    }
    return out;
  }

  // -------------------------------------------------------- normalisation ----

  /** Merge onto DEFAULTS, coerce, clamp, then fix cross-field rules. */
  static normalize(raw, cfg) {
    const d = SettingsStore.defaultsFor(cfg);
    const L = SettingsStore.limits(cfg);
    const warnings = [];
    const src = raw && typeof raw === 'object' ? raw : {};

    // Unknown keys are carried through untouched, so a rollback cannot destroy
    // a newer build's settings.
    const out = SettingsStore.clone(src);
    out.version = SettingsStore.SCHEMA_VERSION;

    function int(path, value, fallback, range) {
      const n = Math.round(Number(value));
      if (!Number.isFinite(n)) {
        warnings.push({ path: path, message: STRINGS.validation.notANumber(fallback) });
        return fallback;
      }
      if (n < range[0]) {
        warnings.push({ path: path, message: STRINGS.validation.belowMin(n, range[0]) });
        return range[0];
      }
      if (n > range[1]) {
        warnings.push({ path: path, message: STRINGS.validation.aboveMax(n, range[1]) });
        return range[1];
      }
      return n;
    }

    function pick(key) { return src[key] === undefined ? d[key] : src[key]; }

    // An unrecognised mode falls back rather than failing: normalize() has to
    // boot the game from whatever is in storage, including a key written by a
    // newer build that was then rolled back.
    if (SettingsStore.isMode(cfg, src.mode)) {
      out.mode = src.mode;
    } else {
      if (src.mode !== undefined) {
        warnings.push({
          path: 'mode',
          message: STRINGS.validation.unknownMode(src.mode, d.mode),
        });
      }
      out.mode = d.mode;
    }

    out.cols = int('cols', pick('cols'), d.cols, L.cols);
    out.rows = int('rows', pick('rows'), d.rows, L.rows);
    out.sessionSeconds = int('sessionSeconds', pick('sessionSeconds'),
                             d.sessionSeconds, L.sessionSeconds);

    out.logoKey = typeof src.logoKey === 'string' && src.logoKey ? src.logoKey : d.logoKey;

    out.logo = SettingsStore.normalizeAsset(src.logo);

    // ---- the look. Anything unusable becomes null ("use the shipped value"),
    // with a warning so the dashboard can say it happened. ----
    const teamCount = cfg.teams.length;
    out.teamNames = [];
    out.teamColors = [];
    for (let i = 0; i < teamCount; i++) {
      const name = Array.isArray(src.teamNames) ? src.teamNames[i] : null;
      if (typeof name === 'string' && name.trim()) {
        const trimmed = name.trim();
        if (trimmed.length > SettingsStore.MAX_NAME_LENGTH) {
          warnings.push({
            path: 'teamNames.' + i,
            message: STRINGS.validation.nameTooLong(SettingsStore.MAX_NAME_LENGTH),
          });
        }
        out.teamNames.push(trimmed.slice(0, SettingsStore.MAX_NAME_LENGTH));
      } else {
        out.teamNames.push(null);
      }
      out.teamColors.push(colorOrNull('teamColors.' + i,
        Array.isArray(src.teamColors) ? src.teamColors[i] : null));
    }

    out.backgroundColor = colorOrNull('backgroundColor', src.backgroundColor);
    out.badColor = colorOrNull('badColor', src.badColor);

    const alpha = Number(pick('backgroundAlpha'));
    if (!Number.isFinite(alpha)) {
      warnings.push({ path: 'backgroundAlpha', message: STRINGS.validation.mustBeNumber });
      out.backgroundAlpha = d.backgroundAlpha;
    } else {
      out.backgroundAlpha = Math.min(1, Math.max(0, alpha));
    }

    out.fieldColor = colorOrNull('fieldColor', src.fieldColor);
    const fieldAlpha = Number(pick('fieldAlpha'));
    if (!Number.isFinite(fieldAlpha) || pick('fieldAlpha') === null) {
      warnings.push({ path: 'fieldAlpha', message: STRINGS.validation.mustBeNumber });
      out.fieldAlpha = d.fieldAlpha;
    } else {
      out.fieldAlpha = Math.min(1, Math.max(0, fieldAlpha));
    }

    out.backgroundImage = SettingsStore.normalizeAsset(src.backgroundImage);
    out.badImage = SettingsStore.normalizeAsset(src.badImage);
    out.badEnabled = src.badEnabled === undefined ? d.badEnabled : !!src.badEnabled;
    out.texts = SettingsStore.normalizeTexts(src.texts, warnings);

    // The level, exactly like the mode: an unrecognised one falls back rather
    // than failing, because normalize() has to boot the game from whatever is
    // in storage.
    if (SettingsStore.isLevel(cfg, src.difficulty)) {
      out.difficulty = src.difficulty;
    } else {
      if (src.difficulty !== undefined) {
        warnings.push({
          path: 'difficulty',
          message: STRINGS.validation.unknownLevel(src.difficulty, d.difficulty),
        });
      }
      out.difficulty = d.difficulty;
    }

    // The tuning numbers. Blank stays blank -- null is "use the number
    // config.js argues for", and turning a blank box into a copy of today's
    // default is exactly what must not happen. They are kept (and clamped)
    // whatever the level is: a level is a choice about which numbers to READ,
    // not a reason to destroy the ones somebody typed.
    SettingsStore.playFields(cfg).forEach(f => {
      out[f.key] = intOrNull(f.key, src[f.key], f.range);
    });
    // Drawn uniformly between the two. normalize() clamps rather than refusing,
    // so a pair the wrong way round is SWAPPED and reported, not rejected.
    if (out.badEveryMinPct !== null && out.badEveryMaxPct !== null &&
        out.badEveryMaxPct < out.badEveryMinPct) {
      const lo = out.badEveryMaxPct;
      out.badEveryMaxPct = out.badEveryMinPct;
      out.badEveryMinPct = lo;
      warnings.push({ path: 'badEveryMaxPct', message: STRINGS.validation.swapped });
    }

    // Sound: the switches like badEnabled, the volumes like the tuning numbers
    // (blank stays blank = the shipped level).
    out.musicOn = src.musicOn === undefined ? d.musicOn : !!src.musicOn;
    out.sfxOn = src.sfxOn === undefined ? d.sfxOn : !!src.sfxOn;
    SettingsStore.audioFields(cfg).forEach(f => {
      out[f.key] = intOrNull(f.key, src[f.key], f.range);
    });

    function intOrNull(path, value, range) {
      if (value === null || value === undefined || value === '') return null;
      const n = Math.round(Number(value));
      if (!Number.isFinite(n)) {
        warnings.push({ path: path, message: STRINGS.validation.mustBeNumber });
        return null;
      }
      if (n < range[0]) {
        warnings.push({ path: path, message: STRINGS.validation.belowMin(n, range[0]) });
        return range[0];
      }
      if (n > range[1]) {
        warnings.push({ path: path, message: STRINGS.validation.aboveMax(n, range[1]) });
        return range[1];
      }
      return n;
    }

    function colorOrNull(path, value) {
      if (value === null || value === undefined || value === '') return null;
      const text = typeof value === 'string' ? value.trim().toLowerCase() : value;
      if (SettingsStore.parseHex(text) === null) {
        warnings.push({ path: path, message: STRINGS.validation.mustBeColor });
        return null;
      }
      return text;
    }

    return { settings: out, warnings: warnings };
  }

  /**
   * Coerce the operator's wording. Never fails.
   *
   * A blank entry is DROPPED rather than kept as '': the absence of a key is
   * what means "use the shipped word", so an empty box in the dashboard and a
   * field nobody ever touched have to produce the same stored object -- or
   * "restore the original text" would leave a wall configured with an empty
   * title instead of with the title the game ships.
   *
   * Keys this build does not know are carried through untouched, the same
   * promise normalize() makes for unknown top-level keys: a kiosk rolled back
   * from a newer build keeps the wording somebody typed into it.
   */
  static normalizeTexts(raw, warnings) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = SettingsStore.clone(src);
    SettingsStore.TEXT_FIELDS.forEach(f => {
      const value = src[f.key];
      if (value === undefined || value === null) { delete out[f.key]; return; }
      if (typeof value !== 'string') {
        if (warnings) {
          warnings.push({ path: 'texts.' + f.key, message: STRINGS.validation.mustBeText });
        }
        delete out[f.key];
        return;
      }
      const trimmed = value.trim();
      if (!trimmed) { delete out[f.key]; return; }
      if (trimmed.length > f.max && warnings) {
        warnings.push({
          path: 'texts.' + f.key,
          message: STRINGS.validation.textTooLong(f.max),
        });
      }
      out[f.key] = trimmed.slice(0, f.max);
    });
    return out;
  }

  /** Coerce the metadata mirror of a stored image. Never fails. */
  static normalizeAsset(raw) {
    const asset = raw && typeof raw === 'object' ? raw : {};
    return {
      present: !!asset.present,
      name: typeof asset.name === 'string' ? asset.name.slice(0, 260) : '',
      type: typeof asset.type === 'string' ? asset.type.slice(0, 120) : '',
      bytes: Math.max(0, Math.round(Number(asset.bytes) || 0)),
      // 0 means "unknown", not "zero pixels". An SVG with no intrinsic size
      // genuinely reports 0x0 and a logo is exactly the asset that arrives as
      // an SVG, so the dashboard prints "vector" rather than "0 x 0".
      width: Math.max(0, Math.round(Number(asset.width) || 0)),
      height: Math.max(0, Math.round(Number(asset.height) || 0)),
      updatedAt: typeof asset.updatedAt === 'string' ? asset.updatedAt : null,
    };
  }

  // ---------------------------------------------------------- validation ----

  /** Strict. Reports everything normalize() would have silently clamped. */
  static validate(raw, cfg) {
    const L = SettingsStore.limits(cfg);
    const errors = [];
    const s = raw && typeof raw === 'object' ? raw : {};

    function checkInt(path, value, range) {
      const n = Number(value);
      if (value === '' || value === null || value === undefined || !Number.isFinite(n)) {
        errors.push({ path: path, message: STRINGS.validation.mustBeNumber });
        return;
      }
      if (!Number.isInteger(n)) {
        errors.push({ path: path, message: STRINGS.validation.mustBeWhole });
        return;
      }
      if (n < range[0] || n > range[1]) {
        errors.push({
          path: path,
          message: STRINGS.validation.mustBeBetween(range[0], range[1]),
        });
      }
    }

    if (!SettingsStore.isMode(cfg, s.mode)) {
      // Strict, unlike normalize: an operator who somehow selected a mode that
      // does not exist must be TOLD, not silently handed the default.
      errors.push({ path: 'mode',
                    message: STRINGS.validation.mustBeOneOf(cfg.modeOrder.join(', ')) });
    }

    checkInt('cols', s.cols, L.cols);
    checkInt('rows', s.rows, L.rows);
    checkInt('sessionSeconds', s.sessionSeconds, L.sessionSeconds);

    // The look. null / '' mean "use the shipped value" and are always fine.
    const blank = v => v === null || v === undefined || v === '';
    function checkColor(path, value) {
      if (!blank(value) && SettingsStore.parseHex(value) === null) {
        errors.push({ path: path, message: STRINGS.validation.mustBeColor });
      }
    }
    const teamCount = cfg.teams.length;
    for (let i = 0; i < teamCount; i++) {
      const name = Array.isArray(s.teamNames) ? s.teamNames[i] : null;
      if (!blank(name) && (typeof name !== 'string' ||
          name.trim().length > SettingsStore.MAX_NAME_LENGTH)) {
        errors.push({
          path: 'teamNames.' + i,
          message: STRINGS.validation.nameTooLong(SettingsStore.MAX_NAME_LENGTH),
        });
      }
      checkColor('teamColors.' + i, Array.isArray(s.teamColors) ? s.teamColors[i] : null);
    }
    checkColor('backgroundColor', s.backgroundColor);
    checkColor('badColor', s.badColor);

    if (!SettingsStore.isLevel(cfg, s.difficulty)) {
      // Strict, unlike normalize: a level that does not exist means a round
      // tuned to something nobody chose.
      errors.push({ path: 'difficulty',
                    message: STRINGS.validation.mustBeOneOf(cfg.levelOrder.join(', ')) });
    }

    // The tuning numbers, strictly: blank means "use the shipped number" and
    // is always fine, but a number out of range is REPORTED rather than
    // clamped, for the reason this whole method exists.
    SettingsStore.playFields(cfg).forEach(f => {
      if (blank(s[f.key])) return;
      const n = Number(s[f.key]);
      if (!Number.isFinite(n)) {
        errors.push({ path: f.key, message: STRINGS.validation.mustBeNumber });
      } else if (!Number.isInteger(n)) {
        errors.push({ path: f.key, message: STRINGS.validation.mustBeWhole });
      } else if (n < f.range[0] || n > f.range[1]) {
        errors.push({
          path: f.key,
          message: STRINGS.validation.mustBeBetween(f.range[0], f.range[1]),
        });
      }
    });
    // The volumes, strictly, like the tuning numbers: blank is the shipped level.
    SettingsStore.audioFields(cfg).forEach(f => {
      if (blank(s[f.key])) return;
      const n = Number(s[f.key]);
      if (!Number.isFinite(n)) {
        errors.push({ path: f.key, message: STRINGS.validation.mustBeNumber });
      } else if (!Number.isInteger(n)) {
        errors.push({ path: f.key, message: STRINGS.validation.mustBeWhole });
      } else if (n < f.range[0] || n > f.range[1]) {
        errors.push({
          path: f.key,
          message: STRINGS.validation.mustBeBetween(f.range[0], f.range[1]),
        });
      }
    });
    // Strict where normalize() swaps: an operator who typed a gap of 20-10 is
    // told, because the alternative is a dashboard that silently plays
    // something other than what it shows.
    if (!blank(s.badEveryMinPct) && !blank(s.badEveryMaxPct) &&
        Number(s.badEveryMaxPct) < Number(s.badEveryMinPct)) {
      errors.push({ path: 'badEveryMaxPct', message: STRINGS.validation.maxBelowMin });
    }

    // The wording. Blank is always fine -- it means "use the shipped word" --
    // but a string past its limit is REPORTED rather than quietly cut, for the
    // reason this whole method exists: an operator who typed a title too long
    // for the wall must be told, not handed a truncation they never see.
    const texts = s.texts && typeof s.texts === 'object' ? s.texts : {};
    SettingsStore.TEXT_FIELDS.forEach(f => {
      const value = texts[f.key];
      if (blank(value)) return;
      if (typeof value !== 'string') {
        errors.push({ path: 'texts.' + f.key, message: STRINGS.validation.mustBeText });
      } else if (value.trim().length > f.max) {
        errors.push({ path: 'texts.' + f.key, message: STRINGS.validation.textTooLong(f.max) });
      }
    });
    checkColor('fieldColor', s.fieldColor);
    ['backgroundAlpha', 'fieldAlpha'].forEach(path => {
      if (s[path] === undefined) return;
      const a = Number(s[path]);
      if (s[path] === '' || s[path] === null || !Number.isFinite(a)) {
        errors.push({ path: path, message: STRINGS.validation.mustBeNumber });
      } else if (a < 0 || a > 1) {
        errors.push({ path: path, message: STRINGS.validation.mustBeBetween(0, 1) });
      }
    });

    return { ok: errors.length === 0, errors: errors };
  }

  /**
   * The per-team column split, as the operator needs to read it: "4 + 4", or
   * "3 + 3 (1 neutral)" when the column count is odd.
   *
   * Computed from SplitField rather than from cols/2 here, so the line on the
   * attract screen cannot disagree with the field the spawner actually plants
   * in. That is the whole job of this string.
   */
  static describeSplit(s, cfg) {
    const teamCount = cfg.teams.length;
    const neutralOnOdd = cfg.modes.split.neutralColumnOnOdd;
    const per = SplitField.columnsPerTeam(s.cols, teamCount);
    const neutral = SplitField.neutralCount(s.cols, teamCount, neutralOnOdd);
    const sum = new Array(teamCount).fill(per).join(' + ');
    const tail = neutral > 0
      ? ' (' + neutral + ' ' + STRINGS.settings.neutralColumn + ')' : '';
    return sum + tail + ' ' + STRINGS.settings.columns;
  }

  /**
   * One-line human summary.
   *
   * Printed on the game's idle screen, which is the actual verification loop for
   * an operator: it removes any need for the dashboard to CLAIM what the game
   * is doing -- whatever this line says is what the next round will use.
   * debug/index.html's live HUD is the precedent; this repo already believes in
   * printing state on screen.
   *
   * Mode first and spelled out: it is the setting that changes what the game IS
   * rather than how big it is, so an operator scanning this line from across
   * the room needs it to be the first thing they read. Then the grid, the round
   * length, and -- in SPLIT only -- the per-team column split, which is the one
   * number that says whether the field is fair.
   */
  static describe(s, cfg) {
    const known = STRINGS.modes[s.mode];
    const mode = known ? known.label.toUpperCase() + '   ' : '';
    // Second, right after the mode: between them they say what game the next
    // round is, which is what an operator reads this line to check.
    const level = STRINGS.levels[s.difficulty]
      ? STRINGS.levels[s.difficulty].label.toUpperCase() + '   ' : '';
    const split = s.mode === 'split' ? SettingsStore.describeSplit(s, cfg) + '   ' : '';
    const mm = Math.round(GridGeometry.blockMm(s.cols, s.rows, cfg));
    const logo = s.logo && s.logo.present && s.logo.name
      ? s.logo.name : STRINGS.settings.noLogo;
    return mode + level + s.cols + ' x ' + s.rows + '   ' + s.sessionSeconds + ' s   ' +
           split + mm + ' mm   logo: ' + logo;
  }
}

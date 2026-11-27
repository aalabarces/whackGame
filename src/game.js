/**
 * The whole application. `window.game = new Game(...)` in index.html is the
 * entire bootstrap.
 *
 * The constructor wires every collaborator synchronously and starts the async
 * tail as `this.ready`. That split is forced, not stylistic: PixiJS v8 requires
 * `await app.init()` and constructors cannot be async. So `new Game(...)` gives
 * you an inspectable object immediately and `game.ready` tells you when the
 * renderer and the logo have landed.
 *
 * Every collaborator holds a `game` back-reference, so anything reachable in the
 * console can get back to the whole system: `game.play.fieldModel.aliveCount`,
 * `game.tweener.count`, `game.spawner.snapshot()`.
 *
 * ONE ticker callback, and one place where animation advances. Nothing in src/
 * calls setTimeout or requestAnimationFrame -- every timeout in the game is a
 * millisecond counter fed by this frame's dt. That is what makes the timers
 * testable and what makes a backgrounded tab resume sanely.
 */
class Game {
  static get PHASE() {
    return {
      LOADING: 'LOADING',
      ATTRACT: 'ATTRACT',
      COUNTDOWN: 'COUNTDOWN',
      PLAYING: 'PLAYING',
      TIME_UP: 'TIME_UP',
      WINNER: 'WINNER',
    };
  }

  static get TRANSITIONS() {
    return {
      LOADING: ['ATTRACT'],
      // PLAYING is unreachable from ATTRACT and from WINNER. Both entry points
      // go through COUNTDOWN, and because StateMachine throws on an undeclared
      // transition, a future edit that wires a start button straight to
      // goPlaying() fails loudly instead of quietly reintroducing the phantom
      // first touch.
      ATTRACT: ['COUNTDOWN'],
      COUNTDOWN: ['PLAYING', 'ATTRACT'],
      // No REFILL: the field never resets mid-round. No DEAD: nothing ends a
      // round early. Both omissions are load-bearing -- StateMachine throws, so
      // a future "sudden death" mode has to declare itself here first.
      PLAYING: ['TIME_UP', 'ATTRACT'],
      // TIME_UP is where the surviving moles sweep off with the HUD still up;
      // WINNER is the scrim over an empty field. One state each, so the sweep
      // cannot run under the scrim.
      TIME_UP: ['WINNER', 'ATTRACT'],
      // COUNTDOWN from WINNER is the JUGAR DE NUEVO button.
      WINNER: ['COUNTDOWN', 'ATTRACT'],
    };
  }

  constructor(mountEl, cfg) {
    this.mountEl = mountEl;
    this.cfg = cfg;
    this.elapsedMs = 0;
    this.usingPlaceholder = false;

    // Pixi-free collaborators can all be built now.
    this.tweener = new Tweener(this);
    this.settingsStore = new SettingsStore(this, cfg);
    this.logoStore = new LogoStore(this);
    this.textureFactory = new TextureFactory(this);
    this.spawner = new Spawner(this, cfg);
    this.badSpawner = new BadSpawner(this, cfg);
    this.timer = new SessionTimer(this);
    this.scores = new TeamScores(this, cfg.teams.length);
    this.resolver = new TouchResolver(this);
    this.state = new StateMachine(this, Game.TRANSITIONS, Game.PHASE.LOADING);
    // Synthesised sound. Built here, not in boot(): it needs no Pixi, and the
    // sooner the AudioContext exists the sooner a first gesture can wake it.
    // Every call site guards on `this.sfx` being a no-op when audio is missing.
    this.sfx = new SoundFx(cfg);

    const loaded = this.settingsStore.load();
    this.settings = loaded.settings;
    this.settingsWarnings = loaded.warnings;
    // Before any screen exists: the views read TEXTS when they build, and the
    // first of them is built inside boot() a few lines from here.
    TEXTS = SettingsStore.resolveTexts(this.settings);

    this.idleMs = 0;
    // The operator's look, resolved once per attract screen. teamsKey lets
    // applyTeams skip the rebuild when nothing changed.
    this.teams = SettingsStore.resolveTeams(this.settings, cfg);
    this.teamsKey = null;
    this.badTexture = null;
    this.backdropTexture = null;
    this.loadedBackgroundAt = null;
    this.loadedBadAt = null;
    this.ready = this.boot();
  }

  async boot() {
    const cfg = this.cfg;

    // PixiJS v8 requires the async init step; v7's constructor-only form is gone.
    this.app = new PIXI.Application();
    await this.app.init({
      background: SettingsStore.resolveBackground(this.settings, cfg).color,
      antialias: true,
      resizeTo: window,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    this.mountEl.appendChild(this.app.canvas);

    // Before ANY PIXI.Text exists: Pixi draws a Text once and never redraws it
    // when a font arrives later. Never rejects, so a missing font file means the
    // old system face, not a game that will not start.
    await TextFactory.loadFonts();

    this.root = new PIXI.Container();

    // The operator's background picture: first child, so everything else draws
    // over it, and masked to the logical rect so a cover-fit image cannot bleed
    // into the letterbox bars. The background COLOUR is the renderer's own.
    this.backdrop = new PIXI.Sprite(PIXI.Texture.EMPTY);
    this.backdrop.anchor.set(0.5);
    this.backdrop.visible = false;
    const backdropMask = new PIXI.Graphics();
    backdropMask.rect(0, 0, cfg.screen.logicalWidthPx, cfg.screen.logicalHeightPx)
      .fill({ color: 0xffffff });
    this.backdrop.mask = backdropMask;
    this.root.addChild(backdropMask, this.backdrop);

    this.fieldLayer = new PIXI.Container();
    this.uiLayer = new PIXI.Container();
    this.app.stage.addChild(this.root);
    this.root.addChild(this.fieldLayer, this.uiLayer);

    // Topmost, above the UI on purpose: "did the wall see me" is a question you
    // ask most on the attract screen, where nothing else moves in response to a
    // hand -- and in this game it is also the ONLY answer to a touch on an
    // empty cell, which is most of the field most of the time.
    this.pointerGraphics = new PIXI.Graphics();
    this.root.addChild(this.pointerGraphics);

    this.layout = new Layout(this, this.app, this.root, cfg);
    this.layout.apply();
    window.addEventListener('resize', () => this.layout.apply());

    this.input = new PointerInput(
      this, this.app.canvas, (x, y) => this.layout.toLogical(x, y), cfg
    );

    this.textFactory = new TextFactory(this, cfg);
    this.fieldView = new FieldView(this, this.fieldLayer, cfg);
    this.pointerOverlay = new PointerOverlay(this, this.pointerGraphics, cfg);
    this.hud = new Hud(this, cfg, this.textFactory);
    this.countdownScreen = new CountdownScreen(this, cfg, this.textFactory);
    this.attractScreen = new AttractScreen(this, cfg, this.textFactory);
    this.winnerScreen = new WinnerScreen(this, cfg, this.textFactory);
    this.timeUpCard = new TimeUpCard(this, cfg, this.textFactory);

    this.uiLayer.addChild(
      this.hud.layer,
      // Over the field and the HUD, under the end screen.
      this.countdownScreen.layer,
      this.timeUpCard.layer,
      this.attractScreen.layer,
      this.winnerScreen.layer
    );

    this.play = new PlayController(
      this, cfg, this.spawner, this.fieldView, this.timer, this.scores, this.resolver,
      this.badSpawner
    );

    this.logoTexture = await this.loadLogoTexture();
    await this.refreshLook();
    this.applyTeams();

    window.addEventListener('keydown', e => this.handleKey(e));

    this.app.ticker.add(this.tick, this);
    this.goAttract();
    return this;
  }

  /**
   * The logo, or the procedural placeholder.
   *
   * A DECORATIVE asset must never stop the game booting, so every failure here
   * falls through to the placeholder: no logo configured, IndexedDB unavailable
   * (which is every file:// load in Chrome), a corrupt blob, an unsupported
   * format. The HUD says which one is in use.
   */
  async loadLogoTexture() {
    this.usingPlaceholder = true;
    const texture = await this.loadStoredTexture(
      this.settings.logo, this.settings.logoKey, 'Logo'
    );
    if (texture) {
      this.usingPlaceholder = false;
      this.loadedLogoAt = this.settings.logo.updatedAt;
      return texture;
    }
    this.loadedLogoAt = null;
    return PlaceholderLogo.createTexture(this.app.renderer, this.cfg);
  }

  /**
   * One stored image as a texture, or null.
   *
   * Skips IndexedDB entirely when the settings mirror says there is nothing to
   * fetch. The mirror can be stale, which is why present=true still has to
   * survive an empty store.
   *
   * null for every failure -- nothing configured, IndexedDB unavailable, an
   * empty store behind a stale mirror, a corrupt blob -- because all three of
   * the operator's images are DECORATION and none may stop the game booting.
   * The caller supplies the fallback: the placeholder for the logo, nothing for
   * the background and the bad square's picture.
   */
  async loadStoredTexture(asset, key, label) {
    if (!asset || !asset.present) return null;
    const record = await this.logoStore.get(key);
    if (!record || !record.blob) return null;
    try {
      return (await this.textureFactory.fromBlob(record.blob)) || null;
    } catch (err) {
      console.warn(label + ' failed to load; using the fallback.', err);
      return null;
    }
  }

  /**
   * Apply the operator's background and bad-square picture.
   *
   * The colour and opacity are cheap and applied at once; each picture is only
   * re-decoded when the dashboard changed it (its updatedAt differs from the
   * one last loaded), for the reason goAttract gives about the logo.
   */
  async refreshLook() {
    const cfg = this.cfg;
    const bg = SettingsStore.resolveBackground(this.settings, cfg);
    this.app.renderer.background.color = bg.color;
    this.backdrop.alpha = bg.alpha;

    const bgStamp = bg.image.present ? bg.image.updatedAt : null;
    if (!bg.image.present) {
      this.backdropTexture = null;
      this.loadedBackgroundAt = null;
      this.fitBackdrop();
    } else if (bgStamp !== this.loadedBackgroundAt) {
      const tex = await this.loadStoredTexture(
        bg.image, SettingsStore.BACKGROUND_KEY, 'Background'
      );
      this.backdropTexture = tex;
      this.loadedBackgroundAt = tex ? bgStamp : null;
      this.fitBackdrop();
    }

    const bad = SettingsStore.resolveBad(this.settings, cfg);
    const badStamp = bad.image.present ? bad.image.updatedAt : null;
    if (!bad.image.present) {
      this.badTexture = null;
      this.loadedBadAt = null;
    } else if (badStamp !== this.loadedBadAt) {
      const tex = await this.loadStoredTexture(bad.image, SettingsStore.BAD_KEY, 'Bad square');
      this.badTexture = tex;
      this.loadedBadAt = tex ? badStamp : null;
    }
  }

  /** Cover-fit the picture into the logical rect, centred. */
  fitBackdrop() {
    const tex = this.backdropTexture;
    this.backdrop.visible = !!tex;
    if (!tex) return;
    const W = this.cfg.screen.logicalWidthPx;
    const H = this.cfg.screen.logicalHeightPx;
    this.backdrop.texture = tex;
    // `cover`, not `contain`: a picture that leaves a strip of plain colour down
    // one side reads as a rendering fault rather than as a choice.
    const scale = Math.max(W / (tex.width || 1), H / (tex.height || 1));
    this.backdrop.scale.set(scale);
    this.backdrop.x = W / 2;
    this.backdrop.y = H / 2;
  }

  /**
   * Push the resolved team names and colours to every screen that draws them.
   *
   * Skipped when nothing changed: rebuilding the chips is cheap but not free,
   * and goAttract runs after every round.
   */
  applyTeams() {
    this.teams = SettingsStore.resolveTeams(this.settings, this.cfg);
    // The page colour is part of the key: the tinted halves are the team colour
    // over it, so a new background has to rebuild them too. So is the WORDING:
    // the screens below re-read TEXTS when they rebuild, and a title that
    // changed with no colour change would otherwise stay on the wall until
    // something else happened to move.
    const page = SettingsStore.resolveBackground(this.settings, this.cfg).color;
    const words = JSON.stringify(this.settings.texts || {});
    const key = this.teams.map(t => t.name + '|' + t.color).join(';') +
                '#' + page + '#' + words;
    if (key === this.teamsKey) return;
    this.teamsKey = key;
    this.hud.setTeams(this.teams);
    this.attractScreen.setTeams(this.teams, page);
    this.countdownScreen.setTeams(this.teams, page);
    this.winnerScreen.setTeams(this.teams, page);
  }

  /**
   * Jolt the whole scene sideways, a few quick swings that die away.
   *
   * Copied from the promo video, where touching a bad block shakes the screen:
   * horizontal only, about 12 px at design size, a little over a quarter of a
   * second. Both the field and the UI move; the operator's background picture and
   * the contact rings do not, so a hand's ring never lags behind the hand.
   *
   * A tween like everything else, so Game.forceAttract's finishAll() runs its
   * onComplete and the scene lands back on zero.
   */
  shake() {
    const s = this.cfg.shake;
    this.tweener.cancelByTag('shake');
    this.tweener.to({
      durationMs: s.durationMs,
      easing: Easing.linear,
      tag: 'shake',
      onUpdate: (_, raw) => {
        const dx = s.amplitudePx * Easing.shake(raw, s.cycles);
        this.fieldLayer.x = dx;
        this.uiLayer.x = dx;
      },
      onComplete: () => { this.fieldLayer.x = 0; this.uiLayer.x = 0; },
    });
  }

  /** Stop any shake and put the scene back where it belongs. */
  stopShake() {
    this.tweener.cancelByTag('shake');
    this.fieldLayer.x = 0;
    this.uiLayer.x = 0;
  }

  get logoNotice() {
    if (this.usingPlaceholder) return TEXTS.notices.noLogo;
    if (!this.settingsStore.available) return TEXTS.notices.noStorage;
    return '';
  }

  // ------------------------------------------------------------- states ----

  /**
   * Settings are re-read HERE and only here.
   *
   * The deployment is a kiosk: nobody is going to press F5 and there may be no
   * keyboard attached, so an operator needs "change a setting, let the round
   * finish, next round uses it". Re-reading at idle is safe by construction --
   * mode, field size and round length are all per-round inputs, so this cannot
   * change the rules under a player's hands.
   */
  goAttract() {
    const loaded = this.settingsStore.load();
    this.settings = loaded.settings;
    this.settingsWarnings = loaded.warnings;
    // The operator's wording for the next round, resolved once here so no two
    // screens can be mid-way through disagreeing about what the game is called.
    // applyTeams, below, is what makes the screens that already exist rebuild.
    TEXTS = SettingsStore.resolveTexts(this.settings);

    // The logo is the expensive half of a reload, so only re-decode it when the
    // dashboard actually changed it. Without this check every attract cycle
    // would re-decode the image.
    const stamp = this.settings.logo ? this.settings.logo.updatedAt : null;
    const wants = !!(this.settings.logo && this.settings.logo.present);
    if ((wants && stamp !== this.loadedLogoAt) || (!wants && !this.usingPlaceholder)) {
      this.loadLogoTexture().then(texture => { this.logoTexture = texture; });
    }

    // The operator's look for the NEXT round. The pictures decode in the
    // background and are picked up by the prepare() below or, failing that, by
    // the countdown's -- the same arrangement the logo already has.
    this.refreshLook();
    this.applyTeams();

    // The operator's sound settings, picked up here like everything else. The
    // upbeat attract tune plays under the idle screen.
    this.sfx.configure(SettingsStore.resolveAudio(this.settings, this.cfg));
    this.sfx.reset();
    this.sfx.setMood('attract');

    this.stopShake();
    this.timeUpCard.hide();
    this.hud.visible = false;
    this.hud.setTeams(this.teams);
    this.countdownScreen.hide();
    this.winnerScreen.hide();
    this.input.clear();
    this.resolver.reset();
    this.idleMs = 0;

    // A LIVE attract field, prepared exactly the way a round is and then never
    // begun: same geometry, same spawner, same decoration, at the round's
    // opening tempo. PlayController.updateAttract drives it and never
    // hit-tests, so it doubles as a preview of what a player is about to get
    // without any of it being playable.
    this.play.prepare(this.settings, this.logoTexture, this.badTexture);
    this.fieldView.setAttractMode(true);

    this.attractScreen.show(this.settings, this.logoNotice, this.tweener);
    if (this.state.name !== Game.PHASE.ATTRACT) this.state.to(Game.PHASE.ATTRACT);
  }

  /**
   * Build the round and count down to it.
   *
   * The HUD and the field's panels are live and correct from this moment (under
   * the countdown's two tinted halves, which fade out on the go word); only the
   * clock, the spawns and hit-testing are held back. In SPLIT that is a real gift
   * rather than a delay: three seconds to learn which half is yours, against a
   * field that is standing still.
   */
  goCountdown() {
    this.attractScreen.hide();
    this.winnerScreen.hide();
    this.hud.visible = true;
    this.hud.setTeams(this.teams);
    this.hud.setNotice(this.logoNotice);

    this.play.prepare(this.settings, this.logoTexture, this.badTexture);
    // Discard the tap that got us here, and forget every cell the resolver
    // remembered from the last round. The countdown's holdContacts() then
    // re-learns where the hand actually is, on every frame until play starts.
    this.input.clear();
    this.resolver.reset();
    this.idleMs = 0;
    // Coin in, then silence under the three beeps so they carry.
    this.sfx.reset();
    this.sfx.coin();
    this.sfx.setMood(null);
    this.countdownScreen.show(this.tweener);
    this.state.to(Game.PHASE.COUNTDOWN);
  }

  /**
   * Hand over from the countdown to the live round.
   *
   * Note what this does NOT do: it does not call input.clear() or
   * resolver.reset(). Doing either here would throw away exactly the knowledge
   * the countdown spent three seconds accumulating -- where every contact
   * already is -- and a hand resting on the glass would be seen as arriving on
   * whatever cell is under it on frame one. That is the bug the countdown
   * exists to fix, and re-adding those two calls would reintroduce it while
   * leaving the countdown on screen looking like it was working.
   */
  goPlaying() {
    this.countdownScreen.playGo(this.tweener);
    this.play.begin();
    this.sfx.go();
    this.sfx.setIntensity(0, false);
    this.sfx.setMood('play');
    this.idleMs = 0;
    this.state.to(Game.PHASE.PLAYING);
  }

  /**
   * The clock reached zero. The surviving moles sweep off, HUD still up.
   *
   * Its own phase rather than going straight to the result, so the sweep cannot
   * run under the winner screen's scrim -- there would be nothing to see, and
   * the field would be visibly still full the instant the scrim faded in.
   */
  goTimeUp() {
    this.play.end();
    this.sfx.setMood(null);
    this.sfx.timeUp();
    this.fieldView.setAttractMode(false);
    this.state.to(Game.PHASE.TIME_UP);
    this.play.sweep(this.tweener);
    // The tilted card, with the leader's colour behind it (a tie has none).
    const leader = this.scores.leader;
    this.timeUpCard.show(this.tweener, leader >= 0 ? this.teams[leader].color : null);
  }

  /**
   * Show the result.
   *
   * TIME_UP is skippable by a tap immediately -- there is no equivalent of
   * blocksGame's deathTapLockMs, because a clock reaching zero needs no
   * explanation and no player's contact is sitting on its cause.
   */
  goWinner() {
    // Hide the HUD before the winner screen goes up. Its scrim is near-opaque
    // but not opaque, so the live clock and scores would show faintly through
    // it -- which reads as a rendering fault rather than a design, and the
    // screen restates both at a size you can read.
    this.hud.visible = false;
    this.timeUpCard.hide();
    this.winnerScreen.show(this.scores.snapshot(), this.tweener);
    // The fanfare runs ~3.3 s; the idle tune comes back under the confetti after it.
    this.sfx.fanfare(this.scores.tied);
    this.sfx.setMood('attract', 3.5);
    this.state.to(Game.PHASE.WINNER);
  }

  /**
   * Abandon whatever is happening and return to attract.
   *
   * finishAll() rather than cancelling every tween: onComplete is where views
   * get destroyed, so cancelling would leak them. Nothing in mole-view.js or
   * countdown-screen.js drives a STATE change from an onComplete, which is what
   * makes running all of them from here safe.
   */
  forceAttract() {
    this.tweener.finishAll();
    this.countdownScreen.hide();
    this.timeUpCard.hide();
    this.play.end();
    this.goAttract();
  }

  // -------------------------------------------------------------- input ----

  handleKey(event) {
    // Physical keypresses produce NO PointerEvent, so without this stamp the
    // global watchdog would return a player to attract while they were still
    // pressing keys. Easy to miss, and the failure is silent.
    this.input.stampActivity();
    this.idleMs = 0;

    const P = Game.PHASE;
    if ((event.key === 'Enter' || event.key === ' ') &&
        (this.state.is(P.ATTRACT) || this.state.is(P.WINNER))) {
      this.goCountdown();
    }
  }

  routeTaps(taps) {
    const P = Game.PHASE;
    for (let i = 0; i < taps.length; i++) {
      const tap = taps[i];
      switch (this.state.name) {
        case P.ATTRACT:
          // Any touch anywhere. No button, by design.
          this.goCountdown();
          return;
        case P.TIME_UP:
          // A tap skips the sweep rather than waiting it out.
          this.goWinner();
          return;
        case P.WINNER:
          if (this.winnerScreen.handleTap(tap.x, tap.y) === 'again') {
            this.goCountdown();
            return;
          }
          break;
        default:
          // PLAYING and COUNTDOWN ignore taps: contacts do the work, through
          // TouchResolver on input.list(). COUNTDOWN ignoring them is the point
          // of it -- it is not skippable, because the contact that would skip
          // it is the one it exists to absorb.
          break;
      }
    }
  }

  // --------------------------------------------------------------- loop ----

  tick(ticker) {
    const cfg = this.cfg;
    let dtMs = ticker.deltaMS;
    // A backgrounded tab hands back an enormous dt. Clamping keeps every
    // millisecond counter bounded instead of jumping minutes at once.
    if (dtMs > cfg.loop.maxFrameMs) dtMs = cfg.loop.maxFrameMs;
    this.elapsedMs += dtMs;
    const P = Game.PHASE;

    // 1. Layout every frame -- see layout.js for why not just on resize.
    this.layout.apply();

    this.input.setNow(this.elapsedMs);

    // 2-4. Taps BEFORE pointers, deliberately: a tap can start a round, and
    // goCountdown() calls input.clear(). Sampling pointers first would act on
    // and draw contacts that were just discarded.
    const taps = this.input.drainTaps();
    if (taps.length) { this.input.stampActivity(); this.idleMs = 0; }
    this.routeTaps(taps);

    // 5-6.
    const pointers = this.input.list();
    if (pointers.length) { this.input.stampActivity(); this.idleMs = 0; }

    // 7.
    this.state.update(dtMs);

    // 8.
    switch (this.state.name) {
      case P.ATTRACT:
        // A live field, never hit-tested. updateAttract is update() minus the
        // resolve step, which makes that a property of the code rather than of
        // a flag -- see play-controller.js.
        this.play.updateAttract(dtMs);
        this.attractScreen.update(dtMs);
        break;

      case P.COUNTDOWN:
        // Contacts are tracked but never hit-tested, so the hand that started
        // the round cannot collect anything.
        this.play.holdContacts(pointers);
        this.countdownScreen.update(dtMs);
        if (this.countdownScreen.expired) this.goPlaying();
        break;

      case P.PLAYING:
        this.play.update(dtMs, pointers, this.elapsedMs);
        // The tune speeds up with the round, and the last seconds (the ones the
        // HUD clock shows in red) lift its key and tick once a second.
        this.sfx.setIntensity(1 - this.timer.fraction,
          this.timer.secondsLeft <= cfg.hud.redAtSeconds);
        this.sfx.clockTick(this.timer.secondsLeft);
        if (this.timer.expired) this.goTimeUp();
        break;

      case P.TIME_UP:
        // The sweep runs under a live HUD. One hold, one cause.
        if (this.state.timeInStateMs >= cfg.timers.timeUpHoldMs) this.goWinner();
        break;

      case P.WINNER:
        this.winnerScreen.update(dtMs);
        if (this.winnerScreen.holdExpired) this.goAttract();
        break;

      default:
        break;
    }

    // 9. The global watchdog. Covers every state but ATTRACT, and is reset by
    // any pointer activity or any keypress.
    if (!this.state.is(P.ATTRACT)) {
      this.idleMs += dtMs;
      if (this.idleMs >= cfg.timers.globalIdleMs) this.forceAttract();
    }

    // 10. ALL animation advances here, and only here -- the music included: it
    // schedules its next few notes on the audio clock from this one call.
    this.sfx.update(dtMs);
    this.tweener.update(dtMs);
    this.fieldView.update(this.elapsedMs / 1000);

    // 11.
    if (this.state.is(P.PLAYING) || this.state.is(P.COUNTDOWN) ||
        this.state.is(P.TIME_UP)) {
      // COUNTDOWN included so the clock shows the round length and the lead bar
      // sits at dead centre while the player is reading the chips.
      this.hud.update(this.timer, this.scores.snapshot(), dtMs);
    }

    // 12.
    this.pointerOverlay.draw(pointers);
  }

  /** Handy from the console, and the honest answer to "what is it doing". */
  debug() {
    const snapshot = this.scores.snapshot();
    return {
      state: this.state.name,
      timeInStateMs: Math.round(this.state.timeInStateMs),
      secondsLeft: this.timer.secondsLeft,
      scores: snapshot.teams.map(t => t.points),
      leader: snapshot.leader,
      rejects: snapshot.rejects,
      mode: this.settings.mode,
      grid: this.settings.cols + 'x' + this.settings.rows,
      moleMm: this.play.geometry ? Math.round(this.play.geometry.blockMm) : null,
      alive: this.play.fieldModel ? this.play.fieldModel.occupiedCells() : null,
      // The spawner's own view of the round: how many events it abandoned, how
      // many specials each team has had, and which cells are still cooling
      // down. `blocked` is the one to look at when a mole seems not to spawn
      // where somebody is standing -- that is ruling 3 working, not a fault.
      spawner: this.spawner.snapshot(),
      bad: this.badSpawner.snapshot(),
      // What the round is actually tuned to, after the dashboard's Juego tab:
      // config.js's numbers unless somebody overrode them, which is the one
      // question a derived cfg makes worth printing.
      tuning: this.play.roundCfg ? {
        intervalMs: this.play.roundCfg.ramp.intervalMs,
        specialEveryNPairs: this.play.roundCfg.special.everyNPairs,
        points: this.play.roundCfg.points,
        badPenalty: this.play.roundCfg.bad.penalty,
        badIntervalRatio: this.play.roundCfg.bad.intervalRatio,
      } : null,
      blocked: this.play.geometry
        ? Array.from(this.play.contactCells(this.input.list())) : [],
      tweens: this.tweener.count,
      // Is the AudioContext actually running? false until the first real click
      // or key press (see audio.js) -- the first thing to check for "no sound".
      sound: { running: this.sfx.running, muted: this.sfx.muted, mood: this.sfx.mood },
      contacts: this.input.list().length,
      logo: this.usingPlaceholder ? 'placeholder' : this.settings.logo.name,
      settingsAvailable: this.settingsStore.available,
      warnings: this.settingsWarnings,
    };
  }

  destroy() {
    this.app.ticker.remove(this.tick, this);
    this.input.destroy();
    this.sfx.destroy();
    this.textureFactory.destroy();
    this.fieldView.clear();
    this.tweener.finishAll();
    this.app.destroy(true, { children: true });
  }
}

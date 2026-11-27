/**
 * Who won, by how much, and JUGAR DE NUEVO.
 *
 * ------------------------------------------------------------------------
 * NO LEADERBOARD, NO NAME ENTRY, AND NOTHING WRITTEN TO localStorage
 *
 * That is a consequence, not a cut. A two-team score is not comparable between
 * rounds: it depends on how many people were standing at each half, which the
 * game cannot see and did not choose. Four people against one produces a
 * scoreline that looks like skill and is not. A table of such numbers would
 * RANK CROWD SIZE and present it as a leaderboard, which is worse than no
 * table -- it would be confidently wrong in a way nobody could audit.
 *
 * blocksGame keeps its leaderboard because a single-player score IS comparable:
 * one person, one clock, one grid size printed on the attract screen.
 *
 * So the whole of high-score-table.js, keypad.js and name-entry-screen.js has
 * no successor here, and the NAME_ENTRY and SCORE phases collapse into one
 * WINNER phase.
 * ------------------------------------------------------------------------
 *
 * THE LOOK is the promo video's results card: the screen is split, and the
 * WINNER's side (about 62% of it) is flooded with the winner's colour. On it, a
 * white "GANADOR" pill, the team's name in white over a dark offset copy, and
 * the score huge in the same style, with "puntos" under it. The loser's side is
 * the page colour, with the team's name in its own colour and its score in
 * OUTLINE. A winner on the left (team 0) mirrors all of it. Both sides carry the
 * same tally line (aciertos, especiales, malos), and the one button is centred
 * on the screen.
 *
 * A TIE has no winner to flood, so each team gets its own half in its own colour
 * and an "EMPATE" pill over each.
 *
 * Over all of it, behind the text, falls CONFETTI -- and not along one edge of
 * the panel, as the first cut did, but across the whole screen (confetti.js).
 *
 * The hold timer resets on any tap that is not the button, so two teams still
 * arguing about the result are not kicked back to attract mid-sentence. A
 * screen that vanishes while you are reading it is worse than one that outstays
 * its welcome.
 */
class WinnerScreen {
  /**
   * Below this logical width the results are laid out as two stacked BANDS
   * (team 0 above team 1) instead of two side-by-side columns. The columns are
   * authored for 1920: at 720 the losing column would be 274 px wide, with a 360
   * px score and a ~350 px tally line to fit in it.
   */
  static get NARROW_BELOW() { return 1100; }

  constructor(game, cfg, textFactory) {
    this.game = game;
    this.cfg = cfg;
    this.textFactory = textFactory;
    this.layer = new PIXI.Container();
    this.holdRemainingMs = cfg.timers.winnerHoldMs;

    const W = cfg.screen.logicalWidthPx;
    const H = cfg.screen.logicalHeightPx;
    this.W = W;
    this.H = H;

    this.teams = SettingsStore.resolveTeams(null, cfg);
    this.backgroundColor = cfg.colors.background;

    // The page, then the flooded panel(s) over it. `panels` slides in.
    this.page = new PIXI.Graphics();
    this.panels = new PIXI.Graphics();
    this.confettiLayer = new PIXI.Container();
    this.confetti = new Confetti(game, cfg, this.confettiLayer);

    // The two columns' text, built per round in buildColumn().
    this.content = new PIXI.Container();

    // The one button on the screen, and it is enormous: a wall with a
    // +/-30 mm tracker is no place for a modest hit target. White with dark
    // letters, like the pills.
    //
    // On a narrow canvas (two modules, ~720 px) the two columns cannot sit side
    // by side -- see `narrow` -- so the results stack as two bands and the button
    // narrows with the screen and drops a little, clear of the lower band's text.
    this.narrow = W < WinnerScreen.NARROW_BELOW;
    this.button = this.narrow
      ? { x: 0, y: H - 120, w: Math.min(560, W - 80), h: 100 }
      : { x: 0, y: H - 150, w: 560, h: 100 };
    this.buttonGraphics = new PIXI.Graphics();
    this.buttonLabel = textFactory.make({
      text: TEXTS.winner.again, size: 40, weight: '800', color: cfg.colors.background,
      letterSpacing: 2,
    });

    this.layer.addChild(this.page, this.panels, this.confettiLayer, this.content,
                        this.buttonGraphics, this.buttonLabel);
    // Clipped to the design rectangle. The panels slide in from beyond the
    // screen edge and the confetti is born above it; on a window that is not
    // 16:9 the margin around the game would otherwise show both.
    const clip = new PIXI.Graphics();
    clip.rect(0, 0, W, H).fill({ color: 0xffffff });
    this.layer.addChild(clip);
    this.layer.mask = clip;
    this.layer.visible = false;
  }

  /** The operator's team names and colours, and the page colour. */
  setTeams(teams, backgroundColor) {
    this.teams = teams || this.teams;
    if (backgroundColor !== undefined) this.backgroundColor = backgroundColor;
  }

  teamColor(i) {
    return this.teams[i] ? this.teams[i].color : this.cfg.colors.textDim;
  }

  static get TAG() { return 'winner'; }

  /**
   * @param score    a TeamScores snapshot
   * @param tweener  the Tweener, for the panel's slide
   */
  show(score, tweener) {
    this.holdRemainingMs = this.cfg.timers.winnerHoldMs;
    // The columns below are built from scratch every round and pick the
    // operator's wording up for free; the button is built once at boot, so its
    // label is the one that has to be re-read.
    this.buttonLabel.text = TEXTS.winner.again;
    // The button narrows with a narrow canvas (see the constructor), and its
    // label is 40 px type: shrink it, never grow it, so it stays inside.
    TextFactory.fitWidth(this.buttonLabel, this.button.w - 48);
    const rows = score.teams || [];
    const W = this.W;
    const H = this.H;
    const C = this.cfg.colors;
    const tie = !!score.tied;
    const winner = tie ? -1 : score.leader;

    // ---- the regions: where each team's text and flood go ----
    const share = 0.62;
    let regions;
    if (this.narrow) {
      // Bands: the winner's gets the larger share of the height, a tie splits it.
      const top = tie ? 0.5 : (winner === 0 ? 0.6 : 0.4);
      const split = Math.round(H * top);
      regions = [
        { x: 0, w: W, y: 0, h: split, role: tie ? 'tie' : (winner === 0 ? 'winner' : 'loser') },
        { x: 0, w: W, y: split, h: H - split, role: tie ? 'tie' : (winner === 1 ? 'winner' : 'loser') },
      ];
    } else if (tie) {
      regions = [{ x: 0, w: W / 2, role: 'tie' }, { x: W / 2, w: W / 2, role: 'tie' }];
    } else if (winner === 0) {
      regions = [{ x: 0, w: W * share, role: 'winner' },
                 { x: W * share, w: W * (1 - share), role: 'loser' }];
    } else {
      regions = [{ x: 0, w: W * (1 - share), role: 'loser' },
                 { x: W * (1 - share), w: W * share, role: 'winner' }];
    }

    // ---- the page and the flooded panel(s) ----
    this.page.clear();
    this.page.rect(0, 0, W, H).fill({ color: this.backgroundColor });
    this.panels.clear();
    regions.forEach((r, i) => {
      if (r.role === 'loser') return;
      this.panels.rect(r.x, r.y || 0, r.w, r.h || H).fill({ color: this.teamColor(i) });
    });

    // ---- the text ----
    this.content.removeChildren().forEach(c => c.destroy({ children: true }));
    regions.forEach((r, i) => this.buildColumn(i, r, rows[i] || {}));

    // ---- the button, centred on the screen ----
    const centerX = W / 2;
    this.button.x = centerX - this.button.w / 2;
    this.buttonGraphics.clear();
    this.buttonGraphics.roundRect(this.button.x, this.button.y, this.button.w, this.button.h, 50)
      .fill({ color: C.text });
    this.buttonLabel.x = centerX;
    this.buttonLabel.y = this.button.y + this.button.h / 2;

    // ---- confetti, over the whole screen ----
    const mainColor = tie ? C.accent : this.teamColor(winner);
    const other = tie ? this.teamColor(0) : this.teamColor(winner === 0 ? 1 : 0);
    const light = TextFactory.mixColor(mainColor, 0xffffff, 0.55);
    // A colour listed twice is twice as common: mostly white and the winner's
    // tints, with navy for contrast on the flooded panel and a little of the
    // accent and the other team.
    this.confetti.start([
      0xffffff, 0xffffff, 0xffffff, 0xf4eaff, light, light,
      this.backgroundColor, this.backgroundColor, C.accent, other,
    ], Date.now() & 0xffff);

    // ---- the wipe: the panel(s) slide in from the screen edge, the text follows ----
    this.layer.visible = true;
    this.slideIn(tweener, regions);
  }

  /** Slide the flooded panel(s) in, then bring the text up. */
  slideIn(tweener, regions) {
    const W = this.W;
    const first = regions.find(r => r.role !== 'loser');
    // From the screen edge nearest the first flooded region. In a tie both
    // panels share one Graphics, so they slide together from that side.
    const dir = first.x + first.w / 2 < W / 2 ? -W : W;
    tweener.cancelByTag(WinnerScreen.TAG);
    this.panels.x = dir;
    this.content.alpha = 0;
    this.buttonGraphics.alpha = 0;
    this.buttonLabel.alpha = 0;
    tweener.to({
      durationMs: 420,
      easing: Easing.outCubic,
      tag: WinnerScreen.TAG,
      onUpdate: eased => {
        this.panels.x = dir * (1 - eased);
        const textT = Math.max(0, (eased - 0.5) / 0.5);
        this.content.alpha = textT;
        this.buttonGraphics.alpha = textT;
        this.buttonLabel.alpha = textT;
      },
      onComplete: () => {
        this.panels.x = 0;
        this.content.alpha = 1;
        this.buttonGraphics.alpha = 1;
        this.buttonLabel.alpha = 1;
      },
    });
  }

  /**
   * One team's text in its region.
   *
   * winner / tie: a white pill, the name and the score in white over a dark
   *               offset copy, "puntos", and the tally line.
   * loser:        the name in the team's colour, the score in outline,
   *               "puntos", and the tally line.
   */
  buildColumn(i, region, row) {
    if (this.narrow) { this.buildBand(i, region, row); return; }
    const cfg = this.cfg;
    const C = cfg.colors;
    const team = this.teams[i];
    if (!team) return;
    const dark = cfg.typeStyle.darkShadow;
    const left = region.x + (region.role === 'loser' ? 90 : 110);
    const tf = this.textFactory;
    const points = row.points === undefined ? 0 : row.points;
    const isTie = region.role === 'tie';
    const name = SettingsStore.titleCase(team.name);
    const add = obj => { this.content.addChild(obj); return obj; };

    if (region.role !== 'loser') {
      const label = tf.make({
        text: isTie ? TEXTS.winner.tie : TEXTS.winner.pill,
        size: 22, weight: '800', font: 'body', letterSpacing: 5,
        color: C.background, anchor: [0, 0.5],
      });
      const padX = 28;
      const pill = add(new PIXI.Container());
      const pg = new PIXI.Graphics();
      pg.roundRect(0, -22, label.width + padX * 2, 44, 22).fill({ color: C.text });
      label.x = padX;
      pill.addChild(pg, label);
      pill.x = left;
      pill.y = 276;

      add(tf.makeStacked({
        text: name, size: this.fitSize(name, 128, region.w - 220), weight: '900',
        color: C.text, anchor: [0, 0.5], x: left, y: 392,
        shadows: [{ color: dark, dx: 7, dy: 8 }],
      }));
      add(tf.makeStacked({
        text: String(points), size: isTie ? 300 : 360, weight: '900', color: C.text,
        anchor: [0, 0.5], x: left - 6, y: isTie ? 640 : 620,
        shadows: [{ color: dark, dx: 16, dy: 18 }],
      }));
      add(tf.make({
        text: TEXTS.winner.points, size: 30, weight: '500', font: 'body',
        color: C.text, anchor: [0, 0.5], x: left, y: 826,
      }));
      // The tally is the same three counts on both sides. The second line only
      // exists when points were lost, and turns a mysteriously low total into a
      // visible line item: the bounded penalty, stated.
      const detail = add(tf.make({
        text: TEXTS.units.tally(row.hits || 0, row.specials || 0, row.bads || 0),
        size: 24, weight: '500', font: 'body',
        color: C.text, anchor: [0, 0.5], x: left, y: 868,
      }));
      detail.alpha = 0.85;
      if (row.penalties) {
        const against = add(tf.make({
          text: TEXTS.units.against(row.penalties), size: 22, weight: '500', font: 'body',
          color: C.text, anchor: [0, 0.5], x: left, y: 902,
        }));
        against.alpha = 0.78;
      }
    } else {
      add(tf.make({
        text: name, size: this.fitSize(name, 60, region.w - 160), weight: '900',
        color: team.color, anchor: [0, 0.5], x: left, y: 440,
      }));
      add(tf.make({
        text: String(points), size: 200, weight: '900', hollow: C.hollow,
        letterSpacing: 10, anchor: [0, 0.5], x: left - 4, y: 580,
      }));
      const detail = add(tf.make({
        text: TEXTS.winner.points, size: 28, weight: '500', font: 'body',
        color: C.textDim, anchor: [0, 0.5], x: left, y: 736,
      }));
      detail.alpha = 0.9;
      // The loser is told the same three counts as the winner.
      add(tf.make({
        text: TEXTS.units.tally(row.hits || 0, row.specials || 0, row.bads || 0),
        size: 24, weight: '500', font: 'body',
        color: C.textDim, anchor: [0, 0.5], x: left, y: 788,
      })).alpha = 0.9;
      if (row.penalties) {
        const against = add(tf.make({
          text: TEXTS.units.against(row.penalties), size: 22, weight: '500', font: 'body',
          color: C.textDim, anchor: [0, 0.5], x: left, y: 824,
        }));
        against.alpha = 0.8;
      }
    }
  }

  /**
   * One team's text as a centred BAND, for a canvas too narrow for columns.
   *
   * The same content as buildColumn -- pill, name, score, "puntos", tally -- in
   * the same order and the same look, stacked down the band instead of down a
   * column. Offsets are authored for a band of ~626 px (the winner's) and scale
   * with `k` when the band is shorter, which is what a tie's equal halves are.
   */
  buildBand(i, region, row) {
    const cfg = this.cfg;
    const C = cfg.colors;
    const team = this.teams[i];
    if (!team) return;
    const dark = cfg.typeStyle.darkShadow;
    const tf = this.textFactory;
    const points = row.points === undefined ? 0 : row.points;
    const isTie = region.role === 'tie';
    const name = SettingsStore.titleCase(team.name);
    const add = obj => { this.content.addChild(obj); return obj; };
    const cx = this.W / 2;
    const y0 = region.y;
    const maxW = this.W - 80;
    // Text that is only ever one line, shrunk (never grown) to the band's width.
    const line = (opts, alpha) => {
      const t = add(tf.make(opts));
      TextFactory.fitWidth(t, maxW);
      if (alpha) t.alpha = alpha;
      return t;
    };
    const tally = TEXTS.units.tally(row.hits || 0, row.specials || 0, row.bads || 0);

    if (region.role !== 'loser') {
      const k = Math.min(1, region.h / 626);
      const label = tf.make({
        text: isTie ? TEXTS.winner.tie : TEXTS.winner.pill,
        size: 22, weight: '800', font: 'body', letterSpacing: 5,
        color: C.background, anchor: [0.5, 0.5],
      });
      const w = label.width + 56;
      const pill = add(new PIXI.Container());
      const pg = new PIXI.Graphics();
      pg.roundRect(-w / 2, -22, w, 44, 22).fill({ color: C.text });
      pill.addChild(pg, label);
      pill.x = cx;
      pill.y = y0 + 56 * k;

      add(tf.makeStacked({
        text: name, size: this.fitSize(name, 112 * k, maxW), weight: '900',
        color: C.text, anchor: [0.5, 0.5], x: cx, y: y0 + 168 * k,
        shadows: [{ color: dark, dx: 6, dy: 7 }],
      }));
      const score = add(tf.makeStacked({
        text: String(points), size: 300 * k, weight: '900', color: C.text,
        anchor: [0.5, 0.5], x: cx, y: y0 + 358 * k,
        shadows: [{ color: dark, dx: 14, dy: 16 }],
      }));
      TextFactory.fitWidth(score, maxW);
      line({ text: TEXTS.winner.points, size: 30, weight: '500', font: 'body',
             color: C.text, anchor: [0.5, 0.5], x: cx, y: y0 + 506 * k });
      line({ text: tally, size: 24, weight: '500', font: 'body',
             color: C.text, anchor: [0.5, 0.5], x: cx, y: y0 + 552 * k }, 0.85);
      if (row.penalties) {
        line({ text: TEXTS.units.against(row.penalties), size: 22, weight: '500',
               font: 'body', color: C.text, anchor: [0.5, 0.5], x: cx, y: y0 + 586 * k }, 0.78);
      }
    } else {
      add(tf.make({
        text: name, size: this.fitSize(name, 52, maxW), weight: '900',
        color: team.color, anchor: [0.5, 0.5], x: cx, y: y0 + 44,
      }));
      const score = add(tf.make({
        text: String(points), size: 140, weight: '900', hollow: C.hollow,
        letterSpacing: 8, anchor: [0.5, 0.5], x: cx, y: y0 + 126,
      }));
      TextFactory.fitWidth(score, maxW);
      line({ text: TEXTS.winner.points, size: 26, weight: '500', font: 'body',
             color: C.textDim, anchor: [0.5, 0.5], x: cx, y: y0 + 206 }, 0.9);
      line({ text: tally, size: 22, weight: '500', font: 'body',
             color: C.textDim, anchor: [0.5, 0.5], x: cx, y: y0 + 242 }, 0.9);
      if (row.penalties) {
        line({ text: TEXTS.units.against(row.penalties), size: 20, weight: '500',
               font: 'body', color: C.textDim, anchor: [0.5, 0.5], x: cx, y: y0 + 272 }, 0.8);
      }
    }
  }

  /**
   * The largest font size, down from `size`, at which `text` still fits
   * `maxWidth`. The operator can name a team anything up to 16 characters, and
   * at 128 px the long ones would run off the panel.
   */
  fitSize(text, size, maxWidth) {
    const probe = this.textFactory.make({ text: text, size: size, weight: '900', anchor: [0, 0] });
    const w = probe.width;
    probe.destroy();
    if (w <= maxWidth || w === 0) return size;
    return Math.max(24, Math.floor(size * maxWidth / w));
  }

  hide() {
    this.layer.visible = false;
    this.confetti.clear();
  }

  /** @returns 'again' if the button was hit, otherwise null (and the hold resets). */
  handleTap(x, y) {
    const b = this.button;
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return 'again';
    // Any other tap means someone is still here. Reading the result should not
    // be interrupted.
    this.holdRemainingMs = this.cfg.timers.winnerHoldMs;
    return null;
  }

  update(dtMs) {
    this.holdRemainingMs -= dtMs;
    this.confetti.update(dtMs);
  }

  get holdExpired() { return this.holdRemainingMs <= 0; }
}

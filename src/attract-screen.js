/**
 * The idle screen. The title, what a round is, who the teams are, and the
 * start button.
 *
 * The look is the promo video's title and "Tocá rápido" slides put together: the
 * page split into the two teams' tinted halves, the small "EXPERIENCIA ESTILO
 * TOPO" line with a team-coloured dash either side, "Atrapa y ganá" with the
 * middle word in outline and a solid team-coloured copy behind the others, the
 * two-line headline, and a row of pills saying what the next round will be.
 *
 * The "start button" is a BUTTON IN LOOKS ONLY, deliberately: any touch anywhere
 * begins a session, and Game.routeTaps does not hit-test it. "Touch to start"
 * should mean it, and asking someone to find a target on a wall they have not
 * touched yet -- with no cursor and no hover feedback -- is a worse first
 * interaction than the one the game is about. What the shape buys is that it
 * reads as the thing to touch from across a room. It is the results screen's
 * JUGAR DE NUEVO button (a white pill with dark letters) with the title's solid
 * team-coloured copies behind it, and it breathes, with a ripple leaving it like
 * a finger landing.
 *
 * The pills are READ FROM THE SETTINGS, not typed: the seconds, the team count,
 * and a warning that traps are coming only when the bad square will actually
 * appear (SPLIT, switched on). There is no line at the bottom restating the
 * mode, the grid and the logo any more: the pills say what a player needs, and
 * an operator confirms a change by the dashboard's own "Guardado" summary.
 */
class AttractScreen {
  /** Clear space kept at each side of the centred text, px. */
  static get MARGIN() { return 40; }

  /**
   * Vertical positions of the five blocks. Wide canvases keep the shipped
   * numbers. A narrow one (two modules: ~720 px) shrinks the title and headline
   * to fit, which leaves the old gaps too loose, and wraps the pills onto a
   * second row, which would run into the button -- so the stack is pulled up and
   * the button sits clear of the corner captions at y 996.
   */
  static positions(W) {
    // One module (~384 px): the pills wrap onto three rows, so the stack above
    // them, which shrinks the most, gives up the room.
    if (W < 500) return { eyebrow: 190, title: 300, headline: 400, pills: 560, button: 835 };
    return W < 1100
      ? { eyebrow: 200, title: 330, headline: 460, pills: 670, button: 835 }
      : { eyebrow: 236, title: 395, headline: 565, pills: 775, button: 915 };
  }

  constructor(game, cfg, textFactory) {
    this.game = game;
    this.cfg = cfg;
    this.textFactory = textFactory;
    this.layer = new PIXI.Container();
    this.elapsedMs = 0;

    const W = cfg.screen.logicalWidthPx;
    const H = cfg.screen.logicalHeightPx;
    this.W = W;
    this.H = H;

    // The two tinted halves, over the live attract field. Mostly opaque: the
    // field is dimmed to 42% already, but dimming it far enough for white text to
    // read on top would leave nothing worth looking at -- so a tinted page goes
    // behind the words and the moles stay a hint of what is coming.
    this.halves = new PIXI.Graphics();
    this.layer.addChild(this.halves);

    this.teams = SettingsStore.resolveTeams(null, cfg);
    this.backgroundColor = cfg.colors.background;

    // The eyebrow: a dash in team 0's colour, the words, a dash in team 1's.
    this.eyebrow = textFactory.make({
      text: TEXTS.attract.eyebrow, size: 22, weight: '700', font: 'body',
      letterSpacing: 6, x: W / 2, y: AttractScreen.positions(W).eyebrow,
    });
    this.eyebrowLines = new PIXI.Graphics();

    // Rebuilt by setTeams: the stacks' shadows are the teams' colours.
    this.titleRow = new PIXI.Container();
    this.headline = new PIXI.Container();
    this.pills = new PIXI.Container();
    this.captions = new TeamCaptions(game, cfg, textFactory);

    // The start button: ripples behind, the pill (and its stacked copies) on top.
    // Rebuilt with the teams, since the copies are the team colours.
    this.ripples = new PIXI.Graphics();
    this.button = new PIXI.Container();
    this.button.x = W / 2;
    this.button.y = AttractScreen.positions(W).button;

    this.layer.addChild(this.eyebrowLines, this.eyebrow, this.titleRow, this.headline,
                        this.pills, this.captions.layer, this.ripples, this.button);
    this.settings = null;
    this.build();
  }

  /**
   * The operator's team names and colours, and the page colour the halves sit
   * over. Rebuilds everything that wears a team colour.
   */
  setTeams(teams, backgroundColor) {
    this.teams = teams || this.teams;
    if (backgroundColor !== undefined) this.backgroundColor = backgroundColor;
    this.captions.setTeams(this.teams);
    this.build();
  }

  teamColor(i) {
    return this.teams[i] ? this.teams[i].color : this.cfg.colors.textDim;
  }

  /** Everything that depends on the teams, on the settings, or on the wording. */
  build() {
    this.drawHalves();
    // The eyebrow is the one piece of text here that is not rebuilt from
    // scratch, so its words are re-read rather than re-created -- and before
    // the dashes, which are measured from its width.
    this.eyebrow.text = TEXTS.attract.eyebrow;
    this.buildEyebrowLines();
    this.buildTitle();
    this.buildHeadline();
    this.buildPills();
    this.buildButton();
  }

  drawHalves() {
    const g = this.halves;
    g.clear();
    g.rect(0, 0, this.W, this.H).fill({ color: this.backgroundColor, alpha: 0.9 });
    this.teams.slice(0, 2).forEach((team, i) => {
      g.rect(i === 0 ? 0 : this.W / 2, 0, this.W / 2, this.H)
        .fill({ color: team.color, alpha: 0.2 });
    });
  }

  buildEyebrowLines() {
    const g = this.eyebrowLines;
    g.clear();
    // The eyebrow itself shrinks to fit a narrow canvas (two modules are ~720 px
    // wide), and the dashes take whatever room is left, up to the shipped 70.
    TextFactory.fitWidth(this.eyebrow, this.W - 2 * AttractScreen.MARGIN);
    const half = this.eyebrow.width / 2 + 28;
    const y = this.eyebrow.y;
    const len = Math.min(70, this.W / 2 - half - AttractScreen.MARGIN / 2);
    if (len < 16) return;
    g.moveTo(this.W / 2 - half - len, y).lineTo(this.W / 2 - half, y)
      .stroke({ width: 3, color: this.teamColor(0) });
    g.moveTo(this.W / 2 + half, y).lineTo(this.W / 2 + half + len, y)
      .stroke({ width: 3, color: this.teamColor(1) });
  }

  /**
   * "Atrapa y ganá": the first word over a copy in team 0's colour, the last over
   * team 1's, and the middle one OUTLINED. Laid out from the measured widths, so
   * a translation or a different title needs no magic number retuned.
   */
  buildTitle() {
    const T = this.cfg.typeStyle;
    this.titleRow.removeChildren().forEach(c => c.destroy({ children: true }));
    const words = String(TEXTS.title).split(' ');
    const size = 190;
    const gap = size * 0.3;
    const parts = words.map((word, i) => {
      const middle = i === Math.floor(words.length / 2) && words.length > 2;
      const common = { text: word, size: size, weight: '900', anchor: [0, 0.5] };
      if (middle) {
        return this.textFactory.make(Object.assign(common, { hollow: this.cfg.colors.text }));
      }
      const color = i === 0 ? this.teamColor(0) : this.teamColor(1);
      return this.textFactory.makeStacked(Object.assign(common, {
        color: this.cfg.colors.text,
        shadows: [{ color: color, dx: T.stackDx * 1.4, dy: T.stackDy * 1.4 }],
      }));
    });
    const widths = parts.map(p => p.width);
    const total = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, parts.length - 1);
    let x = -total / 2;
    parts.forEach((p, i) => {
      p.x = x;
      p.y = 0;
      this.titleRow.addChild(p);
      x += widths[i] + gap;
    });
    TextFactory.fitWidth(this.titleRow, this.W - 2 * AttractScreen.MARGIN);
    this.titleRow.x = this.W / 2;
    this.titleRow.y = AttractScreen.positions(this.W).title;
  }

  /**
   * "Tocá rápido. / Ganá tu lado.": the second word of the first line in
   * outline, the last two of the second line in the two teams' colours.
   */
  buildHeadline() {
    const T = this.cfg.typeStyle;
    this.headline.removeChildren().forEach(c => c.destroy({ children: true }));
    const lines = TEXTS.attract.headline;
    const size = 82;
    lines.forEach((words, row) => {
      const parts = words.map((word, i) => {
        const common = { text: word, size: size, weight: '900', anchor: [0, 0.5] };
        if (row === 0 && i === words.length - 1) {
          return this.textFactory.make(Object.assign(common, { hollow: this.cfg.colors.text }));
        }
        if (row === 1 && i >= words.length - 2) {
          return this.textFactory.makeStacked(Object.assign(common, {
            color: this.teamColor(i === words.length - 2 ? 0 : 1),
            shadows: [{ color: this.cfg.typeStyle.darkShadow, dx: 3, dy: 4 }],
          }));
        }
        return this.textFactory.makeStacked(Object.assign(common, {
          color: this.cfg.colors.text,
          shadows: [{ color: this.cfg.typeStyle.darkShadow, dx: 3, dy: 4 }],
        }));
      });
      const gap = size * 0.28;
      const total = parts.reduce((a, p) => a + p.width, 0) + gap * (parts.length - 1);
      let x = -total / 2;
      parts.forEach(p => {
        p.x = x;
        p.y = row * (size * 1.08);
        this.headline.addChild(p);
        x += p.width + gap;
      });
    });
    TextFactory.fitWidth(this.headline, this.W - 2 * AttractScreen.MARGIN);
    this.headline.x = this.W / 2;
    this.headline.y = AttractScreen.positions(this.W).headline;
  }

  /** One rounded pill; `filled` makes it a solid red warning. */
  makePill(text, filled) {
    const pill = new PIXI.Container();
    const label = this.textFactory.make({
      text: text, size: 24, weight: '700', font: 'body', letterSpacing: 3,
      color: this.cfg.colors.text,
    });
    const padX = 30;
    const h = 52;
    const w = label.width + padX * 2;
    const bg = new PIXI.Graphics();
    if (filled) {
      bg.roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color: this.cfg.colors.danger });
    } else {
      bg.roundRect(-w / 2, -h / 2, w, h, h / 2)
        .stroke({ width: 2, color: this.cfg.colors.text, alpha: 0.4 });
    }
    pill.addChild(bg, label);
    pill.pillWidth = w;
    return pill;
  }

  buildPills() {
    this.pills.removeChildren().forEach(c => c.destroy({ children: true }));
    const s = this.settings;
    const A = TEXTS.attract;
    const items = [];
    if (s) items.push(this.makePill(A.pillSeconds(s.sessionSeconds), false));
    items.push(this.makePill(A.pillTeams(this.cfg.teams.length), false));
    // Only when it is true: a warning about a bad square that cannot appear would
    // be the one lie on a screen whose job is to be the verification loop.
    const bad = s ? SettingsStore.resolveBad(s, this.cfg) : null;
    if (s && bad.enabled && s.mode === 'split') items.push(this.makePill(A.pillTraps, true));

    // Rows, filled left to right and wrapped when the next pill would pass the
    // margin: on a wide canvas that is one row exactly as before, on two modules
    // it is two. Each row is centred on its own.
    const gap = 22;
    const rowGap = 16;
    const maxW = this.W - 2 * AttractScreen.MARGIN;
    const rows = [[]];
    let used = 0;
    items.forEach(p => {
      const row = rows[rows.length - 1];
      const next = used + (row.length ? gap : 0) + p.pillWidth;
      if (row.length && next > maxW) {
        rows.push([p]);
        used = p.pillWidth;
      } else {
        row.push(p);
        used = next;
      }
    });
    rows.forEach((row, r) => {
      const total = row.reduce((a, p) => a + p.pillWidth, 0) + gap * (row.length - 1);
      let x = -total / 2;
      row.forEach(p => {
        p.x = x + p.pillWidth / 2;
        p.y = r * (52 + rowGap);
        this.pills.addChild(p);
        x += p.pillWidth + gap;
      });
    });
    // Anything still too wide (a long translation in a single pill) shrinks.
    TextFactory.fitWidth(this.pills, maxW);
    this.pills.x = this.W / 2;
    this.pills.y = AttractScreen.positions(this.W).pills;
  }

  /**
   * The start button: a white pill, dark letters, and the two teams' colours as
   * solid copies of the pill behind it, offset down and to the right -- the
   * same trick as the title's letters, so it reads as part of the same set.
   * Same white-and-navy pill as the results screen's button.
   */
  buildButton() {
    const T = this.cfg.typeStyle;
    this.button.removeChildren().forEach(c => c.destroy({ children: true }));
    const label = this.textFactory.make({
      text: TEXTS.attract.prompt, size: 46, weight: '800', letterSpacing: 3,
      color: this.cfg.colors.background,
    });
    const h = 118;
    const w = label.width + 150;
    this.buttonSize = { w, h };

    const copies = [
      { color: this.teamColor(1), dx: T.stackDx * 3, dy: T.stackDy * 3 },
      { color: this.teamColor(0), dx: T.stackDx * 1.5, dy: T.stackDy * 1.5 },
    ];
    copies.forEach(c => {
      const g = new PIXI.Graphics();
      g.roundRect(-w / 2 + c.dx, -h / 2 + c.dy, w, h, h / 2).fill({ color: c.color });
      this.button.addChild(g);
    });
    const face = new PIXI.Graphics();
    face.roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color: this.cfg.colors.text });
    this.button.addChild(face, label);
  }

  /**
   * @param settings  the settings just re-read, for the pills
   * @param notice    unused: the placeholder-logo hint is on the HUD during a
   *                  round, and no longer printed here
   * @param tweener   optional; unused, kept for the caller's sake
   */
  show(settings, notice, tweener) {
    this.elapsedMs = 0;
    this.settings = settings;
    this.buildPills();
    this.layer.visible = true;
  }

  hide() { this.layer.visible = false; }

  update(dtMs) {
    this.elapsedMs += dtMs;
    // A slow pulse rather than a blink: at kiosk distance a blink reads as a
    // fault and a pulse reads as an invitation.
    const period = this.cfg.timers.attractPulseMs;
    const t = (this.elapsedMs % period) / period;
    this.button.scale.set(1 + 0.035 * Easing.pop(t));

    // Two rings leave the button, half a period apart: a finger landing, over and
    // over. They fade as they grow, so they are gone before the next one starts.
    const size = this.buttonSize;
    const g = this.ripples;
    g.clear();
    [0, 0.5].forEach(phase => {
      const p = (t + phase) % 1;
      const grow = Easing.outCubic(p);
      const pad = 8 + 28 * grow;
      g.roundRect(this.button.x - size.w / 2 - pad, this.button.y - size.h / 2 - pad,
                  size.w + pad * 2, size.h + pad * 2, size.h / 2 + pad)
        .stroke({ width: 3, color: this.cfg.colors.text, alpha: 0.5 * (1 - p) });
    });
  }
}

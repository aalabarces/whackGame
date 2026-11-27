/**
 * The top band: one score per team, the clock between them, the
 * placeholder-logo notice, and -- just below the band -- the lead bar.
 *
 * The look is the promo video's: no panel (the band is the page), each team's
 * NAME small and spaced in its colour with its SCORE big and white above a solid
 * offset copy in the same colour, and the clock a RING with the seconds inside.
 *
 * THE BAND STAYS 120 PX. field.hudHeightPx is subtracted by
 * GridGeometry.field() and it is what SettingsStore.limits() derives the
 * cols/rows maxima from, so making the band taller for a second score would
 * silently shrink every mole AND move the dashboard's limits. Everything below
 * fits in the existing band.
 *
 * Text objects are created once and only their `text` property is written, so a
 * frame costs a handful of string assignments rather than a handful of Text
 * constructions.
 *
 * ------------------------------------------------------------------------
 * COLOUR CARRIES IDENTITY, NOT POSITION
 *
 * Both the team's NAME and the shadow behind its SCORE are the team's own
 * colour. That is mandatory in SHARED, where a mole's position on the field
 * means nothing at all and the colour is the only thing connecting it to a
 * number up here. In SPLIT the left team also owns the left half, which
 * reinforces it for free -- but the layout must not be the thing doing the work,
 * or SHARED would be unreadable.
 *
 * A THIRD TEAM would need one line here: the two fixed slots below become a
 * loop over cfg.teams with the clock in the middle. It is not written as that
 * loop today because two slots at the two ends of a 1920 px band is a layout,
 * and three is a different layout rather than the same one with an extra item.
 * Saying so is better than pretending the generality is already there.
 * ------------------------------------------------------------------------
 */
class Hud {
  constructor(game, cfg, textFactory) {
    this.game = game;
    this.cfg = cfg;
    this.layer = new PIXI.Container();

    const W = cfg.screen.logicalWidthPx;
    const H = cfg.field.hudHeightPx;
    this.W = W;
    this.H = H;

    // Two slots, at the two ends of the band. The anchors are what keep the
    // numbers pinned to the outside edges as they grow from 1 to 3 digits.
    // 72 px in from each edge, except on a one-module wall (~384 px), where that
    // would put the names under the clock.
    this.edge = W < 500 ? 24 : 72;
    this.slots = [
      { x: this.edge, anchor: 0 },
      { x: W - this.edge, anchor: 1 },
    ];

    const T = cfg.typeStyle;
    this.names = [];
    this.values = [];
    this.slots.forEach(slot => {
      const name = textFactory.make({
        text: '', size: 20, weight: '700', font: 'body', color: cfg.colors.textDim,
        x: slot.x, y: 26, anchor: [slot.anchor, 0.5], letterSpacing: 4,
      });
      const value = textFactory.makeStacked({
        text: '0', size: 66, weight: 'bold', color: cfg.colors.text,
        x: slot.x, y: 78, anchor: [slot.anchor, 0.5],
        shadows: [{ color: cfg.colors.textDim, dx: T.stackDx, dy: T.stackDy }],
      });
      this.names.push(name);
      this.values.push(value);
      this.layer.addChild(name, value);
    });

    // The clock: a track, a white arc that shortens clockwise, the seconds in
    // the middle.
    this.ring = new PIXI.Graphics();
    this.ringCenter = { x: W / 2, y: H / 2 };
    this.clockValue = textFactory.make({
      text: '0', size: 40, weight: 'bold', color: cfg.colors.text,
      x: this.ringCenter.x, y: this.ringCenter.y + 1,
    });
    this.drawnFraction = null;
    this.drawnRed = null;

    // Unobtrusive, but present: silent degradation is how a kiosk ships with
    // the wrong branding for a week. At the very bottom of the screen, in the
    // margin under the field, so it never crowds the clock.
    this.notice = textFactory.make({
      text: '', size: 16, weight: '500', font: 'body', color: cfg.colors.textDim,
      x: W / 2, y: cfg.screen.logicalHeightPx - 18,
    });
    this.notice.alpha = 0.75;

    /**
     * The lead bar, a full-width line directly BELOW the band.
     *
     * Two numbers 1740 px apart cannot be compared at a glance from two metres,
     * and "who is winning" is the only question a player or a spectator is
     * actually asking. A bar that slides toward the leader answers it in
     * peripheral vision, in the two colours that already mean those teams,
     * without anyone reading a digit. A small white notch marks the split.
     *
     * It draws in the gap GridGeometry.field() leaves under the band
     * (field.insetPx), not inside the band, so the band stays 120 px and no
     * mole or dashboard limit moves. See TeamScores.leadSplit for what it shows.
     */
    this.leadBar = new PIXI.Graphics();
    this.layer.addChild(this.ring, this.clockValue, this.notice, this.leadBar);

    this.teams = [];
    // Team 0's fraction of the bar, eased toward its target. 0.5 = level.
    this.split = 0.5;
    this.drawnSplit = null;
    // The shipped look until Game pushes the operator's.
    this.setTeams(SettingsStore.resolveTeams(null, cfg));
    this.drawRing(1, false);
  }

  /**
   * Point the band at a set of teams.
   *
   * @param teams  SettingsStore.resolveTeams() output: [{key, name, color}], so
   *               the operator's names and colours arrive here and the HUD never
   *               reads CONFIG.palette or STRINGS.teams itself.
   *
   * Called from goAttract and goCountdown rather than being inferred per frame,
   * for the same reason blocksGame's setMode was: the layout must be settled
   * before the first frame of a round is drawn, and a per-frame check would be
   * property writes to answer a question that changes once a session.
   */
  setTeams(teams) {
    this.teams = teams || [];
    const n = Math.min(this.teams.length, this.names.length);
    for (let i = 0; i < this.names.length; i++) {
      const team = this.teams[i];
      const on = i < n && !!team;
      this.names[i].visible = on;
      this.values[i].visible = on;
      if (!on) continue;
      this.names[i].text = team.name;
      this.names[i].style.fill = team.color;
      // A name must not run under the clock: shrink it to the room between its
      // edge and the ring. Never enlarges, so a wide canvas is untouched.
      TextFactory.fitWidth(this.names[i], this.W / 2 - this.edge - this.cfg.hud.ringRadiusPx - 12);
      this.values[i].setShadowColor(0, team.color);
    }
    this.split = 0.5;
    this.drawnSplit = null;
    this.drawLeadBar();
  }

  setNotice(text) {
    this.notice.text = text || '';
  }

  /**
   * The ring: a dim track all the way round, and over it a white arc that starts
   * at twelve o'clock and sweeps clockwise for `fraction` of the circle -- so it
   * is a full ring when the round starts and shortens as time runs out. Red for
   * the last CONFIG.hud.redAtSeconds.
   */
  drawRing(fraction, red) {
    const h = this.cfg.hud;
    const g = this.ring;
    const c = this.ringCenter;
    g.clear();
    g.circle(c.x, c.y, h.ringRadiusPx)
      .stroke({ width: h.ringWidthPx, color: this.cfg.colors.text, alpha: 0.14 });
    const f = Math.max(0, Math.min(1, fraction));
    if (f > 0.004) {
      const start = -Math.PI / 2;
      const color = red ? this.cfg.colors.danger : this.cfg.colors.text;
      if (f >= 0.9995) {
        g.circle(c.x, c.y, h.ringRadiusPx).stroke({ width: h.ringWidthPx, color });
      } else {
        // moveTo first: an arc continues the current path, so without it the
        // pen is wherever the track circle left it and a line is drawn from there.
        g.moveTo(c.x + Math.cos(start) * h.ringRadiusPx, c.y + Math.sin(start) * h.ringRadiusPx);
        g.arc(c.x, c.y, h.ringRadiusPx, start, start + Math.PI * 2 * f)
          .stroke({ width: h.ringWidthPx, color, cap: 'round' });
      }
    }
    this.drawnFraction = fraction;
    this.drawnRed = red;
  }

  drawLeadBar() {
    const g = this.leadBar;
    const h = this.cfg.leadBar.heightPx;
    const mw = this.cfg.leadBar.markerWidthPx;
    const y = this.H;
    const w0 = this.split * this.W;
    const color = i => (this.teams[i] ? this.teams[i].color : this.cfg.colors.textDim);
    g.clear();
    g.rect(0, y, w0, h).fill({ color: color(0) });
    g.rect(w0, y, this.W - w0, h).fill({ color: color(1) });
    // The notch: where the split is. In the video it is a small white block on
    // the bar, so a lead reads as how far it has moved from level.
    g.rect(w0 - mw / 2, y - 1, mw, h + 2).fill({ color: this.cfg.colors.text });
    this.drawnSplit = this.split;
  }

  update(timer, score, dtMs) {
    const seconds = timer.secondsLeft;
    const red = seconds <= this.cfg.hud.redAtSeconds;
    this.clockValue.text = String(seconds);
    // Red for the last seconds -- the digits and the arc together. One of the
    // two state changes in the HUD, and the one a player needs peripheral
    // vision to catch.
    this.clockValue.style.fill = red ? this.cfg.colors.danger : this.cfg.colors.text;
    const fraction = timer.fraction;
    // A tenth of a percent is invisible; the Graphics rebuild is not free.
    if (this.drawnFraction === null || red !== this.drawnRed ||
        Math.abs(fraction - this.drawnFraction) > 0.002) {
      this.drawRing(fraction, red);
    }

    const rows = (score && score.teams) || [];
    for (let i = 0; i < this.values.length; i++) {
      const row = rows[i];
      if (!row) continue;
      this.values[i].text = String(row.points);
      // A negative score gets the alarm colour. The glyphs are white everywhere
      // else, and losing that here is the point: a bare "-3" at a glance is easy
      // to read as "3", and a team that thinks it is winning while losing will
      // not change what it is doing. The shadow keeps the team's identity.
      this.values[i].setColor(row.points < 0 ? this.cfg.colors.danger : this.cfg.colors.text);
    }

    const target = rows.length >= 2
      ? TeamScores.leadSplit(rows[0].points, rows[1].points, this.cfg.leadBar.fullAtDiff)
      : 0.5;
    // Ease rather than jump, so three quick hits read as MOMENTUM -- a bar that
    // snapped would just be a second way of printing the same number.
    const k = Math.min(1, (dtMs || 0) / this.cfg.anim.leadBar.followMs);
    this.split += (target - this.split) * k;
    // Half a pixel: below that the redraw is invisible and the Graphics
    // rebuild is pure cost, every frame, forever.
    if (this.drawnSplit === null ||
        Math.abs(this.drawnSplit - this.split) * this.W > 0.5) {
      this.drawLeadBar();
    }
  }

  set visible(v) { this.layer.visible = v; }

  get visible() { return this.layer.visible; }
}

/**
 * Owns the MoleViews, and draws the SPLIT decoration under them.
 *
 * Where blocksGame's grid-view.js built `cellCount` views up front and ran a
 * refill wipe over all of them, this owns a sparse `Map cell -> MoleView` that
 * grows and shrinks as the round runs. There is no build() over a whole grid
 * and no playRefill at all -- about sixty lines that simply have no counterpart
 * here, because the field never resets mid-round.
 *
 * TWO LISTS, AND THE SECOND ONE IS THE SUBTLE PART. `views` holds the moles
 * that are on the field; `expiring` holds views whose MODEL has already left it
 * but which are still animating out. Keeping them apart is what lets a new mole
 * be planted in a cell whose previous occupant is still visibly fading -- the
 * vacated cooldown makes that rare, but "rare" is not "never", and a single Map
 * keyed by cell would silently drop one of the two.
 *
 * The panels are DRAWN, NOT MODELLED. They have zero effect on hit-testing:
 * SplitField decides ownership by column, TouchResolver works off one
 * continuous geometry, and this file just paints where the halves are. See
 * the header of split-field.js for why there is one grid and not two.
 */
class FieldView {
  constructor(game, layer, cfg) {
    this.game = game;
    this.cfg = cfg;
    this.layer = layer;

    // Decoration under the moles, always. A wash over a mole would tint one
    // team's colour toward the other's, which in SHARED mode is the one thing
    // the whole screen exists to keep apart.
    this.decor = new PIXI.Graphics();
    this.moleLayer = new PIXI.Container();
    // The ring / "+1" bursts, ABOVE the moles: a hit's ring is drawn around the
    // block that is shrinking under it, and must never be covered by a
    // neighbour.
    this.fxLayer = new PIXI.Container();
    layer.addChild(this.decor, this.moleLayer, this.fxLayer);
    this.fx = new HitFx(game, this.fxLayer, cfg);

    /** cell -> MoleView, for moles still on the field. */
    this.views = new Map();
    /** Views whose model has gone but whose animation has not. */
    this.expiring = [];

    this.geometry = null;
    this.texture = null;
    // The operator's picture for the bad square, or null for none.
    this.badTexture = null;
    this.mode = 'shared';
    this.attract = false;
    this.teams = SettingsStore.resolveTeams(null, cfg);
    this.backgroundColor = cfg.colors.background;
    this.field = SettingsStore.resolveField(null, cfg);
  }

  /**
   * Start a round (or an attract field): clear everything, redraw the
   * decoration, plant nothing. Moles arrive one event at a time.
   */
  begin(geometry, texture, mode, teams, badTexture, backgroundColor, field) {
    this.clear();
    if (backgroundColor !== undefined) this.backgroundColor = backgroundColor;
    // The operator's panel (SettingsStore.resolveField), or the shipped one.
    this.field = field || SettingsStore.resolveField(null, this.cfg);
    this.geometry = geometry;
    this.texture = texture;
    this.badTexture = badTexture || null;
    this.mode = mode === 'split' ? 'split' : 'shared';
    // The resolved teams (SettingsStore.resolveTeams), so the half wash wears
    // the operator's colours and not the shipped ones.
    if (teams) this.teams = teams;
    this.drawDecor();
  }

  /**
   * The panels the moles sit on.
   *
   * SPLIT: one rounded panel per team, tinted toward that team's colour
   * (`panelMix` of it over the page background) with `panelGapPx` of page
   * between them -- the promo video's two dark halves. SHARED: one neutral
   * panel, because nobody owns any of it.
   *
   * DRAWN, NOT MODELLED, and under the moles always. A panel is mixed down to a
   * tint far too dark to be mistaken for a mole: at any strength where it
   * competed with them it would stop being a reminder and become a second thing
   * to read.
   *
   * The operator's field colour and opacity (`this.field`) apply to whichever
   * panels there are. In SHARED the colour IS the panel. In SPLIT, a chosen
   * colour replaces the page background as the base the team tint is mixed
   * over, so the halves still read as the two teams'; left unchosen, the tint
   * is over the page as shipped. Opacity lets the background show through.
   */
  drawDecor() {
    const g = this.decor;
    g.clear();
    if (!this.geometry) return;
    const cfg = this.cfg;
    const split = cfg.modes.split;
    const field = this.geometry.field;
    const radius = split.panelRadiusPx;
    const alpha = this.field.alpha;

    if (this.mode !== 'split') {
      g.roundRect(field.x, field.y, field.w, field.h, radius)
        .fill({ color: this.field.color, alpha: alpha });
      return;
    }

    const teamCount = cfg.teams.length;
    const rects = SplitField.regionRects(this.geometry, teamCount, split.neutralColumnOnOdd);
    // Make sure there is page between two neighbours: with an even column count
    // the regions touch, and a panel with no gap is just a wide panel.
    for (let i = 0; i + 1 < rects.length; i++) {
      const a = rects[i];
      const b = rects[i + 1];
      const gap = b.x - (a.x + a.w);
      if (gap < split.panelGapPx) {
        const take = (split.panelGapPx - gap) / 2;
        a.w -= take;
        b.x += take;
        b.w -= take;
      }
    }
    rects.forEach(r => {
      const team = this.teams[r.teamIndex];
      if (!team) return;
      const base = this.field.custom ? this.field.color : this.backgroundColor;
      const color = TextFactory.mixColor(base, team.color, split.panelMix);
      g.roundRect(r.x, r.y, r.w, r.h, radius).fill({ color, alpha });
    });
  }

  viewAt(cell) {
    const v = this.views.get(cell);
    return v === undefined ? null : v;
  }

  /** A mole has just been planted in the model. Show it. */
  plant(mole, tweener) {
    if (!this.geometry) return null;
    const texture = mole.role === MoleModel.ROLE.BAD ? this.badTexture : this.texture;
    const view = new MoleView(this.game, mole, this.geometry, texture, this.cfg);
    // A cell can only be occupied once -- FieldModel.plant throws otherwise --
    // so an existing entry here is a view that outlived its model. Retire it
    // rather than leaking the container.
    const stale = this.views.get(mole.cell);
    if (stale) this.retire(stale, tweener);
    this.views.set(mole.cell, view);
    this.moleLayer.addChild(view.container);
    view.playSpawn(tweener);
    return view;
  }

  /**
   * Move a view out of the field and into the animating-out list.
   *
   * The model is already gone by the time either caller runs, which is what
   * makes this safe: nothing can hit a view that is on its way out.
   */
  detach(cell) {
    const view = this.viewAt(cell);
    if (!view) return null;
    this.views.delete(cell);
    this.expiring.push(view);
    return view;
  }

  retire(view, tweener) {
    const at = this.expiring.indexOf(view);
    if (at !== -1) this.expiring.splice(at, 1);
    view.destroy(tweener);
  }

  /**
   * A mole was collected: it shrinks away and a ring and a label play where it
   * was.
   *
   * @param info  {label, color}: the "+1" and the team's colour. Optional, so a
   *              caller that has neither still gets the block's own animation.
   */
  hit(cell, tweener, info) {
    const view = this.detach(cell);
    if (!view) return;
    view.playHit(tweener, v => this.retire(v, tweener));
    if (info) {
      this.fx.burst(tweener, view.baseX, view.baseY, this.geometry.size, {
        label: info.label, color: info.color, bad: false,
      });
    }
  }

  /** The bad square was touched. It is already gone from the model. */
  bad(cell, tweener, info) {
    const view = this.detach(cell);
    if (!view) return;
    view.playHit(tweener, v => this.retire(v, tweener));
    this.fx.burst(tweener, view.baseX, view.baseY, this.geometry.size, {
      label: info && info.label, color: info && info.color, bad: true,
    });
  }

  /** A mole timed out. */
  expire(cell, tweener) {
    const view = this.detach(cell);
    if (!view) return;
    view.playExpire(tweener, 0, v => this.retire(v, tweener));
  }

  /** An INERT mole was touched. It stays: only the model knows it did nothing. */
  reject(cell, tweener) {
    const view = this.viewAt(cell);
    if (view) view.playReject(tweener);
  }

  /** A TRAP charged. It stays, spent, until its own lifetime runs out. */
  penalty(cell, tweener) {
    const view = this.viewAt(cell);
    if (view) view.playPenalty(tweener);
  }

  /**
   * The end of a round: every surviving mole leaves, left to right.
   *
   * Staggered by COLUMN over a FIXED span, so the sweep is the same length at
   * 2 columns and at 16 -- see stagger.js for why that is a file and not a
   * multiplication. Per column rather than per cell because a column moving
   * together is a cleaner wipe and much cheaper to reason about.
   *
   * The moles are already off the model by the time this runs (PlayController
   * .end), so this is presentation with nothing left to get wrong.
   */
  sweep(tweener) {
    const cols = this.geometry ? this.geometry.cols : 1;
    const span = this.cfg.anim.sweep.spanMs;
    const live = [];
    this.views.forEach(view => live.push(view));
    this.views.clear();
    live.forEach(view => {
      this.expiring.push(view);
      view.playExpire(tweener, Stagger.delayMs(view.col, cols, span),
                      v => this.retire(v, tweener));
    });
    return span + this.cfg.anim.expire.durationMs;
  }

  /**
   * Attract mode: dimmed, breathing harder, never hit-tested.
   *
   * A live field of moles appearing and vanishing at the round's opening tempo
   * is a far better attract loop than a static screen, it costs about six lines
   * (PlayController.updateAttract), and it shows a passer-by what the game is
   * before they touch anything.
   */
  setAttractMode(on) {
    this.attract = on;
    this.layer.alpha = on ? this.cfg.block.attractAlpha : 1;
  }

  update(elapsedS) {
    this.views.forEach(view => view.update(elapsedS, this.attract));
    // Views on their way out are driven entirely by their tween; calling
    // update() on them would fight it for container.scale.
  }

  clear() {
    const tweener = this.game && this.game.tweener;
    this.views.forEach(view => view.destroy(tweener));
    this.views.clear();
    for (let i = 0; i < this.expiring.length; i++) this.expiring[i].destroy(tweener);
    this.expiring.length = 0;
    this.decor.clear();
    this.fx.clear();
  }

  get aliveCount() { return this.views.size; }
}

/**
 * "EQUIPO / Naranja" in the two bottom corners, each in its team's colour.
 *
 * Copied from the promo video's "Tocá rápido" slide, and it replaces the team
 * CHIPS (a swatch and a name side by side in the middle of the screen) on the
 * attract and countdown screens. A corner caption does the same job better: the
 * left team's name sits in the LEFT corner and the right team's in the RIGHT,
 * which in SPLIT is where their halves are, so the screen teaches "which side is
 * mine" by position as well as by colour.
 *
 * Team 0 on the left and team 1 on the right, like the HUD: two teams is a
 * layout, and a third would be a different one.
 */
class TeamCaptions {
  /**
   * @param opts.inset  distance from the screen edge, px
   * @param opts.y      vertical centre of the NAME line; the small word sits above
   */
  constructor(game, cfg, textFactory, opts) {
    this.game = game;
    this.cfg = cfg;
    this.textFactory = textFactory;
    this.layer = new PIXI.Container();
    const o = opts || {};
    this.inset = o.inset === undefined ? 72 : o.inset;
    this.y = o.y === undefined ? cfg.screen.logicalHeightPx - 84 : o.y;
    this.items = [];
    this.setTeams(SettingsStore.resolveTeams(null, cfg));
  }

  /** @param teams SettingsStore.resolveTeams() output: [{key, name, color}] */
  setTeams(teams) {
    this.items.forEach(item => {
      item.small.destroy();
      item.name.destroy();
    });
    this.items = [];
    const W = this.cfg.screen.logicalWidthPx;
    (teams || []).slice(0, 2).forEach((team, i) => {
      const anchorX = i === 0 ? 0 : 1;
      const x = i === 0 ? this.inset : W - this.inset;
      const small = this.textFactory.make({
        text: TEXTS.caption.team, size: 18, weight: '700', font: 'body',
        letterSpacing: 4, anchor: [anchorX, 0.5], x: x, y: this.y - 38,
      });
      const name = this.textFactory.make({
        text: SettingsStore.titleCase(team.name), size: 52, weight: 'bold',
        color: team.color, anchor: [anchorX, 0.5], x: x, y: this.y,
      });
      // A long team name must not run into the other corner's: each caption gets
      // its own half minus the inset and a gap. On a wide canvas that is far more
      // than any name needs, so this only bites on a narrow wall.
      TextFactory.fitWidth(name, W / 2 - this.inset - 24);
      name.anchor.set(anchorX, 0.5);
      this.layer.addChild(small, name);
      this.items.push({ small, name });
    });
  }

  set visible(v) { this.layer.visible = v; }

  get visible() { return this.layer.visible; }
}

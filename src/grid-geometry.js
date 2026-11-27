/**
 * Where a cell is on screen. Nothing about which cells are coloured -- that is
 * grid-generator.js.
 *
 * The split is worth a file each because they have different inputs and
 * different tests, and because the dashboard needs the geometry (to report block
 * size in millimetres before an operator commits to a grid) while having no use
 * for the generation.
 */
class GridGeometry {
  /**
   * @param game  the Game, for the back-reference
   * @param cols  columns, 2..LIMITS
   * @param rows  rows, 2..LIMITS
   * @param cfg   CONFIG
   */
  constructor(game, cols, rows, cfg) {
    this.game = game;
    this.cfg = cfg;
    this.cols = cols;
    this.rows = rows;
    this.cellCount = cols * rows;

    const field = GridGeometry.field(cfg);
    this.field = field;

    // ONE pitch, from the tighter axis. This is what keeps cells square: the
    // constrained axis sets the scale and the looser axis gets the leftover as
    // centring slack. Two pitches would fill the field exactly and give
    // rectangles, which makes a logo-in-a-square look wrong at any aspect but
    // the field's own.
    this.pitch = Math.min(field.w / cols, field.h / rows);
    this.size = this.pitch * (1 - cfg.field.gutterRatio);
    this.half = this.size / 2;

    const gridW = (cols - 1) * this.pitch + this.size;
    const gridH = (rows - 1) * this.pitch + this.size;
    // Origin is the CENTRE of cell 0, not its corner -- every block is drawn
    // from its own centre so it can rotate and scale about it.
    this.originX = field.x + (field.w - gridW) / 2 + this.half;
    this.originY = field.y + (field.h - gridH) / 2 + this.half;
    this.gridW = gridW;
    this.gridH = gridH;
  }

  /** The rectangle the grid is centred in: below the HUD, inset all round. */
  static field(cfg) {
    const inset = cfg.field.insetPx;
    const top = cfg.field.hudHeightPx + inset;
    return {
      x: inset,
      y: top,
      w: cfg.screen.logicalWidthPx - inset * 2,
      h: cfg.screen.logicalHeightPx - top - inset,
    };
  }

  /**
   * Drawn block side, in logical px, for a grid that does not exist yet.
   *
   * Static because the dashboard calls it on every keystroke to show what an
   * operator is about to commit to, and building a whole geometry per keystroke
   * to read one number off it would be silly.
   */
  static blockPx(cols, rows, cfg) {
    if (cols < 1 || rows < 1) return 0;
    const field = GridGeometry.field(cfg);
    const pitch = Math.min(field.w / cols, field.h / rows);
    return pitch * (1 - cfg.field.gutterRatio);
  }

  /** The same figure on the real wall. The number that decides playability. */
  static blockMm(cols, rows, cfg) {
    return GridGeometry.blockPx(cols, rows, cfg) * cfg.screen.mmPerPx;
  }

  /**
   * Largest column count whose blocks still reach cfg.grid.minBlockPx.
   *
   * Derived rather than hard-coded so that changing the HUD height, the inset,
   * the gutter ratio or the tracker's assumed accuracy moves the dashboard's
   * limits with it. A hard-coded 16 would silently become wrong the first time
   * someone made the HUD taller.
   */
  static maxCols(cfg) {
    const field = GridGeometry.field(cfg);
    const minPitch = cfg.grid.minBlockPx / (1 - cfg.field.gutterRatio);
    return Math.max(2, Math.floor(field.w / minPitch));
  }

  static maxRows(cfg) {
    const field = GridGeometry.field(cfg);
    const minPitch = cfg.grid.minBlockPx / (1 - cfg.field.gutterRatio);
    return Math.max(2, Math.floor(field.h / minPitch));
  }

  colOf(index) { return index % this.cols; }

  rowOf(index) { return Math.floor(index / this.cols); }

  indexOf(col, row) { return row * this.cols + col; }

  centerOf(index) {
    return {
      x: this.originX + (index % this.cols) * this.pitch,
      y: this.originY + Math.floor(index / this.cols) * this.pitch,
    };
  }

  /**
   * Which cell is under a logical point, or -1.
   *
   * The gutter is DEAD SPACE: a touch that lands between blocks hits nothing.
   * That is deliberate, not an oversight. Snapping to the nearest block instead
   * would make stray reflections and sleeve edges near the grid fire the reject
   * shake, and with a +/-30 mm tracker there are plenty of those. Requiring the
   * contact to be inside the drawn square means the visual and the hitbox are
   * the same thing, which is the only version a player can learn.
   */
  cellAt(x, y) {
    const col = Math.round((x - this.originX) / this.pitch);
    const row = Math.round((y - this.originY) / this.pitch);
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return -1;
    const cx = this.originX + col * this.pitch;
    const cy = this.originY + row * this.pitch;
    if (Math.abs(x - cx) > this.half || Math.abs(y - cy) > this.half) return -1;
    return row * this.cols + col;
  }

  get blockMm() { return this.size * this.cfg.screen.mmPerPx; }
}

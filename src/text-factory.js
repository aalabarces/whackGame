/**
 * The one place that knows the font stack.
 *
 * Trivially small, and it earns its file: balloonGame/src/ui.js proves the
 * alternative. Its makeText helper is private to that module, so every other
 * file that wanted text either copied it or inlined a PIXI.Text with its own
 * style object -- and the font stack drifts. Five screens here need text.
 *
 * PixiJS v8 note: Text takes a single options object, not (str, style).
 */
class TextFactory {
  constructor(game, cfg) {
    this.game = game;
    this.cfg = cfg;
  }

  /**
   * Two faces, both from ../fonts/ (see the @font-face block in index.html), each
   * with the old system stack behind it so a font that fails to load degrades to
   * what the game always looked like instead of to a serif.
   *
   *   display  Outfit: the scores, the digits, the headlines.
   *   body     DM Sans: the small spaced capitals -- names, pills, captions.
   */
  static get FONT_DISPLAY() { return 'Outfit, Verdana, Geneva, DejaVu Sans, sans-serif'; }

  static get FONT_BODY() { return '"DM Sans", Verdana, Geneva, DejaVu Sans, sans-serif'; }

  /** Kept for the one caller that wants "the" font (the placeholder logo). */
  static get FONT() { return TextFactory.FONT_DISPLAY; }

  /**
   * Make sure both faces are decoded BEFORE any PIXI.Text is built.
   *
   * Pixi renders a Text once, at first use, and does not redraw it when a font
   * arrives later -- so a screen built while the font was still loading would be
   * stuck in the fallback face until its text happened to change. Resolves
   * (never rejects) after at most `timeoutMs`: a missing font file must not stop
   * the game booting, it just falls back.
   */
  static loadFonts(timeoutMs) {
    if (typeof document === 'undefined' || !document.fonts || !document.fonts.load) {
      return Promise.resolve(false);
    }
    const loads = [
      '800 64px Outfit', '900 64px Outfit', '600 24px Outfit',
      '500 20px "DM Sans"', '700 20px "DM Sans"',
    ].map(spec => document.fonts.load(spec).catch(() => []));
    const timeout = new Promise(resolve => setTimeout(() => resolve('timeout'), timeoutMs || 4000));
    return Promise.race([Promise.all(loads), timeout]).then(r => r !== 'timeout');
  }

  /**
   * @param opts.text    string
   * @param opts.size    px
   * @param opts.color   0xRRGGBB, defaults to CONFIG.colors.text
   * @param opts.weight  'normal' | 'bold' | '100'..'900' (the faces are variable)
   * @param opts.font    'display' (default) | 'body'
   * @param opts.hollow  0xRRGGBB: draw the glyphs as an OUTLINE of this colour
   *                     with no fill -- the video's outlined words
   * @param opts.anchor  0..1, defaults to 0.5 (centred, which is what almost
   *                     every call site wants -- text is positioned by where it
   *                     should look centred, not by a corner)
   * @param opts.outline true for the default dark outline, or 0xRRGGBB for a
   *                     specific one. See below for when it is needed.
   *
   * THE OUTLINE, AND WHEN TO ASK FOR ONE
   *
   * Most text in this game sits on a scrim or the HUD panel, so it has a known
   * background and needs no help. Two pieces do not: the death message and the
   * go word are drawn straight over the LIVE GRID, whose colours are chosen at
   * runtime and can be anything in the palette.
   *
   * That is not hypothetical. The death block flashes to white and swells to
   * 1.35 as the run ends, and the red screen flash has faded out by the time the
   * message settles -- so "BLOQUE MORTAL" in near-white was landing on top of a
   * large white block and disappearing into it, at the exact moment the player
   * most needs to read it.
   *
   * An outline rather than a panel or a scrim behind the words: a backing plate
   * would hide the grid the player is trying to look at (the same argument the
   * countdown panel's fade makes), and it only helps where it happens to be,
   * whereas an outline travels with every glyph and works against a background
   * that is not known until runtime.
   *
   * The width scales with the font size, from CONFIG.text.outlineRatio, so a
   * 40 px subtitle and a 132 px headline get outlines that look like the same
   * design decision rather than two unrelated ones.
   */
  make(opts) {
    if (opts.hollow !== undefined) return this.makeHollow(opts);
    const t = new PIXI.Text({
      text: opts.text === undefined ? '' : String(opts.text),
      style: {
        fontFamily: opts.font === 'body' ? TextFactory.FONT_BODY : TextFactory.FONT_DISPLAY,
        fontSize: opts.size || 24,
        fill: opts.color === undefined ? this.cfg.colors.text : opts.color,
        fontWeight: opts.weight === 'bold' ? '800' : (opts.weight || '500'),
        align: opts.align || 'center',
        letterSpacing: opts.letterSpacing || 0,
        stroke: this.outlineStyle(opts),
      },
    });
    this.place(t, opts);
    return t;
  }

  /**
   * Shrink a display object, uniformly, so it is no wider than `maxW`.
   *
   * The screens are authored for 1920 px, but the wall's canvas can be as narrow
   * as ~720 (two modules) -- see client/screen-fit.js. Text laid out from
   * measured widths simply overflows there, so anything that was sized for a wide
   * canvas goes through this. It never ENLARGES, so at 1920 it is a no-op and the
   * shipped look is untouched. The object is scaled about its own origin, which
   * for the centred containers here is the middle, so it stays centred.
   *
   * @returns the scale applied (1 when it already fit)
   */
  static fitWidth(obj, maxW) {
    obj.scale.set(1);
    const w = obj.getLocalBounds().width;
    const s = w > maxW && w > 0 ? maxW / w : 1;
    obj.scale.set(s);
    return s;
  }

  place(obj, opts) {
    const a = opts.anchor === undefined ? 0.5 : opts.anchor;
    if (Array.isArray(a)) obj.anchor.set(a[0], a[1]);
    else obj.anchor.set(a);
    if (opts.x !== undefined) obj.x = opts.x;
    if (opts.y !== undefined) obj.y = opts.y;
    return obj;
  }

  /**
   * Outlined letters, transparent inside: the video's "y" and "rápido.".
   *
   * Returns a SPRITE of the finished word, not a Text, so it cannot be edited
   * afterwards -- rebuild it. It is baked rather than drawn as a stroked Text
   * for a reason you can see: Canvas strokes every CONTOUR of a glyph, and a
   * heavy geometric face is built from overlapping ones (the tail of a "y" runs
   * through the V), so a plain stroked Text shows stray lines inside the
   * letters. Here the word is drawn twice into one texture -- once stroked, then
   * once more filled with the ERASE blend mode -- so everything inside the
   * glyph shape, overlaps included, is cleared and only the outer half of the
   * stroke is left.
   *
   * @param opts.hollow  the outline colour
   */
  makeHollow(opts) {
    const size = opts.size || 24;
    const family = opts.font === 'body' ? TextFactory.FONT_BODY : TextFactory.FONT_DISPLAY;
    const weight = opts.weight === 'bold' ? '800' : (opts.weight || '500');
    const base = {
      fontFamily: family, fontSize: size, fontWeight: weight,
      letterSpacing: opts.letterSpacing || 0,
    };
    // Half of a centred stroke is erased with the fill, so ask for twice the
    // line you want to see.
    const line = Math.max(2, size * 0.026);
    const pad = Math.ceil(line * 2 + 4);
    const text = opts.text === undefined ? '' : String(opts.text);

    const outer = new PIXI.Text({
      text, style: Object.assign({}, base, {
        fill: 0xffffff,
        stroke: { color: 0xffffff, width: line * 2, join: 'round' },
      }),
    });
    const inner = new PIXI.Text({ text, style: Object.assign({}, base, { fill: 0xffffff }) });
    inner.blendMode = 'erase';
    outer.x = pad;
    outer.y = pad;
    // A stroked Text is drawn into a bigger canvas than an unstroked one (it
    // pads for the stroke), so the same glyph lands in a different spot inside
    // each. Without this the erased interior is shifted up and left of the
    // outline it is meant to hollow out.
    inner.x = pad + (outer.width - inner.width) / 2;
    inner.y = pad + (outer.height - inner.height) / 2;

    const holder = new PIXI.Container();
    holder.addChild(outer, inner);
    const texture = this.game.app.renderer.generateTexture({
      target: holder,
      frame: new PIXI.Rectangle(0, 0, outer.width + pad * 2, outer.height + pad * 2),
      resolution: 2,
    });
    holder.destroy({ children: true });

    const sprite = new PIXI.Sprite(texture);
    // The outline's colour is a tint on the white shape.
    sprite.tint = opts.hollow;
    // The texture carries `pad` of margin on each side so the stroke is not
    // clipped; anchoring about the centre keeps the word where it was asked for.
    this.place(sprite, opts);
    return sprite;
  }

  /**
   * Text with solid offset copies behind it: the video's look.
   *
   * @param opts  everything make() takes, plus
   *   shadows  [{color, dx, dy}] BACK to FRONT, e.g. violet at (8, 8) then orange
   *            at (4, 4), so the orange sits between the violet and the glyph.
   *            Pass dx/dy in design px; they scale with nothing, on purpose --
   *            the offset is a design decision per use, not per font size.
   *
   * Returns a StackedText, which quacks like the Text the rest of the code
   * already handles: `.text`, `.x`, `.y`, `.alpha`, `.scale`, `.visible`,
   * `.width`. What it does not have is `.style.fill`; use setColor() instead.
   */
  makeStacked(opts) {
    return new StackedText(this, opts);
  }

  /**
   * The stroke style for an outlined glyph, or null for the usual no outline.
   *
   * `join: 'round'` matters: on a bold face at this width, a mitred join spikes
   * out of the corners of letters like M and K and reads as a rendering fault.
   */
  outlineStyle(opts) {
    if (!opts.outline) return null;
    const size = opts.size || 24;
    return {
      color: opts.outline === true ? this.cfg.colors.background : opts.outline,
      width: Math.max(2, size * this.cfg.text.outlineRatio),
      join: 'round',
    };
  }

  /** Interpolate two 0xRRGGBB colours. Ported from balloonGame/src/render.js. */
  static mixColor(from, to, t) {
    const ch = (a, b) => Math.round(a + (b - a) * t);
    const r = ch((from >> 16) & 0xff, (to >> 16) & 0xff);
    const g = ch((from >> 8) & 0xff, (to >> 8) & 0xff);
    const b = ch(from & 0xff, to & 0xff);
    return (r << 16) | (g << 8) | b;
  }
}

/**
 * A run of text drawn several times at different offsets, back to front. See
 * TextFactory.makeStacked.
 *
 * One Container holding N identical PIXI.Text layers, so a single .text write
 * updates all of them and the group moves, scales, fades and hides as one.
 * Each layer is its own small texture; this is used for a handful of things on
 * screen at once (two scores, the clock digits, a headline), never per particle.
 */
class StackedText extends PIXI.Container {
  constructor(factory, opts) {
    super();
    const o = opts || {};
    const defs = (o.hollow !== undefined ? [] : (o.shadows || [])).map(s => ({
      color: s.color, dx: s.dx, dy: s.dy,
    }));
    defs.push({ color: o.color, dx: 0, dy: 0 });

    this.layers = defs.map(d => {
      const inner = Object.assign({}, o, { color: d.color, x: d.dx, y: d.dy });
      delete inner.shadows;
      // Only the front layer carries an outline: a stroke on the shadows would
      // fatten them into a blob.
      if (d !== defs[defs.length - 1]) { inner.outline = false; }
      const t = factory.make(inner);
      this.addChild(t);
      return t;
    });
    this.front = this.layers[this.layers.length - 1];
    if (o.x !== undefined) this.x = o.x;
    if (o.y !== undefined) this.y = o.y;
  }

  get text() { return this.front.text; }

  set text(value) {
    const v = String(value);
    for (let i = 0; i < this.layers.length; i++) this.layers[i].text = v;
  }

  /** The colour of the glyphs themselves, not the shadows. */
  setColor(color) { this.front.style.fill = color; }

  /** Recolour shadow `i` (0 = furthest back). */
  setShadowColor(i, color) {
    if (this.layers[i] && this.layers[i] !== this.front) this.layers[i].style.fill = color;
  }

  get shadowCount() { return this.layers.length - 1; }

  get textWidth() { return this.front.width; }
}

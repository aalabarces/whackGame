/**
 * Pick the logical canvas for the display this page landed on.
 *
 * WHY THIS EXISTS. Every game here is authored at a logical resolution and its
 * Layout scales the scene to the window. With a FIXED 1920x1080 canvas that is a
 * letterbox on anything that is not 16:9 -- and the wall is built from modular
 * 366x1032 displays joined horizontally, so it is rarely 16:9:
 *
 *   modules   resolution   aspect
 *     1       366 x 1032   0.35   (portrait, best effort)
 *     2       688 x 1032   0.67   (portrait)
 *     3      1098 x 1032   1.06
 *     4      1464 x 1032   1.42
 *     5      1830 x 1032   1.77   (~16:9)
 *   plus the desktop sizes that must keep working: 1920x1080, 1366x768.
 *
 * Two modules at a fixed 16:9 canvas is scale 0.358: a 688x387 picture with
 * black bars above and below. So instead the logical HEIGHT stays 1080 and the
 * logical WIDTH follows the viewport's aspect. The scale then comes out as
 * viewH / 1080, the canvas fills the screen exactly, and nothing about a 16:9
 * display changes (it resolves to 1920 x 1080 as before).
 *
 * Height is the fixed axis on purpose: every game's vertical constants (HUD
 * band, insets, button rows, "y: 915") were authored against 1080, so they stay
 * valid at every width. Only horizontal layout has to adapt.
 *
 * USE (in a game's index.html, after config.js, before `new Game`):
 *
 *     ScreenFit.apply(CONFIG, window);
 *
 * and load client/touch-client.js with data-mapping="stretch", since the canvas
 * now covers the whole screen.
 *
 * Pure and DOM-free apart from apply()'s reads of `win`, so tests/screen-fit.js
 * drives it from Node. A classic script like the rest of the project: a bare
 * top-level class, no module system.
 */
class ScreenFit {
  /** The fixed logical height every game is authored against. */
  static get DESIGN_H() { return 1080; }

  /** The width a 16:9 display resolves to: the original canvas. */
  static get DEFAULT_W() { return 1920; }

  /** One display module, and the standard walls built from them. */
  static get MODULE() { return { widthPx: 366, heightPx: 1032 }; }

  /**
   * The walls actually in use, as measured. Note 688, not 2 x 366: that is the
   * figure of the installed pair, so it is recorded as given.
   */
  static get WALLS() {
    return [
      { modules: 1, widthPx: 366, heightPx: 1032 },
      { modules: 2, widthPx: 688, heightPx: 1032 },
      { modules: 3, widthPx: 1098, heightPx: 1032 },
      { modules: 4, widthPx: 1464, heightPx: 1032 },
      { modules: 5, widthPx: 1830, heightPx: 1032 },
    ];
  }

  /** Within this of 16:9 the canvas snaps to exactly 1920 x 1080. */
  static get SNAP_TOLERANCE() { return 0.01; }

  /** Narrowest and widest canvas; beyond them the Layout letterbox takes over. */
  static get MIN_W() { return 380; }

  static get MAX_W() { return 2400; }

  static roundEven(n) { return Math.round(n / 2) * 2; }

  /**
   * The logical canvas for a viewport of viewW x viewH CSS pixels.
   *
   * @returns {{W:number,H:number,aspect:number,snapped:boolean,clamped:boolean,portrait:boolean}}
   *
   * 16:9 snaps to 1920 rather than to round(1080 * aspect): 1366x768 is 1.7786
   * and would give 1921, and 1830x1032 would give 1915. Both are within a pixel
   * or two of 1920, and landing on the number every game was authored at keeps
   * those displays bit-identical to before. The width is rounded to EVEN so a
   * split down the middle falls on a whole pixel.
   */
  static resolve(viewW, viewH) {
    const H = ScreenFit.DESIGN_H;
    const ok = viewW > 0 && viewH > 0 && isFinite(viewW) && isFinite(viewH);
    if (!ok) {
      return { W: ScreenFit.DEFAULT_W, H, aspect: ScreenFit.DEFAULT_W / H,
               snapped: true, clamped: false, portrait: false };
    }
    const aspect = viewW / viewH;
    const sixteenNine = ScreenFit.DEFAULT_W / H;
    if (Math.abs(aspect / sixteenNine - 1) <= ScreenFit.SNAP_TOLERANCE) {
      return { W: ScreenFit.DEFAULT_W, H, aspect, snapped: true, clamped: false,
               portrait: false };
    }
    const raw = ScreenFit.roundEven(H * aspect);
    const W = Math.min(ScreenFit.MAX_W, Math.max(ScreenFit.MIN_W, raw));
    return { W, H, aspect, snapped: false, clamped: W !== raw, portrait: aspect < 1 };
  }

  /**
   * A test override from a query string: `?screen=688x1032` or `?modules=2`.
   * Lets a desk monitor stand in for any wall without resizing a window.
   * @returns {{w:number,h:number}|null}
   */
  static parseOverride(search) {
    const s = String(search || '');
    const size = /[?&]screen=(\d{2,5})x(\d{2,5})(?:&|$)/.exec(s);
    if (size) return { w: +size[1], h: +size[2] };
    const mod = /[?&]modules=([1-9]\d*)(?:&|$)/.exec(s);
    if (mod) {
      const n = +mod[1];
      const wall = ScreenFit.WALLS.find(x => x.modules === n);
      if (wall) return { w: wall.widthPx, h: wall.heightPx };
      const m = ScreenFit.MODULE;
      return { w: m.widthPx * n, h: m.heightPx };
    }
    return null;
  }

  /**
   * Resolve for this window and write the result into cfg.screen, which every
   * view reads at construction -- so it must run BEFORE the game is built.
   *
   * Reads window.innerWidth/innerHeight, not the renderer's size: at boot the
   * renderer can report a pre-layout size, and a canvas sized from it would be
   * wrong for the whole session.
   *
   * @param opts.heightMm  physical height of the active area, if known; sets
   *   cfg.screen.mmPerPx = heightMm / 1080 so millimetre readouts stay honest.
   */
  static apply(cfg, win, opts) {
    const override = ScreenFit.parseOverride(win && win.location && win.location.search);
    const vw = override ? override.w : (win && win.innerWidth);
    const vh = override ? override.h : (win && win.innerHeight);
    const r = ScreenFit.resolve(vw, vh);
    cfg.screen.logicalWidthPx = r.W;
    cfg.screen.logicalHeightPx = r.H;
    if (opts && opts.heightMm > 0) cfg.screen.mmPerPx = opts.heightMm / r.H;
    r.override = !!override;
    return r;
  }

  /**
   * Leave the resolved size where another page of the same game can read it.
   *
   * A dashboard lives in its own window, so it cannot measure the wall; it reads
   * this. Never throws: blocked storage just means the reader falls back to
   * 1920x1080.
   *
   * @param key  e.g. 'whackgame.screen'
   */
  static remember(win, key, fit) {
    try {
      win.localStorage.setItem(key, JSON.stringify({ w: fit.W, h: fit.H, at: Date.now() }));
      return true;
    } catch (e) { return false; }
  }

  /**
   * The other half of remember(): a dashboard (or any second page) adopts the
   * size the game last booted at, so its limits match the wall's rather than its
   * own window's. Applies it to cfg.screen and returns it, or returns null and
   * leaves cfg alone when nothing valid is stored (-> the shipped 1920x1080).
   */
  static restore(cfg, win, key) {
    try {
      const raw = win.localStorage.getItem(key);
      const v = raw ? JSON.parse(raw) : null;
      if (v && v.h === ScreenFit.DESIGN_H && v.w >= ScreenFit.MIN_W && v.w <= ScreenFit.MAX_W) {
        cfg.screen.logicalWidthPx = v.w;
        cfg.screen.logicalHeightPx = v.h;
        return { W: v.w, H: v.h };
      }
    } catch (e) { /* unreadable or blocked: fall through */ }
    return null;
  }

  /**
   * The canvas is fixed when the game is built, so a window that later changes
   * shape (a kiosk entering fullscreen after load) needs a reload. Debounced,
   * and held off while `isIdle()` is false -- pass one that is true only on a
   * screen where nothing is lost (attract). No-op under a ?screen= / ?modules=
   * override, which deliberately differs from the window.
   *
   * @param fit     what apply() returned
   * @param isIdle  () => boolean; omit when the piece has no state to lose
   */
  static reloadOnReshape(win, fit, isIdle) {
    if (fit.override) return;
    let timer = null;
    const check = () => {
      timer = null;
      if (!ScreenFit.shapeChanged(fit.W, win.innerWidth, win.innerHeight)) return;
      if (!isIdle || isIdle()) win.location.reload();
      else timer = win.setTimeout(check, 2000);
    };
    win.addEventListener('resize', () => {
      if (timer) win.clearTimeout(timer);
      timer = win.setTimeout(check, 500);
    });
  }

  /**
   * Has the viewport changed shape enough that the canvas should be re-derived?
   * Games compare against what they booted with; a few pixels of window chrome
   * must not trigger it, so a change under 3% of the width is ignored.
   */
  static shapeChanged(bootW, viewW, viewH) {
    const W = ScreenFit.resolve(viewW, viewH).W;
    return Math.abs(W - bootW) / bootW > 0.03;
  }
}

// Node (tests) only: a browser has no `module`, so this is inert on the wall.
if (typeof module !== 'undefined' && module.exports) module.exports = ScreenFit;

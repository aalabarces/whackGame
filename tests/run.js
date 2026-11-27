/**
 * Topos -- unit tests. No browser, no dependencies.
 *
 *     node whackGame/tests/run.js
 *
 * Conventions follow blocksGame/tests/run.js and balloonGame/tests/run.js
 * deliberately: the same test/assert helpers, the same PASS/FAIL lines, the
 * same "all N passed" or a failure list and a non-zero exit. Three suites that
 * report differently is three things to learn.
 *
 * Every test here runs against the real src/ files, loaded into a bare vm
 * context by load.js. That context has no window, no document and no
 * localStorage, so it is also the enforcement mechanism for "these files are
 * DOM-free" -- see the comment at the top of load.js.
 *
 * Most of these tests exist to pin a decision, not to check that JavaScript
 * works. Where that is the case the comment says which decision, so a future
 * reader can tell "this is load-bearing" from "this was easy to write".
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { load } = require('./load');

const M = load();
const {
  CONFIG, STRINGS, Rng, Easing, Stagger, StorageProbe, Tween, Tweener,
  GridGeometry, SplitField, SettingsStore, MoleModel, FieldModel, Spawner,
  BadSpawner, TouchResolver, SessionTimer, TeamScores, StateMachine, SoundFx,
} = M;

const SRC_DIR = path.join(__dirname, '..', 'src');

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  PASS  ' + name);
  } catch (err) {
    failures.push({ name, err });
    console.log('  FAIL  ' + name + '\n        ' + (err && err.message));
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

function near(a, b, tol, msg) {
  if (Math.abs(a - b) > (tol === undefined ? 1e-9 : tol)) {
    throw new Error((msg || 'not near') + ': ' + a + ' vs ' + b);
  }
}

function eq(a, b, msg) {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  if (sa !== sb) throw new Error((msg || 'not equal') + ': ' + sa + ' vs ' + sb);
}

function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  if (!threw) throw new Error(msg || 'expected a throw');
}

/** A settings object with overrides applied. */
function settings(over) {
  const s = SettingsStore.DEFAULTS;
  Object.keys(over || {}).forEach(k => { s[k] = over[k]; });
  return s;
}

function memStore() { return StorageProbe.memory(); }

/** A deep copy of CONFIG with a mutator applied, so a test cannot poison the next. */
function cfgWith(mutate) {
  const c = JSON.parse(JSON.stringify(CONFIG));
  if (mutate) mutate(c);
  return c;
}

function source(file) {
  return fs.readFileSync(path.join(SRC_DIR, file), 'utf8');
}

// ============================================================== Rng =======
console.log('\n--- Rng');

test('the same seed produces the same sequence', () => {
  const a = new Rng(12345);
  const b = new Rng(12345);
  for (let i = 0; i < 50; i++) near(a.next(), b.next(), 0, 'draw ' + i);
});

test('next() stays in [0, 1)', () => {
  const r = new Rng(7);
  for (let i = 0; i < 20000; i++) {
    const v = r.next();
    assert(v >= 0 && v < 1, 'out of range: ' + v);
  }
});

test('int(n) stays in [0, n) and covers the whole range', () => {
  const r = new Rng(99);
  const seen = new Set();
  for (let i = 0; i < 20000; i++) {
    const v = r.int(6);
    assert(v >= 0 && v < 6 && Number.isInteger(v), 'bad int: ' + v);
    seen.add(v);
  }
  assert(seen.size === 6, 'only saw ' + seen.size + ' of 6 values');
});

test('int(0) and int(-1) return 0 rather than NaN', () => {
  const r = new Rng(1);
  assert(r.int(0) === 0, 'int(0)');
  assert(r.int(-1) === 0, 'int(-1)');
});

test('fork(salt) gives a stream independent of the parent stream position', () => {
  const parentA = new Rng(4242);
  const parentB = new Rng(4242);
  for (let i = 0; i < 17; i++) parentB.next();   // advance one, not the other
  const a = parentA.fork(3);
  const b = parentB.fork(3);
  for (let i = 0; i < 20; i++) near(a.next(), b.next(), 0, 'fork draw ' + i);
});

// ============================================================ Easing ======
console.log('\n--- Easing');

test('every curve maps 0 to 0 and 1 to 1', () => {
  const curves = {
    linear: Easing.linear,
    inCubic: Easing.inCubic,
    outCubic: Easing.outCubic,
    inOutCubic: Easing.inOutCubic,
    outBack: Easing.outBack(1.4),
  };
  Object.keys(curves).forEach(name => {
    near(curves[name](0), 0, 1e-9, name + '(0)');
    near(curves[name](1), 1, 1e-9, name + '(1)');
  });
});

test('outBack overshoots past 1 then settles', () => {
  // Pinning the reason the hit animation uses it: the mole turns slightly past
  // 90 degrees and springs back, which is what sells the touch on a wall you
  // are standing two metres from.
  const f = Easing.outBack(1.4);
  let peak = 0;
  for (let t = 0; t <= 1.0001; t += 0.005) peak = Math.max(peak, f(t));
  assert(peak > 1.0, 'never overshoots: peak ' + peak);
  assert(peak < 1.2, 'overshoots too far: peak ' + peak);
  near(f(1), 1, 1e-9, 'settles');
});

test('pop peaks at the midpoint and returns to 0', () => {
  near(Easing.pop(0), 0, 1e-9);
  near(Easing.pop(0.5), 1, 1e-9);
  near(Easing.pop(1), 0, 1e-9);
});

test('shake decays to exactly zero at t=1', () => {
  // Load-bearing: the reject animation writes container.x from this, and a
  // non-zero final value would leave the mole permanently off-centre.
  near(Easing.shake(1, 3), 0, 1e-12, 'end');
  for (let t = 0; t <= 1; t += 0.01) {
    assert(Math.abs(Easing.shake(t, 3)) <= 1.0000001, 'out of [-1,1] at ' + t);
  }
});

test('shake actually oscillates the requested number of times', () => {
  let crossings = 0;
  let prev = Easing.shake(0.0001, 3);
  for (let t = 0.0002; t < 0.999; t += 0.0005) {
    const v = Easing.shake(t, 3);
    if ((prev < 0 && v >= 0) || (prev > 0 && v <= 0)) crossings++;
    prev = v;
  }
  assert(crossings === 5, 'expected 5 zero crossings, saw ' + crossings);
});

// =========================================================== Stagger ======
console.log('\n--- Stagger');

test('the first column starts at 0 and the last at the full span', () => {
  near(Stagger.delayMs(0, 8, 420), 0);
  near(Stagger.delayMs(7, 8, 420), 420);
});

test('the span is independent of the column count', () => {
  // THE reason this class exists. A constant per-column delay would make the
  // end-of-round sweep take twice as long on a 16-wide field as on an 8-wide
  // one, and the difference would only show up after someone changed the grid
  // size in the dashboard, far from the code responsible.
  [2, 3, 5, 8, 12, 16].forEach(cols => {
    near(Stagger.delayMs(cols - 1, cols, 420), 420, 1e-9, cols + ' cols');
  });
});

test('a single column has no delay rather than dividing by zero', () => {
  near(Stagger.delayMs(0, 1, 420), 0);
});

test('out-of-range indices clamp instead of extrapolating', () => {
  near(Stagger.delayMs(-3, 8, 420), 0);
  near(Stagger.delayMs(99, 8, 420), 420);
});

// ============================================================= Tween ======
console.log('\n--- Tween / Tweener');

test('a tween delivers 0 first and exactly 1 last', () => {
  const seen = [];
  const t = new Tween({ durationMs: 100, onUpdate: v => seen.push(v) });
  t.advance(30);
  t.advance(1000);
  near(seen[0], 0, 1e-9, 'first');
  near(seen[seen.length - 1], 1, 1e-9, 'last');
});

test('the first ramp frame is 0 even when the frame lands mid-ramp', () => {
  // Without this a mole popping in from scale 0.15 would visibly start at 0.4
  // on a slow frame, which reads as a glitch rather than an animation.
  const seen = [];
  const t = new Tween({ durationMs: 100, onUpdate: v => seen.push(v) });
  t.advance(30);
  near(seen[0], 0, 1e-9, 'first frame');
  assert(seen.length === 2, 'expected 0 then 0.3, got ' + JSON.stringify(seen));
});

test('a delay holds the tween off without consuming ramp time', () => {
  const seen = [];
  const t = new Tween({ durationMs: 100, delayMs: 50, onUpdate: v => seen.push(v) });
  t.advance(49);
  assert(seen.length === 0, 'fired during the delay');
  t.advance(1);
  assert(seen.length > 0, 'did not fire at the end of the delay');
  assert(!t.done, 'completed at the start of the ramp');
  t.advance(100);
  assert(t.done, 'did not complete after delay + duration');
});

test('a zero-duration tween still delivers onUpdate(1)', () => {
  let last = null;
  const t = new Tween({ durationMs: 0, delayMs: 10, onUpdate: v => { last = v; } });
  t.advance(10);
  near(last, 1, 1e-9);
  assert(t.done);
});

test('onComplete fires exactly once', () => {
  let n = 0;
  const t = new Tween({ durationMs: 50, onComplete: () => n++ });
  t.advance(100);
  t.advance(100);
  assert(n === 1, 'fired ' + n + ' times');
});

test('the tweener drops finished tweens', () => {
  const tw = new Tweener(null);
  tw.to({ durationMs: 10, onUpdate: () => {} });
  tw.to({ durationMs: 1000, onUpdate: () => {} });
  assert(tw.count === 2);
  tw.update(20);
  assert(tw.count === 1, 'count ' + tw.count);
});

test('an onComplete may schedule another tween mid-update', () => {
  const tw = new Tweener(null);
  let secondSawZeroFirst = null;
  tw.to({
    durationMs: 10,
    onComplete: () => {
      tw.to({
        durationMs: 10,
        onUpdate: v => { if (secondSawZeroFirst === null) secondSawZeroFirst = v; },
      });
    },
  });
  tw.update(20);
  assert(secondSawZeroFirst === null || secondSawZeroFirst === 0,
    'the new tween was advanced by this frame before seeing 0: ' + secondSawZeroFirst);
  tw.update(20);
  assert(tw.count === 0, 'left ' + tw.count + ' tweens running');
});

test('cancelByTag stops a tween without completing it', () => {
  const tw = new Tweener(null);
  let completed = 0;
  tw.to({ durationMs: 100, tag: 'mole:4', onComplete: () => completed++ });
  tw.to({ durationMs: 100, tag: 'mole:9', onComplete: () => completed++ });
  assert(tw.cancelByTag('mole:4') === 1, 'wrong cancel count');
  tw.update(200);
  assert(completed === 1, 'cancelled tween still completed');
});

test('cancelByTag from inside an onComplete stops tweens in the SAME frame', () => {
  // This is what makes MoleView.destroy() safe. A mole's 340 ms hit tween can
  // still be running when the end-of-round sweep destroys its view, leaving a
  // live tween writing container.scale on a container Pixi has already nulled
  // out -- which throws inside the ticker and stops the game dead.
  const tw = new Tweener(null);
  let victimUpdates = 0;
  tw.to({ durationMs: 10, onComplete: () => tw.cancelByTag('doomed') });
  tw.to({ durationMs: 100, tag: 'doomed', onUpdate: () => { victimUpdates++; } });
  tw.to({ durationMs: 100, tag: 'doomed', onUpdate: () => { victimUpdates++; } });
  tw.update(20);
  assert(victimUpdates === 0, 'cancelled tweens still ran onUpdate ' + victimUpdates + ' times');
  tw.update(200);
  assert(victimUpdates === 0, 'cancelled tweens came back to life');
  assert(tw.count === 0, 'left ' + tw.count + ' tweens running');
});

test('finishAll runs every onComplete', () => {
  const tw = new Tweener(null);
  let completed = 0;
  for (let i = 0; i < 5; i++) tw.to({ durationMs: 1000, onComplete: () => completed++ });
  tw.finishAll();
  assert(completed === 5, 'only ' + completed + ' of 5 completed');
  assert(tw.count === 0);
});

test('finishAll drains tweens scheduled by other onCompletes', () => {
  const tw = new Tweener(null);
  let depth = 0;
  function chain(n) {
    tw.to({ durationMs: 1000, onComplete: () => { depth++; if (n > 0) chain(n - 1); } });
  }
  chain(4);
  tw.finishAll();
  assert(depth === 5, 'drained ' + depth + ' of 5');
  assert(tw.count === 0);
});

test('the end-of-round sweep is the same length at every column count', () => {
  const span = CONFIG.anim.sweep.spanMs;
  const dur = CONFIG.anim.expire.durationMs;
  [2, 8, 16].forEach(cols => {
    near(Stagger.delayMs(cols - 1, cols, span) + dur, span + dur, 1e-9, cols + ' cols');
  });
});

// ============================================== CONFIG decision invariants =
console.log('\n--- config invariants');

/** Every KEY NAME in a tree, arrays walked but their indices not counted. */
function keyNames(node, out) {
  const set = out || new Set();
  if (Array.isArray(node)) {
    node.forEach(v => keyNames(v, set));
  } else if (node && typeof node === 'object') {
    Object.keys(node).forEach(k => { set.add(k); keyNames(node[k], set); });
  }
  return set;
}

test('CONFIG holds no operator setting, and DEFAULTS holds no developer tunable', () => {
  // Decision 10, mechanically enforced, and the pair that matters most in this
  // file. config.js's rule is "if a number appears in both files, one of them
  // is wrong and you will not know which" -- so no KEY NAME may appear in both
  // trees at all. The dashboard owns mode, cols, rows, sessionSeconds and the
  // logo; config.js owns everything else and must have no route to them.
  const banned = ['cols', 'rows', 'sessionSeconds', 'mode', 'logoKey'];
  const inConfig = keyNames(CONFIG);
  banned.forEach(k => {
    assert(!inConfig.has(k), 'CONFIG carries the operator setting "' + k + '"');
  });

  const inDefaults = keyNames(SettingsStore.DEFAULTS);
  const shared = [];
  inDefaults.forEach(k => { if (inConfig.has(k)) shared.push(k); });
  eq(shared, [], 'these key names exist in BOTH config.js and SettingsStore.DEFAULTS');
});

test('a vacated cell stays closed for at least as long as its view fades out', () => {
  // If the cooldown were shorter, a fresh mole would pop in on top of a fading
  // one and the two views would fight over one cell -- with the new one
  // inheriting the old one's dying alpha. There is no way to see that and
  // diagnose it from the wall.
  assert(CONFIG.spawn.vacatedCooldownMs >= CONFIG.anim.expire.durationMs,
    'vacatedCooldownMs ' + CONFIG.spawn.vacatedCooldownMs + ' < expire ' +
    CONFIG.anim.expire.durationMs);
});

/** Rec.601 luminance, 0..255. The weighting the palette comment is quoting. */
function luminance(hex) {
  const r = (hex >> 16) & 0xff, g = (hex >> 8) & 0xff, b = hex & 0xff;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Hue in degrees, 0..360. */
function hue(hex) {
  const r = ((hex >> 16) & 0xff) / 255, g = ((hex >> 8) & 0xff) / 255, b = (hex & 0xff) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

/** The short way round the wheel: 0..180. */
function hueGap(a, b) {
  const d = Math.abs(hue(a) - hue(b)) % 360;
  return d > 180 ? 360 - d : d;
}

test('the team colours cannot be confused with each other or with the UI', () => {
  // In SHARED mode the entire readable content of the field is "which of two
  // colours is this", so a pair that reads as one colour at kiosk distance or
  // under a common colour-vision deficiency is not a hard game, it is a broken
  // one. Teal (palette 7) lands within 1 luminance point of orange and blue
  // (4) within 18; this pins the pair that was chosen instead.
  const colors = CONFIG.teams.map(t => CONFIG.palette[t.paletteIndex]);
  assert(colors.length >= 2, 'fewer than two teams');
  for (let i = 0; i < colors.length; i++) {
    for (let j = i + 1; j < colors.length; j++) {
      const dl = Math.abs(luminance(colors[i]) - luminance(colors[j]));
      assert(dl >= 35, 'teams ' + i + '/' + j + ' differ by only ' +
             dl.toFixed(1) + ' luminance');
      assert(hueGap(colors[i], colors[j]) >= 90, 'teams ' + i + '/' + j +
             ' are only ' + hueGap(colors[i], colors[j]).toFixed(0) + ' deg apart in hue');
    }
  }
  // Neither may be a colour the UI has already spoken for: danger is the
  // last-five-seconds clock and a negative score, accent is the clock, the
  // JUGAR DE NUEVO button and every highlight on the screen.
  colors.forEach((c, i) => {
    assert(c !== CONFIG.colors.danger, 'team ' + i + ' is colors.danger');
    assert(c !== CONFIG.colors.accent, 'team ' + i + ' is colors.accent');
  });
});

test('the reject and penalty animations stay inside the gutter at the tightest field', () => {
  // Both animations move a mole toward a neighbour, so at the smallest legal
  // cell they must not close the gap. Measured at the PEAK of the real curves
  // rather than from the raw amplitudes, because Easing.shake's decay and the
  // penalty's squash both pull the moving edge back -- taking the raw numbers
  // would fail a design that is actually correct.
  const cols = GridGeometry.maxCols(CONFIG);
  const rows = GridGeometry.maxRows(CONFIG);
  const g = new GridGeometry(null, cols, rows, CONFIG);
  const gutter = g.pitch - g.size;

  const a = CONFIG.anim.reject;
  let shakePeak = 0;
  for (let t = 0; t <= 1; t += 0.001) {
    shakePeak = Math.max(shakePeak, Math.abs(Easing.shake(t, a.cycles)));
  }
  const rejectEdge = a.amplitudePx * shakePeak;
  assert(rejectEdge <= gutter, 'a shaking mole overlaps its neighbour by ' +
         (rejectEdge - gutter).toFixed(2) + ' px at ' + cols + 'x' + rows);

  const p = CONFIG.anim.penalty;
  let penaltyEdge = 0;
  for (let t = 0; t <= 1; t += 0.001) {
    const pop = Easing.pop(t);
    penaltyEdge = Math.max(penaltyEdge, p.dropPx * pop - p.squashPeak * pop * (g.size / 2));
  }
  assert(penaltyEdge <= gutter, 'a penalised mole overlaps its neighbour by ' +
         (penaltyEdge - gutter).toFixed(2) + ' px at ' + cols + 'x' + rows);
});

test('the ramp only ever makes a round faster', () => {
  // `end` is where a round finishes, so an end above start would mean the game
  // got EASIER as the clock ran down. Both curves move together by design --
  // see the note in CONFIG.ramp about why crowding is not on this knob.
  assert(CONFIG.ramp.intervalMs.end <= CONFIG.ramp.intervalMs.start, 'interval');
  assert(CONFIG.ramp.lifetimeMs.end <= CONFIG.ramp.lifetimeMs.start, 'lifetime');
  assert(CONFIG.ramp.intervalMs.end > 0 && CONFIG.ramp.lifetimeMs.end > 0, 'positive');
});

test('a special is worth more than an ordinary mole and lives less long', () => {
  assert(CONFIG.points.special > CONFIG.points.normal, 'a special is not worth more');
  assert(CONFIG.special.lifetimeScale < 1, 'a special is not shorter-lived');
  assert(CONFIG.special.lifetimeScale > 0, 'a special has no life at all');
});

test('every mode in modeOrder exists, and every mode is reachable', () => {
  CONFIG.modeOrder.forEach(k => assert(CONFIG.modes[k], k + ' is in modeOrder but not in modes'));
  Object.keys(CONFIG.modes).forEach(k => {
    assert(CONFIG.modeOrder.indexOf(k) !== -1, k + ' is a mode the dashboard cannot pick');
  });
});

test('the shipped split policy is one the spawner implements', () => {
  const legal = ['never-spawn', 'ignore', 'opponent-scores', 'self-penalty'];
  assert(legal.indexOf(CONFIG.modes.split.opponentBlockPolicy) !== -1,
    'unknown opponentBlockPolicy: ' + CONFIG.modes.split.opponentBlockPolicy);
});

// ====================================================== GridGeometry ======
console.log('\n--- GridGeometry');

test('cells are square at every legal grid size', () => {
  const maxC = GridGeometry.maxCols(CONFIG);
  const maxR = GridGeometry.maxRows(CONFIG);
  for (let c = 2; c <= maxC; c++) {
    for (let r = 2; r <= maxR; r++) {
      const g = new GridGeometry(null, c, r, CONFIG);
      const a = g.centerOf(0);
      const b = g.centerOf(1);
      const d = g.centerOf(c);
      near(b.x - a.x, d.y - a.y, 1e-9, 'pitch differs by axis at ' + c + 'x' + r);
      assert(g.size > 0, 'zero size at ' + c + 'x' + r);
    }
  }
});

test('the grid is centred in the field on both axes', () => {
  const g = new GridGeometry(null, 8, 4, CONFIG);
  const f = g.field;
  const leftGap = (g.originX - g.half) - f.x;
  const rightGap = (f.x + f.w) - (g.originX + (g.cols - 1) * g.pitch + g.half);
  const topGap = (g.originY - g.half) - f.y;
  const bottomGap = (f.y + f.h) - (g.originY + (g.rows - 1) * g.pitch + g.half);
  near(leftGap, rightGap, 1e-6, 'horizontal');
  near(topGap, bottomGap, 1e-6, 'vertical');
});

test('the field sits below the HUD and is inset all round', () => {
  // The HUD band stays 120 px, and this is the test that says why: field()
  // subtracts it and limits() derives the cols/rows maxima from what is left,
  // so a taller band for a second score would silently shrink every mole AND
  // move the dashboard's limits.
  const f = GridGeometry.field(CONFIG);
  assert(f.y >= CONFIG.field.hudHeightPx, 'field overlaps the HUD');
  near(f.x, CONFIG.field.insetPx, 1e-9);
  near(f.x + f.w, CONFIG.screen.logicalWidthPx - CONFIG.field.insetPx, 1e-9);
  near(f.y + f.h, CONFIG.screen.logicalHeightPx - CONFIG.field.insetPx, 1e-9);
  assert(CONFIG.field.hudHeightPx === 120, 'the HUD band moved; see hud.js');
});

test('cellAt round-trips centerOf for every cell', () => {
  const g = new GridGeometry(null, 11, 6, CONFIG);
  for (let i = 0; i < g.cellCount; i++) {
    const c = g.centerOf(i);
    assert(g.cellAt(c.x, c.y) === i, 'cell ' + i + ' did not round-trip');
  }
});

test('the gutter is dead space, not snapped to a neighbour', () => {
  const g = new GridGeometry(null, 8, 4, CONFIG);
  const a = g.centerOf(0);
  const b = g.centerOf(1);
  const midX = (a.x + b.x) / 2;
  assert(g.cellAt(midX, a.y) === -1, 'a gutter point hit a mole');
  assert(g.cellAt(a.x + g.half + 1, a.y) === -1, 'just outside the square hit it');
  assert(g.cellAt(a.x + g.half - 1, a.y) === 0, 'just inside the square missed it');
});

test('the maxima are exactly the largest grids meeting the mole-size floor', () => {
  const maxC = GridGeometry.maxCols(CONFIG);
  const maxR = GridGeometry.maxRows(CONFIG);
  assert(GridGeometry.blockPx(maxC, 2, CONFIG) >= CONFIG.grid.minBlockPx,
    'max cols is already too small');
  assert(GridGeometry.blockPx(maxC + 1, 2, CONFIG) < CONFIG.grid.minBlockPx,
    'one more column would still fit: maxCols is too conservative');
  assert(GridGeometry.blockPx(2, maxR, CONFIG) >= CONFIG.grid.minBlockPx,
    'max rows is already too small');
  assert(GridGeometry.blockPx(2, maxR + 1, CONFIG) < CONFIG.grid.minBlockPx,
    'one more row would still fit: maxRows is too conservative');
  // The derivation blocksGame arrived at, unchanged because the band is.
  assert(maxC === 16 && maxR === 8, 'the maxima moved: ' + maxC + 'x' + maxR);
});

test('blockMm agrees between the static and instance forms', () => {
  const g = new GridGeometry(null, 8, 4, CONFIG);
  near(g.blockMm, GridGeometry.blockMm(8, 4, CONFIG), 1e-9);
  assert(g.blockMm > 100, 'default moles are only ' + g.blockMm.toFixed(0) + ' mm');
});

// ========================================================= SplitField =====
console.log('\n--- SplitField');

test('both teams get the same number of columns at every legal width', () => {
  // The whole reason this is a file. `col < cols / 2` looks like a column split
  // and hands the extra column to one team at every odd width -- an unfair
  // field an operator would have no way of noticing they had configured.
  for (let cols = 2; cols <= 16; cols++) {
    const a = SplitField.columnsFor(0, cols, 2, true);
    const b = SplitField.columnsFor(1, cols, 2, true);
    assert(a.length === b.length, cols + ' cols: ' + a.length + ' vs ' + b.length);
    assert(a.length === Math.floor(cols / 2), cols + ' cols: got ' + a.length);
  }
});

test('the columns are ascending, contiguous and never shared', () => {
  for (let cols = 2; cols <= 16; cols++) {
    const a = SplitField.columnsFor(0, cols, 2, true);
    const b = SplitField.columnsFor(1, cols, 2, true);
    eq(a, a.slice().sort((x, y) => x - y), cols + ' cols: team 0 is not ascending');
    eq(b, b.slice().sort((x, y) => x - y), cols + ' cols: team 1 is not ascending');
    a.forEach(c => assert(b.indexOf(c) === -1, cols + ' cols: column ' + c + ' is shared'));
    assert(a[a.length - 1] < b[0], cols + ' cols: the halves interleave');
  }
});

test('an odd width leaves exactly one column unowned, in the middle', () => {
  for (let cols = 3; cols <= 15; cols += 2) {
    const unowned = [];
    for (let c = 0; c < cols; c++) {
      if (SplitField.ownerOfColumn(c, cols, 2, true) === -1) unowned.push(c);
    }
    eq(unowned, [(cols - 1) / 2], cols + ' cols: wrong neutral column');
    assert(SplitField.neutralCount(cols, 2, true) === 1, cols + ' cols: neutralCount');
  }
});

test('an even width has no neutral column at all', () => {
  for (let cols = 2; cols <= 16; cols += 2) {
    assert(SplitField.neutralCount(cols, 2, true) === 0, cols + ' cols');
    for (let c = 0; c < cols; c++) {
      assert(SplitField.ownerOfColumn(c, cols, 2, true) !== -1, cols + ' cols, col ' + c);
    }
  }
});

test('ownerOfColumn agrees with columnsFor for every column, 2..16', () => {
  // Two ways of asking the same question, so they are checked against each
  // other rather than each being checked against a hand-written expectation.
  for (let cols = 2; cols <= 16; cols++) {
    const lists = [SplitField.columnsFor(0, cols, 2, true),
                   SplitField.columnsFor(1, cols, 2, true)];
    for (let c = 0; c < cols; c++) {
      const owner = SplitField.ownerOfColumn(c, cols, 2, true);
      const byList = lists[0].indexOf(c) !== -1 ? 0 : (lists[1].indexOf(c) !== -1 ? 1 : -1);
      assert(owner === byList, cols + ' cols, col ' + c + ': ' + owner + ' vs ' + byList);
    }
  }
  assert(SplitField.ownerOfColumn(-1, 8, 2, true) === -1, 'negative column');
  assert(SplitField.ownerOfColumn(8, 8, 2, true) === -1, 'past the last column');
});

test('three teams still get equal columns, with symmetric neutral stripes', () => {
  // Decision 11: a third team is a config change. Pinned here so "two" never
  // becomes load-bearing arithmetic somewhere in this file.
  [6, 7, 8, 9, 12].forEach(cols => {
    const per = SplitField.columnsPerTeam(cols, 3);
    for (let t = 0; t < 3; t++) {
      assert(SplitField.columnsFor(t, cols, 3, true).length === per,
             cols + ' cols, team ' + t);
    }
    assert(per * 3 + SplitField.neutralCount(cols, 3, true) === cols, cols + ' cols: lost a column');
  });
});

test('the divider sits on the midline, and on the neutral column when there is one', () => {
  const even = new GridGeometry(null, 8, 4, CONFIG);
  const xs = SplitField.dividerXs(even, 2, true);
  assert(xs.length === 1, 'expected one divider, got ' + xs.length);
  near(xs[0], (even.centerOf(3).x + even.centerOf(4).x) / 2, 1e-6, 'even midline');

  const odd = new GridGeometry(null, 7, 4, CONFIG);
  const oddXs = SplitField.dividerXs(odd, 2, true);
  near(oddXs[0], odd.centerOf(3).x, 1e-6, 'the divider is not on the neutral column');
});

test('the half washes tile the field with no gap and no overlap', () => {
  const g = new GridGeometry(null, 8, 4, CONFIG);
  const rects = SplitField.regionRects(g, 2, true);
  assert(rects.length === 2, 'expected two regions');
  near(rects[0].x, g.field.x, 1e-6, 'the left wash stops short of the wall');
  near(rects[1].x + rects[1].w, g.field.x + g.field.w, 1e-6, 'the right wash stops short');
  near(rects[0].x + rects[0].w, rects[1].x, 1e-6, 'the two washes do not meet');
});

// ========================================================== MoleModel =====
console.log('\n--- MoleModel');

const ROLE = MoleModel.ROLE;

function mole(over) {
  const plan = Object.assign({
    cell: 5, teamIndex: 0, special: false, lifetimeMs: 1000,
    role: ROLE.SCORE, chargeTeam: -1, points: 1,
  }, over || {});
  return new MoleModel(null, plan, CONFIG);
}

test('expired flips exactly at zero, not before', () => {
  const m = mole({ lifetimeMs: 100 });
  m.tick(99);
  assert(!m.expired, 'expired with 1 ms left');
  m.tick(1);
  assert(m.expired, 'did not expire at exactly 0');
});

test('a TRAP charges once and is spent forever', () => {
  // The bound the whole penalty argument rests on: the worst a round can lose
  // to tracker false positives is one point per trap planted.
  const m = mole({ role: ROLE.TRAP, chargeTeam: 1, points: 0 });
  assert(m.consume() === true, 'first charge refused');
  for (let i = 0; i < 20; i++) assert(m.consume() === false, 'charged again on try ' + i);
});

test('a spent trap is no longer live, so the view stops breathing', () => {
  // Breathing means "this will still do something if you touch it". A mole
  // that is visibly alive but inert is a lie the player will act on.
  const m = mole({ role: ROLE.TRAP, chargeTeam: 1 });
  assert(m.live === true, 'not live to begin with');
  m.consume();
  assert(m.live === false, 'a spent trap is still breathing');
});

test('only a TRAP can be consumed', () => {
  assert(mole({ role: ROLE.SCORE }).consume() === false, 'a SCORE mole charged');
  assert(mole({ role: ROLE.INERT }).consume() === false, 'an INERT mole charged');
});

test('warning is true only in the last warnFraction of a life', () => {
  const f = CONFIG.expiry.warnFraction;
  const m = mole({ lifetimeMs: 1000 });
  m.tick(1000 * (1 - f) - 1);
  assert(!m.warning, 'warned too early');
  m.tick(2);
  assert(m.warning, 'did not warn inside the last ' + f);
  m.tick(10000);
  assert(!m.warning, 'an expired mole is still warning');
});

test('a special is an ordinary SCORE mole, not a fourth role', () => {
  // Marking it as its own role would put a mode check back into registerHit --
  // the exact thing block-model.js rules against.
  const m = mole({ special: true, points: CONFIG.points.special });
  assert(m.role === ROLE.SCORE, 'a special has role ' + m.role);
  assert(m.special === true, 'lost the special flag');
  assert(m.points === CONFIG.points.special, 'a special is worth ' + m.points);
});

test('a mole takes its colour from its team, by palette INDEX', () => {
  CONFIG.teams.forEach((team, i) => {
    assert(mole({ teamIndex: i }).color === CONFIG.palette[team.paletteIndex],
           'team ' + i + ' has the wrong colour');
  });
});

// ========================================================= FieldModel =====
console.log('\n--- FieldModel');

test('registerHit on an EMPTY cell returns null, not "reject"', () => {
  // blocksGame shook an INERT block because there WAS a block there. Here a
  // touch on bare background and a touch on an empty cell are the same event,
  // and the answer to "did the wall see me" is pointer-overlay.js.
  const f = new FieldModel(null);
  assert(f.registerHit(3, 0, CONFIG) === null, 'an empty cell rejected');
});

test('registerHit takes no mode and no team argument', () => {
  // Decision 4, mechanically. The lidar gives no per-finger team identity, so
  // a registerHit that took a team would be asking a question the hardware
  // cannot answer and every caller would have to invent a plausible lie.
  assert(FieldModel.prototype.registerHit.length === 3,
    'registerHit takes ' + FieldModel.prototype.registerHit.length + ' arguments');
  const body = source('field-model.js').split('registerHit(cell, nowMs, cfg) {')[1];
  assert(body, 'registerHit changed shape');
  const upTo = body.split('\n  }')[0];
  assert(!/\bmode\b/.test(upTo), 'registerHit now branches on the mode');
  assert(!/\bpolicy\b/i.test(upTo), 'registerHit now knows about the split policy');
  assert(!/\bteamIndex\b/.test(upTo), 'registerHit now reads a team');
});

test('a SCORE mole scores under BOTH modes, because nothing asks which', () => {
  ['split', 'shared'].forEach(mode => {
    const f = new FieldModel(null);
    f.plant(mole({ cell: 7, teamIndex: 1 }));
    // The mode is not passed anywhere. That IS the test.
    assert(f.registerHit(7, 0, CONFIG) === 'hit', mode + ': did not score');
  });
});

test('a collected mole leaves the field in the same call', () => {
  const f = new FieldModel(null);
  f.plant(mole({ cell: 7 }));
  assert(f.registerHit(7, 0, CONFIG) === 'hit', 'first hit');
  assert(f.moleAt(7) === null, 'the mole is still on the field');
  assert(f.registerHit(7, 0, CONFIG) === null, 'scored twice');
});

test('a TRAP returns penalty once, then nothing, and stays on the field', () => {
  const f = new FieldModel(null);
  f.plant(mole({ cell: 2, role: ROLE.TRAP, chargeTeam: 0 }));
  assert(f.registerHit(2, 0, CONFIG) === 'penalty', 'no penalty');
  assert(f.registerHit(2, 0, CONFIG) === null, 'charged twice');
  assert(f.moleAt(2) !== null, 'a spent trap left the field early');
});

test('an INERT mole rejects once, then waits out its cooldown', () => {
  // A hand resting near a gutter edge has a centroid that jitters in and out of
  // the cell, re-triggering the edge detector. Without the cooldown the mole
  // buzzes continuously.
  const f = new FieldModel(null);
  f.plant(mole({ cell: 4, role: ROLE.INERT }));
  const cool = CONFIG.anim.reject.cooldownMs;
  assert(f.registerHit(4, 1000, CONFIG) === 'reject', 'no shake');
  assert(f.registerHit(4, 1000 + cool - 1, CONFIG) === null, 'shook inside the cooldown');
  assert(f.registerHit(4, 1000 + cool, CONFIG) === 'reject', 'never shook again');
});

test('update reports each expired mole exactly once and removes it in the same call', () => {
  // The invariant vacatedCooldownMs rests on: a mole cannot be hit while its
  // view is animating out, because the model is already gone.
  const f = new FieldModel(null);
  f.plant(mole({ cell: 1, lifetimeMs: 100 }));
  f.plant(mole({ cell: 2, lifetimeMs: 300 }));
  eq(f.update(100).map(m => m.cell), [1], 'first harvest');
  assert(f.moleAt(1) === null, 'the expired mole is still there');
  eq(f.update(100).map(m => m.cell), [], 'reported twice');
  eq(f.update(200).map(m => m.cell), [2], 'second harvest');
  assert(f.aliveCount === 0, 'the field did not empty');
});

test('planting into an occupied cell throws', () => {
  // Two models on one cell means two MoleViews fighting over one container, and
  // a hit that resolves to whichever the Map happened to hold. A spawner bug
  // that produced it would otherwise be an occasional flicker nobody could
  // reproduce.
  const f = new FieldModel(null);
  f.plant(mole({ cell: 9 }));
  throws(() => f.plant(mole({ cell: 9 })), 'a second mole was planted on cell 9');
});

test('aliveFor and occupiedCells report what is actually on the field', () => {
  const f = new FieldModel(null);
  f.plant(mole({ cell: 9, teamIndex: 0 }));
  f.plant(mole({ cell: 3, teamIndex: 1 }));
  f.plant(mole({ cell: 5, teamIndex: 0 }));
  assert(f.aliveFor(0) === 2, 'team 0: ' + f.aliveFor(0));
  assert(f.aliveFor(1) === 1, 'team 1: ' + f.aliveFor(1));
  eq(f.occupiedCells(), [3, 5, 9], 'occupiedCells is not ascending');
});

// ============================================================ Spawner =====
console.log('\n--- Spawner');

/** An Rng that counts how much of the stream was consumed. */
class CountingRng {
  constructor(seed) { this.inner = new Rng(seed); this.draws = 0; }
  next() { this.draws += 1; return this.inner.next(); }
  int(n) { this.draws += 1; return this.inner.int(n); }
  get state() { return this.inner.state; }
}

function spawner(cfg, over) {
  const sp = new Spawner(null, cfg);
  sp.reset(new Rng(9876), settings(Object.assign({ mode: 'shared' }, over || {})), cfg);
  return sp;
}

function ctxOf(field, blocked, timer) {
  return { field: field || new FieldModel(null), blocked: blocked || new Set(), timer: timer || null };
}

/** Run until the next event fires, or give up. Returns the plans. */
function nextEvent(sp, ctx, dtMs, maxFrames) {
  const dt = dtMs || 50;
  for (let i = 0; i < (maxFrames || 400); i++) {
    const plans = sp.update(dt, ctx);
    if (plans.length) return plans;
  }
  return [];
}

test('an event is a whole pair or nothing at all', () => {
  // Pair atomicity: the on-screen count per team is then equal at every instant
  // by construction rather than by a balancing heuristic.
  const sp = spawner(CONFIG);
  const ctx = ctxOf();
  let events = 0;
  for (let i = 0; i < 2000; i++) {
    const plans = sp.update(16, ctx);
    if (plans.length === 0) continue;
    events += 1;
    assert(plans.length === CONFIG.teams.length,
      'an event produced ' + plans.length + ' plans');
    eq(plans.map(p => p.teamIndex), CONFIG.teams.map((_t, i2) => i2), 'one per team, in order');
  }
  assert(events > 10, 'only ' + events + ' events in 32 seconds');
});

test('a successful event consumes exactly teamCount + 1 draws', () => {
  // The GridGenerator.pickPercent doctrine: one cell per team plus one for the
  // next interval's jitter, unconditionally, so a seeded expectation does not
  // depend on which mode or policy happened to be active.
  const sp = spawner(CONFIG);
  const counting = new CountingRng(5);
  sp.rng = counting;
  const ctx = ctxOf();
  const plans = nextEvent(sp, ctx);
  assert(plans.length === CONFIG.teams.length, 'no event');
  assert(counting.draws === CONFIG.teams.length + 1,
    'consumed ' + counting.draws + ' draws, expected ' + (CONFIG.teams.length + 1));
});

test('an ABANDONED event consumes exactly zero draws', () => {
  // The hazard this file's header is organised around. An event that cannot be
  // completed must leave the stream untouched, or how far the random stream
  // advances depends on how many hands happened to be resting on the wall.
  const sp = spawner(CONFIG);
  const counting = new CountingRng(5);
  sp.rng = counting;
  const blocked = new Set();
  for (let c = 0; c < 8 * 4; c++) blocked.add(c);
  const before = counting.state;
  for (let i = 0; i < 200; i++) sp.update(50, ctxOf(null, blocked));
  assert(counting.draws === 0, 'an abandoned event drew ' + counting.draws + ' times');
  assert(counting.state === before, 'the rng state moved');
  assert(sp.skipped > 0, 'nothing was actually skipped');
});

test('a full field abandons the event rather than half-spawning', () => {
  const cfg = cfgWith(c => { c.spawn.maxAlivePerTeam = 1; });
  const sp = spawner(cfg);
  const field = new FieldModel(null);
  field.plant(new MoleModel(null, { cell: 0, teamIndex: 0, lifetimeMs: 1e9,
                                    role: ROLE.SCORE, points: 1 }, cfg));
  const ctx = ctxOf(field);
  for (let i = 0; i < 200; i++) {
    assert(sp.update(50, ctx).length === 0, 'spawned past maxAlivePerTeam');
  }
  assert(sp.skipped > 0, 'nothing was skipped');
});

test('SPLIT with never-spawn never crosses the midline, at any share', () => {
  // Pinned at three widths including the degenerate and the odd one, and at a
  // share high enough that a policy check in the wrong place would show up on
  // the first event.
  [[8, 4], [7, 4], [2, 4]].forEach(size => {
    const cfg = cfgWith(c => {
      c.modes.split.opponentBlockPolicy = 'never-spawn';
      c.modes.split.opponentSpawnShare = 0.9;
    });
    const sp = spawner(cfg, { mode: 'split', cols: size[0], rows: size[1] });
    const ctx = ctxOf();
    let events = 0;
    for (let i = 0; i < 20000 && events < 500; i++) {
      const plans = sp.update(50, ctx);
      if (!plans.length) continue;
      events += 1;
      plans.forEach(p => {
        const col = p.cell % size[0];
        const owner = SplitField.ownerOfColumn(col, size[0], 2, true);
        assert(owner === p.teamIndex, size + ': team ' + p.teamIndex +
               ' was planted in column ' + col + ', owned by ' + owner);
        assert(p.role === ROLE.SCORE, size + ': never-spawn produced role ' + p.role);
      });
    }
    assert(events >= 500, size + ': only ' + events + ' events');
  });
});

test('an odd width never spawns in the neutral middle column', () => {
  const cfg = cfgWith(c => { c.modes.split.opponentBlockPolicy = 'never-spawn'; });
  const sp = spawner(cfg, { mode: 'split', cols: 7, rows: 4 });
  const ctx = ctxOf();
  let events = 0;
  for (let i = 0; i < 20000 && events < 300; i++) {
    const plans = sp.update(50, ctx);
    if (!plans.length) continue;
    events += 1;
    plans.forEach(p => assert(p.cell % 7 !== 3, 'planted in the neutral column'));
  }
  assert(events >= 300, 'only ' + events + ' events');
});

test('a SHARED pair is always two distinct cells', () => {
  const sp = spawner(CONFIG, { mode: 'shared' });
  const ctx = ctxOf();
  let events = 0;
  for (let i = 0; i < 20000 && events < 400; i++) {
    const plans = sp.update(50, ctx);
    if (!plans.length) continue;
    events += 1;
    assert(plans[0].cell !== plans[1].cell, 'both teams got cell ' + plans[0].cell);
  }
  assert(events >= 400, 'only ' + events + ' events');
});

test('occupied, just-vacated and under-a-contact cells are never chosen', () => {
  // Ruling 3's obligation on this file. TouchResolver keys on the CELL, so a
  // mole planted under a resting hand fires nothing until the hand moves off
  // and back -- it is a mole that cannot be collected.
  const sp = spawner(CONFIG, { mode: 'shared' });
  const field = new FieldModel(null);
  field.plant(new MoleModel(null, { cell: 10, teamIndex: 0, lifetimeMs: 1e9,
                                    role: ROLE.SCORE, points: 1 }, CONFIG));
  sp.noteVacated(11);
  const blocked = new Set([12, 13]);
  const ctx = ctxOf(field, blocked);
  let events = 0;
  for (let i = 0; i < 20000 && events < 200; i++) {
    const plans = sp.update(50, ctx);
    if (!plans.length) continue;
    events += 1;
    plans.forEach(p => {
      assert(p.cell !== 10, 'planted on an occupied cell');
      assert(p.cell !== 12 && p.cell !== 13, 'planted under a contact');
    });
    // The vacated cell is only closed for its cooldown, so it is checked
    // separately, below.
  }
  assert(events >= 200, 'only ' + events + ' events');
});

test('a vacated cell is closed for exactly its cooldown', () => {
  const sp = spawner(CONFIG, { mode: 'shared' });
  sp.noteVacated(11);
  assert(sp.vacated.has(11), 'the cell was not closed');
  sp.update(CONFIG.spawn.vacatedCooldownMs - 1, ctxOf());
  assert(sp.vacated.has(11), 'the cell reopened early');
  sp.update(2, ctxOf());
  assert(!sp.vacated.has(11), 'the cell never reopened');
});

test('the ramp hits its endpoints exactly and is monotone in between', () => {
  near(Spawner.intervalAt(CONFIG, 0), CONFIG.ramp.intervalMs.start, 1e-9, 'interval at 0');
  near(Spawner.intervalAt(CONFIG, 1), CONFIG.ramp.intervalMs.end, 1e-9, 'interval at 1');
  near(Spawner.lifetimeAt(CONFIG, 0), CONFIG.ramp.lifetimeMs.start, 1e-9, 'lifetime at 0');
  near(Spawner.lifetimeAt(CONFIG, 1), CONFIG.ramp.lifetimeMs.end, 1e-9, 'lifetime at 1');
  let prev = Infinity;
  for (let p = 0; p <= 1.0001; p += 0.01) {
    const v = Spawner.intervalAt(CONFIG, p);
    assert(v <= prev + 1e-9, 'interval rose at progress ' + p);
    prev = v;
  }
  // Out of range clamps rather than extrapolating past the end of the round.
  near(Spawner.intervalAt(CONFIG, 2), CONFIG.ramp.intervalMs.end, 1e-9, 'past the end');
});

test('a disabled ramp pins both curves at .start for the whole round', () => {
  const cfg = cfgWith(c => { c.ramp.enabled = false; });
  [0, 0.25, 0.5, 1].forEach(p => {
    near(Spawner.intervalAt(cfg, p), cfg.ramp.intervalMs.start, 1e-9, 'interval at ' + p);
    near(Spawner.lifetimeAt(cfg, p), cfg.ramp.lifetimeMs.start, 1e-9, 'lifetime at ' + p);
  });
});

test('60 seconds at a 1 s interval produces 60 events, not 59', () => {
  // The anti-drift rule. `sinceSpawnMs -= nextIntervalMs` rather than `= 0`:
  // a frame is 16.7 ms, so zeroing throws away up to a frame per event, and
  // over 70 events that is more than a second of drift.
  const cfg = cfgWith(c => {
    c.ramp.enabled = false;
    c.ramp.intervalMs.start = 1000;
    c.spawn.intervalJitterRatio = 0;
  });
  const sp = spawner(cfg, { mode: 'shared', sessionSeconds: 60 });
  const ctx = ctxOf();
  let events = 0;
  const frames = 3600;
  for (let i = 0; i < frames; i++) {
    if (sp.update(60000 / frames, ctx).length) events += 1;
  }
  assert(events === 60, 'fired ' + events + ' events in 60 s');
});

test('specials alternate, stay within one of each other, and end exactly level', () => {
  // Alternation ALONE gives 6 specials to one team and 5 to the other whenever
  // a round ends on an odd count -- a real advantage decided by nothing the
  // players did. canStartSpecialPair is what closes that.
  [30, 60, 61, 90, 120].forEach(seconds => {
    const sp = spawner(CONFIG, { mode: 'shared', sessionSeconds: seconds });
    const timer = new SessionTimer(null);
    timer.start(seconds);
    const ctx = ctxOf(null, null, timer);
    const frames = Math.round(seconds * 1000 / 16);
    for (let i = 0; i < frames; i++) {
      timer.update(16);
      sp.update(16, ctx);
      const given = sp.specialsGiven;
      assert(Math.max.apply(null, given) - Math.min.apply(null, given) <= 1,
        seconds + ' s: specials ran ' + given.join('/') + ' mid-round');
    }
    const given = sp.specialsGiven;
    assert(Math.max.apply(null, given) - Math.min.apply(null, given) === 0,
      seconds + ' s round ended at ' + given.join('/'));
    assert(given[0] > 0, seconds + ' s round produced no specials at all');
  });
});

test('a special lives strictly less long than its partner', () => {
  const sp = spawner(CONFIG, { mode: 'shared' });
  const ctx = ctxOf();
  let checked = 0;
  for (let i = 0; i < 4000 && checked < 3; i++) {
    const plans = sp.update(16, ctx);
    if (!plans.length) continue;
    const special = plans.filter(p => p.special);
    if (!special.length) continue;
    assert(special.length === 1, 'a pair carried ' + special.length + ' specials');
    const partner = plans.filter(p => !p.special)[0];
    assert(special[0].lifetimeMs < partner.lifetimeMs,
      'the special lives ' + special[0].lifetimeMs + ' vs ' + partner.lifetimeMs);
    assert(special[0].points > partner.points, 'the special is not worth more');
    checked += 1;
  }
  assert(checked >= 3, 'only saw ' + checked + ' special pairs');
});

test('the attract field stays at the opening tempo, forever', () => {
  // Nothing resets the attract screen -- the idle watchdog does not cover
  // ATTRACT -- so a wall left alone for two minutes would otherwise advertise
  // the endgame tempo: faster and shorter-lived than anything a player who then
  // walks up will actually get. A preview of the endgame is a lie.
  const sp = spawner(CONFIG, { mode: 'shared', sessionSeconds: 60 });
  const ctx = ctxOf();
  ctx.freezeProgress = true;
  let last = null;
  for (let i = 0; i < 20000; i++) {
    const plans = sp.update(16, ctx);
    if (plans.length) last = plans[0];
  }
  assert(sp.elapsedMs === 0, 'the ramp advanced anyway: ' + sp.elapsedMs);
  near(last.lifetimeMs, CONFIG.ramp.lifetimeMs.start, 1e-9, 'lifetime drifted');
  // ...and a live round does NOT freeze, or the ramp would never do anything.
  const live = spawner(CONFIG, { mode: 'shared', sessionSeconds: 60 });
  for (let i = 0; i < 2000; i++) live.update(16, ctxOf());
  assert(live.elapsedMs > 0, 'a live round froze its own ramp');
});

test('the cross-half cadence is deterministic, not drawn', () => {
  // A random share would cost a draw whose presence depends on the policy,
  // which is exactly what the draw-order doctrine forbids. 0.25 means "every
  // 4th pair", full stop.
  const share = 0.25;
  const due = [];
  for (let i = 0; i < 12; i++) {
    if (Spawner.crossHalfDue(i, share, 'self-penalty')) due.push(i);
  }
  eq(due, [0, 4, 8], 'cross-half pairs');
  assert(!Spawner.crossHalfDue(0, 0.9, 'never-spawn'), 'never-spawn crossed anyway');
  assert(!Spawner.crossHalfDue(4, 0, 'self-penalty'), 'a zero share crossed');
});

test('each policy resolves into exactly one role, at spawn time', () => {
  // Ruling 2. opponentBlockPolicy is read once, here, and collapses into a
  // MoleModel.ROLE -- registerHit never learns the enum exists.
  const own = Spawner.roleFor('self-penalty', false, 0, 0, false, CONFIG);
  assert(own.role === ROLE.SCORE, 'an own-half mole is not a SCORE mole');

  assert(Spawner.roleFor('ignore', true, 0, 1, false, CONFIG).role === ROLE.INERT, 'ignore');

  const trap = Spawner.roleFor('self-penalty', true, 0, 1, false, CONFIG);
  assert(trap.role === ROLE.TRAP, 'self-penalty');
  assert(trap.chargeTeam === 1, 'a trap charges ' + trap.chargeTeam + ', not the half owner');

  const gift = Spawner.roleFor('opponent-scores', true, 0, 1, false, CONFIG);
  assert(gift.role === ROLE.SCORE, 'opponent-scores needs no new role');
  assert(gift.points === CONFIG.points.opponentAward, 'wrong award');
});

test('self-penalty plants traps that charge the half they stand in', () => {
  const cfg = cfgWith(c => {
    c.modes.split.opponentBlockPolicy = 'self-penalty';
    c.modes.split.opponentSpawnShare = 1;
  });
  const sp = spawner(cfg, { mode: 'split', cols: 8, rows: 4 });
  const plans = nextEvent(sp, ctxOf());
  assert(plans.length === 2, 'no event');
  plans.forEach(p => {
    const owner = SplitField.ownerOfColumn(p.cell % 8, 8, 2, true);
    assert(owner !== p.teamIndex, 'a cross-half pair stayed home');
    assert(p.role === ROLE.TRAP, 'role ' + p.role);
    assert(p.chargeTeam === owner, 'charges ' + p.chargeTeam + ', half is ' + owner);
  });
});

test('candidateCells returns an ascending array with the exclusions removed', () => {
  const excluded = new Set([0, 1, 2]);
  const all = Spawner.candidateCells(0, 4, 2, excluded, { mode: 'shared', teamCount: 2 });
  eq(all, [3, 4, 5, 6, 7], 'shared candidates');
  const left = Spawner.candidateCells(0, 4, 2, new Set(), {
    mode: 'split', teamCount: 2, crossHalf: false, neutralOnOdd: true,
  });
  eq(left, [0, 1, 4, 5], 'team 0 owns columns 0 and 1 of a 4-wide field');
  const cross = Spawner.candidateCells(0, 4, 2, new Set(), {
    mode: 'split', teamCount: 2, crossHalf: true, neutralOnOdd: true,
  });
  eq(cross, [2, 3, 6, 7], 'a cross-half plan targets the opponent half');
});

// ========================================================= TeamScores =====
console.log('\n--- TeamScores');

test('hits, specials and penalties land on the right rows', () => {
  const s = new TeamScores(null, 2);
  s.addHit(0, 1, false);
  s.addHit(0, 3, true);
  s.addHit(1, 1, false);
  s.addPenalty(1, 1);
  eq(s.snapshot().teams[0], { points: 4, hits: 2, specials: 1, penalties: 0, bads: 0, expired: 0 });
  eq(s.snapshot().teams[1], { points: 0, hits: 1, specials: 0, penalties: 1, bads: 0, expired: 0 });
});

test('bad squares are counted apart from the points they cost', () => {
  const s = new TeamScores(null, 2);
  s.addPenalty(0, 2, true);
  s.addPenalty(0, 2, true);
  s.addPenalty(0, 1);
  const row = s.snapshot().teams[0];
  assert(row.bads === 2, 'bads ' + row.bads);
  assert(row.penalties === 5 && row.points === -5, 'a trap penalty must not count as a bad');
});

test('a score goes negative and is reported that way, never clamped', () => {
  // Clamping at zero quietly makes the first few penalties free and turns
  // "I am losing" into "nothing is happening" for the player who most needs to
  // notice.
  const s = new TeamScores(null, 2);
  s.addPenalty(0, 1);
  s.addPenalty(0, 1);
  assert(s.scoreFor(0) === -2, 'score ' + s.scoreFor(0));
});

test('leader is -1 when the top score is shared, including at 0-0', () => {
  // "NARANJA gana" and "EMPATE" are different sentences, so the screen must not
  // have to infer which one it is from a count it does not have.
  const fresh = new TeamScores(null, 2);
  assert(fresh.tied === true && fresh.leader === -1, '0-0 is not a tie');
  fresh.addHit(1, 1, false);
  assert(fresh.leader === 1 && fresh.tied === false, 'did not spot the leader');
  fresh.addHit(0, 1, false);
  assert(fresh.tied === true, '1-1 is not a tie');
});

test('a tie between equal NEGATIVE scores is still a tie', () => {
  const s = new TeamScores(null, 2);
  s.addPenalty(0, 2);
  s.addPenalty(1, 2);
  assert(s.tied === true, 'two losing teams did not tie');
  s.addPenalty(1, 1);
  assert(s.leader === 0, 'the less negative team did not lead');
});

test('rejects are counted but belong to nobody', () => {
  // A touch on an empty cell tells you nothing about who made it -- the same
  // ruling field-model.js's header makes about per-finger identity.
  const s = new TeamScores(null, 2);
  for (let i = 0; i < 50; i++) s.addReject();
  assert(s.snapshot().rejects === 50, 'rejects');
  assert(s.snapshot().teams[0].points === 0, 'a reject moved a score');
});

test('reset clears every row', () => {
  const s = new TeamScores(null, 2);
  s.addHit(0, 3, true); s.addPenalty(1, 1); s.addExpired(0); s.addReject();
  s.reset(2);
  eq(s.snapshot(), {
    teams: [{ points: 0, hits: 0, specials: 0, penalties: 0, bads: 0, expired: 0 },
            { points: 0, hits: 0, specials: 0, penalties: 0, bads: 0, expired: 0 }],
    leader: -1, tied: true, rejects: 0,
  });
});

// ====================================================== TouchResolver =====
console.log('\n--- TouchResolver');

test('a contact held still on a cell registers exactly once', () => {
  // The single most important behaviour in the file. A lidar contact is
  // reported ~30 times a second at the same coordinates; without edge
  // triggering one stationary hand would produce 30 hits a second.
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const c = geo.centerOf(12);
  const p = [{ id: 1, x: c.x, y: c.y }];
  eq(r.resolve(p, geo), [12], 'first frame');
  for (let i = 0; i < 30; i++) eq(r.resolve(p, geo), [], 'frame ' + i);
});

test('moving to a new cell registers again', () => {
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const a = geo.centerOf(3);
  const b = geo.centerOf(4);
  eq(r.resolve([{ id: 1, x: a.x, y: a.y }], geo), [3]);
  eq(r.resolve([{ id: 1, x: b.x, y: b.y }], geo), [4]);
  eq(r.resolve([{ id: 1, x: b.x, y: b.y }], geo), []);
});

test('multiple contacts are independent', () => {
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const a = geo.centerOf(0);
  const b = geo.centerOf(20);
  eq(r.resolve([{ id: 1, x: a.x, y: a.y }, { id: 2, x: b.x, y: b.y }], geo), [0, 20]);
  eq(r.resolve([{ id: 1, x: a.x, y: a.y }, { id: 2, x: b.x, y: b.y }], geo), []);
});

test('a vanished contact is forgotten, so the map cannot grow without bound', () => {
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const c = geo.centerOf(7);
  for (let id = 1; id <= 50; id++) r.resolve([{ id: id, x: c.x, y: c.y }], geo);
  assert(r.trackedCount === 1, 'tracking ' + r.trackedCount + ' stale contacts');
});

test('a fast sweep does not skip the cells it crossed', () => {
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const start = geo.centerOf(0);
  const end = geo.centerOf(3);
  eq(r.resolve([{ id: 1, x: start.x, y: start.y }], geo), [0], 'starting cell');
  eq(r.resolve([{ id: 1, x: end.x, y: end.y }], geo), [1, 2, 3], 'every cell on the path');
});

test('a sweep longer than the jump limit is not joined up', () => {
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const a = geo.centerOf(0);
  const b = geo.centerOf(31);
  eq(r.resolve([{ id: 1, x: a.x, y: a.y }], geo), [0]);
  eq(r.resolve([{ id: 1, x: b.x, y: b.y }], geo), [31], 'endpoint only');
});

test('a contact leaving as another arrives is still forgotten', () => {
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const c = geo.centerOf(7);
  r.resolve([{ id: 1, x: c.x, y: c.y }], geo);
  assert(r.trackedCount === 1, 'expected one tracked contact');
  r.resolve([{ id: 2, x: c.x, y: c.y }], geo);
  assert(r.trackedCount === 1,
         'stale contact survived a same-frame swap: tracking ' + r.trackedCount);
});

test('prime records where contacts are WITHOUT emitting hits', () => {
  // The mechanism the countdown is built on, and the reason a mole spawning
  // under a resting hand is safe by construction rather than by luck.
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const c = geo.centerOf(11);
  const p = [{ id: 1, x: c.x, y: c.y }];
  eq(r.prime(p, geo), undefined, 'prime should return nothing');
  eq(r.resolve(p, geo), [], 'a primed, motionless contact fired a hit');
  const d = geo.centerOf(12);
  eq(r.resolve([{ id: 1, x: d.x, y: d.y }], geo), [12], 'a primed contact stopped working');
});

test('a mole appearing under a motionless hand fires nothing', () => {
  // Ruling 3, stated as the resolver sees it: a hand parked on cell 37 already
  // has last.get(id).cell === 37, so nothing about the model changing beneath
  // it can make that contact ENTER anywhere. The player did not touch that
  // mole; the mole came to them. The cost is that a parked hand collects
  // nothing until it moves -- which is why Spawner excludes contact cells.
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const c = geo.centerOf(37 % 32);
  const p = [{ id: 1, x: c.x, y: c.y }];
  r.resolve(p, geo);                       // the hand arrives, and scores
  for (let i = 0; i < 60; i++) eq(r.resolve(p, geo), [], 'frame ' + i);
});

test('reset makes a motionless contact fire, which is why prime exists', () => {
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const c = geo.centerOf(11);
  const p = [{ id: 1, x: c.x, y: c.y }];
  r.resolve(p, geo);
  r.reset();
  eq(r.resolve(p, geo), [11], 'reset no longer re-fires');
});

test('a contact in the gutter registers nothing', () => {
  const geo = new GridGeometry(null, 8, 4, CONFIG);
  const r = new TouchResolver(null);
  const a = geo.centerOf(0);
  const b = geo.centerOf(1);
  eq(r.resolve([{ id: 1, x: (a.x + b.x) / 2, y: a.y }], geo), []);
});

// ======================================================= SessionTimer =====
console.log('\n--- SessionTimer');

test('the timer counts down and expires at exactly zero', () => {
  const t = new SessionTimer(null);
  t.start(2);
  t.update(1000);
  assert(!t.expired, 'expired early');
  assert(t.secondsLeft === 1, 'secondsLeft ' + t.secondsLeft);
  t.update(1000);
  assert(t.expired, 'did not expire');
  assert(t.remainingMs === 0, 'went negative: ' + t.remainingMs);
});

test('an overshooting frame clamps to zero rather than going negative', () => {
  const t = new SessionTimer(null);
  t.start(1);
  t.update(99999);
  assert(t.remainingMs === 0, 'remainingMs ' + t.remainingMs);
});

test('secondsLeft rounds up, so the clock shows 1 until it is truly 0', () => {
  const t = new SessionTimer(null);
  t.start(10);
  t.update(9001);
  assert(t.secondsLeft === 1, 'showed ' + t.secondsLeft + ' with 999 ms left');
});

test('arm() loads the clock without starting it', () => {
  const t = new SessionTimer(null);
  t.start(60);
  t.update(30000);
  t.arm(45);
  assert(t.secondsLeft === 45, 'secondsLeft ' + t.secondsLeft);
  assert(!t.running, 'arm() started the clock');
  t.update(5000);
  assert(t.secondsLeft === 45, 'an armed clock ticked: ' + t.secondsLeft);
  t.resume();
  t.update(5000);
  assert(t.secondsLeft === 40, 'resume() did not release it: ' + t.secondsLeft);
});

test('pause holds the time that was left rather than zeroing it', () => {
  // PlayController.end() pauses, it does not stop. The HUD stays on screen
  // through the end-of-round hold, and a 0 on it would say the round timed out.
  const t = new SessionTimer(null);
  t.start(60);
  t.update(26000);
  t.pause();
  t.update(5000);
  assert(t.secondsLeft === 34, 'the paused clock reads ' + t.secondsLeft);
  t.stop();
  assert(t.secondsLeft === 0, 'stop() did not zero the clock');
});

test('resuming an expired timer does not restart it', () => {
  const t = new SessionTimer(null);
  t.start(1);
  t.update(2000);
  t.resume();
  t.update(1000);
  assert(t.expired && t.remainingMs === 0, 'a dead timer came back to life');
});

// ====================================================== SettingsStore =====
console.log('\n--- SettingsStore');

// -- every wall width: client/screen-fit.js gives the logical canvas W x 1080, and
// everything below must hold at each of them, not only at 1920.
const WALL_WIDTHS = [384, 720, 1150, 1532, 1920];

function cfgAtWidth(W) {
  const c = JSON.parse(JSON.stringify(CONFIG));
  c.screen.logicalWidthPx = W;
  return c;
}

test('at every wall width the default field is valid and its blocks reach the floor', () => {
  WALL_WIDTHS.forEach(W => {
    const cfg = cfgAtWidth(W);
    const d = SettingsStore.defaultsFor(cfg);
    const L = SettingsStore.limits(cfg);
    assert(d.cols >= L.cols[0] && d.cols <= L.cols[1], W + ': cols ' + d.cols + ' outside limits');
    assert(d.rows >= L.rows[0] && d.rows <= L.rows[1], W + ': rows ' + d.rows + ' outside limits');
    assert(d.cols % 2 === 0, W + ': an odd default column count would unbalance SPLIT');
    assert(SettingsStore.validate(d, cfg).ok, W + ': the default is not saveable');
    const px = GridGeometry.blockPx(d.cols, d.rows, cfg);
    assert(px >= cfg.grid.minBlockPx - 1e-9, W + ': blocks ' + px.toFixed(1) + ' px < floor');
  });
});

test('at 1920 the default field is the shipped 8 x 4, unchanged', () => {
  const d = SettingsStore.defaultsFor(CONFIG);
  eq(d.cols, 8);
  eq(d.rows, 4);
  eq(d, SettingsStore.DEFAULTS);
});

test('a fresh load at two modules (720) boots a field the limits accept', () => {
  const cfg = cfgAtWidth(720);
  const loaded = new SettingsStore(null, cfg, memStore()).load();
  eq(loaded.warnings, []);
  assert(loaded.settings.cols <= SettingsStore.limits(cfg).cols[1], 'cols exceed the 720 limit');
});

test('geometry at every wall width: cellAt round-trips and the grid stays inside the field', () => {
  WALL_WIDTHS.forEach(W => {
    const cfg = cfgAtWidth(W);
    const d = SettingsStore.defaultsFor(cfg);
    const g = new GridGeometry(null, d.cols, d.rows, cfg);
    const f = g.field;
    for (let i = 0; i < g.cellCount; i++) {
      const c = g.centerOf(i);
      eq(g.cellAt(c.x, c.y), i, W + ': cell ' + i);
    }
    assert(g.originX - g.half >= f.x - 1e-6, W + ': grid left of the field');
    assert(g.originX + (g.cols - 1) * g.pitch + g.half <= f.x + f.w + 1e-6, W + ': grid right of the field');
    assert(g.originY + (g.rows - 1) * g.pitch + g.half <= f.y + f.h + 1e-6, W + ': grid below the field');
  });
});

test('SPLIT is fair at every wall width: equal columns per team', () => {
  WALL_WIDTHS.forEach(W => {
    const d = SettingsStore.defaultsFor(cfgAtWidth(W));
    eq(SplitField.neutralCount(d.cols, 2, true), 0, W + ': a neutral column at the default');
  });
});

test('defaults round-trip through save and load unchanged', () => {
  const store = new SettingsStore(null, CONFIG, memStore());
  const saved = store.save(SettingsStore.DEFAULTS);
  eq(saved.errors, []);
  const back = store.load();
  eq(back.warnings, []);
  eq(back.settings, saved.settings, 'round trip');
});

test('the defaults are valid against their own limits', () => {
  // Sounds tautological; is not. The cols/rows maxima are derived from the
  // field geometry, so changing the HUD height could quietly put the default
  // field out of range.
  eq(SettingsStore.validate(SettingsStore.DEFAULTS, CONFIG).errors, [], 'defaults are invalid');
});

test('the default field is even-width, so SPLIT needs no neutral column', () => {
  const d = SettingsStore.DEFAULTS;
  assert(SplitField.neutralCount(d.cols, CONFIG.teams.length, true) === 0,
    'the shipped default wastes a column');
});

test('normalize clamps out-of-range values and says so', () => {
  const r = SettingsStore.normalize({ cols: 900, rows: 0, sessionSeconds: 99999 }, CONFIG);
  const L = SettingsStore.limits(CONFIG);
  assert(r.settings.cols === L.cols[1], 'cols not clamped');
  assert(r.settings.rows === L.rows[0], 'rows not clamped');
  assert(r.settings.sessionSeconds === L.sessionSeconds[1], 'seconds not clamped');
  assert(r.warnings.length === 3, 'expected 3 warnings, got ' + r.warnings.length);
});

test('validate REFUSES what normalize would have clamped', () => {
  // The crux of the design. An operator who typed 900 must be told, not handed
  // 16: silent clamping in an admin tool is how a wall gets configured wrong
  // and nobody finds out.
  const bad = settings({ cols: 900 });
  const check = SettingsStore.validate(bad, CONFIG);
  assert(!check.ok, 'validate accepted an out-of-range value');
  assert(check.errors[0].path === 'cols', 'wrong path: ' + check.errors[0].path);
  const norm = SettingsStore.normalize(bad, CONFIG);
  assert(norm.settings.cols === SettingsStore.limits(CONFIG).cols[1], 'normalize refused too');
});

test('validate rejects blanks and fractions, not just out-of-range', () => {
  assert(!SettingsStore.validate(settings({ cols: '' }), CONFIG).ok, 'blank');
  assert(!SettingsStore.validate(settings({ cols: 4.5 }), CONFIG).ok, 'fraction');
  assert(!SettingsStore.validate(settings({ rows: 'abc' }), CONFIG).ok, 'text');
});

test('an unknown mode normalizes to the default AND fails validate', () => {
  const r = SettingsStore.normalize({ mode: 'triad' }, CONFIG);
  assert(r.settings.mode === SettingsStore.DEFAULTS.mode, 'did not fall back');
  assert(r.warnings.some(w => w.path === 'mode'), 'no warning');
  const check = SettingsStore.validate(settings({ mode: 'triad' }), CONFIG);
  assert(!check.ok && check.errors[0].path === 'mode', 'validate accepted it');
});

test('corrupt JSON yields defaults and a warning, never a throw', () => {
  const store = new SettingsStore(null, CONFIG, memStore());
  store.storage.setItem(SettingsStore.STORAGE_KEY, '{not json');
  const r = store.load();
  eq(r.settings, SettingsStore.DEFAULTS, 'did not fall back to defaults');
  assert(r.warnings.length === 1, 'no warning');
});

test('a NEW field is picked up by stored v1 data with no migration written', () => {
  // The test that keeps the migration promise honest. normalize() merges onto
  // DEFAULTS, so adding a field never needs a migration -- and if someone
  // changes normalize to stop merging, this fails instead of a field silently
  // arriving as undefined on every existing install.
  const store = new SettingsStore(null, CONFIG, memStore());
  store.storage.setItem(SettingsStore.STORAGE_KEY, JSON.stringify({
    version: 1, cols: 6, rows: 4, sessionSeconds: 30,
  }));
  const r = store.load();
  assert(r.settings.cols === 6, 'stored value lost');
  assert(r.settings.mode === SettingsStore.DEFAULTS.mode, 'mode');
  assert(r.settings.logoKey === SettingsStore.DEFAULTS.logoKey, 'logoKey');
  assert(r.settings.logo && r.settings.logo.present === false, 'logo block');
});

test('a NEWER version is kept, not reset, and its unknown keys survive', () => {
  const store = new SettingsStore(null, CONFIG, memStore());
  store.storage.setItem(SettingsStore.STORAGE_KEY, JSON.stringify({
    version: 99, cols: 6, somethingNew: { deep: true },
  }));
  const r = store.load();
  assert(r.settings.cols === 6, 'recognised field lost');
  eq(r.settings.somethingNew, { deep: true }, 'unknown key dropped');
  assert(r.warnings.some(w => w.path === 'version'), 'no version warning');
});

test('the logo block is normalised, and 0 dimensions survive as "unknown"', () => {
  const r = SettingsStore.normalize({
    logo: { present: 1, name: 'a.svg', type: 'image/svg+xml', bytes: '900', width: 0, height: null },
  }, CONFIG);
  const l = r.settings.logo;
  assert(l.present === true, 'present not coerced to boolean');
  assert(l.bytes === 900, 'bytes not coerced');
  assert(l.width === 0 && l.height === 0, 'dimensions');
  assert(l.updatedAt === null, 'updatedAt');
});

test('save refuses invalid settings and writes nothing', () => {
  const store = new SettingsStore(null, CONFIG, memStore());
  const r = store.save(settings({ sessionSeconds: 1 }));
  assert(r.settings === null, 'returned settings for an invalid save');
  assert(r.errors.length === 1, 'no error reported');
  assert(store.storage.getItem(SettingsStore.STORAGE_KEY) === null, 'wrote anyway');
});

test('the memory fallback reports itself as unavailable', () => {
  const store = new SettingsStore(null, CONFIG, memStore());
  assert(store.available === false, 'memory store claimed to be available');
});

test('StorageProbe falls back when localStorage throws on use', () => {
  const hostile = { localStorage: { setItem() { throw new Error('denied'); }, getItem() { return null; }, removeItem() {} } };
  const s = StorageProbe.create(hostile);
  assert(s.available === false, 'did not detect a hostile store');
  s.setItem('k', 'v');
  assert(s.getItem('k') === 'v', 'fallback does not work');
});

test('the storage key is this game\'s own, so two games on one origin coexist', () => {
  assert(SettingsStore.STORAGE_KEY === 'whackgame.settings',
    'storage key is ' + SettingsStore.STORAGE_KEY);
});

test('describe() names the mode first and reports the split in SPLIT only', () => {
  const split = SettingsStore.describe(settings({ mode: 'split', cols: 8, rows: 4 }), CONFIG);
  assert(split.indexOf(STRINGS.modes.split.label.toUpperCase()) === 0, 'mode is not first: ' + split);
  assert(split.indexOf('8 x 4') !== -1, 'grid: ' + split);
  assert(split.indexOf('4 + 4') !== -1, 'split: ' + split);
  assert(split.indexOf('mm') !== -1, 'mole size: ' + split);
  assert(split.indexOf('logo: ' + STRINGS.settings.noLogo) !== -1, 'no-logo case: ' + split);

  const shared = SettingsStore.describe(settings({ mode: 'shared', cols: 10, rows: 5 }), CONFIG);
  assert(shared.indexOf('+') === -1, 'SHARED reported a column split: ' + shared);
});

test('describe() flags the neutral column at an odd width', () => {
  // The one number that tells an operator whether the field is fair.
  const odd = SettingsStore.describe(settings({ mode: 'split', cols: 7, rows: 4 }), CONFIG);
  assert(odd.indexOf('3 + 3') !== -1, 'per-team columns: ' + odd);
  assert(odd.indexOf('1 ' + STRINGS.settings.neutralColumn) !== -1, 'neutral column: ' + odd);
});

// ====================================================== StateMachine ======
console.log('\n--- StateMachine');

const TRANSITIONS = {
  LOADING: ['ATTRACT'],
  ATTRACT: ['COUNTDOWN'],
  COUNTDOWN: ['PLAYING', 'ATTRACT'],
  PLAYING: ['TIME_UP', 'ATTRACT'],
  TIME_UP: ['WINNER', 'ATTRACT'],
  WINNER: ['COUNTDOWN', 'ATTRACT'],
};

test('the copy of the transition table above matches Game.TRANSITIONS', () => {
  // This table is duplicated by hand because game.js pulls in PIXI and cannot
  // be loaded into the bare vm context. Two copies drift, so read the real one
  // straight out of the source and diff the two -- crude, and it turns a silent
  // divergence into a failing test.
  const src = source('game.js');
  const body = src.split('static get TRANSITIONS()')[1].split('};')[0];
  Object.keys(TRANSITIONS).forEach(from => {
    const line = new RegExp('\\b' + from + ':\\s*\\[([^\\]]*)\\]').exec(body);
    assert(line, from + ' is missing from Game.TRANSITIONS');
    const real = line[1].split(',').map(t => t.replace(/['\s]/g, '')).filter(Boolean);
    eq(real, TRANSITIONS[from], from + ' differs from Game.TRANSITIONS');
  });
});

test('a round is unreachable without passing through the countdown', () => {
  // Both entry points -- the attract screen and JUGAR DE NUEVO -- have to go
  // via COUNTDOWN, or the touch that starts a round lands on a live field
  // again. StateMachine throws on an undeclared transition, so a future edit
  // that wires a start button straight to goPlaying() fails loudly instead of
  // quietly reintroducing the phantom first touch.
  const m = new StateMachine(null, TRANSITIONS, 'ATTRACT');
  throws(() => m.to('PLAYING'), 'ATTRACT -> PLAYING was allowed');
  assert(m.to('COUNTDOWN') === true, 'ATTRACT -> COUNTDOWN was refused');
  assert(m.to('PLAYING') === true, 'COUNTDOWN -> PLAYING was refused');

  const w = new StateMachine(null, TRANSITIONS, 'WINNER');
  throws(() => w.to('PLAYING'), 'WINNER -> PLAYING was allowed');
  assert(w.to('COUNTDOWN') === true, 'WINNER -> COUNTDOWN was refused');
});

test('PLAYING cannot reach WINNER without the sweep in between', () => {
  // TIME_UP is where the surviving moles sweep off with the HUD still up;
  // WINNER is the scrim over an empty field. One state each, so the sweep
  // cannot run under the scrim.
  const m = new StateMachine(null, TRANSITIONS, 'PLAYING');
  throws(() => m.to('WINNER'), 'PLAYING -> WINNER was allowed');
  assert(m.to('TIME_UP') === true, 'PLAYING -> TIME_UP was refused');
  assert(m.to('WINNER') === true, 'TIME_UP -> WINNER was refused');
});

test('there is no REFILL and no DEAD, and the omission is load-bearing', () => {
  // The field never resets mid-round and nothing ends a round early. Both are
  // enforced by not being declared: a future "sudden death" mode has to add
  // itself to the table before it can transition anywhere.
  assert(!TRANSITIONS.REFILL, 'a REFILL state came back');
  assert(!TRANSITIONS.DEAD, 'a DEAD state came back');
  const m = new StateMachine(null, TRANSITIONS, 'PLAYING');
  throws(() => m.to('DEAD'), 'PLAYING -> DEAD was allowed');
});

test('every declared transition is legal', () => {
  Object.keys(TRANSITIONS).forEach(from => {
    TRANSITIONS[from].forEach(to => {
      const m = new StateMachine(null, TRANSITIONS, from);
      assert(m.to(to) === true, from + ' -> ' + to + ' was refused');
      assert(m.name === to, 'did not arrive');
    });
  });
});

test('an undeclared transition throws', () => {
  const m = new StateMachine(null, TRANSITIONS, 'ATTRACT');
  throws(() => m.to('WINNER'), 'ATTRACT -> WINNER was allowed');
  assert(m.name === 'ATTRACT', 'state changed despite the throw');
});

test('an unknown state name throws', () => {
  const m = new StateMachine(null, TRANSITIONS, 'ATTRACT');
  throws(() => m.to('TYPO'), 'accepted an unknown state');
});

test('every state except ATTRACT can be forced back to ATTRACT', () => {
  // The idle watchdog depends on this being true from everywhere.
  Object.keys(TRANSITIONS).forEach(from => {
    if (from === 'ATTRACT' || from === 'LOADING') return;
    assert(TRANSITIONS[from].indexOf('ATTRACT') !== -1, from + ' cannot reach ATTRACT');
  });
});

test('timeInStateMs accumulates and resets on entry', () => {
  const m = new StateMachine(null, TRANSITIONS, 'ATTRACT');
  m.update(500);
  m.update(500);
  assert(m.timeInStateMs === 1000, 'accumulated ' + m.timeInStateMs);
  m.to('COUNTDOWN');
  assert(m.timeInStateMs === 0, 'not reset on entry');
});

// =================================================== prime and reset =====
console.log('\n--- prime / reset placement');

test('the countdown absorbs the touch that starts the round', () => {
  // Two properties, both enforced by reading the real source, because both are
  // OMISSIONS and an omission cannot be asserted against an object.
  const game = source('game.js');

  // 1. COUNTDOWN has no tap-routing case: the contact that would skip it is the
  //    very contact it is there to swallow.
  const routing = game.split('routeTaps(taps)')[1].split('// ---')[0];
  assert(routing.indexOf('P.COUNTDOWN') === -1,
         'routeTaps grew a COUNTDOWN case; the countdown must absorb that touch');

  // 2. goPlaying() must NOT clear the input or reset the resolver. Doing either
  //    would discard the contact positions the countdown spent three seconds
  //    learning, and a resting hand would register as arriving on frame one.
  const goPlaying = game.split('goPlaying() {')[1].split('\n  }')[0];
  assert(goPlaying.indexOf('input.clear') === -1,
         'goPlaying() clears the input, discarding the primed contacts');
  assert(goPlaying.indexOf('resolver.reset') === -1,
         'goPlaying() resets the resolver, discarding the primed contacts');

  // 3. ...and the countdown really does keep priming, every frame.
  const play = source('play-controller.js');
  assert(play.indexOf('holdContacts') !== -1, 'PlayController lost holdContacts');
  assert(game.indexOf('holdContacts(pointers)') !== -1,
         'the COUNTDOWN frame no longer primes the resolver');

  // And the watchdog cannot fire during it.
  assert(CONFIG.countdown.durationMs + CONFIG.countdown.goHoldMs <
         CONFIG.timers.globalIdleMs, 'the idle watchdog can fire mid-countdown');
});

test('no prime site was added, and the one that is gone stayed gone', () => {
  // blocksGame primed on every refill frame because the model under a resting
  // hand was being replaced while hit-testing was off. There is no refill here,
  // so there is no third prime site -- and if one appears, it is either dead
  // code or a bug about to be written.
  const play = source('play-controller.js');
  const primes = (play.match(/resolver\.prime\(/g) || []).length;
  assert(primes === 2, 'play-controller.js primes at ' + primes +
         ' sites; expected exactly 2 (holdContacts and the primePending frame)');
  // The header explains the deleted site, so the WORD is expected. What must
  // not come back is the machinery: a refilling flag and a beginRefill method.
  assert(play.indexOf('beginRefill') === -1, 'beginRefill came back');
  assert(!/this\.refilling/.test(play), 'a refilling flag came back');
});

test('attract mode never hit-tests, structurally rather than by a flag', () => {
  // updateAttract is update minus the hit-testing step. Making it a separate
  // method rather than an `if (attract)` inside update is what makes "the
  // attract field cannot be played" a property of the code rather than of a
  // boolean somebody might set wrong.
  const play = source('play-controller.js');
  const body = play.split('updateAttract(dtMs) {')[1];
  assert(body, 'PlayController lost updateAttract');
  const upTo = body.split('\n  }')[0];
  assert(upTo.indexOf('resolver.resolve') === -1,
         'updateAttract hit-tests; the attract field is playable');
});

// ========================================================== strings ======
console.log('\n--- strings');

/** Every leaf of STRINGS as a flat [path, text] list. */
function stringLeaves() {
  const out = [];
  const walk = (node, path) => {
    if (typeof node === 'string') {
      out.push([path, node]);
    } else if (typeof node === 'function') {
      [[1], [2], ['NARANJA'], [1, 1], [14, 3]].forEach(args => {
        if (args.length !== node.length) return;
        out.push([path + '(' + args.join(',') + ')', String(node.apply(null, args))]);
      });
    } else if (node && typeof node === 'object') {
      Object.keys(node).forEach(k => walk(node[k], path + '.' + k));
    }
  };
  walk(STRINGS, 'STRINGS');
  return out;
}

test('every team in CONFIG has a name, and every name has a team', () => {
  // A team in CONFIG with no word is one the HUD renders as "undefined" in the
  // team's own colour, which is worse than no HUD at all.
  CONFIG.teams.forEach(team => {
    const name = STRINGS.teams[team.key];
    assert(name && name.length, 'team "' + team.key + '" has no name in STRINGS.teams');
  });
  Object.keys(STRINGS.teams).forEach(key => {
    assert(CONFIG.teams.some(t => t.key === key),
      'STRINGS.teams.' + key + ' has no team in CONFIG');
  });
});

test('every mode has a label and a blurb, and the picker uses them', () => {
  CONFIG.modeOrder.forEach(key => {
    const words = STRINGS.modes[key];
    assert(words, key + ' has no entry in STRINGS.modes');
    assert(words.label && words.label.length, key + ' has no label');
    assert(words.blurb && words.blurb.length > 20, key + ' has no usable blurb');
  });
  Object.keys(STRINGS.modes).forEach(key => {
    assert(CONFIG.modes[key], 'STRINGS.modes.' + key + ' has no mode in CONFIG');
  });
  eq(SettingsStore.modeOptions(CONFIG).map(o => o.label),
     CONFIG.modeOrder.map(k => STRINGS.modes[k].label), 'picker labels');
});

test('no user-facing string is left in English', () => {
  // Crude, and worth having: this is the check that catches a string added to a
  // view file six months from now and shipped untranslated. It reads the
  // helpers' output too, so "1 acierto" is checked, not skipped.
  const shared = ['logo', 'ok'];
  const words = ['touch', 'score', 'scores', 'time', 'mole', 'moles', 'grid',
                 'team', 'teams', 'start', 'play', 'again', 'wins', 'winner',
                 'tie', 'special', 'point', 'points', 'hit', 'hits', 'none',
                 'ready', 'settings', 'browser', 'saved', 'size', 'column',
                 'columns', 'cell', 'cells'];
  const english = new RegExp('\\b(' + words.join('|') + ')\\b', 'i');
  stringLeaves().forEach(([path, text]) => {
    if (shared.indexOf(text.toLowerCase()) !== -1) return;
    assert(!english.test(text), path + ' looks like English: "' + text + '"');
  });
});

test('plural and gender agreement', () => {
  // The words are STRINGS' and the agreement is resolveTexts', so this is a
  // test of the pair: the operator supplies two words, the game picks.
  const u = SettingsStore.resolveTexts(null).units;
  assert(u.hits(1) === 'acierto' && u.hits(2) === 'aciertos', 'hits');
  assert(u.hits(0) === 'aciertos', 'hits(0)');
  assert(u.specials(1) === 'especial' && u.specials(2) === 'especiales', 'specials');
  assert(u.breakdown(1, 1) === '1 acierto, 1 especial', 'breakdown singular');
  assert(u.breakdown(20, 3) === '20 aciertos, 3 especiales', 'breakdown plural');
  // The penalty clause is drawn from a COUNT of points lost, and carries its
  // own minus sign: "−2 en contra", never "2 en contra" or "−−2".
  assert(u.against(2) === '−2 en contra', 'against: ' + u.against(2));
  assert(u.against(-2) === '−2 en contra', 'against(-2): ' + u.against(-2));
});

test('opening exclamation marks are not dropped', () => {
  stringLeaves().forEach(([path, text]) => {
    if (text.indexOf('!') === -1) return;
    assert(text.indexOf('¡') !== -1,
           path + ' closes an exclamation it never opened: "' + text + '"');
  });
  assert(STRINGS.countdown.go === '¡YA!', 'go word: ' + STRINGS.countdown.go);
});

test('the team names fit the HUD slots they are drawn in', () => {
  // The names sit at fixed x positions either side of the clock, so a long
  // translation silently runs into it rather than wrapping. Verdana bold at
  // size 18 runs about 0.62 em per uppercase character; the budget is the gap
  // between the HUD's own 60 px inset and the clock label at the centre.
  const budget = CONFIG.screen.logicalWidthPx / 2 - 60 - 120;
  Object.keys(STRINGS.teams).forEach(key => {
    const width = STRINGS.teams[key].length * (18 * 0.62 + 2);
    assert(width <= budget, 'team name "' + STRINGS.teams[key] + '" needs about ' +
           Math.round(width) + 'px of ' + Math.round(budget));
  });
});

// ======================================================== countdown ======
console.log('\n--- countdown');

test('the countdown is three whole seconds, counted down', () => {
  const ms = CONFIG.countdown.durationMs;
  assert(ms === 3000, 'expected a 3 s countdown, got ' + ms);
  const seen = [];
  let remaining = ms;
  for (let f = 0; f < 400 && remaining > 0; f++) {
    const secs = Math.ceil(remaining / 1000);
    if (seen[seen.length - 1] !== secs) seen.push(secs);
    remaining -= 16;
  }
  eq(seen, [3, 2, 1], 'digits shown: ' + seen.join(','));
});

test('the go word overlaps live play instead of delaying it', () => {
  assert(CONFIG.countdown.goHoldMs > 0, 'no go hold');
  assert(CONFIG.countdown.goHoldMs < 1000,
         'the go hold is long enough to read as unresponsiveness');
  assert(CONFIG.countdown.popMs < 1000, 'a digit pop outlasts its own digit');
});

test('the field is empty for the whole countdown and a beat after it', () => {
  // The countdown's justification is weaker here than in blocksGame -- the
  // field is empty at t=0, so priming is a belt on a second belt. It stays
  // because the mechanism is one line, the failure it prevents is silent, and
  // in SPLIT the three seconds are the only chance a player gets to learn which
  // half is theirs.
  assert(CONFIG.spawn.firstSpawnDelayMs > 0,
    'the first pair lands on the frame the clock starts');
});

// ============================================== the lead-difference bar ====
console.log('\n--- lead bar');

test('the lead bar shows the DIFFERENCE, not the share', () => {
  const full = CONFIG.leadBar.fullAtDiff;
  const split = (a, b) => TeamScores.leadSplit(a, b, full);
  near(split(0, 0), 0.5, 1e-12, 'level is dead centre');
  // The request: a one point lead is a sliver, not the whole bar. A SHARE would
  // have made 1-0 a 100% bar.
  near(split(1, 0), 0.5 + 0.5 / full, 1e-12, '1-0');
  assert(split(1, 0) > 0.5 && split(1, 0) < 0.6, '1-0 is not "slightly longer"');
  near(split(0, 1), 0.5 - 0.5 / full, 1e-12, '0-1 is the mirror image');
  // And the other half of it: a big enough lead paints the whole bar.
  near(split(full, 0), 1, 1e-12, 'a full lead fills the bar');
  near(split(0, full), 0, 1e-12, 'a full lead fills the bar, other way');
  near(split(full + 25, 0), 1, 1e-12, 'it saturates');
});

test('the lead bar depends only on the gap between the scores', () => {
  const full = CONFIG.leadBar.fullAtDiff;
  near(TeamScores.leadSplit(12, 10, full), TeamScores.leadSplit(2, 0, full), 1e-12, '12-10 vs 2-0');
  // A team below zero under a penalty needs no special case.
  near(TeamScores.leadSplit(0, -2, full), TeamScores.leadSplit(2, 0, full), 1e-12, '0 vs -2');
  near(TeamScores.leadSplit(-3, -3, full), 0.5, 1e-12, 'equal negatives are level');
});

test('the lead bar lives in the gap below the HUD, so no geometry moves', () => {
  // The field starts hudHeightPx + insetPx down; the bar is drawn at
  // hudHeightPx and must end before that, or it would sit on a mole.
  assert(CONFIG.field.hudHeightPx === 120, 'the HUD band is no longer 120 px');
  assert(CONFIG.leadBar.heightPx > 0, 'no bar');
  assert(CONFIG.leadBar.heightPx < CONFIG.field.insetPx,
    'the bar (' + CONFIG.leadBar.heightPx + ' px) does not fit the ' +
    CONFIG.field.insetPx + ' px gap above the field');
});

// ====================================================== the look settings ====
console.log('\n--- team / background / bad-square settings');

test('the look defaults are all "use the shipped value"', () => {
  const d = SettingsStore.DEFAULTS;
  eq(d.teamNames, [null, null], 'names');
  eq(d.teamColors, [null, null], 'colours');
  assert(d.backgroundColor === null, 'background colour');
  assert(d.badColor === null, 'bad colour');
  assert(d.badEnabled === true, 'the bad square ships on');
  assert(!d.backgroundImage.present && !d.badImage.present, 'images present by default');
  assert(d.backgroundAlpha >= 0 && d.backgroundAlpha <= 1, 'alpha out of range');
});

test('with nothing set, the resolved look is exactly the shipped one', () => {
  const teams = SettingsStore.resolveTeams(SettingsStore.DEFAULTS, CONFIG);
  eq(teams.map(t => t.name), CONFIG.teams.map(t => STRINGS.teams[t.key]), 'names');
  eq(teams.map(t => t.color), CONFIG.teams.map(t => CONFIG.palette[t.paletteIndex]), 'colours');
  eq(teams.map(t => t.key), CONFIG.teams.map(t => t.key), 'keys');
  assert(SettingsStore.resolveBackground(SettingsStore.DEFAULTS, CONFIG).color ===
         CONFIG.colors.background, 'background');
  assert(SettingsStore.resolveBad(SettingsStore.DEFAULTS, CONFIG).color === CONFIG.bad.color,
         'bad colour');
  // And the same from nothing at all: how the game builds itself before it has
  // read any settings.
  eq(SettingsStore.resolveTeams(null, CONFIG), teams, 'resolveTeams(null)');
});

test('an operator\'s names and colours override, and a blank falls back', () => {
  const s = settings({
    teamNames: ['  los rojos ', ''],
    teamColors: ['#ff0000', null],
    backgroundColor: '#123456',
    badColor: '#00ff00',
    badEnabled: false,
  });
  const teams = SettingsStore.resolveTeams(s, CONFIG);
  assert(teams[0].name === 'LOS ROJOS', 'trimmed and upper-cased: ' + teams[0].name);
  assert(teams[0].color === 0xff0000, 'colour');
  assert(teams[1].name === STRINGS.teams[CONFIG.teams[1].key], 'blank name falls back');
  assert(teams[1].color === CONFIG.palette[CONFIG.teams[1].paletteIndex], 'null colour falls back');
  assert(SettingsStore.resolveBackground(s, CONFIG).color === 0x123456, 'background');
  const bad = SettingsStore.resolveBad(s, CONFIG);
  assert(bad.color === 0x00ff00 && bad.enabled === false, 'bad square');
});

test('normalize repairs every look field rather than refusing to boot', () => {
  const r = SettingsStore.normalize({
    teamNames: ['x'.repeat(40), 7],
    teamColors: ['red', '#ABCDEF'],
    backgroundColor: 'nope',
    backgroundAlpha: 3,
    badColor: 12,
    badEnabled: 0,
    backgroundImage: 'junk',
  }, CONFIG);
  const s = r.settings;
  assert(s.teamNames[0].length === SettingsStore.MAX_NAME_LENGTH, 'long name not cut');
  assert(s.teamNames[1] === null, 'a non-string name is dropped');
  assert(s.teamColors[0] === null, 'an unparseable colour is dropped');
  assert(s.teamColors[1] === '#abcdef', 'a good colour is kept, lower-cased');
  assert(s.backgroundColor === null && s.badColor === null, 'bad colours dropped');
  assert(s.backgroundAlpha === 1, 'alpha not clamped: ' + s.backgroundAlpha);
  assert(s.badEnabled === false, 'badEnabled not coerced');
  assert(s.backgroundImage.present === false, 'junk image mirror');
  assert(r.warnings.length >= 3, 'the dashboard was told about none of it');
});

test('validate is strict about the look and says where', () => {
  assert(SettingsStore.validate(SettingsStore.DEFAULTS, CONFIG).ok, 'defaults are invalid');
  const r = SettingsStore.validate(settings({
    teamNames: ['y'.repeat(30), null],
    teamColors: [null, '#12'],
    backgroundColor: '#gggggg',
    backgroundAlpha: 1.5,
  }), CONFIG);
  const paths = r.errors.map(e => e.path);
  ['teamNames.0', 'teamColors.1', 'backgroundColor', 'backgroundAlpha'].forEach(p => {
    assert(paths.indexOf(p) !== -1, 'no error for ' + p + ' in ' + paths.join(','));
  });
});

test('settings saved before the look existed still load, with the shipped look', () => {
  // The promise ADDING a field rests on: no migration, the new fields simply
  // arrive at their defaults.
  const mem = memStore();
  mem.setItem(SettingsStore.STORAGE_KEY, JSON.stringify({
    version: 1, mode: 'shared', cols: 6, rows: 3, sessionSeconds: 45,
    logoKey: 'logo', logo: { present: false },
  }));
  const loaded = new SettingsStore(null, CONFIG, mem).load();
  const s = loaded.settings;
  assert(s.mode === 'shared' && s.cols === 6, 'old fields were lost');
  eq(s.teamNames, [null, null], 'names');
  assert(s.badEnabled === true, 'bad square default');
  eq(loaded.warnings, [], 'an old save must not warn');
});

test('the look survives a save and a load', () => {
  const mem = memStore();
  const store = new SettingsStore(null, CONFIG, mem);
  const saved = store.save(settings({
    teamNames: ['AZULES', null], teamColors: ['#0000ff', null],
    backgroundColor: '#101010', backgroundAlpha: 0.25, badEnabled: false, badColor: '#ffff00',
  }));
  assert(saved.errors.length === 0, 'save refused: ' + JSON.stringify(saved.errors));
  const back = new SettingsStore(null, CONFIG, mem).load().settings;
  eq(back.teamNames, ['AZULES', null], 'names');
  eq(back.teamColors, ['#0000ff', null], 'colours');
  assert(back.backgroundColor === '#101010' && back.backgroundAlpha === 0.25, 'background');
  assert(back.badEnabled === false && back.badColor === '#ffff00', 'bad square');
});

test('the field panel ships as the shipped panel, opaque', () => {
  const d = SettingsStore.DEFAULTS;
  assert(d.fieldColor === null && d.fieldAlpha === 1, 'field defaults');
  const f = SettingsStore.resolveField(null, CONFIG);
  assert(f.color === CONFIG.colors.fieldPanel && f.alpha === 1 && f.custom === false, 'shipped');
});

test('the field colour and opacity resolve, clamp, validate and persist', () => {
  const s = settings({ fieldColor: '#102030', fieldAlpha: 0.4 });
  const f = SettingsStore.resolveField(s, CONFIG);
  assert(f.color === 0x102030 && f.alpha === 0.4 && f.custom === true, 'resolve');
  assert(SettingsStore.resolveField({ fieldAlpha: 9 }, CONFIG).alpha === 1, 'resolve clamp');

  const r = SettingsStore.normalize({ fieldColor: 'nope', fieldAlpha: -2 }, CONFIG);
  assert(r.settings.fieldColor === null && r.settings.fieldAlpha === 0, 'normalize');

  const paths = SettingsStore.validate(settings({ fieldColor: '#12', fieldAlpha: 2 }), CONFIG)
    .errors.map(e => e.path);
  assert(paths.indexOf('fieldColor') !== -1 && paths.indexOf('fieldAlpha') !== -1, 'validate');

  const mem = memStore();
  assert(new SettingsStore(null, CONFIG, mem).save(s).errors.length === 0, 'save refused');
  const back = new SettingsStore(null, CONFIG, mem).load().settings;
  assert(back.fieldColor === '#102030' && back.fieldAlpha === 0.4, 'round trip');
});

test('the tally line names hits, specials and bad squares with agreement', () => {
  const u = SettingsStore.resolveTexts(null).units;
  assert(u.tally(1, 1, 1) === '1 acierto, 1 especial, 1 malo', 'singular');
  assert(u.tally(20, 0, 3) === '20 aciertos, 0 especiales, 3 malos', 'plural');
});

test('colour parsing round-trips and refuses short forms', () => {
  assert(SettingsStore.parseHex('#0b1017') === 0x0b1017, 'parse');
  assert(SettingsStore.toHex(0x0b1017) === '#0b1017', 'format');
  assert(SettingsStore.parseHex('#fff') === null, 'three-digit form accepted');
  assert(SettingsStore.parseHex('0b1017') === null, 'missing #');
  assert(SettingsStore.parseHex(null) === null, 'null');
});

test('the dashboard\'s confusable-colour warning agrees with the shipped pair', () => {
  const [a, b] = CONFIG.teams.map(t => CONFIG.palette[t.paletteIndex]);
  assert(!SettingsStore.colorsConfusable(a, b), 'the shipped pair would warn');
  assert(SettingsStore.colorsConfusable(a, a), 'identical colours did not warn');
  assert(SettingsStore.colorsConfusable(0xf2913d, 0xf2a13d), 'near-identical colours did not warn');
});

// ============================================================ bad square ====
console.log('\n--- bad square');

function badSetup(over, cfg) {
  const c = cfg || CONFIG;
  const s = settings(Object.assign({ mode: 'split', cols: 8, rows: 4 }, over || {}));
  const bs = new BadSpawner(null, c);
  bs.reset(new Rng(4242), s, c);
  return bs;
}

function badCtx(over) {
  return Object.assign({
    field: new FieldModel(null), blocked: new Set(), vacated: new Map(), timer: null,
  }, over || {});
}

/** Run until a plan appears or give up; returns the plan or null. */
function nextBad(bs, ctx, maxMs) {
  for (let t = 0; t < (maxMs || 60000); t += 50) {
    const plan = bs.update(50, ctx);
    if (plan) return plan;
  }
  return null;
}

test('the bad square never spawns in SHARED, or when the operator turned it off', () => {
  assert(nextBad(badSetup({ mode: 'shared' }), badCtx()) === null, 'spawned in SHARED');
  assert(nextBad(badSetup({ badEnabled: false }), badCtx()) === null, 'spawned while off');
  assert(nextBad(badSetup(), badCtx()) !== null, 'never spawned at all');
});

test('nothing happens before the first delay', () => {
  const bs = badSetup();
  const ctx = badCtx();
  const firstMs = CONFIG.bad.firstDelayRatio * 60 * 1000;
  for (let t = 0; t + 50 < firstMs; t += 50) {
    assert(bs.update(50, ctx) === null, 'spawned at ' + t + ' ms');
  }
});

test('a bad square is a BAD-role plan charged to the owner of its half', () => {
  const bs = badSetup();
  for (let n = 0; n < 40; n++) {
    const ctx = badCtx();
    const plan = nextBad(bs, ctx);
    assert(plan, 'no plan #' + n);
    assert(plan.role === MoleModel.ROLE.BAD, 'role');
    assert(plan.points === CONFIG.bad.penalty && plan.points > 0, 'penalty');
    assert(plan.lifetimeMs === CONFIG.bad.lifetimeMs, 'lifetime');
    assert(plan.teamIndex === -1, 'it belongs to no team');
    const owner = SplitField.ownerOfColumn(plan.cell % 8, 8, CONFIG.teams.length,
      CONFIG.modes.split.neutralColumnOnOdd);
    assert(owner >= 0, 'planted in a neutral column');
    assert(plan.chargeTeam === owner, 'charged ' + plan.chargeTeam + ' but the half is ' + owner);
  }
});

test('it is never planted on an occupied, cooling-down or touched cell, nor in the neutral column', () => {
  // 7 columns: the middle one belongs to nobody.
  const cols = 7, rows = 3;
  const mid = 3;
  const bs = badSetup({ cols, rows });
  const taken = new Set([0, 1, 2, 7, 8, 9]);
  const field = new FieldModel(null);
  taken.forEach(cell => {
    field.plant(new MoleModel(null, { cell, teamIndex: 0, lifetimeMs: 99999 }, CONFIG));
  });
  const vacated = new Map([[4, 500], [5, 500]]);
  const blocked = new Set([6, 13]);
  for (let n = 0; n < 60; n++) {
    bs.nextInMs = 0;
    const plan = bs.update(50, badCtx({ field, vacated, blocked }));
    assert(plan, 'no plan #' + n);
    assert(!taken.has(plan.cell), 'planted on an occupied cell ' + plan.cell);
    assert(!vacated.has(plan.cell), 'planted on a cooling cell ' + plan.cell);
    assert(!blocked.has(plan.cell), 'planted under a contact ' + plan.cell);
    assert(plan.cell % cols !== mid, 'planted in the neutral column ' + plan.cell);
  }
});

test('only one bad square at a time, and the gap counts from when it left', () => {
  const bs = badSetup();
  const field = new FieldModel(null);
  const first = nextBad(bs, badCtx({ field }));
  assert(first, 'no first square');
  const mole = new MoleModel(null, Object.assign({ color: 1 }, first), CONFIG);
  field.plant(mole);
  // While it is on the field the schedule is frozen: however long it lives, the
  // next one is a whole interval after it LEAVES.
  for (let t = 0; t < 60000; t += 50) {
    assert(bs.update(50, badCtx({ field })) === null, 'a second square appeared');
  }
  field.moles.delete(mole.cell);
  let waited = 0;
  while (!bs.update(50, badCtx({ field })) && waited < 30000) waited += 50;
  const sessionMs = 60 * 1000;
  assert(waited >= CONFIG.bad.intervalRatio.min * sessionMs - 100,
    'the next square came ' + waited + ' ms after the last left');
  assert(waited <= CONFIG.bad.intervalRatio.max * sessionMs + 100,
    'the next square took ' + waited + ' ms');
});

test('an event with no legal cell is abandoned, consuming no randomness', () => {
  const bs = badSetup({ cols: 2, rows: 2 });
  const counting = new CountingRng(3);
  bs.rng = counting;
  bs.nextInMs = 0;
  const blocked = new Set([0, 1, 2, 3]);
  assert(bs.update(50, badCtx({ blocked })) === null, 'planted with nowhere to go');
  assert(counting.draws === 0, 'an abandoned event drew ' + counting.draws);
  assert(bs.skipped === 1, 'not counted as skipped');
  // ...and it retries soon, rather than a whole interval later.
  assert(bs.nextInMs <= BadSpawner.RETRY_MS, 'retry too far away: ' + bs.nextInMs);
});

test('a successful event consumes exactly three draws', () => {
  const bs = badSetup();
  const counting = new CountingRng(11);
  bs.rng = counting;
  bs.nextInMs = 0;
  assert(bs.update(50, badCtx()), 'no plan');
  assert(counting.draws === 3, 'drew ' + counting.draws + ' (half, cell, interval)');
});

test('it does not spend a single draw of the round\'s own stream', () => {
  // The whole reason BadSpawner has its own stream: Spawner's seeded tests pin
  // its draw order, and a hazard must not be able to move it.
  const base = new Rng(777);
  const before = base.state;
  const bs = new BadSpawner(null, CONFIG);
  bs.reset(base, settings({ mode: 'split' }), CONFIG);
  nextBad(bs, badCtx());
  assert(base.state === before, 'the base stream moved');
});

test('the same seed gives the same bad squares', () => {
  const run = () => {
    const bs = badSetup();
    const out = [];
    for (let n = 0; n < 10; n++) { bs.nextInMs = 0; out.push(bs.update(50, badCtx())); }
    return out.map(p => p.cell + ':' + p.chargeTeam);
  };
  eq(run(), run(), 'not reproducible');
});

test('no new square starts in the last moments of a round', () => {
  const bs = badSetup();
  bs.nextInMs = 0;
  const timer = { remainingMs: BadSpawner.CUTOFF_MS - 1 };
  assert(bs.update(50, badCtx({ timer })) === null, 'spawned too close to the bell');
  timer.remainingMs = BadSpawner.CUTOFF_MS + 1000;
  assert(bs.update(50, badCtx({ timer })) !== null, 'never spawned with time left');
});

test('the gap between bad squares scales with the round length', () => {
  // 7-15% of the play time, whatever it is: the same share of a 30 s and a
  // 120 s round, never a fixed number of seconds.
  [30, 60, 120].forEach(secs => {
    const bs = badSetup({ sessionSeconds: secs });
    const ms = secs * 1000;
    near(bs.nextInMs, CONFIG.bad.firstDelayRatio * ms, 1e-6, secs + ' s first delay');
    const gaps = [];
    for (let n = 0; n < 30; n++) {
      bs.nextInMs = 0;
      assert(bs.update(50, badCtx()), 'no plan');
      gaps.push(bs.nextInMs);
    }
    gaps.forEach(g => {
      assert(g >= 0.07 * ms - 1e-6 && g <= 0.15 * ms + 1e-6,
        secs + ' s round: gap ' + Math.round(g) + ' ms is outside 7-15%');
    });
    assert(Math.max.apply(null, gaps) - Math.min.apply(null, gaps) > 0.01 * ms, 'no spread');
  });
});

test('the bad square is tuned sanely', () => {
  const b = CONFIG.bad;
  assert(b.penalty > 0, 'a bad square that gives points');
  assert(b.intervalRatio.min > 0 && b.intervalRatio.min <= b.intervalRatio.max, 'interval range');
  // The request: every 7-15% of the play time.
  near(b.intervalRatio.min, 0.07, 1e-12, 'min gap');
  near(b.intervalRatio.max, 0.15, 1e-12, 'max gap');
  assert(b.firstDelayRatio > 0, 'it can appear on the first frame');
  // Not a team colour: it must not be mistaken for one at a glance.
  CONFIG.teams.forEach(t => {
    assert(b.color !== CONFIG.palette[t.paletteIndex], 'the bad colour is a team colour');
  });
});

test('touching it removes it and charges once, to the half owner', () => {
  const field = new FieldModel(null);
  const mole = new MoleModel(null, {
    cell: 5, teamIndex: -1, lifetimeMs: 2000, role: MoleModel.ROLE.BAD,
    chargeTeam: 1, points: CONFIG.bad.penalty, color: 0x112233,
  }, CONFIG);
  field.plant(mole);
  assert(field.hasRole(MoleModel.ROLE.BAD), 'hasRole');
  assert(mole.color === 0x112233, 'the plan colour was ignored');
  assert(field.registerHit(5, 0, CONFIG) === 'bad', 'first touch');
  assert(field.moleAt(5) === null && !field.hasRole(MoleModel.ROLE.BAD), 'still on the field');
  // A jittering contact on the same cell finds nothing: bounded by construction.
  assert(field.registerHit(5, 10, CONFIG) === null, 'second touch charged again');

  const scores = new TeamScores(null, 2);
  scores.addHit(0, 3, false);
  scores.addHit(1, 3, false);
  scores.addPenalty(mole.chargeTeam, mole.points);
  eq(scores.snapshot().teams.map(t => t.points), [3, 3 - CONFIG.bad.penalty], 'who lost');
  assert(scores.snapshot().teams[1].penalties === CONFIG.bad.penalty, 'not itemised');
});

test('the bad square does not disturb the pair schedule\'s accounting', () => {
  // teamIndex -1 must be invisible to the per-team caps and to the scoreboard.
  const field = new FieldModel(null);
  field.plant(new MoleModel(null, {
    cell: 2, teamIndex: -1, lifetimeMs: 2000, role: MoleModel.ROLE.BAD, chargeTeam: 0,
    points: 2,
  }, CONFIG));
  CONFIG.teams.forEach((_t, i) => assert(field.aliveFor(i) === 0, 'counted against team ' + i));
  const scores = new TeamScores(null, 2);
  scores.addExpired(-1);
  assert(scores.snapshot().teams.every(t => t.expired === 0), 'an expiry was mis-filed');
});

// ================================================== the promo-video look ====
console.log('\n--- look and feel');

test('team names are title-cased for the corners and the results screen', () => {
  assert(SettingsStore.titleCase('NARANJA') === 'Naranja', 'one word');
  assert(SettingsStore.titleCase('LOS ROJOS') === 'Los Rojos', 'two words');
  assert(SettingsStore.titleCase('AZULES-MARINOS') === 'Azules-Marinos', 'hyphenated');
  assert(SettingsStore.titleCase('') === '', 'empty');
  // Every shipped name survives the round trip through resolveTeams.
  SettingsStore.resolveTeams(null, CONFIG).forEach(t => {
    assert(SettingsStore.titleCase(t.name)[0] === t.name[0], t.name);
  });
});

test('a touch plays a shrink, a ring that grows and a label that floats', () => {
  const fx = CONFIG.hitFx;
  assert(fx.ringTo > fx.ringFrom && fx.ringFrom > 0, 'the ring must grow outward from the block');
  assert(fx.shrinkMs > 0 && fx.shrinkMs < fx.ringMs, 'the block must be gone before the ring is');
  // A hit is shorter than an expiry: it snaps shut, an expiry sinks and fades.
  assert(fx.shrinkMs < CONFIG.anim.expire.durationMs, 'a hit is not quicker than an expiry');
  assert(fx.dots >= 4 && fx.dotMinPx <= fx.dotMaxPx, 'specks');
  // The bad ring is red like the rest of the UI's danger, and is not a team colour.
  assert(fx.badRing === CONFIG.colors.danger, 'the bad ring is not the danger colour');
  CONFIG.teams.forEach(t => assert(fx.badRing !== CONFIG.palette[t.paletteIndex], 'a team colour'));
});

test('the bad-block shake is horizontal-sized, brief and settles', () => {
  const s = CONFIG.shake;
  assert(s.amplitudePx > 0 && s.amplitudePx < 40, 'amplitude ' + s.amplitudePx);
  assert(s.durationMs >= 150 && s.durationMs <= 600, 'duration ' + s.durationMs);
  assert(s.cycles >= 2, 'a single swing is a nudge, not a shake');
  // The curve it runs on lands exactly back on zero.
  near(Easing.shake(1, s.cycles), 0, 1e-9, 'does not settle');
  near(Easing.shake(0, s.cycles), 0, 1e-9, 'does not start at rest');
});

test('the clock turns red before the last bell and never in a round it cannot', () => {
  const h = CONFIG.hud;
  assert(h.redAtSeconds > 0, 'never red');
  // The shortest round the dashboard allows must start white, or the ring is red
  // from the first frame.
  assert(h.redAtSeconds < SettingsStore.limits(CONFIG).sessionSeconds[0],
    'a minimum-length round starts red');
});

test('the confetti is sized to fill the screen, not an edge of it', () => {
  const c = CONFIG.confetti;
  assert(c.burst >= 60 && c.rainPerSecond > 0 && c.rainMs > 0, 'too little to fill a screen');
  assert(c.maxPieces >= c.burst, 'the cap would cut the burst');
  // The pieces must be able to reach every part of the screen: the burst has to
  // carry them across it, and the rain has to start over the whole width.
  assert(c.burstSpeedPxPerS[1] * 1.2 >= CONFIG.screen.logicalWidthPx / 2,
    'the burst cannot cross the screen');
  assert(c.sizePx[0] > 0 && c.sizePx[0] <= c.sizePx[1], 'piece sizes');
  assert(c.settlePerS > 0, 'pieces never settle into falling');
});

test('the countdown ring and the headline fit the screen', () => {
  const c = CONFIG.countdown;
  const r = c.discRadiusPx + c.ringWidthPx * 2;
  assert(r * 2 < CONFIG.screen.logicalHeightPx / 2, 'the disc is too big for the screen');
  assert(CONFIG.timeUpCard.wPx < CONFIG.screen.logicalWidthPx * 0.7, 'the TIEMPO card is too wide');
});

test('both teams are readable on the shipped dark panels', () => {
  // The video's panels are the page colour with a tenth of the team's colour in
  // it. The team colours are tints of mid-tone, so a panel must stay well darker
  // than either or the moles stop standing out of it.
  CONFIG.teams.forEach(t => {
    const panel = (() => {
      const mix = CONFIG.modes.split.panelMix;
      const bg = CONFIG.colors.background;
      const team = CONFIG.palette[t.paletteIndex];
      const ch = (a, b) => Math.round(a + (b - a) * mix);
      return (ch((bg >> 16) & 255, (team >> 16) & 255) << 16) |
             (ch((bg >> 8) & 255, (team >> 8) & 255) << 8) |
             ch(bg & 255, team & 255);
    })();
    const dl = luminance(CONFIG.palette[t.paletteIndex]) - luminance(panel);
    assert(dl > 70, 'team ' + t.key + ' is only ' + dl.toFixed(0) + ' luminance above its panel');
  });
});

test('every new string is Spanish and its punctuation is complete', () => {
  const A = SettingsStore.resolveTexts(null).attract;
  assert(A.pillSeconds(60) === '60 SEGUNDOS' && A.pillSeconds(1) === '1 SEGUNDO', 'seconds pill');
  assert(A.pillTeams(2) === '2 EQUIPOS' && A.pillTeams(1) === '1 EQUIPO', 'teams pill');
  assert(STRINGS.timeUp === '¡TIEMPO!', 'the time-up card');
  assert(STRINGS.title.split(' ').length === 3, 'the title is set as three words');
  assert(STRINGS.attract.headline.length === 2, 'the headline is two lines');
  assert(A.headline.length === 2, 'the resolved headline is two lines of words');
});

// ============================================================= tuning ====
console.log('\n--- tuning');

test('every level has numbers, a label and a blurb -- and normal has none', () => {
  CONFIG.levelOrder.forEach(key => {
    const words = STRINGS.levels[key];
    assert(words && words.label && words.label.length, key + ' has no label');
    assert(words.blurb && words.blurb.length > 20, key + ' has no usable blurb');
    if (key === SettingsStore.CUSTOM_LEVEL) {
      // Its numbers are the operator's, so an entry here would be a preset
      // that silently overrode what they typed.
      assert(!CONFIG.levels[key], 'custom has a preset in CONFIG.levels');
      return;
    }
    assert(CONFIG.levels[key], key + ' has no entry in CONFIG.levels');
  });
  Object.keys(CONFIG.levels).forEach(key => {
    assert(CONFIG.levelOrder.indexOf(key) !== -1,
      'CONFIG.levels.' + key + ' is in no level order');
  });
  // normal IS config.js, so writing its numbers down would be a second copy.
  eq(CONFIG.levels.normal, {}, 'normal carries its own numbers');
  eq(SettingsStore.levelOptions(CONFIG).map(o => o.key), CONFIG.levelOrder, 'picker order');
});

test('no preset makes the field more crowded, only faster', () => {
  // CONFIG.ramp's argument, applied to the presets: interval and lifetime move
  // by the same factor, so the expected number of moles on screen stays near
  // 2.4 per team at every level. A preset that broke this would be "harder" by
  // making the field unreadable rather than by being quicker.
  const cap = CONFIG.spawn.maxAlivePerTeam;
  CONFIG.levelOrder.forEach(key => {
    if (key === SettingsStore.CUSTOM_LEVEL) return;
    const v = SettingsStore.levelValues(key, CONFIG);
    [[v.lifetimeStartMs, v.spawnStartMs], [v.lifetimeEndMs, v.spawnEndMs]].forEach(pair => {
      const alive = pair[0] / pair[1];
      assert(alive > 1.5 && alive < cap - 0.5,
        key + ' leaves ' + alive.toFixed(2) + ' moles per team on screen (cap ' + cap + ')');
    });
    assert(v.spawnEndMs <= v.spawnStartMs && v.lifetimeEndMs <= v.lifetimeStartMs,
      key + ' gets easier as the round runs down');
  });
});

test('the levels are ordered: fácil is slower than normal, difícil faster', () => {
  const easy = SettingsStore.levelValues('facil', CONFIG);
  const normal = SettingsStore.levelValues('normal', CONFIG);
  const hard = SettingsStore.levelValues('dificil', CONFIG);
  assert(easy.spawnStartMs > normal.spawnStartMs, 'fácil is not slower');
  assert(hard.spawnStartMs < normal.spawnStartMs, 'difícil is not faster');
  assert(easy.lifetimeStartMs > normal.lifetimeStartMs, 'fácil moles are not longer-lived');
  assert(hard.lifetimeEndMs < normal.lifetimeEndMs, 'difícil moles are not shorter-lived');
  // The hard preset is for a phone as much as for the wall, so "a little
  // faster" is not enough: it has to be a different game.
  assert(hard.spawnEndMs <= normal.spawnEndMs * 0.7,
    'difícil ends at ' + hard.spawnEndMs + ' ms against normal\'s ' + normal.spawnEndMs);
  assert(hard.badPenalty > easy.badPenalty, 'the bad square costs no more on difícil');
  assert(hard.badEveryMinPct < easy.badEveryMinPct, 'bad squares are no commoner on difícil');
});

test('normal resolves to config.js, and a preset replaces the custom boxes', () => {
  // The level decides WHICH numbers are read, and nothing else: a custom
  // number must be invisible while a preset is selected, or an operator who
  // once typed one would carry it into every level.
  const typed = {
    spawnStartMs: 250, lifetimeStartMs: 9000, pointsNormal: 17, badPenalty: 9,
  };
  const asNormal = SettingsStore.resolvePlay(settings(Object.assign({
    difficulty: 'normal' }, typed)), CONFIG);
  eq(asNormal.ramp, CONFIG.ramp, 'normal is not config.js');
  assert(asNormal.points.normal === CONFIG.points.normal, 'a custom point value leaked');

  const asHard = SettingsStore.resolvePlay(settings(Object.assign({
    difficulty: 'dificil' }, typed)), CONFIG);
  const hard = SettingsStore.levelValues('dificil', CONFIG);
  assert(asHard.ramp.intervalMs.start === hard.spawnStartMs, 'the preset did not take');
  assert(asHard.bad.penalty === hard.badPenalty, 'the preset bad penalty did not take');
  assert(asHard.points.normal === CONFIG.points.normal, 'a custom point value leaked');

  const asCustom = SettingsStore.resolvePlay(settings(Object.assign({
    difficulty: 'custom' }, typed)), CONFIG);
  assert(asCustom.ramp.intervalMs.start === 250, 'custom ignored the boxes');
  assert(asCustom.points.normal === 17, 'custom ignored the points');
});

test('an unknown level falls back for the game and is an error for the dashboard', () => {
  const r = SettingsStore.normalize({ difficulty: 'imposible' }, CONFIG);
  assert(r.settings.difficulty === SettingsStore.DEFAULTS.difficulty, 'no fallback');
  assert(r.warnings.some(w => w.path === 'difficulty'), 'no warning');
  // The round still runs, on the default level's numbers.
  eq(SettingsStore.resolvePlay({ difficulty: 'imposible' }, CONFIG).ramp, CONFIG.ramp, 'ramp');
  const check = SettingsStore.validate(settings({ difficulty: 'imposible' }), CONFIG);
  assert(check.errors.some(e => e.path === 'difficulty'), 'validate let it through');
});

test('with nothing tuned, the round runs on config.js exactly', () => {
  // The promise the whole null-default scheme rests on: a wall nobody touched
  // plays what config.js argues for, including after config.js changes.
  const play = SettingsStore.resolvePlay(SettingsStore.DEFAULTS, CONFIG);
  eq(play.ramp, CONFIG.ramp, 'ramp');
  eq(play.special, CONFIG.special, 'special');
  eq(play.points, CONFIG.points, 'points');
  eq(play.bad, CONFIG.bad, 'bad square');
  // Everything it does not override comes through untouched, and by reference.
  assert(play.spawn === CONFIG.spawn, 'spawn was copied rather than passed through');
  assert(play.modes === CONFIG.modes, 'modes was copied rather than passed through');
  assert(play.palette === CONFIG.palette, 'palette was copied rather than passed through');
  eq(SettingsStore.resolvePlay(null, CONFIG).ramp, CONFIG.ramp, 'resolvePlay(null)');
});

test('resolvePlay never writes back into CONFIG', () => {
  // A derived cfg that mutated the shared one would be the worst outcome
  // available here: the next round, in the same page, would inherit it.
  const before = JSON.stringify(CONFIG);
  const play = SettingsStore.resolvePlay(settings({
    difficulty: 'custom', spawnStartMs: 300, pointsSpecial: 9, badPenalty: 5,
  }), CONFIG);
  assert(play.ramp.intervalMs.start === 300, 'the override did not take');
  assert(play.points.special === 9 && play.bad.penalty === 5, 'points');
  assert(JSON.stringify(CONFIG) === before, 'CONFIG was mutated');
});

test('an operator\'s tuning overrides, and a blank falls back', () => {
  const play = SettingsStore.resolvePlay(settings({
    difficulty: 'custom',
    spawnStartMs: 800,
    spawnEndMs: null,
    lifetimeStartMs: 3000,
    specialEveryNPairs: 0,
    pointsNormal: 2,
    badEveryMinPct: 20,
    badEveryMaxPct: 30,
  }), CONFIG);
  assert(play.ramp.intervalMs.start === 800, 'start');
  assert(play.ramp.intervalMs.end === CONFIG.ramp.intervalMs.end, 'a blank falls back');
  // The two ramps are independent now, so one overridden end of one of them
  // must leave the other three exactly as config.js has them.
  assert(play.ramp.lifetimeMs.start === 3000, 'lifetime start');
  assert(play.ramp.lifetimeMs.end === CONFIG.ramp.lifetimeMs.end, 'lifetime end falls back');
  assert(play.special.everyNPairs === 0, 'zero is a value, not a blank');
  assert(play.points.normal === 2 && play.points.special === CONFIG.points.special, 'points');
  near(play.bad.intervalRatio.min, 0.2, 1e-9, 'bad min');
  near(play.bad.intervalRatio.max, 0.3, 1e-9, 'bad max');
});

test('zero specials means no special ever, not every pair', () => {
  // Spawner.specialDue already reads everyN <= 0 as never; this pins that the
  // dashboard's 0 reaches it rather than being coerced to the default.
  assert(Spawner.specialDue(0, 0) === false, 'pair 0');
  assert(Spawner.specialDue(6, 0) === false, 'pair 6');
  const play = SettingsStore.resolvePlay(
    settings({ difficulty: 'custom', specialEveryNPairs: 0 }), CONFIG);
  const spawner = new Spawner(null, play).reset(new Rng(7), settings({
    mode: 'shared', cols: 6, rows: 4, sessionSeconds: 60,
  }), play);
  let specials = 0;
  const field = new FieldModel(null);
  for (let i = 0; i < 400; i++) {
    const plans = spawner.update(100, { field: field, blocked: null, timer: null });
    plans.forEach(p => { if (p.special) specials += 1; });
    // Keep the field clear so events are never abandoned.
    field.clear();
  }
  assert(specials === 0, 'the spawner planted ' + specials + ' specials');
});

test('the tuned numbers reach the two schedulers', () => {
  // End to end through the real objects, because the whole design rests on the
  // schedulers never learning that settings exist: they read a cfg, and this
  // is the cfg they are handed.
  const s = settings({
    mode: 'split', cols: 8, rows: 4, sessionSeconds: 100, difficulty: 'custom',
    spawnStartMs: 300, spawnEndMs: 300, pointsNormal: 4, pointsSpecial: 11,
    lifetimeStartMs: 1000, lifetimeEndMs: 1000,
    badPenalty: 6, badEveryMinPct: 50, badEveryMaxPct: 50,
  });
  const play = SettingsStore.resolvePlay(s, CONFIG);

  const spawner = new Spawner(null, play).reset(new Rng(3), s, play);
  const field = new FieldModel(null);
  // Past the opening delay, then one pair.
  let plans = [];
  for (let i = 0; i < 10 && !plans.length; i++) {
    plans = spawner.update(100, { field: field, blocked: null, timer: null });
  }
  assert(plans.length === CONFIG.teams.length, 'no pair was planted');
  // Pair 0 carries a special (0 % everyN === 0), so both tuned point values
  // are on the field at once -- which is the pair worth asserting.
  assert(plans.some(p => p.special), 'the opening pair lost its special');
  plans.forEach(p => {
    assert(p.points === (p.special ? 11 : 4),
      'a ' + (p.special ? 'special' : 'mole') + ' is worth ' + p.points);
    // The tuned life, with the special's shortening -- which is config.js's
    // and stays config.js's -- applied on top of it.
    const want = p.special ? 1000 * CONFIG.special.lifetimeScale : 1000;
    near(p.lifetimeMs, want, 1e-9,
      'a ' + (p.special ? 'special' : 'mole') + ' lives ' + p.lifetimeMs + ' ms');
  });
  near(spawner.nextIntervalMs, 300, 300 * CONFIG.spawn.intervalJitterRatio + 1e-9,
       'the next interval ignores the tuning');

  const bad = new BadSpawner(null, play).reset(new Rng(3), s, play);
  let plan = null;
  for (let i = 0; i < 400 && !plan; i++) {
    plan = bad.update(100, { field: new FieldModel(null), blocked: null, vacated: null,
                             timer: null });
  }
  assert(plan, 'no bad square was planted');
  assert(plan.points === 6, 'the bad square costs ' + plan.points);
  // 50% of a 100 s round, both ends of the range, so there is nothing to draw.
  near(bad.nextInMs, 50000, 1e-6, 'the gap ignores the tuning');
});

test('normalize repairs the tuning rather than refusing to boot', () => {
  const r = SettingsStore.normalize({
    spawnStartMs: 1, pointsSpecial: 'x', badEveryMinPct: 40, badEveryMaxPct: 10,
    specialEveryNPairs: '',
  }, CONFIG);
  const s = r.settings;
  const startRange = SettingsStore.playFields(CONFIG)
    .filter(f => f.key === 'spawnStartMs')[0].range;
  assert(s.spawnStartMs === startRange[0], 'a too-small interval was not clamped');
  assert(s.pointsSpecial === null, 'a non-number was kept');
  assert(s.specialEveryNPairs === null, 'a blank became a number');
  // Swapped, not rejected: normalize has to boot from whatever is stored.
  assert(s.badEveryMinPct === 10 && s.badEveryMaxPct === 40,
         'the gap was left inside out: ' + s.badEveryMinPct + '-' + s.badEveryMaxPct);
  assert(r.warnings.length >= 3, 'the dashboard was told about none of it');
});

test('validate is strict about the tuning and says where', () => {
  assert(SettingsStore.validate(SettingsStore.DEFAULTS, CONFIG).ok, 'defaults are invalid');
  const r = SettingsStore.validate(settings({
    spawnStartMs: 10, pointsNormal: 1.5, badEveryMinPct: 40, badEveryMaxPct: 10,
    spawnEndMs: null,
  }), CONFIG);
  const paths = r.errors.map(e => e.path);
  ['spawnStartMs', 'pointsNormal', 'badEveryMaxPct'].forEach(p => {
    assert(paths.indexOf(p) !== -1, 'no error for ' + p + ' in ' + paths.join(','));
  });
  assert(paths.indexOf('spawnEndMs') === -1, 'a blank box was reported as an error');
});

test('the tuning survives a save and a load, and an old save gains none', () => {
  const mem = memStore();
  const saved = new SettingsStore(null, CONFIG, mem)
    .save(settings({ spawnStartMs: 900, specialEveryNPairs: 3 }));
  assert(saved.errors.length === 0, 'save refused: ' + JSON.stringify(saved.errors));
  const back = new SettingsStore(null, CONFIG, mem).load().settings;
  assert(back.spawnStartMs === 900 && back.specialEveryNPairs === 3, 'round trip');
  assert(back.pointsNormal === null, 'an untouched field came back as a number');

  const old = memStore();
  old.setItem(SettingsStore.STORAGE_KEY, JSON.stringify({
    version: 1, mode: 'split', cols: 8, rows: 4, sessionSeconds: 60,
    logoKey: 'logo', logo: { present: false },
  }));
  const loaded = new SettingsStore(null, CONFIG, old).load();
  assert(loaded.settings.spawnStartMs === null, 'a save from before Juego gained tuning');
  eq(loaded.warnings, [], 'an old save must not warn');
});

test('every tunable field has a usable range around the number it ships', () => {
  const seen = {};
  SettingsStore.playFields(CONFIG).forEach(f => {
    assert(!seen[f.key], 'two fields claim the key "' + f.key + '"');
    seen[f.key] = true;
    assert(typeof f.shipped === 'number' && Number.isFinite(f.shipped),
      f.key + ' has no shipped number -- its path into CONFIG is wrong');
    assert(f.shipped >= f.range[0] && f.shipped <= f.range[1],
      f.key + ' ships ' + f.shipped + ', outside its own range ' + f.range.join('-'));
    assert(STRINGS.dashboard.play.fields[f.key],
      f.key + ' has no label in STRINGS.dashboard.play.fields');
    // The schema's own key, so the dashboard can find the box by convention.
    assert(SettingsStore.DEFAULTS[f.key] === null,
      f.key + ' does not default to null, so it carries a copy of a CONFIG number');
  });
});

// ============================================================== texts ====
console.log('\n--- texts');

test('with nothing typed, the resolved text is exactly the shipped text', () => {
  // The same promise resolveTeams makes, and the one that lets strings.js stay
  // the only place a phrase is written: an untouched wall must follow it.
  const t = SettingsStore.resolveTexts(SettingsStore.DEFAULTS);
  assert(t.title === STRINGS.title, 'title');
  assert(t.attract.prompt === STRINGS.attract.prompt, 'prompt');
  assert(t.countdown.go === STRINGS.countdown.go, 'go word');
  assert(t.timeUp === STRINGS.timeUp, 'time-up card');
  assert(t.winner.again === STRINGS.winner.again, 'play-again button');
  assert(t.caption.team === STRINGS.caption.team, 'caption');
  assert(t.notices.noLogo === STRINGS.notices.noLogo, 'notice');
  eq(t.attract.headline, STRINGS.attract.headline, 'headline, word for word');
  // And from nothing at all: how src/texts.js builds TEXTS before any settings
  // have been read.
  eq(SettingsStore.resolveTexts(null), t, 'resolveTexts(null)');
});

test('every editable field is reachable, labelled and bounded', () => {
  const D = STRINGS.dashboard.texts;
  const seen = {};
  SettingsStore.TEXT_FIELDS.forEach(f => {
    assert(!seen[f.key], 'two fields claim the key "' + f.key + '"');
    seen[f.key] = true;
    assert(typeof f.shipped === 'string' && f.shipped.length,
      f.key + ' has no shipped word -- its path into STRINGS is wrong');
    assert(f.shipped.length <= f.max,
      f.key + ' ships ' + f.shipped.length + ' characters into a ' + f.max + ' limit');
    assert(D.fields[f.key], f.key + ' has no label in STRINGS.dashboard.texts.fields');
    assert(D.groups[f.group], f.key + ' is in group "' + f.group + '", which has no heading');
  });
  Object.keys(D.fields).forEach(key => {
    assert(seen[key], 'STRINGS.dashboard.texts.fields.' + key + ' labels no field');
  });
  eq(SettingsStore.textGroups(), Object.keys(D.groups), 'groups, in order');
});

test('an operator\'s wording overrides, and a blank falls back', () => {
  const t = SettingsStore.resolveTexts(settings({
    texts: {
      title: '  Dale que va  ',
      prompt: '',
      hitOne: 'toque', hitMany: 'toques',
      headlineTop: 'Tocá  fuerte.',
    },
  }));
  assert(t.title === 'Dale que va', 'trimmed: "' + t.title + '"');
  assert(t.attract.prompt === STRINGS.attract.prompt, 'a blank box falls back');
  assert(t.units.breakdown(1, 2) === '1 toque, 2 especiales', 'breakdown: ' + t.units.breakdown(1, 2));
  eq(t.attract.headline[0], ['Tocá', 'fuerte.'], 'a headline splits on its spaces');
});

test('normalize repairs the wording rather than refusing to boot', () => {
  const r = SettingsStore.normalize({
    texts: {
      title: 'z'.repeat(80),
      prompt: '   ',
      go: 7,
      somethingNewer: 'de una versión más nueva',
    },
  }, CONFIG);
  const t = r.settings.texts;
  const max = SettingsStore.TEXT_FIELDS.filter(f => f.key === 'title')[0].max;
  assert(t.title.length === max, 'a long title was not cut: ' + t.title.length);
  assert(!('prompt' in t), 'a blank box was stored rather than dropped');
  assert(!('go' in t), 'a non-string was kept');
  // Rollback safety, same promise normalize() makes for unknown top-level keys.
  assert(t.somethingNewer === 'de una versión más nueva', 'an unknown key was destroyed');
  assert(r.warnings.length >= 2, 'the dashboard was told about none of it');
});

test('validate is strict about the wording and says where', () => {
  const r = SettingsStore.validate(settings({
    texts: { timeUp: 'x'.repeat(40), go: 42, prompt: '' },
  }), CONFIG);
  const paths = r.errors.map(e => e.path);
  ['texts.timeUp', 'texts.go'].forEach(p => {
    assert(paths.indexOf(p) !== -1, 'no error for ' + p + ' in ' + paths.join(','));
  });
  assert(paths.indexOf('texts.prompt') === -1, 'a blank box was reported as an error');
});

test('no screen reads the shipped words behind the operator\'s back', () => {
  // The point of TEXTS: a view that reads STRINGS directly is a view the
  // dashboard cannot reach, and the failure is invisible -- the wall just keeps
  // saying the old word on that ONE screen. Code only; the comments in these
  // files talk about STRINGS on purpose.
  ['attract-screen.js', 'countdown-screen.js', 'winner-screen.js',
   'team-captions.js', 'time-up-card.js', 'hud.js', 'game.js'].forEach(file => {
    source(file).split('\n').forEach((line, i) => {
      const code = line.trim();
      if (code.indexOf('*') === 0 || code.indexOf('//') === 0 || code.indexOf('/*') === 0) return;
      assert(code.indexOf('STRINGS.') === -1,
        file + ':' + (i + 1) + ' reads STRINGS directly; it must read TEXTS');
    });
  });
});

test('the wording survives a save and a load, and an old save gains none', () => {
  const mem = memStore();
  const store = new SettingsStore(null, CONFIG, mem);
  const saved = store.save(settings({ texts: { title: 'Topos', winnerPill: 'CAMPEÓN' } }));
  assert(saved.errors.length === 0, 'save refused: ' + JSON.stringify(saved.errors));
  const back = new SettingsStore(null, CONFIG, mem).load().settings;
  eq(back.texts, { title: 'Topos', winnerPill: 'CAMPEÓN' }, 'round trip');
  assert(SettingsStore.resolveTexts(back).winner.pill === 'CAMPEÓN', 'resolved');

  const old = memStore();
  old.setItem(SettingsStore.STORAGE_KEY, JSON.stringify({
    version: 1, mode: 'split', cols: 8, rows: 4, sessionSeconds: 60,
    logoKey: 'logo', logo: { present: false },
  }));
  const loaded = new SettingsStore(null, CONFIG, old).load();
  eq(loaded.settings.texts, {}, 'a save from before Textos gained wording');
  eq(loaded.warnings, [], 'an old save must not warn');
});

// ============================================================= sound =====
console.log('\n--- Sound');

/**
 * A stand-in for an AudioContext that records what is scheduled: oscillator
 * start/stop times and frequencies, noise sources, and the last value each bus
 * gain was steered to. Enough to test WHEN and WHETHER things play, which is
 * the logic; what they sound like is for ears (and the offline render check).
 */
function stubContext(state) {
  const rec = { osc: 0, noise: 0, starts: [], stops: [], freqs: [] };
  const param = () => ({
    target: undefined,
    setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    setTargetAtTime(v) { this.target = v; },
  });
  const node = () => ({
    connect() {}, gain: param(), Q: param(), frequency: param(), detune: { value: 0 },
    start() {}, stop() {},
  });
  return {
    state: state || 'running', currentTime: 0, sampleRate: 100, destination: {}, rec: rec,
    createGain: node, createDynamicsCompressor: node, createBiquadFilter: node,
    createOscillator() {
      rec.osc++;
      const n = node();
      n.frequency = Object.assign(param(), { setValueAtTime(v) { rec.freqs.push(v); } });
      n.start = t => rec.starts.push(t);
      n.stop = t => rec.stops.push(t);
      return n;
    },
    createBufferSource() {
      rec.noise++;
      const n = node();
      n.start = t => rec.starts.push(t);
      n.stop = t => rec.stops.push(t);
      return n;
    },
    createBuffer: (c, len) => ({ getChannelData: () => new Float32Array(len) }),
    resume() {}, close() {},
  };
}

function fx(state, mutate) {
  const ctx = stubContext(state);
  return { ctx: ctx, sfx: new SoundFx(cfgWith(mutate), { context: ctx }) };
}

test('every cue is silent until the context is running', () => {
  const { ctx, sfx } = fx('suspended');
  assert(!sfx.running, 'a suspended context reported running');
  sfx.coin(); sfx.beep(); sfx.go(); sfx.hit(0); sfx.special(1); sfx.bad(0); sfx.penalty(1);
  sfx.reject(); sfx.specialAppear(); sfx.badAppear(); sfx.expire(); sfx.clockTick(3);
  sfx.timeUp(); sfx.fanfare(false); sfx.fanfare(true);
  sfx.setMood('play'); sfx.update(16);
  assert(ctx.rec.osc === 0 && ctx.rec.noise === 0, 'something was scheduled while suspended');
});

test('the game never depends on sound: no context at all is a quiet no-op', () => {
  const sfx = new SoundFx(CONFIG);   // the vm has no window, so Web Audio is absent
  assert(!sfx.running && sfx.ctx === null, 'created a context without a window');
  sfx.coin(); sfx.hit(0); sfx.fanfare(false); sfx.setMood('play'); sfx.update(16);
  sfx.configure({ music: true, sfx: true, musicVolume: 1, sfxVolume: 1 });
  sfx.destroy();
});

test('music plays only with a mood, and only schedules inside its lookahead', () => {
  const { ctx, sfx } = fx();
  sfx.update(16);
  assert(ctx.rec.osc === 0 && ctx.rec.noise === 0, 'music played with no mood');
  sfx.setMood('play');
  sfx.update(16);
  assert(ctx.rec.osc > 0 && ctx.rec.noise > 0, 'no mood-driven notes were scheduled');
  assert(Math.max.apply(null, ctx.rec.starts) < 0.3 + 1e-9,
    'scheduled past the 0.3 s lookahead: ' + Math.max.apply(null, ctx.rec.starts));
  const lastStep = Math.max.apply(null, ctx.rec.starts);
  const before = ctx.rec.starts.length;
  sfx.update(16);
  assert(ctx.rec.starts.length === before, 'the same steps were scheduled twice');
  ctx.currentTime = 0.3;
  sfx.update(16);
  const fresh = ctx.rec.starts.slice(before);
  assert(fresh.length > 0, 'the next steps were never scheduled');
  assert(Math.min.apply(null, fresh) > lastStep, 'a step was scheduled twice');
});

test('a held-back mood stays silent until its delay has passed', () => {
  const { ctx, sfx } = fx();
  sfx.setMood('attract', 3.5);
  sfx.update(16);
  assert(ctx.rec.osc === 0 && ctx.rec.noise === 0, 'it played inside the delay');
  ctx.currentTime = 3.4;
  sfx.update(16);
  assert(ctx.rec.osc + ctx.rec.noise > 0, 'it never started');
  assert(Math.min.apply(null, ctx.rec.starts) >= 3.5, 'it started before the delay ended');
});

test('the tune speeds up with the round, from the first tempo to the last', () => {
  const { sfx } = fx();
  sfx.setMood('play');
  let last = 0;
  for (let i = 0; i <= 10; i++) {
    sfx.setIntensity(i / 10, false);
    assert(sfx.bpm > last, 'tempo did not rise at ' + i / 10);
    last = sfx.bpm;
  }
  sfx.setIntensity(0, false);
  near(sfx.bpm, CONFIG.audio.bpm.start, 1e-9, 'tempo at the start');
  sfx.setIntensity(1, false);
  near(sfx.bpm, CONFIG.audio.bpm.end, 1e-9, 'tempo at the end');
  sfx.setIntensity(7, false);
  near(sfx.bpm, CONFIG.audio.bpm.end, 1e-9, 'intensity is clamped');
  sfx.setMood('attract');
  near(sfx.bpm, CONFIG.audio.bpm.attract, 1e-9, 'the idle tune has its own tempo');
  assert(CONFIG.audio.bpm.attract < CONFIG.audio.bpm.start, 'idle should be calmer than play');
});

test('the last seconds lift the key, and the idle tune never does', () => {
  const { sfx } = fx();
  sfx.setMood('play');
  sfx.setIntensity(0.9, false);
  sfx.scheduleStep(0, 0);
  assert(sfx.keyShift === 0, 'shifted without hurry');
  sfx.setIntensity(0.95, true);
  sfx.scheduleStep(5, 0);
  assert(sfx.keyShift === 0, 'shifted mid-bar: the key may only change on a bar line');
  sfx.scheduleStep(16, 0);   // step 16 is the first of bar 2
  assert(sfx.keyShift === 2, 'no key lift in the last seconds');
  sfx.setIntensity(0.95, false);
  sfx.scheduleStep(32, 0);
  assert(sfx.keyShift === 0, 'the key should drop back once the last seconds are over');
  sfx.setIntensity(0.95, true);
  sfx.scheduleStep(0, 0);
  sfx.setMood('attract');
  sfx.scheduleStep(0, 0);
  assert(sfx.keyShift === 0, 'the idle tune was transposed');
});

test('a hit climbs a scale with the team\'s streak, then starts over after a gap', () => {
  const { ctx, sfx } = fx();
  const pluck = () => {
    const n = ctx.rec.freqs.length;
    return { call: f => { f(); return ctx.rec.freqs[n]; } };
  };
  const f = [];
  for (let i = 0; i < 4; i++) f.push(pluck().call(() => sfx.hit(0)));
  assert(f[0] < f[1] && f[1] < f[2] && f[2] < f[3], 'the pitch did not climb: ' + f.join(','));
  for (let i = 0; i < 12; i++) sfx.hit(0);
  const top = pluck().call(() => sfx.hit(0));
  const top2 = pluck().call(() => sfx.hit(0));
  near(top, top2, 1e-9, 'the climb must cap');
  ctx.currentTime += CONFIG.audio.streakGapMs / 1000 + 0.1;
  near(pluck().call(() => sfx.hit(0)), f[0], 1e-9, 'a gap should start the climb over');
});

test('a bad square breaks that team\'s streak and no one else\'s', () => {
  const { ctx, sfx } = fx();
  sfx.hit(0); sfx.hit(0); sfx.hit(1); sfx.hit(1);
  sfx.bad(0);
  assert(sfx.streak[0] === 0, 'the bad square did not reset its team');
  assert(sfx.streak[1] === 2, 'it reset the other team too');
  sfx.hit(0);
  assert(sfx.streak[0] === 1, 'a hit after the reset should restart at one');
  assert(ctx.rec.osc > 0, 'nothing played');
});

test('the two teams\' hit sounds are told apart but sit in one scale', () => {
  const a = fx(); const b = fx();
  const n0 = a.ctx.rec.freqs.length; a.sfx.hit(0); const t0 = a.ctx.rec.freqs[n0];
  const n1 = b.ctx.rec.freqs.length; b.sfx.hit(1); const t1 = b.ctx.rec.freqs[n1];
  assert(t1 > t0, 'team 1 is not above team 0');
  // Semitones above team 0, taken from the scale: both are pentatonic degrees of C.
  const semis = Math.round(12 * Math.log(t1 / t0) / Math.LN2);
  assert(SoundFx.PENTATONIC.indexOf(semis) !== -1, semis + ' semitones is out of the scale');
});

test('the clock ticks once a second, only in the last stretch, never at zero', () => {
  const { ctx, sfx } = fx();
  const red = CONFIG.hud.redAtSeconds;
  sfx.clockTick(red + 1);
  assert(ctx.rec.osc === 0, 'ticked before the last stretch');
  sfx.clockTick(red);
  assert(ctx.rec.osc === 1, 'no tick at ' + red);
  sfx.clockTick(red); sfx.clockTick(red); sfx.clockTick(red);
  assert(ctx.rec.osc === 1, 'ticked twice in one second');
  sfx.clockTick(3);
  assert(ctx.rec.osc === 3, 'the last three seconds are double ticks');
  sfx.clockTick(0);
  assert(ctx.rec.osc === 3, 'ticked at zero');
});

test('a mole expiring is throttled, and expireGain 0 silences it', () => {
  const { ctx, sfx } = fx();
  sfx.expire(); sfx.expire(); sfx.expire();
  assert(ctx.rec.osc === 1, 'three expiries in one instant made ' + ctx.rec.osc + ' blips');
  ctx.currentTime = 1;
  sfx.expire();
  assert(ctx.rec.osc === 2, 'a later expiry stayed silent');
  const off = fx('running', c => { c.audio.expireGain = 0; });
  off.sfx.expire();
  assert(off.ctx.rec.osc === 0, 'expireGain 0 still made a sound');
});

test('the winner\'s fanfare ends before the idle tune comes back, and a tie is shorter', () => {
  const win = fx(); win.sfx.fanfare(false);
  const tie = fx(); tie.sfx.fanfare(true);
  const end = c => Math.max.apply(null, c.rec.stops);
  assert(end(win.ctx) < 3.5, 'the fanfare outlasts the 3.5 s Game holds the music back: ' + end(win.ctx));
  assert(end(tie.ctx) < end(win.ctx), 'a tie should be the shorter fanfare');
  assert(win.ctx.rec.osc > 10, 'a fanfare is more than a few notes');
});

test('configure steers the buses; muting silences the master', () => {
  const { ctx, sfx } = fx();
  const A = CONFIG.audio;
  sfx.configure({ music: false, sfx: true, musicVolume: 0.5, sfxVolume: 0.5 });
  assert(sfx.musicBus.gain.target === 0, 'music off still had gain');
  near(sfx.sfxBus.gain.target, A.mixSfx * 0.5, 1e-9, 'effects gain');
  sfx.configure({ music: true, sfx: false, musicVolume: 1, sfxVolume: 1 });
  near(sfx.musicBus.gain.target, A.mixMusic, 1e-9, 'music gain at 100%');
  assert(sfx.sfxBus.gain.target === 0, 'effects off still had gain');
  assert(sfx.master.gain.target === 1, 'master should be open');
  assert(sfx.toggleMute() === true && sfx.master.gain.target === 0, 'mute did not close the master');
  assert(sfx.toggleMute() === false && sfx.master.gain.target === 1, 'unmute did not reopen it');
  sfx.configure({ music: true, sfx: true, musicVolume: 9, sfxVolume: -3 });
  near(sfx.musicBus.gain.target, A.mixMusic, 1e-9, 'a volume above 1 is clamped');
  assert(sfx.sfxBus.gain.target === 0, 'a negative volume is clamped to silence');
});

test('reset forgets the last round\'s streaks, intensity and clock', () => {
  const { ctx, sfx } = fx();
  sfx.hit(0); sfx.hit(0); sfx.setIntensity(0.8, true); sfx.clockTick(5);
  sfx.reset();
  eq(sfx.streak, [0, 0, 0, 0], 'streaks');
  assert(sfx.intensity === 0 && sfx.hurry === false, 'intensity and hurry');
  const before = ctx.rec.osc;
  sfx.clockTick(5);
  assert(ctx.rec.osc === before + 1, 'the same second should tick again after a reset');
});

test('SettingsStore.resolveAudio: shipped levels, overrides, clamping, garbage', () => {
  const shipped = SettingsStore.resolveAudio(null, CONFIG);
  eq(shipped, {
    music: true, sfx: true,
    musicVolume: CONFIG.audio.shippedPct.music / 100,
    sfxVolume: CONFIG.audio.shippedPct.sfx / 100,
  }, 'nothing set');
  eq(SettingsStore.resolveAudio(SettingsStore.DEFAULTS, CONFIG), shipped, 'DEFAULTS mean the shipped levels');
  const set = SettingsStore.resolveAudio({ musicOn: false, sfxOn: false, musicVolume: 20, sfxVolume: 100 }, CONFIG);
  eq(set, { music: false, sfx: false, musicVolume: 0.2, sfxVolume: 1 }, 'operator values');
  eq(SettingsStore.resolveAudio({ musicVolume: 500, sfxVolume: -5 }, CONFIG).musicVolume, 1, 'clamped high');
  eq(SettingsStore.resolveAudio({ musicVolume: 500, sfxVolume: -5 }, CONFIG).sfxVolume, 0, 'clamped low');
  [null, '', 'loud', undefined, NaN].forEach(v => {
    const r = SettingsStore.resolveAudio({ musicVolume: v, sfxVolume: v }, CONFIG);
    eq([r.musicVolume, r.sfxVolume], [shipped.musicVolume, shipped.sfxVolume], 'garbage ' + String(v));
  });
  eq(SettingsStore.resolveAudio({ musicVolume: 0 }, CONFIG).musicVolume, 0, '0 is a volume, not blank');
});

test('normalize repairs the sound settings; validate is strict about the volumes', () => {
  const n = SettingsStore.normalize(settings({
    musicVolume: 250, sfxVolume: 'abc', musicOn: 0, sfxOn: undefined,
  }), CONFIG);
  assert(n.settings.musicVolume === 100, 'high volume not clamped: ' + n.settings.musicVolume);
  assert(n.settings.sfxVolume === null, 'garbage volume should fall back to the shipped level');
  assert(n.settings.musicOn === false, 'musicOn should coerce to a boolean');
  assert(n.settings.sfxOn === true, 'an absent sfxOn should be the default');
  const paths = n.warnings.map(w => w.path);
  assert(paths.indexOf('musicVolume') !== -1 && paths.indexOf('sfxVolume') !== -1,
    'no warning for the repaired volumes: ' + paths.join(','));

  assert(SettingsStore.validate(SettingsStore.DEFAULTS, CONFIG).ok, 'defaults are invalid');
  assert(SettingsStore.validate(settings({ musicVolume: 0, sfxVolume: 100 }), CONFIG).ok, 'the bounds are legal');
  const bad = SettingsStore.validate(settings({ musicVolume: 101, sfxVolume: 3.5 }), CONFIG)
    .errors.map(e => e.path);
  assert(bad.indexOf('musicVolume') !== -1, 'musicVolume 101 was accepted');
  assert(bad.indexOf('sfxVolume') !== -1, 'a fractional volume was accepted');
  assert(SettingsStore.validate(settings({ musicVolume: null, sfxVolume: '' }), CONFIG).ok,
    'a blank volume means the shipped level and must be legal');
});

test('the sound settings survive a save and a load, and an old save gains the defaults', () => {
  const mem = memStore();
  const saved = new SettingsStore(null, CONFIG, mem)
    .save(settings({ musicOn: false, sfxVolume: 35 }));
  assert(saved.errors.length === 0, 'save refused: ' + JSON.stringify(saved.errors));
  const back = new SettingsStore(null, CONFIG, mem).load().settings;
  assert(back.musicOn === false && back.sfxVolume === 35, 'round trip');
  assert(back.musicVolume === null, 'an untouched volume came back as a number');

  const old = memStore();
  old.setItem(SettingsStore.STORAGE_KEY, JSON.stringify({
    version: 1, mode: 'split', cols: 8, rows: 4, sessionSeconds: 60,
    logoKey: 'logo', logo: { present: false },
  }));
  const loaded = new SettingsStore(null, CONFIG, old).load();
  assert(loaded.settings.musicOn === true && loaded.settings.sfxOn === true, 'switches default on');
  assert(loaded.settings.musicVolume === null && loaded.settings.sfxVolume === null, 'volumes default unset');
  eq(loaded.warnings, [], 'an old save must not warn');
});

test('audio.js touches no window when loaded and is not wired to the clock', () => {
  const code = source('audio.js').split('\n').filter(line => {
    const t = line.trim();
    return !(t.indexOf('*') === 0 || t.indexOf('//') === 0 || t.indexOf('/*') === 0);
  }).join('\n');
  assert(!/\bsetTimeout\b|\bsetInterval\b|requestAnimationFrame/.test(code),
    'audio.js must advance from Game.tick, not a timer');
  assert(!/\bSTRINGS\./.test(code), 'audio.js has no words to say');
});

// ======================================================== self-contained ====
console.log('\n--- Self-contained');

const WHACK_DIR = path.join(__dirname, '..');

test('the page loads nothing from outside its own folder', () => {
  // whackGame/ is uploaded on its own to static hosts such as GitHub Pages. A
  // single "../vendor/x.js" or "../../client/y.js" left in a page is a 404 there
  // and a game that never starts, and it would work fine on the dev server
  // (rooted at the repo), so nothing else would ever say so.
  const pages = [['index.html', 'index.html'], ['dashboard/index.html', 'dashboard/index.html']];
  pages.forEach(([label, rel]) => {
    const html = fs.readFileSync(path.join(WHACK_DIR, rel), 'utf8')
      .replace(/<!--[\s\S]*?-->/g, '');   // comments may name paths
    const depth = rel.split('/').length - 1;        // folders below whackGame/
    const refs = [];
    html.replace(/\b(?:src|href)\s*=\s*["']([^"'#?]+)["']/g, (m, u) => { refs.push(u); return m; });
    html.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/g, (m, u) => { refs.push(u); return m; });
    refs.forEach(u => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.indexOf('//') === 0) {
        throw new Error(label + ' loads a remote file: ' + u);
      }
      const ups = (u.match(/\.\.\//g) || []).length;
      assert(ups <= depth, label + ' reaches outside whackGame/: ' + u);
      // Case-exact, because the host's file system is: Windows would find
      // Lib/Pixi.min.js and GitHub Pages would not.
      const resolved = path.normalize(path.join(WHACK_DIR, path.dirname(rel), u));
      const parts = path.relative(WHACK_DIR, resolved).split(path.sep);
      let dir = WHACK_DIR;
      parts.forEach(p => {
        assert(fs.readdirSync(dir).indexOf(p) !== -1,
          label + ' references ' + u + ' but ' + p + ' is not in ' + path.relative(WHACK_DIR, dir) +
          ' (exact case)');
        dir = path.join(dir, p);
      });
    });
    assert(refs.length > 10, label + ': found only ' + refs.length + ' references; the scan is broken');
  });
});

test('lib/ holds byte-identical copies of the shared files', () => {
  // The copies exist so the folder stands alone; the originals stay where
  // blocksGame/ and balloonGame/ load them. If someone upgrades PixiJS or fixes
  // ScreenFit in one place only, this says so. Skipped when the originals are
  // not there -- the folder was uploaded by itself, which is the point.
  const pairs = [
    ['pixi.min.js', path.join(WHACK_DIR, '..', 'vendor', 'pixi.min.js')],
    ['screen-fit.js', path.join(WHACK_DIR, '..', 'client', 'screen-fit.js')],
    ['touch-client.js', path.join(WHACK_DIR, '..', 'client', 'touch-client.js')],
  ];
  pairs.forEach(([name, original]) => {
    const copy = path.join(WHACK_DIR, 'lib', name);
    assert(fs.existsSync(copy), 'lib/' + name + ' is missing');
    if (!fs.existsSync(original)) return;
    assert(fs.readFileSync(copy).equals(fs.readFileSync(original)),
      'lib/' + name + ' differs from ' + path.relative(WHACK_DIR, original));
  });
});

// ============================================================ summary ====
console.log('');
if (failures.length === 0) {
  console.log('all ' + passed + ' passed');
} else {
  console.log(failures.length + ' failed, ' + passed + ' passed\n');
  failures.forEach(f => console.log('  ' + f.name + '\n    ' + (f.err && f.err.stack)));
  process.exit(1);
}

/**
 * Loads the Pixi-free src/ classes into Node.
 *
 * These files declare bare top-level ES6 classes with no module.exports, so
 * require() cannot reach them: a top-level `class` creates a binding in the
 * global *declarative* environment, not a property on the global object. So
 * `ctx.FieldModel` is undefined no matter how the file is evaluated, and the
 * last script below is how the classes get out.
 *
 * Separate runInContext calls in ONE context share that global lexical
 * environment, so each file sees the classes the previous ones declared -- the
 * same mechanism that makes the <script> tags in index.html work. One call per
 * file rather than concatenating the sources, because concatenating would
 * destroy the line numbers in every stack trace.
 *
 * The context is deliberately bare -- no window, no document, no localStorage.
 * That makes this the loader AND the enforcement mechanism for "these files are
 * DOM-free": add a document.getElementById to spawner.js and the suite fails
 * here, loudly, instead of the class quietly becoming untestable.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', 'src');

// Dependency order, same as index.html.
const FILES = [
  'config.js',
  'strings.js',
  'rng.js',
  'easing.js',
  'stagger.js',
  'storage-probe.js',
  'tween.js',
  'grid-geometry.js',
  'split-field.js',
  'settings-store.js',
  // The resolved wording the screens draw. After settings-store.js, which is
  // what resolves it.
  'texts.js',
  'mole-model.js',
  'field-model.js',
  'spawner.js',
  'bad-spawner.js',
  'touch-resolver.js',
  'session-timer.js',
  'team-scores.js',
  'state-machine.js',
  // Web Audio, but written so that LOADING it touches no window: the tests drive
  // it through a stub context. After settings-store.js, whose output it takes.
  'audio.js',
];

const NAMES = [
  'CONFIG', 'STRINGS', 'Rng', 'Easing', 'Stagger', 'StorageProbe',
  'Tween', 'Tweener',
  'GridGeometry', 'SplitField', 'SettingsStore', 'TEXTS', 'MoleModel', 'FieldModel',
  'Spawner', 'BadSpawner', 'TouchResolver', 'SessionTimer', 'TeamScores', 'StateMachine',
  'SoundFx',
];

function load(extraGlobals) {
  const sandbox = { console: console };
  if (extraGlobals) {
    Object.keys(extraGlobals).forEach(k => { sandbox[k] = extraGlobals[k]; });
  }
  // Math, JSON and Date are intrinsics of the new realm and arrive for free.
  const ctx = vm.createContext(sandbox);

  for (let i = 0; i < FILES.length; i++) {
    const file = FILES[i];
    const source = fs.readFileSync(path.join(SRC, file), 'utf8');
    vm.runInContext(source, ctx, { filename: file });
  }

  vm.runInContext(
    'globalThis.__exports = { ' + NAMES.join(', ') + ' };',
    ctx, { filename: '__exports' }
  );
  return ctx.__exports;
}

module.exports = { load: load, FILES: FILES, NAMES: NAMES, SRC: SRC };

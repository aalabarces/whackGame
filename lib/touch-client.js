/**
 * Lidar touch bridge: WebSocket in, synthetic PointerEvents out.
 *
 * The point of this file is that nothing downstream knows the lidar exists. The
 * server sends {type, id, x, y, t} in physical screen pixels; this dispatches
 * ordinary `pointerdown`/`pointermove`/`pointerup` on the element under the
 * touch, so PixiJS, Three.js, a plain DOM UI -- anything that already handles
 * pointers -- works with no changes.
 *
 * Two things are easy to get wrong and silent when you do:
 *
 *   1. `buttons` must be 1 on pointermove. Engines test `event.buttons > 0` to
 *      decide a pointer is still in contact, so a move with buttons 0 does not
 *      merely get ignored, it actively ends the drag.
 *   2. `pointerType` must be 'touch'. Code paths that treat a hovering mouse as
 *      contact are gated on 'mouse', and a synthetic mouse pointer would then
 *      never release.
 *
 * Coordinate mapping defaults to 'contain', which needs no configuration: the
 * source space is normalised and letterboxed onto the target element exactly
 * the way a renderer letterboxes its own logical space, so the two compose to
 * the identity. See mapContain below.
 *
 *     <script src="../client/touch-client.js" data-mapping="contain"></script>
 *
 * Loads as a classic script (no modules, so file:// keeps working) and also
 * exports for Node, where the pure functions are unit-tested.
 */
(function (global) {
  'use strict';

  var DEFAULTS = {
    url: 'ws://127.0.0.1:8765',
    target: 'auto',
    mapping: 'contain',           // 'contain' | 'screen' | 'stretch'
    source: { width: 1920, height: 1080 },
    debug: 'dot',                 // false | 'dot' | true
    pointerIdBase: 20000,
    emitBoundaryEvents: true,
    implicitDown: true,
    clamp: false,
    staleMs: 1000,
    hideCursor: false,
    reconnect: { minMs: 250, maxMs: 5000, factor: 1.7, jitter: 0.2 },
  };

  // ---------------------------------------------------------------- pure ----

  /** The largest rect of the given aspect that fits inside `rect`, centred. */
  function containRect(rect, aspect) {
    var w = rect.width, h = rect.height;
    var fitW = Math.min(w, h * aspect);
    var fitH = fitW / aspect;
    return {
      left: rect.left + (w - fitW) / 2,
      top: rect.top + (h - fitH) / 2,
      width: fitW,
      height: fitH,
    };
  }

  /**
   * Normalise screen pixels, then letterbox onto the target rect.
   *
   * This is the default because it composes to the identity with a renderer
   * that letterboxes its own logical space by the same rule -- wall pixel (x,y)
   * arrives as logical pixel (x,y) at any window size, aspect, zoom or
   * devicePixelRatio, with nothing to configure.
   *
   * Honest limit: windowed, this is not physically registered. The whole wall
   * maps onto the window, so touching the wall's centre hits the window's
   * centre. Unavoidable -- you cannot use the whole wall and be registered to a
   * window smaller than it. Fullscreen, the canvas rect is the viewport is the
   * screen, and it becomes exact.
   */
  function mapContain(sx, sy, source, rect) {
    var box = containRect(rect, source.width / source.height);
    return {
      x: box.left + (sx / source.width) * box.width,
      y: box.top + (sy / source.height) * box.height,
    };
  }

  /** Stretch onto the full rect, ignoring aspect. */
  function mapStretch(sx, sy, source, rect) {
    return {
      x: rect.left + (sx / source.width) * rect.width,
      y: rect.top + (sy / source.height) * rect.height,
    };
  }

  /** Window chrome thickness, assuming symmetric side borders. */
  function chromeOffsets(g) {
    var left = Math.max(0, (g.outerWidth - g.innerWidth) / 2);
    var top = Math.max(0, g.outerHeight - g.innerHeight - left);
    return { left: left, top: top };
  }

  /**
   * True physical registration, via the window's position on the desktop.
   *
   * Scales by screen.width/source.width rather than devicePixelRatio: both
   * agree at 100% zoom, but the ratio self-calibrates against OS display
   * scaling instead of trusting a number that means different things in
   * different browsers.
   *
   * Exact in fullscreen. Windowed at 100% zoom it is right in practice, but it
   * rests on two assumptions -- symmetric side borders, and all vertical chrome
   * at the top. It breaks at browser zoom other than 100% (Chrome reports
   * outerWidth in zoom-independent pixels while innerWidth scales), and it is
   * wrong if the window is on a different monitor than the wall.
   */
  function mapScreen(sx, sy, source, g) {
    var kx = g.screenWidth > 0 ? g.screenWidth / source.width : 1 / (g.dpr || 1);
    var ky = g.screenHeight > 0 ? g.screenHeight / source.height : 1 / (g.dpr || 1);
    var c = chromeOffsets(g);
    return {
      x: sx * kx - (g.screenX + c.left),
      y: sy * ky - (g.screenY + c.top),
    };
  }

  function clampToSource(x, y, source) {
    return {
      x: Math.min(source.width, Math.max(0, x)),
      y: Math.min(source.height, Math.max(0, y)),
    };
  }

  /**
   * PointerEvent constructor options.
   *
   * `buttons` and `pointerType` are the load-bearing fields; see the file
   * header. The rest are spec-correct defaults that some engines assert on.
   */
  function pointerInit(kind, p) {
    var down = kind === 'down';
    var moving = kind === 'move';
    var live = kind === 'over' || kind === 'enter' || down || moving;
    var nonBubbling = kind === 'enter' || kind === 'leave';
    return {
      pointerId: p.pointerId,
      pointerType: 'touch',
      isPrimary: !!p.isPrimary,
      clientX: p.clientX,
      clientY: p.clientY,
      screenX: p.screenX === undefined ? p.clientX : p.screenX,
      screenY: p.screenY === undefined ? p.clientY : p.screenY,
      button: down || kind === 'up' ? 0 : -1,
      buttons: live ? 1 : 0,
      pressure: live ? 0.5 : 0,
      tangentialPressure: 0,
      tiltX: 0, tiltY: 0, twist: 0,
      width: 20, height: 20,
      bubbles: !nonBubbling,
      cancelable: kind !== 'cancel' && !nonBubbling,
      composed: true,
      detail: 0,
      ctrlKey: false, shiftKey: false, altKey: false, metaKey: false,
    };
  }

  /** Event names dispatched for one logical phase, in order. */
  function sequenceFor(kind, boundary) {
    if (kind === 'down') {
      return boundary ? ['over', 'enter', 'down'] : ['down'];
    }
    if (kind === 'move') return ['move'];
    if (kind === 'up') {
      return boundary ? ['up', 'out', 'leave'] : ['up'];
    }
    if (kind === 'cancel') {
      return boundary ? ['cancel', 'out', 'leave'] : ['cancel'];
    }
    return [];
  }

  var EVENT_NAMES = {
    over: 'pointerover', enter: 'pointerenter', down: 'pointerdown',
    move: 'pointermove', up: 'pointerup', cancel: 'pointercancel',
    out: 'pointerout', leave: 'pointerleave',
  };

  function nextBackoff(attempt, cfg, rnd) {
    var base = Math.min(cfg.maxMs, cfg.minMs * Math.pow(cfg.factor, attempt));
    var j = 1 + (((rnd || Math.random)() * 2) - 1) * cfg.jitter;
    return Math.max(cfg.minMs, Math.min(cfg.maxMs, Math.round(base * j)));
  }

  /**
   * Server messages in, dispatch calls out. No DOM, so it is directly testable.
   *
   * opts.dispatch(kindName, init, record)
   * opts.map(sx, sy)      -> {x, y} in client pixels, or null to drop
   * opts.now()            -> milliseconds
   */
  function createRouter(opts) {
    var config = opts.config || DEFAULTS;
    var live = {};                 // serverId -> record
    var counter = 0;
    var drops = { unknownUp: 0, malformed: 0, offPage: 0 };

    function activeCount() {
      return Object.keys(live).length;
    }

    function emit(kind, record) {
      var names = sequenceFor(kind, config.emitBoundaryEvents);
      for (var i = 0; i < names.length; i++) {
        opts.dispatch(EVENT_NAMES[names[i]], pointerInit(names[i], record), record);
      }
    }

    function begin(id, point, nowMs) {
      // Never derived from the server's id: the tracker restarts numbering at 1
      // when the server restarts, so a reused id would collide with a pointer
      // the page still believes is down.
      counter += 1;
      var record = {
        serverId: id,
        pointerId: config.pointerIdBase + counter,
        isPrimary: activeCount() === 0,
        clientX: point.x,
        clientY: point.y,
        lastMs: nowMs,
        target: null,
      };
      live[id] = record;
      if (opts.resolveTarget) record.target = opts.resolveTarget(point);
      emit('down', record);
      return record;
    }

    function finish(id, kind) {
      var record = live[id];
      if (!record) return;
      delete live[id];
      emit(kind, record);
    }

    return {
      handle: function (message) {
        var data = message;
        if (typeof data === 'string') {
          try {
            data = JSON.parse(data);
          } catch (err) {
            drops.malformed += 1;
            return;
          }
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          drops.malformed += 1;
          return;
        }
        if (data.type === 'hello') {
          if (data.screen && data.screen.width_px > 0 && data.screen.height_px > 0) {
            config.source = {
              width: data.screen.width_px,
              height: data.screen.height_px,
            };
          }
          return;
        }
        if (data.type !== 'down' && data.type !== 'move' && data.type !== 'up') {
          drops.malformed += 1;
          return;
        }
        if (typeof data.x !== 'number' || typeof data.y !== 'number'
            || !isFinite(data.x) || !isFinite(data.y) || data.id === undefined) {
          drops.malformed += 1;
          return;
        }

        var sx = data.x, sy = data.y;
        if (config.clamp) {
          var c = clampToSource(sx, sy, config.source);
          sx = c.x; sy = c.y;
        }
        var point = opts.map(sx, sy);
        if (!point) {
          drops.offPage += 1;
          return;
        }
        var nowMs = opts.now();
        var record = live[data.id];

        if (data.type === 'up') {
          if (!record) {
            // Never invent a pointerId to release: the guess could cancel a
            // real mouse pointer.
            drops.unknownUp += 1;
            return;
          }
          record.clientX = point.x;
          record.clientY = point.y;
          finish(data.id, 'up');
          return;
        }

        if (!record) {
          // A move for an unknown id means we connected mid-touch: the server
          // sent its down before we were listening.
          if (data.type === 'move' && !config.implicitDown) return;
          begin(data.id, point, nowMs);
          return;
        }

        if (data.type === 'down') {
          // Defensive: a second down for a live id. Release the old allocation
          // rather than leaving it stuck.
          finish(data.id, 'up');
          begin(data.id, point, nowMs);
          return;
        }

        record.clientX = point.x;
        record.clientY = point.y;
        record.lastMs = nowMs;
        emit('move', record);
      },

      cancelAll: function () {
        var ids = Object.keys(live);
        for (var i = 0; i < ids.length; i++) finish(ids[i], 'cancel');
        return ids.length;
      },

      /** A hard-killed server sends no close frame, so time touches out. */
      sweepStale: function (nowMs) {
        var ids = Object.keys(live);
        var swept = 0;
        for (var i = 0; i < ids.length; i++) {
          if (nowMs - live[ids[i]].lastMs > config.staleMs) {
            finish(ids[i], 'cancel');
            swept += 1;
          }
        }
        return swept;
      },

      active: function () {
        return Object.keys(live).map(function (id) {
          var r = live[id];
          return { serverId: r.serverId, pointerId: r.pointerId,
                   x: r.clientX, y: r.clientY, lastMs: r.lastMs };
        });
      },

      drops: function () { return drops; },
      config: config,
    };
  }

  // ----------------------------------------------------------------- DOM ----

  function hasDom() {
    return typeof document !== 'undefined' && typeof window !== 'undefined';
  }

  function merge(base, over) {
    var out = {};
    var k;
    for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k];
    for (k in over) if (Object.prototype.hasOwnProperty.call(over, k)) out[k] = over[k];
    return out;
  }

  function resolveElement(target) {
    if (!target || target === 'auto') return null;
    if (typeof target === 'string') return document.querySelector(target);
    return target;
  }

  function defaultTarget() {
    return document.querySelector('canvas') || document.body;
  }

  function makeOverlay(mode) {
    var dot = document.createElement('div');
    dot.style.cssText = 'position:fixed;right:8px;bottom:8px;width:10px;height:10px;'
      + 'border-radius:50%;background:#c98;pointer-events:none;z-index:2147483647;'
      + 'transition:background .2s';
    var panel = null;
    if (mode === true) {
      panel = document.createElement('pre');
      panel.style.cssText = 'position:fixed;right:24px;bottom:8px;margin:0;padding:6px 8px;'
        + 'font:11px/1.4 monospace;color:#cfd;background:rgba(0,0,0,.72);'
        + 'pointer-events:none;z-index:2147483647;white-space:pre;border-radius:4px';
    }
    return {
      attach: function () {
        document.body.appendChild(dot);
        if (panel) document.body.appendChild(panel);
      },
      detach: function () {
        if (dot.parentNode) dot.parentNode.removeChild(dot);
        if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
      },
      state: function (name) {
        dot.style.background = name === 'open' ? '#5ec88a'
          : name === 'connecting' ? '#e8c04a' : '#e85d75';
        dot.title = 'lidar: ' + name;
      },
      text: function (lines) {
        if (panel) panel.textContent = lines.join('\n');
      },
    };
  }

  var instances = [];

  function start(options) {
    if (!hasDom()) throw new Error('TouchClient.start requires a DOM');
    if (typeof PointerEvent !== 'function') {
      console.warn('[touch-client] PointerEvent is unavailable; lidar input disabled');
      return null;
    }

    var config = merge(DEFAULTS, options || {});
    config.reconnect = merge(DEFAULTS.reconnect, (options || {}).reconnect);
    config.source = merge(DEFAULTS.source, (options || {}).source);

    var overlay = config.debug ? makeOverlay(config.debug) : null;
    var socket = null;
    var attempt = 0;
    var stopped = false;
    var timer = null;
    var sweeper = null;
    var messages = 0;
    var fixedTarget = resolveElement(config.target);

    function targetRect() {
      var el = fixedTarget || defaultTarget();
      return el.getBoundingClientRect();
    }

    function map(sx, sy) {
      if (config.mapping === 'screen') {
        return mapScreen(sx, sy, config.source, {
          screenWidth: window.screen ? window.screen.width : 0,
          screenHeight: window.screen ? window.screen.height : 0,
          screenX: window.screenX, screenY: window.screenY,
          outerWidth: window.outerWidth, innerWidth: window.innerWidth,
          outerHeight: window.outerHeight, innerHeight: window.innerHeight,
          dpr: window.devicePixelRatio,
        });
      }
      var rect = targetRect();
      return config.mapping === 'stretch'
        ? mapStretch(sx, sy, config.source, rect)
        : mapContain(sx, sy, config.source, rect);
    }

    var router = createRouter({
      config: config,
      now: function () { return Date.now(); },
      map: map,
      resolveTarget: function (point) {
        if (fixedTarget) return fixedTarget;
        // Latch the element at down time and keep it for the whole touch: this
        // stands in for the implicit pointer capture the browser would do for a
        // real touch, which cannot happen for a pointerId it does not know.
        return document.elementFromPoint(point.x, point.y) || defaultTarget();
      },
      dispatch: function (name, init, record) {
        var el = record.target || fixedTarget || defaultTarget();
        el.dispatchEvent(new PointerEvent(name, init));
      },
    });

    function setState(name) {
      if (overlay) overlay.state(name);
    }

    function render() {
      if (!overlay || config.debug !== true) return;
      var d = router.drops();
      var rect = targetRect();
      overlay.text([
        'lidar ' + config.url,
        'mapping  ' + config.mapping,
        'source   ' + config.source.width + 'x' + config.source.height,
        'rect     ' + Math.round(rect.width) + 'x' + Math.round(rect.height),
        'screen   ' + (window.screen ? window.screen.width : '?') + ' dpr '
          + window.devicePixelRatio,
        'messages ' + messages,
        'active   ' + router.active().length,
        'drops    up=' + d.unknownUp + ' bad=' + d.malformed + ' off=' + d.offPage,
      ]);
    }

    function connect() {
      if (stopped) return;
      setState('connecting');
      try {
        socket = new WebSocket(config.url);
      } catch (err) {
        schedule();
        return;
      }
      socket.onopen = function () {
        attempt = 0;
        setState('open');
        console.info('[touch-client] connected to ' + config.url);
      };
      socket.onmessage = function (ev) {
        messages += 1;
        // A throw in here is swallowed by the browser, so never let one escape.
        try {
          router.handle(ev.data);
        } catch (err) {
          console.error('[touch-client] handler error', err);
        }
        render();
      };
      socket.onerror = function () { /* onclose always follows */ };
      socket.onclose = function () {
        setState('closed');
        // Without this the page keeps a finger down forever.
        if (router.cancelAll() > 0) render();
        schedule();
      };
    }

    function schedule() {
      if (stopped) return;
      var delay = nextBackoff(attempt, config.reconnect);
      attempt += 1;
      if (attempt === 1) {
        console.warn('[touch-client] no lidar server at ' + config.url
          + '; retrying in the background');
      } else {
        console.debug('[touch-client] retry ' + attempt + ' in ' + delay + 'ms');
      }
      timer = setTimeout(connect, delay);
    }

    function onHidden() {
      if (document.visibilityState === 'hidden') router.cancelAll();
    }

    if (overlay) overlay.attach();
    if (config.hideCursor) document.documentElement.style.cursor = 'none';
    sweeper = setInterval(function () { router.sweepStale(Date.now()); }, 250);
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', function () { router.cancelAll(); });
    connect();

    var handle = {
      stop: function () {
        stopped = true;
        router.cancelAll();
        clearTimeout(timer);
        clearInterval(sweeper);
        document.removeEventListener('visibilitychange', onHidden);
        if (socket) socket.close();
        if (overlay) overlay.detach();
        if (config.hideCursor) document.documentElement.style.cursor = '';
      },
      isConnected: function () {
        return !!socket && socket.readyState === 1;
      },
      router: router,
      config: config,
    };
    instances.push(handle);
    return handle;
  }

  function stop() {
    while (instances.length) instances.pop().stop();
  }

  // Script-tag configuration, so a page needs one line and no JavaScript.
  function autoStart() {
    var script = document.currentScript;
    if (!script) return;
    var d = script.dataset || {};
    if (d.autostart === 'false') return;
    var options = {};
    if (d.url) options.url = d.url;
    if (d.mapping) options.mapping = d.mapping;
    if (d.target) options.target = d.target;
    if (d.debug !== undefined) {
      options.debug = d.debug === 'true' ? true : (d.debug === 'false' ? false : d.debug);
    }
    if (d.hideCursor === 'true') options.hideCursor = true;
    if (d.sourceWidth && d.sourceHeight) {
      options.source = { width: +d.sourceWidth, height: +d.sourceHeight };
    }
    var go = function () { start(options); };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', go);
    } else {
      go();
    }
  }

  var api = {
    start: start,
    stop: stop,
    DEFAULTS: DEFAULTS,
    // exported for tests
    containRect: containRect,
    mapContain: mapContain,
    mapStretch: mapStretch,
    mapScreen: mapScreen,
    chromeOffsets: chromeOffsets,
    clampToSource: clampToSource,
    pointerInit: pointerInit,
    sequenceFor: sequenceFor,
    nextBackoff: nextBackoff,
    createRouter: createRouter,
    EVENT_NAMES: EVENT_NAMES,
  };

  global.TouchClient = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (hasDom()) autoStart();
})(typeof globalThis !== 'undefined' ? globalThis : this);

/**
 * Sound for Topos: effects and a backing track, all SYNTHESISED with the Web
 * Audio API. There are no audio files to ship, load or lose.
 *
 *   cues    coin (round start), countdown beeps and the go stinger, a hit pluck
 *           that climbs a pentatonic scale with each team's streak, a special's
 *           "ba-DING", the bad square's buzz, trap / reject thuds, a twinkle when
 *           a special arrives and a warning blip when a bad square does, a faint
 *           blip when a mole expires, a tick per second for the last
 *           CONFIG.hud.redAtSeconds, the time-up buzzer and the winner fanfare.
 *   music   a 16th-note step sequencer in two moods. 'play' is the arcade one:
 *           C major, four on the floor, a square-wave lead, bouncing bass, 16th
 *           hats; its tempo follows the round's progress and the last seconds
 *           lift the key and add snare fills. 'attract' is the same tune at half
 *           density so an idle wall is upbeat without being tiring.
 *
 * THE CLOCK. Like every animation here, the music is advanced by the game's
 * single ticker: Game.tick() calls update(), which schedules the next few notes
 * a little ahead on the AUDIO clock. No setInterval, no setTimeout.
 *
 * AUTOPLAY. Browsers start an AudioContext suspended until a real user gesture.
 * We try once at construction (it just works on a kiosk Chrome launched with
 * --autoplay-policy=no-user-gesture-required) and again on every pointer / key /
 * touch event until it is running. Synthetic events from the lidar bridge are
 * not "real" gestures, so a wall with no flag stays silent until someone clicks
 * or presses a key once; the README says so.
 *
 * SETTINGS. configure() takes SettingsStore.resolveAudio(): music / effects
 * on-off and volumes (0..1). The mix constants and the tempo range are
 * CONFIG.audio. The "M" key mutes everything.
 *
 * Everything is a no-op when Web Audio is missing or has not started, so the
 * game never depends on it. The file is safe to load without a window (the Node
 * tests do), and the tests drive it through a stub context.
 */
class SoundFx {
  static supported() {
    return typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
  }

  /**
   * @param cfg   CONFIG (reads cfg.audio and cfg.hud.redAtSeconds)
   * @param opts  {context}       inject an AudioContext / OfflineAudioContext
   *                              (tests, offline rendering); skips gesture listeners.
   *              {assumeRunning} treat an injected context as running even though
   *                              an offline one reports 'suspended' until rendered.
   *              {keys:false}    do not listen for the M key (the dashboard, where
   *                              the operator types into text boxes).
   */
  constructor(cfg, opts) {
    const o = opts || {};
    this.cfg = cfg;
    this.ctx = null;
    this.muted = false;
    this.assumeRunning = !!o.assumeRunning;
    this.listenForMute = o.keys !== false;
    // What the operator asked for; replaced by configure().
    this.audio = {
      music: true, sfx: true,
      musicVolume: cfg.audio.shippedPct.music / 100,
      sfxVolume: cfg.audio.shippedPct.sfx / 100,
    };
    this.mood = null;
    this.intensity = 0;
    this.hurry = false;
    this.keyShift = 0;
    this.step = 0;
    this.nextTime = 0;
    this.streak = [0, 0, 0, 0];
    this.lastHitAt = [-1e9, -1e9, -1e9, -1e9];
    this.lastTickSecs = -1;
    this.lastExpireAt = -1e9;
    this.noise = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.listeners = [];
    if (o.context) {
      this.attach(o.context);
    } else if (SoundFx.supported()) {
      try {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        this.attach(new Ctor());
      } catch (err) { this.ctx = null; }
      if (this.ctx) this.installGestureListeners();
    }
  }

  // ------------------------------------------------------------- wiring ----

  attach(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    // One second of white noise, looped by every noise-based effect.
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;       // deterministic LCG
      data[i] = (seed / 4294967296) * 2 - 1;
    }
    this.noise = buf;
    this.refresh();
  }

  installGestureListeners() {
    const wake = () => {
      if (!this.ctx) return;
      if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (err) { /* ignore */ } }
    };
    ['pointerdown', 'pointerup', 'keydown', 'touchstart', 'mousedown'].forEach(name => {
      window.addEventListener(name, wake, true);
      this.listeners.push([name, wake, true]);
    });
    if (this.listenForMute) {
      const mute = e => { if (e.key === 'm' || e.key === 'M') this.toggleMute(); };
      window.addEventListener('keydown', mute);
      this.listeners.push(['keydown', mute, false]);
    }
  }

  /** Take the operator's choices (SettingsStore.resolveAudio) and apply them. */
  configure(audio) {
    if (audio) {
      this.audio = {
        music: !!audio.music, sfx: !!audio.sfx,
        musicVolume: Math.max(0, Math.min(1, Number(audio.musicVolume) || 0)),
        sfxVolume: Math.max(0, Math.min(1, Number(audio.sfxVolume) || 0)),
      };
    }
    this.refresh();
  }

  /** Push the settings into the bus gains. */
  refresh() {
    if (!this.ctx) return;
    const a = this.audio;
    const c = this.cfg.audio;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 1, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(a.sfx ? c.mixSfx * a.sfxVolume : 0, t, 0.03);
    this.musicBus.gain.setTargetAtTime(a.music ? c.mixMusic * a.musicVolume : 0, t, 0.03);
  }

  toggleMute() {
    this.muted = !this.muted;
    this.refresh();
    return this.muted;
  }

  /** Is sound actually coming out (started and not muted)? */
  get running() {
    return !!this.ctx && (this.assumeRunning || this.ctx.state === 'running');
  }

  /** Forget the last round's streaks and clock tick. Call at idle and at a round's start. */
  reset() {
    this.streak = [0, 0, 0, 0];
    this.lastHitAt = [-1e9, -1e9, -1e9, -1e9];
    this.lastTickSecs = -1;
    this.intensity = 0;
    this.hurry = false;
  }

  destroy() {
    this.listeners.forEach(l => { try { window.removeEventListener(l[0], l[1], l[2]); } catch (err) { /* ignore */ } });
    this.listeners = [];
    this.mood = null;
    if (this.ctx && this.ctx.close) { try { this.ctx.close(); } catch (err) { /* ignore */ } }
    this.ctx = null;
  }

  // ------------------------------------------------------------ synthesis ----

  /** The audio clock "now"; sounds are scheduled from here. */
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  static midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }

  /**
   * One oscillator with an attack/decay envelope.
   * @param o {freq, type, dur, gain, attack, slideTo, delay, at, bus, detune, lowpass}
   */
  tone(o) {
    const ctx = this.ctx;
    const t0 = (o.at !== undefined ? o.at : this.now) + (o.delay || 0);
    const dur = o.dur || 0.2;
    const peak = o.gain === undefined ? 0.3 : o.gain;
    const attack = o.attack === undefined ? 0.006 : o.attack;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.freq, t0);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.slideTo), t0 + dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let tail = osc;
    if (o.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      osc.connect(f);
      tail = f;
    }
    tail.connect(g);
    g.connect(o.bus || this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
    return osc;
  }

  /**
   * Filtered noise.
   * @param o {dur, gain, type, freq, freqTo, q, attack, delay, at, bus}
   */
  burst(o) {
    const ctx = this.ctx;
    const t0 = (o.at !== undefined ? o.at : this.now) + (o.delay || 0);
    const dur = o.dur || 0.2;
    const peak = o.gain === undefined ? 0.3 : o.gain;
    const attack = o.attack === undefined ? 0.004 : o.attack;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 1000, t0);
    if (o.freqTo) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqTo), t0 + dur);
    f.Q.value = o.q === undefined ? 0.9 : o.q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(o.bus || this.sfxBus);
    src.start(t0, 0);
    src.stop(t0 + dur + 0.05);
  }

  /** A run of notes, `step` seconds apart. */
  arpeggio(notes, o) {
    const opt = o || {};
    notes.forEach((f, i) => {
      this.tone({
        freq: f, type: opt.type || 'triangle', dur: opt.dur || 0.2, gain: opt.gain || 0.3,
        delay: (opt.delay || 0) + i * (opt.step || 0.065), lowpass: opt.lowpass,
      });
    });
  }

  // -------------------------------------------------------------- effects ----

  /** Major pentatonic, in semitones above the hit's base note (C5). */
  static get PENTATONIC() { return [0, 2, 4, 7, 9, 12, 14, 16, 19, 21]; }

  /** Arcade coin: two quick square notes, the second one ringing. Starts a round. */
  coin() {
    if (!this.running) return;
    this.tone({ freq: 987.77, type: 'square', dur: 0.07, gain: 0.3, lowpass: 4000 });
    this.tone({ freq: 1318.5, type: 'square', dur: 0.4, gain: 0.3, delay: 0.07, lowpass: 4000 });
  }

  /** A countdown beep (3, 2, 1). */
  beep() {
    if (!this.running) return;
    this.tone({ freq: 880, type: 'square', dur: 0.12, gain: 0.4, lowpass: 3500 });
  }

  /** The go stinger: a high held note over a rising sweep and a whoosh. */
  go() {
    if (!this.running) return;
    this.tone({ freq: 1318.5, type: 'square', dur: 0.45, gain: 0.34, lowpass: 4200 });
    this.tone({ freq: 1760, type: 'square', dur: 0.45, gain: 0.14, lowpass: 4200 });
    this.tone({ freq: 300, slideTo: 1800, type: 'triangle', dur: 0.28, gain: 0.3 });
    this.burst({ type: 'bandpass', freq: 600, freqTo: 4000, q: 0.7, dur: 0.3, gain: 0.25, attack: 0.05 });
  }

  /** Key shift in semitones the music is currently in (0, or 2 in the last seconds). */
  pitchOf(semitones) { return SoundFx.midi(semitones + this.keyShift); }

  /**
   * The streak index for `team`, advanced: it climbs while hits come within
   * CONFIG.audio.streakGapMs of each other and starts over after a gap.
   */
  nextStreak(team) {
    const t = this.now;
    const gap = this.cfg.audio.streakGapMs / 1000;
    if (t - this.lastHitAt[team] > gap) this.streak[team] = 0;
    const i = this.streak[team];
    this.streak[team] = i + 1;
    this.lastHitAt[team] = t;
    return i;
  }

  static teamOf(team) { return Math.max(0, Math.min(3, team | 0)); }

  /** An ordinary mole collected: a pluck that climbs with the team's streak. */
  hit(team) {
    if (!this.running) return;
    const tm = SoundFx.teamOf(team);
    const P = SoundFx.PENTATONIC;
    // Team 1 sits two scale steps above team 0, so two players are told apart
    // and the pair still sounds like one scale.
    const idx = Math.min(this.nextStreak(tm), 7) + (tm % 2 === 1 ? 2 : 0);
    const f = this.pitchOf(72 + P[Math.min(idx, P.length - 1)]);
    this.tone({ freq: f, type: 'square', dur: 0.13, gain: 0.35, lowpass: 3200 });
    this.tone({ freq: f * 2, type: 'sine', dur: 0.07, gain: 0.13 });
    this.burst({ type: 'highpass', freq: 6000, dur: 0.025, gain: 0.16 });
  }

  /** A special mole collected: coin-style "ba-DING", a sparkle run and a shimmer. */
  special(team) {
    if (!this.running) return;
    this.nextStreak(SoundFx.teamOf(team));
    this.tone({ freq: 987.77, type: 'square', dur: 0.07, gain: 0.28, lowpass: 4000 });
    this.tone({ freq: 1318.5, type: 'square', dur: 0.5, gain: 0.3, delay: 0.07, lowpass: 4000 });
    this.arpeggio([1568, 1975.5, 2349.3, 2637], { type: 'sine', gain: 0.13, dur: 0.22, step: 0.05, delay: 0.1 });
    this.burst({ type: 'highpass', freq: 7000, dur: 0.4, gain: 0.12, attack: 0.02, delay: 0.1 });
  }

  /** The bad square: a low buzz sliding down, a thump and a crunch. Breaks the streak. */
  bad(team) {
    if (!this.running) return;
    const tm = SoundFx.teamOf(team);
    this.streak[tm] = 0;
    this.tone({ freq: 220, slideTo: 55, type: 'sawtooth', dur: 0.36, gain: 0.34, lowpass: 700, attack: 0.01 });
    this.tone({ freq: 110, slideTo: 40, dur: 0.26, gain: 0.8 });
    this.burst({ type: 'lowpass', freq: 900, freqTo: 200, dur: 0.28, gain: 0.4 });
  }

  /** A spent trap charged its owner: a softer "womp". */
  penalty(team) {
    if (!this.running) return;
    this.streak[SoundFx.teamOf(team)] = 0;
    this.tone({ freq: 300, slideTo: 120, type: 'sawtooth', dur: 0.3, gain: 0.2, lowpass: 800 });
  }

  /** A touch on a mole that does not count: a faint thud. */
  reject() {
    if (!this.running) return;
    this.tone({ freq: 140, slideTo: 90, dur: 0.09, gain: 0.3 });
  }

  /** A special arrived: a small high twinkle, so it is noticed. */
  specialAppear() {
    if (!this.running) return;
    this.arpeggio([1760, 2349.3], { type: 'sine', gain: 0.07, dur: 0.14, step: 0.06 });
  }

  /** A bad square arrived: a low warning blip. */
  badAppear() {
    if (!this.running) return;
    this.tone({ freq: 165, slideTo: 150, type: 'triangle', dur: 0.14, gain: 0.16 });
  }

  /** A mole left uncollected: a very quiet downward blip, never more than ~8 a second. */
  expire() {
    if (!this.running) return;
    const g = this.cfg.audio.expireGain;
    const t = this.now;
    if (!(g > 0) || t - this.lastExpireAt < 0.12) return;
    this.lastExpireAt = t;
    this.tone({ freq: 520, slideTo: 300, type: 'triangle', dur: 0.08, gain: g });
  }

  /**
   * One tick per second for the last CONFIG.hud.redAtSeconds -- the same moment
   * the HUD clock turns red. Called every frame with the whole seconds left; the
   * last three are double ticks.
   */
  clockTick(secondsLeft) {
    if (secondsLeft === this.lastTickSecs) return;
    this.lastTickSecs = secondsLeft;
    const red = this.cfg.hud.redAtSeconds;
    if (!this.running || secondsLeft <= 0 || secondsLeft > red) return;
    const f = 1000 + (red - secondsLeft) * 45;
    this.tone({ freq: f, type: 'square', dur: 0.05, gain: 0.28, lowpass: 3000 });
    if (secondsLeft <= 3) {
      this.tone({ freq: f * 1.25, type: 'square', dur: 0.05, gain: 0.28, lowpass: 3000, delay: 0.14 });
    }
  }

  /** The clock reached zero: a buzzer and a falling tone. */
  timeUp() {
    if (!this.running) return;
    [150, 156].forEach(f => this.tone({ freq: f, type: 'sawtooth', dur: 0.6, gain: 0.26, lowpass: 900, attack: 0.01 }));
    this.tone({ freq: 660, slideTo: 110, type: 'square', dur: 0.55, gain: 0.18, lowpass: 2500 });
    this.burst({ type: 'bandpass', freq: 1200, freqTo: 300, dur: 0.4, gain: 0.2 });
  }

  /** One brass chord: each note as a pair of detuned saws through a lowpass. */
  brass(freqs, delay, dur, gain) {
    freqs.forEach(f => {
      [-6, 6].forEach(d => this.tone({
        freq: f, type: 'sawtooth', dur: dur, gain: gain, delay: delay, attack: 0.02,
        detune: d, lowpass: 2400,
      }));
    });
  }

  /**
   * The winner's fanfare: "ta-ta-ta-TAAA, ta-ta TAAAAA" in C major with timpani,
   * a cymbal and a sparkle on top (~3.3 s). A tie, or nobody scoring, gets the
   * short neutral version: two stabs and one held chord.
   */
  fanfare(tied) {
    if (!this.running) return;
    const C = [392, 523.25, 659.25];
    const timpani = d => this.tone({ freq: 110, slideTo: 55, dur: 0.3, gain: 0.7, delay: d });
    const cymbal = (d, dur) => this.burst({ type: 'highpass', freq: 6000, q: 0.4, dur: dur, gain: 0.16, attack: 0.01, delay: d });
    if (tied) {
      this.brass(C, 0, 0.14, 0.07);
      this.brass(C, 0.18, 0.14, 0.07);
      this.brass([523.25, 659.25, 783.99], 0.36, 0.9, 0.07);
      this.tone({ freq: 130.8, type: 'triangle', dur: 0.9, gain: 0.3, delay: 0.36 });
      timpani(0.36);
      cymbal(0.36, 0.8);
      return;
    }
    this.brass(C, 0, 0.14, 0.065);
    this.brass(C, 0.17, 0.14, 0.065);
    this.brass(C, 0.34, 0.14, 0.065);
    this.brass([523.25, 659.25, 783.99, 1046.5], 0.51, 0.9, 0.06);
    this.tone({ freq: 130.8, type: 'triangle', dur: 0.9, gain: 0.32, delay: 0.51 });
    timpani(0.51);
    cymbal(0.51, 0.9);
    this.brass([349.23, 440, 523.25], 1.45, 0.14, 0.065);
    this.brass([392, 493.88, 587.33], 1.62, 0.14, 0.065);
    this.brass([523.25, 659.25, 783.99, 1046.5], 1.79, 1.5, 0.06);
    this.tone({ freq: 130.8, type: 'triangle', dur: 1.5, gain: 0.34, delay: 1.79 });
    this.tone({ freq: 261.6, type: 'triangle', dur: 1.5, gain: 0.2, delay: 1.79 });
    timpani(1.79);
    cymbal(1.79, 1.6);
    this.arpeggio([1568, 2093, 2637, 3136], { type: 'sine', gain: 0.1, dur: 0.5, step: 0.09, delay: 1.95 });
  }

  // ---------------------------------------------------------------- music ----

  /**
   * Pick the backing track: 'attract', 'play' or null (silence). `delaySec`
   * holds the first note back, so a fanfare can finish before the loop starts.
   */
  setMood(mood, delaySec) {
    if (mood === this.mood && !delaySec) return;
    this.mood = mood;
    this.step = 0;
    this.keyShift = 0;
    this.nextTime = this.ctx ? this.now + 0.08 + (delaySec || 0) : 0;
  }

  /**
   * How far through the round we are (0..1) steers the tempo; `hurry` marks the
   * last seconds (key lift and snare fills).
   */
  setIntensity(level, hurry) {
    this.intensity = Math.max(0, Math.min(1, Number(level) || 0));
    this.hurry = !!hurry;
  }

  /** Beats per minute right now. */
  get bpm() {
    const b = this.cfg.audio.bpm;
    if (this.mood === 'attract') return b.attract;
    return b.start + (b.end - b.start) * this.intensity;
  }

  /** Per-bar chords (C G Am F): bass root and the triad, as MIDI note numbers. */
  static get PROGRESSION() {
    return [
      { root: 48, chord: [60, 64, 67] },
      { root: 43, chord: [59, 62, 67] },
      { root: 45, chord: [57, 60, 64] },
      { root: 41, chord: [57, 60, 65] },
    ];
  }

  /** The lead, one 16-step bar per chord (MIDI note, or null for a rest). */
  static get LEAD() {
    const _ = null;
    return [
      [76, _, 79, 76, 84, _, 79, _, 76, _, 79, _, 84, 86, 84, _],
      [83, _, 79, 83, 86, _, 83, _, 79, _, 83, _, 86, 88, 86, _],
      [81, _, 76, 81, 84, _, 81, _, 76, _, 81, _, 84, 83, 81, _],
      [77, _, 81, 79, 84, _, 81, _, 79, _, 77, _, 79, 81, 83, _],
    ];
  }

  /** Call every frame: keeps the next ~0.3 s of music scheduled. */
  update() {
    if (!this.running || !this.mood) return;
    this.fill(this.now + 0.3);
  }

  /** Schedule every step that starts before `horizon` (audio-clock seconds). */
  fill(horizon) {
    if (!this.running || !this.mood) return;
    // After a stall (a background tab) the schedule is far in the past: restart from now.
    if (this.nextTime < this.now - 0.2) this.nextTime = this.now + 0.05;
    while (this.nextTime < horizon) {
      this.scheduleStep(this.step, this.nextTime);
      this.nextTime += 60 / this.bpm / 4;
      this.step = (this.step + 1) % 64;
    }
  }

  scheduleStep(step, t) {
    const bar = (step >> 4) & 3;
    const s = step & 15;
    const prog = SoundFx.PROGRESSION[bar];
    const bus = this.musicBus;
    if (s === 0) this.keyShift = (this.mood === 'play' && this.hurry) ? 2 : 0;
    const f = n => this.pitchOf(n);
    const kick = at => this.tone({ at: at, freq: 120, slideTo: 40, dur: 0.14, gain: 0.9, bus: bus });
    const clap = (at, g) => this.burst({ at: at, type: 'bandpass', freq: 1500, q: 0.8, dur: 0.11, gain: g, bus: bus });
    const hat = (at, g) => this.burst({ at: at, type: 'highpass', freq: 7000, q: 0.5, dur: 0.035, gain: g, bus: bus });
    const snare = (at, g) => {
      this.burst({ at: at, type: 'bandpass', freq: 1800, q: 0.7, dur: 0.08, gain: g, bus: bus });
      this.tone({ at: at, freq: 200, slideTo: 120, dur: 0.07, gain: g * 0.6, bus: bus });
    };
    const lead = SoundFx.LEAD[bar][s];

    if (this.mood === 'attract') {
      if (s === 0 || s === 8) kick(t);
      if (s === 4 || s === 12) clap(t, 0.35);
      if (s % 2 === 0) hat(t, 0.14);
      if (s % 4 === 0) this.tone({ at: t, freq: f(prog.root), type: 'square', dur: 0.14, gain: 0.2, lowpass: 600, bus: bus });
      if (s % 2 === 0) {
        this.tone({ at: t, freq: f(prog.chord[(s >> 1) % 3] + 12), type: 'triangle', dur: 0.1, gain: 0.07, bus: bus });
      }
      if (lead !== null && s % 8 === 0) {
        this.tone({ at: t, freq: f(lead), type: 'square', dur: 0.16, gain: 0.08, lowpass: 3200, bus: bus });
      }
      return;
    }

    // 'play': four on the floor, a clap on 2 and 4, hats, a bouncing bass, the
    // lead, and an arpeggio once the round is past its first third.
    const hard = this.intensity > 0.3;
    if (s % 4 === 0) kick(t);
    if (s === 10 && this.intensity > 0.6) kick(t);
    if (s === 4 || s === 12) clap(t, 0.55);
    if (s % 2 === 1 || hard) hat(t, s % 4 === 2 ? 0.3 : 0.17);
    if (this.hurry && bar === 3 && s >= 12) snare(t, 0.3 + (s - 12) * 0.1);
    if (s % 2 === 0) {
      let note = (s % 4 === 0) ? prog.root : prog.root + 12;
      if (s === 14) note = prog.root + 7;
      this.tone({ at: t, freq: f(note), type: 'square', dur: 0.1, gain: 0.26, lowpass: 700, bus: bus });
    }
    if (lead !== null) {
      this.tone({ at: t, freq: f(lead), type: 'square', dur: 0.1, gain: 0.1, lowpass: 3500, bus: bus });
    }
    if (this.intensity > 0.5 && s % 2 === 1) {
      this.tone({ at: t, freq: f(prog.chord[(s >> 1) % 3] + 12), type: 'triangle', dur: 0.07, gain: 0.07, bus: bus });
    }
  }
}

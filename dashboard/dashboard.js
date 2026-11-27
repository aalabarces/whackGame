/**
 * The dashboard's controller. DOM wiring only.
 *
 * It knows no defaults, no limits and no validation rules -- every one of those
 * comes from SettingsStore, which the game loads from the same file. That is the
 * whole point of the split: the schema has one home, and this class is the part
 * that turns it into inputs.
 *
 * Note which validator it calls. SettingsStore.validate() is strict and does not
 * clamp, so an operator who types 900 is told rather than silently handed 16.
 * The game calls normalize(), which clamps and never fails, because it has to
 * boot from whatever is in storage. Same limits, two policies.
 *
 * The Textos section is the same argument again, applied to words: the list of
 * editable strings, their limits and their shipped wording all come from
 * SettingsStore.TEXT_FIELDS, and this class only turns each entry into a box.
 * The Juego tab's tuning boxes take theirs from SettingsStore.playFields(CONFIG),
 * placeholders included -- the grey number in an empty box is read out of
 * config.js, never typed here.
 *
 * THREE TABS, ONE FORM. The panels only ever change visibility: read() reads
 * every input on every recompute and save() validates all of them, so a tab
 * nobody opened is saved exactly as if it were open. The one thing tabs broke
 * is native validation -- a control in a hidden panel cannot be focused, so
 * reportValidity() would refuse the submit with nothing on screen to explain it
 * -- which is what revealFor() and the has-errors marks on the tab strip are
 * for. See save().
 *
 * Three images (logo, background, bad square) are the same job three times --
 * pick a file, store the Blob in IndexedDB, mirror its metadata into the
 * settings, preview it -- so that job is AssetSlot, below, instantiated three
 * times. DashboardForm owns what differs: where each preview is drawn and what
 * else changes when an image does.
 */
class AssetSlot {
  /**
   * @param form  the DashboardForm, for the shared stores and callbacks
   * @param o     {name, prefix, keyOf(), field}
   *   name    'logo' | 'bg' | 'bad'
   *   prefix  the DOM id prefix: <prefix>-swatch / -meta / -file / -remove / -warn
   *   keyOf   () => the IndexedDB key this slot's Blob lives under
   */
  constructor(form, o) {
    this.form = form;
    this.name = o.name;
    this.keyOf = o.keyOf;
    this.asset = SettingsStore.clone(SettingsStore.EMPTY_ASSET);
    this.previewUrl = null;
    this.els = {};
    ['swatch', 'meta', 'file', 'remove', 'warn'].forEach(part => {
      this.els[part] = form.doc.getElementById(o.prefix + '-' + part);
    });
  }

  bind() {
    this.els.file.addEventListener('change', e => this.handleFile(e));
    this.els.remove.addEventListener('click', () => this.remove());
  }

  /** Adopt the metadata mirror from settings, and (re)draw. */
  setAsset(meta) {
    this.asset = SettingsStore.clone(meta || SettingsStore.EMPTY_ASSET);
    return this.refresh();
  }

  async handleFile(event) {
    const A = STRINGS.dashboard.asset;
    const file = event.target.files && event.target.files[0];
    this.els.warn.textContent = '';
    if (!file) return;

    // By MIME prefix, never by extension.
    if (String(file.type).indexOf('image/') !== 0) {
      this.els.warn.innerHTML = '<span class="bad">' + A.notImage + '</span>';
      this.els.file.value = '';
      return;
    }
    const MAX = 16 * 1024 * 1024;
    if (file.size > MAX) {
      this.els.warn.innerHTML =
        '<span class="bad">' + A.tooLarge(DashboardForm.humanBytes(file.size)) + '</span>';
      this.els.file.value = '';
      return;
    }

    const dims = await DashboardForm.measure(file);
    const meta = {
      name: file.name,
      type: file.type,
      bytes: file.size,
      width: dims.width,
      height: dims.height,
    };

    // IndexedDB FIRST, then the localStorage mirror -- and only set present
    // once the blob is genuinely stored. The reverse order manufactures exactly
    // the inconsistency the game is required to tolerate.
    const record = await this.form.logoStore.put(this.keyOf(), file, meta);
    if (!record) {
      this.els.warn.innerHTML = '<span class="bad">' + A.storeFailed + '</span>';
      this.els.file.value = '';
      return;
    }

    this.asset = {
      present: true,
      name: record.name,
      type: record.type,
      bytes: record.bytes,
      width: record.width,
      height: record.height,
      updatedAt: record.updatedAt,
    };
    this.setPreview(file);
    await this.refresh();
    this.els.warn.innerHTML = '<span class="warn">' + A.stored + '</span>';
  }

  async remove() {
    await this.form.logoStore.clear(this.keyOf());
    this.asset = SettingsStore.clone(SettingsStore.EMPTY_ASSET);
    this.setPreview(null);
    // The one that bites: without resetting the input, re-picking THE SAME FILE
    // fires no change event, so "remove, then add it back" silently does
    // nothing at all.
    this.els.file.value = '';
    await this.refresh();
    this.els.warn.innerHTML = '<span class="warn">' + STRINGS.dashboard.asset.removed + '</span>';
  }

  /** One live object URL at a time. Auditioning six images must not pin six. */
  setPreview(blobOrNull) {
    if (this.previewUrl) {
      URL.revokeObjectURL(this.previewUrl);
      this.previewUrl = null;
    }
    if (blobOrNull) this.previewUrl = URL.createObjectURL(blobOrNull);
  }

  async refresh() {
    const present = !!(this.asset && this.asset.present);
    this.els.remove.disabled = !present;

    if (present && !this.previewUrl) {
      // Reloaded the page with an image already stored: fetch the blob back.
      const record = await this.form.logoStore.get(this.keyOf());
      if (record && record.blob) this.setPreview(record.blob);
    }

    this.form.drawSwatch(this);
    this.drawMeta();
    this.form.assetChanged(this);
  }

  drawMeta() {
    const A = STRINGS.dashboard.asset;
    const logo = this.asset;
    if (!logo.present) {
      const none = { logo: A.logoNone, bg: A.backgroundNone, bad: A.badNone }[this.name];
      this.els.meta.innerHTML = '<span class="dim">' + none + '</span>';
      return;
    }
    // 0x0 means unknown, not "zero pixels" -- an SVG with no intrinsic size
    // genuinely reports that, and a logo is exactly the asset that arrives as
    // an SVG.
    const size = logo.width && logo.height ? logo.width + ' × ' + logo.height + ' px' : A.vector;
    this.els.meta.innerHTML =
      '<span class="k">' + A.file + '</span>' + DashboardForm.escape(logo.name) + '<br>' +
      '<span class="k">' + A.type + '</span>' + DashboardForm.escape(logo.type) + '<br>' +
      '<span class="k">' + A.bytes + '</span>' + DashboardForm.humanBytes(logo.bytes) + '<br>' +
      '<span class="k">' + A.pixels + '</span>' + size;
  }
}

class DashboardForm {
  constructor(doc, cfg) {
    this.doc = doc;
    this.cfg = cfg;
    this.limits = SettingsStore.limits(cfg);
    this.store = new SettingsStore(this, cfg);
    this.logoStore = new LogoStore(this);

    // The shipped look, as the form shows it. An input left on one of these is
    // stored as null ("use the shipped value") rather than as a copy of it.
    this.defaults = {
      teams: SettingsStore.resolveTeams(null, cfg),
      background: SettingsStore.toHex(SettingsStore.resolveBackground(null, cfg).color),
      bad: SettingsStore.toHex(SettingsStore.resolveBad(null, cfg).color),
      field: SettingsStore.toHex(SettingsStore.resolveField(null, cfg).color),
    };
    this.logoKey = SettingsStore.DEFAULTS.logoKey;

    this.el = {};
    [
      'form', 'fileonly', 'mode', 'mode-help',
      'cols', 'rows', 'seconds', 'readout',
      'blockpreview', 'blockpreview-caption',
      'save', 'reset', 'errors', 'saved', 'saved-json',
      'saved-summary', 'cols-lim', 'rows-lim', 'seconds-lim',
      'teams', 'teams-warn', 'name-max',
      'texts', 'texts-help', 'texts-reset',
      'play-help', 'play-reset', 'play-readout', 'points-readout', 'bad-readout',
      'difficulty', 'difficulty-help',
      'bg-color', 'bg-color-reset', 'bg-alpha', 'bg-alpha-val',
      'field-color', 'field-color-reset', 'field-alpha', 'field-alpha-val',
      'bad-enabled', 'bad-color', 'bad-color-reset', 'bad-help',
      'music-on', 'music-volume', 'music-volume-val', 'music-volume-lim',
      'sfx-on', 'sfx-volume', 'sfx-volume-val', 'sfx-volume-lim',
      'sound-help', 'sound-test',
    ].forEach(id => { this.el[id] = doc.getElementById(id); });

    this.slots = {
      logo: new AssetSlot(this, { name: 'logo', prefix: 'logo', keyOf: () => this.logoKey }),
      bg: new AssetSlot(this, { name: 'bg', prefix: 'bg', keyOf: () => SettingsStore.BACKGROUND_KEY }),
      bad: new AssetSlot(this, { name: 'bad', prefix: 'bad', keyOf: () => SettingsStore.BAD_KEY }),
    };

    // Refuse file:// outright rather than appearing to work. See the long note
    // in index.html: the failure is completely silent, which makes it the worst
    // mode available here, and one conditional turns it into an instruction.
    if (doc.location.protocol === 'file:') {
      this.el.fileonly.hidden = false;
      // Hidden explicitly, not just left at the markup default. If someone
      // later drops the `hidden` attribute from the <form>, this guard has to
      // keep working -- otherwise the page silently goes back to accepting
      // settings that can never reach the game.
      this.el.form.hidden = true;
      return;
    }
    this.el.form.hidden = false;

    this.applyLimits();
    this.applyPlayFields();
    this.applyModes();
    this.applyTeams();
    this.applyTextFields();
    this.applySound();
    this.applyTabs();
    this.bind();

    const loaded = this.store.load();
    this.write(loaded.settings);
    if (!loaded.available) {
      this.showErrors([{
        path: '',
        message: 'This browser is blocking site data, so nothing can be saved. ' +
                 'Check private-browsing mode or site permissions.',
      }]);
    } else if (loaded.warnings.length) {
      this.showErrors(loaded.warnings.map(w => ({
        path: w.path, message: STRINGS.validation.corrected(w.message),
      })));
    }
    this.recompute();
  }

  // -------------------------------------------------------------- wiring ----

  /**
   * min/max/step from SettingsStore.limits(), never from the HTML.
   *
   * The limits are derived from the field geometry and the tracker's accuracy
   * (see GridGeometry.maxCols), so hard-coding them here would mean a change to
   * the HUD height or the gutter silently left the dashboard offering fields
   * the game cannot render legibly.
   */
  applyLimits() {
    const L = this.limits;
    const set = (id, range, unit) => {
      const input = this.el[id];
      input.min = range[0];
      input.max = range[1];
      this.el[id + '-lim'].textContent = range[0] + '–' + range[1] + (unit || '');
    };
    set('cols', L.cols);
    set('rows', L.rows);
    set('seconds', L.sessionSeconds, ' s');
  }

  /**
   * The tuning boxes: min, max, and the shipped number as the PLACEHOLDER.
   *
   * The placeholder is load-bearing, not decoration. These ten numbers are
   * the ones config.js argues for in a comment, and an operator changing one
   * has to be able to see what they are departing from -- and to get back to
   * it by emptying the box. Prefilling them with today's values instead would
   * freeze them into every wall that ever opened this page, which is exactly
   * what `null` in the schema exists to prevent.
   */
  applyPlayFields() {
    const D = STRINGS.dashboard.play;
    this.el['play-help'].textContent = D.help;
    this.el['play-reset'].textContent = D.restore;
    this.playEls = SettingsStore.playFields(this.cfg).map(field => {
      // By convention, not by a second list: the box for `spawnStartMs` is
      // #play-spawnStartMs. A field with no box throws here, on load, which is
      // the loudest this can fail.
      const input = this.doc.getElementById('play-' + field.key);
      if (!input) throw new Error('no input for play field ' + field.key);
      input.min = field.range[0];
      input.max = field.range[1];
      input.placeholder = field.shipped;
      const lim = this.doc.getElementById('play-' + field.key + '-lim');
      if (lim) lim.textContent = field.range[0] + '–' + field.range[1];
      return { field: field, input: input };
    });
  }

  /**
   * The Sonido tab: its help, the shipped level next to each slider, and the
   * test button. The shipped levels are CONFIG.audio.shippedPct, read through
   * SettingsStore.audioFields so the page cannot carry a second copy of them.
   */
  applySound() {
    const D = STRINGS.dashboard.sound;
    this.el['sound-help'].textContent = D.help;
    this.el['sound-test'].textContent = D.test;
    SettingsStore.audioFields(this.cfg).forEach(f => {
      const id = f.key === 'musicVolume' ? 'music-volume' : 'sfx-volume';
      this.el[id].min = f.range[0];
      this.el[id].max = f.range[1];
      this.el[id + '-lim'].textContent = D.shipped(f.shipped);
    });
  }

  /**
   * Play a few sounds at the levels in the form. A click is a real gesture, so
   * the browser lets this one start the AudioContext -- which is the whole
   * reason it is a button. The preview player is created on first use and does
   * not listen for the M key (the operator types into boxes on this page).
   */
  testSound() {
    if (typeof SoundFx === 'undefined') return;
    if (!this.previewFx) this.previewFx = new SoundFx(this.cfg, { keys: false });
    const fx = this.previewFx;
    if (!fx.ctx) return;
    fx.configure(SettingsStore.resolveAudio(this.read(), this.cfg));
    const play = () => {
      const steps = [
        [0, () => fx.hit(0)], [150, () => fx.hit(0)], [300, () => fx.hit(0)],
        [650, () => fx.special(0)], [1300, () => fx.bad(1)],
        [1900, () => fx.fanfare(false)],
      ];
      steps.forEach(s => setTimeout(s[1], s[0]));
    };
    const resumed = fx.ctx.state === 'suspended' ? fx.ctx.resume() : null;
    if (resumed && resumed.then) resumed.then(play, play); else play();
  }

  /**
   * The tabs. Panels stay in the DOM; only their visibility moves.
   *
   * Nothing about the FORM changes with the tab: read() reads every input on
   * every recompute and save() validates all of them, so a tab nobody opened is
   * saved exactly as if it were open. A tab that hid its inputs from the form
   * would be a dashboard that saves something other than what it shows.
   */
  applyTabs() {
    const buttons = Array.prototype.slice.call(this.doc.querySelectorAll('.tab'));
    this.tabs = buttons.map(button => ({
      name: button.getAttribute('data-panel'),
      button: button,
      panel: this.doc.querySelector('.panel[data-panel="' + button.getAttribute('data-panel') + '"]'),
    }));
    this.tabs.forEach(tab => {
      tab.button.addEventListener('click', () => this.showTab(tab.name));
    });
    this.showTab(this.tabs.length ? this.tabs[0].name : null);
  }

  showTab(name) {
    (this.tabs || []).forEach(tab => {
      const on = tab.name === name;
      tab.button.classList.toggle('on', on);
      tab.button.setAttribute('aria-selected', on ? 'true' : 'false');
      if (tab.panel) tab.panel.hidden = !on;
    });
  }

  /**
   * Open the tab an input lives in.
   *
   * The one thing the tabs broke: a number input that fails NATIVE validation
   * inside a hidden panel cannot be focused, so reportValidity() refuses to
   * submit and shows nothing -- the operator gets a button that does nothing at
   * all. Every path that reports an error calls this first.
   */
  revealFor(input) {
    if (!input || !this.tabs) return;
    let node = input;
    while (node && node !== this.doc) {
      if (node.getAttribute && node.classList && node.classList.contains('panel')) {
        this.showTab(node.getAttribute('data-panel'));
        return;
      }
      node = node.parentNode;
    }
  }

  /** Which tab an input is in, for marking the tab strip. */
  tabOf(input) {
    let node = input;
    while (node && node !== this.doc) {
      if (node.classList && node.classList.contains('panel')) {
        return node.getAttribute('data-panel');
      }
      node = node.parentNode;
    }
    return null;
  }

  /**
   * Fill the mode picker from CONFIG, for the same reason applyLimits() fills
   * the min/max attributes: one source of truth, or the second one drifts.
   */
  applyModes() {
    this.el.mode.innerHTML = '';
    SettingsStore.modeOptions(this.cfg).forEach(opt => {
      const el = this.doc.createElement('option');
      el.value = opt.key;
      el.textContent = opt.label;
      this.el.mode.appendChild(el);
    });
    this.el.difficulty.innerHTML = '';
    SettingsStore.levelOptions(this.cfg).forEach(opt => {
      const el = this.doc.createElement('option');
      el.value = opt.key;
      el.textContent = opt.label;
      this.el.difficulty.appendChild(el);
    });
  }

  /**
   * Describe the chosen level, and open the boxes only for Personalizado.
   *
   * The blurb is the only thing on the page that says what picking a level
   * DOES, because its numbers are deliberately not on screen -- so it is read
   * from STRINGS rather than being a static caption, like the mode's.
   *
   * `disabled`, not just `hidden`: a hidden control that fails native
   * validation cannot be focused, so reportValidity() would refuse the submit
   * showing nothing at all. Disabling takes them out of constraint validation
   * altogether, and read() still sees their values, so switching back and
   * forth inside one page does not lose what was typed.
   */
  applyLevel() {
    const key = this.el.difficulty.value;
    const words = STRINGS.levels[key] || STRINGS.levels[SettingsStore.DEFAULTS.difficulty];
    this.el['difficulty-help'].textContent = words ? words.blurb : '';
    const custom = key === SettingsStore.CUSTOM_LEVEL;
    Array.prototype.slice.call(this.doc.querySelectorAll('[data-tuning]'))
      .forEach(node => { node.hidden = !custom; });
    this.playEls.forEach(p => { p.input.disabled = !custom; });
  }

  /**
   * One row per team, from CONFIG.teams: a name box and a colour well, each
   * with a way back to the shipped value. Built here rather than typed in the
   * HTML for the reason applyModes() gives.
   */
  applyTeams() {
    const D = STRINGS.dashboard;
    this.el['name-max'].textContent = SettingsStore.MAX_NAME_LENGTH;
    this.el.teams.innerHTML = '';
    this.teamEls = this.defaults.teams.map((team, i) => {
      const row = this.doc.createElement('div');
      row.className = 'team';
      row.innerHTML =
        '<div class="field"><label>' + D.teamRow(i + 1) + ' · ' + D.teamName + '</label>' +
        '<input type="text" class="name" maxlength="' + SettingsStore.MAX_NAME_LENGTH + '"></div>' +
        '<div class="field"><label>' + D.teamColor + '</label><div class="inline">' +
        '<input type="color"><button type="button" class="small">' + D.restore +
        '</button></div></div>';
      const name = row.querySelector('input.name');
      name.placeholder = team.name;
      const color = row.querySelector('input[type=color]');
      const reset = row.querySelector('button');
      reset.addEventListener('click', () => {
        name.value = '';
        color.value = SettingsStore.toHex(team.color);
        this.recompute();
      });
      this.el.teams.appendChild(row);
      return { name, color, reset };
    });
  }

  /**
   * One box per editable string, grouped by the screen it appears on.
   *
   * Built from SettingsStore.TEXT_FIELDS for the reason applyModes() and
   * applyTeams() give, and with more force: there are two dozen of these, so a
   * list typed into the HTML would be two dozen chances for the dashboard to
   * offer a box that writes a key nothing reads.
   *
   * The SHIPPED word is the placeholder, never the value. That is the whole
   * interaction: a box showing grey text is a string the game owns and a
   * redesign may improve; a box with words typed into it is the operator's, and
   * clearing it hands the string back. Prefilling the boxes instead would
   * freeze today's wording into every wall that ever opened this page.
   */
  applyTextFields() {
    const D = STRINGS.dashboard.texts;
    this.el['texts-help'].textContent = D.help;
    this.el['texts-reset'].textContent = D.restore;
    this.el.texts.innerHTML = '';
    this.textEls = [];
    const fields = SettingsStore.TEXT_FIELDS;

    SettingsStore.textGroups().forEach(group => {
      const block = this.doc.createElement('div');
      block.className = 'textgroup';
      const heading = this.doc.createElement('h3');
      heading.textContent = D.groups[group] || group;
      const grid = this.doc.createElement('div');
      grid.className = 'textgrid';
      block.appendChild(heading);
      block.appendChild(grid);

      fields.filter(f => f.group === group).forEach(field => {
        const cell = this.doc.createElement('div');
        cell.className = 'field';
        const label = this.doc.createElement('label');
        label.textContent = D.fields[field.key] || field.key;
        const input = this.doc.createElement('input');
        input.type = 'text';
        // The same limit the validator uses, so the box cannot accept a string
        // save() would then have to reject.
        input.maxLength = field.max;
        input.placeholder = field.shipped;
        label.htmlFor = input.id = 'text-' + field.key;
        cell.appendChild(label);
        cell.appendChild(input);
        grid.appendChild(cell);
        this.textEls.push({ field: field, input: input });
      });

      this.el.texts.appendChild(block);
    });
  }

  /**
   * Describe the selected mode.
   *
   * The two modes are different games -- in SPLIT the field is halved and the
   * readout has a column split to report; in SHARED it has none -- so the help
   * line is re-read from STRINGS rather than being a static caption.
   */
  applyModeLabels() {
    const key = this.el.mode.value;
    const words = STRINGS.modes[key] || STRINGS.modes.split;
    this.el['mode-help'].textContent = words.blurb;
  }

  bind() {
    const recompute = () => this.recompute();
    this.el.mode.addEventListener('change', () => {
      this.applyModeLabels();
      this.recompute();
    });
    this.el.difficulty.addEventListener('change', () => {
      this.applyLevel();
      this.recompute();
    });
    ['cols', 'rows', 'seconds'].forEach(id => {
      this.el[id].addEventListener('input', recompute);
    });
    this.teamEls.forEach(t => {
      t.name.addEventListener('input', recompute);
      t.color.addEventListener('input', recompute);
    });
    this.playEls.forEach(p => p.input.addEventListener('input', recompute));
    this.el['play-reset'].addEventListener('click', () => {
      // Back to the numbers config.js argues for, which is what an empty box
      // means. Nothing else on the page is this button's business.
      this.playEls.forEach(p => { p.input.value = ''; p.input.classList.remove('bad'); });
      this.recompute();
    });
    this.textEls.forEach(t => t.input.addEventListener('input', recompute));
    this.el['texts-reset'].addEventListener('click', () => {
      // Back to the shipped wording, which is what an empty box means. The
      // images, the colours and the numbers are not this button's business.
      this.textEls.forEach(t => { t.input.value = ''; t.input.classList.remove('bad'); });
      this.recompute();
    });
    this.el['bg-color'].addEventListener('input', recompute);
    this.el['bg-alpha'].addEventListener('input', recompute);
    this.el['field-color'].addEventListener('input', recompute);
    this.el['field-alpha'].addEventListener('input', recompute);
    this.el['field-color-reset'].addEventListener('click', () => {
      this.el['field-color'].value = this.defaults.field;
      this.recompute();
    });
    this.el['bad-color'].addEventListener('input', recompute);
    this.el['bad-enabled'].addEventListener('change', recompute);
    ['music-on', 'sfx-on'].forEach(id => this.el[id].addEventListener('change', recompute));
    ['music-volume', 'sfx-volume'].forEach(id => this.el[id].addEventListener('input', recompute));
    this.el['sound-test'].addEventListener('click', () => this.testSound());
    this.el['bg-color-reset'].addEventListener('click', () => {
      this.el['bg-color'].value = this.defaults.background;
      this.recompute();
    });
    this.el['bad-color-reset'].addEventListener('click', () => {
      this.el['bad-color'].value = this.defaults.bad;
      this.recompute();
    });
    Object.keys(this.slots).forEach(k => this.slots[k].bind());
    this.el.reset.addEventListener('click', () => this.restoreDefaults());
    this.el.form.addEventListener('submit', e => {
      e.preventDefault();
      this.save();
    });
  }

  // ----------------------------------------------------- form <-> settings ----

  write(s) {
    this.el.cols.value = s.cols;
    this.el.rows.value = s.rows;
    this.el.seconds.value = s.sessionSeconds;
    this.el.mode.value = s.mode;
    this.el.difficulty.value = s.difficulty;
    // From the STORED value, not only from the change event -- a reload with
    // shared stored would otherwise show the split blurb over shared's numbers.
    this.applyModeLabels();
    this.applyLevel();
    this.logoKey = s.logoKey;

    // The look, shown as what it RESOLVES to: a null colour is displayed as the
    // shipped colour, a null name as an empty box over the shipped name.
    const teams = SettingsStore.resolveTeams(s, this.cfg);
    this.teamEls.forEach((t, i) => {
      t.name.value = (s.teamNames && s.teamNames[i]) || '';
      t.color.value = SettingsStore.toHex(teams[i].color);
    });
    this.el['bg-color'].value = SettingsStore.toHex(
      SettingsStore.resolveBackground(s, this.cfg).color
    );
    this.el['bg-alpha'].value = Math.round(
      SettingsStore.resolveBackground(s, this.cfg).alpha * 100
    );
    const field = SettingsStore.resolveField(s, this.cfg);
    this.el['field-color'].value = SettingsStore.toHex(field.color);
    this.el['field-alpha'].value = Math.round(field.alpha * 100);
    const bad = SettingsStore.resolveBad(s, this.cfg);
    this.el['bad-enabled'].checked = bad.enabled;
    this.el['bad-color'].value = SettingsStore.toHex(bad.color);

    // Sound: shown as what it RESOLVES to (a volume never set shows the shipped one).
    const audio = SettingsStore.resolveAudio(s, this.cfg);
    this.el['music-on'].checked = audio.music;
    this.el['sfx-on'].checked = audio.sfx;
    this.el['music-volume'].value = Math.round(audio.musicVolume * 100);
    this.el['sfx-volume'].value = Math.round(audio.sfxVolume * 100);

    // Same rule as the text boxes: only what was typed. An empty box is the
    // number config.js argues for, showing through as the placeholder.
    this.playEls.forEach(p => {
      const stored = s[p.field.key];
      p.input.value = stored === null || stored === undefined ? '' : stored;
    });

    // Only what was typed. A field the operator never touched stays empty, so
    // the placeholder keeps showing the word the game would use.
    const texts = s.texts && typeof s.texts === 'object' ? s.texts : {};
    this.textEls.forEach(t => {
      const stored = texts[t.field.key];
      t.input.value = typeof stored === 'string' ? stored : '';
    });

    this.slots.logo.setAsset(s.logo);
    this.slots.bg.setAsset(s.backgroundImage);
    this.slots.bad.setAsset(s.badImage);
  }

  /** The form's current state, unvalidated and uncoerced beyond Number(). */
  read() {
    const num = id => {
      const raw = this.el[id].value;
      return raw === '' ? NaN : Number(raw);
    };
    // A value left on its shipped default is stored as null, so that changing
    // CONFIG later changes every wall that never asked for anything else.
    const colorOrNull = (value, shipped) => {
      const v = String(value || '').trim().toLowerCase();
      return v === '' || v === shipped ? null : v;
    };
    // A tuning box left empty is null: "use the number config.js argues for".
    // NaN is not an option here the way it is for cols -- those are required
    // and an empty one is an error, these are optional and an empty one is the
    // default -- so the two cases read differently on purpose.
    const shippedVolume = {};
    SettingsStore.audioFields(this.cfg).forEach(f => { shippedVolume[f.key] = f.shipped; });
    const volumeOrNull = (id, key) => {
      const raw = this.el[id].value;
      if (raw === '') return NaN;
      return Number(raw) === shippedVolume[key] ? null : Number(raw);
    };
    const play = {};
    this.playEls.forEach(p => {
      const raw = p.input.value.trim();
      play[p.field.key] = raw === '' ? null : Number(raw);
    });

    return Object.assign(play, {
      version: SettingsStore.SCHEMA_VERSION,
      // Strings, so they need none of the num() treatment.
      mode: this.el.mode.value,
      difficulty: this.el.difficulty.value,
      cols: num('cols'),
      rows: num('rows'),
      sessionSeconds: num('seconds'),
      logoKey: this.logoKey || SettingsStore.DEFAULTS.logoKey,
      logo: this.slots.logo.asset,

      teamNames: this.teamEls.map((t, i) => {
        const typed = t.name.value.trim();
        return typed && typed.toUpperCase() !== this.defaults.teams[i].name ? typed : null;
      }),
      teamColors: this.teamEls.map((t, i) =>
        colorOrNull(t.color.value, SettingsStore.toHex(this.defaults.teams[i].color))),
      backgroundColor: colorOrNull(this.el['bg-color'].value, this.defaults.background),
      backgroundAlpha: num('bg-alpha') / 100,
      backgroundImage: this.slots.bg.asset,
      fieldColor: colorOrNull(this.el['field-color'].value, this.defaults.field),
      fieldAlpha: num('field-alpha') / 100,
      badEnabled: this.el['bad-enabled'].checked,
      badColor: colorOrNull(this.el['bad-color'].value, this.defaults.bad),
      badImage: this.slots.bad.asset,

      // A volume left on the shipped level is null, like a colour left on its
      // default: it then follows config.js if that changes.
      musicOn: this.el['music-on'].checked,
      sfxOn: this.el['sfx-on'].checked,
      musicVolume: volumeOrNull('music-volume', 'musicVolume'),
      sfxVolume: volumeOrNull('sfx-volume', 'sfxVolume'),

      // Only the strings that differ from the shipped ones, for the reason a
      // colour left on its default is stored as null: a wall that never asked
      // for its own wording should follow strings.js when strings.js changes.
      texts: this.textEls.reduce((acc, t) => {
        const typed = t.input.value.trim();
        if (typed && typed !== t.field.shipped) acc[t.field.key] = typed;
        return acc;
      }, {}),
    });
  }

  // -------------------------------------------------------------- previews ----

  /**
   * Draw one slot's swatch.
   *
   * The logo's is the checkerboard it always was (a white logo on a dark panel
   * would look like a failed upload). The background's and the bad square's are
   * a PICTURE OVER THE CHOSEN COLOUR, built the way the game builds them, so
   * the colour pickers and the opacity slider are judged against the real
   * thing rather than against a description of it.
   */
  drawSwatch(slot) {
    const A = STRINGS.dashboard.asset;
    const swatch = slot.els.swatch;
    const present = !!(slot.asset && slot.asset.present);
    const url = present ? slot.previewUrl : null;

    if (slot.name === 'logo') {
      if (present && url) {
        swatch.className = 'swatch';
        swatch.innerHTML = '';
        const img = this.doc.createElement('img');
        img.src = url;
        img.alt = slot.asset.name;
        swatch.appendChild(img);
      } else {
        swatch.className = 'swatch empty';
        swatch.textContent = present ? A.unreadable : A.emptyLogo;
      }
      return;
    }

    const isBg = slot.name === 'bg';
    swatch.className = 'swatch look' + (isBg ? ' wide' : ' bad');
    if (isBg) {
      swatch.style.background = this.el['bg-color'].value;
      swatch.style.border = '';
    } else {
      // The game's bad square: a DARK face with a border in the chosen colour
      // (the colour is the border, not the fill) and a white cross.
      swatch.style.background = '#' + this.cfg.colors.badFill.toString(16).padStart(6, '0');
      swatch.style.border = '5px solid ' + this.el['bad-color'].value;
    }
    swatch.innerHTML = '';
    if (present && url) {
      const img = this.doc.createElement('img');
      img.src = url;
      img.alt = slot.asset.name;
      if (isBg) {
        img.style.opacity = String(Number(this.el['bg-alpha'].value) / 100);
      } else {
        // The logo's own fit ratio: a bad-square picture sits like a logo does.
        const pct = Math.round(this.cfg.block.logoFitRatio * 100);
        img.style.cssText = 'position:absolute;object-fit:contain;width:' + pct +
          '%;height:' + pct + '%;left:' + (100 - pct) / 2 + '%;top:' + (100 - pct) / 2 + '%';
      }
      swatch.appendChild(img);
    } else if (present) {
      swatch.textContent = A.unreadable;
    } else if (isBg) {
      swatch.textContent = A.emptyImage;
    }
    // A picture replaces the cross; only a bare square wears it.
    if (!isBg && !(present && url)) swatch.appendChild(this.crossSvg());
  }

  /** The bad square's cross, drawn the way Glyphs.draw draws it. */
  crossSvg() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = this.doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    const path = this.doc.createElementNS(ns, 'path');
    path.setAttribute('d', 'M34 34 L66 66 M66 34 L34 66');
    path.setAttribute('stroke', '#ffffff');
    path.setAttribute('stroke-width', '7');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('fill', 'none');
    svg.appendChild(path);
    return svg;
  }

  /** A slot's picture changed: whatever else shows it needs redrawing. */
  assetChanged(slot) {
    if (slot.name === 'logo') this.recompute();
  }

  // ------------------------------------------------------------ readout ----

  /**
   * The single highest-value widget on the page.
   *
   * It is what catches a field whose moles fall below the tracker's usable
   * size, or a SPLIT field where each team gets two columns and four cells,
   * BEFORE any of it reaches a wall. It uses GridGeometry and SplitField -- the
   * game's own arithmetic, rounding included -- because a preview computed by
   * different code is a preview that lies, and an operator will believe the
   * readout over the wall.
   */
  /**
   * What the tuning numbers ADD UP TO. The Juego tab's answer to the field
   * readout below, and it earns its place the same way.
   *
   * It runs at EVERY level, not only on Personalizado: on Fácil or Difícil the
   * boxes are hidden and this is the only place the level's numbers are
   * stated, which is exactly when an operator most needs to be told what they
   * just chose.
   *
   * "Cada 400 ms" means nothing on its own. The two sentences that mean
   * something are how many moles that leaves on screen at once -- against the
   * alive cap, which is where a too-fast field stops getting faster and starts
   * silently skipping spawns -- and how often the bad square comes round IN
   * SECONDS, which depends on the round length two fieldsets above. Both are
   * computed with the game's own arithmetic (SettingsStore.resolvePlay, the
   * same overlay PlayController hands the spawners) rather than re-derived
   * here, because a preview computed by different code is a preview that lies.
   */
  recomputePlay(s) {
    const D = STRINGS.dashboard.play;
    const cfg = this.cfg;
    const play = SettingsStore.resolvePlay(s, cfg);
    const seconds = Number(s.sessionSeconds);
    const n = v => '<span class="n">' + v + '</span>';
    const warn = text => '<span class="warn">' + text + '</span>';

    // ---- rhythm ----
    const interval = play.ramp.intervalMs;
    const life = play.ramp.lifetimeMs;
    const parts = [
      D.spawnLine(n(Math.round(interval.start)), n(Math.round(interval.end))),
      D.lifeLine(n(Math.round(life.start)), n(Math.round(life.end))),
    ];
    // Expected moles alive per team: how long one lives over how often one
    // arrives. The game SHIPS the two ramps moving together, so the shipped
    // numbers give about the same figure at each end -- and this line is what
    // shows an operator the moment they pull them apart.
    const aliveAt = (lifeMs, gapMs) => Math.round(10 * lifeMs / Math.max(1, gapMs)) / 10;
    const cap = cfg.spawn.maxAlivePerTeam;
    const aliveStart = aliveAt(life.start, interval.start);
    const aliveEnd = aliveAt(life.end, interval.end);
    parts.push(D.aliveLine(n(aliveStart), n(aliveEnd), cap));
    if (aliveStart >= cap || aliveEnd >= cap) parts.push(warn(D.aliveWarn));
    // Either ramp running backwards means a round that gets EASIER as the
    // clock runs down, which is the one thing config.js says a ramp must never
    // do -- so it is worth saying out loud, once, however it was arrived at.
    if (interval.end > interval.start || life.end > life.start) {
      parts.push(warn(D.rampWarn));
    }

    const everyN = play.special.everyNPairs;
    if (everyN > 0) {
      const avgMs = (interval.start + interval.end) / 2;
      parts.push(D.specialLine(n(everyN), n(Math.round(everyN * avgMs / 100) / 10)));
    } else {
      parts.push('<span class="dim">' + D.specialNever + '</span>');
    }
    this.el['play-readout'].innerHTML = parts.join('\n');

    // ---- points ----
    const points = [D.pointsLine(n(play.points.normal), n(play.points.special),
                                 n(play.bad.penalty))];
    if (play.points.special < play.points.normal) points.push(warn(D.specialWorthLess));
    this.el['points-readout'].innerHTML = points.join('\n');

    // What it does, with the penalty the operator just typed rather than the
    // shipped one -- the sentence would otherwise describe a different game
    // from the one the box above it configures.
    this.el['bad-help'].innerHTML = STRINGS.dashboard.badHelp(play.bad.penalty);

    // ---- the bad square's cadence, in seconds of THIS round ----
    const bad = [];
    const gap = play.bad.intervalRatio;
    if (!Number.isFinite(seconds) || seconds <= 0) {
      bad.push('<span class="dim">' + D.badOff + '</span>');
    } else {
      const lo = Math.round(gap.min * seconds * 10) / 10;
      const hi = Math.round(gap.max * seconds * 10) / 10;
      // One at a time, so the count is the round divided by the average gap
      // plus the square's own life -- near enough for a readout, and honest
      // about being "more or less".
      const average = (lo + hi) / 2 + cfg.bad.lifetimeMs / 1000;
      const count = Math.max(0, Math.floor((seconds * (1 - cfg.bad.firstDelayRatio)) / average));
      bad.push(D.badLine(n(lo), n(hi), n(count)));
    }
    if (!this.el['bad-enabled'].checked) {
      bad.push(warn(D.badOff));
    } else if (this.el.mode.value !== 'split') {
      bad.push(warn(STRINGS.dashboard.badSharedWarn));
    }
    this.el['bad-readout'].innerHTML = bad.join('\n');
    return play;
  }

  recompute() {
    this.recomputeLook();
    const s = this.read();
    const play = this.recomputePlay(s);
    const cols = Number(s.cols);
    const rows = Number(s.rows);
    const L = this.limits;
    const parts = [];
    const D = STRINGS.dashboard;

    if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols < 1 || rows < 1) {
      this.el.readout.innerHTML = '<span class="dim">' + D.enterGridSize + '</span>';
      return;
    }

    const n = v => '<span class="n">' + v + '</span>';
    const teamCount = this.cfg.teams.length;
    const neutralOnOdd = this.cfg.modes.split.neutralColumnOnOdd;
    const split = s.mode === 'split';
    const perTeamCols = SplitField.columnsPerTeam(cols, teamCount);
    const neutral = SplitField.neutralCount(cols, teamCount, neutralOnOdd);
    const perTeamCells = perTeamCols * rows;

    if (split) {
      parts.push('<b>' + cols + ' × ' + rows + '</b> = ' + n(cols * rows) + ' ' +
                 D.cells + ' · ' + n(perTeamCells) + ' ' + D.perTeam + ' · ' +
                 n(new Array(teamCount).fill(perTeamCols).join(' + ')) + ' ' +
                 D.columnsSplit +
                 (neutral ? ' <span class="dim">(' + neutral + ' ' + D.neutralColumn + ')</span>' : ''));
    } else {
      parts.push('<b>' + cols + ' × ' + rows + '</b> = ' + n(cols * rows) + ' ' + D.cells);
    }

    const inRange = cols >= L.cols[0] && cols <= L.cols[1] &&
                    rows >= L.rows[0] && rows <= L.rows[1];
    if (inRange) {
      const px = GridGeometry.blockPx(cols, rows, this.cfg);
      const mm = GridGeometry.blockMm(cols, rows, this.cfg);
      // The tracker is accurate to about +/-30 mm; the floor is several times
      // that. Report both numbers so the judgement is visible, not implied.
      const floorMm = this.cfg.grid.minBlockPx * this.cfg.screen.mmPerPx;
      const ok = mm >= floorMm * 1.3;
      const cls = ok ? 'good' : 'warn';
      const verdict = ok ? D.comfortable : D.atMinimum;
      parts.push(D.moleSize + ' <span class="n">' + Math.round(px) + ' px</span> ≈ ' +
                 '<span class="' + cls + '">' + Math.round(mm) + ' mm</span> (' + verdict + ')');
    } else {
      parts.push('<span class="bad">' + D.outOfRange(
        Math.round(this.cfg.grid.minBlockPx * this.cfg.screen.mmPerPx)) + '</span>');
    }

    // SPLIT only, all three: they are about a field that has been halved, and
    // in SHARED there is no half to be too small.
    if (split && perTeamCols < 2) {
      parts.push('<span class="warn">' + D.warnFewColumns + '</span>');
    }
    if (split && perTeamCells < 6) {
      // Fewer cells than maxAlivePerTeam plus a little slack means the spawner
      // runs out of legal cells and abandons events -- visible at the wall as
      // moles that stop appearing.
      parts.push('<span class="warn">' + D.warnFewCells + '</span>');
    }
    if (split && neutral > 0) {
      parts.push('<span class="warn">' + D.warnOddColumns + '</span>');
    }

    // The team colours, drawn -- the ones in the form right now, not the
    // shipped ones. It is the one property of this game that cannot be checked
    // from the code: whether the wall's actual colour rendition keeps them
    // apart. Same spirit as the 1:1 mole preview below.
    const chip = c => '<span style="display:inline-block;width:14px;' +
      'height:14px;border-radius:3px;vertical-align:-2px;background:' + c + '"></span>';
    parts.push('<span class="dim">' + D.teamsCaption + ' ' +
               this.teamEls.map(t => chip(t.color.value)).join(' ') +
               '</span>');

    this.el.readout.innerHTML = parts.join('\n');
    this.refreshBlockPreview(cols, rows);
  }

  /**
   * Everything about the look that follows the inputs live: the opacity label,
   * the two picture previews, the too-similar-colours warning, and the bad
   * square's note about the mode.
   */
  recomputeLook() {
    const D = STRINGS.dashboard;
    this.el['bg-alpha-val'].textContent = this.el['bg-alpha'].value + ' %';
    this.el['field-alpha-val'].textContent = this.el['field-alpha'].value + ' %';
    this.el['music-volume-val'].textContent = this.el['music-volume'].value + ' %';
    this.el['sfx-volume-val'].textContent = this.el['sfx-volume'].value + ' %';
    this.drawSwatch(this.slots.bg);
    this.drawSwatch(this.slots.bad);

    // A warning, never an error: the operator may know their wall. Judged by
    // the same two measures config.js pins for the shipped pair.
    const colors = this.teamEls.map(t => SettingsStore.parseHex(t.color.value));
    let close = false;
    for (let i = 0; i < colors.length; i++) {
      for (let j = i + 1; j < colors.length; j++) {
        if (colors[i] !== null && colors[j] !== null &&
            SettingsStore.colorsConfusable(colors[i], colors[j])) close = true;
      }
    }
    this.el['teams-warn'].hidden = !close;
    this.el['teams-warn'].innerHTML = close ? '<span class="warn">' + D.colorsTooClose + '</span>' : '';

  }

  /**
   * The logo at the size the current field implies.
   *
   * Re-rendered whenever cols changes, which makes the coupling between field
   * size and logo legibility visible instead of theoretical.
   */
  refreshBlockPreview(cols, rows) {
    const box = this.el.blockpreview;
    const caption = this.el['blockpreview-caption'];
    const L = this.limits;
    if (cols < L.cols[0] || cols > L.cols[1] || rows < L.rows[0] || rows > L.rows[1]) {
      box.hidden = true;
      caption.textContent = '';
      return;
    }
    box.hidden = false;
    const px = Math.round(GridGeometry.blockPx(cols, rows, this.cfg));
    // Logical px are the wall's own units, so showing one mole at 1:1 on a
    // laptop is the honest comparison -- the wall is 1920 logical px wide too.
    box.style.width = px + 'px';
    box.style.height = px + 'px';
    box.innerHTML = '';
    const logoSlot = this.slots.logo;
    if (logoSlot.previewUrl) {
      const img = this.doc.createElement('img');
      img.src = logoSlot.previewUrl;
      img.style.width = Math.round(px * this.cfg.block.logoFitRatio) + 'px';
      img.style.height = Math.round(px * this.cfg.block.logoFitRatio) + 'px';
      box.appendChild(img);
    }
    const logo = logoSlot.asset;
    let note = 'one mole at 1:1 (' + px + ' px)';
    if (logo && logo.present && logo.width) {
      const target = px * this.cfg.block.logoFitRatio;
      if (logo.width < target || logo.height < target) {
        note += ' — the logo is smaller than this and will be upscaled';
      }
    }
    caption.textContent = note;
  }

  /**
   * Intrinsic pixel size of an image file.
   *
   * createImageBitmap first, with an <img> fallback for the formats and
   * browsers that refuse it (notably SVG in some engines). Both paths resolve
   * 0x0 rather than rejecting: an unknown size is a display detail, not a
   * reason to refuse an image.
   */
  static measure(file) {
    return new Promise(resolve => {
      const viaImg = () => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
          URL.revokeObjectURL(url);
        };
        img.onerror = () => { resolve({ width: 0, height: 0 }); URL.revokeObjectURL(url); };
        img.src = url;
      };
      if (typeof createImageBitmap !== 'function') { viaImg(); return; }
      createImageBitmap(file).then(bmp => {
        const out = { width: bmp.width || 0, height: bmp.height || 0 };
        bmp.close();
        if (!out.width) viaImg();
        else resolve(out);
      }, viaImg);
    });
  }

  // --------------------------------------------------------------- save ----

  /** The input a validation path refers to, or null. */
  inputFor(path) {
    const simple = {
      cols: 'cols', rows: 'rows', sessionSeconds: 'seconds', mode: 'mode',
      difficulty: 'difficulty',
      backgroundColor: 'bg-color', backgroundAlpha: 'bg-alpha', badColor: 'bad-color',
      fieldColor: 'field-color', fieldAlpha: 'field-alpha',
      musicVolume: 'music-volume', sfxVolume: 'sfx-volume',
    };
    if (simple[path]) return this.el[simple[path]];
    const m = /^(teamNames|teamColors)\.(\d+)$/.exec(path);
    if (m && this.teamEls[Number(m[2])]) {
      const t = this.teamEls[Number(m[2])];
      return m[1] === 'teamNames' ? t.name : t.color;
    }
    const text = /^texts\.(.+)$/.exec(path);
    if (text) {
      const slot = this.textEls.filter(t => t.field.key === text[1])[0];
      if (slot) return slot.input;
    }
    // A tuning field's path IS its key, so one lookup covers all of them.
    const tuned = this.playEls.filter(p => p.field.key === path)[0];
    if (tuned) return tuned.input;
    return null;
  }

  save() {
    const s = this.read();

    const all = ['cols', 'rows', 'seconds', 'mode', 'difficulty',
                 'bg-color', 'bg-alpha', 'field-color', 'field-alpha', 'bad-color']
      .map(id => this.el[id])
      .concat(this.teamEls.reduce((acc, t) => acc.concat([t.name, t.color]), []))
      .concat(this.textEls.map(t => t.input))
      .concat(this.playEls.map(p => p.input));
    all.forEach(input => input.classList.remove('bad'));
    (this.tabs || []).forEach(tab => tab.button.classList.remove('has-errors'));

    // BEFORE reportValidity, not after: a control inside a hidden panel cannot
    // be focused, so the native UI would refuse the submit and show nothing at
    // all. Opening the panel first is what makes the tabs safe.
    const firstInvalid = this.el.form.querySelector(':invalid');
    if (firstInvalid) this.revealFor(firstInvalid);

    // Deliberately redundant: reportValidity drives the native UI and the
    // :invalid styling, validate() is the invariant -- and validate() is the
    // one a Node test can call.
    const nativeOk = this.el.form.reportValidity();
    const check = SettingsStore.validate(s, this.cfg);

    if (!check.ok) {
      let revealed = false;
      check.errors.forEach(e => {
        const input = this.inputFor(e.path);
        if (!input) return;
        input.classList.add('bad');
        // Mark every tab that holds a bad field, and open the first one: an
        // error in a panel nobody is looking at is an error nobody finds.
        const tab = (this.tabs || []).filter(t => t.name === this.tabOf(input))[0];
        if (tab) tab.button.classList.add('has-errors');
        if (!revealed) { this.revealFor(input); revealed = true; }
      });
      this.showErrors(check.errors);
      this.el.saved.hidden = true;
      return;
    }
    if (!nativeOk) return;

    const result = this.store.save(s);
    if (result.errors.length) {
      this.showErrors(result.errors);
      this.el.saved.hidden = true;
      return;
    }
    this.showErrors([]);
    // Reflect what was actually stored, not what was typed.
    this.write(result.settings);
    this.recompute();
    this.el.saved.hidden = false;
    this.el['saved-summary'].textContent =
      STRINGS.dashboard.savedPrefix + SettingsStore.describe(result.settings, this.cfg);
    this.el['saved-json'].textContent = JSON.stringify(result.settings, null, 2);
  }

  restoreDefaults() {
    const d = SettingsStore.defaultsFor(this.cfg);
    // Keep whatever images are stored: "restore defaults" is about the numbers
    // and colours, and silently discarding an uploaded brand mark -- or the
    // picture somebody chose for the wall -- would be a nasty surprise.
    d.logo = this.slots.logo.asset || d.logo;
    d.backgroundImage = this.slots.bg.asset || d.backgroundImage;
    d.badImage = this.slots.bad.asset || d.badImage;
    this.write(d);
    this.showErrors([]);
    this.el.saved.hidden = true;
    this.recompute();
  }

  showErrors(errors) {
    const list = this.el.errors;
    list.innerHTML = '';
    if (!errors || !errors.length) { list.hidden = true; return; }
    errors.forEach(e => {
      const li = this.doc.createElement('li');
      li.textContent = (e.path ? e.path + ': ' : '') + e.message;
      list.appendChild(li);
    });
    list.hidden = false;
  }

  static humanBytes(n) {
    const b = Number(n) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1024 / 1024).toFixed(1) + ' MB';
  }

  static escape(text) {
    return String(text === undefined || text === null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}

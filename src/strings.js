/**
 * Every word the player or the operator reads, AS SHIPPED. One file, on purpose.
 *
 * SHIPPED, because the operator can now rewrite every word a PLAYER reads from
 * the dashboard. This file holds what the game says when nobody has typed
 * anything -- SettingsStore.TEXT_FIELDS lists which of these entries are
 * editable, SettingsStore.resolveTexts() lays the operator's words over them,
 * and the views read the RESULT (the TEXTS global, see src/texts.js) rather
 * than reading this object directly. Nothing here is a copy of anything there:
 * null in the settings means "use the entry below".
 *
 * The game ships in Spanish. The strings are collected here rather than sitting
 * as literals in the view files that display them, for three reasons, in order
 * of how much they matter:
 *
 *   1. A translation has to be REVIEWABLE. A native speaker checking the
 *      wording should read one file, not hunt through render code -- and the
 *      one thing worse than an awkward phrase on a kiosk is an awkward phrase
 *      nobody found because it was buried in a Pixi constructor.
 *   2. Spanish pluralises and agrees in gender, so "1 topo escondido" and
 *      "2 topos escondidos" differ in two places, not one. Those rules belong
 *      next to each other where they can be seen to be consistent, not
 *      scattered across three screens that each got it slightly differently.
 *   3. A second language later becomes a data change rather than a hunt.
 *
 * NOT a general i18n layer. There is no locale switch, no fallback chain and no
 * interpolation syntax -- the game is Spanish, and the plural rules are plain
 * functions because that is all Spanish needs. Building a framework for the
 * second language before it is asked for would be inventing requirements.
 *
 * DEVELOPER-FACING TEXT IS NOT HERE and must not be moved here: the comments
 * throughout src/, the console warnings, the thrown Error messages and the
 * `game.debug()` keys are all read by whoever is maintaining this, and this
 * file is exactly the wrong shape for them. Anything a PLAYER or an OPERATOR
 * reads belongs here; anything a programmer reads stays where it happens.
 *
 * Accents are written as real characters, not entities: the font stack in
 * text-factory.js renders them and the files are UTF-8. `¡` and `¿` included --
 * dropping the opening mark is the most common way translated software looks
 * machine-made.
 */
const STRINGS = {
  // The attract screen's name for the game, from the promo video. Three words:
  // the screen sets the middle one in outline, so keep it three.
  title: 'Atrapa y ganá',

  /**
   * The team names, keyed by CONFIG.teams[].key.
   *
   * Keyed rather than positional so adding a third team is one entry here and
   * one entry there, with no chance of the two arrays sliding past each other.
   * The name is what carries identity on the HUD and the winner screen, tinted
   * the team's own colour -- see hud.js.
   */
  teams: {
    a: 'NARANJA',
    b: 'VIOLETA',
  },

  notices: {
    noLogo: 'sin logo — configuralo en dashboard/',
    noStorage: 'este navegador no puede guardar la configuración',
  },

  attract: {
    prompt: 'JUGAR',
    // The small line over the title, and the two-line headline under it. The
    // third and fourth words of the second line take the two teams' colours; the
    // second word of the first is drawn in outline.
    eyebrow: 'EXPERIENCIA ESTILO TOPO',
    headline: [['Tocá', 'rápido.'], ['Ganá', 'tu', 'lado.']],
    // The pills under it: what a player is about to get. The counted ones are
    // [singular, plural] WORD PAIRS rather than functions, because the operator
    // edits the words and the agreement rule is not theirs to edit -- it is
    // applied once, in SettingsStore.resolveTexts.
    pillSecond: ['SEGUNDO', 'SEGUNDOS'],
    pillTeam: ['EQUIPO', 'EQUIPOS'],
    pillTraps: 'OJO CON LAS TRAMPAS',
  },

  // The small word over each team's name in the corners.
  caption: { team: 'EQUIPO' },

  countdown: {
    // Above the number. The countdown exists so the touch that starts a round
    // is not also a touch on a mole, so the wording tells the player what the
    // pause is FOR rather than just counting at them.
    ready: 'PREPARATE',
    go: '¡YA!',
  },

  // The tilted card that lands when the clock reaches zero.
  timeUp: '¡TIEMPO!',

  winner: {
    // The pill over the winning team's name. A tie has no winner to name, so it
    // gets its own word.
    pill: 'GANADOR',
    tie: 'EMPATE',
    points: 'puntos',
    again: 'JUGAR DE NUEVO',
  },

  /**
   * Counted things, as [singular, plural] pairs.
   *
   * DATA, not functions, for the reason the pills above give: the operator may
   * rewrite the words, and the agreement rule that picks between them is code.
   * SettingsStore.resolveTexts turns each pair back into the helper the views
   * call -- `TEXTS.units.hits(n)` -- so no caller can get the agreement wrong
   * by forgetting which of the two words inflects.
   */
  units: {
    hit: ['acierto', 'aciertos'],
    // Masculine, agreeing with the implied "topo".
    special: ['especial', 'especiales'],
    // Bad squares touched: a COUNT, shown on the results screen for both teams.
    bad: ['malo', 'malos'],
    // The third clause of the breakdown, present only under the self-penalty
    // policy, so the bounded penalty is a visible line item rather than a
    // mysteriously low total. Always shown with the minus sign resolveTexts
    // puts in front of the number.
    against: 'en contra',
  },

  /**
   * The difficulty levels, keyed by CONFIG.levelOrder.
   *
   * Keyed rather than positional, like the teams and the modes, so adding a
   * level is one entry in config.js and one here. The blurb is read by an
   * OPERATOR in the dashboard, where it is the only thing that says what
   * picking the level will do -- the numbers themselves are hidden unless the
   * level is `custom`.
   */
  levels: {
    facil: {
      label: 'Fácil',
      blurb: 'Los topos aparecen más espaciados y se quedan más tiempo. ' +
             'Hay más especiales y el cuadrado malo es más raro y cuesta menos.',
    },
    normal: {
      label: 'Normal',
      blurb: 'El juego como está diseñado, pensado para la pared de 1700 mm.',
    },
    dificil: {
      label: 'Difícil',
      blurb: 'Bastante más rápido y los topos duran menos. Pensado también ' +
             'para una pantalla chica, donde la mano recorre centímetros en ' +
             'lugar de un metro y medio.',
    },
    custom: {
      label: 'Personalizado',
      blurb: 'Los números son tuyos: se editan acá abajo. Vacío = el valor ' +
             'de Normal.',
    },
  },

  modes: {
    split: {
      label: 'Separado',
      blurb: 'Cada equipo tiene su mitad de la pared. Tocá los topos de tu color ' +
             'antes de que se escondan.',
    },
    shared: {
      label: 'Compartido',
      blurb: 'Los topos de los dos colores aparecen en cualquier lado. ' +
             'El color del topo decide quién suma.',
    },
  },

  settings: {
    // Shown on the attract screen's settings line when no logo is configured.
    noLogo: 'ninguno',
    // The per-team column split, in SPLIT only: "4 + 4", or "3 + 3 (1 neutral)"
    // at an odd column count. The one number that tells an operator whether the
    // field is fair.
    neutralColumn: 'neutral',
    columns: 'col',
  },

  /**
   * What the dashboard tells the operator when a value is wrong.
   *
   * These are here, and not left as literals in settings-store.js, because they
   * are READ BY A PERSON: both validate()'s strict errors and normalize()'s
   * clamping warnings are rendered into the dashboard's error list
   * (DashboardForm.showErrors). An operator who typed 900 needs to be told so
   * in the language the rest of the page is in.
   *
   * The thrown Error in FieldModel and the console.warn in Game.loadLogoTexture
   * are NOT here and must not be moved here: nobody but a developer ever sees
   * them.
   */
  validation: {
    notANumber: fallback => 'No es un número; se usa ' + fallback + '.',
    belowMin: (n, min) => n + ' es menor que el mínimo ' + min + '; se ajustó.',
    aboveMax: (n, max) => n + ' es mayor que el máximo ' + max + '; se ajustó.',
    unknownMode: (got, fallback) =>
      'Modo desconocido "' + got + '"; se usa ' + fallback + '.',
    unknownLevel: (got, fallback) =>
      'Dificultad desconocida "' + got + '"; se usa ' + fallback + '.',
    swapped: 'El mínimo era mayor que el máximo; se intercambiaron.',
    unreadable: 'No se pudo leer lo guardado; se usan los valores iniciales.',
    newerVersion: v => 'Se guardó con una versión más nueva (' + v +
      '); los campos desconocidos se conservan.',
    mustBeNumber: 'Tiene que ser un número.',
    mustBeWhole: 'Tiene que ser un número entero.',
    mustBeBetween: (lo, hi) => 'Tiene que estar entre ' + lo + ' y ' + hi + '.',
    maxBelowMin: 'El máximo tiene que ser mayor o igual que el mínimo.',
    mustBeOneOf: list => 'Tiene que ser uno de: ' + list + '.',
    mustBeColor: 'Tiene que ser un color con el formato #rrggbb.',
    nameTooLong: max => 'El nombre admite hasta ' + max + ' caracteres.',
    textTooLong: max => 'El texto admite hasta ' + max + ' caracteres.',
    mustBeText: 'Tiene que ser texto.',
    writeFailed: msg => 'No se pudo guardar en localStorage: ' + msg,
    corrected: msg => 'Valor corregido: ' + msg,
  },

  dashboard: {
    // The readout. Assembled from fragments because the numbers are wrapped in
    // markup for emphasis, so a single template string would have to carry HTML.
    cells: 'casillas',
    perTeam: 'por equipo',
    columnsSplit: 'columnas',
    neutralColumn: 'neutral',
    moleSize: 'tamaño de topo',
    comfortable: 'cómodo',
    atMinimum: 'en el mínimo usable',
    outOfRange: max => 'medida fuera de rango — los topos quedarían por ' +
      'debajo de los ' + max + ' mm que necesita el sensor',
    warnFewColumns: 'cada equipo se queda con menos de 2 columnas — no hay ' +
      'lugar para moverse',
    warnFewCells: 'cada equipo se queda con menos de 6 casillas — van a ' +
      'aparecer siempre en el mismo lugar',
    warnOddColumns: 'la cantidad de columnas es impar, así que la del medio ' +
      'queda sin dueño y nunca aparece un topo ahí',
    teamsCaption: 'los colores de los equipos:',
    colorsTooClose: 'los dos colores de equipo se parecen demasiado — a dos ' +
      'metros de la pared se van a confundir',
    savedPrefix: 'Guardado — ',
    enterGridSize: 'ingresá una medida de cuadrícula',

    /**
     * The Sonido tab. The volumes are the operator's; the sounds themselves and
     * the mix are config.js. A volume left on the shipped level is stored as
     * "unset", so it follows config.js if that ever changes.
     */
    sound: {
      help: 'La música y los efectos se generan en el navegador, no hay archivos. ' +
            'Los volúmenes valen para la próxima ronda. En la pared, el navegador ' +
            'no reproduce sonido hasta el primer clic o tecla, salvo que se lance ' +
            'con --autoplay-policy=no-user-gesture-required. La tecla M silencia todo.',
      shipped: pct => 'volumen de diseño: ' + pct + ' %',
      test: 'Probar sonido',
    },

    /**
     * The Juego tab: the labels of the tuning boxes, and the readout that says
     * what the numbers in them add up to.
     *
     * The readout is the point of the section. "Cada 400 ms" means nothing on
     * its own; "en pantalla ≈ 6 topos por equipo (tope 4)" is the sentence that
     * tells an operator they have just asked for a field that will silently
     * skip half its spawns.
     */
    play: {
      help: 'Vacío = el valor con el que se diseñó el juego, que es el que ' +
            'aparece en gris. Cambiarlos cambia cómo se juega, no cómo se ve.',
      restore: 'Restaurar los valores de diseño',
      fields: {
        spawnStartMs: 'Al empezar (ms)',
        spawnEndMs: 'Al terminar (ms)',
        lifetimeStartMs: 'Duran al empezar (ms)',
        lifetimeEndMs: 'Duran al terminar (ms)',
        specialEveryNPairs: 'Especial cada (pares)',
        pointsNormal: 'Topo normal',
        pointsSpecial: 'Topo especial',
        badPenalty: 'Cuadrado malo',
        badEveryMinPct: 'Mínimo (% de la ronda)',
        badEveryMaxPct: 'Máximo (% de la ronda)',
      },
      spawnLine: (a, b) => 'aparecen de a dos, uno por equipo, cada ' + a +
        ' ms al empezar y cada ' + b + ' ms al terminar',
      lifeLine: (a, b) => 'cada topo se queda ' + a + ' ms al empezar y ' + b +
        ' ms al terminar',
      aliveLine: (a, b, max) => 'en pantalla ≈ ' + a + ' → ' + b +
        ' por equipo (tope ' + max + ')',
      aliveWarn: 'se llega al tope de topos vivos, así que se van a saltear ' +
        'apariciones y la cancha va a quedar siempre llena',
      rampWarn: 'la ronda se vuelve más lenta hacia el final en lugar de más rápida',
      specialLine: (n, secs) => 'especial: uno cada ' + n + ' pares, ' +
        'más o menos cada ' + secs + ' s',
      specialNever: 'sin topos especiales',
      specialWorthLess: 'el especial vale menos que un topo común',
      pointsLine: (normal, special, bad) => '+' + normal + ' común · +' + special +
        ' especial · −' + bad + ' cuadrado malo',
      badLine: (lo, hi, n) => 'cuadrado malo: cada ' + lo + '–' + hi + ' s, ' +
        'más o menos ' + n + ' por ronda',
      badOff: 'el cuadrado malo está apagado, así que nada de esto se usa',
    },

    // The Equipos / Fondo / Cuadrado malo sections.
    teamRow: n => 'Equipo ' + n,
    teamName: 'Nombre',
    teamColor: 'Color',
    restore: 'Restaurar',
    badHelp: n => 'Solo aparece en el modo Separado. Si alguien lo toca, el equipo ' +
      'dueño de esa mitad pierde ' + n + ' ' + (Math.abs(n) === 1 ? 'punto' : 'puntos') +
      '. Desaparece al tocarlo. Sin imagen lleva una cruz; con imagen se ve solo la imagen.',
    badSharedWarn: 'El modo elegido es Compartido: el cuadrado malo no va a aparecer.',

    /**
     * The Textos section: one heading per group and one label per editable
     * field, keyed by SettingsStore.TEXT_FIELDS[].group / .key.
     *
     * Keyed rather than carried inside TEXT_FIELDS so the schema file holds the
     * schema (which fields exist, how long each may be) and this one holds the
     * words, exactly as STRINGS.teams and CONFIG.teams already divide.
     */
    texts: {
      help: 'Lo que dice el juego. Si dejás un campo vacío se usa el texto ' +
            'original, que es el que aparece en gris.',
      restore: 'Restaurar todos los textos',
      countedHelp: 'Singular y plural: el juego elige según el número.',
      groups: {
        attract: 'Pantalla de inicio',
        countdown: 'Cuenta regresiva',
        result: 'Fin de la ronda',
        notices: 'Avisos',
      },
      fields: {
        title: 'Título',
        eyebrow: 'Línea sobre el título',
        headlineTop: 'Titular, primera línea',
        headlineBottom: 'Titular, segunda línea',
        secondOne: 'Segundo',
        secondMany: 'Segundos',
        teamOne: 'Equipo',
        teamMany: 'Equipos',
        pillTraps: 'Aviso de trampas',
        prompt: 'Botón de inicio',
        captionTeam: 'Palabra sobre el nombre del equipo',
        ready: 'Antes del número',
        go: 'Palabra de arranque',
        timeUp: 'Cartel de fin',
        winnerPill: 'Chapa del ganador',
        winnerTie: 'Chapa de empate',
        winnerPoints: 'Palabra bajo el puntaje',
        winnerAgain: 'Botón para volver a jugar',
        hitOne: 'Acierto',
        hitMany: 'Aciertos',
        specialOne: 'Especial',
        specialMany: 'Especiales',
        badOne: 'Cuadrado malo (uno)',
        badMany: 'Cuadrados malos (varios)',
        against: 'Puntos en contra',
        noticeNoLogo: 'Sin logo configurado',
        noticeNoStorage: 'Sin almacenamiento',
      },
    },

    // What the three image pickers say. One set, because they are one piece of
    // code (AssetSlot in dashboard.js).
    asset: {
      notImage: 'El archivo no es una imagen.',
      tooLarge: size => 'Es demasiado grande (' + size + '). Tiene que pesar menos de 16 MB.',
      storeFailed: 'No se pudo guardar la imagen: IndexedDB no está disponible en ' +
        'este navegador o modo, así que el juego usaría su alternativa.',
      stored: 'Guardada. Apretá Guardar para que el juego la use.',
      removed: 'Quitada. Apretá Guardar para que el juego lo note.',
      unreadable: 'guardada, pero no se pudo leer la imagen',
      file: 'archivo',
      type: 'tipo',
      bytes: 'peso',
      pixels: 'píxeles',
      vector: 'vectorial (sin medida propia)',
      emptyLogo: 'sin logo',
      emptyImage: 'sin imagen',
      logoNone: 'El juego dibuja una marca «LOGO» hasta que cargues uno.',
      backgroundNone: 'Sin imagen: se ve solo el color de fondo.',
      badNone: 'Sin imagen: el cuadrado es oscuro, con borde del color elegido y una cruz.',
    },
  },
};

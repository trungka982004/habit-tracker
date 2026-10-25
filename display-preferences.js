/*
 * Device-level display preferences for Habitual.
 * Loaded as a classic script in <head> so accent, density, text size, motion and
 * component visibility are applied before first paint (no flash of default styles).
 * These preferences stay on this device and are intentionally NOT synced, because the
 * sync API and backup validator only accept theme / startPage / reminderPreferences.
 */
(function () {
  'use strict';
  var KEY = 'habitual-display-v1';
  var ACCENTS = ['sage', 'ocean', 'plum', 'clay', 'gold'];
  var DENSITIES = ['comfortable', 'compact'];
  var TEXT_SCALES = ['small', 'default', 'large'];
  var COMPONENTS = ['stats', 'habitStreak', 'quote', 'goal', 'footer', 'proCard', 'topDate', 'syncStatus'];

  function defaults() {
    var components = {};
    COMPONENTS.forEach(function (key) { components[key] = true; });
    return { followSystem: false, accent: 'sage', density: 'comfortable', textScale: 'default', reduceMotion: false, components: components };
  }

  function sanitize(value) {
    var base = defaults();
    var input = value && typeof value === 'object' ? value : {};
    var components = input.components && typeof input.components === 'object' ? input.components : {};
    return {
      followSystem: input.followSystem === true,
      accent: ACCENTS.indexOf(input.accent) >= 0 ? input.accent : base.accent,
      density: DENSITIES.indexOf(input.density) >= 0 ? input.density : base.density,
      textScale: TEXT_SCALES.indexOf(input.textScale) >= 0 ? input.textScale : base.textScale,
      reduceMotion: input.reduceMotion === true,
      components: COMPONENTS.reduce(function (result, key) {
        result[key] = components[key] !== false;
        return result;
      }, {})
    };
  }

  function read() {
    try { return sanitize(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (error) { return defaults(); }
  }

  var current = read();

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function apply() {
    var root = document.documentElement;
    root.dataset.accent = current.accent;
    root.dataset.density = current.density;
    root.dataset.textScale = current.textScale;
    root.dataset.motion = current.reduceMotion ? 'reduced' : 'auto';
    COMPONENTS.forEach(function (key) { root.classList.toggle('hide-' + key, !current.components[key]); });
  }

  function emit() {
    window.dispatchEvent(new CustomEvent('habitual-display-change', { detail: clone(current) }));
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(current)); } catch (error) { /* storage full or blocked: keep in memory */ }
  }

  function set(patch) {
    var next = patch && typeof patch === 'object' ? patch : {};
    var merged = Object.assign({}, current, next, { components: Object.assign({}, current.components, next.components || {}) });
    current = sanitize(merged);
    save();
    apply();
    emit();
    return clone(current);
  }

  function reset(scope) {
    var base = defaults();
    if (scope === 'components') current = sanitize(Object.assign({}, current, { components: base.components }));
    else if (scope === 'appearance') current = sanitize(Object.assign({}, base, { components: current.components }));
    else current = base;
    save();
    apply();
    emit();
    return clone(current);
  }

  window.addEventListener('storage', function (event) {
    if (event.key !== KEY) return;
    current = read();
    apply();
    emit();
  });

  apply();
  window.HabitualDisplay = {
    get: function () { return clone(current); },
    set: set,
    reset: reset,
    defaults: defaults,
    options: { accents: ACCENTS.slice(), densities: DENSITIES.slice(), textScales: TEXT_SCALES.slice(), components: COMPONENTS.slice() }
  };
})();

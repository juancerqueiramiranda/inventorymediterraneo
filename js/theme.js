// Tema claro/escuro. Carrega antes da página aparecer (sem "flash" branco).
// Preferência guardada neste aparelho: 'auto' (segue o tema do celular/computador), 'claro' ou 'escuro'.
(function () {
  var KEY = 'inv_tema';
  var memory = null; // usado se o navegador não deixar guardar
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function pref() {
    if (memory) return memory;
    try {
      var value = localStorage.getItem(KEY);
      return value === 'claro' || value === 'escuro' ? value : 'auto';
    } catch (e) {
      return 'auto';
    }
  }

  function apply() {
    var p = pref();
    var dark = p === 'escuro' || (p === 'auto' && !!mq && mq.matches);
    var root = document.documentElement;
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-theme-pref', p);
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', dark ? 'dark' : 'light');
  }

  apply();
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', apply);
    else if (mq.addListener) mq.addListener(apply); // Safari antigo
  }

  // Animações: 'auto' segue o aparelho (no Windows, "Efeitos de animação"; no celular, "Reduzir movimento"),
  // 'sempre' liga mesmo com o aparelho pedindo menos movimento, 'nunca' desliga tudo.
  var MOTION_KEY = 'inv_animacao';
  var motionMemory = null;
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function motionPref() {
    if (motionMemory) return motionMemory;
    try {
      var value = localStorage.getItem(MOTION_KEY);
      return value === 'sempre' || value === 'nunca' ? value : 'auto';
    } catch (e) {
      return 'auto';
    }
  }

  function applyMotion() {
    var p = motionPref();
    var root = document.documentElement;
    root.setAttribute('data-motion', p === 'sempre' ? 'on' : p === 'nunca' ? 'off' : 'auto');
    root.setAttribute('data-motion-pref', p);
  }

  applyMotion();

  window.inventarioAnimacao = {
    get: motionPref,
    // o aparelho está pedindo menos movimento?
    systemReduces: function () { return !!reduceMq && reduceMq.matches; },
    // as animações estão valendo agora?
    on: function () {
      var p = motionPref();
      return p === 'sempre' || (p === 'auto' && !(reduceMq && reduceMq.matches));
    },
    set: function (value) {
      motionMemory = null;
      try {
        if (value === 'sempre' || value === 'nunca') localStorage.setItem(MOTION_KEY, value);
        else localStorage.removeItem(MOTION_KEY);
      } catch (e) { motionMemory = value; }
      applyMotion();
    }
  };

  window.inventarioTema = {
    get: pref,
    set: function (value) {
      memory = null;
      try {
        if (value === 'claro' || value === 'escuro') localStorage.setItem(KEY, value);
        else localStorage.removeItem(KEY);
      } catch (e) { memory = value; /* sem armazenamento: vale só até fechar */ }
      apply();
    }
  };
})();

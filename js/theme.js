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

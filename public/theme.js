/*
 * Applied before first paint, synchronously.
 *
 * The theme class used to be set by a React effect, so a dark-mode user got a
 * white flash on every cold load — measured ~115ms mean, 158ms worst. The
 * standard fix is an inline <head> script, but this app's CSP is
 * script-src 'self', which would block it (the same trap recover.js dodged).
 * So it is a tiny external script, loaded WITHOUT defer so it render-blocks —
 * which is the point: paint must not happen before the class is right.
 * The React effect stays and remains the owner of later changes; this only
 * decides the first frame.
 */
(function () {
  try {
    var stored = JSON.parse(localStorage.getItem('ftb.prefs.v1') || '{}').theme;
    var dark = stored === 'dark' ||
      ((stored === 'system' || !stored) &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0F0E17' : '#FAF6EF');
  } catch (e) { /* default light — never block boot on a theme */ }
})();

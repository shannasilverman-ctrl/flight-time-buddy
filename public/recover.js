/*
 * Last-resort boot check.
 *
 * On 27 July production served a blank app: an edge cache held index.html under
 * a hashed JavaScript URL, so the module never parsed and React never mounted.
 * Visitors saw the prerendered SEO text and nothing else, with no way to
 * recover except knowing to clear a cache they cannot see.
 *
 * The proper fix belongs at the CDN — /assets/* must 404 rather than fall
 * through to the SPA shell — and Cloudflare Pages does not honour a 404 status
 * in _redirects (verified: a novel missing asset still returns 200 text/html on
 * a cache MISS). Until that is fixed at the account level, this makes the
 * failure survivable from the client.
 *
 * main.tsx stamps <html data-build> as its first act. If that attribute is
 * still missing several seconds after load, the bundle did not execute.
 *
 * Deliberately a separate file, not inline: the CSP is script-src 'self', so an
 * inline recovery script would itself be blocked — the recovery failing exactly
 * when it is needed. It is also unhashed and served with max-age=0, so it
 * cannot be poisoned the way a hashed asset can.
 */
(function () {
  var GRACE_MS = 6000;
  var FLAG = 'ftb:recovered';

  function booted() {
    return !!document.documentElement.getAttribute('data-build');
  }

  function recover() {
    if (booted()) return;

    /*
     * Once only. A reload loop on a genuinely broken build would be worse than
     * the blank page — it would burn battery and data on someone standing in an
     * airport, and hide the failure from us entirely.
     */
    var already;
    try {
      already = sessionStorage.getItem(FLAG);
    } catch (e) {
      already = null;
    }

    if (already) {
      var note = document.createElement('p');
      note.setAttribute('role', 'alert');
      note.style.cssText =
        'margin:1rem;padding:1rem;border-radius:.75rem;background:#fee;color:#611;' +
        'font:16px/1.5 ui-sans-serif,system-ui,sans-serif';
      note.textContent =
        'This page could not load properly, and reloading did not fix it. ' +
        'Please try again in a few minutes — your saved trips are safe on this device.';
      document.body.insertBefore(note, document.body.firstChild);
      return;
    }

    try {
      sessionStorage.setItem(FLAG, '1');
    } catch (e) {
      /* private mode — proceed anyway, the guard just cannot persist */
    }

    // Clear everything that could be serving the stale or corrupt response,
    // then reload past any cache that survived it.
    var jobs = [];
    if (window.caches && caches.keys) {
      jobs.push(
        caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (k) { return caches.delete(k); }));
        }),
      );
    }
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      jobs.push(
        navigator.serviceWorker.getRegistrations().then(function (rs) {
          return Promise.all(rs.map(function (r) { return r.unregister(); }));
        }),
      );
    }

    Promise.all(jobs)
      .catch(function () { /* recovery must proceed even if cleanup fails */ })
      .then(function () {
        var u = new URL(window.location.href);
        u.searchParams.set('_r', String(Date.now()));
        window.location.replace(u.toString());
      });
  }

  // Clear the flag on a healthy load so a later failure can still self-heal.
  function markHealthy() {
    if (!booted()) return;
    try {
      sessionStorage.removeItem(FLAG);
    } catch (e) { /* ignore */ }
  }

  setTimeout(markHealthy, 1500);
  setTimeout(recover, GRACE_MS);
})();

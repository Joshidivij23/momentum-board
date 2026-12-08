/**
 * Public build only (GitHub Pages): registers the offline service worker (sw.js, written at build time by the
 * plugin in vite.config.js) and reports when a new version is waiting.
 *
 * Update flow: the browser checks sw.js on page loads; we also check when the app comes back to the front
 * (a home-screen app may stay open for days). A new version installs in the background and waits; the app
 * shows "A new version is ready · Reload". Reload tells it to take over, then the page reloads once.
 * If you ignore it, the new version starts the next time the app is fully closed and opened.
 */
export function registerServiceWorker(onUpdateReady) {
  if (!('serviceWorker' in navigator)) return; // e.g. plain http on the LAN: the app still works, just not offline
  const base = import.meta.env.BASE_URL;
  let reloading = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  navigator.serviceWorker
    .register(`${base}sw.js`, { scope: base })
    .then((reg) => {
      const offer = (worker) => onUpdateReady(() => worker.postMessage('SKIP_WAITING'));
      // A version that finished installing earlier and is still waiting.
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          // "installed" with a controller = an update (the very first install needs no reload).
          if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
        });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    })
    .catch(() => {
      /* not registered (private mode, blocked): the app still works online */
    });
}

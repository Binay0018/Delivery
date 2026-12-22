/**
 * Service worker lifecycle helper.
 *
 * Production builds register the offline shell worker. Development builds must
 * never register a service worker and must actively remove any old worker and
 * its caches so a stale deployment cannot keep serving an old bundle.
 */
export function setupServiceWorker({
  isProd = import.meta.env.PROD,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  cacheStorage = typeof caches !== 'undefined' ? caches : null,
} = {}) {
  if (!nav?.serviceWorker) return;

  if (isProd) {
    nav.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
        registration.onupdatefound = () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.onstatechange = () => {
            if (worker.state !== 'installed') return;
            if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
          };
        };
      })
      .catch((error) => {
        console.warn('[sw] registration failed', error);
      });
    return;
  }

  nav.serviceWorker
    .getRegistrations()
    .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
    .then((removed) => {
      const count = removed.filter(Boolean).length;
      if (count > 0) console.info(`[sw] unregistered ${count} stale service worker(s) in development`);
    })
    .catch((error) => {
      console.warn('[sw] could not unregister stale service workers', error);
    });

  if (cacheStorage?.keys) {
    cacheStorage
      .keys()
      .then((names) => Promise.all(names.map((name) => cacheStorage.delete(name))))
      .catch(() => {});
  }
}

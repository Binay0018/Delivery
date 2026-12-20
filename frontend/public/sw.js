const CACHE_NAME = 'bhejodost-static-v1';
const OFFLINE_URL = '/offline';

// Assets to cache during install (app shell + static resources only)
const STATIC_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/offline.html',
  // CSS and JS will be hashed by Vite, we'll catch them via pattern
];

self.addEventListener('install', (event) => {
  // Skip waiting immediately so the new SW becomes active right after install
  self.skipWaiting();

  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // Cache the online page and offline fallback
      cache.addAll(['/', '/offline.html']);

      // Cache HTML, CSS, JS, images, fonts from the same origin
      // We'll use a catch pattern in the fetch handler instead of pre-caching everything
    })
  );
});

self.addEventListener('activate', (event) => {
  // Claim all clients so the SW controls the page immediately
  clients.claim();

  // Clean up old caches
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME) {
            return caches.delete(name);
          }
        })
      );
    })
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Don't cache anything with Authorization header
  if (event.request.headers.get('Authorization')) {
    // Forward auth-protected requests to network without caching
    event.respondWith(fetch(event.request));
    return;
  }

  // Don't cache API requests (anything with /api/ or socket.io)
  if (url.pathname.startsWith('/api/') || url.pathname.includes('socket.io')) {
    event.respondWith(fetch(event.request));
    return;
  }

  // For navigation requests, serve offline fallback if network fails
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() => {
        return caches.match(OFFLINE_URL);
      })
    );
    return;
  }

  // For other requests (CSS, JS, images, fonts), try cache first, then network
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request);
    })
  );
});
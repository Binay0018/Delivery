import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const swSource = readFileSync(
  fileURLToPath(new URL('../../public/sw.js', import.meta.url)),
  'utf8',
);

function loadServiceWorker() {
  const listeners = {};
  const cacheMatch = vi.fn().mockResolvedValue(undefined);
  const cacheAddAll = vi.fn().mockResolvedValue(undefined);
  const cacheOpen = vi.fn().mockResolvedValue({ addAll: cacheAddAll });
  const caches = {
    open: cacheOpen,
    match: cacheMatch,
    keys: vi.fn().mockResolvedValue([]),
    delete: vi.fn().mockResolvedValue(true),
  };
  const clients = { claim: vi.fn() };
  const fetchMock = vi.fn(() => Promise.resolve(new Response('network', { status: 200 })));
  const self = {
    addEventListener: (type, handler) => {
      listeners[type] = handler;
    },
    skipWaiting: vi.fn(),
  };

  // Execute the real sw.js source with the browser globals mocked.
  const run = new Function('self', 'caches', 'clients', 'fetch', swSource);
  run(self, caches, clients, fetchMock);

  return { listeners, cacheMatch, cacheOpen, fetchMock };
}

function dispatchFetch(listeners, request) {
  const event = { request, respondWith: vi.fn() };
  listeners.fetch(event);
  return event;
}

describe('service worker fetch handler', () => {
  it('never caches /api/ requests', () => {
    const { listeners, cacheMatch, fetchMock } = loadServiceWorker();
    const event = dispatchFetch(
      listeners,
      new Request('http://localhost:5173/api/v1/orders'),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cacheMatch).not.toHaveBeenCalled();
    expect(event.respondWith).toHaveBeenCalledTimes(1);
  });

  it('never caches socket.io requests', () => {
    const { listeners, cacheMatch, fetchMock } = loadServiceWorker();
    const event = dispatchFetch(
      listeners,
      new Request('http://localhost:5173/socket.io/?EIO=4&transport=polling'),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cacheMatch).not.toHaveBeenCalled();
    expect(event.respondWith).toHaveBeenCalledTimes(1);
  });

  it('never caches requests carrying an Authorization header', () => {
    const { listeners, cacheMatch, fetchMock } = loadServiceWorker();
    const event = dispatchFetch(
      listeners,
      new Request('http://localhost:5173/private-page-data', {
        headers: { Authorization: 'Bearer test-token' },
      }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cacheMatch).not.toHaveBeenCalled();
    expect(event.respondWith).toHaveBeenCalledTimes(1);
  });

  it('serves static assets through the cache-first path', () => {
    const { listeners, cacheMatch } = loadServiceWorker();
    dispatchFetch(listeners, new Request('http://localhost:5173/assets/app-abc123.js'));

    expect(cacheMatch).toHaveBeenCalledTimes(1);
  });

  it('falls back to the offline page for failed navigations', async () => {
    const { listeners, cacheMatch, fetchMock } = loadServiceWorker();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    cacheMatch.mockResolvedValueOnce('offline-page');

    // Node's Request constructor rejects mode 'navigate', so shadow the getter.
    const navigationRequest = new Request('http://localhost:5173/orders');
    Object.defineProperty(navigationRequest, 'mode', { value: 'navigate' });
    const event = dispatchFetch(listeners, navigationRequest);

    await expect(event.respondWith.mock.calls[0][0]).resolves.toBe('offline-page');
    expect(cacheMatch).toHaveBeenCalledWith('/offline');
  });

  it('never writes to the cache from the fetch handler', () => {
    const { listeners, cacheOpen } = loadServiceWorker();
    dispatchFetch(listeners, new Request('http://localhost:5173/api/v1/orders'));
    dispatchFetch(listeners, new Request('http://localhost:5173/assets/app-abc123.js'));

    // Only the install handler opens the cache; the fetch handler never does.
    expect(cacheOpen).not.toHaveBeenCalled();
  });
});

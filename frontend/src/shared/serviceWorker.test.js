import { describe, expect, it, vi } from 'vitest';
import { setupServiceWorker } from './serviceWorker.js';

describe('service worker lifecycle', () => {
  it('registers the worker only in production builds', () => {
    const register = vi.fn().mockResolvedValue({ waiting: null });
    const getRegistrations = vi.fn().mockResolvedValue([]);
    const nav = { serviceWorker: { register, getRegistrations } };

    setupServiceWorker({ isProd: true, nav, cacheStorage: null });

    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith('/sw.js');
    expect(getRegistrations).not.toHaveBeenCalled();
  });

  it('unregisters stale workers and clears caches in development', async () => {
    const unregister = vi.fn().mockResolvedValue(true);
    const getRegistrations = vi.fn().mockResolvedValue([{ unregister }, { unregister }]);
    const deleteCache = vi.fn().mockResolvedValue(true);
    const keys = vi.fn().mockResolvedValue(['bhejodost-static-v1', 'old-cache']);
    const register = vi.fn();
    const nav = { serviceWorker: { register, getRegistrations } };

    setupServiceWorker({
      isProd: false,
      nav,
      cacheStorage: { keys, delete: deleteCache },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(register).not.toHaveBeenCalled();
    expect(getRegistrations).toHaveBeenCalledTimes(1);
    expect(unregister).toHaveBeenCalledTimes(2);
    expect(keys).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith('bhejodost-static-v1');
    expect(deleteCache).toHaveBeenCalledWith('old-cache');
  });

  it('is a safe no-op when service workers are unavailable', () => {
    expect(() =>
      setupServiceWorker({ isProd: true, nav: {}, cacheStorage: null }),
    ).not.toThrow();
  });
});

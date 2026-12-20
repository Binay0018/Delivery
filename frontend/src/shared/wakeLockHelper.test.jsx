/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWakeLock } from './wakeLockHelper.js';

describe('useWakeLock', () => {
  let originalWakeLock;

  beforeEach(() => {
    originalWakeLock = Object.getOwnPropertyDescriptor(navigator, 'wakeLock');
  });

  afterEach(() => {
    cleanup();
    if (originalWakeLock) {
      Object.defineProperty(navigator, 'wakeLock', originalWakeLock);
    } else {
      delete navigator.wakeLock;
    }
  });

  function installWakeLock() {
    const release = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ release });
    Object.defineProperty(navigator, 'wakeLock', {
      value: { request },
      configurable: true,
    });
    return { request, release };
  }

  it('reports unsupported and stays inactive when the Wake Lock API is missing', async () => {
    delete navigator.wakeLock;
    const { result } = renderHook(() => useWakeLock(true));
    await waitFor(() => expect(result.current.isSupported).toBe(false));
    expect(result.current.isActive).toBe(false);
  });

  it('acquires a screen wake lock while active and releases it when inactive', async () => {
    const { request, release } = installWakeLock();
    const { result, rerender } = renderHook(({ active }) => useWakeLock(active), {
      initialProps: { active: true },
    });

    await waitFor(() => expect(result.current.isActive).toBe(true));
    expect(request).toHaveBeenCalledWith('screen');

    rerender({ active: false });
    await waitFor(() => expect(result.current.isActive).toBe(false));
    expect(release).toHaveBeenCalled();
  });

  it('re-acquires the wake lock on visibilitychange while active', async () => {
    const { request } = installWakeLock();
    renderHook(() => useWakeLock(true));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));

    await act(async () => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  });

  it('does not request a lock when inactive', async () => {
    const { request } = installWakeLock();
    renderHook(() => useWakeLock(false));
    await act(async () => {});
    expect(request).not.toHaveBeenCalled();
  });
});

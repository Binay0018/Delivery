import { useEffect, useRef, useState } from 'react';

/**
 * Keeps the screen awake while `active` is true (for example during an
 * active delivery in the assigned / picked_up / in_transit states).
 *
 * - Requests a screen wake lock when `active` becomes true.
 * - Releases it when `active` becomes false or the component unmounts.
 * - Re-acquires it on `visibilitychange` (browsers drop the lock when the
 *   tab is hidden).
 * - Silently degrades on browsers without the Wake Lock API.
 */
export function useWakeLock(active = false) {
  const [isSupported, setIsSupported] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const lockRef = useRef(null);

  useEffect(() => {
    setIsSupported(typeof navigator !== 'undefined' && !!navigator.wakeLock);
  }, []);

  useEffect(() => {
    if (!active || !isSupported) return undefined;

    let cancelled = false;

    const acquire = async () => {
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled) {
          await lock.release().catch(() => {});
          return;
        }
        lockRef.current = lock;
        setIsActive(true);
      } catch {
        // Not fatal: the delivery flow continues without the screen lock.
        if (!cancelled) setIsActive(false);
      }
    };

    acquire();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      const lock = lockRef.current;
      lockRef.current = null;
      setIsActive(false);
      if (lock && typeof lock.release === 'function') {
        lock.release().catch(() => {});
      }
    };
  }, [active, isSupported]);

  return { isSupported, isActive };
}

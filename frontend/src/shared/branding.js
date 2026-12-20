// Single source for the frontend's working product name fallback.
// Override at build/start time with VITE_APP_NAME.
export const DEFAULT_APP_NAME = 'BhejoDost';

export function resolveAppName(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || DEFAULT_APP_NAME;
}

import { resolveAppName } from './branding.js';

function trimTrailingSlash(value) {
  return String(value || '').replace(/\/+$/, '');
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * In development, if the user opens the app via a LAN IP printed by Vite
 * (for example http://192.168.0.100:5173) while VITE_API_URL still points at
 * localhost, rewrite the API/socket host to match the page hostname so CORS
 * and SameSite=Lax refresh cookies stay on the same host.
 */
function resolveDevUrl(rawUrl) {
  const trimmed = trimTrailingSlash(rawUrl);
  if (!import.meta.env.DEV || typeof window === 'undefined') return trimmed;
  try {
    const pageHost = window.location.hostname;
    if (!pageHost || LOOPBACK_HOSTS.has(pageHost)) return trimmed;
    const parsed = new URL(trimmed);
    if (!LOOPBACK_HOSTS.has(parsed.hostname)) return trimmed;
    parsed.hostname = pageHost;
    return trimTrailingSlash(parsed.toString());
  } catch {
    return trimmed;
  }
}

export const APP_NAME = resolveAppName(import.meta.env.VITE_APP_NAME);

export const API_URL = resolveDevUrl(
  import.meta.env.VITE_API_URL || 'http://localhost:4000',
);

export const SOCKET_URL = resolveDevUrl(
  import.meta.env.VITE_SOCKET_URL || API_URL,
);

export const OTHER_APP_URL = import.meta.env.VITE_OTHER_APP_URL || '';

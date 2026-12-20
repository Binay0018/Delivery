import { resolveAppName } from './branding.js';

function trimTrailingSlash(value) {
  return String(value || '').replace(/\/+$/, '');
}

export const APP_NAME = resolveAppName(import.meta.env.VITE_APP_NAME);

export const API_URL = trimTrailingSlash(
  import.meta.env.VITE_API_URL || 'http://localhost:4000',
);

export const SOCKET_URL = trimTrailingSlash(
  import.meta.env.VITE_SOCKET_URL || API_URL,
);

export const OTHER_APP_URL = import.meta.env.VITE_OTHER_APP_URL || '';

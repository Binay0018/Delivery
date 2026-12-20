import { env } from './env.js';

/**
 * Backend branding. The product name lives in APP_NAME (backend/.env or the
 * deployment environment); use this object instead of hard-coding a name in
 * logs, emails, notifications, or seed defaults.
 */
export const branding = Object.freeze({
  appName: env.APP_NAME,
  adminDefaultName: `${env.APP_NAME} Admin`,
});

export const APP_NAME = branding.appName;

import { loadEnv } from 'vite';
import { resolveAppName } from './src/shared/branding.js';

/**
 * Injects the product name from VITE_APP_NAME into index.html at dev/build
 * time, so titles and meta descriptions never hard-code a brand name.
 */
export function brandingPlugin({ mode, rootDir }) {
  const fileEnv = loadEnv(mode, rootDir, 'VITE_');
  const appName = resolveAppName(process.env.VITE_APP_NAME || fileEnv.VITE_APP_NAME);

  return {
    name: 'app-branding',
    transformIndexHtml(html) {
      return html.replaceAll('%APP_NAME%', appName);
    },
  };
}

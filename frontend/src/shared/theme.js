import { APP_NAME } from './config.js';

function logoTextFor(name) {
  const compact = String(name).replace(/[^A-Za-z0-9]/g, '');
  return (compact.slice(0, 2) || 'AP').toUpperCase();
}

function cssVariableName(key) {
  return `--${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/**
 * Frontend theme: product display name, logo mark and the full UI palette.
 * Components use `THEME` / `APP_NAME` instead of hard-coding brand values.
 */
export const THEME = Object.freeze({
  appName: APP_NAME,
  logoText: logoTextFor(APP_NAME),
  colors: Object.freeze({
    bg: '#f2f6fa',
    card: '#ffffff',
    text: '#122033',
    textStrong: '#334155',
    muted: '#64748b',
    border: '#dbe4ee',
    brand: '#0f2a43',
    brandSoft: '#e8eef5',
    accent: '#0b7a75',
    accentBright: '#0e8a83',
    accentStrong: '#075e5a',
    accentSoft: '#e4f3f1',
    accentGlow: 'rgba(11, 122, 117, 0.11)',
    accentShadow: 'rgba(11, 122, 117, 0.25)',
    accentFocus: 'rgba(11, 122, 117, 0.15)',
    accentBorder: 'rgba(11, 122, 117, 0.25)',
    brandGlow: 'rgba(15, 42, 67, 0.08)',
    danger: '#b42318',
    dangerSoft: '#fee4e2',
    dangerBorder: 'rgba(180, 35, 24, 0.25)',
    dangerStrongBorder: 'rgba(180, 35, 24, 0.35)',
    warning: '#b54708',
    warningSoft: '#fef0c7',
    success: '#067647',
    successSoft: '#dcfae6',
  }),
});

/**
 * Apply the theme palette as CSS custom properties on :root. Called once in
 * each app entry point before React renders.
 */
export function applyTheme(root = typeof document !== 'undefined' ? document.documentElement : null) {
  if (!root?.style) return;
  for (const [key, value] of Object.entries(THEME.colors)) {
    root.style.setProperty(cssVariableName(key), value);
  }
}

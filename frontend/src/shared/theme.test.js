import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { brandingPlugin } from '../../vite.branding.js';
import { DEFAULT_APP_NAME, resolveAppName } from './branding.js';
import { THEME, applyTheme } from './theme.js';

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('frontend branding and theme', () => {
  it('falls back to BhejoDost when VITE_APP_NAME is absent or blank', () => {
    expect(DEFAULT_APP_NAME).toBe('BhejoDost');
    expect(resolveAppName(undefined)).toBe('BhejoDost');
    expect(resolveAppName('   ')).toBe('BhejoDost');
    expect(resolveAppName(' Acme ')).toBe('Acme');
  });

  it('derives the logo mark and exposes the palette in one theme file', () => {
    const compact = THEME.appName.replace(/[^A-Za-z0-9]/g, '');
    const expectedLogo = (compact.slice(0, 2) || 'AP').toUpperCase();

    expect(THEME.logoText).toBe(expectedLogo);
    expect(THEME.colors.brand).toMatch(/^#/);
    expect(THEME.colors.accent).toMatch(/^#/);
  });

  it('applies theme colors as CSS custom properties', () => {
    const setProperty = vi.fn();
    applyTheme({ style: { setProperty } });

    expect(setProperty).toHaveBeenCalledWith('--brand', THEME.colors.brand);
    expect(setProperty).toHaveBeenCalledWith('--accent', THEME.colors.accent);
    expect(setProperty).toHaveBeenCalledWith('--accent-strong', THEME.colors.accentStrong);
    expect(setProperty).toHaveBeenCalledWith('--accent-glow', THEME.colors.accentGlow);
    expect(setProperty).toHaveBeenCalledWith('--bg', THEME.colors.bg);
  });

  it('injects the configured app name into index.html placeholders', () => {
    const expected = resolveAppName(process.env.VITE_APP_NAME);
    const plugin = brandingPlugin({ mode: 'test', rootDir: frontendRoot });
    const html = plugin.transformIndexHtml('<title>%APP_NAME% · Customer</title>');

    expect(html).toBe(`<title>${expected} · Customer</title>`);
  });
});

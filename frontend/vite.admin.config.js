import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const frontendRoot = __dirname;
const sharedDir = resolve(frontendRoot, 'src/shared');
const appDir = resolve(frontendRoot, 'admin/src');

export default defineConfig({
  envDir: frontendRoot,
  root: resolve(frontendRoot, 'admin'),
  cacheDir: resolve(frontendRoot, 'node_modules/.vite/admin'),
  plugins: [react()],
  resolve: { alias: { '@shared': sharedDir, '@app': appDir } },
  server: { port: 5175, host: true, strictPort: true, fs: { allow: [frontendRoot] } },
  preview: { port: 4175, host: true, strictPort: true },
  build: { outDir: resolve(frontendRoot, 'dist/admin'), emptyOutDir: true },
});
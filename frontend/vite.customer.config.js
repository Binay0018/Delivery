import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { brandingPlugin } from './vite.branding.js';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => ({
  envDir: rootDir,
  root: path.resolve(rootDir, 'customer'),
  cacheDir: path.resolve(rootDir, 'node_modules/.vite/customer'),
  plugins: [react(), brandingPlugin({ mode, rootDir })],
  resolve: {
    alias: {
      '@shared': path.resolve(rootDir, 'src/shared'),
    },
  },
  server: {
    port: 5173,
    host: true,
    strictPort: true,
    fs: {
      allow: [rootDir],
    },
  },
  preview: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: path.resolve(rootDir, 'dist/customer'),
    emptyOutDir: true,
  },
}));

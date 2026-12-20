/**
 * Global teardown for Playwright E2E tests.
 * Kills the backend API server started by global-setup.
 */
import path from 'path';

export default async function globalTeardown() {
  const backendDir = path.resolve(__dirname, '..', 'backend');

  if (global.__BACKEND_PROCESS) {
    console.log('Stopping backend API server...');
    global.__BACKEND_PROCESS.kill();
    delete global.__BACKEND_PROCESS;
    console.log('Backend API server stopped.');
  }
}
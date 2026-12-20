/**
 * Global setup for Playwright E2E tests.
 * Starts the backend API server with mock providers and seeds demo data.
 */
import { spawn } from 'child_process';
import { execSync } from 'child_process';
import path from 'path';

export default async function globalSetup() {
  const backendDir = path.resolve(__dirname, '..', 'backend');
  const frontendDir = path.resolve(__dirname, '..', 'frontend');

  // Start the backend API server in the background
  console.log('Starting backend API server...');
  const backendProcess = spawn('node', ['--experimental-vm-modules', './src/server.js'], {
    cwd: backendDir,
    stdio: 'pipe',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DB_CONNECTION: 'mongodb://localhost:27017/bhejodost_test',
      JWT_SECRET: 'test-secret-key',
      REFRESH_COOKIE_NAME: 'refresh',
      VITE_APP_NAME: 'BhejoDost',
    },
  });

  // Wait for the backend to be ready
  let retries = 0;
  while (retries < 30) {
    try {
      execSync('curl -s http://localhost:5000/api/v1/auth/me', { stdio: 'pipe' });
      break; // Server is up
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
      retries++;
    }
  }

  if (retries >= 30) {
    console.error('Backend server failed to start within 30 seconds');
    process.exit(1);
  }

  console.log('Backend API server is ready.');

  // Seed demo data
  console.log('Seeding demo data...');
  try {
    execSync('node scripts/seedDemo.js', {
      cwd: backendDir,
      stdio: 'pipe',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DB_CONNECTION: 'mongodb://localhost:27017/bhejodost_test',
      },
    });
  } catch (err) {
    console.error('Failed to seed demo data:', err.message);
  }

  // Store the backend process PID so it can be killed after tests
  global.__BACKEND_PROCESS = backendProcess;

  console.log('Global setup complete.');
}
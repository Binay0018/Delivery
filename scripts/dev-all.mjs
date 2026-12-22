#!/usr/bin/env node
/**
 * Starts the whole BhejoDost stack for local development with prefixed output:
 *   - backend API (port 5002)
 *   - driver simulator for the seeded demo drivers
 *   - customer (5173), driver (5174) and admin (5175) Vite apps
 *
 * Usage:
 *   npm run dev:all
 *   npm run dev:all -- --seed              (runs backend seed:demo first)
 *   npm run dev:all -- --seed --auto-accept (forwards simulator flags)
 *
 * Optional simulator flags after `--` are forwarded to
 * `npm run simulate:drivers -- ...`:
 *   --auto-accept, --auto-assign, --once, --ticks=N, --interval-ms=N,
 *   --speed-kph=N, --help
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawArgs = process.argv.slice(2);
const separatorIndex = rawArgs.indexOf('--');
const cliArgs = separatorIndex >= 0 ? rawArgs.slice(separatorIndex + 1) : rawArgs;
const shouldSeed = cliArgs.includes('--seed');

function parseSimulatorArgs(args) {
  const forwarded = [];
  for (const arg of args) {
    if (arg === '--seed') continue;
    if (arg === '--auto-assign' || arg === '--auto-accept' || arg === '--once') {
      forwarded.push(arg);
    } else if (arg === '--help' || arg === '-h') {
      forwarded.push('--help');
    } else if (/^--(ticks|interval-ms|speed-kph)=\d+(\.\d+)?$/.test(arg)) {
      forwarded.push(arg);
    } else {
      console.warn(`[dev-all] ignoring unknown option: ${arg}`);
    }
  }
  return [...new Set(forwarded)];
}

const simulatorArgs = parseSimulatorArgs(cliArgs);
const API_URL = process.env.SIMULATE_API_URL || 'http://localhost:5002';
const HEALTH_URL = `${API_URL}/api/v1/health`;
const isWindows = process.platform === 'win32';
const npmCmd = isWindows ? 'npm.cmd' : 'npm';

const COLORS = {
  backend: '\x1b[36m',
  simulator: '\x1b[35m',
  customer: '\x1b[32m',
  driver: '\x1b[33m',
  admin: '\x1b[34m',
};
const RESET = '\x1b[0m';

function prefixStream(name, stream, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`${COLORS[name] ?? ''}[${name}]${RESET} ${line}\n`);
    }
  });
}

const children = [];

function startService({ name, cwd, command, env = {} }) {
  const child = spawn(command, {
    cwd: path.join(root, cwd),
    shell: true,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  prefixStream(name, child.stdout, process.stdout);
  prefixStream(name, child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[dev-all] ${name} exited with code ${code}`);
    }
  });
  children.push(child);
  console.log(`[dev-all] started ${name} (pid ${child.pid})`);
  return child;
}

function stopAll() {
  for (const child of children) {
    if (!child.pid || child.exitCode !== null) continue;
    if (isWindows) {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  }
}

async function waitForHealth(timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(HEALTH_URL);
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

process.on('SIGINT', () => {
  console.log('\n[dev-all] stopping everything...');
  stopAll();
  process.exit(0);
});
process.on('SIGTERM', () => {
  stopAll();
  process.exit(0);
});

if (shouldSeed) {
  console.log('[dev-all] seeding demo data...');
  execFileSync(npmCmd, ['run', 'seed:demo'], {
    cwd: path.join(root, 'backend'),
    stdio: 'inherit',
    shell: true,
  });
}

startService({ name: 'backend', cwd: 'backend', command: 'npm run dev' });

console.log(`[dev-all] waiting for ${HEALTH_URL} ...`);
const healthy = await waitForHealth();
if (!healthy) {
  console.error('[dev-all] backend did not become healthy; check the [backend] output above.');
  stopAll();
  process.exit(1);
}
console.log('[dev-all] backend is healthy.');

const simulatorCommand = ['npm run simulate:drivers --', ...simulatorArgs].join(' ').trim();
console.log(
  `[dev-all] simulator mode: ${
    simulatorArgs.includes('--auto-accept') || simulatorArgs.includes('--auto-assign')
      ? `auto (${simulatorArgs.join(' ')})`
      : 'manual (default)'
  }`,
);
startService({
  name: 'simulator',
  cwd: 'backend',
  command: simulatorCommand,
  env: { SIMULATE_USE_SEED_DRIVERS: 'true', SIMULATE_API_URL: API_URL },
});
startService({ name: 'customer', cwd: 'frontend', command: 'npm run dev:customer' });
startService({ name: 'driver', cwd: 'frontend', command: 'npm run dev:driver' });
startService({ name: 'admin', cwd: 'frontend', command: 'npm run dev:admin' });

console.log('[dev-all] all services started. Press Ctrl+C to stop.');

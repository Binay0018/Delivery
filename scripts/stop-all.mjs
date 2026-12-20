#!/usr/bin/env node
/**
 * Frees the BhejoDost dev ports (5002, 5173, 5174, 5175) by killing whatever
 * is listening on them. Works on Windows (netstat + taskkill) and POSIX.
 */
import { execSync } from 'node:child_process';

const PORTS = [5002, 5173, 5174, 5175];

function listeners() {
  if (process.platform === 'win32') {
    const output = execSync('netstat -ano', { encoding: 'utf8' });
    const pids = new Set();
    for (const line of output.split(/\r?\n/)) {
      const match = line.match(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/i);
      if (match && PORTS.includes(Number(match[1]))) pids.add(Number(match[2]));
    }
    return [...pids];
  }
  const pids = new Set();
  for (const port of PORTS) {
    try {
      const output = execSync(`lsof -ti tcp:${port}`, { encoding: 'utf8' }).trim();
      for (const pid of output.split(/\s+/).filter(Boolean)) pids.add(Number(pid));
    } catch {
      // nothing listening
    }
  }
  return [...pids];
}

const pids = listeners();
if (pids.length === 0) {
  console.log(`[stop-all] nothing listening on ports ${PORTS.join(', ')}`);
} else {
  for (const pid of pids) {
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'inherit' });
      } else {
        process.kill(pid, 'SIGTERM');
      }
      console.log(`[stop-all] stopped pid ${pid}`);
    } catch {
      console.warn(`[stop-all] could not stop pid ${pid} (already gone?)`);
    }
  }
}

const remaining = listeners();
if (remaining.length > 0) {
  console.error(`[stop-all] ports still busy (pids: ${remaining.join(', ')})`);
  process.exit(1);
}
console.log(`[stop-all] ports ${PORTS.join(', ')} are free`);

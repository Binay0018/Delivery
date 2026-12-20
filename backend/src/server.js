import http from 'node:http';
import app from './app.js';
import { branding } from './config/branding.js';
import { connectDb, disconnectDb } from './config/db.js';
import { env } from './config/env.js';
import { disconnectRedis, initRedis } from './config/redis.js';
import { logActiveProviders } from './providers/index.js';
import { closeSocketServer, initSocketServer } from './realtime/socket.js';
import { startDispatchScheduler, stopDispatchScheduler } from './services/dispatch.service.js';
import { loadVehicleTypeOverrides } from './constants/pricingCatalog.js';

let server = null;
let io = null;
let isShuttingDown = false;

async function start() {
  const connection = await connectDb(env.MONGO_URI);
  console.log(`[db] Connected to MongoDB (database: ${connection.name})`);
  logActiveProviders();

  // Redis is optional. If it is configured, the shared client powers the
  // Socket.IO adapter, rate-limit counters, and the cache-aside layer.
  const redisClient = await initRedis();

  await loadVehicleTypeOverrides({ force: true });
  console.log('[pricing] Vehicle type overrides loaded');
  const vtRefresh = setInterval(() => { void loadVehicleTypeOverrides().catch((e) => console.error('[pricing] override refresh failed', e)); }, Math.max(5, Number(process.env.VEHICLE_TYPE_OVERRIDE_TTL_SECONDS || 30)) * 1000);
  vtRefresh.unref();

  server = http.createServer(app);
  io = await initSocketServer(server, { redisClient });

  startDispatchScheduler();

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.PORT, () => {
      server.off('error', reject);
      resolve();
    });
  });

  console.log(`[api] ${branding.appName} API listening on port ${env.PORT} (${env.NODE_ENV})`);
  console.log('[socket] Socket.IO ready at /socket.io');
}

async function shutdown(reason, exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`[api] Shutting down (${reason})...`);

  // Do not hang forever if a connection refuses to close.
  const forceExitTimer = setTimeout(() => {
    console.error('[api] Forced shutdown after timeout');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    if (io) {
      // io.close() disconnects sockets and closes the attached HTTP server.
      await closeSocketServer(io);
      stopDispatchScheduler();
      io = null;
      server = null;
    }

    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }

    await disconnectRedis();
    await disconnectDb();
    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  } catch (error) {
    console.error('[api] Error while shutting down:', error);
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('[api] Unhandled promise rejection:', reason);
  void shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  console.error('[api] Uncaught exception:', error);
  void shutdown('uncaughtException', 1);
});

start().catch((error) => {
  console.error('[api] Failed to start:', error);
  process.exit(1);
});

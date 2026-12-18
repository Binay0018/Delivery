import http from 'node:http';
import app from './app.js';
import { connectDb, disconnectDb } from './config/db.js';
import { env } from './config/env.js';

let server = null;
let isShuttingDown = false;

async function start() {
  const connection = await connectDb(env.MONGO_URI);
  console.log(`[db] Connected to MongoDB (database: ${connection.name})`);

  server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.PORT, () => {
      server.off('error', reject);
      resolve();
    });
  });

  console.log(`[api] LiveTrack API listening on port ${env.PORT} (${env.NODE_ENV})`);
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
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }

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

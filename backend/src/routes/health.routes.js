import { Router } from 'express';
import mongoose from 'mongoose';
import { getRedisStatus } from '../config/redis.js';

const router = Router();

const DB_STATES = Object.freeze({
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
});

router.get('/', (req, res) => {
  const dbState = DB_STATES[mongoose.connection.readyState] ?? 'unknown';
  const healthy = mongoose.connection.readyState === 1;

  return res.status(healthy ? 200 : 503).json({
    success: healthy,
    data: {
      status: healthy ? 'ok' : 'degraded',
      db: dbState,
      redis: getRedisStatus(),
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
});

export default router;

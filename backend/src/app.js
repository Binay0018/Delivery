import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import apiRoutes from './routes/index.js';
import { registerNotificationListeners } from './services/notification.service.js';
import { ApiError } from './utils/ApiError.js';

const app = express();

// Hide the "X-Powered-By: Express" header.
app.disable('x-powered-by');

// Behind a trusted reverse proxy, use X-Forwarded-For for req.ip so rate
// limiting keys on the real client address rather than the proxy's.
if (env.TRUST_PROXY) {
  app.set('trust proxy', 1);
}

// Secure HTTP response headers.
app.use(helmet());

// CORS: allow only configured frontend origins and allow cookies.
// In development the local Vite origins always work, even when CORS_ORIGINS
// is set in .env (add LAN IPs to CORS_ORIGINS and VITE_API_URL to match).
const DEV_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'http://127.0.0.1:5175',
];
const allowedOrigins = new Set([
  ...(env.NODE_ENV === 'production' ? [] : DEV_ORIGINS),
  ...env.CORS_ORIGINS,
]);

app.use(
  cors({
    origin(origin, callback) {
      // No Origin header: curl, Postman, server-to-server, health checks.
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(
        new ApiError(403, 'CORS_ORIGIN_DENIED', `Origin "${origin}" is not allowed by CORS`),
      );
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  }),
);

// Parse JSON bodies with a small size limit (auth payloads are tiny). Driver
// document uploads are base64 JSON and get a route-specific larger limit.
// Webhooks need raw body for signature verification.
const smallJsonParser = express.json({
  limit: '10kb',
  verify: (req, _res, buf) => {
    if (req.originalUrl.startsWith('/api/v1/webhooks/')) {
      req.rawBody = buf.toString('utf8');
    }
  },
});
const documentJsonParser = express.json({ limit: '4mb' });
app.use((req, res, next) => {
  if (req.path === '/api/v1/drivers/me/documents' && req.method === 'POST') {
    return documentJsonParser(req, res, next);
  }
  return smallJsonParser(req, res, next);
});

// Parse the refresh-token cookie into req.cookies.
app.use(cookieParser());

// All application routes are versioned under /api/v1.
app.use('/api/v1', apiRoutes);

// Unknown route -> 404 in the same error format.
app.use(notFoundHandler);

// Central error handler must be registered LAST.
app.use(errorHandler);

// Wire domain-event consumers (persisted notifications + socket fan-out).
registerNotificationListeners();

export default app;

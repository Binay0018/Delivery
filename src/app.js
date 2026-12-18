import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import apiRoutes from './routes/index.js';
import { ApiError } from './utils/ApiError.js';

const app = express();

// Hide the "X-Powered-By: Express" header.
app.disable('x-powered-by');

// Secure HTTP response headers.
app.use(helmet());

// CORS: allow only configured frontend origins and allow cookies.
app.use(
  cors({
    origin(origin, callback) {
      // No Origin header: curl, Postman, server-to-server, health checks.
      if (!origin || env.CORS_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(
        new ApiError(403, 'CORS_ORIGIN_DENIED', `Origin "${origin}" is not allowed by CORS`),
      );
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

// Parse JSON bodies with a small size limit (auth payloads are tiny).
app.use(express.json({ limit: '10kb' }));

// Parse the refresh-token cookie into req.cookies.
app.use(cookieParser());

// All application routes are versioned under /api/v1.
app.use('/api/v1', apiRoutes);

// Unknown route -> 404 in the same error format.
app.use(notFoundHandler);

// Central error handler must be registered LAST.
app.use(errorHandler);

export default app;

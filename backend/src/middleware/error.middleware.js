import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

function normalizeError(error) {
  if (error instanceof ApiError) {
    return {
      statusCode: error.statusCode,
      code: error.code,
      message: error.message,
      details: error.details,
    };
  }

  if (error?.name === 'ZodError' && Array.isArray(error.issues)) {
    return {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: error.issues.map((issue) => ({
        field: issue.path?.map(String).join('.') || 'request',
        message: issue.message,
      })),
    };
  }

  if (error?.name === 'ValidationError' && error.errors) {
    return {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Data validation failed',
      details: Object.values(error.errors).map((issue) => ({
        field: issue.path,
        message: issue.message,
      })),
    };
  }

  if (error?.name === 'CastError') {
    return {
      statusCode: 400,
      code: 'INVALID_IDENTIFIER',
      message: `Invalid value for "${error.path}"`,
    };
  }

  if (error?.code === 11000) {
    const fields = Object.keys(error.keyValue ?? error.keyPattern ?? {});
    const isEmail = fields.includes('email');

    return {
      statusCode: 409,
      code: isEmail ? 'EMAIL_ALREADY_EXISTS' : 'DUPLICATE_RESOURCE',
      message: isEmail
        ? 'An account with this email already exists'
        : 'A record with these values already exists',
      details: fields.length > 0 ? { fields } : undefined,
    };
  }

  if (error?.type === 'entity.parse.failed') {
    return {
      statusCode: 400,
      code: 'INVALID_JSON',
      message: 'Request body contains invalid JSON',
    };
  }

  if (error?.type === 'entity.too.large') {
    return {
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request body is too large',
    };
  }

  if (error?.name === 'TokenExpiredError') {
    return {
      statusCode: 401,
      code: 'ACCESS_TOKEN_EXPIRED',
      message: 'Access token has expired',
    };
  }

  if (error?.name === 'JsonWebTokenError') {
    return {
      statusCode: 401,
      code: 'INVALID_ACCESS_TOKEN',
      message: 'Access token is invalid',
    };
  }

  return {
    statusCode: 500,
    code: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected error occurred. Please try again later.',
    details: undefined,
  };
}

/**
 * Central error handler: every error in the app ends up here in ONE format.
 *
 * {
 *   "success": false,
 *   "error": { "code": "...", "message": "...", "details": [...]? }
 * }
 */
// eslint-disable-next-line no-unused-vars
export function errorHandler(error, _req, res, next) {
  // If the response already started, let Express close the connection.
  if (res.headersSent) {
    return next(error);
  }

  const normalized = normalizeError(error);

  if (normalized.statusCode >= 500) {
    // Log the real error server-side; never leak it to the client.
    console.error('[error]', error);
  }

  const payload = {
    success: false,
    error: {
      code: normalized.code,
      message: normalized.message,
    },
  };

  if (normalized.details !== undefined) {
    payload.error.details = normalized.details;
  }

  if (env.NODE_ENV === 'development' && normalized.statusCode >= 500 && error?.stack) {
    payload.error.stack = error.stack;
  }

  return res.status(normalized.statusCode).json(payload);
}

export function notFoundHandler(req, _res, next) {
  next(
    new ApiError(
      404,
      'ROUTE_NOT_FOUND',
      `Route ${req.method} ${req.originalUrl} not found`,
    ),
  );
}

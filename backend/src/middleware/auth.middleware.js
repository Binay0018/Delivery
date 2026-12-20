import { User } from '../models/user.model.js';
import { ApiError } from '../utils/ApiError.js';
import { verifyAccessToken } from '../services/token.service.js';

/**
 * Verifies the Bearer access token, then loads the current user from MongoDB.
 *
 * Loading the user on each request costs one DB read, but it means:
 * - deleted users lose access immediately;
 * - role changes take effect immediately instead of waiting for token expiry.
 */
export async function authenticate(req, _res, next) {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith('Bearer ')) {
    throw ApiError.unauthorized(
      'UNAUTHORIZED',
      'Authentication required: send a Bearer access token',
    );
  }

  const token = authorization.slice('Bearer '.length).trim();

  if (!token) {
    throw ApiError.unauthorized('UNAUTHORIZED', 'Authentication required: send a Bearer access token');
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (error) {
    if (error?.name === 'TokenExpiredError') {
      throw ApiError.unauthorized('ACCESS_TOKEN_EXPIRED', 'Access token has expired');
    }
    throw ApiError.unauthorized('INVALID_ACCESS_TOKEN', 'Access token is invalid');
  }

  if (payload.type !== 'access' || typeof payload.sub !== 'string') {
    throw ApiError.unauthorized('INVALID_ACCESS_TOKEN', 'Access token is invalid');
  }

  const user = await User.findById(payload.sub);

  if (!user) {
    throw ApiError.unauthorized(
      'INVALID_ACCESS_TOKEN',
      'The user belonging to this token no longer exists',
    );
  }

  req.user = user;
  req.auth = {
    userId: payload.sub,
    tokenId: payload.jti ?? null,
  };

  next();
}

/**
 * RBAC guard. Use AFTER authenticate:
 *   router.get('/users', authenticate, authorize(ROLES.ADMIN), handler)
 */
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      throw ApiError.unauthorized('UNAUTHORIZED', 'Authentication required');
    }

    if (!allowedRoles.includes(req.user.role)) {
      throw ApiError.forbidden(
        'FORBIDDEN',
        'You do not have permission to perform this action',
      );
    }

    next();
  };
}

import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { ROLES } from '../constants/roles.js';
import { DriverProfile } from '../models/driverProfile.model.js';
import { User } from '../models/user.model.js';
import { ApiError } from '../utils/ApiError.js';
import {
  issueRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
} from './token.service.js';

// A real bcrypt hash used to equalise timing when an email does not exist.
// This reduces (but does not eliminate) email enumeration through login timing.
const DUMMY_PASSWORD_HASH =
  '$2b$12$mii18SGpphMdShGBcGjHhOrf1MWO0hIZMHyj8ickMo9PUbrLIHEPm';

function buildAuthResult(user, refresh) {
  return {
    user,
    accessToken: signAccessToken(user),
    refreshToken: refresh.token,
    refreshTokenExpiresAt: refresh.expiresAt,
  };
}

export async function registerUser({ name, email, password, role = ROLES.CUSTOMER }) {
  const existing = await User.exists({ email });

  if (existing) {
    throw ApiError.conflict('EMAIL_ALREADY_EXISTS', 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);

  let user;
  try {
    user = await User.create({ name, email, passwordHash, role });
  } catch (error) {
    // Handles the race where two registrations with the same email arrive together:
    // the unique index on email rejects the second write.
    if (error?.code === 11000) {
      throw ApiError.conflict('EMAIL_ALREADY_EXISTS', 'An account with this email already exists');
    }
    throw error;
  }

  if (role === ROLES.DRIVER) {
    // Start every new driver in the pending-approval queue. Failures here must
    // not break signup; the driver endpoints lazily ensure the profile too.
    await DriverProfile.updateOne(
      { user: user._id },
      { $setOnInsert: { user: user._id, approvalStatus: 'pending' } },
      { upsert: true },
    ).catch((error) => {
      console.error('[drivers] Failed to create pending driver profile:', error);
    });
  }

  const refresh = await issueRefreshToken(user._id);

  return buildAuthResult(user, refresh);
}

export async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');

  if (!user) {
    // Do roughly the same work as a real bcrypt comparison.
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    throw ApiError.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);

  if (!passwordMatches) {
    throw ApiError.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
  }

  // Do not keep the hash on the in-memory object longer than necessary.
  user.passwordHash = undefined;

  const refresh = await issueRefreshToken(user._id);

  return buildAuthResult(user, refresh);
}

export async function refreshSession(rawRefreshToken) {
  const rotated = await rotateRefreshToken(rawRefreshToken);

  return buildAuthResult(rotated.user, {
    token: rotated.token,
    expiresAt: rotated.expiresAt,
  });
}

export async function logoutSession(rawRefreshToken) {
  await revokeRefreshToken(rawRefreshToken);
}

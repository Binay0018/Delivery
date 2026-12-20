import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { RefreshToken } from '../models/refreshToken.model.js';
import { User } from '../models/user.model.js';
import { ApiError } from '../utils/ApiError.js';

const REFRESH_TOKEN_BYTES = 48; // 384 bits of randomness, base64url-encoded
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Refresh tokens are random opaque strings, so a fast hash is enough.
 * (No need for bcrypt here: the token already has 384 bits of entropy.)
 */
export function hashRefreshToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      jwtid: crypto.randomUUID(),
    },
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  });
}

/**
 * Create a new refresh token in a token family.
 * A new login starts a new family; every rotation stays in the same family.
 * Returns the raw token ONCE; only its hash is stored in MongoDB.
 */
export async function issueRefreshToken(userId, familyId = crypto.randomUUID()) {
  const token = crypto.randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
  const tokenHash = hashRefreshToken(token);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * MS_PER_DAY);

  await RefreshToken.create({
    user: userId,
    tokenHash,
    familyId,
    expiresAt,
  });

  return { token, expiresAt, familyId };
}

/**
 * Rotate a refresh token atomically.
 *
 * The findOneAndUpdate both checks "active and not expired" and marks the token
 * revoked in ONE database operation. If two requests race with the same token,
 * only one of them can claim it.
 *
 * If an already-revoked token is presented again, we treat it as theft/replay
 * and revoke every active token in that login family.
 */
export async function rotateRefreshToken(rawToken) {
  const invalidTokenError = () =>
    ApiError.unauthorized(
      'INVALID_REFRESH_TOKEN',
      'Refresh token is invalid, expired, or has already been used',
    );

  if (!rawToken) {
    throw invalidTokenError();
  }

  const tokenHash = hashRefreshToken(rawToken);
  const now = new Date();

  const claimed = await RefreshToken.findOneAndUpdate(
    {
      tokenHash,
      revokedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { revokedAt: now } },
    { returnDocument: 'before' },
  );

  if (!claimed) {
    const reused = await RefreshToken.findOne({ tokenHash })
      .select('familyId')
      .lean();

    if (reused) {
      // Order matters: mark the family FIRST, then revoke active tokens.
      // A concurrent rotation that inserts a replacement token after the
      // revoke will still see this marker when it re-checks below.
      await RefreshToken.updateMany(
        { familyId: reused.familyId },
        { $set: { reuseDetectedAt: now } },
      );
      await RefreshToken.updateMany(
        { familyId: reused.familyId, revokedAt: null },
        { $set: { revokedAt: now } },
      );
    }

    throw invalidTokenError();
  }

  // Reload the user on every refresh so role changes and deleted accounts are honoured.
  const user = await User.findById(claimed.user);

  if (!user) {
    throw invalidTokenError();
  }

  const next = await issueRefreshToken(user._id, claimed.familyId);

  // Re-check after inserting the replacement. If a replayed copy of the old
  // token was detected while we were rotating, do not hand out a usable token.
  const familyWasCompromised = await RefreshToken.exists({
    familyId: claimed.familyId,
    reuseDetectedAt: { $ne: null },
  });

  if (familyWasCompromised) {
    await RefreshToken.updateOne(
      { tokenHash: next.tokenHash },
      { $set: { revokedAt: new Date() } },
    );
    throw invalidTokenError();
  }

  return {
    user,
    token: next.token,
    expiresAt: next.expiresAt,
  };
}

/**
 * Logout: revoke only this session's token. Idempotent by design.
 */
export async function revokeRefreshToken(rawToken) {
  if (!rawToken) return;

  await RefreshToken.updateOne(
    { tokenHash: hashRefreshToken(rawToken), revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
}

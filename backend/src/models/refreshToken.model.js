import mongoose from 'mongoose';

/**
 * One document per refresh token (one per login session).
 *
 * Security properties:
 * - Only the SHA-256 hash of the token is stored, never the raw token.
 * - Tokens are rotated on every refresh.
 * - "familyId" groups all tokens created from the same login. If an already-used
 *   token is replayed, the whole family is revoked.
 * - MongoDB's TTL monitor removes expired documents automatically.
 */
const refreshTokenSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    familyId: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    // Set on every token in a family when a replay is detected.
    // It closes the race where an old token is replayed between claiming it
    // and inserting its replacement.
    reuseDetectedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Used when a token is replayed: revoke every token in the same login family.
refreshTokenSchema.index({ familyId: 1, revokedAt: 1 });

// TTL index: MongoDB deletes documents once expiresAt is in the past.
// The TTL monitor runs roughly every 60 seconds, so queries still check expiresAt.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model('RefreshToken', refreshTokenSchema);

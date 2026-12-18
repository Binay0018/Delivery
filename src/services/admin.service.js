import { ROLES } from '../constants/roles.js';
import { User } from '../models/user.model.js';
import { ApiError } from '../utils/ApiError.js';

export async function listUsers({ role, page, limit }) {
  const filter = role ? { role } : {};
  const skip = (page - 1) * limit;

  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit),
    User.countDocuments(filter),
  ]);

  return {
    users,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function updateUserRole({ actorId, userId, role }) {
  // Guard against an admin accidentally locking themselves out.
  // ObjectId hex strings are case-insensitive, so compare them case-insensitively.
  if (actorId.toLowerCase() === userId.toLowerCase() && role !== ROLES.ADMIN) {
    throw ApiError.badRequest(
      'CANNOT_CHANGE_OWN_ROLE',
      'Admins cannot remove their own admin role',
    );
  }

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { role } },
    { returnDocument: 'after', runValidators: true },
  );

  if (!user) {
    throw ApiError.notFound('USER_NOT_FOUND', 'User not found');
  }

  return user;
}

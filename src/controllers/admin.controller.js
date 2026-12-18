import {
  listUsers as listUsersService,
  updateUserRole as updateUserRoleService,
} from '../services/admin.service.js';

export async function listUsers(req, res) {
  const { users, meta } = await listUsersService(req.validated.query);

  return res.status(200).json({
    success: true,
    data: { users },
    meta,
  });
}

export async function updateUserRole(req, res) {
  const user = await updateUserRoleService({
    actorId: req.user._id.toString(),
    userId: req.validated.params.userId,
    role: req.validated.body.role,
  });

  return res.status(200).json({
    success: true,
    data: { user },
  });
}

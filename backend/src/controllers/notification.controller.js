import {
  listNotifications as listNotificationsService,
  markAllNotificationsRead as markAllNotificationsReadService,
  markNotificationRead as markNotificationReadService,
} from '../services/notification.service.js';

export async function listNotifications(req, res) {
  const { notifications, meta } = await listNotificationsService({
    userId: req.user._id,
    filters: req.validated.query,
  });

  return res.status(200).json({
    success: true,
    data: { notifications },
    meta,
  });
}

export async function markNotificationRead(req, res) {
  const notification = await markNotificationReadService({
    userId: req.user._id,
    notificationId: req.validated.params.notificationId,
  });

  return res.status(200).json({
    success: true,
    data: { notification },
  });
}

export async function markAllNotificationsRead(req, res) {
  const result = await markAllNotificationsReadService({ userId: req.user._id });

  return res.status(200).json({
    success: true,
    data: result,
  });
}

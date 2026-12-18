import {
  getLatestLocationForOrder,
  listDriverLocations as listDriverLocationsService,
  listLocationHistory,
  recordDriverLocation,
} from '../services/location.service.js';

export async function shareLocation(req, res) {
  const location = await recordDriverLocation({
    actor: req.user,
    orderId: req.validated.params.orderId,
    input: req.validated.body,
  });

  return res.status(201).json({
    success: true,
    data: { location },
  });
}

export async function getLatestLocation(req, res) {
  const location = await getLatestLocationForOrder({
    orderId: req.validated.params.orderId,
    user: req.user,
  });

  return res.status(200).json({
    success: true,
    data: { location },
  });
}

export async function getLocationHistory(req, res) {
  const { locations, meta } = await listLocationHistory({
    orderId: req.validated.params.orderId,
    user: req.user,
    limit: req.validated.query.limit,
  });

  return res.status(200).json({
    success: true,
    data: { locations },
    meta,
  });
}

export async function listDriverLocations(req, res) {
  const { locations, meta } = await listDriverLocationsService({
    limit: req.validated.query.limit,
  });

  return res.status(200).json({
    success: true,
    data: { locations },
    meta,
  });
}

import {
  reversePlace as reversePlaceService,
  searchPlaces as searchPlacesService,
} from '../services/geocoding.service.js';

export async function searchPlaces(req, res) {
  const result = await searchPlacesService({
    query: req.validated.query.q,
    limit: req.validated.query.limit,
  });

  return res.status(200).json({
    success: true,
    data: result,
  });
}

export async function reversePlace(req, res) {
  const result = await reversePlaceService({
    lat: req.validated.query.lat,
    lng: req.validated.query.lng,
  });

  return res.status(200).json({
    success: true,
    data: result,
  });
}

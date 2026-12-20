const EARTH_RADIUS_METERS = 6_371_000;

const toRadians = (degrees) => (degrees * Math.PI) / 180;
const toDegrees = (radians) => (radians * 180) / Math.PI;

/**
 * Great-circle distance between two { lat, lng } points.
 */
export function haversineMeters(from, to) {
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const dLat = lat2 - lat1;
  const dLng = toRadians(to.lng - from.lng);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Initial compass bearing from one point to another, clamped to [0, 360).
 */
export function bearingDegrees(from, to) {
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const dLng = toRadians(to.lng - from.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDegrees(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Linear interpolation between two coordinates. A short straight-line
 * segment is accurate enough for the Phase 0 simulator; Phase 1 swaps the
 * simulator path for the selected routing provider's geometry.
 */
export function interpolateCoordinates(from, to, fraction) {
  const clamped = Math.min(1, Math.max(0, fraction));
  return {
    lat: Number((from.lat + (to.lat - from.lat) * clamped).toFixed(6)),
    lng: Number((from.lng + (to.lng - from.lng) * clamped).toFixed(6)),
  };
}

/**
 * Advance `distanceMeters` along a straight-line route and return the new
 * point plus remaining distance and heading for a driver location ping.
 */
export function advanceAlongRoute(from, to, distanceMeters) {
  const total = haversineMeters(from, to);
  if (total < 1) {
    return {
      point: { lat: to.lat, lng: to.lng },
      totalMeters: 0,
      remainingMeters: 0,
      reached: true,
      heading: bearingDegrees(from, to),
    };
  }

  const travelled = Math.min(total, Math.max(0, distanceMeters));
  const fraction = travelled / total;
  return {
    point: interpolateCoordinates(from, to, fraction),
    totalMeters: total,
    remainingMeters: Math.max(0, total - travelled),
    reached: fraction >= 1,
    heading: Number(bearingDegrees(from, to).toFixed(1)),
  };
}

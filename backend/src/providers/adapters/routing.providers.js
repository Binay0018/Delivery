import {
  ExternalServiceError,
  requestExternal,
} from '../../services/externalHttp.service.js';
import { haversineMeters } from '../../utils/geo.js';

// Local road-distance approximation: great-circle distance x 1.3, at an
// average city speed of 24 km/h. Deterministic so tests and offline demos get
// stable fares while live routing is unavailable.
const LOCAL_ROAD_FACTOR = 1.3;
const LOCAL_AVERAGE_SPEED_METERS_PER_SECOND = (24 * 1000) / 3600;

export function buildHaversineRoute(from, to) {
  const straightMeters = haversineMeters(from, to);
  const distanceMeters = Math.max(0, Math.round(straightMeters * LOCAL_ROAD_FACTOR));
  const durationSeconds = Math.max(
    0,
    Math.round(distanceMeters / LOCAL_AVERAGE_SPEED_METERS_PER_SECOND),
  );

  return {
    distanceMeters,
    durationSeconds,
    provider: 'haversine',
    mode: 'local',
    fallbackUsed: false,
  };
}

export function createHaversineRoutingProvider() {
  return {
    mode: 'local',
    name: 'haversine',
    async ping() {
      return {
        ok: true,
        detail: 'local haversine routing ready (no network call; deterministic fallback)',
      };
    },
    async getRoute({ from, to }) {
      return buildHaversineRoute(from, to);
    },
  };
}

export function createOsrmRoutingProvider(config) {
  const baseUrl = String(config.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(
    /\/+$/,
    '',
  );

  const headers = {
    Accept: 'application/json',
    'User-Agent': `${config.APP_NAME || 'BhejoDost'}/1.0 (delivery routing)`,
  };

  return {
    mode: 'live',
    name: 'osrm',
    async ping() {
      // Short demo route in Bengaluru: MG Road -> Church Street.
      const url =
        `${baseUrl}/route/v1/driving/77.5946,12.9716;77.6036,12.9756` +
        '?overview=false&alternatives=false&steps=false';

      const response = await requestExternal(url, {
        headers: {
          ...headers,
          'User-Agent': `${config.APP_NAME || 'BhejoDost'}/1.0 (routing provider check)`,
        },
        timeoutMs: 7000,
        retries: 1,
        rateLimitKey: 'osrm',
        minIntervalMs: 1000,
        serviceName: 'OSRM',
      });

      const payload = response.json();
      const route = Array.isArray(payload?.routes) ? payload.routes[0] : null;
      if (payload?.code !== 'Ok' || !route) {
        throw new ExternalServiceError(
          `OSRM ping failed: ${payload?.message || payload?.code || 'no route returned'}`,
          { service: 'OSRM', status: response.status },
        );
      }

      return {
        ok: true,
        detail: `OSRM route ping ok (${Math.round(route.distance)} m, ${Math.round(route.duration)} s demo route)`,
      };
    },
    async getRoute({ from, to }) {
      const coordinates = `${from.lng},${from.lat};${to.lng},${to.lat}`;
      const params = new URLSearchParams({
        overview: 'false',
        alternatives: 'false',
        steps: 'false',
      });
      const url = `${baseUrl}/route/v1/driving/${coordinates}?${params.toString()}`;

      const response = await requestExternal(url, {
        headers,
        timeoutMs: 8000,
        retries: 1,
        rateLimitKey: 'osrm',
        // Respect the public OSRM demo server: at most one request per second.
        minIntervalMs: 1000,
        cacheKey: `osrm:route:${coordinates}`,
        cacheTtlMs: 60_000,
        serviceName: 'OSRM',
      });

      const payload = response.json();
      const route = Array.isArray(payload?.routes) ? payload.routes[0] : null;
      const distanceMeters = Number(route?.distance);
      const durationSeconds = Number(route?.duration);

      if (
        payload?.code !== 'Ok' ||
        !route ||
        !Number.isFinite(distanceMeters) ||
        !Number.isFinite(durationSeconds) ||
        distanceMeters < 0 ||
        durationSeconds < 0
      ) {
        throw new ExternalServiceError(
          `OSRM route failed: ${payload?.message || payload?.code || 'no route returned'}`,
          { service: 'OSRM', status: response.status },
        );
      }

      return {
        distanceMeters: Math.round(distanceMeters),
        durationSeconds: Math.round(durationSeconds),
        provider: 'osrm',
        mode: 'live',
        fallbackUsed: false,
      };
    },
  };
}

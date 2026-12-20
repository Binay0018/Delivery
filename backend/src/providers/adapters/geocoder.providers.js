import { ExternalServiceError, requestExternal } from '../../services/externalHttp.service.js';
import { reverseLocalPlace, searchLocalPlaces } from './geocoderPlaces.js';

const MAX_ADDRESS_LENGTH = 200;
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const REVERSE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function toLocalPlace(place) {
  return {
    id: place.id,
    label: String(place.name).slice(0, MAX_ADDRESS_LENGTH),
    address: String(place.address).slice(0, MAX_ADDRESS_LENGTH),
    lat: place.lat,
    lng: place.lng,
    source: 'local',
  };
}

function toNominatimPlace(item) {
  const lat = Number(item?.lat);
  const lng = Number(item?.lon);
  const address = String(item?.display_name || '').trim().slice(0, MAX_ADDRESS_LENGTH);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !address) return null;

  return {
    id: item?.place_id != null ? String(item.place_id) : `${lat},${lng}`,
    label: address,
    address,
    lat,
    lng,
    source: 'nominatim',
  };
}

export function createLocalGeocoderProvider() {
  return {
    mode: 'local',
    name: 'local',
    async ping() {
      return {
        ok: true,
        detail: 'bundled local places geocoder ready (no network call)',
      };
    },
    async search(query, { limit = 5 } = {}) {
      return searchLocalPlaces(query, { limit }).map(toLocalPlace);
    },
    async reverse({ lat, lng }) {
      const place = reverseLocalPlace({ lat, lng });
      return place ? toLocalPlace(place) : null;
    },
  };
}

export function createNominatimGeocoderProvider(config) {
  const baseUrl = String(
    config.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org',
  ).replace(/\/+$/, '');

  const headers = {
    'User-Agent': config.NOMINATIM_USER_AGENT,
    'Accept-Language': 'en',
    Accept: 'application/json',
  };

  return {
    mode: 'live',
    name: 'nominatim',
    async ping() {
      const params = new URLSearchParams({
        q: 'MG Road Bengaluru',
        format: 'json',
        limit: '1',
        countrycodes: 'in',
      });

      const response = await requestExternal(`${baseUrl}/search?${params.toString()}`, {
        headers,
        timeoutMs: 8000,
        retries: 1,
        rateLimitKey: 'nominatim',
        // Respect Nominatim's public usage policy: at most 1 request/second.
        minIntervalMs: 1000,
        serviceName: 'Nominatim',
      });

      const payload = response.json();
      if (!Array.isArray(payload)) {
        throw new Error('Nominatim returned an unexpected response shape');
      }

      return {
        ok: true,
        detail: `Nominatim search reachable (${payload.length} demo result(s))`,
      };
    },
    async search(query, { limit = 5 } = {}) {
      const normalizedQuery = String(query || '').trim();
      if (!normalizedQuery) return [];

      const params = new URLSearchParams({
        q: normalizedQuery,
        format: 'jsonv2',
        addressdetails: '1',
        limit: String(limit),
        countrycodes: 'in',
      });

      const response = await requestExternal(`${baseUrl}/search?${params.toString()}`, {
        headers,
        timeoutMs: 7000,
        retries: 1,
        rateLimitKey: 'nominatim',
        minIntervalMs: 1000,
        cacheKey: `nominatim:search:${normalizedQuery.toLowerCase()}:${limit}`,
        cacheTtlMs: SEARCH_CACHE_TTL_MS,
        serviceName: 'Nominatim',
      });

      const payload = response.json();
      if (!Array.isArray(payload)) {
        throw new ExternalServiceError('Nominatim returned an unexpected response shape', {
          service: 'Nominatim',
          status: response.status,
        });
      }

      return payload.map(toNominatimPlace).filter(Boolean).slice(0, limit);
    },
    async reverse({ lat, lng }) {
      const params = new URLSearchParams({
        lat: String(lat),
        lon: String(lng),
        format: 'jsonv2',
        addressdetails: '1',
        zoom: '18',
      });

      const response = await requestExternal(`${baseUrl}/reverse?${params.toString()}`, {
        headers,
        timeoutMs: 7000,
        retries: 1,
        rateLimitKey: 'nominatim',
        minIntervalMs: 1000,
        cacheKey: `nominatim:reverse:${Number(lat).toFixed(5)}:${Number(lng).toFixed(5)}`,
        cacheTtlMs: REVERSE_CACHE_TTL_MS,
        serviceName: 'Nominatim',
      });

      const payload = response.json();
      if (!payload || typeof payload !== 'object' || payload.error) return null;
      return toNominatimPlace(payload);
    },
  };
}

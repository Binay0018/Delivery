import { createLocalGeocoderProvider } from '../providers/adapters/geocoder.providers.js';
import { getProvider } from '../providers/index.js';
import { ApiError } from '../utils/ApiError.js';

function geocodingUnavailable() {
  return new ApiError(502, 'GEOCODING_FAILED', 'Address search is temporarily unavailable');
}

/**
 * Search addresses through the active geocoder. A failing live provider falls
 * back to the bundled local city dataset so booking still works during a
 * third-party outage; the response reports which source actually answered.
 */
export async function searchPlaces({
  query,
  limit = 5,
  geocoderProvider = null,
  logger = console,
} = {}) {
  const provider = geocoderProvider || getProvider('geocoder');

  try {
    const places = await provider.adapter.search(query, { limit });
    if (!Array.isArray(places)) throw new Error('Geocoder returned an invalid search result');
    return {
      places: places.slice(0, limit),
      provider: provider.selected,
      mode: provider.mode,
      fallbackUsed: false,
    };
  } catch (error) {
    if (provider.selected === 'local') {
      logger?.error?.(`[geocoder] local search failed: ${error?.message || error}`);
      throw geocodingUnavailable();
    }

    logger?.warn?.(
      `[geocoder] ${provider.selected} search failed; using local fallback: ${error?.message || error}`,
    );

    try {
      const places = await createLocalGeocoderProvider().search(query, { limit });
      return {
        places: places.slice(0, limit),
        provider: 'local',
        mode: 'local',
        fallbackUsed: true,
      };
    } catch (fallbackError) {
      logger?.error?.(`[geocoder] local fallback failed: ${fallbackError?.message || fallbackError}`);
      throw geocodingUnavailable();
    }
  }
}

export async function reversePlace({
  lat,
  lng,
  geocoderProvider = null,
  logger = console,
} = {}) {
  const provider = geocoderProvider || getProvider('geocoder');

  try {
    const place = await provider.adapter.reverse({ lat, lng });
    return {
      place: place ?? null,
      provider: provider.selected,
      mode: provider.mode,
      fallbackUsed: false,
    };
  } catch (error) {
    if (provider.selected === 'local') {
      logger?.error?.(`[geocoder] local reverse failed: ${error?.message || error}`);
      throw geocodingUnavailable();
    }

    logger?.warn?.(
      `[geocoder] ${provider.selected} reverse failed; using local fallback: ${error?.message || error}`,
    );

    try {
      const place = await createLocalGeocoderProvider().reverse({ lat, lng });
      return {
        place: place ?? null,
        provider: 'local',
        mode: 'local',
        fallbackUsed: true,
      };
    } catch (fallbackError) {
      logger?.error?.(
        `[geocoder] local reverse fallback failed: ${fallbackError?.message || fallbackError}`,
      );
      throw geocodingUnavailable();
    }
  }
}

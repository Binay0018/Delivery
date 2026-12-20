import { useEffect, useState } from 'react';
import { api, describeApiError } from '../api.js';
import { validCoordinates } from '../format.js';

const SEARCH_DEBOUNCE_MS = 250;

/**
 * Address autocomplete backed by /api/v1/geo/search. Selecting a suggestion
 * stores latitude/longitude so booking and pricing never use unverified typed
 * coordinates. The optional current-location button reverse-geocodes with the
 * device's actual GPS coordinates.
 */
export default function PlaceSearch({
  id,
  label,
  value,
  onChange,
  placeholder,
  allowCurrentLocation = false,
}) {
  const [query, setQuery] = useState(value?.address || '');
  const [places, setPlaces] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);

  const hasCoords = validCoordinates(value);
  const listId = `${id || 'place'}-suggestions`;

  useEffect(() => {
    setQuery(value?.address || '');
  }, [value?.address]);

  useEffect(() => {
    const trimmed = query.trim();

    if (trimmed.length < 2) {
      setPlaces([]);
      setLoading(false);
      setSearchError('');
      setOpen(false);
      return undefined;
    }

    if (hasCoords && trimmed === String(value?.address || '').trim()) {
      setPlaces([]);
      setLoading(false);
      setSearchError('');
      setOpen(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setSearchError('');
    setOpen(true);

    const timer = setTimeout(async () => {
      try {
        const res = await api.get(
          `/api/v1/geo/search?q=${encodeURIComponent(trimmed)}&limit=5`,
        );
        if (cancelled) return;
        setPlaces(res.data.places || []);
        setOpen(true);
      } catch (error) {
        if (cancelled) return;
        setPlaces([]);
        setSearchError(describeApiError(error));
        setOpen(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, hasCoords, value?.address]);

  function handleInputChange(event) {
    const nextQuery = event.target.value;
    setQuery(nextQuery);
    setOpen(nextQuery.trim().length >= 2);
    setSearchError('');
    onChange({ address: nextQuery, lat: null, lng: null });
  }

  function selectPlace(place, coordinates = null) {
    const address = String(place?.address || place?.label || '').trim().slice(0, 200);
    const lat = coordinates?.lat ?? Number(place?.lat);
    const lng = coordinates?.lng ?? Number(place?.lng);
    if (!address || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

    onChange({ address, lat, lng });
    setQuery(address);
    setPlaces([]);
    setSearchError('');
    setOpen(false);
  }

  function handleUseLocation() {
    if (!navigator.geolocation) {
      setSearchError('Geolocation is not supported by this browser.');
      setOpen(true);
      return;
    }

    setLocating(true);
    setSearchError('');
    setOpen(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        let address = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        try {
          const res = await api.get(`/api/v1/geo/reverse?lat=${lat}&lng=${lng}`);
          if (res.data.place?.address) address = res.data.place.address;
        } catch {
          // Fall back to coordinate text; the device coordinates are still valid.
        }
        selectPlace({ address, lat, lng }, { lat, lng });
        setLocating(false);
      },
      (geoError) => {
        setLocating(false);
        setSearchError(geoError?.message || 'Could not get your current location.');
        setOpen(true);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  function handleBlur(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setOpen(false);
    }
  }

  return (
    <div className="place-search" onBlur={handleBlur}>
      <label className="field" htmlFor={id}>
        <span>{label}</span>
        <div className="place-input-row">
          <input
            id={id}
            type="text"
            value={query}
            onChange={handleInputChange}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setOpen(false);
            }}
            placeholder={placeholder}
            autoComplete="off"
            minLength={5}
            maxLength={200}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            required
          />
          {allowCurrentLocation && (
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={handleUseLocation}
              disabled={locating}
            >
              {locating ? 'Locating...' : 'Use my location'}
            </button>
          )}
        </div>
      </label>

      {open && (
        <div className="place-suggestions" id={listId} role="listbox">
          {!loading && locating && <p className="place-hint">Getting your location...</p>}
          {loading && <p className="place-hint">Searching addresses...</p>}
          {!loading && !locating && searchError && (
            <p className="form-error place-error" role="alert">
              {searchError}
            </p>
          )}
          {!loading && !locating && !searchError && places.length === 0 && (
            <p className="place-hint">No places found nearby. Try a landmark or area name.</p>
          )}
          {!loading &&
            !locating &&
            !searchError &&
            places.map((place) => (
              <button
                key={place.id}
                type="button"
                className="place-option"
                role="option"
                aria-selected="false"
                onClick={() => selectPlace(place)}
              >
                <strong>{place.label}</strong>
                {place.address && place.address !== place.label && <span>{place.address}</span>}
              </button>
            ))}
        </div>
      )}

      <p className="field-hint">
        {hasCoords
          ? `Coordinates set: ${Number(value.lat).toFixed(5)}, ${Number(value.lng).toFixed(5)}`
          : 'Type at least 2 characters and pick a suggestion to set coordinates.'}
      </p>
    </div>
  );
}

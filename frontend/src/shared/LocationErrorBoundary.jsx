import React, { useEffect, useState } from 'react';

/**
 * Maps a GeolocationPositionError code to a display type.
 * 1 = PERMISSION_DENIED, 2 = POSITION_UNAVAILABLE, 3 = TIMEOUT
 */
export function locationErrorType(code) {
  switch (code) {
    case 1:
      return 'permission-denied';
    case 2:
      return 'position-unavailable';
    case 3:
      return 'timeout';
    default:
      return 'unknown';
  }
}

const ERROR_MESSAGES = {
  'permission-denied': 'Location permission denied.',
  'position-unavailable': 'Unable to determine your location. Please try again.',
  timeout: 'Location request timed out. Please try again.',
  unknown: 'Unable to get your location. Please try again.',
};

/** Human-readable message for a geolocation error code. */
export function locationErrorMessage(code) {
  return ERROR_MESSAGES[locationErrorType(code)];
}

/**
 * Shows clear error messages when location permission is denied,
 * unavailable, or timed out, with "How to enable location" help text.
 *
 * Pass `errorCode` (from a GeolocationPositionError) to display a specific
 * error, or leave it empty and set `enabled` to auto-detect a denied
 * permission via the Permissions API.
 */
export function LocationErrorBoundary({ enabled = true, errorCode = null, onError }) {
  const [detectedType, setDetectedType] = useState(null);

  useEffect(() => {
    if (errorCode != null) {
      const type = locationErrorType(errorCode);
      if (onError) onError(type);
      return;
    }
    if (!enabled) return;

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((permission) => {
          if (permission.state === 'denied') {
            setDetectedType('permission-denied');
            if (onError) onError('permission-denied');
          }
        })
        .catch(() => {});
    }
  }, [enabled, errorCode, onError]);

  const errorType = errorCode != null ? locationErrorType(errorCode) : detectedType;
  if (!errorType) return null;

  return (
    <div className="notice error" role="alert">
      <p>{ERROR_MESSAGES[errorType]}</p>
      <div className="notice info">
        <p>Location access is required to track deliveries.</p>
        <button
          type="button"
          className="btn btn-small"
          onClick={() =>
            window.open('https://support.google.com/chrome/answer/2693717', '_blank')
          }
        >
          How to enable location
        </button>
        <ul>
          <li>Chrome: Click the lock icon, then Site settings, then Location, then Allow</li>
          <li>Safari: Preferences, then Privacy, then Location, then Website settings, then Allow</li>
          <li>Firefox: Shield icon, then Tracker Protection, then Standard, then Allow location</li>
        </ul>
      </div>
    </div>
  );
}

export default LocationErrorBoundary;

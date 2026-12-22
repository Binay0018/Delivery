import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { emitWithAck } from './socket.js';

const MIN_SEND_INTERVAL_MS = 5000;

function buildReading(coords) {
  const reading = {
    lat: coords.latitude,
    lng: coords.longitude,
  };

  if (Number.isFinite(coords.accuracy) && coords.accuracy >= 0 && coords.accuracy <= 5000) {
    reading.accuracyMeters = coords.accuracy;
  }
  if (Number.isFinite(coords.heading) && coords.heading >= 0 && coords.heading <= 360) {
    reading.heading = coords.heading;
  }
  if (Number.isFinite(coords.speed) && coords.speed >= 0) {
    const speedKph = coords.speed * 3.6;
    if (speedKph <= 300) reading.speedKph = Number(speedKph.toFixed(2));
  }

  return reading;
}

export function geolocationErrorMessage(error) {
  switch (error?.code) {
    case 1:
      return 'Location permission was denied. Enable it in browser settings to share GPS.';
    case 2:
      return 'Current location is unavailable. Check that device location is turned on.';
    case 3:
      return 'Timed out while getting your location. Retrying...';
    default:
      return error?.message || 'Could not read your location.';
  }
}

/**
 * Streams the browser's geolocation to the API at most once every 5 seconds.
 *
 * Prefers the Socket.IO `location:update` event (with acknowledgement) and
 * falls back to REST POST if the socket is disconnected. The API applies the
 * same driver-keyed rate limit to both transports.
 */
export function useLocationSharing({ socket, orderId, active }) {
  const [sharing, setSharing] = useState(false);
  const [position, setPosition] = useState(null);
  const [lastSentAt, setLastSentAt] = useState(null);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState(null);
  const [sending, setSending] = useState(false);
  const [lastSentLocation, setLastSentLocation] = useState(null);
  const inFlightRef = useRef(false);
  const lastSentAtRef = useRef(0);
  const errorCodeRef = useRef(null);

  const supported = typeof navigator !== 'undefined' && 'geolocation' in navigator;

  // GPS readings belong to one order; reset when navigating to another one.
  useEffect(() => {
    setSharing(false);
    setPosition(null);
    setLastSentAt(null);
    setLastSentLocation(null);
    setError('');
    setErrorCode(null);
    errorCodeRef.current = null;
    setSending(false);
    lastSentAtRef.current = 0;
  }, [orderId]);

  useEffect(() => {
    if (!active && sharing) setSharing(false);
  }, [active, sharing]);

  const start = useCallback(() => {
    setError('');
    setErrorCode(null);
    errorCodeRef.current = null;
    setSharing(true);
  }, []);

  const stop = useCallback(() => setSharing(false), []);

  const sendReading = useCallback(async (reading) => {
    if (socket?.connected) {
      const ack = await emitWithAck(socket, 'location:update', { orderId, ...reading });
      if (ack?.ok) return ack.data.location;

      const failure = new Error(ack?.error?.message || 'Location update was rejected');
      failure.code = ack?.error?.code || 'LOCATION_UPDATE_REJECTED';
      throw failure;
    }

    const res = await api.post(`/api/v1/orders/${orderId}/location`, reading);
    return res.data.location;
  }, [socket, orderId]);

  useEffect(() => {
    if (!sharing || !active || !orderId) return undefined;

    if (!supported) {
      setError('Geolocation is not supported by this browser.');
      setSharing(false);
      return undefined;
    }

    let stopped = false;
    let latestCoords = null;
    let timerId = null;

    const maybeSend = async () => {
      if (stopped || !latestCoords || inFlightRef.current) return;

      const elapsed = Date.now() - lastSentAtRef.current;
      if (lastSentAtRef.current && elapsed < MIN_SEND_INTERVAL_MS) {
        if (!timerId) {
          timerId = setTimeout(() => {
            timerId = null;
            maybeSend();
          }, MIN_SEND_INTERVAL_MS - elapsed);
        }
        return;
      }

      const coords = latestCoords;
      latestCoords = null;
      inFlightRef.current = true;
      setSending(true);

      try {
        const saved = await sendReading(buildReading(coords));
        if (stopped) return;
        lastSentAtRef.current = Date.now();
        setLastSentAt(new Date().toISOString());
        setLastSentLocation(saved);
        setError('');
      } catch (sendError) {
        if (stopped) return;
        setError(sendError?.message || 'Could not send location update.');

        if (
          sendError?.code === 'ORDER_NOT_TRACKABLE' ||
          sendError?.code === 'FORBIDDEN' ||
          sendError?.code === 'ORDER_ACCESS_DENIED'
        ) {
          setSharing(false);
        }
      } finally {
        inFlightRef.current = false;
        if (!stopped) {
          setSending(false);
          if (latestCoords) maybeSend();
        }
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (stopped) return;
        if (errorCodeRef.current != null) {
          errorCodeRef.current = null;
          setErrorCode(null);
          setError('');
        }
        setPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          timestamp: pos.timestamp,
        });
        latestCoords = pos.coords;
        maybeSend();
      },
      (geoError) => {
        if (stopped) return;
        setError(geolocationErrorMessage(geoError));
        const code = typeof geoError?.code === 'number' ? geoError.code : null;
        errorCodeRef.current = code;
        setErrorCode(code);
        if (geoError?.code === 1) setSharing(false);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      },
    );

    return () => {
      stopped = true;
      navigator.geolocation.clearWatch(watchId);
      if (timerId) clearTimeout(timerId);
      inFlightRef.current = false;
      setSending(false);
    };
  }, [sharing, active, orderId, supported, sendReading]);

  return {
    sharing,
    start,
    stop,
    position,
    lastSentAt,
    lastSentLocation,
    error,
    errorCode,
    sending,
    supported,
  };
}

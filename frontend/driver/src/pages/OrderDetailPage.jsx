import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, describeApiError, getOrCreateIdempotencyKey, clearIdempotencyKey } from '@shared/api.js';
import { useAuth } from '@shared/auth.jsx';
import LoadingScreen from '@shared/components/LoadingScreen.jsx';
import MapView from '@shared/components/MapView.jsx';
import StatusBadge from '@shared/components/StatusBadge.jsx';
import {
  driverNextAction,
  formatAddress,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatTime,
  statusLabel,
  trackingActive,
} from '@shared/format.js';
import { useLocationSharing } from '@shared/useLocationSharing.js';
import { useWakeLock } from '@shared/wakeLockHelper.js';
import LocationErrorBoundary from '@shared/LocationErrorBoundary.jsx';

function nextStepMessage(status) {
  switch (status) {
    case 'delivered':
      return 'This delivery is complete. Great work!';
    case 'cancelled':
      return 'This delivery was cancelled. No further action is needed.';
    case 'pending':
      return 'Waiting for dispatch to assign this order.';
    default:
      return 'This order is in a terminal state.';
  }
}

export default function OrderDetailPage() {
  const { orderId } = useParams();
  const { socket } = useAuth();
  const [order, setOrder] = useState(null);
  const [driverLocation, setDriverLocation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [updating, setUpdating] = useState(false);
  const [note, setNote] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpLocked, setOtpLocked] = useState(false);
  const [attemptsRemaining, setAttemptsRemaining] = useState(null);
  const [cashCollected, setCashCollected] = useState(false);

  const trackableNow = order ? trackingActive(order.status) : false;

  const locationSharing = useLocationSharing({
    socket,
    orderId,
    active: trackableNow,
  });

  // Keep the screen awake while this delivery is assigned / picked up / in transit.
  useWakeLock(trackableNow);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setActionError('');
    setNote('');
    setOtpCode('');
    setOtpLocked(false);
    setAttemptsRemaining(null);
    setCashCollected(false);
    setOrder(null);
    setDriverLocation(null);

    (async () => {
      try {
        const res = await api.get(`/api/v1/orders/${orderId}`);
        if (cancelled) return;
        setOrder(res.data.order);
        setLoading(false);

        try {
          // History returns 200 with an empty list until the first ping, unlike
          // the latest-location endpoint which returns 404 in that case.
          const locationRes = await api.get(
            `/api/v1/orders/${orderId}/location/history?limit=1`,
          );
          if (!cancelled) setDriverLocation(locationRes.data.locations?.[0] ?? null);
        } catch {
          if (!cancelled) setDriverLocation(null);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(describeApiError(loadError));
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [orderId]);

  useEffect(() => {
    if (!socket || !orderId) return undefined;

    let active = true;

    const onOrderUpdated = ({ order: updated } = {}) => {
      if (updated?.id === orderId) setOrder(updated);
    };

    const onOrderLocation = (location) => {
      if (location?.orderId === orderId) setDriverLocation(location);
    };

    const subscribe = () => {
      socket.emit('order:subscribe', { orderId }, (ack) => {
        if (!active) return;
        if (ack && ack.ok === false) {
          setActionError(ack.error?.message || 'Could not subscribe to live updates.');
        }
      });
    };

    socket.on('order:updated', onOrderUpdated);
    socket.on('order:location', onOrderLocation);
    socket.on('connect', subscribe);
    if (socket.connected) subscribe();

    return () => {
      active = false;
      socket.off('order:updated', onOrderUpdated);
      socket.off('order:location', onOrderLocation);
      socket.off('connect', subscribe);
      if (socket.connected) socket.emit('order:unsubscribe', { orderId });
    };
  }, [socket, orderId]);

  async function handleAdvance() {
    const action = driverNextAction(order?.status);
    if (!action) return;

    const needsOtp = action.nextStatus === 'picked_up' || action.nextStatus === 'delivered';
    const isCodDelivery = action.nextStatus === 'delivered' && (order?.payment?.method || 'cod') !== 'online';
    if (needsOtp && !/^\d{4}$/.test(otpCode.trim())) {
      setActionError('Enter the 4-digit OTP code from the customer.');
      return;
    }
    if (isCodDelivery && !cashCollected) {
      setActionError('Confirm cash collection before marking a COD order delivered.');
      return;
    }

    setUpdating(true);
    setActionError('');
    try {
      const res = await api.patch(`/api/v1/orders/${orderId}/status`, {
        status: action.nextStatus,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(needsOtp ? { otp: otpCode.trim() } : {}),
        ...(action.nextStatus === 'delivered' ? { cashCollected: !!cashCollected || (order?.payment?.method === 'online') } : {}),
      });
      setOrder(res.data.order);
      setNote('');
      setOtpCode('');
      setOtpLocked(false);
      setAttemptsRemaining(null);
      setCashCollected(false);
    } catch (updateError) {
      const body = updateError?.body ?? updateError?.response?.data;
      const code = updateError?.code ?? body?.error?.code;
      const details = updateError?.details ?? body?.error?.details;
      if (code === 'OTP_LOCKED') {
        setOtpLocked(true);
        setAttemptsRemaining(0);
      }
      if (code === 'OTP_INVALID' && typeof details?.attemptsRemaining === 'number') {
        setAttemptsRemaining(details.attemptsRemaining);
      }
      setActionError(
        updateError?.message || body?.error?.message || describeApiError(updateError),
      );
    } finally {
      setUpdating(false);
    }
  }

  if (loading) return <LoadingScreen label="Loading delivery..." />;

  if (error) {
    return (
      <div className="card empty-state">
        <h2>Could not load this delivery</h2>
        <p className="form-error">{error}</p>
        <Link className="btn btn-ghost" to="/">
          Back to deliveries
        </Link>
      </div>
    );
  }

  if (!order) return null;

  const nextAction = driverNextAction(order.status);
  const trackable = trackingActive(order.status);
  const history = [...(order.statusHistory || [])].reverse();
  const {
    lastSentLocation,
    position,
    sharing,
    sending,
    lastSentAt,
    error: gpsError,
    errorCode: gpsErrorCode,
  } = locationSharing;

  const displayedLocation =
    lastSentLocation &&
    (!driverLocation ||
      new Date(lastSentLocation.recordedAt || 0) >= new Date(driverLocation.recordedAt || 0))
      ? lastSentLocation
      : driverLocation;

  const locationTimestamp = displayedLocation?.recordedAt || displayedLocation?.updatedAt;

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <Link className="back-link" to="/">
            ← All deliveries
          </Link>
          <p className="eyebrow">Delivery job</p>
          <h1 className="title-with-badge">
            {order.orderNumber} <StatusBadge status={order.status} />
          </h1>
          <p className="muted">Assigned {formatDateTime(order.assignedAt || order.createdAt)}</p>
        </div>
      </div>

      {actionError && (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      )}

      <div className="detail-grid">
        <section className="card map-card">
          <div className="section-head">
            <div>
              <p className="eyebrow">Live map</p>
              <h2>Route and your location</h2>
            </div>
            {displayedLocation ? (
              <span className="live-pill">
                <span className="pulse" aria-hidden="true" />
                GPS {formatTime(locationTimestamp)}
              </span>
            ) : (
              <span className="muted small">No GPS yet</span>
            )}
          </div>

          <MapView
            pickup={order.pickup}
            dropoff={order.dropoff}
            driverLocation={displayedLocation}
            height={360}
            ariaLabel="Delivery route and driver location map"
          />

          <p className="map-hint">
            {displayedLocation
              ? `Last driver fix ${formatDateTime(locationTimestamp)}${
                  displayedLocation.accuracyMeters != null
                    ? ` · ±${Math.round(displayedLocation.accuracyMeters)} m`
                    : ''
                }`
              : trackable
                ? 'Start GPS sharing below to show your position to the customer.'
                : 'Live location is not shown for this order right now.'}
          </p>
        </section>

        <div className="stack">
          <section className="card action-card">
            <p className="eyebrow">Next step</p>
            {nextAction ? (
              <>
                <h2>{nextAction.label}</h2>
                <p className="muted">
                  This will move the order to <strong>{statusLabel(nextAction.nextStatus)}</strong>{' '}
                  and notify the customer.
                </p>
                {(nextAction.nextStatus === 'picked_up' || nextAction.nextStatus === 'delivered') && (
                  <label className="field">
                    <span>{nextAction.nextStatus === 'picked_up' ? 'Pickup OTP (from customer)' : 'Delivery OTP (from customer)'}</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="\d{4}"
                      maxLength={4}
                      value={otpCode}
                      onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="4-digit code"
                      disabled={otpLocked}
                      aria-label="4-digit OTP code"
                    />
                    <span className="muted small">
                      {otpLocked
                        ? 'OTP locked after too many wrong attempts. Ask admin to override.'
                        : attemptsRemaining != null
                          ? `${attemptsRemaining} attempt(s) left.`
                          : 'Ask the customer for the code shown in their app.'}
                    </span>
                  </label>
                )}
                {nextAction.nextStatus === 'delivered' && (order?.payment?.method || 'cod') !== 'online' && (
                  <label className="field" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input type="checkbox" checked={cashCollected} onChange={(e) => setCashCollected(e.target.checked)} />
                    <span>Collect ₹{((order?.payment?.amountPaise ?? 0) / 100).toFixed(2)} cash from customer (required)</span>
                  </label>
                )}
                <label className="field">
                  <span>Note for the timeline (optional)</span>
                  <input
                    type="text"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={300}
                    placeholder="Parcel collected at reception"
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={handleAdvance}
                  disabled={updating || (otpLocked && (nextAction.nextStatus === 'picked_up' || nextAction.nextStatus === 'delivered'))}
                >
                  {updating ? 'Updating...' : nextAction.label}
                </button>
              </>
            ) : (
              <>
                <h2>{statusLabel(order.status)}</h2>
                <p className="muted">{nextStepMessage(order.status)}</p>
              </>
            )}
          </section>

          <section className="card">
            <div className="section-head">
              <div>
                <p className="eyebrow">GPS</p>
                <h2>Share live location</h2>
              </div>
              {sharing && <span className="live-pill">Sharing</span>}
            </div>

            {!trackable ? (
              <p className="muted small">
                GPS sharing is available while the order is assigned, picked up, or in transit.
              </p>
            ) : !locationSharing.supported ? (
              <p className="form-error">This browser does not support geolocation.</p>
            ) : (
              <div className="stack">
                <p className="muted small">
                  Your browser will ask for location permission. Pings are sent at most every 5
                  seconds while this order is active.
                </p>

                <button
                  type="button"
                  className={`btn btn-block ${sharing ? 'btn-ghost' : 'btn-primary'}`}
                  onClick={sharing ? locationSharing.stop : locationSharing.start}
                >
                  {sharing ? 'Stop sharing location' : 'Start sharing location'}
                </button>

                {sharing && (
                  <div className="gps-status" role="status">
                    <p>
                      {sending
                        ? 'Sending GPS...'
                        : lastSentAt
                          ? `Last sent ${formatTime(lastSentAt)}`
                          : 'Waiting for a GPS fix...'}
                    </p>
                    {position && (
                      <p className="muted small">
                        {position.lat.toFixed(5)}, {position.lng.toFixed(5)}
                        {position.accuracyMeters != null
                          ? ` · ±${Math.round(position.accuracyMeters)} m`
                          : ''}
                      </p>
                    )}
                  </div>
                )}

                {gpsErrorCode != null ? (
                  <LocationErrorBoundary enabled={false} errorCode={gpsErrorCode} />
                ) : (
                  gpsError && (
                    <p className="form-error" role="alert">
                      {gpsError}
                    </p>
                  )
                )}
              </div>
            )}
          </section>

          <section className="card">
            <h2>Delivery details</h2>
            <div className="route">
              <div className="route-stop">
                <span className="route-dot pickup" aria-hidden="true" />
                <div>
                  <span className="route-label">Pickup</span>
                  <p>{formatAddress(order.pickup)}</p>
                </div>
              </div>
              <div className="route-stop">
                <span className="route-dot dropoff" aria-hidden="true" />
                <div>
                  <span className="route-label">Dropoff</span>
                  <p>{formatAddress(order.dropoff)}</p>
                </div>
              </div>
            </div>

            <dl className="detail-list">
              <div>
                <dt>Customer</dt>
                <dd>
                  {order.customer?.name || '—'}
                  {order.customer?.email ? ` · ${order.customer.email}` : ''}
                </dd>
              </div>
              <div>
                <dt>Recipient</dt>
                <dd>
                  {order.recipient?.name}
                  {order.recipient?.phone ? ` · ${order.recipient.phone}` : ''}
                </dd>
              </div>
              <div>
                <dt>Parcel</dt>
                <dd>
                  {order.parcel?.description}
                  {order.parcel?.weightKg ? ` · ${order.parcel.weightKg} kg` : ''}
                </dd>
              </div>
              {(order.pricing?.serviceName || order.serviceType) && (
                <div>
                  <dt>Vehicle</dt>
                  <dd>{order.pricing?.serviceName || order.serviceType}</dd>
                </div>
              )}
              {order.route && (
                <div>
                  <dt>Route</dt>
                  <dd>
                    {formatDistance(order.route.distanceMeters)} ·{' '}
                    {formatDuration(order.route.durationSeconds)}
                  </dd>
                </div>
              )}
              {order.notes && (
                <div>
                  <dt>Notes</dt>
                  <dd>{order.notes}</dd>
                </div>
              )}
              {order.cancellationReason && (
                <div>
                  <dt>Cancellation reason</dt>
                  <dd>{order.cancellationReason}</dd>
                </div>
              )}
            </dl>
          </section>
        </div>
      </div>

      <section className="card">
        <h2>Status timeline</h2>
        <ol className="timeline">
          {history.map((entry, index) => (
            <li key={`${entry.status}-${entry.changedAt}-${index}`}>
              <span className={`timeline-dot status-${entry.status}`} aria-hidden="true" />
              <div>
                <strong>{statusLabel(entry.status)}</strong>
                <p className="muted small">{formatDateTime(entry.changedAt)}</p>
                {entry.note && <p>{entry.note}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

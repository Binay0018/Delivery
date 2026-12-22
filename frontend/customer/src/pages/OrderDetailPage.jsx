import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, describeApiError, getOrCreateIdempotencyKey, clearIdempotencyKey } from '@shared/api.js';
import { useAuth } from '@shared/auth.jsx';
import FareBreakdown from '@shared/components/FareBreakdown.jsx';
import LoadingScreen from '@shared/components/LoadingScreen.jsx';
import MapView from '@shared/components/MapView.jsx';
import StatusBadge from '@shared/components/StatusBadge.jsx';
import {
  customerCanCancel,
  formatAddress,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatTime,
  statusLabel,
  trackingActive,
} from '@shared/format.js';

export default function OrderDetailPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { socket } = useAuth();
  const [order, setOrder] = useState(null);
  const [driverLocation, setDriverLocation] = useState(null);
  const [otp, setOtp] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState('');
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [ratingError, setRatingError] = useState('');
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const [sosType, setSosType] = useState('sos');
  const [sosMessage, setSosMessage] = useState('');

  async function fetchOrder() {
    const res = await api.get(`/api/v1/orders/${orderId}`);
    setOrder(res.data.order);
    return res.data.order;
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setActionError('');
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
    if (!order) return;
    const active = ['assigned', 'picked_up', 'in_transit'].includes(order.status);
    if (!active) { setOtp(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get(`/api/v1/orders/${orderId}/otp`);
        if (!cancelled) setOtp(res.data.otp);
      } catch {
        if (!cancelled) setOtp(null);
      }
    })();
    return () => { cancelled = true; };
  }, [order?.status, orderId, order?.updatedAt]);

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

  async function submitRating() {
    setBusy('rating');
    setRatingError('');
    try {
      await api.post(
        `/api/v1/orders/${order.id}/rating`,
        { stars: Number(ratingStars), comment: ratingComment.trim() || undefined },
        { idempotencyKey: getOrCreateIdempotencyKey(`rating_${order.id}`) },
      );
      clearIdempotencyKey(`rating_${order.id}`);
      setRatingSubmitted(true);
      await fetchOrder().catch(() => {});
    } catch (e) {
      setRatingError(describeApiError(e));
    } finally {
      setBusy('');
    }
  }

  async function submitIssue() {
    setBusy('sos');
    setActionError('');
    try {
      await api.post(
        `/api/v1/orders/${order.id}/issues`,
        { type: sosType, message: sosMessage },
        { idempotencyKey: getOrCreateIdempotencyKey(`issue_${order.id}_${sosType}`) },
      );
      clearIdempotencyKey(`issue_${order.id}_${sosType}`);
      setSosMessage('');
      await fetchOrder();
    } catch (e) {
      setActionError(describeApiError(e));
    } finally {
      setBusy('');
    }
  }
  async function handlePay() {
    setPaying(true);
    setActionError('');
    try {
      const res = await api.post(`/api/v1/orders/${orderId}/payments`, {});
      const checkout = res.data?.checkout;
      if (checkout?.checkoutUrl) navigate(checkout.checkoutUrl);
    } catch (e) {
      setActionError(describeApiError(e));
    } finally {
      setPaying(false);
    }
  }

  async function handleCancel() {
    const feeApplies = order?.status === 'assigned';
    const feeText = feeApplies ? ' A cancellation fee of ₹30 may apply because a driver is already assigned.' : ' No cancellation fee applies before driver assignment.';
    const confirmed = window.confirm(
      `Cancel this order?${feeText} This cannot be undone once picked up.`,
    );
    if (!confirmed) return;

    setCancelling(true);
    setActionError('');
    try {
      const res = await api.patch(`/api/v1/orders/${orderId}/cancel`, {
        reason: 'Cancelled by customer',
      });
      setOrder(res.data.order);
    } catch (cancelError) {
      setActionError(describeApiError(cancelError));
    } finally {
      setCancelling(false);
    }
  }

  async function handleRetryDispatch() {
    setRetrying(true);
    setActionError('');
    try {
      const res = await api.post(`/api/v1/orders/${orderId}/retry-dispatch`);
      setOrder(res.data.order);
    } catch (retryError) {
      setActionError(describeApiError(retryError));
    } finally {
      setRetrying(false);
    }
  }

  if (loading) return <LoadingScreen label="Loading order..." />;

  if (error) {
    return (
      <div className="card empty-state">
        <h2>Could not load this order</h2>
        <p className="form-error">{error}</p>
        <Link className="btn btn-ghost" to="/">
          Back to orders
        </Link>
      </div>
    );
  }

  if (!order) return null;

  const history = [...(order.statusHistory || [])].reverse();
  const hasDriver = Boolean(order.driver);

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <Link className="back-link" to="/">
            ← All orders
          </Link>
          <p className="eyebrow">Order tracking</p>
          <h1 className="title-with-badge">
            {order.orderNumber} <StatusBadge status={order.status} />
          </h1>
          <p className="muted">Created {formatDateTime(order.createdAt)}</p>
        </div>
        <div className="head-actions">
          {customerCanCancel(order.status) && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleCancel}
              disabled={cancelling}
            >
              {cancelling ? 'Cancelling...' : 'Cancel order'}
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      )}

      {order.status === 'pending' && (
        <section className="card">
          <p className="eyebrow">Dispatch</p>
          <h2>Finding your driver...</h2>
          <p className="muted">We’re looking for the nearest available driver. This page updates live.</p>
          <div className="row-actions" style={{ marginTop: 12 }}>
            {customerCanCancel(order.status) && (
              <button type="button" className="btn btn-danger" onClick={handleCancel} disabled={cancelling}>
                {cancelling ? 'Cancelling...' : 'Cancel'}
              </button>
            )}
          </div>
        </section>
      )}

      {order.status === 'no_driver_found' && (
        <section className="card">
          <p className="eyebrow">Dispatch</p>
          <h2>No driver found</h2>
          <p className="muted">No nearby driver accepted right now. You can retry dispatch or cancel the order.</p>
          <div className="row-actions" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary" onClick={handleRetryDispatch} disabled={retrying}>
              {retrying ? 'Retrying...' : 'Retry'}
            </button>
            <button type="button" className="btn btn-danger" onClick={handleCancel} disabled={cancelling}>
              {cancelling ? 'Cancelling...' : 'Cancel'}
            </button>
          </div>
        </section>
      )}

      {otp && ['assigned', 'picked_up', 'in_transit'].includes(order.status) && (
        <section className="card" aria-label={otp.purpose === 'pickup' ? 'Pickup OTP' : 'Delivery OTP'}>
          <p className="eyebrow">{otp.purpose === 'pickup' ? 'Pickup OTP' : 'Delivery OTP'}</p>
          <h2 style={{ letterSpacing: '0.2em', fontSize: '2rem', margin: '8px 0' }}>{otp.code}</h2>
          <p className="muted">Share this code with the driver only at {otp.purpose}. Do not share it before then.</p>
          {otp.locked && <p className="form-error" role="alert">OTP is locked due to too many wrong attempts. Contact support/admin.</p>}
        </section>
      )}

      {order.status === 'delivered' && (
        <section className="card" aria-label="Rate your driver">
          <p className="eyebrow">Delivery complete</p>
          <h2>Rate your driver</h2>
          {ratingSubmitted ? (
            <p className="notice" role="status">
              Thanks! Your rating for {order.driver?.name || 'your driver'} was submitted.
            </p>
          ) : (
            <div className="form-stack">
              <label className="field" htmlFor="rating-stars">
                <span>Rating</span>
                <select
                  id="rating-stars"
                  value={ratingStars}
                  onChange={(event) => setRatingStars(event.target.value)}
                >
                  {[5, 4, 3, 2, 1].map((stars) => (
                    <option key={stars} value={stars}>
                      {stars} star{stars === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field" htmlFor="rating-comment">
                <span>Comment (optional)</span>
                <textarea
                  id="rating-comment"
                  rows={3}
                  maxLength={300}
                  value={ratingComment}
                  onChange={(event) => setRatingComment(event.target.value)}
                  placeholder="Tell us about your delivery experience"
                />
              </label>
              {ratingError && (
                <p className="form-error" role="alert">
                  {ratingError}
                </p>
              )}
              <div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={submitRating}
                  disabled={busy === 'rating'}
                >
                  {busy === 'rating' ? 'Submitting...' : 'Submit rating'}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="card">
        <p className="eyebrow">Payment</p>
        <h2>{order.payment?.method === 'online' ? 'Online payment' : 'Cash on delivery'}</h2>
        <p className="muted">Status: <strong>{order.payment?.status || 'pending'}</strong>{order.payment?.amountPaise != null ? ` · ₹${(order.payment.amountPaise/100).toFixed(2)}` : ''}</p>
        {order.payment?.method === 'online' && order.payment?.status !== 'paid' && order.status !== 'cancelled' && (
          <div className="row-actions" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary" onClick={handlePay} disabled={paying}>
              {paying ? 'Opening checkout...' : 'Pay now'}
            </button>
          </div>
        )}
        {order.payment?.method !== 'online' && order.status !== 'delivered' && order.status !== 'cancelled' && (
          <p className="muted small">Pay the driver in cash at delivery. Driver will confirm cash collection.</p>
        )}
      </section>

      {order.driver && order.status !== 'delivered' && order.status !== 'cancelled' && (
        <section className="card">
          <p className="eyebrow">Driver assigned</p>
          <h2>{order.driver.name || 'Your driver'}</h2>
          <p className="muted">
            {order.driver.vehicleType ? `Vehicle: ${order.driver.vehicleType}` : 'Driver is assigned to your order.'}
            {order.driver.vehicleNumber ? ` · ${order.driver.vehicleNumber}` : ''}
            {order.driver.rating ? ` · Rating: ${order.driver.rating}` : ''}
          </p>
          {driverLocation && (
            <p className="muted small">Live location updated {formatDateTime(driverLocation.recordedAt)}.</p>
          )}
        </section>
      )}

      <div className="detail-grid">
        <section className="card map-card">
          <div className="section-head">
            <div>
              <p className="eyebrow">Live map</p>
              <h2>Delivery progress</h2>
            </div>
            {driverLocation ? (
              <span className="live-pill">
                <span className="pulse" aria-hidden="true" />
                GPS {formatTime(driverLocation.recordedAt)}
              </span>
            ) : (
              <span className="muted small">No GPS yet</span>
            )}
          </div>

          <MapView
            pickup={order.pickup}
            dropoff={order.dropoff}
            driverLocation={driverLocation}
            height={360}
          />

          <p className="map-hint">
            {driverLocation
              ? `Last driver fix ${formatDateTime(driverLocation.recordedAt)}${
                  driverLocation.accuracyMeters != null
                    ? ` · ±${Math.round(driverLocation.accuracyMeters)} m`
                    : ''
                }`
              : trackingActive(order.status)
                ? 'Your driver has not shared a GPS location yet.'
                : order.status === 'pending'
                  ? 'A driver will be assigned by dispatch. GPS tracking starts after assignment.'
                  : 'No live driver location is available for this order.'}
          </p>
        </section>

        <div className="stack">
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
              <div>
                <dt>Driver</dt>
                <dd>
                  {hasDriver
                    ? `${order.driver.name}${order.driver.email ? ` · ${order.driver.email}` : ''}`
                    : 'Awaiting assignment'}
                </dd>
              </div>
              {order.cancellationReason && (
                <div>
                  <dt>Cancellation reason</dt>
                  <dd>{order.cancellationReason}</dd>
                </div>
              )}
            </dl>
          </section>

          {order.pricing && (
            <section className="card">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Fare</p>
                  <h2>Fare summary</h2>
                </div>
                {order.route && (
                  <span className="muted small">
                    {formatDistance(order.route.distanceMeters)} ·{' '}
                    {formatDuration(order.route.durationSeconds)}
                  </span>
                )}
              </div>
              <FareBreakdown pricing={order.pricing} />
            </section>
          )}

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
      </div>
    </div>
  );
}

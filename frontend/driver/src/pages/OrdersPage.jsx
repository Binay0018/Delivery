import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, describeApiError, getOrCreateIdempotencyKey, clearIdempotencyKey } from '@shared/api.js';
import { useAuth } from '@shared/auth.jsx';
import OrderCard from '@shared/components/OrderCard.jsx';
import { useOrders } from '@shared/useOrders.js';
import { ORDER_STATUS, formatAddress, formatDistance, statusLabel, trackingActive } from '@shared/format.js';

const FILTERS = [
  'all',
  ORDER_STATUS.ASSIGNED,
  ORDER_STATUS.PICKED_UP,
  ORDER_STATUS.IN_TRANSIT,
  ORDER_STATUS.DELIVERED,
  ORDER_STATUS.CANCELLED,
];

function secondsLeft(expiresAt, nowMs) {
  if (!expiresAt) return 0;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - nowMs) / 1000));
}

function playOfferSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
    osc.onended = () => ctx.close().catch(() => {});
  } catch {
    // unsupported
  }
}

function vibrateOffer() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([200, 100, 200]);
    }
  } catch {
    // unsupported
  }
}

export default function OrdersPage() {
  const { socket } = useAuth();
  const { orders, loading, error, reload } = useOrders(socket);
  const [filter, setFilter] = useState('all');
  const [profile, setProfile] = useState(null);
  const [offers, setOffers] = useState([]);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [pageError, setPageError] = useState('');
  const [wallet, setWallet] = useState({ balancePaise: 0, entries: [] });
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [profileForm, setProfileForm] = useState({
    vehicleType: 'two_wheeler',
    vehicleNumber: '',
    licenseNumber: '',
  });
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    async function handlePayoutRequest(e) {
    e.preventDefault();
    const amountPaise = Math.round(Number(payoutAmount) * 100);
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) { setPageError('Enter a valid payout amount'); return; }
    setPayoutBusy(true); setPageError('');
    try {
      await api.post('/api/v1/drivers/me/payouts', { amountPaise }, { idempotencyKey: getOrCreateIdempotencyKey('driver_payout_request') });
      clearIdempotencyKey('driver_payout_request');
      setPayoutAmount('');
      await loadWallet();
    } catch (err) {
      setPageError(err?.response?.data?.error?.message || describeApiError(err));
    } finally { setPayoutBusy(false); }
  }

  return () => window.clearInterval(t);
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      const res = await api.get('/api/v1/drivers/me');
      setProfile(res.data.profile);
      setProfileForm((current) => ({
        vehicleType: res.data.profile?.vehicleType || current.vehicleType,
        vehicleNumber: res.data.profile?.vehicleNumber || '',
        licenseNumber: res.data.profile?.licenseNumber || '',
      }));
    } catch (loadError) {
      setPageError(describeApiError(loadError));
    }
  }, []);

  const loadWallet = useCallback(async () => {
    try {
      const res = await api.get('/api/v1/drivers/me/wallet');
      setWallet(res.data?.data || { balancePaise: 0, entries: [] });
    } catch {}
  }, []);

  const loadOffers = useCallback(async () => {
    try {
      const res = await api.get('/api/v1/drivers/me/offers?status=pending');
      setOffers(res.data.offers || []);
    } catch {
      // Keep the page usable even if offers polling fails briefly.
    }
  }, []);

  useEffect(() => {
    loadProfile();
    loadOffers();
  }, [loadProfile, loadOffers]);

  useEffect(() => {
    // REST polling fallback (e.g. after reconnect / missed socket event)
    const timer = window.setInterval(() => {
      loadOffers();
      loadProfile();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [loadOffers, loadProfile]);

  useEffect(() => {
    if (!socket) return undefined;
    const onChanged = () => {
      loadOffers();
      loadProfile();
      reload();
    };
    const onOffer = () => {
      playOfferSound();
      vibrateOffer();
      loadOffers();
      reload();
    };
    socket.on('offer:updated', onChanged);
    socket.on('order:offer', onOffer);
    socket.on('order:offer:expired', onChanged);
    socket.on('driver:updated', onChanged);
    socket.on('order:updated', onChanged);
    socket.on('connect', onChanged); // reconnect fallback
    return () => {
      socket.off('offer:updated', onChanged);
      socket.off('order:offer', onOffer);
      socket.off('order:offer:expired', onChanged);
      socket.off('driver:updated', onChanged);
      socket.off('order:updated', onChanged);
      socket.off('connect', onChanged);
    };
  }, [socket, loadOffers, loadProfile, reload]);

  async function toggleOnline() {
    if (!profile) return;
    setBusy('availability');
    setPageError('');
    setNotice('');
    try {
      let payload = { isOnline: !profile.isOnline };
      if (payload.isOnline) {
        const position = await new Promise((resolve, reject) => {
          if (!navigator.geolocation) {
            reject(new Error('Geolocation is not supported by this browser.'));
            return;
          }
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 10000,
          });
        });
        payload = {
          ...payload,
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
        };
      }

      const res = await api.patch('/api/v1/drivers/me/availability', payload);
      setProfile(res.data.profile);
      setNotice(
        res.data.profile.isOnline
          ? 'You are online. Nearby offers will appear here.'
          : 'You are offline.',
      );
      await loadOffers();
    } catch (actionError) {
      if (actionError?.code === 1 || actionError?.message?.toLowerCase?.().includes('denied')) {
        setPageError('Location permission is required to go online.');
      } else {
        setPageError(describeApiError(actionError));
      }
    } finally {
      setBusy('');
    }
  }

  async function acceptOffer(offerId) {
    setBusy(`accept:${offerId}`);
    setPageError('');
    setNotice('');
    try {
      await api.post(`/api/v1/drivers/me/offers/${offerId}/accept`);
      setNotice('Offer accepted. The delivery is now assigned to you.');
      await Promise.all([loadOffers(), reload(), loadProfile()]);
    } catch (actionError) {
      setPageError(describeApiError(actionError));
      await loadOffers();
    } finally {
      setBusy('');
    }
  }

  async function declineOffer(offerId) {
    setBusy(`decline:${offerId}`);
    setPageError('');
    setNotice('');
    try {
      await api.post(`/api/v1/drivers/me/offers/${offerId}/decline`, {});
      setNotice('Offer declined.');
      await loadOffers();
    } catch (actionError) {
      setPageError(describeApiError(actionError));
      await loadOffers();
    } finally {
      setBusy('');
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    setBusy('profile');
    setPageError('');
    setNotice('');
    try {
      const res = await api.put('/api/v1/drivers/me/profile', {
        vehicleType: profileForm.vehicleType,
        vehicleNumber: profileForm.vehicleNumber,
        ...(profileForm.licenseNumber.trim() ? { licenseNumber: profileForm.licenseNumber.trim() } : {}),
      });
      setProfile(res.data.profile);
      setNotice('Driver profile saved. An admin can now review/approve it.');
    } catch (actionError) {
      setPageError(describeApiError(actionError));
    } finally {
      setBusy('');
    }
  }

  const visibleOrders = filter === 'all' ? orders : orders.filter((order) => order.status === filter);
  const activeCount = orders.filter((order) => trackingActive(order.status)).length;
  const approved = profile?.approvalStatus === 'approved';
  const activeOffer = useMemo(() => {
    const pending = offers
      .filter((o) => o.status === 'pending' && secondsLeft(o.expiresAt, nowMs) > 0)
      .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());
    return pending[0] || null;
  }, [offers, nowMs]);

  return (
    <div className="stack-lg">
      {activeOffer && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,24,39,0.72)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="card" style={{ maxWidth: 640, width: '100%' }} role="dialog" aria-label="New delivery offer">
            <p className="eyebrow">New delivery offer</p>
            <h2 style={{ marginTop: 0 }}>{activeOffer.order?.orderNumber || 'Delivery offer'}</h2>
            <p className="muted">Respond before it expires. If you ignore it, it will go to the next driver.</p>
            <div className="stack" style={{ marginTop: 12 }}>
              <p><strong>Pickup:</strong> {formatAddress(activeOffer.order?.pickup)}</p>
              <p><strong>Drop:</strong> {formatAddress(activeOffer.order?.dropoff)}</p>
              <p><strong>Distance to pickup:</strong> {formatDistance(activeOffer.distanceMeters)}</p>
              <p><strong>Fare:</strong> {activeOffer.order?.pricing?.total != null ? `₹${activeOffer.order.pricing.total}` : '—'}</p>
              <p><strong>Expires in:</strong> {secondsLeft(activeOffer.expiresAt, nowMs)}s</p>
            </div>
            <div className="row-actions" style={{ marginTop: 16 }}>
              <button type="button" className="btn btn-primary" onClick={() => acceptOffer(activeOffer.id)} disabled={busy === `accept:${activeOffer.id}` || busy === `decline:${activeOffer.id}`}>
                {busy === `accept:${activeOffer.id}` ? 'Accepting...' : 'Accept'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => declineOffer(activeOffer.id)} disabled={busy === `accept:${activeOffer.id}` || busy === `decline:${activeOffer.id}`}>
                {busy === `decline:${activeOffer.id}` ? 'Declining...' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="card">
        <p className="eyebrow">Wallet</p>
        <h2>Balance: ?{((wallet.balancePaise || 0) / 100).toFixed(2)}</h2>
        <form className="form-inline" onSubmit={handlePayoutRequest} style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
          <label className="field" style={{ minWidth: 180 }}>
            <span>Payout amount (INR)</span>
            <input className="input" value={payoutAmount} onChange={(e) => setPayoutAmount(e.target.value)} placeholder="e.g. 200" />
          </label>
          <button className="btn btn-primary" type="submit" disabled={payoutBusy}>{payoutBusy ? 'Requesting...' : 'Request payout'}</button>
        </form>
        <div style={{ marginTop: 12 }}>
          <strong>Recent ledger entries</strong>
          {(wallet.entries || []).length === 0 ? <p className="muted">No ledger entries yet.</p> : (
            <ul className="list">
              {(wallet.entries || []).slice(0, 10).map((e) => (
                <li key={e._id} className="list-row">
                  <span>{e.type}</span>
                  <span>{e.amountPaise >= 0 ? '+' : ''}?{(e.amountPaise/100).toFixed(2)}</span>
                  <span className="muted">{e.note || ''}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <div className="page-head">
        <div>
          <p className="eyebrow">Driver dashboard</p>
          <h1>Deliveries and offers</h1>
          <p className="muted">
            {orders.length === 0
              ? 'Go online to receive nearby delivery offers.'
              : `${orders.length} deliver${orders.length === 1 ? 'y' : 'ies'} · ${activeCount} active`}
          </p>
        </div>
        <div className="row-actions">
          <button type="button" className="btn btn-ghost" onClick={() => { loadProfile(); loadOffers(); reload(); }}>
            Refresh
          </button>
          <button
            type="button"
            className={`btn ${profile?.isOnline ? 'btn-ghost' : 'btn-primary'}`}
            onClick={toggleOnline}
            disabled={!profile || busy === 'availability'}
          >
            {busy === 'availability' ? 'Saving...' : profile?.isOnline ? 'Go offline' : 'Go online'}
          </button>
        </div>
      </div>

      {(pageError || error) && (
        <div className="notice error" role="alert">
          <span>{pageError || error}</span>
          {error && !pageError && (
            <button type="button" className="btn btn-ghost" onClick={reload}>
              Retry
            </button>
          )}
        </div>
      )}

      {notice && <div className="notice success">{notice}</div>}

      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Driver profile</p>
            <h2>Vehicle details</h2>
          </div>
          <span className={`badge ${approved ? 'status-delivered' : 'status-pending'}`}>
            {profile?.approvalStatus || 'loading'}
          </span>
        </div>
        <p className="muted small">
          Save your vehicle details before approval. Documents can be uploaded via the driver API (Phase 2 provider-backed storage).
        </p>
        <form className="form-grid" onSubmit={saveProfile}>
          <label className="field">
            <span>Vehicle type</span>
            <select
              value={profileForm.vehicleType}
              onChange={(e) => setProfileForm((c) => ({ ...c, vehicleType: e.target.value }))}
            >
              <option value="two_wheeler">Two-wheeler</option>
              <option value="three_wheeler">Three-wheeler</option>
              <option value="mini_truck">Mini truck</option>
              <option value="truck">Truck</option>
            </select>
          </label>
          <label className="field">
            <span>Vehicle number</span>
            <input
              value={profileForm.vehicleNumber}
              onChange={(e) => setProfileForm((c) => ({ ...c, vehicleNumber: e.target.value }))}
              placeholder="KA 01 AB 1234"
              required
            />
          </label>
          <label className="field">
            <span>Licence number (optional)</span>
            <input
              value={profileForm.licenseNumber}
              onChange={(e) => setProfileForm((c) => ({ ...c, licenseNumber: e.target.value }))}
              placeholder="DL-1420110012345"
            />
          </label>
          <div className="field" style={{ alignSelf: 'end' }}>
            <button type="submit" className="btn btn-primary" disabled={busy === 'profile'}>
              {busy === 'profile' ? 'Saving...' : 'Save profile'}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Availability</p>
            <h2>{profile?.isOnline ? 'Online' : 'Offline'}</h2>
          </div>
        </div>
        <p className="muted">
          {!profile
            ? 'Loading driver profile...'
            : !approved
              ? 'Your driver profile must be approved by an admin before you can go online and receive offers.'
              : profile.isOnline
                ? 'You are visible for nearest-driver dispatch. Keep this page open to receive offers.'
                : 'Go online when you are ready to receive delivery offers.'}
        </p>
        {profile?.vehicleType && (
          <p className="muted small">Vehicle: {profile.vehicleType}{profile.vehicleNumber ? ` · ${profile.vehicleNumber}` : ''}</p>
        )}
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Offers</p>
            <h2>Pending delivery offers</h2>
          </div>
          <span className="muted small">{offers.length} pending</span>
        </div>

        {offers.length === 0 ? (
          <p className="muted">No pending offers right now.</p>
        ) : (
          <div className="stack">
            {offers.map((offer) => {
              const order = offer.order || {};
              return (
                <div key={offer.id} className="card" style={{ padding: '1rem' }}>
                  <div className="section-head">
                    <div>
                      <strong>{order.orderNumber || 'Delivery offer'}</strong>
                      <p className="muted small">{secondsLeft(offer.expiresAt, nowMs)}s left</p>
                    </div>
                    <span className="badge status-pending">{order.serviceType || 'delivery'}</span>
                  </div>
                  <p className="small"><strong>Pickup:</strong> {formatAddress(order.pickup)}</p>
                  <p className="small"><strong>Dropoff:</strong> {formatAddress(order.dropoff)}</p>
                  <p className="muted small">
                    Distance to pickup: {formatDistance(offer.distanceMeters)}
                    {order.pricing?.total != null ? ` · Fare ₹${order.pricing.total}` : ''}
                  </p>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => acceptOffer(offer.id)}
                      disabled={busy === `accept:${offer.id}` || busy === `decline:${offer.id}` || secondsLeft(offer.expiresAt, nowMs) <= 0}
                    >
                      {busy === `accept:${offer.id}` ? 'Accepting...' : 'Accept'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => declineOffer(offer.id)}
                      disabled={busy === `accept:${offer.id}` || busy === `decline:${offer.id}` || secondsLeft(offer.expiresAt, nowMs) <= 0}
                    >
                      {busy === `decline:${offer.id}` ? 'Declining...' : 'Reject'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="toolbar">
        <label className="field inline">
          <span>Filter by status</span>
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            {FILTERS.map((status) => (
              <option key={status} value={status}>
                {status === 'all' ? 'All statuses' : statusLabel(status)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading && <p className="muted">Loading deliveries...</p>}

      {!loading && visibleOrders.length === 0 && (
        <div className="card empty-state">
          <h2>{orders.length === 0 ? 'No deliveries assigned yet' : 'No deliveries with that status'}</h2>
          <p className="muted">
            {orders.length === 0
              ? 'Accepted offers and admin-assigned jobs appear here.'
              : 'Try a different status filter.'}
          </p>
        </div>
      )}

      <div className="card-grid">
        {visibleOrders.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            showCustomer
            actionLabel="Open delivery"
          />
        ))}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { api, describeApiError, getOrCreateIdempotencyKey, clearIdempotencyKey } from '@shared/api.js';
import FareBreakdown from '@shared/components/FareBreakdown.jsx';
import MapView from '@shared/components/MapView.jsx';
import PlaceSearch from '@shared/components/PlaceSearch.jsx';
import {
  formatCurrency,
  formatDistance,
  formatDuration,
  formatTime,
  validCoordinates,
} from '@shared/format.js';
import {
  buildOrderPayload,
  buildQuotePayload,
  normalizeWeightKg,
  serviceFitsWeight,
} from '@shared/pricing.js';

const EMPTY_PLACE = Object.freeze({ address: '', lat: null, lng: null });
const QUOTE_DEBOUNCE_MS = 300;

function routeSourceLabel(route) {
  if (!route) return '';
  if (route.fallbackUsed) return 'Offline route estimate';
  return route.provider === 'osrm' ? 'Live road route' : 'Road route estimate';
}

export default function NewOrderPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const prefillOrder = location.state?.prefillOrder || null;

  const [services, setServices] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [pickup, setPickup] = useState(EMPTY_PLACE);
  const [dropoff, setDropoff] = useState(EMPTY_PLACE);
  const [serviceType, setServiceType] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [parcelDescription, setParcelDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cod');

  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [quoteRefreshKey, setQuoteRefreshKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outstandingDue, setOutstandingDue] = useState(null);
  const [payingDue, setPayingDue] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/api/v1/auth/addresses');
        setSavedAddresses(res.data?.data?.addresses || []);
      } catch { /* ignore */ }
    })();
  }, []);

  useEffect(() => {
    if (!prefillOrder) return;
    if (prefillOrder.pickup?.address) setPickup({ address: prefillOrder.pickup.address, lat: prefillOrder.pickup.lat ?? null, lng: prefillOrder.pickup.lng ?? null });
    if (prefillOrder.dropoff?.address) setDropoff({ address: prefillOrder.dropoff.address, lat: prefillOrder.dropoff.lat ?? null, lng: prefillOrder.dropoff.lng ?? null });
    if (prefillOrder.recipient?.name) setRecipientName(prefillOrder.recipient.name);
    if (prefillOrder.recipient?.phone) setRecipientPhone(prefillOrder.recipient.phone);
    if (prefillOrder.serviceType) setServiceType(prefillOrder.serviceType);
    if (prefillOrder.parcel?.weightKg != null) setWeightKg(String(prefillOrder.parcel.weightKg));
    if (prefillOrder.parcel?.description) setParcelDescription(prefillOrder.parcel.description);
  }, [prefillOrder]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const res = await api.get('/api/v1/catalog/services', { auth: false });
        if (cancelled) return;
        const data = res.data;
        setServices(data.services || []);
        setServiceType(data.defaultServiceType || data.services?.[0]?.id || '');
      } catch (loadError) {
        if (!cancelled) setCatalogError(describeApiError(loadError));
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const maxCapacityKg = useMemo(() => {
    const capacities = services.map((service) => Number(service.capacityKg)).filter(Number.isFinite);
    return capacities.length ? Math.max(...capacities) : 1500;
  }, [services]);

  const selectedService = useMemo(
    () => services.find((service) => service.id === serviceType) || null,
    [services, serviceType],
  );

  const weightText = weightKg.trim();
  const parsedWeight = weightText === '' ? null : Number(weightText);
  const weightInvalid =
    weightText !== '' &&
    (!Number.isFinite(parsedWeight) || parsedWeight <= 0 || parsedWeight > maxCapacityKg);
  const routeReady =
    validCoordinates(pickup) &&
    validCoordinates(dropoff) &&
    Boolean(serviceType) &&
    services.length > 0;

  useEffect(() => {
    if (!routeReady || weightInvalid) {
      setQuote(null);
      setQuoteLoading(false);
      if (weightInvalid) {
        setQuoteError(`Enter a parcel weight between 0 and ${maxCapacityKg} kg, or leave it blank.`);
      } else {
        setQuoteError('');
      }
      return undefined;
    }

    if (selectedService && !serviceFitsWeight(selectedService, parsedWeight)) {
      setQuote(null);
      setQuoteLoading(false);
      setQuoteError(
        `${selectedService.name} supports up to ${selectedService.capacityKg} kg. Choose a larger vehicle.`,
      );
      return undefined;
    }

    let cancelled = false;
    setQuote(null);
    setQuoteError('');
    setQuoteLoading(true);

    const timer = setTimeout(async () => {
      try {
        const payload = buildQuotePayload({
          pickup,
          dropoff,
          serviceType,
          weightKg: parsedWeight,
        });
        const res = await api.post('/api/v1/pricing/quote', payload);
        if (cancelled) return;
        setQuote(res.data.quote);
      } catch (quoteRequestError) {
        if (cancelled) return;
        setQuote(null);
        setQuoteError(describeApiError(quoteRequestError));
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    }, QUOTE_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    pickup.lat,
    pickup.lng,
    dropoff.lat,
    dropoff.lng,
    serviceType,
    weightText,
    parsedWeight,
    weightInvalid,
    routeReady,
    selectedService,
    maxCapacityKg,
    quoteRefreshKey,
  ]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    let payload;
    try {
      if (!validCoordinates(pickup) || !validCoordinates(dropoff)) {
        throw new Error('Pick both pickup and dropoff from the address suggestions.');
      }
      if (!selectedService) {
        throw new Error('Choose a delivery vehicle before creating the order.');
      }
      if (weightInvalid) {
        throw new Error(`Parcel weight must be between 0 and ${maxCapacityKg} kg.`);
      }
      if (quoteLoading) {
        throw new Error('The fare is still being calculated. Please wait a moment.');
      }
      if (!quote) {
        throw new Error('Get an upfront fare estimate before creating the order.');
      }
      if (!recipientName.trim()) throw new Error('Recipient name is required.');
      if (!recipientPhone.trim()) throw new Error('Recipient phone is required.');
      if (!parcelDescription.trim()) throw new Error('Parcel description is required.');

      payload = {
        ...buildOrderPayload({
          pickup,
          dropoff,
          serviceType,
          quoteId: quote.id,
          recipient: { name: recipientName, phone: recipientPhone },
          parcel: { description: parcelDescription, weightKg: parsedWeight },
          notes,
        }),
        paymentMethod,
      };
    } catch (validationError) {
      setError(validationError.message);
      return;
    }

    setBusy(true);
    try {
      const res = await api.post('/api/v1/orders', payload, { idempotencyKey: getOrCreateIdempotencyKey('book_order') });
      // Save last-used addresses on server (best effort)
      try {
        if (pickup?.address) await api.post('/api/v1/auth/addresses', { label: 'Pickup', address: pickup.address, lat: pickup.lat, lng: pickup.lng });
        if (dropoff?.address) await api.post('/api/v1/auth/addresses', { label: 'Dropoff', address: dropoff.address, lat: dropoff.lat, lng: dropoff.lng });
      } catch { /* ignore */ }
      clearIdempotencyKey('book_order');
      navigate(`/orders/${res.data.order.id}`, { replace: true });
    } catch (submitError) {
      if (['QUOTE_EXPIRED', 'QUOTE_MISMATCH', 'QUOTE_ALREADY_USED'].includes(submitError?.code)) {
        // Ask the quote effect for a fresh estimate so the next submit succeeds.
        setQuoteRefreshKey((key) => key + 1);
      }
      const code = submitError?.response?.data?.error?.code || submitError?.code;
      if (code === 'OUTSTANDING_DUE') {
        setOutstandingDue(submitError?.response?.data?.error?.details || { message: 'Outstanding due' });
      }
      setError(submitError?.response?.data?.error?.message || describeApiError(submitError));
    } finally {
      setBusy(false);
    }
  }

  async function handlePayDue() {
    setPayingDue(true);
    setError('');
    try {
      const res = await api.post('/api/v1/payments/dues/settle', {});
      const checkout = res.data?.data?.checkout;
      if (checkout?.checkoutUrl) {
        navigate(checkout.checkoutUrl);
        return;
      }
      if (res.data?.data?.settled) {
        setOutstandingDue(null);
        setError('');
      }
    } catch (e) {
      setError(e?.response?.data?.error?.message || describeApiError(e));
    } finally {
      setPayingDue(false);
    }
  }

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <Link className="back-link" to="/">
            ← All orders
          </Link>
          <p className="eyebrow">New delivery</p>
          <h1>Book a delivery</h1>
          <p className="muted">
            Search pickup and dropoff, choose a vehicle and lock in an upfront server-calculated
            fare.
          </p>
        </div>
      </div>

      {outstandingDue && (
        <section className="card" role="alert">
          <p className="eyebrow">Outstanding due</p>
          <h2>Settle cancellation fee</h2>
          <p className="muted">You have an outstanding cancellation fee{outstandingDue.amountPaise ? ` of ₹${(outstandingDue.amountPaise/100).toFixed(2)}` : ''}. Pay it to place a new booking.</p>
          <div className="row-actions" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary" onClick={handlePayDue} disabled={payingDue}>{payingDue ? 'Opening checkout...' : 'Pay due'}</button>
          </div>
        </section>
      )}

      <form onSubmit={handleSubmit}>
        <div className="booking-grid">
          <div className="stack-lg">
            <section className="card">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Route</p>
                  <h2>Pickup and dropoff</h2>
                </div>
              </div>
              <div className="form-stack">
                <PlaceSearch
                  id="pickup-address"
                  label="Pickup address"
                  value={pickup}
                  onChange={setPickup}
                  placeholder="MG Road, Bengaluru"
                  allowCurrentLocation
                />
                <PlaceSearch
                  id="dropoff-address"
                  label="Dropoff address"
                  value={dropoff}
                  onChange={setDropoff}
                  placeholder="Indiranagar 100 Feet Road, Bengaluru"
                />
              </div>
            </section>

            <section className="card map-card">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Route preview</p>
                  <h2>Pickup to dropoff</h2>
                </div>
                {quote && (
                  <span className="muted small">
                    {formatDistance(quote.route.distanceMeters)} ·{' '}
                    {formatDuration(quote.route.durationSeconds)}
                  </span>
                )}
              </div>
              {validCoordinates(pickup) || validCoordinates(dropoff) ? (
                <MapView pickup={pickup} dropoff={dropoff} height={250} />
              ) : (
                <p className="muted small">
                  Choose pickup and dropoff suggestions to preview your route on the map.
                </p>
              )}
            </section>

            <section className="card">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Vehicle</p>
                  <h2>Choose a delivery vehicle</h2>
                </div>
                {parsedWeight !== null && Number.isFinite(parsedWeight) && (
                  <span className="muted small">Parcel: {parsedWeight} kg</span>
                )}
              </div>

              {catalogLoading && <p className="muted">Loading vehicles and fares...</p>}
              {!catalogLoading && catalogError && (
                <p className="form-error" role="alert">
                  {catalogError}
                </p>
              )}
              {!catalogLoading && !catalogError && (
                <div className="service-grid" role="radiogroup" aria-label="Delivery vehicle">
                  {services.map((service) => {
                    const selected = service.id === serviceType;
                    const fits = serviceFitsWeight(service, parsedWeight);
                    return (
                      <button
                        key={service.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`service-card${selected ? ' selected' : ''}`}
                        disabled={!fits}
                        onClick={() => setServiceType(service.id)}
                      >
                        <div className="service-card-head">
                          <strong>{service.name}</strong>
                          <span className="service-capacity">Up to {service.capacityKg} kg</span>
                        </div>
                        <p className="muted small">{service.description}</p>
                        <p className="service-rates">
                          {formatCurrency(service.baseFare)} base · incl. {service.includedKm} km ·{' '}
                          {formatCurrency(service.perKm)}/km · {formatCurrency(service.perMinute)}/min
                        </p>
                        {!fits && <span className="service-warning">Too heavy for this vehicle</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="field-hint">
                Fares include base fare, distance and time charges, platform fee and GST. The
                server calculates every fare from the selected vehicle and route.
              </p>
            </section>

            <div className="form-grid two-col">
              <section className="card">
                <h2>Recipient</h2>
                <div className="form-stack">
                  <label className="field">
                    <span>Full name</span>
                    <input
                      type="text"
                      value={recipientName}
                      onChange={(event) => setRecipientName(event.target.value)}
                      placeholder="Priya Sharma"
                      minLength={2}
                      maxLength={80}
                      autoComplete="off"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Phone</span>
                    <input
                      type="tel"
                      value={recipientPhone}
                      onChange={(event) => setRecipientPhone(event.target.value)}
                      placeholder="+91 98765 43210"
                      minLength={7}
                      maxLength={20}
                      pattern="[+]?[0-9\s\-]+"
                      inputMode="tel"
                      autoComplete="off"
                      required
                    />
                  </label>
                </div>
              </section>

              <section className="card">
                <h2>Parcel</h2>
                <div className="form-stack">
                  <label className="field">
                    <span>Description</span>
                    <input
                      type="text"
                      value={parcelDescription}
                      onChange={(event) => setParcelDescription(event.target.value)}
                      placeholder="Documents envelope"
                      minLength={2}
                      maxLength={300}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Weight in kg (optional)</span>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      max={maxCapacityKg}
                      value={weightKg}
                      onChange={(event) => setWeightKg(event.target.value)}
                      placeholder="0.5"
                    />
                    <span className="field-hint">
                      Used to match the right vehicle, up to {maxCapacityKg} kg.
                    </span>
                  </label>
                </div>
              </section>
            </div>

            <section className="card">
              <h2>Payment method</h2>
              <label className="field">
                <span>How will you pay?</span>
                <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
                  <option value="cod">Cash on delivery</option>
                  <option value="online">Online (mock gateway)</option>
                </select>
                <span className="field-hint">
                  {paymentMethod === 'online' ? 'You will pay after booking from the order page (mock checkout). Delivery completes only after payment is captured.' : 'Pay the driver in cash at delivery.'}
                </span>
              </label>
            </section>

            <section className="card">
              <h2>Notes for the driver</h2>
              <label className="field">
                <span>Optional instructions</span>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Call on arrival. Gate code 4421."
                  maxLength={500}
                />
              </label>
            </section>
          </div>

          <aside className="card fare-panel" aria-label="Fare estimate">
            <p className="eyebrow">Upfront fare</p>
            <h2>{selectedService ? selectedService.name : 'Fare estimate'}</h2>

            {!routeReady && !weightInvalid && (
              <p className="muted small">
                Select pickup and dropoff from the suggestions to see an upfront fare.
              </p>
            )}

            {quoteLoading && (
              <p className="muted small" aria-live="polite">
                Calculating the best route and fare...
              </p>
            )}

            {!quoteLoading && quoteError && (
              <p className="form-error" role="alert">
                {quoteError}
              </p>
            )}

            {quote && (
              <div className="fare-summary">
                <div className="fare-route-summary">
                  <div>
                    <span>Distance</span>
                    <strong>{formatDistance(quote.route.distanceMeters)}</strong>
                  </div>
                  <div>
                    <span>ETA</span>
                    <strong>{formatDuration(quote.route.durationSeconds)}</strong>
                  </div>
                </div>
                <p className="muted small">
                  {routeSourceLabel(quote.route)} · Estimate valid until {formatTime(quote.expiresAt)}
                </p>
                <FareBreakdown pricing={quote.pricing} />
                {quote.parcelWeightKg != null && (
                  <p className="muted small">Parcel weight: {quote.parcelWeightKg} kg</p>
                )}
              </div>
            )}

            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}

            <div className="stack fare-actions">
              <button
                type="submit"
                className="btn btn-primary btn-block"
                disabled={busy || quoteLoading || !quote}
              >
                {busy ? 'Creating order...' : 'Create order'}
              </button>
              <Link className="btn btn-ghost btn-block" to="/">
                Cancel
              </Link>
            </div>
          </aside>
        </div>
      </form>
    </div>
  );
}

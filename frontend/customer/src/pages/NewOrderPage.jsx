import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, describeApiError } from '@shared/api.js';

const INITIAL_FORM = {
  pickupAddress: '',
  pickupLat: '',
  pickupLng: '',
  dropoffAddress: '',
  dropoffLat: '',
  dropoffLng: '',
  recipientName: '',
  recipientPhone: '',
  parcelDescription: '',
  weightKg: '',
  notes: '',
};

function buildPlace({ address, lat, lng }, label) {
  const place = { address: address.trim() };
  const latText = lat.trim();
  const lngText = lng.trim();

  if ((latText === '') !== (lngText === '')) {
    throw new Error(`${label}: provide both latitude and longitude, or leave both blank.`);
  }

  if (latText !== '') {
    const latNumber = Number(latText);
    const lngNumber = Number(lngText);

    if (!Number.isFinite(latNumber) || latNumber < -90 || latNumber > 90) {
      throw new Error(`${label}: latitude must be a number between -90 and 90.`);
    }
    if (!Number.isFinite(lngNumber) || lngNumber < -180 || lngNumber > 180) {
      throw new Error(`${label}: longitude must be a number between -180 and 180.`);
    }

    place.lat = latNumber;
    place.lng = lngNumber;
  }

  return place;
}

export default function NewOrderPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState(INITIAL_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function updateField(field) {
    return (event) => setForm((previous) => ({ ...previous, [field]: event.target.value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    let payload;
    try {
      payload = {
        pickup: buildPlace(
          {
            address: form.pickupAddress,
            lat: form.pickupLat,
            lng: form.pickupLng,
          },
          'Pickup',
        ),
        dropoff: buildPlace(
          {
            address: form.dropoffAddress,
            lat: form.dropoffLat,
            lng: form.dropoffLng,
          },
          'Dropoff',
        ),
        recipient: {
          name: form.recipientName.trim(),
          phone: form.recipientPhone.trim(),
        },
        parcel: {
          description: form.parcelDescription.trim(),
        },
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      };

      if (form.weightKg.trim() !== '') {
        const weight = Number(form.weightKg);
        if (!Number.isFinite(weight) || weight <= 0 || weight > 1000) {
          throw new Error('Parcel weight must be a number greater than 0 and at most 1000 kg.');
        }
        payload.parcel.weightKg = weight;
      }
    } catch (validationError) {
      setError(validationError.message);
      return;
    }

    setBusy(true);
    try {
      const res = await api.post('/api/v1/orders', payload);
      navigate(`/orders/${res.data.order.id}`, { replace: true });
    } catch (submitError) {
      setError(describeApiError(submitError));
    } finally {
      setBusy(false);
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
          <h1>Create an order</h1>
          <p className="muted">
            Coordinates are optional, but adding them places pickup and dropoff on the live map.
          </p>
        </div>
      </div>

      <form className="stack-lg" onSubmit={handleSubmit}>
        <div className="form-grid two-col">
          <section className="card">
            <h2>Pickup</h2>
            <div className="form-stack">
              <label className="field">
                <span>Pickup address</span>
                <input
                  type="text"
                  value={form.pickupAddress}
                  onChange={updateField('pickupAddress')}
                  placeholder="12 MG Road, Bengaluru"
                  minLength={5}
                  maxLength={200}
                  required
                />
              </label>
              <div className="form-grid two-col compact">
                <label className="field">
                  <span>Latitude (optional)</span>
                  <input
                    type="number"
                    step="any"
                    value={form.pickupLat}
                    onChange={updateField('pickupLat')}
                    placeholder="12.9756"
                  />
                </label>
                <label className="field">
                  <span>Longitude (optional)</span>
                  <input
                    type="number"
                    step="any"
                    value={form.pickupLng}
                    onChange={updateField('pickupLng')}
                    placeholder="77.6068"
                  />
                </label>
              </div>
            </div>
          </section>

          <section className="card">
            <h2>Dropoff</h2>
            <div className="form-stack">
              <label className="field">
                <span>Dropoff address</span>
                <input
                  type="text"
                  value={form.dropoffAddress}
                  onChange={updateField('dropoffAddress')}
                  placeholder="45 Indiranagar 100 Ft Road, Bengaluru"
                  minLength={5}
                  maxLength={200}
                  required
                />
              </label>
              <div className="form-grid two-col compact">
                <label className="field">
                  <span>Latitude (optional)</span>
                  <input
                    type="number"
                    step="any"
                    value={form.dropoffLat}
                    onChange={updateField('dropoffLat')}
                    placeholder="12.9784"
                  />
                </label>
                <label className="field">
                  <span>Longitude (optional)</span>
                  <input
                    type="number"
                    step="any"
                    value={form.dropoffLng}
                    onChange={updateField('dropoffLng')}
                    placeholder="77.6408"
                  />
                </label>
              </div>
            </div>
          </section>
        </div>

        <div className="form-grid two-col">
          <section className="card">
            <h2>Recipient</h2>
            <div className="form-stack">
              <label className="field">
                <span>Full name</span>
                <input
                  type="text"
                  value={form.recipientName}
                  onChange={updateField('recipientName')}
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
                  value={form.recipientPhone}
                  onChange={updateField('recipientPhone')}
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
                  value={form.parcelDescription}
                  onChange={updateField('parcelDescription')}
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
                  max="1000"
                  value={form.weightKg}
                  onChange={updateField('weightKg')}
                  placeholder="0.5"
                />
              </label>
            </div>
          </section>
        </div>

        <section className="card">
          <h2>Notes for the driver</h2>
          <label className="field">
            <span>Optional instructions</span>
            <textarea
              rows={3}
              value={form.notes}
              onChange={updateField('notes')}
              placeholder="Call on arrival. Gate code 4421."
              maxLength={500}
            />
          </label>
        </section>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <div className="form-actions">
          <Link className="btn btn-ghost" to="/">
            Cancel
          </Link>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Creating order...' : 'Create order'}
          </button>
        </div>
      </form>
    </div>
  );
}

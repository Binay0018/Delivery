export const DEFAULT_SERVICE_TYPE = 'two_wheeler';

export function normalizeWeightKg(value) {
  if (value === '' || value === null || value === undefined) return null;
  const weight = Number(value);
  return Number.isFinite(weight) ? weight : null;
}

export function serviceFitsWeight(service, weightKg) {
  if (!service) return false;
  const weight = normalizeWeightKg(weightKg);
  if (weight === null) return true;
  return weight <= Number(service.capacityKg);
}

export function chooseServiceForWeight(services = [], weightKg, fallback = DEFAULT_SERVICE_TYPE) {
  if (!Array.isArray(services) || services.length === 0) return fallback;
  const weight = normalizeWeightKg(weightKg);
  if (weight === null) return fallback;

  const sorted = [...services].sort((a, b) => a.capacityKg - b.capacityKg);
  const fit = sorted.find((service) => weight <= Number(service.capacityKg));
  return (fit ?? sorted[sorted.length - 1]).id;
}

function toPlacePayload(place) {
  const payload = {
    lat: Number(place?.lat),
    lng: Number(place?.lng),
  };
  const address = String(place?.address || '').trim();
  if (address) payload.address = address;
  return payload;
}

/**
 * Builds the pricing quote request. Never includes a fare/amount: the server
 * computes the price solely from coordinates, vehicle and weight.
 */
export function buildQuotePayload({ pickup, dropoff, serviceType, weightKg }) {
  const payload = {
    pickup: toPlacePayload(pickup),
    dropoff: toPlacePayload(dropoff),
  };
  if (serviceType) payload.serviceType = serviceType;

  const weight = normalizeWeightKg(weightKg);
  if (weight !== null) payload.weightKg = weight;
  return payload;
}

/**
 * Builds the create-order request. Pricing is intentionally absent so the API
 * can redeem `quoteId` or recompute the fare server-side.
 */
export function buildOrderPayload({
  pickup,
  dropoff,
  serviceType,
  quoteId,
  recipient,
  parcel,
  notes,
}) {
  const weight = normalizeWeightKg(parcel?.weightKg);
  const payload = {
    pickup: {
      address: String(pickup?.address || '').trim(),
      lat: Number(pickup?.lat),
      lng: Number(pickup?.lng),
    },
    dropoff: {
      address: String(dropoff?.address || '').trim(),
      lat: Number(dropoff?.lat),
      lng: Number(dropoff?.lng),
    },
    recipient: {
      name: String(recipient?.name || '').trim(),
      phone: String(recipient?.phone || '').trim(),
    },
    parcel: {
      description: String(parcel?.description || '').trim(),
      ...(weight !== null ? { weightKg: weight } : {}),
    },
  };

  if (serviceType) payload.serviceType = serviceType;
  if (quoteId) payload.quoteId = quoteId;
  const cleanNotes = String(notes || '').trim();
  if (cleanNotes) payload.notes = cleanNotes;
  return payload;
}

export function isQuoteExpired(quote, now = Date.now()) {
  if (!quote?.expiresAt) return true;
  const expiresAt = new Date(quote.expiresAt).getTime();
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}

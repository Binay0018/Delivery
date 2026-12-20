import { env } from '../config/env.js';
import {
  CATALOG_VERSION,
  CURRENCY,
  DEFAULT_SERVICE_TYPE,
  findServiceDefinition,
  listServiceDefinitions,
  loadVehicleTypeOverrides,
  SERVICE_TYPE_IDS,
} from '../constants/pricingCatalog.js';
import { Quote } from '../models/quote.model.js';
import { buildHaversineRoute } from '../providers/adapters/routing.providers.js';
import { getProvider } from '../providers/index.js';
import { ApiError } from '../utils/ApiError.js';
import { sameId } from '../utils/ids.js';

const COORDINATE_TOLERANCE = 1e-5;
const WEIGHT_TOLERANCE_KG = 0.001;

const toPaise = (rupees) => Math.round(Number(rupees) * 100);
const fromPaise = (paise) => Number((paise / 100).toFixed(2));

function normalizePlace(place) {
  const address = typeof place?.address === 'string' ? place.address.trim() : '';
  return {
    ...(address ? { address } : {}),
    lat: Number(place.lat),
    lng: Number(place.lng),
  };
}

function normalizeWeight(weightKg) {
  if (weightKg === undefined || weightKg === null || weightKg === '') return null;

  const weight = Number(weightKg);
  if (!Number.isFinite(weight) || weight <= 0) {
    throw ApiError.badRequest('INVALID_WEIGHT', 'Weight must be a number greater than 0');
  }
  return weight;
}

function assertServiceAndWeight(serviceType, weightKg) {
  const resolvedServiceType = serviceType || DEFAULT_SERVICE_TYPE;
  const service = findServiceDefinition(resolvedServiceType);

  if (!service) {
    throw ApiError.badRequest('INVALID_SERVICE_TYPE', `Unknown service type "${resolvedServiceType}"`, {
      serviceType: resolvedServiceType,
      allowed: SERVICE_TYPE_IDS,
    });
  }

  const normalizedWeight = normalizeWeight(weightKg);

  if (normalizedWeight !== null && normalizedWeight > service.capacityKg) {
    throw ApiError.badRequest(
      'PARCEL_TOO_HEAVY',
      `${service.name} supports parcels up to ${service.capacityKg} kg. Choose a larger vehicle.`,
      {
        serviceType: service.id,
        capacityKg: service.capacityKg,
        weightKg: normalizedWeight,
      },
    );
  }

  return { service, weightKg: normalizedWeight };
}

/**
 * Public catalog payload shown by customer/admin clients. No secrets live in
 * the catalog; every value is safe to expose.
 */
export function getServiceCatalog() {
  return {
    catalogVersion: CATALOG_VERSION,
    currency: CURRENCY,
    defaultServiceType: DEFAULT_SERVICE_TYPE,
    services: listServiceDefinitions(),
  };
}

/**
 * Pure server-authoritative fare calculation.
 *
 * Rates are defined in rupees but converted to integer paise before arithmetic
 * so totals never drift due to binary floating point fractions. The snapshot
 * records the rates used, making historical orders auditable after catalog
 * changes.
 */
export function calculateFare({ serviceType, distanceMeters, durationSeconds, weightKg = null }) {
  const { service } = assertServiceAndWeight(serviceType, weightKg);

  const distance = Math.max(0, Math.round(Number(distanceMeters) || 0));
  const duration = Math.max(0, Math.round(Number(durationSeconds) || 0));

  const baseFarePaise = toPaise(service.baseFare);
  const includedMeters = Math.round(service.includedKm * 1000);
  const billableMeters = Math.max(0, distance - includedMeters);
  const billableDistanceKm = Number((billableMeters / 1000).toFixed(2));
  const distanceChargePaise = Math.round((billableMeters / 1000) * service.perKm * 100);
  const timeChargePaise = Math.round((duration * service.perMinute * 100) / 60);

  const rawFarePaise = baseFarePaise + distanceChargePaise + timeChargePaise;
  const minimumFarePaise = toPaise(service.minimumFare);
  const minimumFareAdjustmentPaise = Math.max(0, minimumFarePaise - rawFarePaise);
  const fareSubtotalPaise = rawFarePaise + minimumFareAdjustmentPaise;
  const platformFeePaise = toPaise(service.platformFee);
  const gstAmountPaise = Math.round((fareSubtotalPaise + platformFeePaise) * service.gstRate);
  const unroundedTotalPaise = fareSubtotalPaise + platformFeePaise + gstAmountPaise;
  // Round final fare to whole rupees (100 paise) for clean UPI/cash handling.
  const totalPaise = Math.round(unroundedTotalPaise / 100) * 100;
  const roundingAdjustmentPaise = totalPaise - unroundedTotalPaise;

  return {
    serviceType: service.id,
    serviceName: service.name,
    currency: CURRENCY,
    catalogVersion: CATALOG_VERSION,
    baseFare: fromPaise(baseFarePaise),
    includedKm: service.includedKm,
    perKm: service.perKm,
    perMinute: service.perMinute,
    minimumFare: service.minimumFare,
    billableDistanceKm,
    distanceCharge: fromPaise(distanceChargePaise),
    timeCharge: fromPaise(timeChargePaise),
    minimumFareApplied: minimumFareAdjustmentPaise > 0,
    minimumFareAdjustment: fromPaise(minimumFareAdjustmentPaise),
    fareSubtotal: fromPaise(fareSubtotalPaise),
    platformFee: fromPaise(platformFeePaise),
    gstRate: service.gstRate,
    gstAmount: fromPaise(gstAmountPaise + roundingAdjustmentPaise),
    roundingAdjustment: fromPaise(roundingAdjustmentPaise),
    total: fromPaise(totalPaise),
    totalPaise,
  };
}

function normalizeRoute(rawRoute, provider) {
  const distanceMeters = Number(rawRoute?.distanceMeters);
  const durationSeconds = Number(rawRoute?.durationSeconds);

  if (
    !Number.isFinite(distanceMeters) ||
    !Number.isFinite(durationSeconds) ||
    distanceMeters < 0 ||
    durationSeconds < 0
  ) {
    throw new Error('Routing provider returned an invalid route');
  }

  return {
    distanceMeters: Math.round(distanceMeters),
    durationSeconds: Math.round(durationSeconds),
    provider: rawRoute?.provider || provider.selected,
    mode: rawRoute?.mode || provider.mode,
    fallbackUsed: Boolean(rawRoute?.fallbackUsed),
  };
}

/**
 * Resolve a route through the active routing provider. If a live provider
 * (OSRM) fails after retries, fall back to the deterministic local haversine
 * route and mark `fallbackUsed` so the quote is still honest about its source.
 */
export async function getRouteEstimate({
  from,
  to,
  routingProvider = null,
  logger = console,
}) {
  const provider = routingProvider || getProvider('routing');

  try {
    const rawRoute = await provider.adapter.getRoute({
      from: { lat: Number(from.lat), lng: Number(from.lng) },
      to: { lat: Number(to.lat), lng: Number(to.lng) },
    });
    return normalizeRoute(rawRoute, provider);
  } catch (error) {
    if (provider.selected === 'haversine') throw error;

    logger?.warn?.(
      `[routing] ${provider.selected} route failed; using haversine fallback: ${error?.message || error}`,
    );
    return {
      ...buildHaversineRoute(from, to),
      fallbackUsed: true,
    };
  }
}

async function buildPricedRoute({
  pickup,
  dropoff,
  serviceType,
  weightKg,
  routingProvider,
  logger,
}) {
  const { service, weightKg: normalizedWeight } = assertServiceAndWeight(serviceType, weightKg);
  const route = await getRouteEstimate({
    from: pickup,
    to: dropoff,
    routingProvider,
    logger,
  });
  const pricing = calculateFare({
    serviceType: service.id,
    distanceMeters: route.distanceMeters,
    durationSeconds: route.durationSeconds,
    weightKg: normalizedWeight,
  });

  return {
    serviceType: service.id,
    parcelWeightKg: normalizedWeight,
    route,
    pricing,
  };
}

/**
 * Price an order directly from its route without persisting a quote. Used for
 * backwards-compatible order creation when the customer did not pre-fetch a
 * quote; the server still computes the fare from its own catalog and routing
 * provider rather than trusting any client amount.
 */
export async function priceOrderInput({
  pickup,
  dropoff,
  serviceType,
  weightKg = null,
  routingProvider = null,
  logger = console,
}) {
  return buildPricedRoute({
    pickup,
    dropoff,
    serviceType,
    weightKg,
    routingProvider,
    logger,
  });
}

/**
 * Create a short-lived, customer-owned fare quote.
 */
export async function estimateFare(input, { routingProvider = null, logger = console } = {}) {
  await loadVehicleTypeOverrides().catch(() => {});
  const pickup = normalizePlace(input.pickup);
  const dropoff = normalizePlace(input.dropoff);
  const priced = await buildPricedRoute({
    pickup,
    dropoff,
    serviceType: input.serviceType,
    weightKg: input.weightKg ?? null,
    routingProvider,
    logger,
  });
  return { pricing: priced.pricing, serviceType: priced.serviceType };
}

export async function createQuote({ customerId, input, routingProvider = null, logger = console }) {
  const pickup = normalizePlace(input.pickup);
  const dropoff = normalizePlace(input.dropoff);
  const priced = await buildPricedRoute({
    pickup,
    dropoff,
    serviceType: input.serviceType,
    weightKg: input.weightKg,
    routingProvider,
    logger,
  });

  const expiresAt = new Date(Date.now() + env.QUOTE_TTL_SECONDS * 1000);
  const quote = await Quote.create({
    customer: customerId,
    serviceType: priced.serviceType,
    pickup,
    dropoff,
    parcelWeightKg: priced.parcelWeightKg,
    route: priced.route,
    pricing: priced.pricing,
    expiresAt,
  });

  return quote.toJSON();
}

function quoteUnavailableError(quote, now) {
  if (quote.usedAt) {
    return ApiError.conflict(
      'QUOTE_ALREADY_USED',
      'This fare quote has already been used. Request a new estimate to place another order.',
    );
  }
  if (quote.expiresAt.getTime() <= now.getTime()) {
    return ApiError.conflict(
      'QUOTE_EXPIRED',
      'This fare quote has expired. Request a new estimate and try again.',
      { expiresAt: quote.expiresAt },
    );
  }
  return ApiError.conflict(
    'QUOTE_UNAVAILABLE',
    'This fare quote is no longer available. Request a new estimate and try again.',
  );
}

function assertQuoteMatchesOrder(quote, input) {
  const requestedService = input.serviceType ?? quote.serviceType;
  if (requestedService !== quote.serviceType) {
    throw ApiError.conflict(
      'QUOTE_MISMATCH',
      'The selected vehicle does not match this fare quote. Request a fresh estimate.',
      { field: 'serviceType', quoted: quote.serviceType, requested: requestedService },
    );
  }

  const orderWeight = input.parcel?.weightKg ?? null;
  const quoteWeight = quote.parcelWeightKg ?? null;
  const weightMatches =
    orderWeight === null
      ? quoteWeight === null
      : quoteWeight !== null && Math.abs(orderWeight - quoteWeight) <= WEIGHT_TOLERANCE_KG;

  if (!weightMatches) {
    throw ApiError.conflict(
      'QUOTE_MISMATCH',
      'The parcel weight does not match this fare quote. Request a fresh estimate.',
      { field: 'weightKg', quoted: quoteWeight, requested: orderWeight },
    );
  }

  for (const field of ['pickup', 'dropoff']) {
    const quoted = quote[field];
    const requested = input[field];
    if (
      !requested ||
      Math.abs(Number(quoted.lat) - Number(requested.lat)) > COORDINATE_TOLERANCE ||
      Math.abs(Number(quoted.lng) - Number(requested.lng)) > COORDINATE_TOLERANCE
    ) {
      throw ApiError.conflict(
        'QUOTE_MISMATCH',
        `The ${field} location does not match this fare quote. Request a fresh estimate.`,
        { field },
      );
    }
  }
}

/**
 * Atomically claim a quote for an order. The conditional `usedAt: null`
 * update makes two concurrent order creations with the same quote race-safe:
 * exactly one request wins, and the other receives QUOTE_ALREADY_USED.
 */
export async function claimQuoteForOrder({ quoteId, customerId, input, now = new Date() }) {
  const quote = await Quote.findById(quoteId);
  if (!quote) {
    throw ApiError.notFound('QUOTE_NOT_FOUND', 'Quote not found');
  }

  if (!sameId(quote.customer, customerId)) {
    throw ApiError.forbidden('QUOTE_ACCESS_DENIED', 'This quote belongs to another customer');
  }

  if (quote.usedAt || quote.expiresAt.getTime() <= now.getTime()) {
    throw quoteUnavailableError(quote, now);
  }

  assertQuoteMatchesOrder(quote, input);

  const claimed = await Quote.findOneAndUpdate(
    {
      _id: quote._id,
      customer: customerId,
      usedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } },
    { returnDocument: 'after', runValidators: true },
  );

  if (!claimed) {
    const latest = await Quote.findById(quote._id);
    if (!latest) {
      throw ApiError.notFound('QUOTE_NOT_FOUND', 'Quote not found');
    }
    throw quoteUnavailableError(latest, now);
  }

  const snapshot = claimed.toJSON();
  return {
    quoteId: claimed._id,
    customerId: claimed.customer,
    serviceType: claimed.serviceType,
    parcelWeightKg: claimed.parcelWeightKg,
    route: snapshot.route,
    pricing: snapshot.pricing,
  };
}

// Best-effort rollback if order persistence fails after claiming a quote.
export async function releaseQuoteClaim(quoteId) {
  if (!quoteId) return;
  await Quote.updateOne({ _id: quoteId, order: null }, { $set: { usedAt: null } });
}

export async function attachQuoteToOrder(quoteId, orderId) {
  if (!quoteId) return;
  await Quote.updateOne({ _id: quoteId }, { $set: { order: orderId } });
}


export async function invalidateFareCache() {
  // Pricing catalog is in-memory merged; fare quotes are stored in DB.
  // Clear any cached catalog/estimate keys if present.
  try {
    const { deleteByPrefix } = await import('./cache.service.js');
    if (typeof deleteByPrefix === 'function') await deleteByPrefix('fare:');
  } catch {}
}

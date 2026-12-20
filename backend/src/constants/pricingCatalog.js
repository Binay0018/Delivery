/**
 * Server-authoritative service catalog and fare rates for Indian city deliveries.
 *
 * All amounts are in Indian rupees (INR) as displayed to users. Pricing code
 * converts each rate to integer paise before arithmetic so money is never
 * calculated with floating point rounding drift.
 *
 * Phase 1 keeps the catalog in code so every deployment is deterministic and
 * works without any external credentials. A future admin catalog editor can
 * replace this module while preserving the same `pricing` snapshot shape on
 * quotes and orders.
 */
export const CURRENCY = 'INR';
export const CATALOG_VERSION = 'phase1-2026-01';
export const DEFAULT_SERVICE_TYPE = 'two_wheeler';

export const SERVICE_CATALOG = Object.freeze([
  Object.freeze({
    id: 'two_wheeler',
    name: 'Two-wheeler',
    description: 'Quick bike delivery for documents, food and small parcels.',
    capacityKg: 20,
    baseFare: 30,
    includedKm: 3,
    perKm: 12,
    perMinute: 1,
    minimumFare: 45,
    platformFee: 5,
    gstRate: 0.05,
  }),
  Object.freeze({
    id: 'three_wheeler',
    name: 'Three-wheeler',
    description: 'Auto goods carrier for medium parcels and small moves.',
    capacityKg: 500,
    baseFare: 90,
    includedKm: 3,
    perKm: 22,
    perMinute: 1.5,
    minimumFare: 120,
    platformFee: 10,
    gstRate: 0.05,
  }),
  Object.freeze({
    id: 'mini_truck',
    name: 'Mini truck',
    description: 'Tata Ace-style mini truck for furniture and bulk boxes.',
    capacityKg: 750,
    baseFare: 180,
    includedKm: 5,
    perKm: 28,
    perMinute: 2,
    minimumFare: 250,
    platformFee: 15,
    gstRate: 0.05,
  }),
  Object.freeze({
    id: 'pickup_truck',
    name: 'Pickup truck',
    description: 'Large pickup for heavier commercial loads up to 1,500 kg.',
    capacityKg: 1500,
    baseFare: 300,
    includedKm: 5,
    perKm: 38,
    perMinute: 2.5,
    minimumFare: 420,
    platformFee: 20,
    gstRate: 0.05,
  }),
]);

export const SERVICE_TYPE_IDS = Object.freeze(SERVICE_CATALOG.map((service) => service.id));

export const MAX_SERVICE_CAPACITY_KG = Math.max(
  ...SERVICE_CATALOG.map((service) => service.capacityKg),
);

const overrides = new Map();
let lastLoadedAt = 0;
const overrideTtlMs = () => {
  const sec = Number(process.env.VEHICLE_TYPE_OVERRIDE_TTL_SECONDS || 30);
  return (Number.isFinite(sec) && sec >= 0 ? sec : 30) * 1000;
};

export function applyVehicleTypeOverride(key, patch) {
  const base = SERVICE_CATALOG.find((s) => s.id === key);
  if (!base) return null;
  const merged = { ...base, ...patch, id: key };
  overrides.set(key, Object.freeze(merged));
  return overrides.get(key);
}
export function getVehicleTypeOverride(key) { return overrides.get(key) || null; }
export function clearVehicleTypeOverrides() { overrides.clear(); lastLoadedAt = 0; }
export function markVehicleTypeOverridesLoaded() { lastLoadedAt = Date.now(); }

export async function loadVehicleTypeOverrides({ force = false } = {}) {
  const ttl = overrideTtlMs();
  const now = Date.now();
  if (!force && lastLoadedAt && (ttl === 0 || now - lastLoadedAt < ttl)) return { loaded: false };
  const { VehicleTypeConfig } = await import('../models/vehicleTypeConfig.model.js');
  const rows = await VehicleTypeConfig.find().lean();
  overrides.clear();
  for (const row of rows) {
    if (!row?.key) continue;
    const base = SERVICE_CATALOG.find((s) => s.id === row.key);
    if (!base) continue;
    const merged = { ...base, ...row, id: row.key };
    overrides.set(row.key, Object.freeze(merged));
  }
  lastLoadedAt = Date.now();
  return { loaded: true, count: rows.length };
}

function mergedDef(service) {
  return overrides.get(service.id) || service;
}

export function findServiceDefinition(serviceType) {
  const base = SERVICE_CATALOG.find((service) => service.id === serviceType) ?? null;
  return base ? mergedDef(base) : null;
}

export function listServiceDefinitions() {
  return SERVICE_CATALOG.map(mergedDef);
}

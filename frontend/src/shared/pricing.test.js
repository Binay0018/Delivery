import { describe, expect, it } from 'vitest';
import {
  buildOrderPayload,
  buildQuotePayload,
  chooseServiceForWeight,
  isQuoteExpired,
  normalizeWeightKg,
  serviceFitsWeight,
} from './pricing.js';

const SERVICES = [
  { id: 'two_wheeler', capacityKg: 20 },
  { id: 'three_wheeler', capacityKg: 500 },
  { id: 'mini_truck', capacityKg: 750 },
  { id: 'pickup_truck', capacityKg: 1500 },
];

const PICKUP = { address: ' 12 MG Road, Bengaluru ', lat: 12.9716, lng: 77.5946 };
const DROPOFF = { address: ' 45 Church Street, Bengaluru ', lat: 12.9756, lng: 77.6036 };

describe('booking and pricing payload helpers', () => {
  it('normalizes optional parcel weights and vehicle fitting', () => {
    expect(normalizeWeightKg('')).toBeNull();
    expect(normalizeWeightKg(null)).toBeNull();
    expect(normalizeWeightKg('1.5')).toBe(1.5);
    expect(normalizeWeightKg('abc')).toBeNull();

    expect(serviceFitsWeight({ capacityKg: 20 }, null)).toBe(true);
    expect(serviceFitsWeight({ capacityKg: 20 }, 20)).toBe(true);
    expect(serviceFitsWeight({ capacityKg: 20 }, 21)).toBe(false);
    expect(serviceFitsWeight(null, 1)).toBe(false);
  });

  it('chooses the smallest vehicle that fits the parcel weight', () => {
    expect(chooseServiceForWeight(SERVICES, '')).toBe('two_wheeler');
    expect(chooseServiceForWeight(SERVICES, 5)).toBe('two_wheeler');
    expect(chooseServiceForWeight(SERVICES, 21)).toBe('three_wheeler');
    expect(chooseServiceForWeight(SERVICES, 600)).toBe('mini_truck');
    expect(chooseServiceForWeight(SERVICES, 5000)).toBe('pickup_truck');
    expect(chooseServiceForWeight([], 5, 'mini_truck')).toBe('mini_truck');
  });

  it('builds a quote payload without trusting any client amount', () => {
    const payload = buildQuotePayload({
      pickup: PICKUP,
      dropoff: DROPOFF,
      serviceType: 'mini_truck',
      weightKg: '250',
    });

    expect(payload).toEqual({
      pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
      dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
      serviceType: 'mini_truck',
      weightKg: 250,
    });
    expect(payload).not.toHaveProperty('total');
    expect(payload).not.toHaveProperty('pricing');

    const lightPayload = buildQuotePayload({
      pickup: { address: '', lat: 1, lng: 2 },
      dropoff: { lat: 3, lng: 4 },
      serviceType: 'two_wheeler',
      weightKg: '',
    });
    expect(lightPayload).toEqual({
      pickup: { lat: 1, lng: 2 },
      dropoff: { lat: 3, lng: 4 },
      serviceType: 'two_wheeler',
    });
  });

  it('builds an order payload that references the quote and never sends a fare', () => {
    const payload = buildOrderPayload({
      pickup: PICKUP,
      dropoff: DROPOFF,
      serviceType: 'two_wheeler',
      quoteId: 'a'.repeat(24),
      recipient: { name: ' Ravi Kumar ', phone: ' +91 98765 43210 ' },
      parcel: { description: ' Documents envelope ', weightKg: '0.5' },
      notes: '  Call on arrival  ',
    });

    expect(payload).toEqual({
      pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
      dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
      recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
      parcel: { description: 'Documents envelope', weightKg: 0.5 },
      serviceType: 'two_wheeler',
      quoteId: 'a'.repeat(24),
      notes: 'Call on arrival',
    });
    expect(payload).not.toHaveProperty('total');
    expect(payload).not.toHaveProperty('pricing');

    const minimal = buildOrderPayload({
      pickup: PICKUP,
      dropoff: DROPOFF,
      recipient: { name: 'Ravi', phone: '9876543210' },
      parcel: { description: 'Box', weightKg: '' },
      notes: '   ',
    });
    expect(minimal.parcel).toEqual({ description: 'Box' });
    expect(minimal).not.toHaveProperty('notes');
    expect(minimal).not.toHaveProperty('quoteId');
  });

  it('detects expired quotes', () => {
    const now = Date.UTC(2026, 0, 1, 12, 0, 0);
    expect(isQuoteExpired({ expiresAt: new Date(now + 60_000).toISOString() }, now)).toBe(false);
    expect(isQuoteExpired({ expiresAt: new Date(now - 1).toISOString() }, now)).toBe(true);
    expect(isQuoteExpired({ expiresAt: 'not-a-date' }, now)).toBe(true);
    expect(isQuoteExpired(null, now)).toBe(true);
  });
});

import bcrypt from 'bcryptjs';
import { ROLES } from '../src/constants/roles.js';
import { Order } from '../src/models/order.model.js';
import { Quote } from '../src/models/quote.model.js';
import { User } from '../src/models/user.model.js';
import { createNominatimGeocoderProvider } from '../src/providers/adapters/geocoder.providers.js';
import { buildHaversineRoute } from '../src/providers/adapters/routing.providers.js';
import { searchPlaces } from '../src/services/geocoding.service.js';
import { calculateFare, getRouteEstimate } from '../src/services/pricing.service.js';
import { clearExternalHttpCache } from '../src/services/externalHttp.service.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';

const PICKUP = { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 };
const DROPOFF = { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 };

async function createUser({ name = 'Test User', email, role = ROLES.CUSTOMER }) {
  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 4);
  return User.create({ name, email, passwordHash, role });
}

async function loginAs(email, password = DEFAULT_PASSWORD) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

function validOrder(overrides = {}) {
  return {
    pickup: PICKUP,
    dropoff: DROPOFF,
    recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
    parcel: { description: 'Small electronics box', weightKg: 1.5 },
    notes: 'Call on arrival',
    ...overrides,
  };
}

function quotePayload(overrides = {}) {
  return {
    pickup: PICKUP,
    dropoff: DROPOFF,
    serviceType: 'two_wheeler',
    weightKg: 1.5,
    ...overrides,
  };
}

function createOrderAs(token, body) {
  return api().post('/api/v1/orders').set(bearer(token)).send(body);
}

async function getFreshQuote(token, body = quotePayload()) {
  const res = await api()
    .post('/api/v1/pricing/quote')
    .set(bearer(token))
    .send(body);
  expect(res.status).toBe(201);
  return res.body.data.quote;
}

describe('Pricing catalog, fare calculation, geocoding and quotes', () => {
  beforeAll(connectTestDb);
  afterEach(clearTestDb);
  afterAll(disconnectTestDb);

  test('catalog is public and exposes the server-authoritative vehicle rates', async () => {
    const res = await api().get('/api/v1/catalog/services');

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      currency: 'INR',
      defaultServiceType: 'two_wheeler',
    });
    expect(res.body.data.services.map((service) => service.id)).toEqual([
      'two_wheeler',
      'three_wheeler',
      'mini_truck',
      'pickup_truck',
    ]);
    expect(res.body.data.services[0]).toMatchObject({
      name: 'Two-wheeler',
      capacityKg: 20,
      baseFare: 30,
      includedKm: 3,
      perKm: 12,
      perMinute: 1,
      minimumFare: 45,
      platformFee: 5,
      gstRate: 0.05,
    });
  });

  test('calculateFare applies minimum fare, distance/time charges, platform fee and GST in paise', () => {
    const short = calculateFare({
      serviceType: 'two_wheeler',
      distanceMeters: 1000,
      durationSeconds: 120,
      weightKg: 1.5,
    });

    expect(short).toMatchObject({
      serviceType: 'two_wheeler',
      serviceName: 'Two-wheeler',
      currency: 'INR',
      baseFare: 30,
      billableDistanceKm: 0,
      distanceCharge: 0,
      timeCharge: 2,
      minimumFareApplied: true,
      minimumFareAdjustment: 13,
      fareSubtotal: 45,
      platformFee: 5,
      gstRate: 0.05,
      total: 53,
    });
    expect(short.totalPaise % 100).toBe(0);
    expect(short.fareSubtotal + short.platformFee + short.gstAmount).toBe(short.total);

    const longer = calculateFare({
      serviceType: 'two_wheeler',
      distanceMeters: 10_000,
      durationSeconds: 900,
      weightKg: 1.5,
    });

    expect(longer).toMatchObject({
      billableDistanceKm: 7,
      distanceCharge: 84,
      timeCharge: 15,
      minimumFareApplied: false,
      minimumFareAdjustment: 0,
      fareSubtotal: 129,
      platformFee: 5,
      total: 141,
    });
    expect(longer.totalPaise % 100).toBe(0);

    const truck = calculateFare({
      serviceType: 'mini_truck',
      distanceMeters: 12_000,
      durationSeconds: 1800,
      weightKg: 600,
    });

    expect(truck).toMatchObject({
      baseFare: 180,
      billableDistanceKm: 7,
      distanceCharge: 196,
      timeCharge: 60,
      fareSubtotal: 436,
      platformFee: 15,
      total: 474,
    });
    expect(truck.totalPaise % 100).toBe(0);
  });

  test('calculateFare rejects unknown vehicles and parcels above vehicle capacity', () => {
    expect(() =>
      calculateFare({
        serviceType: 'rocket',
        distanceMeters: 1000,
        durationSeconds: 60,
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_SERVICE_TYPE', statusCode: 400 }));

    expect(() =>
      calculateFare({
        serviceType: 'two_wheeler',
        distanceMeters: 1000,
        durationSeconds: 60,
        weightKg: 21,
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'PARCEL_TOO_HEAVY',
        statusCode: 400,
        details: { serviceType: 'two_wheeler', capacityKg: 20, weightKg: 21 },
      }),
    );
  });

  test('local routing is deterministic and live routing failures fall back to haversine', async () => {
    const local = buildHaversineRoute(PICKUP, DROPOFF);
    expect(local).toMatchObject({
      provider: 'haversine',
      mode: 'local',
      fallbackUsed: false,
    });
    expect(local.distanceMeters).toBeGreaterThan(0);
    expect(local.durationSeconds).toBeGreaterThan(0);
    expect(buildHaversineRoute(PICKUP, DROPOFF)).toEqual(local);

    const liveProvider = {
      selected: 'osrm',
      mode: 'live',
      adapter: {
        async getRoute() {
          return {
            distanceMeters: 4321.4,
            durationSeconds: 615.2,
            provider: 'osrm',
            mode: 'live',
          };
        },
      },
    };
    const live = await getRouteEstimate({
      from: PICKUP,
      to: DROPOFF,
      routingProvider: liveProvider,
    });
    expect(live).toEqual({
      distanceMeters: 4321,
      durationSeconds: 615,
      provider: 'osrm',
      mode: 'live',
      fallbackUsed: false,
    });

    const warnings = [];
    const failingProvider = {
      selected: 'osrm',
      mode: 'live',
      adapter: {
        async getRoute() {
          throw new Error('OSRM unreachable');
        },
      },
    };
    const fallback = await getRouteEstimate({
      from: PICKUP,
      to: DROPOFF,
      routingProvider: failingProvider,
      logger: { warn: (message) => warnings.push(message) },
    });
    expect(fallback).toMatchObject({
      provider: 'haversine',
      mode: 'local',
      fallbackUsed: true,
      distanceMeters: local.distanceMeters,
      durationSeconds: local.durationSeconds,
    });
    expect(warnings).toHaveLength(1);
  });

  test('geocoding endpoints require auth, validate input and use the local provider by default', async () => {
    const anonymous = await api().get('/api/v1/geo/search?q=MG%20Road');
    expect(anonymous.status).toBe(401);

    await createUser({ email: 'geo-customer@example.com' });
    await createUser({ email: 'geo-driver@example.com', role: ROLES.DRIVER });
    const customerToken = await loginAs('geo-customer@example.com');
    const driverToken = await loginAs('geo-driver@example.com');

    const search = await api()
      .get('/api/v1/geo/search?q=MG%20Road&limit=3')
      .set(bearer(customerToken));
    expect(search.status).toBe(200);
    expect(search.body.data).toMatchObject({
      provider: 'local',
      mode: 'local',
      fallbackUsed: false,
    });
    expect(search.body.data.places.length).toBeGreaterThan(0);
    expect(search.body.data.places[0]).toMatchObject({
      source: 'local',
      lat: expect.any(Number),
      lng: expect.any(Number),
    });

    const shortQuery = await api()
      .get('/api/v1/geo/search?q=M')
      .set(bearer(customerToken));
    expect(shortQuery.status).toBe(400);

    const driverSearch = await api()
      .get('/api/v1/geo/search?q=Indiranagar')
      .set(bearer(driverToken));
    expect(driverSearch.status).toBe(200);
    expect(driverSearch.body.data.places[0].label).toContain('Indiranagar');

    const reverse = await api()
      .get('/api/v1/geo/reverse?lat=12.9752&lng=77.6036')
      .set(bearer(customerToken));
    expect(reverse.status).toBe(200);
    expect(reverse.body.data).toMatchObject({
      provider: 'local',
      fallbackUsed: false,
      place: {
        label: expect.stringContaining('Church Street'),
        source: 'local',
      },
    });

    const invalidReverse = await api()
      .get('/api/v1/geo/reverse?lat=120&lng=77.6036')
      .set(bearer(customerToken));
    expect(invalidReverse.status).toBe(400);
  });

  test('live geocoder failures fall back to the bundled local dataset', async () => {
    const warnings = [];
    const failingProvider = {
      selected: 'nominatim',
      mode: 'live',
      adapter: {
        async search() {
          throw new Error('Nominatim unavailable');
        },
      },
    };

    const result = await searchPlaces({
      query: 'MG Road',
      limit: 5,
      geocoderProvider: failingProvider,
      logger: { warn: (message) => warnings.push(message), error: () => {} },
    });

    expect(result).toMatchObject({
      provider: 'local',
      mode: 'local',
      fallbackUsed: true,
    });
    expect(result.places.length).toBeGreaterThan(0);
    expect(warnings).toHaveLength(1);
  });

  test('Nominatim adapter sends its policy User-Agent and caches repeat searches', async () => {
    const originalFetch = global.fetch;
    const calls = [];
    global.fetch = async (url, options) => {
      calls.push({ url: String(url), headers: options.headers });
      return new Response(
        JSON.stringify([
          {
            place_id: 101,
            lat: '12.9756',
            lon: '77.6068',
            display_name: 'MG Road, Bengaluru, Karnataka, India',
          },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    try {
      clearExternalHttpCache();
      const provider = createNominatimGeocoderProvider({
        NOMINATIM_BASE_URL: 'https://nominatim.example',
        NOMINATIM_USER_AGENT: 'BhejoDost/1.0 (ops@example.com)',
      });

      const first = await provider.search('MG Road', { limit: 3 });
      const cached = await provider.search('mg road', { limit: 3 });

      expect(calls).toHaveLength(1);
      expect(calls[0].url).toContain('/search?');
      expect(calls[0].url).toContain('countrycodes=in');
      expect(calls[0].url).toContain('limit=3');
      expect(calls[0].headers['User-Agent']).toBe('BhejoDost/1.0 (ops@example.com)');
      expect(first).toEqual(cached);
      expect(first[0]).toMatchObject({
        id: '101',
        label: 'MG Road, Bengaluru, Karnataka, India',
        lat: 12.9756,
        lng: 77.6068,
        source: 'nominatim',
      });
    } finally {
      global.fetch = originalFetch;
      clearExternalHttpCache();
    }
  });

  test('quotes are customer-only, server-priced and reject client-supplied amount fields', async () => {
    await createUser({ email: 'quote-customer@example.com' });
    await createUser({ email: 'quote-driver@example.com', role: ROLES.DRIVER });
    await createUser({ email: 'quote-admin@example.com', role: ROLES.ADMIN });
    const customerToken = await loginAs('quote-customer@example.com');
    const driverToken = await loginAs('quote-driver@example.com');
    const adminToken = await loginAs('quote-admin@example.com');

    const anonymous = await api().post('/api/v1/pricing/quote').send(quotePayload());
    expect(anonymous.status).toBe(401);

    const driverAttempt = await api()
      .post('/api/v1/pricing/quote')
      .set(bearer(driverToken))
      .send(quotePayload());
    expect(driverAttempt.status).toBe(403);

    const adminAttempt = await api()
      .post('/api/v1/pricing/quote')
      .set(bearer(adminToken))
      .send(quotePayload());
    expect(adminAttempt.status).toBe(403);

    const tampered = await api()
      .post('/api/v1/pricing/quote')
      .set(bearer(customerToken))
      .send({ ...quotePayload(), total: 1 });
    expect(tampered.status).toBe(400);

    const tooHeavy = await api()
      .post('/api/v1/pricing/quote')
      .set(bearer(customerToken))
      .send(quotePayload({ weightKg: 21 }));
    expect(tooHeavy.status).toBe(400);
    expect(tooHeavy.body.error.code).toBe('PARCEL_TOO_HEAVY');

    const quote = await getFreshQuote(customerToken);
    expect(quote).toMatchObject({
      serviceType: 'two_wheeler',
      parcelWeightKg: 1.5,
      route: {
        provider: 'haversine',
        mode: 'local',
        fallbackUsed: false,
        distanceMeters: expect.any(Number),
        durationSeconds: expect.any(Number),
      },
      pricing: {
        serviceType: 'two_wheeler',
        serviceName: 'Two-wheeler',
        currency: 'INR',
        total: expect.any(Number),
      },
    });
    expect(new Date(quote.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const stored = await Quote.findById(quote.id);
    expect(stored).not.toBeNull();
    expect(stored.customer.toString()).toMatch(/^[a-f0-9]{24}$/);
    expect(stored.usedAt).toBeNull();
    expect(stored.pricing.total).toBe(quote.pricing.total);
  });

  test('order creation redeems a matching quote once and stores the pricing snapshot', async () => {
    await createUser({ email: 'redeem-customer@example.com' });
    const token = await loginAs('redeem-customer@example.com');
    const quote = await getFreshQuote(token);

    const body = {
      ...validOrder(),
      serviceType: 'two_wheeler',
      quoteId: quote.id,
    };
    // Client-supplied pricing/status/driver fields are rejected by strict Zod.
    const tampered = await createOrderAs(token, { ...body, total: 1 });
    expect(tampered.status).toBe(400);

    const res = await createOrderAs(token, body);
    expect(res.status).toBe(201);
    const order = res.body.data.order;
    expect(order).toMatchObject({
      serviceType: 'two_wheeler',
      pricing: {
        serviceType: 'two_wheeler',
        serviceName: 'Two-wheeler',
        total: quote.pricing.total,
      },
      route: {
        distanceMeters: quote.route.distanceMeters,
        durationSeconds: quote.route.durationSeconds,
        provider: 'haversine',
        fallbackUsed: false,
      },
    });

    const storedQuote = await Quote.findById(quote.id);
    expect(storedQuote.usedAt).toBeInstanceOf(Date);
    expect(storedQuote.order.toString()).toBe(order.id);

    const replay = await createOrderAs(token, body);
    expect(replay.status).toBe(409);
    expect(replay.body.error.code).toBe('QUOTE_ALREADY_USED');
    expect(await Order.countDocuments({})).toBe(1);
  });

  test('quotes enforce ownership, route/vehicle/weight matching and expiry', async () => {
    await createUser({ email: 'owner@example.com' });
    await createUser({ email: 'other@example.com' });
    const ownerToken = await loginAs('owner@example.com');
    const otherToken = await loginAs('other@example.com');
    const quote = await getFreshQuote(ownerToken);

    const bodyWithQuote = {
      ...validOrder(),
      serviceType: 'two_wheeler',
      quoteId: quote.id,
    };

    const otherCustomer = await createOrderAs(otherToken, bodyWithQuote);
    expect(otherCustomer.status).toBe(403);
    expect(otherCustomer.body.error.code).toBe('QUOTE_ACCESS_DENIED');

    const wrongVehicle = await createOrderAs(ownerToken, {
      ...bodyWithQuote,
      serviceType: 'mini_truck',
    });
    expect(wrongVehicle.status).toBe(409);
    expect(wrongVehicle.body.error.code).toBe('QUOTE_MISMATCH');

    const wrongWeight = await createOrderAs(ownerToken, {
      ...bodyWithQuote,
      parcel: { description: 'Small electronics box', weightKg: 2 },
    });
    expect(wrongWeight.status).toBe(409);
    expect(wrongWeight.body.error.code).toBe('QUOTE_MISMATCH');

    const wrongDropoff = await createOrderAs(ownerToken, {
      ...bodyWithQuote,
      dropoff: { ...DROPOFF, lat: DROPOFF.lat + 0.001 },
    });
    expect(wrongDropoff.status).toBe(409);
    expect(wrongDropoff.body.error.code).toBe('QUOTE_MISMATCH');

    // Failed mismatch checks must not consume the quote.
    const stillAvailable = await Quote.findById(quote.id);
    expect(stillAvailable.usedAt).toBeNull();

    await Quote.updateOne({ _id: quote.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await createOrderAs(ownerToken, bodyWithQuote);
    expect(expired.status).toBe(409);
    expect(expired.body.error.code).toBe('QUOTE_EXPIRED');
    expect(await Order.countDocuments({})).toBe(0);
  });

  test('two concurrent orders cannot redeem the same quote', async () => {
    await createUser({ email: 'race@example.com' });
    const token = await loginAs('race@example.com');
    const quote = await getFreshQuote(token);
    const body = {
      ...validOrder(),
      serviceType: 'two_wheeler',
      quoteId: quote.id,
    };

    const results = await Promise.all([createOrderAs(token, body), createOrderAs(token, body)]);
    const statuses = results.map((res) => res.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const loser = results.find((res) => res.status === 409);
    expect(loser.body.error.code).toBe('QUOTE_ALREADY_USED');
    expect(await Order.countDocuments({})).toBe(1);

    const storedQuote = await Quote.findById(quote.id);
    expect(storedQuote.usedAt).toBeInstanceOf(Date);
    expect(storedQuote.order).not.toBeNull();
  });

  test('order creation without a quote still computes fares server-side from the catalog', async () => {
    await createUser({ email: 'direct@example.com' });
    const token = await loginAs('direct@example.com');

    const missingCoords = await createOrderAs(token, {
      ...validOrder(),
      pickup: { address: 'No coordinates here' },
    });
    expect(missingCoords.status).toBe(400);

    const defaultOrder = await createOrderAs(token, validOrder());
    expect(defaultOrder.status).toBe(201);
    expect(defaultOrder.body.data.order).toMatchObject({
      serviceType: 'two_wheeler',
      pricing: {
        serviceType: 'two_wheeler',
        serviceName: 'Two-wheeler',
        currency: 'INR',
        total: expect.any(Number),
      },
      route: {
        provider: 'haversine',
        mode: 'local',
        fallbackUsed: false,
      },
    });

    const truckOrder = await createOrderAs(
      token,
      validOrder({
        serviceType: 'mini_truck',
        parcel: { description: 'Dining table', weightKg: 600 },
      }),
    );
    expect(truckOrder.status).toBe(201);
    expect(truckOrder.body.data.order).toMatchObject({
      serviceType: 'mini_truck',
      pricing: {
        serviceType: 'mini_truck',
        serviceName: 'Mini truck',
      },
    });

    const tooHeavy = await createOrderAs(
      token,
      validOrder({
        serviceType: 'two_wheeler',
        parcel: { description: 'Heavy crate', weightKg: 25 },
      }),
    );
    expect(tooHeavy.status).toBe(400);
    expect(tooHeavy.body.error.code).toBe('PARCEL_TOO_HEAVY');
  });
});

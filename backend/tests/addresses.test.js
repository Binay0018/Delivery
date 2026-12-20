import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api, registerUser } from './helpers/http.js';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

const ADDRESSES = '/api/v1/auth/addresses';

async function createCustomer(email = 'addresses@example.com') {
  await registerUser({ name: 'Address Tester', email });
  const res = await api()
    .post('/api/v1/auth/login')
    .send({ email, password: DEFAULT_PASSWORD });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

function bearer(token) {
  return { Authorization: `Bearer ${token}` };
}

describe('GET and POST /api/v1/auth/addresses', () => {
  test('GET requires authentication (401)', async () => {
    const res = await api().get(ADDRESSES);
    expect(res.status).toBe(401);
  });

  test('POST requires authentication (401)', async () => {
    const res = await api().post(ADDRESSES).send({ address: '123 Test Street' });
    expect(res.status).toBe(401);
  });

  test('rejects an address shorter than 3 characters (400)', async () => {
    const token = await createCustomer();
    const res = await api()
      .post(ADDRESSES)
      .set(bearer(token))
      .send({ address: 'Ab' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('rejects lat without lng (400)', async () => {
    const token = await createCustomer();
    const res = await api()
      .post(ADDRESSES)
      .set(bearer(token))
      .send({ address: '123 Test Street', lat: 12.97 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('rejects an out-of-range lat (400)', async () => {
    const token = await createCustomer();
    const res = await api()
      .post(ADDRESSES)
      .set(bearer(token))
      .send({ address: '123 Test Street', lat: 120, lng: 77.6 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('saves a valid address and returns it on read', async () => {
    const token = await createCustomer();

    const saved = await api()
      .post(ADDRESSES)
      .set(bearer(token))
      .send({ label: 'Home', address: '123 Test Street', lat: 12.9716, lng: 77.5946 });
    expect(saved.status).toBe(200);
    expect(saved.body.data.addresses).toHaveLength(1);

    const listed = await api().get(ADDRESSES).set(bearer(token));
    expect(listed.status).toBe(200);
    expect(listed.body.data.addresses).toHaveLength(1);
    expect(listed.body.data.addresses[0]).toMatchObject({
      label: 'Home',
      address: '123 Test Street',
      lat: 12.9716,
      lng: 77.5946,
    });
  });

  test('deduplicates the same address', async () => {
    const token = await createCustomer();
    const payload = { label: 'Home', address: '1 Duplicate Lane', lat: 12.97, lng: 77.6 };

    await api().post(ADDRESSES).set(bearer(token)).send(payload);
    await api().post(ADDRESSES).set(bearer(token)).send(payload);

    const listed = await api().get(ADDRESSES).set(bearer(token));
    expect(listed.body.data.addresses).toHaveLength(1);
  });

  test('caps saved addresses at 10', async () => {
    const token = await createCustomer();
    for (let i = 0; i < 12; i += 1) {
      await api()
        .post(ADDRESSES)
        .set(bearer(token))
        .send({ label: `Place ${i}`, address: `Address ${i}`, lat: 12.97, lng: 77.6 });
    }

    const listed = await api().get(ADDRESSES).set(bearer(token));
    expect(listed.body.data.addresses).toHaveLength(10);
  });

  test('a user cannot read another user addresses', async () => {
    const firstToken = await createCustomer('first@example.com');
    const secondToken = await createCustomer('second@example.com');

    await api()
      .post(ADDRESSES)
      .set(bearer(firstToken))
      .send({ label: 'Mine', address: 'First Street 1', lat: 12.97, lng: 77.6 });

    const secondList = await api().get(ADDRESSES).set(bearer(secondToken));
    expect(secondList.status).toBe(200);
    expect(secondList.body.data.addresses).toHaveLength(0);

    const firstList = await api().get(ADDRESSES).set(bearer(firstToken));
    expect(firstList.body.data.addresses).toHaveLength(1);
  });
});

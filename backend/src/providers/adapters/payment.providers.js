import { ExternalServiceError, requestExternal } from '../../services/externalHttp.service.js';

export function createMockPaymentProvider() {
  return {
    mode: 'mock',
    name: 'mock',
    async ping() {
      return {
        ok: true,
        detail: 'mock payment gateway ready (no network call; signed mock webhooks)',
      };
    },
  };
}

export function createRazorpayProvider(config) {
  return {
    mode: 'live',
    name: 'razorpay',
    async ping() {
      const keyId = config.RAZORPAY_KEY_ID;
      const keySecret = config.RAZORPAY_KEY_SECRET;
      const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

      const response = await requestExternal(
        'https://api.razorpay.com/v1/payments?count=1',
        {
          headers: {
            Authorization: `Basic ${auth}`,
            Accept: 'application/json',
          },
          timeoutMs: 7000,
          retries: 1,
          serviceName: 'Razorpay',
        },
      );

      const payload = response.json();
      if (typeof payload?.count !== 'number' && !Array.isArray(payload?.items)) {
        throw new ExternalServiceError('Razorpay returned an unexpected response shape', {
          service: 'Razorpay',
          status: response.status,
        });
      }

      return {
        ok: true,
        detail: `Razorpay API reachable (${payload.count ?? payload.items.length} recent payment(s) visible)`,
      };
    },
  };
}

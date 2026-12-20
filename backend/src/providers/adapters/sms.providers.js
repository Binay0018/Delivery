import { ExternalServiceError, requestExternal } from '../../services/externalHttp.service.js';
import { MessageOutbox } from '../../models/messageOutbox.model.js';

export function createMockSmsProvider() {
  return {
    mode: 'mock',
    name: 'mock',
    async ping() {
      return {
        ok: true,
        detail: 'mock SMS ready (OTPs logged and stored in message outbox)',
      };
    },
    async sendOtp({ to, code, purpose, orderNumber }) {
      const isProd = process.env.NODE_ENV === 'production';
      const safeCode = isProd ? '[redacted]' : code;
      const body = `BhejoDost ${purpose} OTP for ${orderNumber}: ${safeCode}. Share only with the driver at ${purpose}.`;
      console.log(`[sms:mock] ${body}`);
      await MessageOutbox.create({
        channel: 'sms',
        provider: 'mock',
        to: to || null,
        body,
        meta: { purpose, orderNumber, code: safeCode },
      }).catch(() => {});
      return { ok: true, provider: 'mock', messageId: `mock_sms_${Date.now()}` };
    },
  };
}

export function createTwilioSmsProvider(config) {
  return {
    mode: 'live',
    name: 'twilio',
    async ping() {
      const sid = config.TWILIO_ACCOUNT_SID;
      const auth = Buffer.from(
        `${sid}:${config.TWILIO_AUTH_TOKEN}`,
      ).toString('base64');

      const response = await requestExternal(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`,
        {
          headers: {
            Authorization: `Basic ${auth}`,
            Accept: 'application/json',
          },
          timeoutMs: 7000,
          retries: 1,
          serviceName: 'Twilio',
        },
      );

      const payload = response.json();
      if (payload?.sid !== sid) {
        throw new ExternalServiceError('Twilio returned an unexpected account payload', {
          service: 'Twilio',
          status: response.status,
        });
      }

      return {
        ok: true,
        detail: `Twilio account "${payload.friendly_name || payload.sid}" reachable (status: ${payload.status || 'unknown'})`,
      };
    },
  };
}

export function createMsg91SmsProvider(config) {
  return {
    mode: 'live',
    name: 'msg91',
    async ping() {
      const response = await requestExternal('https://control.msg91.com/api/v5/balance', {
        headers: {
          authkey: config.MSG91_AUTH_KEY,
          Accept: 'application/json',
        },
        timeoutMs: 7000,
        retries: 1,
        serviceName: 'MSG91',
      });

      let payload = null;
      try {
        payload = response.json();
      } catch {
        // Some MSG91 endpoints can return text; a 2xx response is still a
        // valid credential/connectivity check for the ping.
      }

      if (payload && String(payload.type || '').toLowerCase() === 'error') {
        throw new ExternalServiceError(
          `MSG91 rejected the request: ${payload.message || 'unknown error'}`,
          { service: 'MSG91', status: response.status },
        );
      }

      return {
        ok: true,
        detail: 'MSG91 balance endpoint reachable with the configured auth key',
      };
    },
  };
}

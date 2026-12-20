import crypto from 'node:crypto';

export function createMockPushProvider() {
  return {
    mode: 'mock',
    name: 'mock',
    async ping() {
      return {
        ok: true,
        detail: 'mock web push ready (attempts logged/persisted, no network call)',
      };
    },
  };
}

export function validateVapidKeys({ publicKey, privateKey, subject }) {
  if (!/^(mailto:|https:\/\/)/i.test(String(subject || ''))) {
    throw new Error('VAPID_SUBJECT must start with mailto: or https://');
  }

  let publicBytes;
  let privateBytes;
  try {
    publicBytes = Buffer.from(publicKey, 'base64url');
    privateBytes = Buffer.from(privateKey, 'base64url');
  } catch {
    throw new Error('VAPID keys must be base64url-encoded');
  }

  if (publicBytes.length !== 65 || publicBytes[0] !== 0x04) {
    throw new Error(
      'VAPID_PUBLIC_KEY must be a 65-byte uncompressed P-256 public key (base64url)',
    );
  }
  if (privateBytes.length !== 32) {
    throw new Error('VAPID_PRIVATE_KEY must be a 32-byte P-256 private key (base64url)');
  }

  const ecdh = crypto.createECDH('prime256v1');
  try {
    ecdh.setPrivateKey(privateBytes);
  } catch {
    throw new Error('VAPID_PRIVATE_KEY is not a valid P-256 private key');
  }

  const derivedPublic = ecdh.getPublicKey();
  if (derivedPublic.length !== publicBytes.length || !derivedPublic.equals(publicBytes)) {
    throw new Error('VAPID_PUBLIC_KEY does not match VAPID_PRIVATE_KEY');
  }

  return true;
}

export function createWebPushProvider(config) {
  return {
    mode: 'live',
    name: 'webpush',
    async ping() {
      validateVapidKeys({
        publicKey: config.VAPID_PUBLIC_KEY,
        privateKey: config.VAPID_PRIVATE_KEY,
        subject: config.VAPID_SUBJECT,
      });
      return {
        ok: true,
        detail: 'VAPID key pair is valid (no external account required)',
      };
    },
  };
}

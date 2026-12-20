import crypto from 'node:crypto';
import { requestExternal } from '../../services/externalHttp.service.js';

export function createLocalStorageProvider() {
  return {
    mode: 'local',
    name: 'local',
    async ping() {
      return {
        ok: true,
        detail: 'local filesystem storage ready (backend uploads directory)',
      };
    },
  };
}

const sha256Hex = (value) => crypto.createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => crypto.createHmac('sha256', key).update(value).digest();

function signS3HeadBucket({ method, url, region, accessKeyId, secretAccessKey, now }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex('');

  const canonicalHeaders =
    `host:${url.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [
    method,
    url.pathname,
    url.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const dateKey = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const regionKey = hmac(dateKey, region);
  const serviceKey = hmac(regionKey, 's3');
  const signingKey = hmac(serviceKey, 'aws4_request');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  return {
    headers: {
      Authorization:
        `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    },
  };
}

export function createS3StorageProvider(config) {
  const endpoint = String(config.S3_ENDPOINT).replace(/\/+$/, '');

  return {
    mode: 'live',
    name: 's3',
    async ping() {
      const url = new URL(`${endpoint}/${encodeURIComponent(config.S3_BUCKET)}`);
      const { headers } = signS3HeadBucket({
        method: 'HEAD',
        url,
        region: config.S3_REGION,
        accessKeyId: config.S3_ACCESS_KEY_ID,
        secretAccessKey: config.S3_SECRET_ACCESS_KEY,
        now: new Date(),
      });

      const response = await requestExternal(url.toString(), {
        method: 'HEAD',
        headers,
        timeoutMs: 7000,
        retries: 1,
        serviceName: 'S3 storage',
      });

      return {
        ok: true,
        detail: `S3 bucket "${config.S3_BUCKET}" reachable (HTTP ${response.status}, region ${config.S3_REGION})`,
      };
    },
  };
}

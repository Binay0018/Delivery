import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../../config/env.js';
import { requestExternal } from '../../services/externalHttp.service.js';

const BACKEND_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

function resolveLocalRoot() {
  return path.isAbsolute(env.UPLOAD_DIR)
    ? env.UPLOAD_DIR
    : path.resolve(BACKEND_ROOT, env.UPLOAD_DIR);
}

function resolveSafeLocalPath(root, key) {
  const normalized = String(key || '').replace(/\\/g, '/');
  const segments = normalized.split('/');

  if (
    !normalized ||
    normalized.startsWith('/') ||
    segments.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        !/^[A-Za-z0-9._-]+$/.test(segment),
    )
  ) {
    throw new Error('Invalid storage object key');
  }

  const fullPath = path.resolve(root, ...segments);
  if (!fullPath.startsWith(`${root}${path.sep}`)) {
    throw new Error('Storage object key escapes the upload directory');
  }
  return fullPath;
}

export function createLocalStorageProvider() {
  const root = resolveLocalRoot();

  return {
    mode: 'local',
    name: 'local',
    async ping() {
      await fs.mkdir(root, { recursive: true });
      await fs.access(root, fs.constants.W_OK);
      return {
        ok: true,
        detail: `local filesystem storage ready (${root})`,
      };
    },
    async putObject({ key, body, contentType }) {
      const fullPath = resolveSafeLocalPath(root, key);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
      await fs.writeFile(fullPath, buffer);
      return {
        key,
        sizeBytes: buffer.length,
        contentType: contentType || 'application/octet-stream',
        provider: 'local',
      };
    },
    async getObject({ key }) {
      const fullPath = resolveSafeLocalPath(root, key);
      const body = await fs.readFile(fullPath);
      return { body, sizeBytes: body.length };
    },
    async deleteObject({ key }) {
      const fullPath = resolveSafeLocalPath(root, key);
      try {
        await fs.unlink(fullPath);
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
      return { deleted: true };
    },
  };
}

const sha256Hex = (value) => crypto.createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => crypto.createHmac('sha256', key).update(value).digest();

function canonicalQueryString(url) {
  const entries = [...url.searchParams.entries()].sort(([keyA, valueA], [keyB, valueB]) => {
    if (keyA !== keyB) return keyA < keyB ? -1 : 1;
    return valueA < valueB ? -1 : valueA > valueB ? 1 : 0;
  });

  return entries
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key).replace(/%20/g, '%20')}=${encodeURIComponent(value).replace(/%20/g, '%20')}`,
    )
    .join('&');
}

function signS3Request({
  method,
  url,
  region,
  accessKeyId,
  secretAccessKey,
  now,
  payloadHash = sha256Hex(''),
  extraHeaders = {},
}) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const headersToSign = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };

  for (const [name, value] of Object.entries(extraHeaders)) {
    if (value !== undefined && value !== null) {
      headersToSign[name.toLowerCase()] = String(value).trim();
    }
  }

  const signedHeaderNames = Object.keys(headersToSign).sort();
  const canonicalHeaders = signedHeaderNames
    .map((name) => `${name}:${headersToSign[name]}\n`)
    .join('');
  const signedHeaders = signedHeaderNames.join(';');

  const canonicalRequest = [
    method.toUpperCase(),
    url.pathname || '/',
    canonicalQueryString(url),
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

  const headers = {
    Authorization:
      `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };

  for (const [name, value] of Object.entries(extraHeaders)) {
    if (value !== undefined && value !== null) headers[name] = value;
  }

  return { headers };
}

function encodeS3KeyPath(key) {
  return String(key)
    .replace(/\\/g, '/')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function createS3StorageProvider(config) {
  const endpoint = String(config.S3_ENDPOINT).replace(/\/+$/, '');
  const bucket = encodeURIComponent(config.S3_BUCKET);

  const objectUrl = (key) => new URL(`${endpoint}/${bucket}/${encodeS3KeyPath(key)}`);

  const request = async ({
    method,
    key,
    body,
    contentType,
    binary = false,
    cacheKey = null,
    cacheTtlMs = 0,
  }) => {
    const url = key ? objectUrl(key) : new URL(`${endpoint}/${bucket}`);
    const payload = body ?? (method === 'GET' || method === 'HEAD' ? undefined : Buffer.alloc(0));
    const payloadHash =
      body !== undefined && body !== null ? sha256Hex(body) : sha256Hex('');
    const extraHeaders =
      contentType && method === 'PUT' ? { 'content-type': contentType } : {};

    const { headers } = signS3Request({
      method,
      url,
      region: config.S3_REGION,
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      now: new Date(),
      payloadHash,
      extraHeaders,
    });

    return requestExternal(url.toString(), {
      method,
      headers,
      body: payload,
      timeoutMs: 7000,
      retries: 1,
      retryDelayMs: 200,
      rateLimitKey: 's3-storage',
      minIntervalMs: 100,
      cacheKey,
      cacheTtlMs,
      binary,
      serviceName: 'S3 storage',
    });
  };

  return {
    mode: 'live',
    name: 's3',
    async ping() {
      const response = await request({ method: 'HEAD' });
      return {
        ok: true,
        detail: `S3 bucket "${config.S3_BUCKET}" reachable (HTTP ${response.status}, region ${config.S3_REGION})`,
      };
    },
    async putObject({ key, body, contentType }) {
      const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
      await request({ method: 'PUT', key, body: buffer, contentType });
      return {
        key,
        sizeBytes: buffer.length,
        contentType: contentType || 'application/octet-stream',
        provider: 's3',
      };
    },
    async getObject({ key }) {
      const response = await request({
        method: 'GET',
        key,
        binary: true,
        cacheKey: `s3:object:${config.S3_BUCKET}:${key}`,
        cacheTtlMs: 60_000,
      });
      const body = response.buffer ?? Buffer.from(response.text || '');
      return { body, sizeBytes: body.length };
    },
    async deleteObject({ key }) {
      await request({ method: 'DELETE', key });
      return { deleted: true };
    },
  };
}

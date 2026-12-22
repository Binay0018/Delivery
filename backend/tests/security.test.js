import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isCorsOriginAllowed, validateEnv } from '../src/config/env.js';
import { User } from '../src/models/user.model.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function productionEnv(overrides = {}) {
  return {
    ...process.env,
    NODE_ENV: 'production',
    PORT: '5000',
    MONGO_URI: 'mongodb://127.0.0.1:27017/bhejodost_test',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_ISSUER: 'bhejodost-api',
    JWT_AUDIENCE: 'bhejodost-clients',
    OTP_SECRET: 'd'.repeat(32),
    PAYMENT_WEBHOOK_SECRET: 'e'.repeat(32),
    PAYMENT_PROVIDER: 'mock',
    ALLOW_MOCK_PAYMENTS: 'true',
    COOKIE_SECURE: 'false',
    COOKIE_SAME_SITE: 'lax',
    REDIS_URL: '   ',
    REDIS_REQUIRED: 'false',
    // Override backend/.env (dotenv does not overwrite existing keys).
    CORS_ORIGINS: '   ',
    ...overrides,
  };
}

function runProductionCorsCheck(envOverrides, origins) {
  const appUrl = pathToFileURL(path.join(backendRoot, 'src', 'app.js')).href;
  const script = `
import http from 'node:http';
import app from ${JSON.stringify(appUrl)};

const server = http.createServer(app);
const origins = ${JSON.stringify(origins)};

function preflight(port, origin) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/v1/health',
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'GET',
        },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          let code = null;
          try {
            code = JSON.parse(body)?.error?.code ?? null;
          } catch {}
          resolve({
            status: res.statusCode,
            allowOrigin: res.headers['access-control-allow-origin'] ?? null,
            code,
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

server.listen(0, '127.0.0.1', async () => {
  try {
    const { port } = server.address();
    const results = {};
    for (const origin of origins) {
      results[origin] = await preflight(port, origin);
    }
    console.log('CORS_RESULT=' + JSON.stringify(results));
    server.close(() => process.exit(0));
  } catch (error) {
    console.error(error);
    server.close(() => process.exit(1));
  }
});
`;

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      cwd: backendRoot,
      env: productionEnv(envOverrides),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`production CORS check timed out\nstdout: ${stdout}\nstderr: ${stderr}`));
    }, 15000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      const line = stdout
        .split(/\r?\n/)
        .find((entry) => entry.startsWith('CORS_RESULT='));
      if (code !== 0 || !line) {
        reject(new Error(`production CORS check failed (exit ${code})\nstdout: ${stdout}\nstderr: ${stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(line.slice('CORS_RESULT='.length)));
      } catch (error) {
        reject(new Error(`Could not parse CORS result: ${error.message}\n${stdout}`));
      }
    });
  });
}

describe('Public registration role escalation', () => {
  test('rejects role=admin and does not persist an admin account', async () => {
    const res = await api().post('/api/v1/auth/register').send({
      name: 'Public Attacker',
      email: 'attacker@example.com',
      password: DEFAULT_PASSWORD,
      role: 'admin',
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'role' })]),
    );
    expect(await User.exists({ email: 'attacker@example.com' })).toBeNull();
    expect(await User.countDocuments({ role: 'admin' })).toBe(0);
  });
});

describe('Production CORS defaults', () => {
  const productionBase = {
    NODE_ENV: 'production',
    MONGO_URI: 'mongodb://127.0.0.1:27017/bhejodost_test',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_ACCESS_EXPIRES_IN: '15m',
    OTP_SECRET: 'd'.repeat(32),
    PAYMENT_WEBHOOK_SECRET: 'e'.repeat(32),
    PAYMENT_PROVIDER: 'mock',
    ALLOW_MOCK_PAYMENTS: 'true',
  };

  test('validateEnv keeps CORS_ORIGINS empty in production but adds dev defaults outside production', () => {
    const prod = validateEnv({ ...productionBase });
    expect(prod.CORS_ORIGINS).toEqual([]);

    const dev = validateEnv({ ...productionBase, NODE_ENV: 'development' });
    expect(dev.CORS_ORIGINS).toEqual(
      expect.arrayContaining([
        'http://localhost:5173',
        'http://localhost:5175',
        'http://127.0.0.1:5173',
        'http://127.0.0.1:5175',
      ]),
    );
  });

  test('production app does not accept localhost defaults when CORS_ORIGINS is unset', async () => {
    const localOrigins = [
      'http://localhost:5173',
      'http://localhost:5174',
      'http://localhost:5175',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:5174',
      'http://127.0.0.1:5175',
    ];
    const results = await runProductionCorsCheck({ CORS_ORIGINS: '   ' }, localOrigins);

    for (const origin of localOrigins) {
      expect(results[origin]).toMatchObject({
        status: 403,
        allowOrigin: null,
        code: 'CORS_ORIGIN_DENIED',
      });
    }
  });

  test('production app allows explicitly configured origins only and rejects localhost defaults', async () => {
    const configured = 'https://app.bhejodost.example';
    const local = 'http://localhost:5175';
    const results = await runProductionCorsCheck(
      { CORS_ORIGINS: `${configured}, https://admin.bhejodost.example` },
      [configured, local, 'http://127.0.0.1:5173'],
    );

    expect(results[configured]).toMatchObject({
      status: 204,
      allowOrigin: configured,
    });
    expect(results[local]).toMatchObject({
      status: 403,
      allowOrigin: null,
      code: 'CORS_ORIGIN_DENIED',
    });
    expect(results['http://127.0.0.1:5173']).toMatchObject({
      status: 403,
      allowOrigin: null,
      code: 'CORS_ORIGIN_DENIED',
    });
  });

  test('isCorsOriginAllowed allows private LAN Vite origins only in development', () => {
    const devEnv = validateEnv({ ...productionBase, NODE_ENV: 'development', CORS_ORIGINS: 'http://localhost:5173' });
    const prodEnv = validateEnv({ ...productionBase, NODE_ENV: 'production', CORS_ORIGINS: 'https://app.bhejodost.example' });

    expect(isCorsOriginAllowed('http://192.168.56.1:5173', devEnv)).toBe(true);
    expect(isCorsOriginAllowed('http://192.168.0.100:5175', devEnv)).toBe(true);
    expect(isCorsOriginAllowed('http://10.0.0.12:5174', devEnv)).toBe(true);
    expect(isCorsOriginAllowed('http://evil.example:5173', devEnv)).toBe(false);
    expect(isCorsOriginAllowed('http://192.168.56.1:5173', prodEnv)).toBe(false);
  });
});

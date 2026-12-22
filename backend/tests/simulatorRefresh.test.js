import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scriptPath = path.join(backendRoot, 'scripts', 'simulateDrivers.js');

function readJson(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

test('driver simulator refreshes an expired access token and retries with the rotated cookie', async () => {
  const observed = {
    registers: 0,
    expiredResponses: 0,
    refreshes: 0,
    refreshCookies: [],
    successfulAvailabilityTokens: [],
    ordersRequests: 0,
  };

  const server = http.createServer(async (req, res) => {
    await readJson(req);
    const auth = req.headers.authorization || '';
    const pathname = req.url || '';

    if (req.method === 'POST' && pathname === '/api/v1/auth/register') {
      observed.registers += 1;
      sendJson(
        res,
        201,
        {
          success: true,
          data: {
            user: {
              id: 'driver-1',
              name: 'Demo Driver 1',
              email: 'sim-refresh@bhejodost.dev',
            },
            accessToken: 'access-token-1',
          },
        },
        {
          'Set-Cookie': 'lt_refresh=refresh-token-1; Path=/api/v1/auth; HttpOnly; SameSite=Lax',
        },
      );
      return;
    }

    if (req.method === 'POST' && pathname === '/api/v1/auth/refresh') {
      observed.refreshes += 1;
      observed.refreshCookies.push(req.headers.cookie || '');
      if (req.headers.cookie === 'lt_refresh=refresh-token-1') {
        sendJson(
          res,
          200,
          {
            success: true,
            data: {
              user: { id: 'driver-1' },
              accessToken: 'access-token-2',
            },
          },
          {
            'Set-Cookie':
              'lt_refresh=refresh-token-2; Path=/api/v1/auth; HttpOnly; SameSite=Lax',
          },
        );
      } else {
        sendJson(res, 401, {
          success: false,
          error: { code: 'INVALID_REFRESH_TOKEN', message: 'bad refresh cookie' },
        });
      }
      return;
    }

    if (req.method === 'PATCH' && pathname === '/api/v1/drivers/me/availability') {
      if (auth === 'Bearer access-token-1') {
        observed.expiredResponses += 1;
        sendJson(res, 401, {
          success: false,
          error: { code: 'ACCESS_TOKEN_EXPIRED', message: 'Access token has expired' },
        });
        return;
      }
      if (auth === 'Bearer access-token-2') {
        observed.successfulAvailabilityTokens.push(auth);
        sendJson(res, 200, { success: true, data: { profile: { isOnline: true } } });
        return;
      }
      sendJson(res, 401, {
        success: false,
        error: { code: 'INVALID_ACCESS_TOKEN', message: 'unexpected token' },
      });
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/api/v1/orders')) {
      observed.ordersRequests += 1;
      if (auth !== 'Bearer access-token-2') {
        sendJson(res, 401, {
          success: false,
          error: { code: 'ACCESS_TOKEN_EXPIRED', message: 'Access token has expired' },
        });
        return;
      }
      sendJson(res, 200, { success: true, data: { orders: [] } });
      return;
    }

    sendJson(res, 404, {
      success: false,
      error: { code: 'ROUTE_NOT_FOUND', message: `${req.method} ${pathname}` },
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const result = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [scriptPath, '--once', '--interval-ms=100'], {
        cwd: backendRoot,
        env: {
          ...process.env,
          SIMULATE_API_URL: `http://127.0.0.1:${port}`,
          SIMULATE_DRIVER_EMAILS: 'sim-refresh@bhejodost.dev',
          SIMULATE_DRIVER_COUNT: '1',
          SIMULATE_DRIVER_PASSWORD: 'Driver@12345',
          SIMULATE_AUTO_ASSIGN: 'false',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`simulator timed out\nstdout: ${stdout}\nstderr: ${stderr}`));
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
        resolve({ code, stdout, stderr });
      });
    });

    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('[simulate] access token expired');
    expect(result.stdout).toContain('[simulate] refreshed access token for sim-refresh@bhejodost.dev');
    expect(result.stdout).toContain('sent 0 location update(s)');

    expect(observed.registers).toBe(1);
    expect(observed.expiredResponses).toBe(1);
    expect(observed.refreshes).toBe(1);
    expect(observed.refreshCookies).toEqual(['lt_refresh=refresh-token-1']);
    // First presence call expired and retried after refresh; second succeeded
    // directly with the new token.
    expect(observed.successfulAvailabilityTokens).toEqual([
      'Bearer access-token-2',
      'Bearer access-token-2',
    ]);
    expect(observed.ordersRequests).toBe(1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

# Known issues

Verified on Windows 10/11 with Node 24, local MongoDB and mock providers only.

## Working but limited

- **Playwright E2E is optional and partial.** `playwright.config.ts` targets the local dev stack (`npm run dev:all`). Only `e2e/role-guard.spec.ts` is reliable (customer, driver and admin sign-in plus the admin role guard); `e2e/auth-test.spec.ts` is an early stub. The global setup/teardown scripts are not wired in because the stack must already be running. The GitHub workflow is manual-only (`workflow_dispatch`), so CI can never fail because of it.
- **Service worker is intentionally minimal.** It caches the app shell and serves static assets cache-first on demand; it does not precache hashed bundles. `/api/`, `/socket.io` and any request with an `Authorization` header always bypass the cache (covered by `frontend/src/shared/sw-test.test.jsx`).
- **Redis is optional locally.** Without it, rate limiting and the Socket.IO adapter fall back to in-memory behavior, which only works for a single API instance. Production Compose runs Redis with auth.
- **Mock providers only.** No real SMS, payment, email, storage or push credentials are configured, so those paths are exercised through the mock/local adapters.
- **Demo seed data is static.** `npm run seed:demo` recreates the same demo accounts; approving all pending drivers empties the approval queue until the seed runs again.

## Small known gaps

- **GPS plausibility guard skips sub-second deltas.** Two location pings less than a second apart are not speed-checked (`location.service.js`), and the existing tests rely on that. A tighter guard would need the tests to simulate plausible travel.
- **The driver simulator does not refresh access tokens.** After the 15-minute access-token lifetime it logs `Access token has expired` until restarted (`npm run dev:all` restart, or Ctrl+C and start again).

## Test setup notes

- Vitest runs without globals, so Testing Library's automatic cleanup is off. New component tests must call `cleanup()` in `afterEach` (see `frontend/src/shared/locationError.test.jsx`).
- `npm run smoke` creates its own customer, drivers and orders on every run, so it is safe to repeat, but a full run takes about 3 minutes because the API rejects implausible GPS jumps (the script waits for plausible travel time between pings).
- A stray copy of `auth.test.js` exists at the repo root in `tests/` (an old artifact). It is not executed; the real suite is `backend/tests/auth.test.js`. It was left in place rather than deleted.

## Not done

- No real cloud deployment has been performed (documented as an operator step in `deploy/`).
- Native mobile apps (the driver and customer apps are installable PWAs).
- Real payment gateway, SMS and push providers are not enabled.

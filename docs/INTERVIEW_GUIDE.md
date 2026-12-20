# BhejoDost — README & Interview Guide

BhejoDost (working name; configurable via `APP_NAME` / `VITE_APP_NAME`) is a real-time delivery tracking platform built in **6 days × 2 hours/day** (Days 1–5 core build, Day 6 cloud deployment) as a fresher full-stack portfolio project.

**Stack:** React + Vite (customer and driver apps), Node.js + Express, MongoDB, Socket.io, Redis, Docker + Docker Compose, Leaflet/OpenStreetMap, JWT auth, Zod, Jest, GitHub Actions.

This file is both the project README and my interview preparation guide. A new section is appended at the end of every day with:

- What was built and how to run/test it
- Concepts explained simply, then in depth
- Likely interview questions with strong sample answers
- Trade-offs and "why I chose X over Y"
- Scaling and failure scenarios
- Mermaid diagrams

> **Day 6 status:** All six days are implemented. The API covers auth/RBAC, orders, live GPS, optional Redis, rate limiting, caching, and notifications; the React/Vite customer and driver apps provide Leaflet/OpenStreetMap live maps and browser GPS sharing. Day 5 added multi-stage frontend Dockerfiles, Nginx SPA config, Compose `customer-web`/`driver-web` services, GitHub Actions CI, and the GHCR image-publish workflow. Day 6 adds a production single-VM stack in `deploy/` (GHCR images, authenticated MongoDB/Redis, Caddy automatic HTTPS on three subdomains, security headers, healthchecks, log rotation), a manual-promotion SSH deployment workflow with post-deploy HTTPS smoke checks, VM bootstrap and MongoDB backup scripts, and CI validation of the production config. Verification: **API 8 suites / 50 tests**, **frontend 2 files / 9 tests**, both Vite production builds, browser end-to-end smoke test, live two-instance Redis verification (`npm run verify:redis`), production `docker compose config`, `caddy validate`, shell syntax checks, and a local production-style stack smoke test (auth, healthchecks, routing, headers, CORS, SPA fallback, Socket.IO handshake, admin seed, backup). The real cloud rollout is documented as an operator step because no cloud VM, DNS domain, or GitHub environment credentials are available in this workspace.

> **Phase 0 status:** The repository is now split into `backend/` (API source, tests, scripts, Dockerfile, env template), `frontend/` (customer + driver apps and shared code), `deploy/` (production Compose, Caddy, deploy/backup scripts), and `docs/` (`README.md`, `PROVIDERS.md`, and this guide). A thin root `package.json` provides convenience scripts without shared `node_modules`. Phase 0 added the provider framework (`backend/src/providers/**`, `npm run check:providers`, startup logging, fail-fast credential validation), single-source branding (`APP_NAME` + `frontend/src/shared/theme.js` + `VITE_APP_NAME`), the no-phone driver simulator (`npm run simulate:drivers` + Chrome DevTools Sensors docs), and `docs/PROVIDERS.md`. Verification: **API 9 suites / 58 tests** (the original 8 suites / 50 tests plus new provider/branding/simulator tests), **frontend 3 files / 13 tests** (original 2 / 9 plus theme/branding tests), both frontend builds, `docker compose config`, dev Compose build/up health, production Compose validation, provider checks, and a live smoke test of the simulator/API flow.
>
> **Phase 1 status (current):** The app now has a code-based INR vehicle catalog (two-wheeler, three-wheeler, mini truck, pickup truck), server-authoritative integer-paise fare calculation, single-use expiring quote documents, authenticated local/Nominatim geocoding, routing provider route estimates with haversine fallback, and a redesigned customer booking screen with address autocomplete, vehicle cards, automatic fare quotes and full fare breakdowns. Quotes are atomically redeemed during order creation; tampered prices, mismatched quotes, expired/reused quotes, and concurrent double-redemption are rejected. Verification: **API 10 suites / 70 tests** (Phase 0's 9/58 plus 12 new pricing/geocoding/quote tests), **frontend 4 files / 19 tests** (Phase 0's 3/13 plus 6 new format/pricing helper tests), both frontend production builds, `docker compose config` (local + production), `npm run check:providers` (7/7 mock/local), and a live API + browser booking smoke test creating a server-priced order through the new UI.

---

## Day 1 — Foundation: Docker, Express, MongoDB, JWT + Refresh Rotation, RBAC

### 1. What was built

- Express 5 REST API versioned at `/api/v1`, with layered structure: `routes → controllers → services → models`.
- Zod-validated environment configuration (fails fast at startup if misconfigured).
- MongoDB connection through Mongoose with graceful shutdown.
- `User` model with roles `customer`, `driver`, `admin`.
- Public registration for **customer** and **driver** only; admin is created by a seed script or promoted by an existing admin.
- Password hashing with `bcryptjs`; password hash is excluded from queries and JSON by default.
- Login/logout with:
  - Short-lived **JWT access token** (15 minutes).
  - Long-lived **opaque refresh token** (7 days) stored as a SHA-256 hash in MongoDB.
  - Refresh token in an `HttpOnly`, `SameSite=Lax`, path-scoped cookie.
  - **Refresh token rotation** on every refresh, with **token families** and **reuse detection**.
- `authenticate` and `authorize(...roles)` middleware for authentication and RBAC.
- Admin-only user listing with filtering + pagination, and role update endpoint.
- Central error handler producing one consistent error shape.
- Security basics: Helmet, strict CORS allowlist with credentials, 10 KB JSON body limit, generic 500 responses.
- Dockerfile + `docker-compose.yml` with `api`, `mongo`, and `redis` services, health checks, persistent volumes, and a user-defined bridge network. Redis was provisioned on Day 1 and wired into the API on Day 4 (Socket.IO adapter, rate limits, caching).
- Jest + Supertest integration tests: **24 passing tests** across app foundation, auth, and RBAC.
- Seed script for the first admin.

### 2. Project structure

> The tree below shows the current Phase 0 monorepo layout (the Day 1 section originally described the pre-Phase 0 flat API layout).

```text
Delivery/
??? backend/                     # API package (its own package.json + node_modules)
?   ??? backend/src/
?   ?   ??? app.js               # Express app: middleware, routes, error handling
?   ?   ??? server.js            # process bootstrap, DB connect, provider log, shutdown
?   ?   ??? config/              # env.js (Zod), db.js, redis.js, branding.js
?   ?   ??? constants/           # roles, order status, notification types
?   ?   ??? controllers/         # auth, admin, orders
?   ?   ??? middleware/          # auth, validation, rate limit, errors
?   ?   ??? models/              # users, refresh tokens, orders
?   ?   ??? routes/              # /api/v1 routers
?   ?   ??? services/            # auth, token, admin, order, external HTTP
?   ?   ??? providers/           # catalog, registry, adapters (mock/local/live)
?   ?   ??? utils/               # ApiError, cookies, IDs, geo helpers
?   ?   ??? validators/          # Zod request schemas
?   ??? backend/tests/                   # Jest suites + setupEnv/helpers
?   ??? backend/scripts/                 # seedAdmin, verifyRedis, checkProviders, simulateDrivers
?   ??? package.json             # commit this and package-lock.json
?   ??? package-lock.json        # Docker runs `npm ci`
?   ??? jest.config.js
?   ??? Dockerfile               # multi-stage production API image
?   ??? backend/.env.example             # committed backend env template
?   ??? backend/.env                     # local secrets (gitignored)
?   ??? .dockerignore
??? frontend/                    # Customer + driver Vite apps and shared code
?   ??? customer/                # customer SPA (:5173)
?   ??? driver/                  # driver SPA (:5174)
?   ??? backend/src/shared/              # api, auth, branding, theme, hooks, components
?   ??? Dockerfile               # multi-stage, APP=customer|driver
?   ??? backend/.env.example             # VITE_APP_NAME, VITE_API_URL, cross-links
?   ??? package.json / package-lock.json
??? deploy/                      # Production single-VM stack and runbook
??? docs/
?   ??? README.md                # project README / quick start
?   ??? PROVIDERS.md             # provider/env/credential table
?   ??? docs/INTERVIEW_GUIDE.md       # this guide
??? .github/workflows/           # ci.yml, cd.yml, deploy.yml
??? docker-compose.yml           # local dev stack (api, mongo, redis, web apps)
??? package.json                 # thin root convenience scripts (no root node_modules)
??? .gitignore
```

### 3. Running the project

#### Option A ? Local Node development

Prerequisites: Node.js 22.12+ (tested on Node 24), MongoDB running on `127.0.0.1:27017`, and npm. Redis is optional locally.

```powershell
# From D:\Delivery
# 1. Install dependencies per package (there is no shared root node_modules)
npm --prefix backend install
npm --prefix frontend install

# 2. Create backend/.env from the template (never commit backend/.env)
Copy-Item backend/.env.example backend/.env

# 3. Create the first admin from ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD
npm run seed:admin

# 4. Start the API with auto-restart
npm run dev:backend        # or npm run dev / npm start
```

The API is available at `http://localhost:4000/api/v1`; customer (`npm run dev:customer`) and driver (`npm run dev:driver`) Vite apps run on 5173/5174.

#### Option B ? Docker Compose (API + MongoDB + Redis + web apps)

```powershell
# Build and start all services in the background
docker compose --env-file backend/.env up -d --build

# Create the admin inside the API container (reads ADMIN_* from backend/.env)
docker compose --env-file backend/.env exec api npm run seed:admin

# Check container health and logs
docker compose --env-file backend/.env ps
docker compose --env-file backend/.env logs -f api

# Stop containers (keeps data volumes)
docker compose --env-file backend/.env down

# Stop containers AND delete database/Redis volumes
docker compose --env-file backend/.env down -v
```

Notes:

- Compose defaults work with no `backend/.env` at all (mock/local providers, dev defaults). Pass `--env-file backend/.env` when you want values in `backend/.env` to feed Compose interpolation (custom admin, provider switches, Vite build args).
- Only the API is published to the host: `http://localhost:4000`; customer/driver web images publish 5173/5174.
- MongoDB and Redis are reachable only inside the Compose network as `mongo:27017` and `redis:6379`.
- The Compose stack is a **local development stack**: dev secrets, no MongoDB auth, no Redis auth, no TLS. Do not expose it to the internet as-is.

#### Environment variables

`backend/src/config/env.js` validates every environment variable with Zod at startup. All new variables are also listed in `backend/.env.example`, `docker-compose.yml`, and `deploy/.env.production.example`. Production Compose and `.env.production` details are in `deploy/README.md`.

| Variable | Purpose | Default / example |
|---|---|---|
| `APP_NAME` | Backend product display name (one place for backend branding) | `BhejoDost` |
| `NODE_ENV` | Runtime mode | `development` |
| `PORT` | API port | `4000` |
| `MONGO_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/bhejodost` (Compose overrides to `mongo:27017`) |
| `JWT_ACCESS_SECRET` | HMAC secret for access tokens (min 32 chars) | dev-only example in `backend/.env.example` |
| `JWT_ACCESS_EXPIRES_IN` | Access token lifetime | `15m` |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `iss` / `aud` claims, verified on every request | `bhejodost-api` / `bhejodost-clients` |
| `REFRESH_TOKEN_TTL_DAYS`, `BCRYPT_ROUNDS` | Refresh token lifetime and bcrypt cost | `7`, `12` |
| `LOCATION_RETENTION_DAYS`, `NOTIFICATION_RETENTION_DAYS` | MongoDB TTL retention | `7`, `30` |
| `REDIS_URL`, `REDIS_REQUIRED`, `REDIS_CONNECT_TIMEOUT_MS` | Optional Redis + fail/degrade policy | blank, `false`, `3000` |
| `AUTH_RATE_LIMIT_*`, `LOCATION_RATE_LIMIT_*`, `ORDER_CACHE_TTL_SECONDS`, `LOCATION_CACHE_TTL_SECONDS` | Rate limits and cache TTLs | `60/20`, `60/120`, `30`, `5` |
| `TRUST_PROXY`, `CORS_ORIGINS`, `COOKIE_SECURE`, `COOKIE_SAME_SITE` | Proxy, browser and cookie security | `false`, localhost 5173/5174, `false`, `lax` |
| `PAYMENT_PROVIDER` | Payments provider: `mock` or `razorpay` | `mock` |
| `SMS_PROVIDER` | SMS/OTP provider: `mock`, `twilio`, or `msg91` | `mock` |
| `ROUTING_PROVIDER` | Routing/ETA provider: `haversine` or `osrm` | `haversine` |
| `GEOCODER_PROVIDER` | Geocoder: `local` or `nominatim` | `local` |
| `EMAIL_PROVIDER` | Email: `mock` or `smtp` | `mock` |
| `STORAGE_PROVIDER` | Storage: `local` or `s3` | `local` |
| `PUSH_PROVIDER` | Web Push: `mock` or `webpush` | `mock` |
| Provider credential/base-URL variables | Real provider credentials required only when that real provider is selected; see `docs/PROVIDERS.md` | blank (never commit real values) |
| `VITE_APP_NAME` (frontend build arg) | Frontend product display name (single source for UI titles/logo mark) | `BhejoDost` |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Seed script only | `BhejoDost Admin`, `admin@bhejodost.dev`, dev password example |

### 4. API reference

Base URL: `/api/v1`

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/health` | Public | Liveness + MongoDB connection state |
| `POST` | `/auth/register` | Public | Register a `customer` or `driver`; logs in immediately |
| `POST` | `/auth/login` | Public | Authenticate; returns access token + sets refresh cookie |
| `POST` | `/auth/refresh` | Refresh cookie | Rotate refresh token; returns new access token |
| `POST` | `/auth/logout` | Refresh cookie (optional) | Revoke current refresh token; clear cookie; idempotent |
| `GET` | `/auth/me` | Bearer access token | Current user |
| `GET` | `/admin/users?role=&page=&limit=` | Admin | List users (filter + pagination) |
| `PATCH` | `/admin/users/:userId/role` | Admin | Change a user's role |

#### Request/response examples

Register or login body:

```json
{
  "name": "Asha Customer",
  "email": "asha@example.com",
  "password": "Password123",
  "role": "customer"
}
```

`role` is optional and defaults to `customer`. The only accepted values for public registration are `customer` and `driver`.

Successful register (`201`) or login (`200`):

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "6752f2d8c1a4e8f3a1b2c3d4",
      "name": "Asha Customer",
      "email": "asha@example.com",
      "role": "customer",
      "createdAt": "2026-12-18T10:00:00.000Z",
      "updatedAt": "2026-12-18T10:00:00.000Z"
    },
    "accessToken": "<jwt>"
  }
}
```

The refresh token itself is **never in the JSON body**. It is sent as:

```http
Set-Cookie: lt_refresh=<opaque token>; Max-Age=604800; Path=/api/v1/auth; HttpOnly; SameSite=Lax
```

Register auto-logs-in by creating a refresh-token family and issuing an access token. Refresh and login create new families; refresh keeps the same family.

`GET /admin/users` response (`200`):

```json
{
  "success": true,
  "data": {
    "users": [
      {
        "id": "6752f2d8c1a4e8f3a1b2c3d4",
        "name": "Asha Customer",
        "email": "asha@example.com",
        "role": "customer",
        "createdAt": "2026-12-18T10:00:00.000Z",
        "updatedAt": "2026-12-18T10:00:00.000Z"
      }
    ]
  },
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

`PATCH /admin/users/:userId/role` body:

```json
{ "role": "driver" }
```

Allowed roles: `customer`, `driver`, `admin`. An admin cannot remove their own admin role (`400 CANNOT_CHANGE_OWN_ROLE`).

#### Error format

Every error has the same shape:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [
      { "field": "password", "message": "Password must be at least 8 characters" }
    ]
  }
}
```

`details` is only present when useful (validation, duplicate-key field list).

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Invalid body/query/params or Mongoose validation |
| 400 | `INVALID_JSON` | Malformed JSON body |
| 400 | `CANNOT_CHANGE_OWN_ROLE` | Admin tries to demote themselves |
| 401 | `UNAUTHORIZED` | Missing/malformed `Authorization` header |
| 401 | `ACCESS_TOKEN_EXPIRED` | Access JWT expired → client should call `/auth/refresh` |
| 401 | `INVALID_ACCESS_TOKEN` | Bad signature, wrong issuer/audience, wrong token type, or user deleted |
| 401 | `INVALID_CREDENTIALS` | Wrong email or password (same generic error for both) |
| 401 | `INVALID_REFRESH_TOKEN` | Missing, unknown, expired, revoked, or replayed refresh token |
| 403 | `FORBIDDEN` | Authenticated but role is not allowed |
| 403 | `CORS_ORIGIN_DENIED` | Browser `Origin` is not in `CORS_ORIGINS` |
| 404 | `ROUTE_NOT_FOUND` | Unknown endpoint |
| 404 | `USER_NOT_FOUND` | Admin role update target does not exist |
| 409 | `EMAIL_ALREADY_EXISTS` | Duplicate email on registration |
| 413 | `PAYLOAD_TOO_LARGE` | JSON body over 10 KB |
| 500 | `INTERNAL_SERVER_ERROR` | Unexpected error; details are logged server-side only |

### 5. How to test Day 1

#### Automated tests

MongoDB must be running locally on `127.0.0.1:27017` (already running as a Windows service in this workspace). The test suite uses its own database, `bhejodost_test`, drops it between test files, and refuses to run unless the database name ends with `_test`.

```powershell
npm test
```

Expected result:

```text
Test Suites: 3 passed, 3 total
Tests:       24 passed, 24 total
```

That was the Day 1 baseline. After Day 2 the full suite is **4 suites / 35 tests**; see section 6 of Day 2 below.

If you do not have MongoDB installed locally, start a throwaway one:

```powershell
docker run --rm -d --name bhejodost-test-mongo -p 27017:27017 mongo:8.0
npm test
docker stop bhejodost-test-mongo
```

What the tests cover:

- **`backend/tests/app.test.js`** — health endpoint, security headers, 404 shape, malformed JSON, oversized body, CORS allow/deny.
- **`backend/tests/auth.test.js`** — registration, email normalization and duplicates, rejected admin self-registration and mass-assignment attempts, password hashing, login with generic errors, JWT claims, `/me`, expired/missing/invalid access tokens, refresh rotation, old-token replay revokes the family, two concurrent refreshes with the same token (at most one succeeds, no active token remains), separate sessions stay isolated, missing/unknown/expired refresh tokens, logout idempotency.
- **`backend/tests/rbac.test.js`** — 401 vs 403, admin-only list, role filter, pagination, strict query validation, immediate role-change effect on existing access tokens, self-demotion guard, invalid IDs.

#### Manual smoke test (PowerShell, local API or Docker API)

Start the API first (`npm run dev` or `docker compose up -d`), then:

```powershell
$base = 'http://localhost:4000/api/v1'

# 1. Health
Invoke-RestMethod "$base/health" | ConvertTo-Json -Depth 5

# 2. Register a customer (saves the refresh cookie in $session)
$session = $null
$registerBody = @{
  name = 'Asha Customer'
  email = 'asha@example.com'
  password = 'Password123'
  role = 'customer'
} | ConvertTo-Json

$register = Invoke-RestMethod -Method Post -Uri "$base/auth/register" `
  -ContentType 'application/json' -Body $registerBody -SessionVariable session

$register.data.user
$accessToken = $register.data.accessToken

# 3. Call an authenticated endpoint
Invoke-RestMethod -Uri "$base/auth/me" `
  -Headers @{ Authorization = "Bearer $accessToken" } | ConvertTo-Json -Depth 5

# 4. Refresh using the HttpOnly cookie; receive a new access token + rotated cookie
$refreshed = Invoke-RestMethod -Method Post -Uri "$base/auth/refresh" -WebSession $session
$refreshed.data.user.email

# 5. Customer calling an admin route -> expect 403 FORBIDDEN
try {
  Invoke-RestMethod -Uri "$base/admin/users" -Headers @{ Authorization = "Bearer $accessToken" }
} catch {
  [int]$_.Exception.Response.StatusCode
  $_.ErrorDetails.Message
}

# 6. Login as the seeded admin
$adminBody = @{ email = 'admin@bhejodost.dev'; password = 'Admin@12345' } | ConvertTo-Json
$admin = Invoke-RestMethod -Method Post -Uri "$base/auth/login" `
  -ContentType 'application/json' -Body $adminBody
$adminHeaders = @{ Authorization = "Bearer $($admin.data.accessToken)" }

# 7. Admin-only user list (filter + pagination)
Invoke-RestMethod -Uri "$base/admin/users?role=customer&page=1&limit=10" `
  -Headers $adminHeaders | ConvertTo-Json -Depth 5

# 8. Logout (clears cookie and revokes the refresh token)
Invoke-RestMethod -Method Post -Uri "$base/auth/logout" -WebSession $session
```

Docker equivalents:

```powershell
docker compose up -d --build
docker compose exec api npm run seed:admin
docker compose ps
# run the same PowerShell requests above, then optionally:
docker compose down -v
```

#### What to check in the database (optional)

```powershell
# Inside the Compose network:
docker compose exec mongo mongosh bhejodost --eval "db.users.find({}, { name: 1, email: 1, role: 1, passwordHash: 1 }).pretty()"
docker compose exec mongo mongosh bhejodost --eval "db.refreshtokens.find({}, { tokenHash: 1, familyId: 1, revokedAt: 1, expiresAt: 1 }).pretty()"
```

You should see `passwordHash` as a bcrypt string (e.g. `$2b$12$...`) and `tokenHash` as a 64-character SHA-256 hex string, never the raw refresh token.

### 6. What to commit after Day 1

Commit everything except secrets and generated folders:

```powershell
git init   # only if this folder is not a Git repository yet
git add backend frontend deploy docs .github docker-compose.yml package.json .gitignore
git commit -m "feat(day1): scaffold API with JWT auth, refresh rotation, RBAC and Docker"
```

Commit:

- `backend/package.json` **and** `backend/package-lock.json` (Docker runs `npm ci`; reproducible installs need the lockfile)
- `backend/src/`, `backend/scripts/`, `backend/tests/`
- `backend/Dockerfile`, `docker-compose.yml`, `backend/.dockerignore`, `.gitignore`
- `backend/.env.example` (and `frontend/.env.example`)
- `docs/INTERVIEW_GUIDE.md`

Do **not** commit:

- `backend/.env` (real secrets; already in `.gitignore`)
- `node_modules/`
- `coverage/`, logs

### 7. Architecture diagrams

#### Day 1 deployment view

```mermaid
flowchart LR
    Client["curl / Postman / future React apps"] -->|"host port 4000"| API["api (Express 5, Node 24)"]
    subgraph Net["bhejodost_net (user-defined Docker bridge network)"]
        API -->|"mongodb://mongo:27017/bhejodost"| Mongo[("mongo (MongoDB 8)")]
        API -->|"redis://redis:6379 (Day 4: adapter, cache, limits)"| Redis[("redis (Redis 7.4)")]
        Mongo --- Vol1[("volume: mongo_data")]
        Redis --- Vol2[("volume: redis_data")]
    end
```

#### Login, refresh rotation, and reuse detection

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as Express API
    participant M as MongoDB

    C->>A: POST /auth/login {email, password}
    A->>M: User.findOne({email}).select('+passwordHash')
    M-->>A: user or null
    A->>A: bcrypt.compare (or dummy compare if user is null)
    alt Invalid credentials
        A-->>C: 401 INVALID_CREDENTIALS
    else Valid credentials
        A->>A: Sign access JWT (15m)
        A->>M: Insert RefreshToken {tokenHash, familyId, expiresAt}
        A-->>C: 200 {user, accessToken} + Set-Cookie lt_refresh (HttpOnly)
    end

    Note over C,A: Later: access token is expired
    C->>A: POST /auth/refresh (cookie lt_refresh)
    A->>M: findOneAndUpdate active token, set revokedAt=now
    M-->>A: claimed token (only one request can win)
    A->>M: Insert new RefreshToken in the same familyId
    A->>M: Re-check family for the reuseDetectedAt marker
    A-->>C: 200 {user, new accessToken} + rotated cookie

    Note over C,A: Attacker replays the old refresh token
    C->>A: POST /auth/refresh (old cookie)
    A->>M: Atomic claim finds nothing; find reused token
    A->>M: Mark family reuseDetectedAt=now, then revoke active tokens
    A-->>C: 401 INVALID_REFRESH_TOKEN + clear cookie
```

#### Data model (Day 1)

```mermaid
erDiagram
    USER ||--o{ REFRESH_TOKEN : "owns sessions"
    USER {
        ObjectId _id PK
        string name
        string email UK
        string passwordHash "select: false"
        string role "customer | driver | admin"
        date createdAt
        date updatedAt
    }
    REFRESH_TOKEN {
        ObjectId _id PK
        ObjectId user FK
        string tokenHash UK "SHA-256 of raw token"
        string familyId "one login session"
        date expiresAt "TTL index"
        date revokedAt "null when active"
        date reuseDetectedAt "replay marker"
        date createdAt
        date updatedAt
    }
```

Indexes created on `users`: unique `email`; compound `{ role: 1, createdAt: -1 }`.
Indexes created on `refreshtokens`: unique `tokenHash`; `{ user: 1 }`; `{ familyId: 1, revokedAt: 1 }`; TTL `{ expiresAt: 1 }` with `expireAfterSeconds: 0`.

---

### 8. Concepts used today

Each concept is explained first in plain language, then at interview depth.

#### 8.1 Layered (clean) architecture

**Simply:** Each file has one job. A route maps a URL to a controller. A controller handles HTTP input/output. A service contains business rules. A model talks to MongoDB. Middleware handles cross-cutting concerns like authentication, validation, and errors.

**In depth:**
- `routes/` declares endpoints and the middleware chain. Example: `POST /auth/register → validate(body) → register controller`.
- `controllers/` translate HTTP ↔ service calls. They do not contain business rules.
- `services/` are framework-agnostic business logic (`registerUser`, `rotateRefreshToken`, `updateUserRole`). They throw `ApiError` for expected failures, so they can be tested or reused outside Express.
- `models/` define persistence shape, indexes, and serialization.
- `middleware/` includes `authenticate`, `authorize`, `validate`, and the central error handler.
- `validators/` hold Zod schemas at the boundary; `utils/` holds small shared helpers (`ApiError`, cookie helpers).
- **Why it matters:** changes stay local. For example, on Day 2 the order state machine will live in an order service, not inside a route handler. On Day 3, Socket.io handlers can call the same services used by REST controllers.
- **Trade-off:** more files and indirection for a small app. At 5 endpoints this is slightly heavy, but it scales in clarity as orders, GPS, and sockets arrive.

#### 8.2 Environment validation and fail-fast startup

**Simply:** The app checks all required settings before it starts. If `JWT_ACCESS_SECRET` is missing or too short, the process crashes immediately with a clear message instead of issuing insecure tokens at runtime.

**In depth:**
- `dotenv` loads `backend/.env` into `process.env` for local development. It does **not** override variables that already exist, so Docker, CI, and tests stay in control.
- Zod parses strings from the environment (`PORT`, `BCRYPT_ROUNDS`, booleans) into typed values and applies constraints (`min(32)` on the JWT secret, enum for `COOKIE_SAME_SITE`, cross-field rule requiring `COOKIE_SECURE=true` when `SameSite=None`).
- `Object.freeze(parsed.data)` prevents accidental mutation at runtime.
- Secrets belong in environment variables or a secrets manager, never in Git. `backend/.env` is ignored and only `backend/.env.example` is committed.
- Docker Compose interpolates `${VARS}` from `backend/.env` into the `api` service. Variables in `backend/.env` are **not** automatically visible inside containers unless listed under `environment` or `env_file`.

#### 8.3 Password storage: bcrypt, salts, and cost factor

**Simply:** Passwords are never stored. We store a slow, salted hash. On login, we hash the entered password with the same salt and compare.

**In depth:**
- `bcrypt.hash(password, 12)` generates a random salt and encodes the salt + cost + hash into one string (`$2b$12$...`).
- **Salt** prevents identical passwords from having identical hashes and defeats precomputed rainbow tables.
- **Cost factor (rounds)** makes each hash deliberately slow (`2^rounds` iterations). `12` is a common balance between security and login latency. Increase it as hardware improves. Test suites use `4` only to stay fast.
- bcrypt only uses the first **72 bytes** of input. Zod caps passwords at 72 characters and 72 UTF-8 bytes to avoid silently ignoring extra characters.
- `passwordHash` has `select: false` in Mongoose, so normal queries never fetch it. Login explicitly selects it. The `toJSON` transform deletes it as a second layer of defence.
- Login uses the same generic error (`INVALID_CREDENTIALS`) for unknown email and wrong password, and performs a dummy bcrypt compare when the user does not exist to reduce timing-based email enumeration.
- `bcryptjs` is pure JavaScript: no native compilation, works identically on Windows and `node:24-alpine`. It is slower than native `bcrypt`. In a greenfield production system, `argon2id` (memory-hard) is generally preferred; Node's built-in `crypto.scrypt` is also solid. MD5/SHA-256 alone are wrong because they are fast and unsalted.

#### 8.4 Authentication vs authorization and JWT fundamentals

**Simply:** Authentication answers "who are you?" (login, JWT). Authorization answers "what are you allowed to do?" (RBAC: customer vs driver vs admin).

**In depth:**
- A JWT is `base64url(header).base64url(payload).base64url(signature)`. Base64url is **encoding, not encryption** — anyone can read the payload. The signature is what prevents tampering.
- Our access token uses `HS256` (HMAC-SHA-256 with a shared secret) and contains:
  - `sub` — user id
  - `role` — user role
  - `type: "access"` — distinguishes access tokens from other token types
  - `iss`, `aud` — issuer and audience, both verified
  - `iat`, `exp` — issued-at and expiry (15 minutes)
  - `jti` — unique token id
- We never put secrets or sensitive PII in the payload. The payload is readable by the client.
- Verification checks signature, algorithm allowlist (`HS256` only, preventing `alg: none` / algorithm confusion), expiry, issuer, audience, and token type.
- **Access token:** short-lived, sent as `Authorization: Bearer <token>` on API calls. Not stored server-side. If stolen, it is usable only until expiry.
- **Refresh token:** long-lived, random 384-bit opaque string in an `HttpOnly` cookie, stored hashed in MongoDB. It exists only to obtain new access tokens.
- We do **not** put the access token in a cookie because the SPA sends it explicitly via the `Authorization` header. Cookies are used only for the refresh endpoint, which keeps the refresh token away from JavaScript.
- In Day 1, `authenticate` verifies the JWT and then loads the user from MongoDB. This costs one DB read per request but makes deletions and role changes effective immediately.

#### 8.5 Refresh token rotation, token families, and reuse detection

**Simply:** Every refresh gives the client a brand-new refresh token and invalidates the old one. If someone later shows an old, already-used token, we assume it was stolen and revoke every token created from that same login.

**In depth:**
- A refresh token is 48 random bytes encoded as base64url. It is stored as SHA-256 (`tokenHash`), not plaintext and not bcrypt. Why SHA-256? A 384-bit random token cannot be brute-forced, so a slow password hash adds latency without meaningful benefit. Why hash at all? A leaked database dump should not give attackers usable refresh tokens.
- Every login/register starts a new **family** (`familyId = randomUUID()`). Every rotation creates a new token document in the same family and marks the old one `revokedAt = now`.
- Rotation uses a single atomic `findOneAndUpdate({ tokenHash, revokedAt: null, expiresAt: { $gt: now } }, { $set: { revokedAt: now } })`. If two requests race with the same token, MongoDB guarantees only one can match and claim it.
- If a token cannot be claimed, we check whether it exists at all. If it exists but was already revoked, it is a **replay** → stamp `reuseDetectedAt` on the whole family, then revoke all active tokens in that family. Other login sessions (other families/devices) stay logged in.
- **Race-safe replay detection:** A replay can arrive after one request has claimed the old token but before it inserts the replacement. If the replay path only revoked active tokens immediately, it might find none and miss the replacement inserted a moment later. To close that gap, the replay path marks the family first (`reuseDetectedAt`), and the rotating request re-checks the family for that marker after inserting the new token; if set, it revokes the new token and returns 401. A test fires two concurrent refreshes with the same token and asserts at most one returns 200 and zero active refresh tokens remain.
- The refresh cookie is `HttpOnly` (JavaScript/XSS cannot read it), `Secure` in production (HTTPS only), `SameSite=Lax` (blocks most cross-site POSTs), `Path=/api/v1/auth` (sent only to auth endpoints), and `Max-Age=604800` (7 days).
- Logout revokes only the presented token and is idempotent. A missing/expired/unknown token returns `401 INVALID_REFRESH_TOKEN` and clears the cookie.
- Access tokens are not revoked by logout; they remain valid until their 15-minute expiry unless you add a denylist/session check. This is the standard trade-off of stateless access tokens; the short TTL bounds the exposure.
- **Concurrent refresh gotcha:** With strict reuse detection, if two tabs refresh at the same instant, one wins and the other sees a reused token, which revokes the family. With the re-check described above, the winner either gets 401 immediately or receives a token the replay revokes moments later; in both cases no usable refresh token remains and the user must log in again. That is secure but annoying UX. The production fix is client-side single-flight refresh (one shared refresh promise across tabs, or a `BroadcastChannel`/lock) plus optionally a small server-side grace/idempotency cache. This is an honest trade-off to discuss.

#### 8.6 RBAC (Role-Based Access Control)

**Simply:** Each user has a role. Each protected route lists which roles may access it. `authorize('admin')` blocks everyone else.

**In depth:**
- Roles are constants in `backend/src/constants/roles.js` and enforced at three layers: Zod (public registration only allows `customer`/`driver`), Mongoose enum (database rejects unknown roles), and route middleware (`authorize(ROLES.ADMIN)`).
- Middleware order on admin routes: `authenticate` (401 if missing/invalid token) → `authorize(ROLES.ADMIN)` (403 if authenticated but wrong role) → `validate` (400 if input invalid) → controller.
- **401 vs 403:** 401 means "not authenticated" (or token invalid/expired). 403 means "authenticated, but not allowed".
- The role inside the JWT is **not trusted forever**. `authenticate` reloads the user, so promoting a customer to admin or demoting them takes effect on their very next request, even with an old access token. This is tested.
- The client can never set its own role to `admin`: registration schema uses `z.enum(SELF_REGISTER_ROLES)` and `.strict()`. An `isAdmin: true` field is rejected with 400 (mass-assignment protection), and the service passes only whitelisted fields to `User.create`.
- Admin creation is via an idempotent seed script using server-side env variables, or by an existing admin calling the role-update endpoint.
- An admin cannot remove their own admin role, avoiding a trivial lockout.
- **Limits of RBAC:** Roles answer "what kind of user are you?", not "do you own this resource?" On Day 2, a customer must only read/cancel **their own** orders and a driver must only update orders **assigned to them**. That requires ownership checks (or policy/ABAC) in addition to role checks. RBAC is coarse-grained; ownership is fine-grained.

#### 8.7 Central error handling

**Simply:** Throw a typed error anywhere; one middleware converts it into a consistent JSON response and hides unexpected internals.

**In depth:**
- `ApiError` represents expected, operational failures (400/401/403/404/409). It carries `statusCode`, stable machine-readable `code`, human-readable `message`, and optional `details`.
- Express 5 automatically forwards rejected promises from `async` route handlers and middleware to the error handler, so controllers stay free of repetitive `try/catch` (the refresh controller uses `try/catch` only to clear a bad cookie).
- The handler normalises Zod errors, Mongoose validation/cast errors, duplicate-key errors (`11000`), malformed JSON (`entity.parse.failed`), oversized bodies (`entity.too.large`), and JWT errors.
- Unknown errors become a generic `500 INTERNAL_SERVER_ERROR`; the real error is logged server-side. Stack traces are never returned in production. In development, a stack field is included for 500s.
- Stable error codes let frontends branch on behavior (for example, call `/auth/refresh` only on `ACCESS_TOKEN_EXPIRED`, not on every 401).

#### 8.8 HTTP and browser security basics

- **Helmet** sets safer response headers and removes `X-Powered-By`.
- **CORS** is a browser rule that controls whether JavaScript from one origin may read responses from another. It is not authentication. With `credentials: true`, the server must echo an exact allowed origin; `*` is not allowed. `cors` runs before routes so preflight `OPTIONS` works and cookies are permitted.
- **SameSite cookies:** `Lax` sends cookies on top-level GET navigations but not on most cross-site POSTs; `Strict` is tighter but hurts UX when following links; `None` requires `Secure` and is needed only when frontend and API are on different sites. `localhost:5173` and `localhost:4000` are **same-site** (ports do not matter), so `Lax` works in development. If the apps are deployed on different registrable domains, use `SameSite=None; Secure` and add CSRF protection (CSRF token or strict `Origin` check on refresh/logout).
- **XSS vs CSRF:** XSS runs attacker JavaScript in your origin; `HttpOnly` cookies cannot be read by it, but an attacker can still make requests while the page is open. CSRF makes the browser send authenticated requests from another site; `SameSite` and JSON-only APIs reduce this risk. Do not store long-lived tokens in `localStorage`; an XSS bug would expose them. Keep the access token in memory and rely on the `HttpOnly` refresh cookie.
- **Body size limit** (10 KB) reduces memory-exhaustion abuse on tiny JSON payloads.
- **Rate limiting:** implemented on Day 4 (Redis-backed auth and GPS limiters), with in-memory fallback when Redis is unavailable.
- **Not done yet (honest gaps):** email verification, password reset, MFA, account lockout, audit logging, HTTPS termination. Mention them as production hardening, not as if they exist.

#### 8.9 MongoDB and Mongoose details

- `unique: true` on `email` creates a unique index. `User.exists({ email })` gives a friendly early 409, but **only the unique index** prevents two simultaneous registrations from both succeeding. The service catches duplicate-key `11000` as a second line of defence.
- `select: false` on `passwordHash` protects against accidental leakage from any query that forgets to exclude it.
- `toJSON.transform` maps `_id` to `id` and strips `passwordHash`/`_id` even if a doc accidentally has the hash loaded.
- TTL index on `expiresAt` lets MongoDB delete expired refresh tokens in the background. The TTL monitor runs roughly every 60 seconds, so every lookup also checks `expiresAt > now` — expired tokens are rejected immediately even if the document still exists for a few seconds.
- `{ role: 1, createdAt: -1 }` supports the admin list filter + newest-first sort. Sort includes `_id` as a tie-breaker for deterministic pagination.
- `skip`/`limit` is fine for Day 1 admin lists. For very large datasets, deep offsets get slow (MongoDB must skip documents); cursor/keyset pagination is better at scale.
- In tests, `dropDatabase()` removes indexes too, so `connectTestDb()` calls `syncIndexes()` to recreate unique and TTL indexes before each test file. Without that, duplicate-email and TTL behavior would not match production.

#### 8.10 Docker vs virtual machines

**Simply:** A VM virtualises a whole computer, including its own OS kernel. A container packages an app and its dependencies into an isolated process that shares the host kernel.

**In depth:**

| Aspect | Virtual machine | Docker container |
|---|---|---|
| Isolation | Hardware virtualisation; separate guest OS kernel | Linux namespaces + cgroups; shares host kernel |
| Size | GBs (full OS) | MBs (app + runtime layers) |
| Boot time | Seconds to minutes | Milliseconds to seconds |
| Density | Fewer per host | Many per host |
| Security boundary | Stronger (hypervisor) | Weaker if kernel is shared; harden with non-root, minimal images, seccomp |
| Portability | Good, but OS image is heavy | High: "works on my machine" becomes the image |

- **Image:** read-only template made of layers (base OS userland, Node runtime, `node_modules`, app code). **Container:** a running instance of an image with a writable layer.
- Our Dockerfile installs production dependencies first, copies `src`/`scripts`, runs as the non-root `node` user, exposes 4000, and defines a `HEALTHCHECK` using Node's built-in `fetch`.
- Build context excludes `backend/.env`, `node_modules`, tests, and docs via `.dockerignore` — faster builds and no secrets copied into the image.
- Layer caching: `COPY package*.json` + `npm ci` runs before `COPY src`, so code changes do not reinstall dependencies.
- We did not add a multi-stage build because this JavaScript API has no compile step; there is nothing to compile and discard. A multi-stage build would make sense with TypeScript or a frontend `vite build`. We could still use `npm ci --omit=dev` in a builder stage and copy only production artifacts; for Day 1, single-stage keeps the Dockerfile readable.

#### 8.11 Docker Compose networking, volumes, and health checks

**Simply:** Compose starts several containers on one private network. Containers talk to each other using **service names** as hostnames. Only ports you publish are reachable from your laptop.

**In depth:**
- Compose creates a user-defined bridge network, `bhejodost_net`. Docker's embedded DNS lets the API resolve `mongo` and `redis` to their container IPs.
- Inside the API container, `MONGO_URI` is `mongodb://mongo:27017/bhejodost`. On the host, local development `backend/.env` uses `mongodb://127.0.0.1:27017/bhejodost`. Same code, different config.
- **`ports` vs internal network:** `api` publishes `${PORT:-4000}:4000` (host port → container port). `mongo` and `redis` publish nothing. That is deliberate: databases should not be publicly exposed, and not publishing 27017 avoids a conflict with the MongoDB service already running on this machine.
- **Volumes:** `mongo_data` mounts at `/data/db`, `redis_data` at `/data`. Containers can be recreated without losing data. `docker compose down` keeps volumes; `docker compose down -v` deletes them.
- **`depends_on` with `condition: service_healthy`:** the API starts only after MongoDB and Redis health checks pass. A plain `depends_on` only waits for container start, not readiness. Health checks: `mongosh --eval "db.adminCommand('ping').ok"` and `redis-cli ping`. The API image has its own `HEALTHCHECK` calling `/api/v1/health`.
- Compose reads `backend/.env` for `${VAR}` interpolation. It does not automatically inject all `backend/.env` entries into the container; the `api` service lists them explicitly. `MONGO_URI` is hard-overridden to the service name.
- **Compose is not production orchestration:** single MongoDB node, dev secrets, no auth/TLS. Production would use managed MongoDB/Redis or a replica set, a reverse proxy for TLS, a secrets manager, and an orchestrator (ECS/Kubernetes) or at least hardened Compose behind a proxy.

---

### 9. Likely interview questions with strong sample answers

#### Q1. Walk me through what happens when a user logs in and later refreshes their session.

**Sample answer:**

"Login hits `POST /api/v1/auth/login`. Zod validates and normalizes the body, including lowercasing and trimming the email. The controller calls `loginUser`, which fetches the user with `passwordHash` explicitly selected. If the user is missing, I still run a dummy bcrypt compare and then throw the same `INVALID_CREDENTIALS` 401 as a wrong password, so the response does not reveal whether the email exists. On success, I clear the hash from the in-memory object, sign a 15-minute HS256 access JWT with `sub`, `role`, `type`, `iss`, `aud`, `jti`, and issue a 48-byte random refresh token. Only its SHA-256 hash is stored, in a new token family. The controller returns the user and access token in JSON and sets the raw refresh token in an `HttpOnly`, `SameSite=Lax` cookie scoped to `/api/v1/auth` with a 7-day max age. The client sends the access token as a Bearer header. When it expires, the client calls `/auth/refresh`; the server atomically claims the active refresh token with `findOneAndUpdate`, creates a new token in the same family, sets the rotated cookie, and returns a new access token. If an already-revoked token is replayed, the server revokes the entire family and returns 401."

#### Q2. Why use JWTs instead of server-side sessions? Where would you store the token on the frontend?

**Sample answer:**

"JWTs make access verification stateless: any API instance with the public key or shared secret can verify a token without a session lookup, which simplifies horizontal scaling and lets other services verify identity. Sessions stored in Redis or a database are stateful but make revocation trivial and keep the cookie opaque. I chose a hybrid: stateless short-lived JWT access tokens plus stateful, rotating refresh tokens stored hashed in MongoDB. That gives fast verification and revocable sessions. For storage, localStorage is a bad default for long-lived tokens because any XSS can read it. I keep the access token in memory and send it in the Authorization header; the refresh token lives in an HttpOnly cookie so JavaScript cannot read it. The cost is CSRF considerations for cookie endpoints, which SameSite=Lax mitigates in our same-site setup, and if frontend and API are on different sites I would use SameSite=None; Secure plus CSRF tokens or strict Origin checks."

#### Q3. Explain refresh token rotation and reuse detection. How do you handle race conditions, and why hash refresh tokens?

**Sample answer:**

"Every refresh rotates the token. The old document is atomically marked revoked and a new token is inserted in the same family; the raw value is returned only once and only its SHA-256 hash is stored. Because the token has 384 bits of entropy, SHA-256 is sufficient — a slow password hash adds latency without meaningful brute-force protection. The atomic `findOneAndUpdate` with `revokedAt: null` and `expiresAt > now` ensures only one concurrent request can claim a token. If a token exists but was already revoked, that is a replay signal, so I stamp `reuseDetectedAt` on the whole family and revoke all active tokens in that family; other login sessions remain valid. I also handle the race where a replay arrives between claiming the old token and inserting its replacement: the rotating request re-checks the family for the marker after inserting the new token and revokes it if a replay was detected. A test fires two concurrent refreshes with the same token and asserts at most one succeeds and zero active tokens remain. The trade-off is UX: two legitimate parallel refreshes look like theft and force a re-login, so the frontend should single-flight refresh across tabs, and the server could add a short idempotency grace window if needed."

#### Q4. How does your RBAC work, and what does it not solve? How do you stop someone registering as admin?

**Sample answer:**

"RBAC is layered. Public registration validates `role` against only `customer` and `driver`; `admin` is rejected by Zod. The Mongoose enum rejects unknown roles at the database boundary. Admin routes run `authenticate` first, which returns 401 for missing, invalid, or expired tokens, then `authorize('admin')`, which returns 403 for other roles. I reload the user from MongoDB in `authenticate`, so a role change applies immediately even if the old JWT still says `customer`; the JWT role is not the source of truth. The client also cannot mass-assign fields like `isAdmin` because Zod uses strict objects and the service whitelists fields. RBAC alone is not enough for orders, because a customer must only access their own order and a driver only orders assigned to them. Those ownership checks are authorization too, and I would add them in the Day 2 order service."

#### Q5. Why bcrypt and not SHA-256? Why bcryptjs, and what are the trade-offs?

**Sample answer:**

"Passwords are low-entropy and reused, so hashing must be slow and salted. SHA-256 is fast, which helps attackers run billions of guesses per second, and without salting identical passwords produce identical hashes. bcrypt generates a unique salt per password and has a tunable cost factor; 12 rounds is deliberately expensive. I cap input at 72 bytes because bcrypt ignores anything beyond that. I used bcryptjs because it is pure JavaScript, so it installs and runs identically on Windows and Alpine containers without native build tools. The trade-off is lower throughput than native bcrypt or Argon2id. For a high-login-volume production system I would benchmark Argon2id with appropriate memory and parallelism settings and rate-limit login attempts."

#### Q6. Explain Docker versus a VM, and how your API container talks to MongoDB. Why isn't MongoDB exposed to the host?

**Sample answer:**

"A VM virtualizes hardware and runs its own guest kernel, so it is heavier and more strongly isolated. A container is an isolated process using Linux namespaces and cgroups on the shared host kernel, so it starts fast and is small, but the kernel is a shared security boundary — hence non-root users, minimal images, and no secrets baked into layers. In Compose, all services join the user-defined bridge network `bhejodost_net`. Docker's embedded DNS resolves service names, so the API connects to `mongo:27017`; on the host, local dev connects to `127.0.0.1:27017`. Only port 4000 is published for the API. I intentionally did not publish 27017 or 6379 because databases should stay on the private network, and it also avoids conflicting with the MongoDB already installed on this machine. Health checks plus `depends_on: condition: service_healthy` control startup order, and named volumes persist database files. This is a dev stack; production would add authentication, TLS, secrets management, and likely a managed database."

#### Q7. How do you handle errors consistently in Express without leaking internals?

**Sample answer:**

"I use a central error-handling middleware registered last. Expected failures throw an `ApiError` with an HTTP status, a stable code like `EMAIL_ALREADY_EXISTS`, a safe message, and optional details. The handler also normalizes framework errors — Zod issues, Mongoose validation, bad ObjectIds, duplicate-key 11000, malformed JSON, oversized payloads, and JWT errors. Every response has the same `{ success: false, error: { code, message, details? } }` shape. Anything unrecognized becomes a generic 500, logged server-side; stack traces are never sent in production. Express 5 forwards rejected promises from async handlers automatically. A subtle one: the unique index can still reject a duplicate email even after my `exists` check, so I catch `11000` in the service and convert it to the same 409."

#### Q8. How did you test this, and what would you add before calling it production-ready?

**Sample answer:**

"I used Jest with Supertest against the real Express app and a real MongoDB test database, because unique and TTL indexes are part of the behavior I want to verify. The setup runs before app imports, overrides env vars, requires `NODE_ENV=test` and a database name ending in `_test`, drops the test database per file, and rebuilds indexes. I test the happy paths and the security-relevant failures: duplicate email, role escalation attempts, 401 vs 403, refresh rotation, replay revoking the family, session isolation, expired tokens, logout idempotency, and immediate role-change behavior. Tests use bcrypt cost 4 for speed. Auth rate limiting is now covered by Day 4's Redis-backed limiter. Before production I would add email verification, password reset with single-use tokens, account lockout/breach-password checks, audit logs, HTTPS and secure cookies, secret rotation, refresh-token cleanup metrics, integration tests in GitHub Actions, and observability — structured logs, metrics, and tracing. I would also reconsider caching user lookups in Redis to reduce DB reads under load."

---

### 10. Trade-offs and "why I chose X over Y"

| Decision | Chose | Alternative | Why | What I give up |
|---|---|---|---|---|
| Language | JavaScript (ESM) | TypeScript | Faster to build and explain in 10 hours; ESM is modern and works with Vite later | Compile-time type safety; JSDoc/TS would help on larger teams |
| Framework | Express 5 | Fastify, NestJS | Most recognizable for interviews, minimal, async errors built in | Fewer built-in features than NestJS; conventions are manual |
| Database | MongoDB + Mongoose | PostgreSQL | Flexible documents fit orders/events and geospatial features later; Mongoose gives schema validation | No relational joins/transactions by default; auth data is arguably relational |
| Access token | Short-lived JWT | Server session in Redis/DB | Stateless verification, easy horizontal scaling, natural fit for Socket.io auth later | Revocation is delayed up to token TTL; role/user lookup adds a DB read |
| Refresh token | Opaque random + hashed in DB | JWT refresh token | Revocable, rotatable, replay-detectable; no risk of a weak signing key on a 7-day token | Stateful lookup in MongoDB; more DB writes |
| Refresh hashing | SHA-256 | bcrypt | Token already has 384 bits of entropy; fast lookup by hash | None meaningful; still protect DB dumps |
| Refresh cookie | HttpOnly + SameSite=Lax | Return in JSON / localStorage | Refresh token cannot be read by XSS; browser sends it automatically | CSRF considerations; cross-site deployment needs SameSite=None + CSRF defenses |
| Rotation | Strict reuse detection, family revoke | No rotation / grace window | Detects stolen tokens and limits blast radius to one login family | Parallel refresh can log a session out; needs client single-flight |
| Role source | Reload user from DB each request | Trust `role` in JWT for 15 min | Role changes/deletions take effect immediately | One DB read per authenticated request |
| Password hashing | bcryptjs (cost 12) | bcrypt native, argon2 | Zero native build issues across Windows/Alpine; familiar to interviewers | Slower JS implementation than native bcrypt/argon2 |
| Validation | Zod at the boundary | Manual checks, Joi, express-validator | Type inference, strict object schemas, composable, already in required stack | Some duplication with Mongoose schema rules |
| Container base | `node:24-alpine` | `node:24` Debian slim | Small image, matches local Node major version, pure-JS deps avoid native build issues | musl edge cases with some native modules (not used yet) |
| Dockerfile | Single-stage, prod deps only | Multi-stage | No build step for plain JS, simpler to read | Slightly larger than a pruned artifact copy; multi-stage becomes useful with TypeScript |
| DB ports | Not published to host | Publish 27017/6379 | Safer, avoids conflict with local MongoDB, matches production topology | Host GUI tools need `docker compose exec` or a temporary port override |
| Redis | Provisioned but unused on Day 1 | Wire it now | Keeps Day 1 focused on auth/RBAC; avoids idle connections before the caching/socket design exists | Slight unused service overhead; Compose waits for a service not yet used |
| Tests | Real MongoDB (`bhejodost_test`) | `mongodb-memory-server` or mocks | Exercises real unique indexes, `findOneAndUpdate`, TTL index setup; no binary download | Tests require a MongoDB reachable at 127.0.0.1:27017 or `TEST_MONGO_URI` |

---

### 11. Scaling and failure questions (Day 1 scope)

#### What happens with multiple API instances behind a load balancer?

- **Access tokens:** Any instance with the same `JWT_ACCESS_SECRET` can verify them. No sticky sessions are needed for REST. In production, rotate secrets carefully; `HS256` requires every verifier to hold the signing secret. For multi-service trust, prefer `RS256`/`EdDSA` with a private signing key and public keys via JWKS (`kid` header).
- **Refresh rotation:** All instances share MongoDB, and the `findOneAndUpdate` claim is atomic at the document level. Two instances handling simultaneous refresh requests cannot both claim the same token. No in-memory session state exists to get out of sync.
- **Role changes:** Because every instance reloads the user from MongoDB, a role change is visible everywhere immediately.
- **CORS, cookies, env:** Every instance must share the same `CORS_ORIGINS`, `JWT_*`, TTL, and cookie settings. The load balancer terminates TLS; `COOKIE_SECURE=true` and `SameSite` must match the external site layout.
- **Compose scaling caveat:** There is no fixed `container_name`, so replicas are not blocked by naming, but a fixed host port mapping (`4000:4000`) cannot be bound by multiple containers. To scale, put a reverse proxy (Nginx/Traefik) in front and do not publish the API port directly, or use an orchestrator. Local Compose is not the production scaling layer.
- **Sessions after restart:** Access tokens survive API restarts (stateless). Refresh tokens survive in MongoDB. A restart loses no auth state unless MongoDB itself is lost.

#### What breaks at 100k users / 100k drivers?

- **bcrypt is CPU-bound.** Login/register throughput is limited by hashing cost; Node's main thread can be blocked by bcryptjs. Mitigations: rate limiting, worker threads or a native/offloaded hasher, capacity planning, and never lowering rounds below a safe threshold just for throughput. The heavy 100k-driver load later is location updates, not password logins — handled with Socket.IO, per-driver Redis rate limits, and the Redis adapter (Days 3–4).
- **MongoDB is the Day 1 bottleneck/SPOF.** Use a replica set (primary for writes, secondaries for reads), proper indexes, connection pooling, and monitoring. During a network partition, auth writes (registration, refresh rotation) should prefer **consistency over availability (CP)**: accepting duplicate registrations or allowing two refresh claims would be unsafe. Read-only health or public content might be served from cache if needed.
- **Per-request user lookup:** At high request rates, one MongoDB read per authenticated request is expensive. Options: cache `userId → {role, tokenVersion}` in Redis with short TTL and invalidate on role change (Day 4), or trust the 15-minute role claim and accept staleness. This is a consistency vs latency/availability trade-off.
- **Refresh token collection growth:** Every login and refresh adds a document. TTL cleans expired ones, but active sessions accumulate. Indexes on `familyId`/`user` keep family revocation fast. Archive or cap concurrent sessions per user if needed.
- **Refresh storm:** Many clients refreshing at once create writes. Client single-flight refresh, jittered expiry/refresh timing, and a token-rotation grace cache reduce load. Sharding by `user` can distribute writes if the collection becomes huge.
- **Availability:** The API currently fails fast at startup if MongoDB is unreachable, and authenticated requests fail if MongoDB is down because of the user lookup. With multiple instances and health checks, a load balancer removes unhealthy instances; without MongoDB, auth cannot be served correctly.

#### Race conditions already handled on Day 1

| Race | Protection |
|---|---|
| Two registrations with the same email | Unique index on `email`; service converts `11000` to `409 EMAIL_ALREADY_EXISTS` |
| Two refresh requests with the same token | Atomic `findOneAndUpdate` claim; loser triggers reuse detection |
| Replay of a rotated refresh token | Token families + revoke all active tokens in the family |
| Admin locking themselves out | Explicit self-demotion guard |
| Duplicate refresh-token inserts | Unique index on `tokenHash` (384-bit randomness makes collisions negligible) |

#### Reconnect/auth behaviour (preview, not implemented yet)

When sockets arrive, the client presents the access token during the Socket.io handshake. If it is expired, the client must refresh over HTTP first and reconnect with the new access token. The same token families and 15-minute access TTL apply; refresh-token rotation prevents stolen cookies from being replayed. Socket reconnection at scale (rooms, Redis adapter, missed events) is covered on Days 3–4.

---

### 12. Day 1 checklist

- [x] `npm install` succeeds; lockfile committed
- [x] `npm run seed:admin` creates an admin and is idempotent
- [x] `npm run dev` starts API locally and connects to MongoDB
- [x] `npm test` passes: 3 suites, 24 tests (Day 1 baseline; 35 tests after Day 2)
- [x] Docker image builds and all three Compose services report healthy
- [x] `docker compose exec api npm run seed:admin` works
- [x] Register/login/refresh/me/logout work against the Dockerized API
- [x] Customer/driver get 403 on `/api/v1/admin/users`; admin gets 200
- [x] `backend/.env` is not tracked by Git
- [x] `docs/INTERVIEW_GUIDE.md` includes Day 1 concepts, Q&A, trade-offs, scaling, and diagrams

**Day 1 complete.** Day 2 (order model and state machine) is implemented in the section below. The next unstarted milestone is Day 3 — Live GPS tracking and Socket.io.

---

## Day 2 — Order model and lifecycle state machine

### 1. What was built

- `Order` model with a strict lifecycle: `pending → assigned → picked_up → in_transit → delivered`, plus `cancelled` before pickup.
- Explicit state machine in `backend/src/constants/orderStatus.js`:
  - `ORDER_STATUS` enum values used by Zod, Mongoose, and the service.
  - `ORDER_TRANSITIONS` — the only legal one-step transitions.
  - `ORDER_TRANSITION_ROLES` — which role may perform each transition.
  - `canTransition()` / `rolesAllowedForTransition()` helpers.
- Role **and ownership** authorization:
  - Customers create orders, list/read only their own, and cancel their own orders before pickup.
  - Drivers list/read only orders assigned to them and advance them through `picked_up → in_transit → delivered`.
  - Admins list/read every order, assign a pending order to a driver, cancel any non-terminal order, and may override a driver transition operationally.
- Race-safe writes using **atomic conditional updates** (`findOneAndUpdate` with the expected current status), so two concurrent assignments or two concurrent `picked_up` updates cannot both succeed.
- Append-only `statusHistory` audit trail embedded in the order document (`status`, `changedBy`, `changedAt`, `note`).
- Human-readable, non-sequential order numbers (`LT-YYYYMMDD-XXXXXX`) with collision retry on the unique index.
- Indexes for the three real access patterns: customer history, driver job list, and admin status board.
- 11 new integration tests; the full suite is now **4 suites / 35 tests passing**.

### 2. Project structure additions

```text
backend/src/
├── constants/
│   └── orderStatus.js        # statuses, transition map, role matrix
├── controllers/
│   └── order.controller.js
├── models/
│   └── order.model.js
├── routes/
│   └── order.routes.js
├── services/
│   └── order.service.js      # state machine + ownership + atomic updates
└── validators/
    └── order.validator.js
backend/tests/
└── orders.test.js
```

`backend/src/routes/index.js` mounts the new router at `/api/v1/orders`.

### 3. Order state machine

```mermaid
stateDiagram-v2
    [*] --> pending: customer creates order
    pending --> assigned: admin assigns driver
    pending --> cancelled: customer (owner) or admin
    assigned --> picked_up: assigned driver (or admin override)
    assigned --> cancelled: customer (owner) or admin
    picked_up --> in_transit: assigned driver (or admin override)
    in_transit --> delivered: assigned driver (or admin override)
    delivered --> [*]
    cancelled --> [*]
```

| From | To | Allowed roles | Extra condition |
|---|---|---|---|
| `pending` | `assigned` | admin | Order must be unassigned |
| `pending` | `cancelled` | customer (owner), admin | — |
| `assigned` | `picked_up` | driver (assigned), admin | Driver must be the assigned driver |
| `assigned` | `cancelled` | customer (owner), admin | — |
| `picked_up` | `in_transit` | driver (assigned), admin | Driver must be the assigned driver |
| `in_transit` | `delivered` | driver (assigned), admin | Driver must be the assigned driver |
| `delivered` | — | — | Terminal |
| `cancelled` | — | — | Terminal |

Design rules:

- **One source of truth.** The transition map is data, not scattered `if` statements. The service asks `canTransition(current, next)` before writing.
- **Three validation layers.** Zod rejects unknown status values and wrong payload shapes; the Mongoose enum rejects bad data at the persistence boundary; the service rejects *semantically* illegal transitions based on the current state.
- **409 for illegal transitions, not 400.** The request is well-formed; it conflicts with the resource's current state. That is a `409 Conflict` with `INVALID_ORDER_STATUS_TRANSITION` and `details: { from, to }`.
- **403 for authorization, 409 for state.** A wrong driver gets `403 ORDER_ACCESS_DENIED`; a correct driver trying to jump from `assigned` straight to `delivered` gets `409`.
- **Terminal states are final.** `delivered` and `cancelled` have no outgoing transitions, including cancellation of a delivered order.

### 4. API reference (Day 2)

Base URL: `/api/v1`. Every endpoint below requires `Authorization: Bearer <accessToken>`.

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `POST` | `/orders` | Customer | Create a `pending` order |
| `GET` | `/orders?status=&page=&limit=` | Any authenticated user | Role-scoped list |
| `GET` | `/orders/:orderId` | Owner, assigned driver, admin | Single order |
| `PATCH` | `/orders/:orderId/assign` | Admin | Assign a driver to a pending order |
| `PATCH` | `/orders/:orderId/status` | Assigned driver, admin | Advance to `picked_up`, `in_transit`, or `delivered` |
| `PATCH` | `/orders/:orderId/cancel` | Owner (customer), admin | Cancel before pickup |

List scoping is applied **server-side** and cannot be overridden by query parameters:

| Role | Rows returned |
|---|---|
| Customer | `customer = req.user._id` |
| Driver | `driver = req.user._id` |
| Admin | All orders |

#### Create an order

```json
{
  "pickup": {
    "address": "12 MG Road, Bengaluru",
    "lat": 12.9716,
    "lng": 77.5946
  },
  "dropoff": {
    "address": "45 Church Street, Bengaluru",
    "lat": 12.9756,
    "lng": 77.6036
  },
  "recipient": {
    "name": "Ravi Kumar",
    "phone": "+91 98765 43210"
  },
  "parcel": {
    "description": "Small electronics box",
    "weightKg": 1.5
  },
  "notes": "Call on arrival"
}
```

- `lat` and `lng` are optional, but must be supplied together and within valid ranges.
- `notes` and `parcel.weightKg` are optional.
- Unknown fields are rejected (`.strict()`), so a client cannot inject `customer`, `driver`, `status`, or `orderNumber`.

Response (`201`):

```json
{
  "success": true,
  "data": {
    "order": {
      "id": "6753a1b2c3d4e5f6a7b8c9d0",
      "orderNumber": "LT-20261218-7KQ9ZM",
      "customer": {
        "id": "6752f2d8c1a4e8f3a1b2c3d4",
        "name": "Asha Customer",
        "email": "asha@example.com",
        "role": "customer"
      },
      "driver": null,
      "status": "pending",
      "pickup": {
        "address": "12 MG Road, Bengaluru",
        "lat": 12.9716,
        "lng": 77.5946
      },
      "dropoff": {
        "address": "45 Church Street, Bengaluru",
        "lat": 12.9756,
        "lng": 77.6036
      },
      "recipient": { "name": "Ravi Kumar", "phone": "+91 98765 43210" },
      "parcel": { "description": "Small electronics box", "weightKg": 1.5 },
      "notes": "Call on arrival",
      "statusHistory": [
        {
          "status": "pending",
          "changedBy": "6752f2d8c1a4e8f3a1b2c3d4",
          "changedAt": "2026-12-18T10:00:00.000Z",
          "note": "Order created"
        }
      ],
      "assignedAt": null,
      "pickedUpAt": null,
      "deliveredAt": null,
      "cancelledAt": null,
      "cancellationReason": null,
      "createdAt": "2026-12-18T10:00:00.000Z",
      "updatedAt": "2026-12-18T10:00:00.000Z"
    }
  }
}
```

The customer and driver are populated with `name`, `email`, and `role` only; `passwordHash` is never selectable in these queries and is stripped by the `User` JSON transform as a second layer.

#### List orders

```http
GET /api/v1/orders?status=pending&page=1&limit=20
```

Response (`200`):

```json
{
  "success": true,
  "data": { "orders": [] },
  "meta": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
}
```

`status` is optional and must be one of the six statuses. Unknown query parameters and out-of-range pagination return `400 VALIDATION_ERROR`.

#### Assign a driver (admin)

```json
{ "driverId": "6752f2d8c1a4e8f3a1b2c3d4" }
```

Success returns the order with `status: "assigned"`, the populated `driver`, `assignedAt`, and an appended history entry:

```json
{
  "status": "assigned",
  "changedBy": "<admin id>",
  "changedAt": "2026-12-18T10:05:00.000Z",
  "note": "Assigned to Driver One"
}
```

The target user must exist and have the `driver` role:
- unknown id → `404 DRIVER_NOT_FOUND`
- existing non-driver → `400 INVALID_DRIVER`
- order not `pending` → `409 INVALID_ORDER_STATUS_TRANSITION`

#### Advance an order (assigned driver)

```json
{ "status": "picked_up", "note": "Parcel collected" }
```

Only `picked_up`, `in_transit`, and `delivered` are accepted here. Assignment and cancellation have dedicated endpoints so they cannot be performed accidentally through a generic status update. The response includes the new status and the matching timestamp (`pickedUpAt`, `deliveredAt`).

#### Cancel an order

```json
{ "reason": "Changed my plans" }
```

`reason` is optional. Success returns `status: "cancelled"`, `cancelledAt`, `cancellationReason`, and a history entry. Cancellation is allowed only from `pending` or `assigned`; after pickup the parcel is already in the driver's hands, so cancellation returns `409`.

#### New error codes

| Status | Code | When |
|---|---|---|
| 400 | `INVALID_DRIVER` | Assignment target exists but is not a driver |
| 403 | `ORDER_ACCESS_DENIED` | Authenticated, but not the order owner, assigned driver, or admin |
| 404 | `ORDER_NOT_FOUND` | Order id does not exist |
| 404 | `DRIVER_NOT_FOUND` | Assignment target id does not exist |
| 409 | `INVALID_ORDER_STATUS_TRANSITION` | Illegal transition, terminal state, or a concurrent modification won the race |

### 5. Data model (Day 2)

```mermaid
erDiagram
    USER ||--o{ ORDER : "places as customer"
    USER ||--o{ ORDER : "delivers as driver"
    ORDER {
        ObjectId _id PK
        string orderNumber UK "LT-YYYYMMDD-XXXXXX"
        ObjectId customer FK
        ObjectId driver FK "null until assigned"
        string status "pending | assigned | picked_up | in_transit | delivered | cancelled"
        object pickup "address, lat, lng"
        object dropoff "address, lat, lng"
        object recipient "name, phone"
        object parcel "description, weightKg"
        string notes
        array statusHistory "status, changedBy, changedAt, note"
        date assignedAt
        date pickedUpAt
        date deliveredAt
        date cancelledAt
        string cancellationReason
        date createdAt
        date updatedAt
    }
```

Indexes created on `orders`:

| Index | Supports |
|---|---|
| unique `{ orderNumber: 1 }` | Uniqueness and lookup by human-readable number |
| `{ customer: 1, createdAt: -1 }` | "My orders, newest first" |
| `{ driver: 1, status: 1, createdAt: -1 }` | Driver job list filtered by status |
| `{ status: 1, createdAt: -1 }` | Admin/ops board filtered by status |

The schema uses `versionKey: false`; concurrency control comes from conditional updates on `status` rather than Mongoose's `__v`.

### 6. How to test Day 2

#### Automated tests

MongoDB must be running on `127.0.0.1:27017` (or set `TEST_MONGO_URI`). From `D:\Delivery`:

```powershell
Set-Location D:\Delivery
npm test
```

Expected result:

```text
Test Suites: 4 passed, 4 total
Tests:       35 passed, 35 total
```

That was the Day 2 result. After Day 3 the full suite is **5 suites / 42 tests**; see section 7 of Day 3 below.

The 11 new tests in `backend/tests/orders.test.js` cover:

- **Creation** — pending status, order-number format and uniqueness, populated customer without `passwordHash`, initial history entry, persistence; unauthenticated/non-customer rejection; invalid coordinates, missing sections, bad phone, negative weight, unknown fields.
- **Listing** — customer/driver/admin scoping, status filtering, pagination metadata, newest-first ordering, rejected unknown status and query parameters.
- **Retrieval** — owner, assigned driver, and admin allowed; other customer and unassigned driver get `403`; invalid and missing ids.
- **Assignment** — admin-only, driver role validation, unknown driver, repeat assignment, driver sees the job.
- **Assignment race** — two concurrent assignments: exactly one `200`, one `409`, one driver, one `assigned` history entry.
- **Happy-path state machine** — `assigned → picked_up → in_transit → delivered`, timestamps, five-entry history, terminal-state enforcement.
- **Guard rails** — wrong driver, customer using the driver endpoint, skipped transitions, assignment/cancellation through the status endpoint, oversized notes, unknown fields, admin override.
- **Transition race** — two concurrent `picked_up` updates: one `200`, one `409`, one history entry.
- **Cancellation** — owner-only for customers, drivers blocked, reason stored, repeat cancellation rejected, assigned-but-not-picked-up allowed, picked-up/delivered rejected, admin cancellation, payload validation.

#### Manual smoke test (PowerShell)

Start the API (`npm run dev` or `docker compose up -d`) and seed the admin (`npm run seed:admin`). Then:

```powershell
$base = 'http://localhost:4000/api/v1'

# 1. Register a customer and a driver
$customerBody = @{
  name = 'Asha Customer'; email = 'asha@example.com'
  password = 'Password123'; role = 'customer'
} | ConvertTo-Json

$customer = Invoke-RestMethod -Method Post -Uri "$base/auth/register" `
  -ContentType 'application/json' -Body $customerBody
$customerHeaders = @{ Authorization = "Bearer $($customer.data.accessToken)" }

$driverBody = @{
  name = 'Dev Driver'; email = 'driver@example.com'
  password = 'Password123'; role = 'driver'
} | ConvertTo-Json

$driver = Invoke-RestMethod -Method Post -Uri "$base/auth/register" `
  -ContentType 'application/json' -Body $driverBody
$driverHeaders = @{ Authorization = "Bearer $($driver.data.accessToken)" }
$driverId = $driver.data.user.id

# 2. Login as the seeded admin
$admin = Invoke-RestMethod -Method Post -Uri "$base/auth/login" `
  -ContentType 'application/json' `
  -Body (@{ email = 'admin@bhejodost.dev'; password = 'Admin@12345' } | ConvertTo-Json)
$adminHeaders = @{ Authorization = "Bearer $($admin.data.accessToken)" }

# 3. Customer creates an order
$orderBody = @{
  pickup   = @{ address = '12 MG Road, Bengaluru'; lat = 12.9716; lng = 77.5946 }
  dropoff  = @{ address = '45 Church Street, Bengaluru'; lat = 12.9756; lng = 77.6036 }
  recipient = @{ name = 'Ravi Kumar'; phone = '+91 98765 43210' }
  parcel   = @{ description = 'Small electronics box'; weightKg = 1.5 }
  notes    = 'Call on arrival'
} | ConvertTo-Json -Depth 5

$order = Invoke-RestMethod -Method Post -Uri "$base/orders" `
  -Headers $customerHeaders -ContentType 'application/json' -Body $orderBody
$orderId = $order.data.order.id
$order.data.order | ConvertTo-Json -Depth 6

# 4. Customer sees only their own orders
Invoke-RestMethod -Uri "$base/orders" -Headers $customerHeaders |
  ConvertTo-Json -Depth 6

# 5. Admin assigns the driver
Invoke-RestMethod -Method Patch -Uri "$base/orders/$orderId/assign" `
  -Headers $adminHeaders -ContentType 'application/json' `
  -Body (@{ driverId = $driverId } | ConvertTo-Json) |
  ConvertTo-Json -Depth 6

# 6. Driver advances the order
foreach ($status in @('picked_up', 'in_transit', 'delivered')) {
  Invoke-RestMethod -Method Patch -Uri "$base/orders/$orderId/status" `
    -Headers $driverHeaders -ContentType 'application/json' `
    -Body (@{ status = $status } | ConvertTo-Json) |
    Select-Object -ExpandProperty data |
    Select-Object -ExpandProperty order |
    Select-Object orderNumber, status
}

# 7. Illegal transition after delivery -> expect 409
try {
  Invoke-RestMethod -Method Patch -Uri "$base/orders/$orderId/status" `
    -Headers $driverHeaders -ContentType 'application/json' `
    -Body (@{ status = 'picked_up' } | ConvertTo-Json)
} catch {
  [int]$_.Exception.Response.StatusCode
  $_.ErrorDetails.Message
}

# 8. Create and cancel a second order
$second = Invoke-RestMethod -Method Post -Uri "$base/orders" `
  -Headers $customerHeaders -ContentType 'application/json' -Body $orderBody

Invoke-RestMethod -Method Patch -Uri "$base/orders/$($second.data.order.id)/cancel" `
  -Headers $customerHeaders -ContentType 'application/json' `
  -Body (@{ reason = 'Changed my plans' } | ConvertTo-Json) |
  ConvertTo-Json -Depth 6
```

#### What to check in MongoDB (optional)

```powershell
docker compose exec mongo mongosh bhejodost --eval `
  "db.orders.find({}, { orderNumber: 1, status: 1, customer: 1, driver: 1, statusHistory: 1 }).pretty()"
```

You should see one document per order with embedded history, a null driver until assignment, and timestamps set as the order progresses.

### 7. Concepts used today

#### 7.1 Finite state machines

**Simply:** An order can only be in one of six states, and only certain moves are legal. You cannot deliver an order that was never picked up, and you cannot cancel one that is already delivered.

**In depth:**
- A finite state machine (FSM) is a set of states, a set of events/transitions, and a start state. Here the states are `pending`, `assigned`, `picked_up`, `in_transit`, `delivered`, `cancelled`; the start state is `pending`.
- Encoding transitions as a map (`ORDER_TRANSITIONS`) makes illegal moves impossible by construction and keeps the rules reviewable in one file. Adding a state later means updating one map plus the enum, not hunting through controllers.
- Statuses are strings, not numbers. Strings are self-describing in logs, API responses, and MongoDB queries; numbers save bytes but make debugging and ad-hoc queries harder. At this scale clarity wins.
- **Illegal transition vs validation error:** a malformed body is `400`; a well-formed request that conflicts with current state is `409`. Clients can distinguish "fix your request" from "reload the order and show the current state".
- **Why not use a library (XState)?** For six states and one actor type, a map plus two helper functions is smaller and easier to explain. A library pays off with parallel states, guards, and many event types (for example, a full workflow engine).
- **Why not enforce transitions only in the UI?** The UI is not a security boundary. The server must be the authority, because clients can call the API directly.

#### 7.2 Race-safe writes with atomic conditional updates

**Simply:** Before changing an order, the service re-checks the current status inside the same database write. If another request changed it first, this request changes zero documents and returns `409` instead of overwriting.

**In depth:**
- The service reads the order first to produce precise errors (404 vs 409 vs 403) and to know the expected status.
- It then writes with a **compare-and-swap condition**:
  ```js
  Order.findOneAndUpdate(
    { _id: orderId, status: 'assigned' },
    { $set: { status: 'picked_up', pickedUpAt: now }, $push: { statusHistory: entry } },
    { returnDocument: 'after', runValidators: true },
  )
  ```
  MongoDB evaluates the filter and applies the update atomically on a single document. Only one concurrent request can match `status: 'assigned'`.
- Assignment uses `{ _id, status: 'pending', driver: null }`. Two admins dispatching different drivers cannot both win; the loser gets `409`.
- A naive read-check-write (`if (order.status === 'assigned') { order.status = 'picked_up'; await order.save(); }`) has a **lost update** race: both requests read `assigned`, both write, and the history may record duplicate or contradictory events.
- **Why not a MongoDB transaction?** The invariant here lives inside one document. Single-document writes are already atomic, so a multi-document transaction adds latency and complexity without adding safety. If history were a separate collection, a transaction (or an idempotent outbox) would be needed.
- **Why not an optimistic `version` field?** The conditional status *is* the compare-and-swap token. A version field is useful when many unrelated fields can change concurrently; here the state transition is the operation.
- **Idempotency caveat:** A client that retries a successful `picked_up` request after a network timeout receives `409`, because the transition already happened. That is correct state-wise but not idempotent. Production systems add an `Idempotency-Key` header and store the response, or treat "same target status by the same actor" as a no-op. This is a deliberate Day 2 gap.

#### 7.3 RBAC plus ownership (coarse + fine-grained authorization)

**Simply:** Role checks answer "may a driver use this endpoint?" Ownership checks answer "may *this* driver touch *this* order?"

**In depth:**
- Route-level `authorize(...)` gives a cheap first gate:
  - create: `customer`
  - assign: `admin`
  - status: `driver` or `admin`
  - cancel: `customer` or `admin`
- The service then checks the resource relationship:
  - customer → `order.customer` must equal `req.user._id`;
  - driver → `order.driver` must equal `req.user._id`;
  - admin → allowed.
- The client never supplies `customerId`; the controller uses `req.user._id`. Combined with strict Zod schemas, this blocks mass assignment of `customer`, `driver`, `status`, and `orderNumber`.
- **Why `403` instead of `404` for someone else's order?** The id is an unguessable 24-hex ObjectId, and `403` is clearer for debugging. A stricter privacy posture would return `404` to avoid confirming that an order exists. Either is defensible; consistency matters.
- RBAC alone is insufficient: two customers share the same role, but one must not read or cancel the other's order. That is why ownership lives in the service, not in `authorize`.
- Driver progression requires both the role (`driver`) **and** assignment (`order.driver === req.user._id`), otherwise any driver could deliver any parcel.

#### 7.4 Audit trail with embedded status history

**Simply:** Every status change appends who changed it, when, and an optional note. The order document tells its own story.

**In depth:**
- `statusHistory` is append-only from the service. No endpoint lets a client edit or delete history entries.
- Embedding is a good fit because history is bounded (roughly five entries per order) and always read with the order. One document read returns the full timeline; one atomic update changes the status and appends the event together.
- A separate `order_events` collection would be better for unbounded, high-volume telemetry (GPS pings on Day 3) or for cross-order analytics. It would require transactions or an outbox to keep order state and events consistent.
- History entries store `changedBy` as a user id. Populating every historical actor on every read would be expensive; the API returns ids, and the UI can resolve names from its user cache if needed.
- The `note` field is free text and is **not** a security control; authorization happens before the write. It is capped at 300 characters to bound document growth.

#### 7.5 Human-readable unique order numbers

**Simply:** Customers and support staff refer to `LT-20261218-7KQ9ZM`, not a 24-character hex id.

**In depth:**
- Format: `LT-` + UTC date (`YYYYMMDD`) + six random characters from a 32-character alphabet that omits ambiguous `0/O/1/I`.
- Six characters give `32^6 ≈ 1.07 billion` combinations per day. Collisions are rare but possible, so the field has a **unique index** and creation retries up to five times on duplicate-key error `11000`.
- `crypto.randomInt` is used instead of `Math.random` because order numbers are visible identifiers; predictable sequences make enumeration easier. The suffix is random, so order numbers do not leak volume.
- Alternatives:
  - **Database sequence/counter:** gapless and compact, but a hotspot and a contention point; gaps appear on failure anyway.
  - **UUID/ULID:** unique but unpleasant to read aloud.
  - **Hash of ObjectId:** deterministic but longer and still not human-friendly.
- The order number is a **display and support key**, not the authorization key. All endpoints use the ObjectId `:orderId`, so guessing an order number does not grant access.

#### 7.6 Query scoping, filtering, and indexes

**Simply:** The server decides which orders a user can see, and indexes match the three ways orders are actually queried.

**In depth:**
- The list filter is built from `req.user.role`, never from a client-supplied `customer` or `driver` parameter. A customer cannot ask for someone else's orders by changing a query string.
- Supported filters: `status`, `page`, `limit`. Strict Zod rejects unknown parameters, which prevents accidental "silently ignored filter" bugs.
- Sort is `{ createdAt: -1, _id: -1 }`; `_id` is a deterministic tie-breaker when two documents share a millisecond timestamp. Without it, pagination can duplicate or skip rows.
- Indexes mirror the filters and sorts:
  - customer history → `{ customer: 1, createdAt: -1 }`
  - driver jobs → `{ driver: 1, status: 1, createdAt: -1 }`
  - admin board → `{ status: 1, createdAt: -1 }`
- `skip`/`limit` is fine at portfolio scale. Deep offsets get slower because MongoDB must walk skipped documents; keyset pagination (`createdAt < cursor`) is the production fix.
- `countDocuments` runs in parallel with the page query; it is a second query and can be expensive on very large collections. Caching counts or returning `hasMore` instead of totals are common alternatives.

#### 7.7 Nested Mongoose schemas and API serialization

- `pickup`, `dropoff`, `recipient`, and `parcel` are nested schemas with `_id: false`, because they are value objects, not independently addressable resources.
- Nested schemas give per-field validation and trimming while keeping the document readable (`order.pickup.address`).
- The root `toJSON` transform maps `_id → id` and removes `_id`, matching the Day 1 API convention. `versionKey: false` keeps `__v` out of responses.
- Populated `customer` and `driver` docs go through the `User` transform, so they expose `id` and never `passwordHash`.
- `changedBy` in history is serialized as a hex string because it is not populated; this is intentional to avoid N+1 lookups on every order read.

#### 7.8 Intent-revealing endpoints

- `assign`, `status`, and `cancel` are separate endpoints even though all three change `status`.
- Each endpoint has a different payload, permission set, and side effects:
  - assign needs `driverId` and sets `assignedAt`;
  - status accepts only forward driver transitions and sets progression timestamps;
  - cancel needs a reason and sets `cancelledAt`.
- A single `PATCH /orders/:id { status: ... }` would need conditional payload rules and would make it easy to cancel without a reason or assign without a driver. Separate endpoints keep Zod schemas strict and the route table self-documenting.
- The trade-off is more routes; the benefit is clearer authorization and fewer invalid combinations.

### 8. Likely interview questions with strong sample answers

#### Q1. Walk me through the order lifecycle and how you enforce it.

**Sample answer:**

"An order starts as `pending` when a customer creates it. An admin assigns a driver, which moves it to `assigned`. The assigned driver then moves it to `picked_up`, `in_transit`, and finally `delivered`. Before pickup, the customer or an admin can cancel it; after pickup it cannot be cancelled. I encode the legal one-step transitions in a single `ORDER_TRANSITIONS` map and the allowed roles per transition in `ORDER_TRANSITION_ROLES`. Zod validates the payload, the Mongoose enum protects persistence, and the service checks `canTransition(current, next)` before writing. Illegal transitions return `409 INVALID_ORDER_STATUS_TRANSITION` with `{ from, to }` details, which lets the client refresh and show the true state. `delivered` and `cancelled` are terminal."

#### Q2. Two admins assign different drivers at the same moment. What happens?

**Sample answer:**

"Both requests read the order as `pending`, but the write is a single atomic `findOneAndUpdate` with the filter `{ _id, status: 'pending', driver: null }`. MongoDB applies the filter and update atomically on the document, so only one request can match. The winner sets the driver and appends the assignment event; the loser matches zero documents and receives `409 INVALID_ORDER_STATUS_TRANSITION`. The same compare-and-swap pattern protects status transitions, so two concurrent `picked_up` requests cannot both append history. I have tests that fire both requests concurrently and assert exactly one `200`, one `409`, and one history entry."

#### Q3. How is authorization different from authentication here, and where do ownership checks live?

**Sample answer:**

"Authentication is the Bearer JWT check in `authenticate`, which also reloads the user so role changes apply immediately. Authorization has two layers. Route-level `authorize(...)` checks the coarse role: only customers create, only admins assign, only drivers or admins progress, and only customers or admins cancel. Then the order service checks ownership: a customer can only read or cancel an order where `order.customer` is their id, and a driver can only progress an order where `order.driver` is their id. RBAC alone is not enough because two customers share a role but must not see each other's orders. The client never supplies its own customer id; the controller uses `req.user._id`, and strict Zod schemas reject injected fields."

#### Q4. Why embed status history instead of using a separate events collection?

**Sample answer:**

"Order history is bounded and always read with the order, so embedding is a natural fit. One document read returns the order and its full timeline, and one atomic update changes the status and appends the event together, so they cannot drift apart. A separate collection would be better for unbounded or high-volume events, such as GPS pings, or for cross-order analytics, but then I would need a transaction or an outbox to keep the order state and event log consistent. I also keep the history append-only in the service; there is no endpoint that edits or deletes entries. The `changedBy` field stores a user id rather than a populated name to avoid N+1 lookups on every read."

#### Q5. How do you generate order numbers, and what happens on a collision?

**Sample answer:**

"I use `LT-YYYYMMDD-XXXXXX`, where the suffix is six characters from a 32-character alphabet that omits ambiguous characters. That is about 1.07 billion combinations per day. The order number has a unique index, and creation catches duplicate-key error `11000` and retries up to five times with a new random suffix. I use `crypto.randomInt`, not `Math.random`, because these identifiers are user-visible and should not be predictable. A database sequence would be compact but creates a write hotspot; a UUID would be unique but hard to read over the phone. The order number is for display and support only: every endpoint still authorizes by ObjectId, so knowing an order number does not grant access."

#### Q6. Why separate assign/status/cancel endpoints instead of one PATCH?

**Sample answer:**

"They have different payloads, permissions, and side effects. Assignment needs a driver id and is admin-only; status progression accepts only `picked_up`, `in_transit`, and `delivered` and is restricted to the assigned driver or an admin; cancellation takes an optional reason and is allowed only before pickup. A generic status PATCH would need conditional validation and would make invalid combinations easy, such as cancelling without a reason or assigning without a driver. Separate endpoints let each Zod schema stay strict and make the route table document the workflow. The cost is a few more routes, which is small compared with the clarity and safety."

#### Q7. What races exist in this design, and which are still unsolved?

**Sample answer:**

"Solved: concurrent assignment and concurrent identical transitions, both via atomic conditional updates; duplicate order numbers via the unique index plus retry; and ownership checks against stale client input by always using `req.user._id`. Unsolved and deliberate for Day 2: client retries are not idempotent, so a repeated successful transition returns `409`; an assigned driver who goes offline leaves the order stuck in `assigned` because there is no reassignment timeout or admin unassign flow; and there is no notification fan-out yet. On Day 3 I will add GPS ingestion and Socket.io events, at which point transition writes will also emit real-time updates, and I will need to decide between emitting inside the request and using an outbox for reliability."

#### Q8. How would this scale to 100k orders a day?

**Sample answer:**

"The current indexes match the three access patterns: customer history, driver jobs filtered by status, and the admin status board. At 100k orders a day, deep `skip` pagination becomes the first problem, so I would switch list endpoints to keyset pagination on `createdAt` and `_id`. `countDocuments` on every list request is also expensive; I would return `hasMore` or cache counts. Writes are single-document and already race-safe, but the orders collection grows continuously, so I would archive terminal orders and consider sharding by customer or a hashed key. Order-number uniqueness across shards needs either a globally coordinated counter or the random-suffix approach I already use. GPS pings should not be embedded in orders; they belong in a time-series or capped collection with a TTL. Finally, transition events should feed a queue or outbox for notifications and analytics instead of doing that work inline."

### 9. Trade-offs and "why I chose X over Y" (Day 2)

| Decision | Chose | Alternative | Why | What I give up |
|---|---|---|---|---|
| State machine | Explicit transition map in constants | Scattered `if` checks, XState | One reviewable source of truth; tiny dependency-free surface | No built-in guards/history/visualizer from a library |
| Status representation | Lowercase strings | Numeric codes | Self-describing in logs, JSON, and ad-hoc Mongo queries | Slightly more bytes per document/index |
| Illegal transition status | `409 Conflict` | `400 Bad Request` | Request is valid; it conflicts with current resource state | Clients must handle a second error class |
| Concurrency control | Conditional `findOneAndUpdate` on status | Read-modify-write, transactions, version field | Atomic single-document compare-and-swap without extra round trips | Retries are not idempotent; conflicts surface as 409 |
| History storage | Embedded append-only array | Separate events collection | Bounded size, read with the order, atomic with status | Not suitable for unbounded telemetry or cross-order analytics |
| Order numbers | Random date-prefixed suffix + unique index + retry | DB sequence, UUID, ObjectId only | Human-readable, non-enumerable, no counter hotspot | Rare retry path; not sortable by creation order |
| Ownership failure | `403 ORDER_ACCESS_DENIED` | `404 ORDER_NOT_FOUND` | Clearer debugging; ids are unguessable ObjectIds | Confirms that an order id exists |
| Driver transitions | Assigned driver or admin override | Driver only | Ops can unblock a delivery when a driver's app fails | Admin override is a powerful action; needs audit/alerting |
| Assignment | Dedicated admin endpoint | Generic status update with `driverId` | Strict payload, clear permission, one side effect | One more route |
| Cancellation window | Pending and assigned only | Anytime before delivery | Once picked up, the parcel is in the driver's possession | Customer cannot cancel in transit; needs a returns flow later |
| List filtering | `status` only | Customer/driver/date filters | Covers the three role views without speculative API surface | Admin analytics need more filters later |
| Pagination | Offset (`skip`/`limit`) | Keyset/cursor | Simple, supports page numbers, fine at portfolio scale | Deep offsets degrade; unstable under heavy inserts |

### 10. Scaling and failure scenarios (Day 2 scope)

#### Multiple API instances

- All order writes go to shared MongoDB and use conditional updates, so no in-memory state can diverge between instances. Two instances handling the same transition race behave exactly like two requests to one instance.
- `authenticate` still reloads the user per request, so role changes and deletions apply immediately on every instance.
- Order numbers are generated per request with `crypto.randomInt`; uniqueness is enforced by the database, not by instance-local counters. No coordination is needed.
- WebSocket fan-out on Day 3 will need Redis Pub/Sub or the Socket.io Redis adapter so events reach clients connected to other instances.

#### What breaks at 100k orders/day

- **Deep pagination:** `skip` walks documents. Switch to keyset pagination.
- **Count queries:** `countDocuments` on every list call becomes expensive. Return `hasMore`, cache counts, or maintain counters.
- **Collection growth:** terminal orders accumulate. Archive completed/cancelled orders to cold storage, or use a TTL/retention policy if business rules allow.
- **Index size:** three compound indexes plus the unique order number cost write throughput and RAM. Monitor index usage and remove unused ones.
- **Sharding:** shard by `customer` for customer-heavy reads, or by a hashed key for even writes. A globally unique human-readable order number becomes harder; the random-suffix design avoids a global counter.
- **Hot orders:** a single popular order receives many reads, but writes are serialized by design. Caching reads is possible, but status changes must invalidate the cache.

#### Failure behavior

- **MongoDB unavailable:** order reads and writes fail; the central error handler returns `500`. There is no partial write, because each transition is one document update.
- **API restart:** in-flight HTTP requests fail, but committed orders and history survive. No server-side state is lost.
- **Driver app offline:** the order stays `assigned` indefinitely. A production system needs an unassign/reassign policy, assignment timeouts, and driver availability tracking.
- **Duplicate client retries:** a retried transition returns `409`, which is safe but not idempotent. Add `Idempotency-Key` support if clients retry automatically.
- **Clock skew:** timestamps are generated by the API server. Multiple instances with skewed clocks can produce slightly out-of-order `changedAt` values. Use NTP and treat database `createdAt`/history as approximate ordering; the status sequence itself is authoritative.
- **Lost notifications (Day 3 preview):** if a transition succeeds but the socket emit fails, clients can miss the event. A transactional outbox or change stream would make notification delivery reliable.

#### Race conditions handled on Day 2

| Race | Protection |
|---|---|
| Two admins assign different drivers | Atomic update filtered on `{ status: 'pending', driver: null }` |
| Two identical status transitions | Atomic update filtered on the expected current status |
| Duplicate order numbers | Unique index + bounded retry on `11000` |
| Customer A cancelling customer B's order | Ownership check against `req.user._id` |
| Unassigned driver progressing an order | Assignment check in the service |
| Client injecting `customer`/`driver`/`status` | Strict Zod schemas + server-derived ids |
| Role changed mid-session | `authenticate` reloads the user on every request |

### 11. Day 2 checklist

- [x] `Order` model with statuses, nested addresses/recipient/parcel, timestamps, and history
- [x] Explicit state machine with transition and role maps
- [x] Customer create/list/read/cancel with ownership checks
- [x] Driver list/read and forward-only progression for assigned orders
- [x] Admin list/read/assign/cancel and operational override
- [x] Atomic conditional updates for assignment and transitions
- [x] Unique human-readable order numbers with retry
- [x] Indexes for customer, driver, and admin access patterns
- [x] Zod validation for every new request shape
- [x] 11 new integration tests; full suite **4 suites / 35 tests passing**
- [x] Race tests for concurrent assignment and concurrent transitions
- [x] `docs/INTERVIEW_GUIDE.md` Day 2 section: API, diagrams, concepts, Q&A, trade-offs, scaling

**Day 2 complete.** Day 3 (live GPS tracking with Socket.IO) and Day 4 (Redis integration, rate limiting, caching, and notifications) are implemented in the sections below. The next unstarted milestone is Day 5 — frontend apps, maps, CI/CD, and deployment.

---

## Day 3 — Live GPS tracking and Socket.IO

### 1. What was built

- **Socket.IO server** attached to the same HTTP server/port as Express in `backend/src/realtime/socket.js`.
- **Handshake authentication** mirroring HTTP `authenticate`:
  - accepts `auth: { token }` or `Authorization: Bearer <token>` on the handshake;
  - verifies the access JWT (signature, expiry, issuer, audience, `type: "access"`);
  - reloads the user from MongoDB so deleted users cannot connect;
  - rejects with `connect_error` carrying `error.data.code` (`UNAUTHORIZED`, `ACCESS_TOKEN_EXPIRED`, `INVALID_ACCESS_TOKEN`).
- **Rooms for targeted fan-out**:
  - `user:<userId>` — every socket joins its personal room on connect;
  - `admins` — admin sockets join automatically;
  - `order:<orderId>` — joined via `order:subscribe` only after the same ownership/role check used by `GET /orders/:orderId`.
- **Real-time order lifecycle events**:
  - order services emit domain events after successful writes (`created`, `assigned`, `status_updated`, `cancelled`);
  - the Socket.IO layer forwards them as `order:updated` to the order room, the customer's room, the driver's room, and admins;
  - Socket.IO de-duplicates sockets that belong to several target rooms, so a customer subscribed to the order receives one event.
- **Live GPS pipeline** shared by REST and sockets:
  - driver emits `location:update` (or calls `POST /orders/:orderId/location`);
  - validated with Zod (lat/lng ranges, optional accuracy/heading/speed, server-assigned timestamp);
  - only the **assigned driver** on an **active order** (`assigned`, `picked_up`, `in_transit`) may publish;
  - persisted as a full `LocationPing` (history) plus an upserted `DriverLocation` (latest snapshot per driver);
  - broadcast as `order:location` to the order room, the customer's room, the driver's room, and admins.
- **Tracking read APIs**:
  - `GET /orders/:orderId/location` — latest ping (same access rules as reading the order);
  - `GET /orders/:orderId/location/history?limit=` — newest-first history;
  - `GET /admin/driver-locations?limit=` — admin live map of the latest position per driver.
- **Geospatial + retention indexes**: 2dsphere index on ping locations, TTL index for `LOCATION_RETENTION_DAYS` (default 7), compound indexes for order history and driver trails.
- **Env + dependencies**: `LOCATION_RETENTION_DAYS` added; `socket.io` added as a dependency and `socket.io-client` as a dev dependency.
- **7 new integration tests**; the full suite is now **5 suites / 42 tests passing**.

### 2. Project structure additions

```text
backend/src/
├── events/
│   └── orderEvents.js          # process-local domain event bus
├── models/
│   ├── geoPoint.schema.js      # shared GeoJSON Point sub-schema
│   ├── locationPing.model.js   # ping history (2dsphere + TTL)
│   └── driverLocation.model.js # latest snapshot per driver (unique driver)
├── realtime/
│   └── socket.js               # Socket.IO auth, rooms, event handlers + fan-out
├── controllers/
│   └── location.controller.js
├── services/
│   └── location.service.js
├── validators/
│   └── location.validator.js
└── utils/
    └── ids.js                  # idOf()/sameId() shared across services
backend/tests/
└── realtime.test.js
```

`backend/src/server.js` now creates the HTTP server, attaches Socket.IO, and closes both during graceful shutdown. `backend/src/utils/ids.js` was extracted from the Day 2 order service and reused by the location service and socket layer.

### 3. Realtime architecture

```mermaid
flowchart LR
    Customer["Customer app / test client"] -->|"REST + WebSocket"| API["Express 5"]
    Driver["Driver app / test client"] -->|"REST + WebSocket"| API
    Admin["Admin dashboard"] -->|"REST + WebSocket"| API

    API --> Routes["REST routes"]
    Routes --> Services["order.service / location.service"]
    Services --> Mongo[("MongoDB: orders, locationpings, driverlocations")]
    Services --> Bus["orderEvents (EventEmitter)"]

    API <--> Socket["Socket.IO server"]
    Socket --> Bus
    Socket --> Rooms["Rooms: user:<id>, admins, order:<id>"]
    Rooms --> Customer
    Rooms --> Driver
    Rooms --> Admin
```

#### Driver location update path

```mermaid
sequenceDiagram
    autonumber
    participant D as Driver socket
    participant S as Socket.IO
    participant L as location.service
    participant M as MongoDB
    participant B as orderEvents
    participant C as Customer socket

    D->>S: location:update {orderId, lat, lng, accuracy, heading, speed}
    S->>S: Zod validate payload
    S->>L: recordDriverLocation({actor, orderId, input})
    L->>M: Order.findById(orderId)
    L->>L: check role=driver, assigned driver, status in assigned/picked_up/in_transit
    L->>M: LocationPing.create(...)  (history)
    L->>M: DriverLocation.findOneAndUpdate({driver}, {$set...}, upsert:true)
    L->>B: emit order.location
    B->>S: forwardDomainEvents listener
    S->>C: order:location (to order room + customer room + driver room + admins)
    S-->>D: ack {ok:true, data:{location}}
```

### 4. Socket.IO protocol reference

Client connection:

```js
import { io } from 'socket.io-client';

const socket = io('http://localhost:4000', {
  auth: { token: accessToken },
  transports: ['websocket'], // optional; polling works too
});

socket.on('connect_error', (error) => {
  // error.data.code: UNAUTHORIZED | ACCESS_TOKEN_EXPIRED | INVALID_ACCESS_TOKEN
});
```

Non-browser clients (Node/Postman/load tests) can instead send `Authorization: Bearer <token>` in handshake headers.

#### Client → server events

| Event | Payload | Ack success | Ack failure |
|---|---|---|---|
| `order:subscribe` | `{ "orderId": "<ObjectId>" }` | `{ "ok": true, "data": { "orderId": "...", "status": "pending" } }` | `{ "ok": false, "error": { "code": "...", "message": "...", "details"?: ... } }` |
| `order:unsubscribe` | `{ "orderId": "<ObjectId>" }` | `{ "ok": true, "data": { "orderId": "..." } }` | `VALIDATION_ERROR` |
| `location:update` | `{ "orderId": "<ObjectId>", "lat": 12.98, "lng": 77.6, "accuracyMeters"?: 6, "heading"?: 45, "speedKph"?: 30 }` | `{ "ok": true, "data": { "location": { ... } } }` | `VALIDATION_ERROR`, `FORBIDDEN`, `ORDER_ACCESS_DENIED`, `ORDER_NOT_FOUND`, `ORDER_NOT_TRACKABLE` |

Notes:

- Every client event supports an optional acknowledgement callback. Errors are returned in the ack (not thrown); unexpected server errors are logged server-side and acked as a generic `INTERNAL_SERVER_ERROR`.
- `order:subscribe` reuses the Day 2 access rules: owner customer, assigned driver, or admin. A customer cannot subscribe to another customer's order.
- `location:update` is allowed only for the assigned driver while the order status is `assigned`, `picked_up`, or `in_transit`. Unknown fields (including client-supplied timestamps) are rejected by `.strict()` schemas.

#### Server → client events

| Event | Rooms | Payload |
|---|---|---|
| `order:updated` | `order:<id>`, `user:<customerId>`, `user:<driverId>` (if assigned), `admins` | `{ "action": "created" \| "assigned" \| "status_updated" \| "cancelled", "order": { ...full order... } }` |
| `order:location` | `order:<id>`, `user:<customerId>`, `user:<driverId>`, `admins` | `{ "id", "orderId", "driverId", "lat", "lng", "accuracyMeters", "heading", "speedKph", "recordedAt" }` |

Room membership:

| Room | Joined when |
|---|---|
| `user:<userId>` | Automatically on authenticated connect |
| `admins` | Automatically on connect if `role === "admin"` |
| `order:<orderId>` | After a successful `order:subscribe` authorization check |

`order:updated` order payload is identical in shape to the REST `data.order` object. Clients that reconnect or miss an event should re-fetch via REST — realtime delivery is an optimization, REST is the source of truth.

### 5. API reference (Day 3)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/orders/:orderId/location` | Assigned driver | Share a GPS reading (REST fallback / alternative to `location:update`) |
| `GET` | `/api/v1/orders/:orderId/location` | Owner customer, assigned driver, admin | Latest location ping for the order |
| `GET` | `/api/v1/orders/:orderId/location/history?limit=` | Owner customer, assigned driver, admin | Newest-first location history (`limit` 1–100, default 20) |
| `GET` | `/api/v1/admin/driver-locations?limit=` | Admin | Latest snapshot per driver for the live map (`limit` 1–100, default 50) |

#### Share a GPS reading (REST)

```http
POST /api/v1/orders/6753a1b2c3d4e5f6a7b8c9d0/location
Authorization: Bearer <driver access token>
Content-Type: application/json

{
  "lat": 12.98,
  "lng": 77.6,
  "accuracyMeters": 6,
  "heading": 45,
  "speedKph": 30
}
```

`accuracyMeters`, `heading`, and `speedKph` are optional. Response (`201`):

```json
{
  "success": true,
  "data": {
    "location": {
      "id": "6754b1b2c3d4e5f6a7b8c9d1",
      "orderId": "6753a1b2c3d4e5f6a7b8c9d0",
      "driverId": "6752f2d8c1a4e8f3a1b2c3d4",
      "lat": 12.98,
      "lng": 77.6,
      "accuracyMeters": 6,
      "heading": 45,
      "speedKph": 30,
      "recordedAt": "2026-12-18T11:15:00.000Z"
    }
  }
}
```

`recordedAt` is generated by the server; clients cannot supply it (`VALIDATION_ERROR`).

#### Latest location / history responses

```json
{
  "success": true,
  "data": {
    "location": {
      "id": "6754b1b2c3d4e5f6a7b8c9d1",
      "orderId": "6753a1b2c3d4e5f6a7b8c9d0",
      "driverId": "6752f2d8c1a4e8f3a1b2c3d4",
      "lat": 12.98,
      "lng": 77.6,
      "accuracyMeters": 6,
      "heading": 45,
      "speedKph": 30,
      "recordedAt": "2026-12-18T11:15:00.000Z"
    }
  }
}
```

History (`200`):

```json
{
  "success": true,
  "data": { "locations": [ /* newest first */ ] },
  "meta": { "limit": 20, "count": 2 }
}
```

If no driver has shared location yet, `GET .../location` returns `404 LOCATION_NOT_AVAILABLE`. The order access check runs first, so a non-owner receives `403 ORDER_ACCESS_DENIED` (or `404 ORDER_NOT_FOUND` for an unknown order).

#### Admin live map response

```json
{
  "success": true,
  "data": {
    "locations": [
      {
        "driverId": "6752f2d8c1a4e8f3a1b2c3d4",
        "orderId": "6753a1b2c3d4e5f6a7b8c9d0",
        "lat": 12.95,
        "lng": 77.55,
        "accuracyMeters": 8,
        "heading": 90,
        "speedKph": 24,
        "updatedAt": "2026-12-18T11:20:00.000Z",
        "driver": {
          "id": "6752f2d8c1a4e8f3a1b2c3d4",
          "name": "Driver One",
          "email": "driver1@example.com",
          "role": "driver"
        },
        "order": {
          "id": "6753a1b2c3d4e5f6a7b8c9d0",
          "orderNumber": "LT-20261218-7KQ9ZM",
          "status": "in_transit"
        }
      }
    ]
  },
  "meta": { "limit": 50, "count": 1 }
}
```

#### New error codes

| Status / channel | Code | When |
|---|---|---|
| REST 403 / socket ack | `ORDER_ACCESS_DENIED` | Caller is not the assigned driver (or not allowed to read the order) |
| REST 403 / socket ack | `FORBIDDEN` | Role is not allowed (for example a customer calling `location:update`) |
| REST 404 | `LOCATION_NOT_AVAILABLE` | Order has no GPS pings yet |
| REST 409 / socket ack | `ORDER_NOT_TRACKABLE` | Order is `pending`, `delivered`, or `cancelled`; `details: { status }` |
| REST 404 / socket ack | `ORDER_NOT_FOUND` | Unknown order id |
| socket ack | `VALIDATION_ERROR` | Invalid payload, unknown field, bad `orderId`, out-of-range GPS values |
| socket `connect_error` | `UNAUTHORIZED`, `ACCESS_TOKEN_EXPIRED`, `INVALID_ACCESS_TOKEN` | Handshake token missing/expired/invalid or user deleted |

### 6. Data model (Day 3)

```mermaid
erDiagram
    USER ||--o{ LOCATION_PING : "driver sends"
    ORDER ||--o{ LOCATION_PING : "has history"
    USER ||--|| DRIVER_LOCATION : "latest snapshot"
    ORDER ||--o{ DRIVER_LOCATION : "current job"
    ORDER {
        ObjectId _id PK
        string orderNumber UK
        ObjectId customer FK
        ObjectId driver FK
        string status
    }
    LOCATION_PING {
        ObjectId _id PK
        ObjectId driver FK
        ObjectId order FK
        object location "GeoJSON Point [lng, lat]"
        number accuracyMeters "0..5000 or null"
        number heading "0..360 or null"
        number speedKph "0..300 or null"
        date recordedAt "server time, TTL"
        date createdAt
    }
    DRIVER_LOCATION {
        ObjectId _id PK
        ObjectId driver FK "unique"
        ObjectId order FK
        object location "GeoJSON Point [lng, lat]"
        number accuracyMeters
        number heading
        number speedKph
        date createdAt
        date updatedAt
    }
```

Indexes created:

**`locationpings`**

| Index | Type | Supports |
|---|---|---|
| `{ location: "2dsphere" }` | Geospatial | Nearby/location-based queries (Day 4+) |
| `{ order: 1, recordedAt: -1, _id: -1 }` | Compound | Latest ping + newest-first order history |
| `{ driver: 1, recordedAt: -1 }` | Compound | Driver trail queries |
| `{ recordedAt: 1 }` | TTL (`LOCATION_RETENTION_DAYS`) | Automatic deletion of old pings |

**`driverlocations`**

| Index | Type | Supports |
|---|---|---|
| `{ driver: 1 }` (from `unique: true`) | Unique | One snapshot per driver; upsert target |
| `{ updatedAt: -1 }` | Single | Admin live map sorted by freshest |
| `{ order: 1 }` | Single | Lookup by current order |

### 7. How to test Day 3

#### Automated tests

MongoDB must be running on `127.0.0.1:27017` (or `TEST_MONGO_URI`). From `D:\Delivery`:

```powershell
Set-Location D:\Delivery
npm test
```

Expected result:

```text
Test Suites: 5 passed, 5 total
Tests:       42 passed, 42 total
```

What `backend/tests/realtime.test.js` covers (7 tests):

- **Socket auth** — missing token, invalid token, expired token, token for a deleted user; valid token via `auth.token` and via `Authorization` handshake header.
- **Room subscription authorization** — owner customer and admin allowed; other customer and unassigned driver get `ORDER_ACCESS_DENIED`; assigned driver allowed after assignment; invalid/unknown payloads rejected; unsubscribe works.
- **Order lifecycle broadcasts** — `created`, `assigned`, `status_updated`, `cancelled` events delivered to the right customer/driver/admin rooms; unrelated customer receives nothing; a customer subscribed to both their personal room and the order room receives the status update exactly once.
- **Socket GPS sharing** — assigned driver's `location:update` is validated, acked, persisted as a ping + snapshot, broadcast to customer and admin (not unrelated customers), and readable via REST.
- **Socket GPS rejection** — bad coordinates, unknown/spoofed fields, invalid/missing order, customer role, wrong driver, and post-delivery tracking all fail without persisting anything.
- **REST location endpoints** — role/ownership enforcement on POST and GET, validation, latest vs history ordering, `limit` bounds, `LOCATION_NOT_AVAILABLE`, delivered orders return `ORDER_NOT_TRACKABLE`.
- **Admin live map** — latest snapshot per driver (multiple pings → one row, newest coordinates), populated driver/order metadata, limit validation, admin-only access.

#### Manual smoke test

Start the API locally or with Docker (`npm run dev` / `docker compose up -d --build`). Socket.IO is served on the same port as REST (`http://localhost:4000/socket.io`), so no extra port or Compose change is needed.

PowerShell (REST side + seeding users) — assuming the seeded admin exists (`npm run seed:admin`):

```powershell
$base = 'http://localhost:4000/api/v1'

$customer = Invoke-RestMethod -Method Post -Uri "$base/auth/register" -ContentType 'application/json' -Body (@{
  name = 'Asha Customer'; email = 'asha@example.com'; password = 'Password123'; role = 'customer'
} | ConvertTo-Json)
$customerToken = $customer.data.accessToken

$driver = Invoke-RestMethod -Method Post -Uri "$base/auth/register" -ContentType 'application/json' -Body (@{
  name = 'Dev Driver'; email = 'driver@example.com'; password = 'Password123'; role = 'driver'
} | ConvertTo-Json)
$driverToken = $driver.data.accessToken
$driverId = $driver.data.user.id

$admin = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body (@{
  email = 'admin@bhejodost.dev'; password = 'Admin@12345'
} | ConvertTo-Json)
$adminToken = $admin.data.accessToken

$order = Invoke-RestMethod -Method Post -Uri "$base/orders" -Headers @{ Authorization = "Bearer $customerToken" } -ContentType 'application/json' -Body (@{
  pickup = @{ address = '12 MG Road, Bengaluru'; lat = 12.9716; lng = 77.5946 }
  dropoff = @{ address = '45 Church Street, Bengaluru'; lat = 12.9756; lng = 77.6036 }
  recipient = @{ name = 'Ravi Kumar'; phone = '+91 98765 43210' }
  parcel = @{ description = 'Box'; weightKg = 1.5 }
} | ConvertTo-Json -Depth 5)
$orderId = $order.data.order.id

Invoke-RestMethod -Method Patch -Uri "$base/orders/$orderId/assign" `
  -Headers @{ Authorization = "Bearer $adminToken" } -ContentType 'application/json' `
  -Body (@{ driverId = $driverId } | ConvertTo-Json) | Out-Null

# REST GPS update from the assigned driver
Invoke-RestMethod -Method Post -Uri "$base/orders/$orderId/location" `
  -Headers @{ Authorization = "Bearer $driverToken" } -ContentType 'application/json' `
  -Body (@{ lat = 12.98; lng = 77.61; accuracyMeters = 6; heading = 45; speedKph = 30 } | ConvertTo-Json) |
  ConvertTo-Json -Depth 6

# Latest + history as the customer
Invoke-RestMethod -Uri "$base/orders/$orderId/location" -Headers @{ Authorization = "Bearer $customerToken" } |
  ConvertTo-Json -Depth 6
Invoke-RestMethod -Uri "$base/orders/$orderId/location/history?limit=5" -Headers @{ Authorization = "Bearer $customerToken" } |
  ConvertTo-Json -Depth 6

# Admin live map
Invoke-RestMethod -Uri "$base/admin/driver-locations" -Headers @{ Authorization = "Bearer $adminToken" } |
  ConvertTo-Json -Depth 6
```

Socket side (Node, run from `D:\Delivery`; uses the dev dependency `socket.io-client`). Replace the three tokens with values from the PowerShell output or re-login:

```js
// node --input-type=module
import { io } from 'socket.io-client';

const base = 'http://localhost:4000';
const [customerToken, driverToken, orderId] = process.argv.slice(1); // or paste values

const customer = io(base, { auth: { token: customerToken }, transports: ['websocket'] });
const driver = io(base, { auth: { token: driverToken }, transports: ['websocket'] });

customer.on('order:updated', (event) => console.log('order:updated', event.action));
customer.on('order:location', (location) => {
  console.log('order:location', location.lat, location.lng, location.speedKph);
});

await new Promise((resolve) => customer.once('connect', resolve));
await new Promise((resolve) => driver.once('connect', resolve));

customer.emit('order:subscribe', { orderId }, (ack) => console.log('subscribe ack', ack));

const ack = await new Promise((resolve) =>
  driver.emit(
    'location:update',
    { orderId, lat: 12.99, lng: 77.62, accuracyMeters: 5, heading: 90, speedKph: 28 },
    resolve,
  ),
);
console.log('location ack', ack);

// Driver status updates still go through REST; connect sockets first to see:
// order:updated { action: 'status_updated' } on the customer socket.
// Then disconnect:
customer.disconnect();
driver.disconnect();
```

#### What to check in MongoDB (optional)

```powershell
docker compose exec mongo mongosh bhejodost --eval `
  "db.locationpings.find({}, { order: 1, driver: 1, location: 1, recordedAt: 1 }).sort({ recordedAt: -1 }).limit(5).pretty()"
docker compose exec mongo mongosh bhejodost --eval `
  "db.driverlocations.find({}, { driver: 1, order: 1, location: 1, updatedAt: 1 }).pretty()"
```

You should see GeoJSON points with `coordinates: [lng, lat]` (longitude first), `recordedAt`/`updatedAt` timestamps, and only one `driverlocations` document per driver even after many pings.

### 8. Concepts used today

#### 8.1 WebSockets vs polling and what Socket.IO adds

**Simply:** Normally HTTP is request/response: the client asks, the server answers. For live tracking we want the server to push updates immediately. A WebSocket keeps one long-lived bidirectional connection open. Socket.IO is a library on top of WebSockets (with fallbacks) that adds rooms, reconnection, acknowledgements, and namespaces.

**In depth:**
- Plain HTTP polling would mean the customer's app asks "where is my order?" every few seconds — wasted requests, latency, and load. Server-Sent Events (SSE) gives one-way server push. WebSockets give two-way push, which matters because drivers send location updates too.
- Socket.IO uses WebSocket transport when available and can fall back to HTTP long-polling. Our Node test clients force `transports: ['websocket']`; browsers negotiate automatically.
- Socket.IO is not just a WebSocket wrapper: it provides auto-reconnect with backoff, event names and payloads, acknowledgement callbacks (request/response over sockets), rooms (server-side broadcast groups), middleware (`io.use`), and adapters (in-memory by default, Redis for multi-instance).
- **Why Socket.IO over raw `ws`?** Rooms, acks, reconnect handling, and the Redis adapter are built in; the trade-off is a larger client bundle and a custom wire protocol instead of raw WebSocket frames. For a portfolio app focused on product features, the built-ins remove a lot of boilerplate.
- Socket.IO is attached to the same `http.Server` as Express, so it shares the port (4000), TLS termination, and load balancer. CORS uses the same `CORS_ORIGINS` allowlist as Express.

#### 8.2 Socket authentication

**Simply:** When a client opens a socket, it must present the same Bearer access token it uses for REST. The server checks the token and loads the user before the connection is accepted.

**In depth:**
- The token is sent in the Socket.IO handshake: `io(url, { auth: { token } })`. Middleware (`io.use`) verifies it with `verifyAccessToken` and then reloads the user from MongoDB via `User.findById`, exactly like the HTTP `authenticate` middleware.
- If verification fails, the middleware calls `next(error)` with `error.data = { code, message }`. The client receives `connect_error` with that data and never joins any room.
- **Why reload the user?** A valid JWT can belong to a deleted account or carry a stale role. Reloading makes deletion immediate, just like HTTP.
- **Why not cookies?** The SPA already holds the access token in memory and sends it via `auth`; the refresh cookie is path-scoped to `/api/v1/auth` and is not needed for socket auth. This also avoids CSRF concerns on the WebSocket handshake.
- **Important limitation:** authentication happens at connect time only. If the access token expires or the user is demoted/deleted while a socket stays connected, the existing socket remains connected until it disconnects; only **new** events should re-check authorization where needed (for example, `location:update` queries the order and checks the driver each time). A production hardening step is to schedule a disconnect at token expiry and re-authenticate, or to re-check user state on sensitive events. This is an honest Day 3 gap; token TTL is 15 minutes, which bounds exposure.

#### 8.3 Rooms, personal rooms, and targeted fan-out

**Simply:** A room is a named group of sockets. Sending to a room delivers only to sockets in it. We give every user a personal room, give admins an `admins` room, and let authorized clients join an order room.

**In depth:**
- On connect, every socket joins `user:<userId>`; admins also join `admins`.
- `order:subscribe` validates `orderId` with Zod and calls `getOrderForUser`, the same Day 2 service used by `GET /orders/:orderId`. Only the owner customer, the assigned driver, or an admin may join `order:<orderId>`. `order:unsubscribe` leaves the room.
- Broadcasts target the union of relevant rooms:
  - `order:updated` → `order:<id>`, `user:<customerId>`, `user:<driverId>` (when assigned), `admins`;
  - `order:location` → `order:<id>`, `user:<customerId>`, `user:<driverId>`, `admins`.
- Personal rooms mean a customer receives updates for their orders even if they never explicitly subscribed; the order room lets clients opt into a specific order (and lets admins watch one order without needing every admin to subscribe). Socket.IO de-duplicates sockets across rooms in a single `io.to(...).emit`, so no duplicate events.
- **Why not broadcast to everyone and filter on the client?** That leaks other users' order data and wastes bandwidth. Authorization must be enforced server-side before data leaves the server.
- **Trade-off:** room membership is stored in the Socket.IO adapter. With the default in-memory adapter it lives in one process; with multiple API instances, a socket on instance A is not in instance B's adapter. The Redis adapter (Day 4) broadcasts across instances.
- A client that disconnects loses room memberships; on reconnect it is re-added to `user:<id>` and must send `order:subscribe` again for order rooms. The UI should re-fetch current state via REST after reconnect.

#### 8.4 Decoupling REST and realtime with domain events

**Simply:** Services don't know Socket.IO exists. After a successful database write, they emit an internal event ("order updated"). A listener in the realtime layer turns that into Socket.IO broadcasts.

**In depth:**
- `backend/src/events/orderEvents.js` exports a Node `EventEmitter` and two event names: `order.updated` and `order.location`.
- `order.service` emits after `create`, `assign`, `updateOrderStatus`, and `cancel` succeed, including the populated order. `location.service` emits after persisting a ping and snapshot.
- `initSocketServer` registers listeners that compute target rooms and emit to clients; `closeSocketServer` removes those listeners so tests and shutdown do not leak them.
- **Benefits:** REST controllers stay thin; services remain reusable and testable without sockets; adding another consumer (audit log, push notification, metrics) later is just another listener.
- **Limits of a process-local EventEmitter:**
  1. It only reaches sockets connected to the same process. Two API replicas need a cross-process bus (Redis Pub/Sub via the Socket.IO Redis adapter, or a message queue).
  2. Delivery is synchronous and best-effort **after** the DB commit: if the process crashes between commit and emit, the database is correct but clients do not receive the event. That is at-most-once notification semantics.
  3. A slow or throwing listener can affect the request because `emit` is synchronous; our listeners wrap broadcasts in `try/catch` and only enqueue socket writes, but production systems often move this to an outbox table or MongoDB change streams.
- REST remains the source of truth: clients should treat `order:updated` / `order:location` as invalidation/updates and refetch on reconnect or suspicion of missed events.

#### 8.5 GPS data modeling: GeoJSON, snapshots, history, TTL

**Simply:** We store two things: every ping in a history collection, and only the newest position per driver in a small snapshot collection. Coordinates are stored as GeoJSON `[longitude, latitude]` so MongoDB can index them geographically.

**In depth:**
- **GeoJSON ordering:** GeoJSON coordinates are `[lng, lat]` (x before y). The API accepts `{ lat, lng }` because that is how mobile GPS APIs and developers speak, and the service converts to `{ type: 'Point', coordinates: [lng, lat] }`. A 2dsphere index on `location` supports `$near`/`$geoWithin` queries later (for example, "drivers near pickup").
- **Why two collections?**
  - `LocationPing` is append-only history: needed for an order's trail, auditing, ETA, and debugging. Queries on it use the `{ order, recordedAt }` index.
  - `DriverLocation` is an upserted one-row-per-driver snapshot (`unique: driver`): the admin live map needs the latest position for every driver without running an expensive "latest per group" aggregation over history on every dashboard refresh.
  - A single collection could do either job but makes one of the two queries slow at scale.
- **TTL retention:** the TTL index on `recordedAt` deletes pings after `LOCATION_RETENTION_DAYS` (default 7). The TTL monitor runs about every 60 seconds, so deletion is eventually consistent — reads never rely on TTL for correctness. Snapshots are not TTL'd; they represent the last known position and are overwritten, so the collection stays bounded by driver count.
- **Why not store pings inside the order document?** Unbounded arrays hit the 16 MB document limit, grow the hot order document on every ping, and make geospatial indexing awkward. Separate collections keep the order document small and the write path cheap.
- **`recordedAt` is server time:** accepting client timestamps would allow backdating/spoofing and clock skew bugs. The trade-off is that server receive time differs slightly from device GPS time; if latency matters, store `deviceTimestamp` separately after validation.

#### 8.6 GPS validation and the spoofing problem

- Zod enforces `lat ∈ [-90, 90]`, `lng ∈ [-180, 180]`, `accuracyMeters ∈ [0, 5000]`, `heading ∈ [0, 360]`, `speedKph ∈ [0, 300]`, and `.strict()` rejects extra fields such as `recordedAt` or `orderId` typos.
- Authorization layers:
  - route/socket role check (driver only);
  - assignment check: `order.driver` must equal the authenticated driver;
  - status check: order must be in `assigned`, `picked_up`, or `in_transit`.
- **What validation does not solve:** a driver can fake coordinates with a GPS-spoofing app, or send impossible jumps. Real systems add sanity checks (max plausible speed between consecutive pings, geofence checks at pickup/dropoff), device attestation, and anomaly detection. We record `accuracyMeters` so clients/ops can judge quality, but Day 3 does not reject jumps based on previous pings.
- Wrong driver/tracking after delivery returns specific errors (`ORDER_ACCESS_DENIED`, `ORDER_NOT_TRACKABLE`) rather than silently ignoring data, which makes client bugs visible.

#### 8.7 Socket acknowledgements and error handling

**Simply:** Socket.IO lets a client attach a callback to an event and the server calls it with the result. We use `{ ok: true, data }` / `{ ok: false, error }` so clients can `await` a GPS upload and know whether it was persisted.

**In depth:**
- Without acks, a failed `location:update` would be invisible unless the server emitted a separate error event. Acks give request/response semantics over the socket while the server still pushes broadcasts separately.
- Errors reuse the same `ApiError` codes/messages as REST, so client error handling is consistent. Zod errors are mapped to `VALIDATION_ERROR` with field details just like HTTP.
- Unknown errors are logged server-side and acked with a generic `INTERNAL_SERVER_ERROR`; stack traces and database details never go to clients.
- Ack callbacks are optional: handlers check `typeof ack === 'function'` so a client that fires-and-forgets does not crash the server.

#### 8.8 Testing realtime code

- Realtime tests start a real `http.Server` wrapping `app` and attach `initSocketServer`, listening on an ephemeral port (`0` → OS-assigned) so tests do not conflict with a running dev server on 4000.
- `socket.io-client` connects with real JWTs and websocket transport; tests await acks and events with timeouts, and assert negative cases with an `expectNoEvent` helper.
- REST actions are performed with Supertest against the same app/DB, and assertions cover the full path: REST write → domain event → Socket.IO broadcast → client event, as well as socket event → DB persistence → REST read.
- Tests use real MongoDB and rebuild indexes so TTL/2dsphere/unique index creation is exercised. Sockets are disconnected and `closeSocketServer` removes event listeners after the suite.

### 9. Likely interview questions with strong sample answers

#### Q1. How does a driver's location reach a customer's screen?

**Sample answer:**

"The driver's app emits a `location:update` Socket.IO event with the order id and GPS reading, or posts the same payload to `POST /orders/:id/location`. The Socket.IO handler validates the payload with Zod and calls `recordDriverLocation`, the same service used by the REST endpoint. The service checks that the caller is the assigned driver and that the order is `assigned`, `picked_up`, or `in_transit`. It inserts a `LocationPing` for history, upserts a `DriverLocation` snapshot keyed by driver for the admin map, then emits a process-local `order.location` domain event. The realtime layer forwards that as an `order:location` event to the order room, the customer's personal room, the driver's room, and the admins room. The customer's subscribed socket receives the coordinates immediately. REST `GET /orders/:id/location` returns the latest persisted reading, so a client that reconnects or misses an event can resync."

#### Q2. How do you authenticate Socket.IO connections? What happens when the token expires while connected?

**Sample answer:**

"The client passes the access JWT in the Socket.IO handshake `auth.token` (or an `Authorization: Bearer` header for non-browser clients). A handshake middleware verifies signature, expiry, issuer, audience, and token type using the same `verifyAccessToken` as REST, then reloads the user from MongoDB so deleted accounts are rejected. On failure we call `next(error)` with `error.data = { code, message }`, and the client gets `connect_error` with `UNAUTHORIZED`, `ACCESS_TOKEN_EXPIRED`, or `INVALID_ACCESS_TOKEN`. Authentication is checked at connect time; if the 15-minute access token expires or the user is demoted while the socket stays open, the existing socket is not automatically disconnected in Day 3. Sensitive events still check the database state — `location:update` re-checks the order assignment and the user's current role — but the proper production hardening is to schedule a disconnect at token expiry, force re-authentication, or re-validate per event. The short access-token TTL bounds the exposure."

#### Q3. How do you stop customer A from receiving customer B's order updates?

**Sample answer:**

"Authorization is enforced server-side before any data is broadcast. Every socket joins only its own personal room `user:<userId>` on connect, and the server only sends an order event to rooms for that order's customer, assigned driver, the order room, and admins. To join an order room explicitly, a client calls `order:subscribe`, which validates the order id and calls the same `getOrderForUser` authorization service as the REST endpoint: the owner customer, the assigned driver, or an admin. Anyone else gets `ORDER_ACCESS_DENIED` in the ack and never joins the room. We never broadcast order data to a global room and filter on the client, because that would leak data. Tests connect an unrelated customer socket and assert they receive no `order:updated` or `order:location` events."

#### Q4. Why Socket.IO instead of plain WebSockets or polling? Why rooms?

**Sample answer:**

"Polling means the customer's app repeatedly asks for updates, adding latency and load. Server-Sent Events gives one-way push; raw WebSockets are two-way but leave reconnection, rooms, and request/response semantics to you. Socket.IO gives WebSocket transport with fallback, automatic reconnection, event acknowledgements, middleware auth, and rooms out of the box, plus a Redis adapter for multi-instance scaling. The cost is a bigger client bundle and a custom protocol. Rooms let the server do targeted fan-out: personal `user:<id>` rooms, an `admins` room, and per-order rooms joined only after an authorization check. Socket.IO de-duplicates a socket that is in multiple target rooms for the same emit, so the customer gets one event even if they are in both their personal room and the order room."

#### Q5. Why two collections for locations? Why GeoJSON and TTL?

**Sample answer:**

"`LocationPing` is append-only history for an order's trail, queried by `{ order, recordedAt }`; it uses GeoJSON Point with a 2dsphere index for future proximity queries and a TTL index on `recordedAt` to delete pings after `LOCATION_RETENTION_DAYS`. `DriverLocation` is a one-document-per-driver snapshot upserted on every ping, with a unique index on driver. The admin live map needs the latest position of every driver; doing that from history would require a latest-per-group aggregation on every dashboard refresh, while the snapshot is an indexed query returning at most the number of drivers. Storing pings inside the order document would grow the hot order document unbounded and risk the 16 MB document limit. The trade-off is two writes per ping and a second collection to keep in sync — both happen in the same service call, and the snapshot is derived data that can be rebuilt from history."

#### Q6. How do REST and realtime stay in sync? What are the failure modes?

**Sample answer:**

"The services own the business logic and emit process-local domain events after successful writes. The Socket.IO layer subscribes and broadcasts to rooms; services have no dependency on Socket.IO. That keeps controllers thin and lets other consumers listen later. The failure modes are honest: a process-local EventEmitter only reaches sockets on the same instance, so multiple instances need a Redis adapter or message broker; and emission happens after the database commit, so a crash in between means the write succeeded but clients did not get the push — at-most-once notification delivery. Clients resync via REST on reconnect because REST is the source of truth. A stronger production design would use a transactional outbox or MongoDB change streams feeding a broker for at-least-once delivery with deduplication. Also, a listener must not throw into the request path, so broadcasts are wrapped in try/catch."

#### Q7. What changes with multiple API instances?

**Sample answer:**

"HTTP and WebSocket authentication remain stateless because every instance shares the JWT secret and MongoDB. The problem is the Socket.IO in-memory adapter: a socket connected to instance A is not visible to instance B, so an order update written through instance B would never reach A's customer sockets. The fix is the `@socket.io/redis-adapter`, which publishes broadcasts over Redis Pub/Sub to every instance so rooms work cluster-wide. We already run Redis in Compose for this. If long-polling transport is enabled, sticky sessions are also needed so a client's polling requests hit the same instance; WebSocket-only avoids that but loses fallback. For very large fan-out I would also consider a dedicated message broker and backplane, plus rate limiting GPS writes per driver so one device cannot flood the system."

#### Q8. What are the limits of GPS validation and how would you harden it?

**Sample answer:**

"Zod checks coordinate ranges, accuracy, heading, speed, and rejects unknown fields including client timestamps; the service checks the driver role, order assignment, and active status. That stops malformed or unauthorized updates, but not a driver spoofing GPS or reporting impossible jumps. Hardening would include plausibility checks between consecutive pings — distance divided by elapsed time must be below a maximum speed — geofence checks that the driver is near the pickup/dropoff at the right transitions, device attestation, and anomaly detection on the backend. I store `accuracyMeters` so clients and ops can judge quality, and `recordedAt` is server-generated to prevent backdating. I would also throttle pings per driver, for example accept at most one ping per second and store only meaningful movement, to reduce write load and battery drain."

#### Q9. How do you test realtime features reliably?

**Sample answer:**

"I spin up the real Express app on a real `http.Server` with Socket.IO attached on port 0, so the OS picks a free port and tests do not clash with a dev server. Tests use `socket.io-client` with real JWTs and websocket transport. Every await has a timeout; positive assertions wait for the specific event after registering the listener, and negative assertions use a short timeout to confirm no event arrived for an unrelated user. REST actions go through Supertest against the same DB and module graph, so the test exercises the real path: REST write, domain event, Socket.IO fan-out, client receipt, and persistence verified through both MongoDB models and REST endpoints. I clean up sockets, remove event listeners in `closeSocketServer`, and clear the test DB after each test."

### 10. Trade-offs and "why I chose X over Y" (Day 3)

| Decision | Chose | Alternative | Why | What I give up |
|---|---|---|---|---|
| Realtime transport | Socket.IO | Raw WebSocket, SSE, polling | Auth middleware, rooms, acks, reconnect, Redis adapter built in | Larger client bundle; custom protocol |
| Socket auth token location | Handshake `auth.token` / Bearer header | Cookie | SPA keeps access token in memory; avoids CSRF on handshake | Token must be re-supplied on reconnect |
| Socket auth timing | Verify at connect + reload user | Trust JWT until disconnect | Deleted users blocked; matches HTTP reload behavior | Existing sockets survive token expiry/role change |
| Fan-out model | Personal rooms + `admins` + opt-in order rooms | Order rooms only, or global room | Relevant users get events without manual subscription; no data leaks | Multiple room emits; rejoin needed after reconnect |
| REST↔realtime coupling | Process-local EventEmitter | Direct emit in controllers, message broker | Services stay framework-free and testable; simple | Single-instance only; at-most-once after commit |
| Latest location storage | Upserted `DriverLocation` snapshot | Aggregate history on every map refresh | O(1) per-driver map query; bounded collection | Extra write per ping; must stay in sync with history |
| History storage | Separate `LocationPing` collection | Embedded array in Order | Avoids 16 MB limit and hot-order growth; supports geo/TTL indexes | Two collections to manage |
| Coordinates | GeoJSON `[lng, lat]` in DB, `{lat, lng}` in API | Plain lat/lng fields | Ready for 2dsphere/geospatial features; API stays ergonomic | Conversion layer; risk of lng/lat mix-ups |
| Ping timestamp | Server-generated `recordedAt` | Client timestamp | Prevents spoofing/backdating and clock skew bugs | Slightly different from device GPS time |
| Retention | TTL index, 7 days default | Keep forever / no TTL | Keeps collection bounded automatically | Eventually consistent deletion (~60s monitor); not suitable for long-term audit |
| Location write paths | REST + socket share one service | Socket-only | Works when socket is down; one business logic path | Two entry points to test/secure |
| GPS validation | Range + role + assignment + status | Add jump/geofence checks now | Covers malformed/unauthorized input without speculative complexity | GPS spoofing and impossible jumps not caught yet |
| Redis | Not wired yet on Day 3 (wired on Day 4) | Add adapter/cache on Day 3 | Keeps Day 3 focused on core realtime flow; tests stay MongoDB-only | Single-instance realtime until Day 4 |

### 11. Scaling and failure scenarios (Day 3 scope)

#### High-frequency GPS updates

- A naive 1 Hz ping per active driver is 86,400 writes/driver/day. With many drivers this dominates write load. Mitigations: throttle client sends (for example, every 3–5 seconds or on significant movement), server-side per-driver rate limits (Day 4 with Redis), batching, and ignoring pings that barely moved.
- Each ping currently performs two writes (`LocationPing.create` + `DriverLocation` upsert). At scale, the snapshot could live in Redis (`GEOADD`/hash with TTL) and history could be sampled or written asynchronously via a queue.
- Indexes on `locationpings` add write cost; monitor index usage and drop unused ones. The TTL monitor deletes in batches roughly every 60 seconds, which is fine for retention but not a real-time cleanup guarantee.

#### Missed events and reconnect storms

- `order:updated` / `order:location` are best-effort. If a client disconnects, it misses events; on reconnect it rejoins `user:<id>` but must re-subscribe to order rooms and re-fetch via REST.
- A large number of clients reconnecting at once (API restart or network blip) creates a connection storm. Socket.IO's reconnection backoff helps slightly; jittered backoff and connection rate limiting at the proxy/Redis layer help more.
- If realtime delivery must be reliable, add an outbox/change stream and per-order sequence numbers so clients can detect gaps and request missing state.

#### Multiple instances

- In-memory adapter limits broadcasts to one process. Day 4 adds the Socket.IO Redis adapter so `io.to(room).emit` publishes through Redis Pub/Sub to every instance. Clients using long-polling need sticky sessions; websocket-only does not, but loses the fallback transport.
- Room state lives in each instance/adapter; no shared mutable state in application memory besides the event bus listeners.
- Redis unavailability: with the Redis adapter, broadcasts fail or degrade; decide whether to fail closed (reject socket connections) or continue with local-only delivery. This is a Day 4 design decision.

#### Failure modes

- **MongoDB down:** location updates fail validation/authorization/persistence before any broadcast; clients get `500`/socket error. No partial state because ping creation happens before the snapshot upsert; if the snapshot upsert fails after the ping insert, history has one extra ping and the snapshot is stale until the next ping. A transaction or idempotent repair job could tighten this.
- **Crash after DB write, before broadcast:** clients miss the push but REST still has the truth. Clients that poll/refetch on focus or reconnect recover.
- **Token expires or role changes while connected:** the socket's `user` object is loaded at handshake, so an existing socket stays connected and a demoted driver's socket can still pass the role check in `recordDriverLocation` until it disconnects. The order assignment and status checks are read fresh from MongoDB on every ping. Day 4 hardening should disconnect sockets at token expiry or reload the user per sensitive event.
- **Driver goes offline mid-delivery:** last known location remains in `DriverLocation` with an `updatedAt` timestamp; clients can show "last seen X seconds ago" and ops can decide to reassign. No automatic stale-location alarm yet.
- **GPS spoofing:** discussed above; range/role/assignment checks are present, behavioral anomaly detection is future work.

### 12. Day 3 checklist

- [x] `socket.io` dependency + `socket.io-client` dev dependency installed
- [x] Socket.IO server attached to the same HTTP server/port, CORS allowlist applied
- [x] JWT handshake authentication with user reload and structured `connect_error` codes
- [x] Personal user rooms, `admins` room, authorized `order:subscribe`/`order:unsubscribe`
- [x] Domain event bus forwarding order lifecycle updates as `order:updated`
- [x] `LocationPing` model with GeoJSON, 2dsphere index, and TTL retention
- [x] `DriverLocation` latest-snapshot model with unique driver index
- [x] `location:update` socket event + REST `POST /orders/:orderId/location` sharing one service
- [x] `order:location` broadcasts to order/customer/driver/admin rooms
- [x] REST latest location, history, and admin driver-locations live map
- [x] Strict validation and consistent error codes for new payloads
- [x] `LOCATION_RETENTION_DAYS` added to env schema, `backend/.env.example`, and Compose
- [x] 7 new realtime/tracking tests; full suite **5 suites / 42 tests passing**
- [x] Live smoke test: real server, Socket.IO handshake, subscribe, broadcast, REST read
- [x] `docs/INTERVIEW_GUIDE.md` Day 3 section: architecture, protocol, API, concepts, Q&A, trade-offs, scaling

**Day 3 complete.** Day 4 (Redis integration, rate limiting, caching, and notifications) is implemented in the section below. The next unstarted milestone is Day 5 — frontend apps, maps, CI/CD, and deployment.

---

## Day 4 — Redis, rate limiting, caching, and notifications

### 1. What was built

- **Optional Redis connection** (`backend/src/config/redis.js`):
  - `REDIS_URL` enables Redis; `REDIS_REQUIRED=false` (default) lets the API start with in-memory fallbacks if Redis is down, while `REDIS_REQUIRED=true` fails startup instead.
  - Short startup connect timeout (`REDIS_CONNECT_TIMEOUT_MS`) avoids hanging when Redis is unreachable.
  - `GET /api/v1/health` now reports `redis: "disabled" | "connecting" | "ready" | "unavailable" | ...`.
  - Graceful shutdown closes the primary client after the HTTP/Socket.IO servers.
- **Socket.IO Redis adapter**:
  - `@socket.io/redis-adapter` is attached in `backend/src/realtime/socket.js` using two duplicated clients (pub/sub) connected to the shared Redis server.
  - Room broadcasts (`order:updated`, `order:location`, `notification:new`) now cross API instance boundaries through Redis Pub/Sub.
  - `initSocketServer` is async and cleans up adapter clients in `closeSocketServer`.
  - Domain events stay process-local by design: the instance handling a write creates notifications once, then its adapter forwards the resulting room broadcasts to every instance.
- **Rate limiting**:
  - Shared fixed-window counter store in `backend/src/services/rateLimit.service.js`: Redis uses one atomic Lua script (`INCR` + first-hit `PEXPIRE` + `PTTL`); in-memory `Map` fallback has the same contract.
  - `backend/src/middleware/rateLimit.middleware.js` emits standard `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` headers and `Retry-After` on rejection.
  - Auth limiter (`AUTH_RATE_LIMIT_WINDOW_SECONDS=60`, `AUTH_RATE_LIMIT_MAX=20`): `/auth/register`, `/auth/login`, `/auth/refresh`, keyed by client IP.
  - Location limiter (`LOCATION_RATE_LIMIT_WINDOW_SECONDS=60`, `LOCATION_RATE_LIMIT_MAX=120`): keyed by driver id and shared by `POST /orders/:orderId/location` and the socket `location:update` handler, so alternating transports cannot double the budget.
  - Rejections use the standard error shape with HTTP `429` and code `TOO_MANY_REQUESTS`.
  - `TRUST_PROXY=true` enables Express `trust proxy` so rate limiting keys on the real client IP behind a trusted reverse proxy.
- **Cache-aside layer** (`backend/src/services/cache.service.js`):
  - JSON get/set/delete/prefix-delete with Redis `EX` TTLs and an in-memory fallback; keys are namespaced `bhejodost:<NODE_ENV>:cache:*`.
  - Order detail cache (`ORDER_CACHE_TTL_SECONDS=30`): `GET /orders/:orderId` and internal reads share the payload cache, but authorization is always re-checked against the cached payload for the requesting user.
  - Cache invalidation is explicit and awaited after writes: assign/status/cancel delete `order:detail:<orderId>`.
  - Latest-location cache (`LOCATION_CACHE_TTL_SECONDS=5`): `GET /orders/:orderId/location` is cached; every recorded ping deletes `order:latest-location:<orderId>`.
  - Cache failures are logged and fall back to memory/DB; a cache outage never fails a request.
- **Persistent in-app notifications**:
  - `Notification` model with `user`, `type` (`order_assigned`, `order_status_changed`, `order_cancelled`), `title`, `message`, `data { orderId, orderNumber, status }`, `readAt`, timestamps.
  - Indexes for inbox listing and unread counts; TTL index on `createdAt` removes notifications after `NOTIFICATION_RETENTION_DAYS=30`.
  - `backend/src/services/notification.service.js` subscribes to order lifecycle events in `app.js` and creates notifications for the customer and/or assigned driver, excluding the actor who performed the action.
  - After insert, notifications are broadcast as `notification:new` to the recipient's `user:<id>` room (through the Redis adapter when enabled).
  - REST endpoints:
    - `GET /api/v1/notifications?unread=true|false&page=&limit=` — newest first, `meta` includes `total`, `totalPages`, `unreadCount`.
    - `PATCH /api/v1/notifications/:notificationId/read` — ownership-checked, idempotent.
    - `PATCH /api/v1/notifications/read-all` — marks all unread notifications for the user.
- **Live Redis verification script** (`backend/scripts/verifyRedis.js`, `npm run verify:redis`) boots two API processes against the same MongoDB and Redis and verifies cross-instance notification/location delivery, shared cache invalidation, and shared location rate-limit counters. It requires a running Redis/MongoDB and a database name ending in `_verify`.
- **Tests:** 8 new tests (3 rate limiting, 2 notification REST, 2 cache-aside, 1 socket notification push), full suite **8 suites / 50 tests passing** with MongoDB only (Redis fallback paths).

### 2. New/changed environment variables

| Variable | Default | Purpose |
|---|---|---|
| `REDIS_URL` | unset | Enables Redis. Leave blank for in-memory fallbacks; Compose sets `redis://redis:6379`. |
| `REDIS_REQUIRED` | `false` | Fail startup when Redis is configured but unreachable. |
| `REDIS_CONNECT_TIMEOUT_MS` | `3000` | Startup connect timeout. |
| `AUTH_RATE_LIMIT_WINDOW_SECONDS` / `AUTH_RATE_LIMIT_MAX` | `60` / `20` | Credential endpoint limit per IP. |
| `LOCATION_RATE_LIMIT_WINDOW_SECONDS` / `LOCATION_RATE_LIMIT_MAX` | `60` / `120` | GPS update limit per driver across REST and Socket.IO. |
| `ORDER_CACHE_TTL_SECONDS` | `30` | Order detail cache TTL (0 disables writes). |
| `LOCATION_CACHE_TTL_SECONDS` | `5` | Latest-location cache TTL (0 disables writes). |
| `NOTIFICATION_RETENTION_DAYS` | `30` | TTL retention for notifications. |
| `TRUST_PROXY` | `false` | Trust one reverse-proxy hop for client IP. |

### 3. How to run and verify

```bash
# Tests need only MongoDB; Redis is intentionally disabled by default in tests.
npm test

# Optional: run Redis locally and verify the real Redis paths end-to-end
docker compose up -d redis
npm run verify:redis

# Fail startup if Redis is down (production-like behaviour)
REDIS_REQUIRED=true REDIS_URL=redis://127.0.0.1:6379 npm start
```

When Redis is not running and `REDIS_REQUIRED=false` (default), the API starts with logs explaining that rate limits and cache use in-memory fallbacks. `verify:redis` accepts `VERIFY_REDIS_URL`, `VERIFY_MONGO_URI` (must end in `_verify`), `VERIFY_PORT_A`, and `VERIFY_PORT_B`.

### 4. Architecture

```mermaid
flowchart LR
    subgraph API1["API instance A"]
        REST1["Express REST"]
        IO1["Socket.IO + Redis adapter"]
        CACHE1["cache.service"]
        LIMIT1["rateLimit.service"]
        NOTIF1["notification.service"]
    end
    subgraph API2["API instance B"]
        REST2["Express REST"]
        IO2["Socket.IO + Redis adapter"]
        CACHE2["cache.service"]
        LIMIT2["rateLimit.service"]
        NOTIF2["notification.service"]
    end
    subgraph Data["Shared state"]
        Mongo[("MongoDB: orders, pings, notifications")]
        Redis[("Redis: pub/sub, counters, cache")]
    end
    REST1 --> Mongo
    REST2 --> Mongo
    REST1 --> CACHE1 --> Redis
    REST2 --> CACHE2 --> Redis
    REST1 --> LIMIT1 --> Redis
    REST2 --> LIMIT2 --> Redis
    NOTIF1 --> Mongo
    NOTIF2 --> Mongo
    IO1 <-->|"Pub/Sub channels"| Redis
    IO2 <-->|"Pub/Sub channels"| Redis
    NOTIF1 --> IO1
    NOTIF2 --> IO2
```

**Cross-instance flow for one GPS ping:**

1. Driver socket is connected to API B; customer socket is connected to API A.
2. Driver emits `location:update` to B.
3. B returns a Socket.IO ack after the location service writes `LocationPing` and upserts `DriverLocation` in MongoDB.
4. B invalidates the shared latest-location cache key in Redis, then emits the process-local `order.location` domain event.
5. B's Socket.IO listener calls `io.to([...rooms]).emit('order:location', location)`.
6. The Redis adapter publishes the packet on Redis Pub/Sub; A receives it and delivers it to the customer socket in `user:<customerId>` / `order:<orderId>`.
7. When A next reads the latest location, the cache key is gone, so it reads fresh data from MongoDB and caches it again.

**Notification flow:**

1. Assign/status/cancel write succeeds on API B and emits `order.updated` with `actorId`.
2. B's notification listener builds recipient rows (customer, driver; never the actor) and inserts them in MongoDB (`Notification`).
3. B emits `notification.created`; its socket listener broadcasts `notification:new` to each recipient's personal room; the Redis adapter reaches sockets on all instances.
4. If delivery is missed, the user still has the notification in `GET /notifications` and can mark it read later.

### 5. Concepts in plain language, then depth

#### 5.1 Why Redis exists in this architecture

**Plain:** Redis is a fast shared key-value store reachable by every API process. A process's local memory cannot be seen by other processes, so anything that must be consistent across instances — Socket.IO room broadcasts, rate-limit counters, cached order payloads — lives in Redis.

**Deeper:** With multiple API replicas, a Socket.IO socket lives on exactly one instance. The in-memory adapter only knows that instance's sockets. The Redis adapter publishes broadcast packets to Redis Pub/Sub; every instance's subscriber receives them and forwards to local sockets in matching rooms. Rate-limit counters need atomic increment + expiry across processes: a single Lua script executes atomically inside Redis, preventing two requests from both observing "first hit" and racing on TTL setup. Cache keys are shared so an invalidation from instance B is visible immediately to reads on instance A. Redis is not the source of truth: MongoDB remains authoritative, and every Redis-backed feature has a fallback or TTL so stale/lost state self-heals.

#### 5.2 Fixed-window rate limiting and its limits

**Plain:** For each key (for example, `auth:<ip>`), count requests in a time window. If the count exceeds the limit, return `429` with `Retry-After`. The count resets when the window expires.

**Deeper:** Fixed-window is simple and O(1) memory per key, but it allows a burst at a window boundary (up to 2× the limit if requests land at the end of one window and the start of the next). A sliding-window log or token bucket smooths bursts at the cost of more memory/Lua work. Keys include the endpoint family (`auth`, `location`) and identity (IP or driver id), and `NODE_ENV` so environments sharing Redis do not interfere. If Redis fails, the service logs and falls back to a process-local counter; that keeps availability but weakens global guarantees during the outage — a deliberate fail-open choice. `REDIS_REQUIRED=true` is the fail-closed option for deployments that prefer rejecting traffic over losing rate-limit guarantees. For GPS, REST and socket handlers call the same `consumeLocationRateLimit` key so switching transports cannot bypass the budget. The socket handler validates the payload first, so malformed packets do not consume the budget.

#### 5.3 Cache-aside, invalidation, and authorization

**Plain:** On a read, check the cache first; if missing, read MongoDB and store the result with a short TTL. On writes, delete the affected keys. Because cached order data is shared across users, authorization must run on every read, including cache hits.

**Deeper:** Cache-aside is easy to reason about and tolerant of cache outages. The risks are stale reads and cross-user leakage. We handle leakage by caching the serialized order with populated customer/driver ids and running `assertCanViewOrder` on the payload for the requester before returning it; an unauthorized user still receives `403`. We handle freshness with explicit invalidation after service mutations plus short TTLs (5s for latest location, 30s for order detail) as a backstop. Invalidation is awaited before the service returns, so a client's next read does not race with stale cache in the common case. Across instances, the delete goes to shared Redis, which is what allows instance B's write to invalidate instance A's cached read. A cache stampede (many simultaneous misses on a hot key) is not mitigated yet; production could use a per-key lock or probabilistic early expiration. Cache failures are best-effort and never block the DB path.

#### 5.4 Notifications: durable inbox vs realtime push

**Plain:** The DB row is the durable notification; the socket event is a best-effort live hint. If the socket event is missed, the notification still appears in the REST inbox.

**Deeper:** Order lifecycle events are emitted after the database write. The notification listener runs asynchronously (EventEmitter does not await listeners); tests poll for persisted rows to avoid races, and clients treat REST as the source of truth. Notifications are excluded for the actor who triggered the event (a driver is not told "you picked up your own order"). The TTL index bounds growth. Delivery is at-most-once for the live push; an outbox or change stream feeding a queue would give at-least-once delivery with deduplication. One subtlety with multiple instances: domain events are process-local, so only the instance handling the write inserts notifications; the Socket.IO Redis adapter then fans out the `notification:new` event to the user's socket wherever it is connected. If two instances handled the same write through a retry, idempotency is not yet implemented, so a retried POST could create duplicate notifications.

#### 5.5 Graceful Redis degradation vs fail-closed

- **Fallback (default):** If Redis is unreachable at startup and `REDIS_REQUIRED=false`, the server logs a warning, uses in-memory cache/rate-limit fallbacks, and runs without the Redis adapter (single-instance realtime only). Requests continue to work but limits/caches are per-process and cross-instance broadcasts stop.
- **Fail-closed:** `REDIS_REQUIRED=true` makes startup fail if Redis is unavailable, and `attachRedisAdapter` rethrows if the adapter cannot connect. Use this when correctness of multi-instance delivery/limits matters more than availability.
- **Runtime failure:** if Redis goes down after startup, `getRedisClient()` returns `null` once the client is no longer ready; cache/limit services fall back to memory. Existing adapter clients attempt reconnection; Socket.IO broadcasts may be local-only until Redis recovers. This is a practical degradation strategy for a portfolio app, but production should add health alerts and metrics.

### 6. Interview questions and sample answers (Day 4)

#### Q1. Why use Redis with Socket.IO? How does the adapter work?

**Sample answer:**

"By default Socket.IO has an in-memory adapter: rooms and sockets exist only in one Node process. Behind a load balancer, a customer's socket may be on instance A while the driver's GPS update is handled by instance B, so B's `io.to(room).emit` would never reach A. `@socket.io/redis-adapter` gives each instance pub/sub clients; when B emits to a room, the packet is published to Redis, every instance's subscriber receives it, and each instance delivers to its local sockets in that room. We attach the adapter at startup with duplicated Redis clients and close them on shutdown. Our domain event bus remains local because we want exactly the instance that handled the write to create notification rows; only the broadcast layer is distributed. For long-polling clients, we'd also need sticky sessions, while websocket-only clients avoid that. We verified cross-instance delivery by booting two API processes and checking that a notification created on B reaches a customer socket on A and a GPS update from a driver on B reaches the customer on A."

#### Q2. Why atomic Lua for rate limiting? What happens if Redis is down?

**Sample answer:**

"The naive approach is `INCR key`, then if the result is 1 call `EXPIRE key`. That has a crash window where the key exists without a TTL and the client stays blocked until manual deletion. A small Lua script runs atomically inside Redis: increment, set the PEXPIRE only on the first hit, and return the count plus remaining TTL. In Node we key by endpoint family and identity: IP for auth, driver id for GPS, with the same location key shared by REST and Socket.IO so a client cannot dodge the limit by switching transports. If Redis fails, the counter service catches the error and uses an in-memory fallback so the API stays available, though limits become per-instance during the outage. If a deployment requires strict global limits, `REDIS_REQUIRED=true` fails startup without Redis. We also emit standard `RateLimit-*` and `Retry-After` headers and use the same 429 error envelope as the rest of the API."

#### Q3. How do you cache safely without leaking data or serving stale data forever?

**Sample answer:**

"I cache the serialized order by id and the latest location by order id. Caching order details is tempting to return without checks, but an order is visible only to its customer, assigned driver, and admins, so on every cache hit I run the same access check against the cached payload's customer and driver ids. For freshness, service writes await deletion of the affected keys before returning, and every cached value has a short TTL as a backstop — 30 seconds for order detail and 5 seconds for latest location. Because the cache lives in Redis, a write handled by instance A deletes the key that instance B might serve. Cache errors are logged and fall back to the DB; caching is never allowed to make a request fail. I test cache hits by mutating MongoDB directly, verify the cached response is still served, then do a real service write and verify the next read is fresh."

#### Q4. How are notifications generated and delivered? Why persist them?

**Sample answer:**

"Order lifecycle events emit after successful writes with the actor id. A notification consumer registered at app startup converts assign/status/cancel events into rows for the customer and/or assigned driver, excluding the actor who caused the change. Rows are persisted in MongoDB with indexes for the inbox and unread counts and a TTL for retention. After insertion, the socket layer emits `notification:new` to each recipient's `user:<id>` room, which works across instances through the Redis adapter. The push is best-effort; the persisted inbox is the source of truth, so a user who was offline can fetch `GET /notifications` and mark items read via the REST endpoints. Marking read is idempotent and ownership-checked, returning 404 for someone else's notification rather than leaking its existence. Production hardening would use an outbox or change stream for at-least-once delivery and deduplication."

#### Q5. Why keep domain events process-local if you already have Redis?

**Sample answer:**

"Redis Pub/Sub is great for fan-out of already-decided broadcast packets, but if I published domain events to Redis and every instance consumed them, every instance would create duplicate notification rows for the same order write. Keeping the domain event local means only the instance handling the write performs side effects once; the adapter then distributes the resulting room-targeted socket broadcasts to all instances. If I later need cross-instance side effects, I would publish to a queue with a consumer group or use a transactional outbox with idempotency keys, not naive Pub/Sub fan-out. This separation also keeps services independent of Socket.IO and easy to test."

#### Q6. What remaining gaps does Day 4 leave?

**Sample answer:**

"The main gaps are: socket sessions are still loaded at handshake, so token expiry or role change while connected is not enforced until reconnect; GPS plausibility/geofence checks are still range/role/status validation only; rate limiting uses fixed windows and has no global API limiter yet; notifications can duplicate on retried writes and pushes are at-most-once; cache invalidation is explicit rather than event-driven across all future write paths; and Redis runtime outages degrade to per-instance behavior. I'd prioritize socket token expiry/user reload, idempotency keys, GPS plausibility checks, and Redis health metrics next."

### 7. Trade-offs and "why I chose X over Y" (Day 4)

| Decision | Chose | Alternative | Why | What I give up |
|---|---|---|---|---|
| Redis availability | Optional with memory fallback (`REDIS_REQUIRED=false`) | Mandatory Redis | Local dev and tests need only MongoDB; app degrades gracefully | Per-instance cache/limits and no cross-instance broadcasts during Redis outage |
| Rate limit store | Custom Redis Lua fixed window | `express-rate-limit` / token bucket | No extra dependency; atomic TTL; same store for REST and socket | Fixed-window burst edge; no distributed sliding window yet |
| Rate limit scope | Auth per IP, GPS per driver | Global API limiter only | Targets credential brute force and GPS flooding most directly | Other endpoints are not globally throttled yet |
| GPS limit integration | Shared key across REST + socket | Separate limits per transport | Prevents bypass by switching transports | One extra Redis call per GPS event |
| Cache contents | Order detail + latest location | No cache / user lookup cache | Demonstrates invalidation and shared cache on hot reads | Invalidation paths must stay in sync; cache stampede unhandled |
| Order cache auth | Re-check authorization on every hit | Cache per-user responses | Avoids stale permission leakage and key explosion | Small authorization cost per read |
| Cache failure mode | Fail open to DB/memory | Fail request | Availability; DB remains source of truth | Slightly stale/less consistent during Redis issues |
| Socket distribution | `@socket.io/redis-adapter` | Custom Pub/Sub fan-out | Battle-tested room semantics; built-in remote rooms/acks | Redis Pub/Sub is at-most-once; extra Redis connections |
| Domain events | Process-local EventEmitter | Publish all events on Redis | Side effects (notifications) happen once per write | Cross-instance side effects need a queue/outbox later |
| Notifications storage | MongoDB collection + TTL | Redis list / no persistence | Durable inbox, ownership checks, survives restart; TTL bounds growth | Extra collection/indices and write per event |
| Notification delivery | Best-effort socket push + REST inbox | Guaranteed push only | Simple, testable; inbox recovers missed pushes | At-most-once push; no dedupe on retried writes yet |
| Trust proxy | Opt-in `TRUST_PROXY=false` default | Trust all `X-Forwarded-For` | Prevents IP spoofing bypassing rate limits when directly exposed | Must be enabled correctly behind a proxy |

### 8. Scaling and failure scenarios (Day 4 scope)

- **Rate-limit hot key:** one Redis key per IP/driver is fine at portfolio scale; a DDoS with many IPs creates many keys (memory pressure) and calls Redis on every auth/GPS request. Mitigations: proxy/L3 rate limiting, Redis Cluster/sentinel, token buckets for smoother behavior, and keeping the auth limiter ahead of bcrypt.
- **Redis outage at startup:** with `REDIS_REQUIRED=false`, the app starts in-memory; with `true`, startup fails fast. At runtime, cache/rate-limit services fall back to memory while the adapter's pub/sub clients try to reconnect; cross-instance realtime degrades to local-only. Add alerting on `/health` `redis` status and adapter errors.
- **Redis outage during a write:** order writes still succeed in MongoDB; the adapter broadcast may be lost and notifications still persist in MongoDB once the local listener runs. Clients resync via REST.
- **Cache stampede / stale cache:** short TTLs bound staleness; a missed invalidation path is fixed by event-driven invalidation or versioned keys. Stampede mitigation is future work (per-key mutex or probabilistic early expiry).
- **Notification duplication/loss:** a retried write can create duplicate notifications; an event emitted after commit but before notification insert can be lost if the process crashes. Use idempotency keys and an outbox/change stream for production guarantees.
- **Socket token expiry/role change:** sockets still hold the handshake user; next hardening is a token-expiry timer to disconnect, or reloading the user on sensitive socket events.
- **Two-instance verification:** `npm run verify:redis` starts two API processes against one MongoDB and Redis and asserts cross-instance notification delivery, cross-instance `order:location`, shared cache invalidation, and shared location rate limiting (third ping accepted, fourth returns 429). This caught the difference between a process-local smoke test and a true multi-instance check.

### 9. Day 4 checklist

- [x] `redis` and `@socket.io/redis-adapter` installed; optional Redis client with timeout/status/graceful shutdown
- [x] Socket.IO Redis adapter attached on startup and cleaned up on shutdown
- [x] Redis Lua fixed-window rate limiter + in-memory fallback with `RateLimit-*` headers
- [x] Auth rate limiting on register/login/refresh and shared REST+socket GPS rate limiting per driver
- [x] Shared cache-aside service with Redis TTLs and memory fallback
- [x] Order detail cache with authorization on hits + invalidation on assign/status/cancel
- [x] Latest-location cache with invalidation on each ping
- [x] `Notification` model with TTL + inbox/unread indexes
- [x] Notification creation from order lifecycle events with actor exclusion
- [x] `notification:new` socket event and REST list/read/read-all endpoints
- [x] `REDIS_URL`, `REDIS_REQUIRED`, rate-limit/cache/TTL/proxy env vars in `backend/.env.example`, Compose, and env schema
- [x] Health endpoint reports Redis status; `TRUST_PROXY` configures Express trust proxy
- [x] 8 new tests; full suite **8 suites / 50 tests passing**
- [x] Live two-instance Redis verification (`npm run verify:redis`) passed against Redis 7.4
- [x] `docs/INTERVIEW_GUIDE.md` Day 4 section: API, diagrams, concepts, Q&A, trade-offs, failure modes

**Day 4 complete.** Day 5 builds the two web apps, maps, tests, CI/CD, and deployment artifacts on top of this API.

---

## Day 5 — Frontend apps, Leaflet maps, CI/CD, and deployment

### 1. What was built

**Two role-specific React apps sharing one frontend package**

- `frontend/` is one npm package with two Vite configs: customer (`frontend/customer/`, port `5173`, output `dist/customer`) and driver (`frontend/driver/`, port `5174`, output `dist/driver`). No root workspaces were added; the root package delegates to `frontend/` with convenience scripts.
- Shared modules under `frontend/src/shared/` are imported through the `@shared` alias: API client, auth context, socket wrapper, formatters, order hook, GPS-sharing hook, styles, and UI components.

**Customer app flows**

- Register/login as a `customer` (role fixed by the app) or restore an existing session via the HttpOnly refresh cookie.
- Dashboard of the customer's own orders with status filter, live `order:updated` updates, and counts.
- New-order form for pickup, dropoff, recipient, parcel, optional weight, coordinates, and notes; client-side checks mirror the API's validation.
- Order detail page with:
  - Leaflet/OpenStreetMap map with pickup (`P`), dropoff (`D`), and driver (`●`) markers.
  - Initial latest location loaded from location history, then live `order:location` socket updates.
  - Status timeline from `statusHistory`, route/recipient/parcel/driver details.
  - Cancel action for `pending`/`assigned` orders, disabled once pickup has happened.
- Notification bell with unread badge, dropdown inbox, mark-one-read, mark-all-read, and links to order details.

**Driver app flows**

- Register/login as a `driver` (role fixed by the app) or restore via refresh cookie.
- Assigned-deliveries dashboard populated over REST and live `order:updated` events; new assignments appear without refresh.
- Delivery detail page with route map and live driver marker.
- Status progression buttons matching the state machine exactly: `assigned → picked_up → in_transit → delivered`, with an optional note saved in `statusHistory`.
- Browser `navigator.geolocation.watchPosition` sharing:
  - Throttled to at most one send every 5 seconds with a trailing send for the latest fix.
  - Sends `location:update` over Socket.IO with an acknowledgement and falls back to `POST /api/v1/orders/:orderId/location` if the socket is disconnected.
  - Normalises GPS fields to the server's validation bounds (lat/lng, optional accuracy/heading/speedKph).
  - Start/stop control, live status text, error messages, and automatic stop when the order is no longer trackable (delivered/cancelled).
- Notification bell identical to the customer app.

**Auth, session, and role enforcement**

- Access tokens are kept in memory only; the refresh token stays in the API's HttpOnly `lt_refresh` cookie.
- On page load, `AuthProvider` calls `POST /api/v1/auth/refresh` once to restore `{ user, accessToken }` and creates the Socket.IO connection with that token.
- Parallel API requests that receive `401` share a single in-flight refresh promise (single-flight), update the token, and each retry once. This avoids tripping refresh-token replay detection when several requests expire together.
- If refresh fails, the token is cleared and an auth-expiry handler returns the UI to the auth screen.
- If a socket reconnect hits `ACCESS_TOKEN_EXPIRED`, the provider refreshes once, updates `socket.auth`, and reconnects; a second failure logs out.
- Both apps enforce their expected role. A signed-in user with the other role sees a `RoleMismatch` screen with a link to the other app and a sign-out button. Admins have no UI; they use the API/scripts.
- On localhost, cookies are shared across ports, so signing into one app also sets the cookie seen by the other port. The role guard makes this explicit; in production, host-only cookies are sent to the API host only.

**Leaflet map details**

- Plain Leaflet (`leaflet` 1.9.4) inside a React component using `useRef`/`useEffect`, with OpenStreetMap tiles and attribution.
- Custom `L.divIcon` markers (`P`, `D`, `●`) avoid Leaflet's bundler-sensitive default marker image paths.
- Map instance is created once; order markers refit bounds when pickup/dropoff change; the driver marker updates on its own without resetting the map view.
- Popup HTML escapes address text; the map is removed on unmount; markers render as accessible buttons.

**Deployment and CI/CD**

- `frontend/Dockerfile` is a multi-stage build (`node:24-alpine` → `nginx:1.27-alpine`) parameterised by `APP=customer|driver` and build-time `VITE_*` URLs. Nginx serves hashed assets with long cache, falls back to `index.html` for SPA routes, and exposes `/healthz`.
- `frontend/nginx.conf` adds gzip, cache headers, `X-Content-Type-Options`, and `Referrer-Policy`.
- `docker-compose.yml` adds `customer-web` (`5173:80`) and `driver-web` (`5174:80`), both depending on a healthy `api`.
- `backend/.dockerignore` excludes tests/docs/env files from the API build context; `frontend/.dockerignore` excludes `node_modules`/`dist`.
- `.github/workflows/ci.yml`:
  - `api`: runs from `backend/`; MongoDB 8 + Redis 7.4 service containers, `npm ci`, port readiness wait, `npm test`, `npm run check:providers`, `npm run verify:redis`.
  - `frontend`: `npm ci`, `npm test`, `npm run build`.
  - `docker`: Buildx builds the API, customer, and driver images without pushing.
  - Concurrency cancels superseded runs; permissions are read-only.
- `.github/workflows/cd.yml`: on `v*` tags or manual dispatch, builds and pushes `ghcr.io/<owner>/bhejodost-api`, `bhejodost-customer`, and `bhejodost-driver` with tag/SHA/`latest` tags using `GITHUB_TOKEN`.
- `frontend/package.json` declares the Node engine range required by Vite 8; root scripts add `dev:customer`, `dev:driver`, `build:frontend`, and `test:frontend`.

**Verification performed**

- API: `npm test` → **8 suites / 50 tests passing** (Redis disabled by default).
- Live Redis: `npm run verify:redis` (Redis 7.4 + MongoDB) covers two API instances, shared cache/invalidation, shared rate limits, and cross-instance events.
- Frontend: `npm test` in `frontend/` → **2 files / 9 tests passing** (format helpers and API client, including concurrent-401 single-flight refresh).
- Builds: `npm run build` in `frontend/` produced `dist/customer` and `dist/driver`; `docker compose config` validates the Compose file. Both frontend Docker images built locally; a container smoke test returned `200` for `/healthz`, `/`, and a deep SPA route (`/orders/example-id` served `index.html`), with hashed assets returning `Cache-Control: max-age=31536000,public, immutable`.
- Browser smoke test (local API + Vite dev servers + isolated UI-test database): customer registration → order creation with coordinates → driver registration → admin assignment → live list/detail updates → notification badge and mark-all-read → stubbed geolocation sharing over Socket.IO (customer received the live marker/fix) → pickup → in transit → delivered → customer cancellation of a second order → deep-link reload restoring session from the refresh cookie. Map tiles/markers rendered and the final deep-link reload had zero console errors.

### 2. Project structure (Day 5 additions)

```text
.github/
└── workflows/
    ├── ci.yml                     # API tests + verify:redis + frontend + docker builds
    └── cd.yml                     # GHCR image publishing on tags/manual dispatch

frontend/
├── package.json                   # React 19, Router 7, Vite 8, Leaflet 1.9, socket.io-client, Vitest
├── package-lock.json
├── vite.customer.config.js        # root frontend/customer, port 5173, outDir dist/customer
├── vite.driver.config.js          # root frontend/driver, port 5174, outDir dist/driver
├── vitest.config.js
├── backend/.env.example
├── .dockerignore
├── Dockerfile                     # multi-stage, APP=customer|driver build arg
├── nginx.conf
├── customer/
│   ├── index.html
│   └── backend/src/
│       ├── main.jsx
│       ├── App.jsx
│       └── pages/
│           ├── OrdersPage.jsx
│           ├── NewOrderPage.jsx
│           └── OrderDetailPage.jsx
├── driver/
│   ├── index.html
│   └── backend/src/
│       ├── main.jsx
│       ├── App.jsx
│       └── pages/
│           ├── OrdersPage.jsx
│           └── OrderDetailPage.jsx
└── backend/src/shared/
    ├── api.js                     # fetch wrapper, in-memory token, single-flight refresh
    ├── api.test.js
    ├── auth.jsx                   # AuthProvider/useAuth, restore, login/register/logout, socket
    ├── config.js                  # API/Socket/other-app URLs from VITE_*
    ├── format.js                  # status labels/rules, formatters, coordinate guard
    ├── format.test.js
    ├── socket.js                  # socket.io-client helper + emitWithAck
    ├── styles.css                 # responsive design system + Leaflet styling
    ├── useOrders.js               # role-scoped list + live upsert + reconnect resync
    ├── useLocationSharing.js      # geolocation watch, throttle, socket ack/REST fallback
    └── components/
        ├── AuthPage.jsx
        ├── Layout.jsx
        ├── LoadingScreen.jsx
        ├── MapView.jsx
        ├── NotificationBell.jsx
        ├── OrderCard.jsx
        ├── RoleMismatch.jsx
        └── StatusBadge.jsx
```

### 3. Running, testing, and deploying

#### Local development (two terminals + API)

```bash
# From D:\Delivery
npm install
npm run dev                 # API on http://localhost:4000 (needs MongoDB; Redis optional)

# Terminal 2
npm run dev:customer        # http://localhost:5173

# Terminal 3
npm run dev:driver          # http://localhost:5174
```

Copy `backend/.env.example` to `backend/.env` if needed. The API's default `CORS_ORIGINS` already allows `http://localhost:5173` and `http://localhost:5174`. `VITE_APP_NAME` (default `BhejoDost`) controls the UI name. Frontend dev env lives in `frontend/.env` or `frontend/.env.local` (git-ignored) with:

```dotenv
VITE_API_URL=http://localhost:4000
# VITE_SOCKET_URL=          # defaults to VITE_API_URL
# VITE_OTHER_APP_URL=       # optional cross-link URL; defaults to the other local port
```

#### Tests and builds

```bash
# Root
npm test                    # API Jest suite
npm run verify:redis        # live two-instance check (needs MongoDB + Redis)
npm run test:frontend       # Vitest
npm run build:frontend      # dist/customer + dist/driver

# Or inside frontend/
cd frontend
npm test
npm run test:watch
npm run build
npm run preview:customer    # serves dist/customer
npm run preview:driver
```

#### Docker Compose (production-like local stack)

```bash
# From D:\Delivery
docker compose up -d --build

# API:            http://localhost:4000/api/v1/health
# Customer app:   http://localhost:5173
# Driver app:     http://localhost:5174

# Create the admin used for assignments
docker compose exec api npm run seed:admin
```

- Compose builds the frontend images with default build args `VITE_API_URL=http://localhost:4000` and the cross-links `http://localhost:5174` / `http://localhost:5173`. In `backend/.env`, override `VITE_API_URL`, `VITE_DRIVER_APP_URL` (customer app's link to the driver app), `VITE_CUSTOMER_APP_URL` (driver app's link to the customer app), `CUSTOMER_WEB_PORT`, or `DRIVER_WEB_PORT`, then rebuild the web services after changing any `VITE_*` value because Vite bakes them into the bundle. When building an app directly with Vite, these become its `VITE_OTHER_APP_URL`.
- Both web containers must be able to reach the API from the **browser**, not just inside the Compose network. `http://localhost:4000` works locally; use your public HTTPS API URL in production.
- To switch between customer and driver accounts on localhost, sign out first. Cookies are host-scoped (port-agnostic), so both ports share the API refresh cookie; otherwise the other app shows the role-mismatch screen.

#### Manual end-to-end demo

1. Open `http://localhost:5173`, create a `customer` account, and create an order (add pickup/dropoff coordinates to see both map markers).
2. Open `http://localhost:5174`, sign out if the shared cookie shows the wrong-role screen, then create a `driver` account.
3. Create/seed an admin (`npm run seed:admin` from the repo root, or `docker compose --env-file backend/.env exec api npm run seed:admin`).
4. Log in as admin via `POST /api/v1/auth/login`, get the driver's user id (from the driver registration response or admin users endpoint), and assign the order with `PATCH /api/v1/orders/:orderId/assign` and body `{ "driverId": "<driver id>" }`.
5. The driver dashboard should show the order and an unread notification immediately. Open the job, click **Start sharing location** (allow browser location), then progress **Confirm pickup → Start transit → Mark delivered**.
6. In the customer tab, watch the map marker move, status and timeline update live, and notifications accumulate; open the bell and mark all read. Create another order and cancel it from the detail page to test cancellation.

#### Production deployment notes

The repository is deployment-ready, and the images/pipeline are verified locally in build form; an actual cloud rollout was not executed because no hosting credentials or domains were provided. The intended rollout is:

1. **API + data services:** deploy `backend/Dockerfile` to any container host (or run it on a VPS behind a TLS reverse proxy). Point `MONGO_URI` at managed MongoDB and `REDIS_URL` at managed Redis (set `REDIS_REQUIRED=true` if Redis availability is mandatory). Set a strong `JWT_ACCESS_SECRET`, production `CORS_ORIGINS` (the exact customer/driver origins), `COOKIE_SECURE=true`, `TRUST_PROXY=true` behind the proxy, and admin seed env vars. Health check: `GET /api/v1/health`.
2. **Web apps:** pull/build the `bhejodost-customer` and `bhejodost-driver` images (or publish `frontend/dist/customer` and `frontend/dist/driver` to your static host/CDN). Build with the public HTTPS API URL in `VITE_API_URL` and the public cross-links in `VITE_DRIVER_APP_URL` / `VITE_CUSTOMER_APP_URL` (each image receives its own `VITE_OTHER_APP_URL` build arg), then terminate TLS in front of Nginx or the CDN. Keep SPA rewrite rules (`try_files ... /index.html`) and the `/healthz` check.
3. **Cookies across hosts:** the refresh cookie is host-only and `SameSite=Lax` by default, which works when the apps and API are on subdomains of the same registrable site (for example `app.example.com`, `driver.example.com`, `api.example.com`) or when the API proxies under the same site. If the API is on a truly different registrable domain, set `COOKIE_SAME_SITE=none` with `COOKIE_SECURE=true` and review CORS/CSRF controls.
4. **Images via CD:** pushing a `v*` tag (or manually running the publish workflow) pushes immutable SHA/tag images plus `latest` from the default branch to GHCR; deploy by pulling those tags. Set repository variables `VITE_APP_NAME`, `VITE_API_URL`, `VITE_DRIVER_APP_URL`, and `VITE_CUSTOMER_APP_URL` before running the workflow if not using the localhost defaults.

### 4. Architecture and flows

```mermaid
flowchart LR
  subgraph Browser["Browser"]
    Customer["Customer SPA<br/>:5173"]
    Driver["Driver SPA<br/>:5174"]
  end

  API["Express REST API<br/>/api/v1"]
  Socket["Socket.IO server<br/>order:* + notification:new"]
  Mongo[(MongoDB)]
  Redis[(Redis optional)]
  Tiles["OpenStreetMap tile servers"]

  Customer -->|"fetch + credentials: include"| API
  Driver -->|"fetch + credentials: include"| API
  Customer <-->|"order:subscribe / order:updated / order:location"| Socket
  Driver -->|"location:update + ack"| Socket
  Driver <-->|"order:subscribe / order:updated"| Socket
  API --- Mongo
  API --- Redis
  Socket --- API
  Customer -->|Leaflet tile requests| Tiles
  Driver -->|Leaflet tile requests| Tiles
```

```mermaid
sequenceDiagram
  participant D as Driver app
  participant A as API/Socket.IO
  participant M as MongoDB/Redis
  participant C as Customer app

  D->>A: POST /auth/login (or register)
  A-->>D: user + accessToken + Set-Cookie lt_refresh (HttpOnly)
  D->>A: socket auth { token }
  Note over D: watchPosition (max 1 send / 5s)
  D->>A: location:update { orderId, lat, lng, ... }
  A->>M: rate limit + validate + persist ping + invalidate cache
  A-->>C: order:location (order room via Redis adapter if multi-instance)
  D->>A: PATCH /orders/:id/status { status: in_transit }
  A->>M: atomic transition + cache invalidation
  A-->>C: order:updated
  A-->>C: notification:new
  C->>A: PATCH /notifications/read-all
```

```mermaid
sequenceDiagram
  participant App as React app
  participant API as API client
  participant Server as Auth API

  Note over App: Page load with only HttpOnly refresh cookie
  App->>API: refreshAccessToken()
  API->>Server: POST /auth/refresh (single-flight promise)
  Server-->>API: user + new accessToken + rotated cookie
  par Two API calls expire at the same time
    API->>Server: GET /orders (old token) -> 401
    API->>Server: GET /notifications (old token) -> 401
  end
  Note over API: Both await the same refresh promise
  API->>Server: GET /orders (new token)
  API->>Server: GET /notifications (new token)
  Server-->>API: 200 / 200
```

### 5. Concepts explained

#### 5.1 Frontend build and serving (simple → depth)

- **Simple:** Vite runs a fast dev server while coding and bundles files into `dist/` for production. React Router handles `/`, `/orders/new`, and `/orders/:id` in the browser, so the web server must return `index.html` for unknown paths. Vite replaces `import.meta.env.VITE_*` at build time, which is why changing API URLs means rebuilding.
- **Depth:** The two apps share source and dependencies but have independent entry points, HTML files, dev ports, and output folders. This keeps bundles role-specific (customer code never ships driver GPS-sharing logic) while avoiding npm-workspace overhead. `@shared` points at `frontend/src/shared`; imports are resolved by Vite/Rollup and by Vitest. In production the Nginx container only receives the built static files; environment variables are not read at runtime by Vite bundles. Hashed `/assets/*` files are cached for a year with `immutable`, while `index.html` is `no-cache` so a new deployment is picked up immediately.

#### 5.2 Auth state and single-flight refresh (simple → depth)

- **Simple:** After login the browser keeps a short-lived access token in a JavaScript variable and the server keeps a long-lived refresh token in an HttpOnly cookie the page cannot read. Refreshing the page loses the variable, so the app calls `/auth/refresh` once to get a new access token. If several requests get `401` together, the API client shares one refresh call instead of starting several.
- **Depth:** Refresh tokens are rotated on every use, and reusing an old one is treated as replay and revokes the family. If two parallel 401s each called `/auth/refresh` with the same cookie, the second could be interpreted as replay and log the user out. Keeping one `refreshPromise` ensures one network refresh, one cookie rotation, and one retry per failed request. Failed refresh clears in-memory state and invokes the auth-failure handler, which disconnects the socket and returns to the login screen. Socket handshakes are separate from fetch, so `connect_error` with an expired token triggers the same refresh once and updates `socket.auth` before reconnecting. The trade-off of memory-only tokens is that every full reload needs one refresh request; the benefit is that XSS cannot read a persisted access token from `localStorage`.

#### 5.3 Leaflet inside React (simple → depth)

- **Simple:** Leaflet manages its own DOM inside a container. React should create the map once after the container exists, add markers when data changes, and remove the map on unmount. Custom markers are just styled HTML elements around a location.
- **Depth:** The map lifecycle is split into three effects: create the map + tile layer, rebuild pickup/dropoff markers and `fitBounds`, and add/move the driver marker. Separating the driver effect from the order-route effect avoids re-fitting the viewport on every GPS ping. `divIcon` avoids default marker image import problems under Vite and makes markers accessible buttons. All dynamic popup text is escaped before `bindPopup`, and cleanup calls `map.remove()` to prevent leaked Leaflet listeners in StrictMode or route transitions. OpenStreetMap public tiles are fine for demos; a production workload should use a tile provider with a usage policy/API key and proper attribution/caching.

#### 5.4 GPS sharing and throttling (simple → depth)

- **Simple:** The driver app asks the browser for location permission, watches position changes, and sends the newest reading at most every 5 seconds. It uses Socket.IO when online and REST when the socket is down. The server still validates and rate-limits every ping.
- **Depth:** `watchPosition` may fire much faster than needed, so the hook stores the latest coordinates and schedules a trailing send for when the 5-second window expires; this avoids dropping the final fix when the driver stops moving. Readings are normalised to the server's Zod schema (speed converts from m/s to km/h). The socket ack tells the client whether the ping was accepted; a rejection such as `ORDER_NOT_TRACKABLE` stops sharing. The driver marker uses the saved ping returned by the server (or the socket broadcast), so the map reflects persisted data rather than optimistic guesswork. Browser geolocation requires a secure context (`https://` or `localhost`). Production hardening would add compass movement thresholds, background-tab handling, and explicit privacy copy.

#### 5.5 Notifications UI (simple → depth)

- **Simple:** The bell loads recent notifications once, increments its unread badge on `notification:new`, and lets the user mark one or all as read. Clicking an order notification navigates to that order.
- **Depth:** The socket event is optimistic real-time feedback, while the REST list is the source of truth after reload. Duplicate socket events are ignored by id. Mark-all-read updates local state only after the API confirms so the badge cannot lie. Notifications are already scoped/authorised on the server; the UI never decides who may read them.

#### 5.6 CI/CD for a full-stack repo (simple → depth)

- **Simple:** CI runs on every push/PR: API integration tests against real MongoDB and Redis containers, the live two-instance Redis check, frontend backend/tests/builds, and Docker image builds. CD runs only on version tags or manual dispatch and pushes images to GHCR.
- **Depth:** Using real service containers catches adapter/cache behavior that mocks miss, while unit tests still run without Redis locally. Buildx cache scopes keep API/frontend caches separate. The `docker` job validates both Dockerfiles and the `APP=customer|driver` build arguments, which is where build-time `VITE_*` mistakes surface. The publish workflow needs only `GITHUB_TOKEN` with `packages: write`, produces immutable tags plus SHA, and avoids pushing from untrusted pull requests. Actual environment rollout remains an explicit deployment step with secrets and DNS.

### 6. Interview questions and sample answers (Day 5)

#### Q1. Why two apps instead of one app with role-based views?

**Sample answer:**

"Customers and drivers have different jobs and different risk surfaces. The customer app creates/tracks/cancels orders; the driver app advances delivery status and streams GPS. Splitting them keeps each bundle smaller and makes the expected role explicit at the app boundary. They share API, auth, socket, map, and notification code through `@shared` so there is no duplicated infrastructure. The API and sockets remain the real authorization boundary; the app-level role guard is only UX. The trade-off is two builds and two deployment targets, which Vite configs and one multi-stage Dockerfile handle cleanly."

#### Q2. Why keep access tokens in memory and how does refresh work on reload?

**Sample answer:**

"Persisting JWTs in `localStorage` exposes them to any XSS. Instead the short-lived access token lives only in a module variable, and the refresh token is an HttpOnly, SameSite cookie. On reload the token is gone, so `AuthProvider` calls `/auth/refresh` with credentials included; the server rotates the refresh cookie and returns a user plus new access token. The cost is one extra request per hard reload and the need to single-flight refresh; the gain is that persisted browser storage never contains a bearer token. I also set a failure handler so an expired refresh session cleanly disconnects the socket and returns to sign-in."

#### Q3. What problem does single-flight refresh solve?

**Sample answer:**

"Refresh-token rotation treats reuse of an old refresh token as a possible theft and revokes the token family. If a dashboard fires two API calls and both get 401, and each independently calls `/auth/refresh` with the same cookie, one may rotate the cookie while the other uses the old value and gets logged out. The API client stores the in-flight refresh promise in a module variable so both callers await the same request, then each retries with the new access token. Failed refresh clears the token and triggers logout. I have a Vitest test that fires two concurrent 401 requests and asserts exactly one refresh call and four order calls (two failures, two retries)."

#### Q4. How do you keep the Leaflet map in sync with live data without recreating it?

**Sample answer:**

"The map instance is created once in an effect tied to the container ref and removed on cleanup. A second effect owns pickup/dropoff markers and fits bounds only when order coordinates change. A third effect removes and re-adds just the driver marker when its lat/lng changes, so GPS pings do not reset the user's zoom. Markers use `divIcon` HTML, which avoids Vite asset-path issues and lets me style accessible circular `P`, `D`, and driver markers. Popup addresses are HTML-escaped. On cleanup I call `map.remove()` so React StrictMode double-mounts and route changes don't leak maps."

#### Q5. How does the driver app handle GPS reliably and safely?

**Sample answer:**

"The frontend uses `watchPosition` for higher accuracy and throttles sends to one every five seconds, with a trailing send for the latest fix. It normalises coordinates and optional accuracy/heading/speed to the server's schema, sends `location:update` over Socket.IO with an ack, and falls back to REST when the socket is disconnected. The server is authoritative: it checks the driver owns the order, the status is trackable, validates ranges, and applies the shared driver-keyed rate limit. If the server rejects with `ORDER_NOT_TRACKABLE` or an auth error, sharing stops. The user can stop sharing at any time and sharing auto-stops when the order becomes terminal. Browser geolocation requires localhost or HTTPS."

#### Q6. How is authorization enforced across the two apps and sockets?

**Sample answer:**

"Not in the UI. The registration endpoint only accepts customer/driver self-registration, JWT tokens carry the role, and every order/location/notification REST route re-checks authentication and ownership. Socket handshake verifies the access token, then joins the user room and only allows `order:subscribe`/`location:update` after the same order authorization checks. The frontend role guard exists so a wrong-role user gets a clear screen with a link to the other app instead of confusing errors; if someone bypassed the frontend and called the API directly, RBAC and ownership rules still deny them."

#### Q7. Why did the customer app need an initial location history call instead of `/location`?

**Sample answer:**

"The latest-location endpoint returns 404 with `LOCATION_NOT_AVAILABLE` until the first ping exists. That is correct API semantics, but on a newly created or assigned order the browser logs a red 404 even though it is expected. Calling `/location/history?limit=1` returns 200 with an empty list, so the detail page can show 'No GPS yet' without noisy errors and still seed the map after reload when pings exist. Live updates come from the socket subscription."

#### Q8. What happens when the browser's socket reconnects after the access token expired?

**Sample answer:**

"Socket.IO reconnects use the current `socket.auth.token`. If the access token is expired, the server's handshake middleware rejects with `ACCESS_TOKEN_EXPIRED`. `AuthProvider` listens for that `connect_error`, calls the same single-flight refresh helper once, updates `socket.auth` with the new token, and reconnects. If refresh fails, it disconnects, clears the user, and shows the auth page. A per-connection guard prevents infinite refresh loops. On reconnect, list pages re-fetch from REST so events missed while offline are reconciled."

#### Q9. How do cookies behave with localhost ports and separate production domains?

**Sample answer:**

"Cookies do not isolate by port; on localhost, the API's host-only cookie is shared across 5173 and 5174, which is why switching apps can show the role-mismatch screen unless you sign out. In production the refresh cookie is host-only by default, so it is sent to the API host on credentialed fetch calls. If apps and API share a registrable site across subdomains, `SameSite=Lax` is sufficient; if the API is on a different site, I would need `SameSite=None; Secure` and an explicit CSRF/origin review. Locally `COOKIE_SECURE=false` allows HTTP; production must set `COOKIE_SECURE=true` behind TLS."

#### Q10. What would you improve next in the frontend and delivery pipeline?

**Sample answer:**

"TypeScript for shared API types, TanStack Query or a small cache layer for request deduplication/retry, Playwright E2E in CI with a seeded database, an admin/dispatch UI instead of calling the assignment API directly, code-splitting Leaflet so the initial bundle shrinks, route polylines/ETA from a routing service, offline GPS buffering, keyboard/mobile accessibility audits, and environment-specific deployment automation with smoke checks after rollout. I would also reconsider the client GPS throttle together with server rate limits to find a battery-friendly cadence."

### 7. Trade-offs and "why I chose X over Y" (Day 5)

| Decision | Chose | Alternative | Why | What I give up |
|---|---|---|---|---|
| Frontend package layout | One `frontend/` package with two Vite configs | npm workspaces / two packages | Shared code via alias with minimal tooling; one lockfile; no workspace setup | Less isolation between app dependency versions |
| Map integration | Plain Leaflet + custom `divIcon` | `react-leaflet` / Google Maps | Small direct API; full control of lifecycle; OSM tiles need no API key for demo | Manual ref/effect lifecycle management; public OSM usage limits |
| Token storage | Access token in memory + HttpOnly refresh cookie | `localStorage` access token | XSS cannot exfiltrate persisted bearer token; refresh rotation reusable | Must refresh on every hard reload; single-flight logic required |
| Refresh concurrency | Module-level single-flight promise | Independent refresh per 401 | Avoids refresh-token replay-revocation race; fewer auth requests | Requests wait for one refresh before retrying |
| Role separation | Two apps + shared modules + API RBAC | Single role-switching SPA | Clear UX and smaller bundles; explicit wrong-role screen | Two ports/images to operate; shared cookie nuance on localhost |
| GPS throttle | Client 5s throttle + server driver-keyed rate limit | Client sends every watch update | Saves battery/bandwidth and protects API; server still enforces limit | Slight tracking lag; needs trailing send so final position isn't dropped |
| Initial location load | History endpoint (`limit=1`) | Latest-location endpoint returning 404 | No noisy 404 on fresh orders; same auth checks | Slight semantic indirection; history uses a list response |
| Frontend deployment | Nginx container per app from multi-stage build | Static host/CDN builds | Same artifact works with Compose/VPS; SPA fallback and cache headers bundled | Build-time env requires image rebuild to change API URL; static host still viable |
| CI scope | API tests + verify:redis + frontend + image builds | Only unit tests | Catches multi-instance/cache and Dockerfile issues before merge | Slower CI; needs service containers and Buildx |
| CD trigger | Tag/manual GHCR publish | Deploy on every push | Immutable releases and no accidental prod deploys; no extra secrets needed | Actual server rollout remains a separate environment step |

### 8. Scaling and failure scenarios (Day 5 scope)

- **API unreachable / expired session:** API calls surface a readable form or page error; a failed refresh logs out cleanly. Socket reconnects trigger list resync, but in-flight GPS pings during an outage are not queued yet. Production improvement: bounded offline queue or server-side snapshot on reconnect.
- **Socket down while driver shares GPS:** Hook falls back to REST `POST /location`; broadcasts may not reach that driver until reconnect, but persisted pings still reach subscribed customers through the server event when the request succeeds. The returned saved location updates the driver's own map.
- **Geolocation denied/unavailable/timeout:** Hook shows a specific message; denial stops sharing. Driver can still progress status and use the route map. Timeouts retry on subsequent watch updates.
- **Stale frontend bundle after deploy:** `index.html` is `no-cache`, hashed assets are immutable. If a long-lived tab keeps an old bundle, it still talks to the versioned `/api/v1` API; a breaking API change requires a new version or a forced reload strategy.
- **Build-time configuration mismatch:** Wrong `VITE_API_URL` points the browser at an unreachable API. CI builds with localhost values; production images must be built with public URLs and `CORS_ORIGINS`/cookie settings aligned. Rebuild web images after changing any `VITE_*`.
- **Map tile availability/rate limits:** Tiles are loaded directly from OSM by each browser; blocking or throttling by OSM degrades the background but markers/status still function. Production should use a commercial tile provider or self-hosted tiles and avoid heavy public usage.
- **Cross-app cookie confusion on localhost:** Ports share cookies on the same host, so opening the other app with the first app's session shows the role guard. Sign out or use separate browser profiles; in real deployments host-only cookies plus distinct subdomains/domains reduce this confusion.
- **Multi-instance realtime:** If Redis is enabled, Socket.IO adapter shares rooms across API instances; if Redis is down, events remain local to the writing instance while REST resync still works. See Day 4 failure modes.
- **CI/CD supply chain:** Workflows use minimal permissions and no long-lived registry password (GHCR uses `GITHUB_TOKEN`). Production should pin actions by SHA, add image scanning/SBOMs, and protect deployment environments.

### 9. Day 5 checklist

- [x] Single `frontend/` package with React 19, React Router 7, Vite 8, Leaflet 1.9, socket.io-client, Vitest; dual Vite configs for customer (`5173`) and driver (`5174`)
- [x] Shared config, API client, auth context, socket helper, formatters, hooks, styles, and UI components via `@shared`
- [x] Customer app: auth, order list/filter, new-order form with coordinates, live tracking detail, timeline, cancel action, notification bell
- [x] Driver app: auth, assigned deliveries, job detail, state-machine status buttons + notes, GPS sharing toggle and live map
- [x] Leaflet/OpenStreetMap map with custom `P`/`D`/`●` markers, bounds fitting, cleanup, escaped popups
- [x] In-memory access tokens, HttpOnly refresh-cookie restore, single-flight refresh with 401 retry, socket expiry refresh, logout revocation
- [x] App-level role guard with cross-app link and sign-out; API remains the authorization boundary
- [x] Notification bell with unread badge, dropdown inbox, mark-one/read-all, and order links
- [x] Frontend Vitest tests for formatters and API client; **2 files / 9 tests passing**
- [x] Customer and driver production builds (`dist/customer`, `dist/driver`) verified
- [x] Multi-stage `frontend/Dockerfile`, Nginx SPA config, `.dockerignore`, Compose `customer-web`/`driver-web` services; `docker compose config` passes
- [x] GitHub Actions CI: API tests, `verify:redis`, frontend backend/tests/build, Docker image builds
- [x] GitHub Actions CD: GHCR image publish on `v*` tags/manual dispatch
- [x] Browser end-to-end smoke test completed (auth, order create, live assignment, notifications, GPS via stubbed browser geolocation, all status transitions, cancellation, deep-link refresh restore)
- [x] API regression suite still **8 suites / 50 tests passing**
- [x] `docs/INTERVIEW_GUIDE.md` Day 5 section: structure, commands, deployment notes, diagrams, concepts, Q&A, trade-offs, failure modes, checklist

**Day 5 complete.** All five days of the BhejoDost build are implemented and documented.

---

## Day 6 — Cloud Deployment: Production Compose, Caddy TLS, GHCR Promotion, SSH Deploy Workflow, Backups

### 1. What was built

Day 6 turns the locally verified project into a deployable cloud release without tying it to one provider. The target model is a single Ubuntu/Debian VM (any provider: AWS EC2, DigitalOcean, Hetzner, Azure VM, etc.) with three DNS names:

- `api.example.com` → API
- `app.example.com` → customer web app
- `driver.example.com` → driver web app

What was added:

- **Production Compose stack** (`deploy/docker-compose.prod.yml`):
  - Pulls immutable GHCR images for API, customer, and driver; `pull_policy: always`.
  - **Only Caddy publishes host ports** (`80`, `443`, `443/udp`). API, web, MongoDB, and Redis are internal-network-only.
  - **MongoDB** runs with `--auth` and root credentials from `.env.production`; persistent `mongo_data` volume; authenticated `mongosh` healthcheck.
  - **Redis** runs with `--requirepass`, AOF persistence (`--appendonly yes`), and a password-authenticated healthcheck using `REDISCLI_AUTH` so the password is not in the healthcheck command.
  - **API** runs with `NODE_ENV=production`, `MONGO_URI` with credentials, `REDIS_REQUIRED=true`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, exact HTTPS `CORS_ORIGINS`, and admin seed variables. It waits for Mongo and Redis to be healthy.
  - **Both web containers** wait for API health, then Caddy waits for all three application containers to be healthy.
  - `restart: unless-stopped`, Docker JSON log rotation (3 × 10 MB per service), and named volumes for Mongo, Redis, and Caddy data/config.
- **Caddy reverse proxy** (`deploy/Caddyfile`):
  - Automatic HTTPS per subdomain using Let's Encrypt/ACME with `ACME_EMAIL`; automatic HTTP → HTTPS redirects and certificate renewal.
  - WebSocket proxying for Socket.IO through the API site block (Caddy v2 handles upgrades automatically).
  - Security headers: HSTS (`includeSubDomains`), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` allowing geolocation for the apps, and `-Server`.
  - Access logging to stdout (captured by Docker's rotated json-file log).
- **Environment template** (`deploy/.env.production.example`) documenting image owner/tag, domains, ACME email, Mongo/Redis passwords, JWT secret, admin seed variables, and optional API tuning. The real `deploy/.env.production` is gitignored and stays on the server.
- **VM bootstrap script** (`deploy/vm-setup.sh`): installs Docker Engine, CLI, containerd, Buildx, and Compose plugin from Docker's official apt repository for Ubuntu/Debian; enables Docker; adds the deploy user to the `docker` group; creates the deploy directory mode 700; enables UFW allowing OpenSSH and ports 80/443 TCP/UDP.
- **Server-side deploy script** (`deploy/deploy.sh`):
  - Validates `<image-tag>` and argument shape; reads `.env.production` safely without sourcing it.
  - Optionally reads the GHCR token from **stdin** (`--read-ghcr-token`), logs in using an isolated temporary `DOCKER_CONFIG` directory that is removed by an `EXIT` trap, and pulls the requested tag without persisting credentials on the server.
  - Runs `docker compose config --quiet`, `pull`, and `up -d --remove-orphans --wait --wait-timeout 180`.
  - Retries HTTPS smoke checks for API health, both web `/healthz` endpoints, API JSON checks (`status=ok`, `db=connected`, `redis=ready`), SPA deep-link fallback on both apps, and CORS preflight from the customer origin.
- **Manual-promotion deployment workflow** (`.github/workflows/deploy.yml`):
  - `workflow_dispatch` inputs: `environment` (`staging` or `production`) and immutable `image_tag`.
  - Uses a GitHub Environment per target, so secrets and protection rules (required reviewers, allowed branches/tags) are environment-scoped.
  - Writes the SSH key and **verified** `known_hosts` from secrets, uses `BatchMode=yes`/`IdentitiesOnly=yes`/`StrictHostKeyChecking=yes`, validates `DEPLOY_PATH` and image tag, copies only Compose/Caddyfile/deploy script/backup script, and never copies `.env.production`.
  - Streams the GHCR pull token over stdin to `deploy.sh`; removes the SSH key in an `always()` cleanup step.
- **MongoDB backup script** (`deploy/backup.sh`): compressed `mongodump` archive over stdout, using credentials already present in the Mongo container environment (no host command-line secrets), non-empty archive validation, atomic rename, mode 600, and retention pruning.
- **Operator runbook** (`deploy/README.md`): prerequisites, DNS/firewall, VM bootstrap, server env file, GitHub variables/environments/secrets, publish/deploy steps, admin seeding, backups, and hardening notes.
- **Pipeline updates**:
  - CI (`.github/workflows/ci.yml`) validates the production Compose file with the example env, validates the Caddyfile in a `caddy:2-alpine` container, and syntax-checks all deployment shell scripts.
  - CD (`.github/workflows/cd.yml`) normalizes the repository owner to lowercase before pushing GHCR image names (Docker image repositories must be lowercase).
- **Documentation**: this Day 6 section plus `deploy/README.md`.

### 2. Production architecture

```mermaid
flowchart LR
  subgraph Users["Browsers"]
    C["Customer app<br/>app.example.com"]
    D["Driver app<br/>driver.example.com"]
  end

  subgraph Edge["Public edge (ports 80/443 only)"]
    CADDY["Caddy<br/>automatic TLS + WebSocket proxy<br/>security headers"]
  end

  subgraph Internal["Private Compose network"]
    API["API container<br/>Node.js/Express + Socket.IO"]
    CW["customer-web<br/>Nginx SPA"]
    DW["driver-web<br/>Nginx SPA"]
    MONGO[("MongoDB 8<br/>auth + volume")]
    REDIS[("Redis 7.4<br/>password + AOF")]
  end

  GHCR["GHCR<br/>bhejodost-api<br/>bhejodost-customer<br/>bhejodost-driver"]
  GHA["GitHub Actions<br/>Publish images → Deploy workflow"]
  VM["Ubuntu VM<br/>Docker Compose + .env.production"]

  C -->|HTTPS| CADDY
  D -->|HTTPS| CADDY
  CADDY -->|api.example.com| API
  CADDY -->|app.example.com| CW
  CADDY -->|driver.example.com| DW
  API --> MONGO
  API --> REDIS
  GHCR -.->|docker compose pull| VM
  GHA -->|SSH deploy.sh| VM
```

Key boundary: the browser only ever talks to Caddy. The API is not on a public port; its URL is reachable solely through `api.example.com`, and the web containers are reachable solely through their subdomains.

### 3. Release flow

```mermaid
sequenceDiagram
  participant Dev as Developer
  participant CI as CI workflow
  participant CD as Publish workflow
  participant GHCR as GHCR
  participant Deploy as Deploy workflow
  participant VM as Cloud VM
  participant User as Browser

  Dev->>CI: push / PR
  CI->>CI: API tests + verify:redis + frontend + Docker builds
  CI->>CI: validate prod compose / Caddyfile / scripts
  Dev->>CD: push tag v1.0.0 (or manual dispatch)
  CD->>GHCR: push bhejodost-{api,customer,driver}:v1.0.0 + sha-...
  Dev->>Deploy: workflow_dispatch(environment, image_tag=v1.0.0)
  Deploy->>VM: copy compose/Caddyfile/deploy.sh/backup.sh over SSH
  Deploy->>VM: stdin GHCR token → deploy.sh
  VM->>GHCR: docker login + pull exact tag
  VM->>VM: docker compose up -d --wait
  VM->>VM: HTTPS smoke checks (API/db/redis, web health, SPA, CORS)
  Deploy-->>Dev: success or failure
  User->>VM: HTTPS via Caddy → apps/API
```

Two release gates matter:

1. **CI** proves the code, Redis multi-instance behavior, frontend builds, and container builds are sound.
2. **Manual promotion** chooses an immutable image tag and target environment, runs the server rollout, and verifies the live HTTPS endpoints before reporting success.

### 4. Files added/changed in Day 6

```text
Delivery/
├── .github/
│   └── workflows/
│       ├── ci.yml                 # + production config/Caddy/script validation
│       ├── cd.yml                 # + lowercase GHCR owner handling
│       └── deploy.yml             # NEW manual SSH promotion + smoke checks
├── deploy/
│   ├── README.md                  # operator runbook
│   ├── .env.production.example    # server env template (real file gitignored)
│   ├── Caddyfile                  # three subdomains + TLS + headers + proxy
│   ├── docker-compose.prod.yml    # GHCR images + private Mongo/Redis + Caddy
│   ├── deploy.sh                  # pull/up/wait/smoke + stdin GHCR token
│   ├── vm-setup.sh                # Ubuntu/Debian Docker + UFW bootstrap
│   └── backup.sh                  # compressed mongodump + retention
├── .gitignore                     # allows .env.production.example; ignores backup archives
└── docs/INTERVIEW_GUIDE.md             # this Day 6 section
```

### 5. How to validate locally (no cloud account needed)

```bash
# Production Compose syntax and interpolation using safe example values
docker compose --env-file deploy/.env.production.example \
  -f deploy/docker-compose.prod.yml config --quiet

# Caddyfile syntax/provisioning check (no DNS or cert issuance at validate time)
docker run --rm \
  -e API_DOMAIN=api.example.com \
  -e CUSTOMER_DOMAIN=app.example.com \
  -e DRIVER_DOMAIN=driver.example.com \
  -e ACME_EMAIL=ops@example.com \
  -v "$PWD/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" \
  caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

# Shell script syntax
bash -n deploy/deploy.sh deploy/vm-setup.sh deploy/backup.sh
```

### 6. How to deploy to a cloud VM (summary)

The complete copy/paste runbook is in `deploy/README.md`. The high-level sequence:

1. **DNS + firewall**: create `api.`, `app.`, and `driver.` A/AAAA records pointing to the VM; allow inbound 22/tcp, 80/tcp, 443/tcp, 443/udp in both the cloud security group and host firewall.
2. **Bootstrap VM** (once): copy `deploy/vm-setup.sh` to the VM and run it with `sudo`; log out/in for Docker group membership.
3. **Create server `.env.production`** (once): copy the template to `/opt/bhejodost/.env.production`, `chmod 600`, generate hex secrets with `openssl rand -hex`, set domains, lowercase `GHCR_OWNER`, and admin credentials.
4. **GitHub repository variables** (before publishing images): `VITE_API_URL`, `VITE_CUSTOMER_APP_URL`, `VITE_DRIVER_APP_URL` pointing at the public HTTPS URLs.
5. **GitHub Environments**: create `staging` and/or `production`; add environment secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PATH`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`, optional `GHCR_PULL_TOKEN` (PAT with `read:packages`) and `GHCR_USERNAME`; add required reviewers on production.
6. **Publish images**: push a `vX.Y.Z` tag or run the Publish workflow on `main`.
7. **Promote**: run the Deploy workflow with the target environment and exact tag (for example `v1.0.0`). It copies files, pulls, restarts, and runs HTTPS smoke checks.
8. **Seed admin** once on the server: `docker compose ... exec api npm run seed:admin`.
9. **Backups**: schedule `deploy/backup.sh` from cron and enable VM/volume snapshots or offsite sync.

### 7. Concepts explained simply, then in depth

#### 7.1 Reverse proxy and automatic HTTPS

**Simply:** Caddy sits at the front door. Browsers connect to Caddy over HTTPS; Caddy forwards requests to the right internal container. Caddy obtains and renews TLS certificates automatically.

**In depth:** Caddy v2 treats each configured site address as a TLS-enabled virtual host. For public DNS names, Caddy's ACME client requests certificates from Let's Encrypt (using the configured account email), completes domain validation over HTTP/TLS, stores certificates and account keys in `/data` (the `caddy_data` volume), renews before expiry, and automatically redirects plain HTTP to HTTPS. WebSocket upgrades are proxied transparently, so Socket.IO's `/socket.io/` polling and WebSocket transports work through the same `api:4000` upstream. Because Caddy is the only published service, the API sees traffic only through a trusted proxy; that is why the API sets `TRUST_PROXY=true` so Express derives the client IP from `X-Forwarded-For` for rate limiting.

#### 7.2 Compose networking and service discovery

**Simply:** Containers on the same Compose network talk by service name (`api`, `mongo`, `redis`, `customer-web`). The outside world only sees Caddy's published ports.

**In depth:** Compose creates a user-defined bridge network with embedded DNS. `reverse_proxy api:4000` resolves `api` to its container IP; `MONGO_URI` uses `mongo:27017`; Redis uses `redis:6379`. The production file deliberately omits `ports:` on `api`, `customer-web`, `driver-web`, `mongo`, and `redis`. That reduces attack surface and avoids host-port conflicts. Persistence lives in named volumes, not container layers: `mongo_data` (`/data/db`), `redis_data` (`/data` with AOF), and `caddy_data`/`caddy_config` (certificates and runtime config). `depends_on` with `condition: service_healthy` creates startup order: Mongo/Redis healthy → API healthy → web containers healthy → Caddy starts.

#### 7.3 Production Compose vs local Compose

The local `docker-compose.yml` builds images from the repository and defaults Redis to optional/in-memory fallbacks, uses dev defaults, and publishes API ports for local workflows. The production file differs intentionally:

- Uses immutable **GHCR image references** instead of building on the server (no Node/npm toolchain or source tree needed on the VM; builds are cached and reproducible in CI).
- Publishes **only Caddy**, not API/DB/Redis.
- Turns on **Mongo auth, Redis password, `REDIS_REQUIRED=true`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`**, real HTTPS CORS origins, and admin seed config.
- Adds `pull_policy: always`, log rotation, restart policies, and explicit healthchecks.
- Uses required-variable interpolation (`${VAR:?message}`) so a missing secret fails immediately with a clear error instead of starting with an insecure default.

#### 7.4 Immutable tags and manual promotion

**Simply:** CI publishes versioned images; a human or release process picks one image tag and sends it to staging or production.

**In depth:** Docker image tags such as `latest` are mutable. The publish workflow also produces `vX.Y.Z` (on tag push) and `sha-<short>` tags. `deploy.yml` requires an explicit tag and passes it to Compose as `IMAGE_TAG`, so the same artifact that passed staging can be promoted to production unchanged. `latest` is convenient for a first look, but release promotion and rollback should use tags or digests. Manual `workflow_dispatch` with GitHub Environments adds a release gate and permission boundary; production can require reviewer approval and restrict which branches/tags may deploy. Auto-deploy on every push is faster but risks shipping unverified main commits; manual promotion is a deliberate trade-off for this project's risk profile.

#### 7.5 Secret management and delivery

Secrets exist in two places only:

1. **Runtime secrets on the server** in `/opt/bhejodost/.env.production` (mode 600): Mongo/Redis passwords, JWT signing secret, admin seed credentials. The file is never copied by CI, never baked into images, and never committed (`.gitignore` ignores `.env.*` but explicitly allows `.env.production.example`). It is embedded into container environments by Compose.
2. **Deployment credentials in GitHub Environment secrets**: SSH private key, verified host key, host/user/path, and optional GHCR PAT.

Additional safeguards:

- `DEPLOY_KNOWN_HOSTS` is checked with `StrictHostKeyChecking=yes`, preventing silent MITM on deploy.
- SSH runs with `BatchMode=yes` and `IdentitiesOnly=yes`, so a missing/bad key fails fast instead of prompting.
- `DEPLOY_PATH` and `IMAGE_TAG` are regex-validated before being used in remote commands.
- The GHCR token is sent over SSH **stdin** and read by `deploy.sh` into a variable; it is never placed in remote command arguments. Login writes to a temporary `DOCKER_CONFIG` directory that an `EXIT` trap deletes, so credentials neither persist on the server nor disturb any existing Docker login.
- The backup script reads Mongo credentials from the Mongo container's own environment, not from host command-line arguments.
- `MONGO_ROOT_PASSWORD` and `REDIS_PASSWORD` are generated as hex/URL-safe strings because they are interpolated into connection URIs; reserved URI characters in passwords (`@`, `:`, `/`, `%`, `#`) would otherwise break parsing.
- Public frontend `VITE_*` values are not secrets; they are build-time configuration baked into static bundles.

Trade-off: the admin seed password remains in the server env file so `seed:admin` can be re-run. The file is owner-only on the VM; production hardening could replace seed env vars with an interactive one-time bootstrap secret and rotate the admin password after seeding.

#### 7.6 Healthchecks, ordering, and smoke checks

**Simply:** Docker healthchecks say "is this container actually ready?" The deploy script waits for the stack and then checks the public URLs like a user would.

**In depth:** Three layers of verification exist:

1. **Container healthchecks**: Mongo (`mongosh` authenticated ping), Redis (`redis-cli ping` with `REDISCLI_AUTH`), API (Node `fetch` to `/api/v1/health` returning 200), and Nginx `/healthz` for both web apps. Compose `depends_on: condition: service_healthy` and `up --wait` use these before reporting the stack ready.
2. **Application health semantics**: `/api/v1/health` returns 503 unless MongoDB is connected and includes `db` and `redis` status. In production `REDIS_REQUIRED=true` makes Redis part of startup correctness; the deploy script explicitly asserts `status=ok`, `db=connected`, and `redis=ready` rather than trusting only HTTP 200.
3. **External smoke checks**: Caddy termination, Let's Encrypt certificate readiness (with retry loop), API health JSON, both web `/healthz`, deep SPA routes returning the app shell, and a browser-like CORS preflight from the customer origin. This catches the class of failures that container-local healthchecks cannot see: DNS/TLS issues, proxy routing mistakes, wrong upstream ports, SPA fallback regressions, and CORS misconfiguration.

#### 7.7 Cookies, CORS, and subdomains in production

The browser apps live at `app.example.com` and `driver.example.com`; the API is `api.example.com`. They share the registrable site `example.com`, so `SameSite=Lax` cookies set by the API are sent on same-site credentialed `fetch` requests from either app. The refresh cookie is host-only for `api.example.com` (not shared across sibling subdomains) and marked `Secure`, `HttpOnly`, path-scoped; access tokens stay in frontend memory. `CORS_ORIGINS` contains exactly the two public HTTPS app origins, and Caddy does not terminate CORS itself—Express's strict allowlist middleware handles preflight and credentials. Rate limiting relies on real client IPs, so `TRUST_PROXY=true` is paired with the fact that only Caddy can reach the API.

If apps and API were on different registrable sites (for example a Vercel app and an API on another domain), same-site would no longer hold and the cookie policy/CORS/CSRF design would need revisiting (`SameSite=None; Secure` plus explicit CSRF protection).

#### 7.8 Backups, restore testing, and state

**Simply:** A backup is only useful if you can restore it. `backup.sh` produces a timestamped compressed archive of MongoDB, verifies it is non-empty, and keeps a configurable retention window.

**In depth:** `mongodump --archive --gzip` streams a consistent logical dump to stdout, which the host redirects to a temporary `.partial` file; only after a successful exit and non-empty check is it atomically renamed to `mongodump-<UTC>.archive.gz` and chmodded 600. Credentials come from the Mongo container environment. Redis uses AOF on the `redis_data` volume, and Caddy certificates live on `caddy_data`; provider disk/volume snapshots or offsite copy cover these and protect against VM loss, while `backup.sh` archives should be synced off the VM (object storage, restic, etc.). For real production with stricter RPO/RTO, use managed MongoDB Atlas/Redis with automated PITR and backups, and test restore procedures regularly. No schema migrations need special handling yet, but future migrations should use expand-and-contract compatibility so rollback to the previous image tag stays safe.

#### 7.9 Firewall and host hardening layers

There are two independent firewall layers: the cloud provider's security group/network firewall, and the guest OS UFW rules installed by `vm-setup.sh`. Both should allow only SSH (restrict source IPs where possible; GitHub-hosted runners use dynamic IPs unless using a self-hosted runner/VPN) and HTTP/HTTPS. Docker bypasses UFW for published ports by design, which is acceptable here because only Caddy publishes ports and is intended to be public. The deploy user is in the `docker` group, which is effectively root-equivalent on the host; use a dedicated key, disable password SSH login, and rotate keys. CI actions should eventually be pinned by commit SHA for supply-chain hardening.

### 8. Interview questions and sample answers (Day 6)

#### Q1. Walk me through what happens from pushing a version tag to a user opening the app.

**Sample answer:** "Pushing `v1.0.0` triggers the Publish workflow, which builds API, customer, and driver images and pushes them to GHCR with immutable tags. I then run the Deploy workflow with environment `production` and image tag `v1.0.0`. It uses environment-scoped SSH secrets to connect to the VM, copies only the Compose file, Caddyfile, deploy script, and backup script, and pipes a GHCR read token over stdin. The deploy script validates config, logs in to GHCR, pulls the exact images, runs `docker compose up -d --wait --wait-timeout 180`, and then runs HTTPS smoke checks against the API and both web apps. Caddy serves TLS on 443 and reverse-proxies subdomains to internal containers; API talks to authenticated MongoDB and Redis on the private Compose network."

#### Q2. Why three subdomains and Caddy instead of one domain with path routing?

**Sample answer:** "Three subdomains map cleanly to the two separate SPAs plus the API, give each app its own origin for cookies and CORS, and let Caddy issue ordinary certificates with minimal config. The refresh cookie is host-only on the API subdomain, and the sibling app subdomains are same-site, so `SameSite=Lax` works. Path routing under one domain could also work and would avoid cross-origin requests entirely, but would require the web servers/proxy to route `/api`, `/socket.io`, and each SPA's assets carefully, and the SPA builds would need relative URLs. The subdomain approach is simpler to reason about and matches the Day 5 frontend build-time URL configuration."

#### Q3. Why manual promotion instead of deploying automatically on every push?

**Sample answer:** "Tests and image builds are automated, but releasing to a cloud VM is a privileged, stateful operation. A manual `workflow_dispatch` with an explicit tag lets staging soak first, supports GitHub Environment required reviewers, and makes rollback a matter of re-running with the previous tag. It also avoids accidental production deploys from ordinary main pushes. The cost is a manual step; for higher release frequency I'd add a staging deploy on main plus a gated production promotion after smoke tests pass."

#### Q4. How are secrets kept out of the repository, images, and logs?

**Sample answer:** "The server `.env.production` is created on the VM, chmod 600, gitignored, and never copied by CI. GitHub Environment secrets hold SSH and GHCR credentials. The GHCR token is passed on stdin, read into a variable by `deploy.sh`, never appears in remote command arguments, and is written only to an isolated temporary Docker config directory that a trap deletes on exit. SSH validates host keys and validates the deploy path and tag before interpolation. Images only receive public build-time `VITE_*` values. The backup script uses the Mongo container's environment rather than host CLI arguments. Remaining caveat: the admin seed password is in the server env file; in a stricter setup I'd use an interactive one-time bootstrap and rotate it."

#### Q5. How does the pipeline avoid reporting a broken deployment as successful?

**Sample answer:** "`deploy.sh` fails on any error and first waits for Compose healthchecks with `up --wait`. Then it polls the real public HTTPS endpoints because healthchecks inside containers cannot catch TLS/DNS/proxy/CORS faults. It asserts the API health JSON says `status=ok`, `db=connected`, and `redis=ready`, checks both apps' `/healthz`, checks deep SPA routes serve the app shell, and runs a CORS preflight from the customer origin. If any check fails, the workflow fails and the operator can roll back by redeploying the previous tag."

#### Q6. What happens if MongoDB or Redis is down at startup or during runtime?

**Sample answer:** "At startup, Compose waits for Mongo and Redis healthchecks; API won't start until both are healthy, and `REDIS_REQUIRED=true` makes missing Redis a startup failure rather than silently degrading. Caddy waits for API health. At runtime, `restart: unless-stopped` restarts crashed containers, and the API's `/api/v1/health` returns 503 when MongoDB is disconnected and shows Redis status. API and Redis use persistent volumes. For an extended outage, Docker logs and health status show the failing dependency; recovery is automatic if the dependency comes back, otherwise I'd restore from backup/snapshot. Single-VM bundled data services are a single point of failure; production HA would move them to managed services and run multiple API replicas."

#### Q7. How do CORS, cookies, and `TRUST_PROXY` fit together behind Caddy?

**Sample answer:** "The apps make credentialed API calls from `https://app.example.com` and `https://driver.example.com` to `https://api.example.com`; Express's CORS allowlist contains exactly those origins with credentials enabled. The refresh cookie is host-only on the API host, `Secure`, `HttpOnly`, and `SameSite=Lax`; because the sites share a registrable domain, Lax still applies on same-site fetches. Caddy terminates TLS and forwards to `api:4000`, so Express must trust the proxy to read the client IP from `X-Forwarded-For`; without `TRUST_PROXY=true` the rate limiter would treat every client as Caddy's container IP. Since only Caddy can reach the API port, trusting the proxy is safe here."

#### Q8. How would you roll back, and what are the database implications?

**Sample answer:** "Re-run the Deploy workflow with the previous immutable image tag. Images are pulled by tag and containers recreated; volumes and Caddy certificates remain. There are currently no destructive schema migrations, so rollback is mostly image rollback. With future migrations I'd use backward-compatible expand/contract changes, take a backup before migrations, and separate deploy from migration steps so an old image can still run against the newer schema during rollback. On one VM, rollback has a brief restart interruption; blue-green or rolling replicas would reduce that."

#### Q9. Why did you use `deploy.sh` + SSH instead of a cloud provider's container service or Kubernetes?

**Sample answer:** "The goal was a provider-agnostic, interview-friendly deployment that works on any small Ubuntu VM without vendor lock-in or a control-plane bill. Compose + Caddy + GHCR is enough for a portfolio project and demonstrates TLS, secrets, healthchecks, smoke tests, backups, and release promotion. The trade-off is single-host operations and manual VM management. At larger scale I'd move to managed MongoDB/Redis, container orchestration or a PaaS, external load balancer/CDN, blue-green deploys, centralized logging/metrics, and infrastructure as code."

#### Q10. What was the subtle bug/requirement in this deployment setup that is easy to miss?

**Sample answer:** "A few: Mongo passwords must be URL-safe because they are interpolated into `MONGO_URI`; GHCR image owner names must be lowercase even if the GitHub owner displays uppercase, so the publish workflow normalizes it; frontend `VITE_*` values are baked at build time, so repository variables must be set before publishing images; and `docker compose up --wait` only proves container health, so external HTTPS/CORS/SPA checks are still required. Also, Docker's published ports bypass UFW, which is why only Caddy publishes ports."

### 9. Trade-offs and "why I chose X over Y" (Day 6)

| Decision | Chose | Alternative | Why | What I give up |
|---|---|---|---|---|
| Edge proxy/TLS | Caddy with automatic ACME | Nginx + Certbot/custom config | Minimal config, automatic issuance/renewal, WebSocket proxying built in | Less granular ops control than hand-tuned Nginx; Caddy config familiarity |
| Target shape | Single VM with Docker Compose | Kubernetes / managed container service | Provider-agnostic, low cost, demonstrates ops fundamentals | Single point of failure; manual host maintenance; no built-in zero-downtime rollout |
| Stateful services | Bundled authenticated Mongo/Redis with volumes | Managed Atlas / Redis Cloud from day one | Full self-contained stack; no external accounts/credentials | Backup/HA/PITR are operator responsibilities; scaling limited to one host |
| Image delivery | GHCR immutable images + pull on server | Build images on the VM during deploy | Reproducible artifacts built by CI; no build toolchain on server; fast/clean rollouts | Requires registry auth and credential management on server |
| Promotion | Manual `workflow_dispatch` by tag + GitHub Environments | Auto-deploy on push/tag | Release control, required reviewer gate, trivial rollback by tag | Extra manual step; slower release cadence |
| Secret transport | Server-owned `.env.production` + env-scoped GHCR/SSH secrets | Store full `.env.production` in GitHub secrets | Runtime secrets stay on host; GitHub only holds deploy creds | Server file must be provisioned/backed up securely; admin seed secret retained on disk |
| GHCR token handling | stdin + temporary `DOCKER_CONFIG` directory removed by trap | Environment variable/arg or persistent `docker login` | Not visible in remote process args; credentials do not persist or overwrite existing logins | Slightly more scripting complexity |
| Health verification | Docker healthchecks + external HTTPS smoke tests | Compose `up --wait` only | Catches TLS, proxy, DNS, SPA, and CORS failures | Deploy takes longer; smoke checks are shallow (no full E2E flow) |
| Backup approach | `mongodump` script + volume snapshots | Only provider volume snapshots | Logical, portable DB dump; easy to copy off-host; retention control | No built-in PITR; Redis/Caddy rely on volume snapshots; restore manual |
| Domains | Three subdomains | One domain with path routing | Simple per-app origins; host-only API cookie; straightforward Caddy blocks | Two extra DNS names/certs; cross-origin CORS needed |

### 10. Scaling and failure scenarios (Day 6)

- **DNS not pointing to VM / firewall blocks 80 or 443:** Caddy cannot complete ACME; deploy smoke checks retry and fail. Fix DNS A/AAAA records and cloud firewall (including 443/udp if HTTP/3 desired). Use Let's Encrypt staging CA in Caddyfile if testing frequently to avoid rate limits.
- **GHCR pull fails:** Check `GHCR_OWNER` is lowercase and matches the package owner, `IMAGE_TAG` exists, and `GHCR_PULL_TOKEN` has `read:packages` (or packages are public). `deploy.sh` fails before touching running containers; existing stack stays up.
- **Missing/invalid `.env.production`:** Compose required variables fail fast (`:?`) or `deploy.sh` reports the missing file/domain. On first boot Mongo init credentials only apply to a fresh volume; changing credentials later requires rotating the Mongo user too.
- **Mongo unavailable:** API health returns 503, deploy `--wait` fails, Caddy serves errors only for API requests. Mongo healthcheck/restart and volume state diagnose; restore archive with `mongorestore` if corrupt.
- **Redis unavailable:** With `REDIS_REQUIRED=true`, API startup fails or health degrades depending on failure timing; Socket.IO adapter/rate limits/cache need Redis. Fix Redis auth/health; `redis_data` AOF replays on restart.
- **Certificate renewal failure:** Caddy logs the ACME error; port 80/443 or DNS challenge issue is usually the cause. `caddy_data` volume must persist the account/certs; check disk space.
- **Server disk fills:** Logs are rotated (3 × 10 MB/service), but Mongo/Redis data, Caddy data, Docker images, and backups grow. Prune old images and ship backups offsite; monitor disk and DB growth.
- **Partial rollout failure:** `up -d` may have recreated some services before smoke checks fail. Roll back by deploying the previous tag; keep backups before risky changes. Single-VM compose is not atomic/zero-downtime.
- **SSH/known-hosts failure:** Rotated host key or wrong `DEPLOY_KNOWN_HOSTS` causes host verification failure by design. Recompute verified host keys and update secrets; rotate dedicated deploy keys regularly.
- **Secrets exposure:** If `.env.production` or the deploy key leaks, rotate JWT secret (invalidates sessions), Mongo/Redis passwords, admin password, SSH keys, and GHCR PAT. Prefer environment-scoped fine-grained secrets and least privilege.
- **Lost VM:** Named volumes are lost with the host unless snapshotted; recreate via `vm-setup.sh`, restore `.env.production`, restore Mongo dump, restore/snapshot Redis, DNS still points to new IP after update, and Caddy obtains new certificates.
- **Configuration drift / wrong frontend API URL:** Images bake `VITE_API_URL` at build time; if repository variables change, images must be republished. Production build with `localhost` fallbacks would make the browser call the user's own machine. CORS origins must include the exact app origins.
- **Public OSM tiles / third-party dependencies:** Web containers still depend on browser access to Leaflet/OSM tiles; enterprise deployment should consider a commercial/self-hosted tile provider.
- **Multi-instance future scaling:** Replace bundled Mongo/Redis with managed HA services, run multiple API replicas joined by the Socket.IO Redis adapter, let a load balancer/CDN terminate TLS or route to Caddy, use shared session/cache semantics, and make deploys rolling/blue-green with health-gated traffic shifts.
- **Supply-chain hardening:** Workflows currently use version tags for actions; pin actions by SHA, generate SBOMs, scan images (Trivy/Grype), sign images (cosign), and protect `main`/environment secrets with branch and reviewer policies.

### 11. Day 6 checklist

- [x] Production Compose file with GHCR images, authenticated MongoDB + Redis, volumes, healthchecks, log rotation, restart policies, only Caddy published
- [x] Caddyfile with three TLS subdomains, automatic HTTPS/ACME email, WebSocket proxying, security headers, stdout access logs
- [x] `.env.production.example` and gitignore rules keeping the real env file private; CI validates example config
- [x] VM bootstrap script for Ubuntu/Debian (Docker official repo + Compose plugin + UFW + deploy directory/user)
- [x] Server deploy script: tag/option/domain validation, safe env parsing, stdin GHCR login with temporary `DOCKER_CONFIG` cleanup, pull, `up --wait`, retrying HTTPS smoke checks (API/db/redis, web health, SPA deep links, CORS)
- [x] Manual-promotion GitHub Actions deploy workflow with environment-scoped SSH secrets, verified known_hosts, validated paths/tags, stdin GHCR token, SSH key cleanup
- [x] MongoDB backup script with archive validation, atomic rename, mode 600, retention pruning; tested against the local production-style stack
- [x] CD workflow normalizes GHCR owner to lowercase for valid image references
- [x] CI validates production Compose config, Caddyfile, and deployment shell syntax
- [x] Operator runbook (`deploy/README.md`) and complete Day 6 documentation
- [x] Local verification: `docker compose config --quiet`, `caddy validate`, `bash -n` all scripts, production-style stack smoke test (all healthchecks, API `status=ok/db=connected/redis=ready`, security headers, CORS preflight, SPA fallback, Socket.IO handshake, `seed:admin`, backup archive), temp test resources removed
- [ ] Actual cloud rollout on a real VM with real DNS, Let's Encrypt issuance, GHCR hosted images, and GitHub Environment secrets — requires operator-provided infrastructure/credentials and is documented step-by-step in `deploy/README.md`

**Day 6 deployment artifacts are complete and locally verified.** The live cloud rollout is the remaining operator step because this workspace has no cloud target, domain, or deployment credentials.

---

## Phase 0 — Monorepo Restructure, Provider Framework, Branding, and Driver Simulator

> Working name: **BhejoDost** (configurable in one place per side). This phase did not change any customer/driver business rules from Days 1–6; it restructured the repository for the phased Porter-style build and added the foundations every later phase depends on.

### 1. What was built

**Repository restructure**

- Moved the API into `backend/` with `git mv` so history is preserved: `src/`, `tests/`, `scripts/`, `package.json`, `package-lock.json`, `jest.config.js`, `Dockerfile`, `.env.example`, `.dockerignore`; local ignored `.env` and `node_modules/` were moved to `backend/` too. No shared root `node_modules`.
- Kept `frontend/` and `deploy/` directories; moved the root `INTERVIEW_GUIDE.md` into `docs/INTERVIEW_GUIDE.md` and added `docs/README.md` (project README/quick start) and `docs/PROVIDERS.md` (provider/env/credential table).
- Added a thin root `package.json` with convenience scripts only (`npm --prefix backend ...` / `npm --prefix frontend ...`). Root aliases (`dev`, `start`, `test`, `test:watch`) preserve familiar commands while `dev:backend`, `test:backend`, `check:providers`, `simulate:drivers`, `dev:customer`, `dev:driver`, `build:frontend`, `test:frontend` are explicit.
- Backend `.env` loading in `backend/src/config/env.js` now resolves `backend/.env` relative to the file, so starting from the repo root or `backend/` behaves identically; existing process env variables still win (tests, Docker, CI).
- Fixed the backend Dockerfile runtime image tag (`node:24-alpine`; the previous `node:24-alpine-slim` tag does not exist) and copied `package.json` into the runtime stage so `npm run check:providers` and `npm run seed:admin` work inside the container while keeping the multi-stage build and non-root `node` user. Compose build contexts now point to `./backend`; CI/CD use `context: ./backend` and `cache-dependency-path: backend/package-lock.json`.

**Provider framework** (`backend/src/providers/**`, `backend/src/services/externalHttp.service.js`)

- `definitions.js` is a side-effect-free catalog of seven provider domains: `payment`, `sms`, `routing`, `geocoder`, `email`, `storage`, `push`. Each choice records `mode` (`mock`, `local`, or `live`), label, description, required env vars, and docs URL.
- `index.js` builds the active provider set from env, injects provider adapters (`getProvider(domain)` / `getProviders()`), exposes summaries, logs active providers at startup (`logActiveProviders()`), and runs `checkProviders()` with per-provider timeout handling.
- Mock/local adapters return immediately with no network call. Real adapters perform harmless live pings: Razorpay API read, Twilio account read, MSG91 balance read, OSRM demo route request, Nominatim search with custom `User-Agent` and max 1 req/sec spacing, SMTP TCP connect, S3-compatible SigV4 `HEAD` bucket, and local VAPID key-pair validation (no external account).
- `env.js` generates provider selector fields from the catalog, validates enums with Zod, and uses `superRefine` + `findMissingProviderCredentials()` to fail fast **only** when a real provider is selected without its required variables. The error names the exact missing variable and selector, e.g. `RAZORPAY_KEY_ID is required when PAYMENT_PROVIDER=razorpay`. Default mock/local providers never require credentials.
- `backend/scripts/checkProviders.js` (`npm run check:providers`) prints active selections with `mock`/`local`/`live` mode, performs live pings, exits `1` on missing credentials or failed ping.
- `backend/src/services/externalHttp.service.js` is the single wrapper for every external HTTP call: `AbortController` timeouts, bounded retries with exponential backoff on network/429/5xx (with `Retry-After` support), per-host minimum-interval rate limiting, optional in-memory TTL caching, and an optional fallback callback. `ExternalServiceError` gives providers consistent errors.
- Provider env variables (`PAYMENT_PROVIDER`, `SMS_PROVIDER`, `ROUTING_PROVIDER`, `GEOCODER_PROVIDER`, `EMAIL_PROVIDER`, `STORAGE_PROVIDER`, `PUSH_PROVIDER`, all base-URL/credential fields, plus `APP_NAME`) were added to `backend/src/config/env.js`, `backend/.env.example`, root `docker-compose.yml`, `deploy/docker-compose.prod.yml`, and `deploy/.env.production.example`.

**Branding**

- Backend: `APP_NAME` (default `BhejoDost`) is validated in `env.js` and exposed through `backend/src/config/branding.js` (`branding.appName`, `branding.adminDefaultName`). Startup logs and `seedAdmin` defaults use it instead of hard-coded product names. JWT defaults moved to neutral `bhejodost-api` / `bhejodost-clients`.
- Frontend: `VITE_APP_NAME` (fallback `BhejoDost` in `frontend/src/shared/branding.js`) is injected into UI copy via `frontend/src/shared/config.js`; `frontend/src/shared/theme.js` is the single theme file for logo mark (`logoText`) and colors (applied as CSS custom properties by `applyTheme()` in both app entry points). `frontend/vite.branding.js` replaces `%APP_NAME%` in both `index.html` files at dev/build time, so titles/meta descriptions have no hard-coded brand. No hard-coded `LT`/BhejoDost strings remain in UI components. `frontend/.env.example`, `frontend/Dockerfile` (build arg/ENV), root Compose, CI, and CD include `VITE_APP_NAME`; deploy README documents the GitHub variable.
- Technical identifiers such as persisted DB names (`bhejodost`), MongoDB/Redis data volume/network names, GHCR image/repository names, refresh cookie name, order-number prefix `LT`, and Redis key namespace are intentionally left stable for Day 1–6 compatibility; the display/product name is configurable through the branding sources above.

**Driver simulator** (`backend/scripts/simulateDrivers.js`, `npm run simulate:drivers`)

- Uses the public API only: registers/logs in demo drivers (`driver1@bhejodost.dev`, `driver2@bhejodost.dev` / `Driver@12345` by default, overridable), marks them online (Phase 2 wires the real availability endpoint; Phase 0 logs the online state), optionally logs in as admin and assigns pending orders round-robin (`--auto-assign`), then polls driver orders and posts location updates along assigned routes.
- Pure geo helpers live in `backend/src/utils/geo.js` (`haversineMeters`, `bearingDegrees`, `interpolateCoordinates`, `advanceAlongRoute`) and are unit-tested. The simulator still uses straight-line interpolation; Phase 1 kept it unchanged and uses routing providers only for server-side fare calculation. Supports `--once`, `--ticks=N`, `--interval-ms=N`, `--speed-kph=N`, `--auto-assign`, `--help`, and `SIMULATE_*` env overrides.
- `docs/README.md` documents Chrome DevTools → **More tools → Sensors → Location** for faking browser GPS in the driver app when a real phone is not available.

**Tests and validation**

- Added `backend/tests/providers.test.js` (8 tests): branding source, default mock/local catalog, provider pings, missing-credential detection for real selections, clear error from `buildProviders`, `check:providers` CLI fail-fast naming `RAZORPAY_KEY_ID`, CLI success output, and simulator geo helpers. Existing 8 suites/50 tests remain unchanged and passing.
- Added `frontend/src/shared/theme.test.js` (4 tests): `BhejoDost` fallback, logo mark/palette, CSS variable application, and Vite `%APP_NAME%` HTML injection. Existing 2 files/9 tests remain passing.
- Updated `tests/setupEnv.js` to pin `APP_NAME=BhejoDost` and all provider selectors to mock/local so tests never make network calls or depend on a developer's real provider choices.

### 2. Project structure (Phase 0 changes)

```text
Delivery/
├── backend/
│   ├── src/
│   │   ├── config/
│   │   │   ├── env.js             # + APP_NAME, provider schema, fail-fast credentials
│   │   │   └── branding.js        # NEW backend branding source
│   │   ├── providers/             # NEW catalog, registry, mock/local/live adapters
│   │   │   ├── definitions.js
│   │   │   ├── index.js
│   │   │   └── adapters/{payment,sms,routing,geocoder,email,storage,push}.providers.js
│   │   ├── services/externalHttp.service.js  # NEW timeout/retry/cache/rate-limit/fallback
│   │   └── utils/geo.js           # NEW haversine/interpolation helpers
│   ├── scripts/
│   │   ├── checkProviders.js      # NEW npm run check:providers
│   │   └── simulateDrivers.js     # NEW npm run simulate:drivers
│   ├── tests/providers.test.js    # NEW 8 tests
│   ├── Dockerfile                 # Moved; fixed node:24-alpine runtime tag
│   ├── .env.example               # Moved; + branding/provider/Vite build vars
│   └── package.json               # Moved; + check:providers, simulate:drivers
├── frontend/
│   ├── src/shared/{branding,theme}.js (+ theme.test.js)
│   ├── vite.branding.js           # NEW %APP_NAME% HTML injection plugin
│   ├── customer|driver/index.html # %APP_NAME% placeholders
│   ├── src/shared/components/{AuthPage,Layout}.jsx  # theme/name driven
│   ├── .env.example               # + VITE_APP_NAME
│   └── Dockerfile                 # + VITE_APP_NAME build arg
├── deploy/
│   ├── docker-compose.prod.yml    # + APP_NAME/provider env passthrough
│   ├── .env.production.example    # + APP_NAME/provider defaults & comments
│   └── README.md                  # updated paths + VITE_APP_NAME/provider notes
├── docs/
│   ├── README.md                  # NEW project README / quick start
│   ├── PROVIDERS.md               # NEW provider table + check:providers
│   └── INTERVIEW_GUIDE.md         # moved from root; + this Phase 0 section
├── .github/workflows/             # backend working-directory/cache/context updates
├── docker-compose.yml             # context ./backend + provider/branding env vars
└── package.json                   # NEW thin root convenience scripts
```

### 3. How to run and test Phase 0

```powershell
# From D:\Delivery
npm --prefix backend install
npm --prefix frontend install
Copy-Item backend/.env.example backend/.env

npm run check:providers          # active providers + harmless live pings
npm run test:backend             # Jest (needs local MongoDB)
npm run test:frontend            # Vitest
npm run build:frontend           # dist/customer + dist/driver
npm run seed:admin               # idempotent first admin
npm run simulate:drivers -- --help

# Compose validation and local stack
docker compose config --quiet
docker compose --env-file backend/.env up -d --build
docker compose --env-file backend/.env ps
docker compose --env-file deploy/.env.production.example -f deploy/docker-compose.prod.yml config --quiet
```

Actual Phase 0 verification in this workspace:

- Backend: `npm run test:backend` → **Test Suites: 9 passed, 9 total; Tests: 58 passed, 58 total** (original 8/50 intact + new 1/8).
- Frontend: `npm run test:frontend` → **Test Files 3 passed (3); Tests 13 passed (13)** (original 2/9 intact + new 1/4).
- Providers: `npm run check:providers` → active `payment=mock`, `sms=mock`, `routing=haversine`, `geocoder=local`, `email=mock`, `storage=local`, `push=mock`; **7/7 passed (0 live, 7 mock/local)**.
- Builds: both Vite production builds completed, with `BhejoDost · Customer` / `BhejoDost · Driver` titles in `dist/*/index.html`; backend/frontend Docker images built, root Compose config and production Compose config with example env both validate, and the dev Compose stack reached healthy status.
- Live Compose smoke: seeded `admin@bhejodost.dev`, ran `check:providers` inside the API container (7/7 passed), created a customer + order through `http://localhost:4000/api/v1`, ran `simulate:drivers --once --auto-assign` (registered `driver1@bhejodost.dev` / `driver2@bhejodost.dev`, assigned the order to driver1, sent one pickup location ping), and verified `status=assigned` plus latest location/history through the admin API.
- Optional live Redis verification: `npm run verify:redis` passed all 12 checks with two API instances and a temporary Redis 7.4 container (cross-instance socket broadcast, shared cache invalidation, shared rate limit).
- Missing-credential fail-fast verified by test: `PAYMENT_PROVIDER=razorpay` with blank keys exits `1` and reports `RAZORPAY_KEY_ID is required when PAYMENT_PROVIDER=razorpay`.

### 4. Provider and branding architecture

```mermaid
flowchart TD
  subgraph Clients["Clients"]
    Customer["Customer SPA<br/>VITE_APP_NAME + theme.js"]
    Driver["Driver SPA<br/>VITE_APP_NAME + theme.js"]
    Simulator["simulate:drivers<br/>demo driver REST client"]
  end

  subgraph API["backend/src (Express API)"]
    Env["env.js<br/>Zod env schema"]
    Branding["branding.js<br/>APP_NAME"]
    Registry["Provider registry<br/>getProvider(domain)"]
    HTTP["externalHttp.service.js<br/>timeout · retry/backoff · cache · rate limit · fallback"]
    Services["Domain services<br/>(future phases call selected providers)"]
  end

  Catalog["providers/definitions.js<br/>7 domains · mock/local/live · requiredEnv"]

  subgraph LocalDefault["Default providers (no credentials)"]
    Mock["mock adapters<br/>payment/sms/email/push"]
    Local["local adapters<br/>haversine/geocoder/storage"]
  end

  subgraph LiveProviders["Live providers (opt-in, fail fast)"]
    Razorpay["Razorpay"]
    Twilio["Twilio / MSG91"]
    OSRM["OSRM / Nominatim"]
    SMTP["SMTP / S3 / WebPush"]
  end

  Customer --> Services
  Driver --> Services
  Simulator -->|REST auth/orders/location| Services
  Env --> Registry
  Catalog --> Env
  Catalog --> Registry
  Branding --> Env
  Registry --> Mock
  Registry --> Local
  Registry --> HTTP
  HTTP --> Razorpay
  HTTP --> Twilio
  HTTP --> OSRM
  HTTP --> SMTP
  Services --> Branding
```

### 5. Concepts explained simply, then in depth

#### 5.1 Monorepo boundaries and the thin root package

**Simply:** The repo root is now a map, not a dependency folder. `backend/` owns the API, `frontend/` owns both web apps, `deploy/` owns cloud files, and `docs/` owns documentation. Root `npm run ...` shortcuts just forward to the right folder.

**In depth:** Each package has its own `package.json` and lockfile, so `npm ci` inside `backend/Dockerfile` and in CI only sees backend dependencies; the API image is smaller and reproducible. The root package has no `dependencies`/`devDependencies` and no `node_modules`, which prevents accidental undeclared imports from working locally (a classic monorepo trap). `git mv` preserved file history for moved tracked files. Backend `.env` resolution by file URL rather than `process.cwd()` avoids a subtle bug where starting the API from the repo root would silently load no env file. Compose uses explicit service `environment` entries plus `--env-file backend/.env` for interpolation; `backend/.env` is still the single local secret file.

#### 5.2 Provider framework and dependency inversion

**Simply:** Business code asks "give me the payment provider" instead of writing `if (provider === 'razorpay')` everywhere. The env selects one adapter, and every adapter implements the same interface, so mock and real implementations share the service code path.

**In depth:** `definitions.js` is a pure metadata catalog (no env import) used by both the Zod schema and registry, avoiding circular imports. The registry validates that every selected real provider has its required env variables, instantiates adapters, and returns frozen provider objects. Adapters receive the validated config object instead of reading `process.env` directly, making them easy to unit test with custom configs. The interface starts with `ping()` and expands with domain methods in later phases; services depend on `getProvider(domain)`, never on concrete SDKs. Mock providers exist for every external dependency so local demo and tests exercise the same verification/state/idempotency paths without network calls. Real providers are a one-env-var switch per integration.

#### 5.3 Fail-fast configuration without breaking zero-credential startup

**Simply:** Default mock/local providers work immediately with no keys. Only if you explicitly choose a real provider without its keys does the API refuse to start, telling you the exact missing variable.

**In depth:** The Zod schema uses `superRefine` over the parsed env after provider selectors are validated. `findMissingProviderCredentials()` returns structured entries `{ domain, envVar, selected, missingEnvVar }`; each becomes a Zod issue whose message names both the variable and the selector. Because validation runs before `connectDb`/listen, a misconfigured deployment fails in milliseconds rather than halfway through a payment or OTP. Lists of required credentials live in one catalog entry, so docs, env validation, and `check:providers` stay in sync. The `check:providers` CLI catches configuration errors from dynamic import and exits non-zero with the same clear message.

#### 5.4 Resilient external HTTP wrapper

**Simply:** Every internet call has a stopwatch (timeout), a few polite retries (with increasing waits), an optional cache, a queue to respect per-host rate limits, and a fallback plan if the provider is down.

**In depth:** `externalHttp.service.js` wraps `fetch` with `AbortController` timeouts. Network errors, `429`, and `5xx` retry with exponential backoff (and `Retry-After` capped at 10s); other `4xx` are not retried because retrying an auth/schema error just wastes quota and can lock accounts. A per-host promise chain enforces a minimum start-to-start interval, so Nominatim's 1 request/second policy is enforced even with concurrent callers. Successful responses can be cached by key with TTL. A fallback callback turns provider failure into a degraded result (for example local fare estimate) instead of a 500. Provider pings pass short timeouts/retries so `check:providers` stays fast.

#### 5.5 Branding as configuration, not copy edits

**Simply:** Change one variable on each side (`APP_NAME`, `VITE_APP_NAME`) and the app name/logo mark/colors update; no component, email, notification, or `index.html` contains a hard-coded product name.

**In depth:** Backend env schema default holds `BhejoDost`; `branding.js` exposes a frozen object consumed by logs, seed defaults, and future email/notification templates. Frontend has `branding.js` for pure default/trim logic shared by Vite config and browser config, `config.js` for `import.meta.env`, and `theme.js` for the logo mark and complete color palette. `main.jsx` calls `applyTheme()` once before React renders, setting CSS custom properties; CSS references variables instead of repeating brand hex values. Vite's `transformIndexHtml` plugin injects the configured app name into `%APP_NAME%` placeholders in both `index.html` files at dev/build time. `VITE_*` values are public build-time inputs, not secrets; production build args are passed through Compose, CI, and CD.

#### 5.6 Driver simulator and browser GPS faking

**Simply:** Demo drivers are real API users. The simulator logs them in and posts location updates so customers see movement without a phone. For the real UI, Chrome DevTools Sensors lets you type coordinates as fake GPS.

**In depth:** The simulator reuses the same REST endpoints as the browser driver app (`/auth/register`, `/auth/login`, `/orders`, `/orders/:id/location`), so ownership checks, validation, rate limits, and Socket.IO broadcasts all run unchanged. It maintains per-order distance progress, advances along pickup→dropoff using haversine distance, and sends heading/speed/accuracy that look like a real GPS device. It starts at pickup while `assigned`, then moves after the driver marks `picked_up`/`in_transit`; Phase 2 replaces logged "online" with the real availability endpoint/events. Phase 1 uses routing providers for server-side fare estimates, while geometry-based simulator movement remains a future enhancement. Chrome DevTools → Sensors → Location overrides `navigator.geolocation` in the page, which exercises the actual driver browser code (`useLocationSharing`).

### 6. How to test Phase 0 (checklist)

- [x] Backend tests: `npm run test:backend` → 9 suites / 58 tests (original 8/50 untouched + new 8 tests).
- [x] Frontend tests: `npm run test:frontend` → 3 files / 13 tests (original 2/9 untouched + new 4 tests).
- [x] Provider check: `npm run check:providers` → all 7 default mock/local providers PASS, no network calls.
- [x] Fail-fast check: `PAYMENT_PROVIDER=razorpay` without keys fails naming `RAZORPAY_KEY_ID`.
- [x] Frontend builds: `npm run build:frontend` creates both apps with `BhejoDost` in titles.
- [x] `docker compose config --quiet` passes for local Compose; production Compose validates with `deploy/.env.production.example`.
- [x] Dev Compose build/up with health checks, admin seed, provider check inside API container, and live simulator smoke flow.
- [x] `docs/PROVIDERS.md`, `docs/README.md`, updated `deploy/README.md`, and this Phase 0 section are committed with the rest of Phase 0.

### 7. Interview questions and sample answers (Phase 0)

**Q1. Why split the repo into `backend/`, `frontend/`, `deploy/`, and `docs/`, and why not use npm workspaces?**

**Sample answer:** "The API, the two web apps, and deployment artifacts have different dependency graphs and build lifecycles. Giving `backend/` and `frontend/` their own lockfiles keeps Docker builds small and reproducible, and putting `deploy/` and `docs/` at the top level makes operations and documentation easy to find. The root `package.json` is deliberately only a shortcut layer with no dependencies, so there is no shared root `node_modules` hiding missing imports. npm workspaces would reduce duplicated install commands, but would add hoisting behavior and root-level tooling that this project does not need yet; independent packages are simpler to reason about and containerize."

**Q2. Explain the provider framework. How do you avoid scattering `if (provider === 'razorpay')` checks?**

**Sample answer:** "Every external dependency has a domain, a catalog entry with selectable implementations, and an adapter implementing a common contract. The env selects one adapter per domain; the registry validates credentials, builds the provider objects once, logs the active selection at startup, and business services ask `getProvider('payment')` instead of reading env directly. Mock, local, and live implementations plug into the same interface, so the calling service code path is identical. Adding a provider means adding a catalog entry and adapter, not touching controllers."

**Q3. How do you make zero-credential local development work while still failing fast in production?**

**Sample answer:** "Defaults are mock or local providers that require no variables, so the Zod schema validates successfully with a blank `.env`. The missing-credential check runs only for choices whose catalog mode is `live`; each live choice lists its required env vars. If someone sets `PAYMENT_PROVIDER=razorpay` without `RAZORPAY_KEY_ID`, a `superRefine` issue fails env parsing before the server connects to Mongo or listens, and the message names the exact missing variable and selector. `check:providers` runs the same validation and also performs a harmless live ping for selected real providers."

**Q4. How does `check:providers` prove a real provider is configured without doing anything harmful?**

**Sample answer:** "Each live adapter implements a read-only or connectivity ping: Razorpay and Twilio read a small account/payment resource, MSG91 reads its balance endpoint, OSRM requests a tiny demo route, Nominatim runs a one-result search with a custom User-Agent and 1 req/sec spacing, SMTP opens and closes a TCP connection, S3 signs and sends a `HEAD` bucket request, and Web Push validates the VAPID key pair locally because it needs no remote account. Timeouts are short, retries are bounded, and mock/local providers return immediately without network calls. Any failure is reported per provider and the script exits non-zero."

**Q5. Why have a separate `externalHttp.service.js` instead of calling `fetch` inside each provider?**

**Sample answer:** "Cross-cutting reliability policies should be enforced once. The wrapper applies AbortController timeouts, bounded exponential-backoff retries only for transient failures, optional caching, per-host rate limiting, and an optional fallback callback. That matters for third-party integrations: Nominatim has a strict usage policy, payment providers can rate-limit or return transient 5xx, and routing outages should degrade to a local estimate rather than failing the whole request. Centralizing it also makes behavior testable and auditable."

**Q6. How is the product name truly centralized on both sides?**

**Sample answer:** "Backend env validation defines `APP_NAME` with the working default `BhejoDost`; `branding.js` exposes it, and logs/seed defaults/notifications use that object. Frontend reads `VITE_APP_NAME` through a pure `resolveAppName` helper; `theme.js` derives the logo mark and owns the color palette, and a Vite plugin injects the name into `index.html` placeholders at build/dev time. Components import config/theme values instead of typing a name. Docker build args, Compose, CI, CD, and env templates pass `VITE_APP_NAME`. A few technical identifiers such as the Mongo database name, GHCR image names, cookie name, order-number prefix, and Redis key namespace are intentionally stable infrastructure identifiers, not user-facing brand copy."

**Q7. How does the driver simulator work, and why is it valuable?**

**Sample answer:** "It logs in demo driver accounts through the public API and posts the same REST location updates the browser sends, advancing each active order from pickup to dropoff with plausible heading/speed. It can optionally use admin credentials to assign pending orders round-robin. This makes demos, integration testing, and load tests possible without phones, while exercising real auth, ownership, validation, rate limits, and Socket.IO fan-out. For the browser UI, Chrome DevTools Sensors location override exercises the real frontend geolocation code. The current straight-line interpolation is isolated in `utils/geo.js`; Phase 1 uses the routing provider for server-side fare calculation and leaves geometry-based simulator movement as a later enhancement."

**Q8. What could go wrong after moving the backend into `backend/`, and how did you protect against it?**

**Sample answer:** "Path assumptions are the main risk: env file loading, test discovery, Docker build context, lockfile cache paths, CI working directories, Compose build contexts, and docs commands. I fixed env loading with a path derived from `import.meta.url`, moved the Jest config and tests together, set Compose and workflow contexts to `backend/`, and updated `cache-dependency-path`. The backend Dockerfile also had an invalid `node:24-alpine-slim` tag from an earlier edit; I verified with `docker manifest inspect` and fixed it to `node:24-alpine`. Preserving original test expectations and adding new tests around the restructure/provider/branding caught regressions."

### 8. Trade-offs and "why I chose X over Y" (Phase 0)

| Decision | Chose | Alternative | Why | What I give up |
|---|---|---|---|---|
| Repo tooling | Independent `backend`/`frontend` packages + thin root scripts | npm workspaces / Turborepo | No root `node_modules`, simple Docker contexts, fewer tools | A couple more install commands; root scripts only forward |
| Env loading | `backend/.env` resolved relative to `env.js` URL | `dotenv.config()` with cwd default | Same behavior from repo root or backend; real env still wins | Slightly less obvious path resolution for newcomers |
| Provider plumbing | Catalog + registry + adapter factories | Direct SDK calls behind switches | One interface for mock/local/live; validate/ping/log in one place | More small files; domain methods arrive as later phases need them |
| Fail-fast validation | Zod `superRefine` for live providers only | Require all credentials always | Zero-credential default demo; clear error only when user opts in | Catalog must accurately list required env per real choice |
| External HTTP | Shared wrapper with timeout/retry/rate/cache/fallback | `fetch` per service | Consistent policy compliance and outage behavior | Wrapper complexity; tests should clear cache/rate state |
| Branding model | Env name + one backend branding module + one frontend theme file + Vite HTML plugin | Search/replace product name | Rename without touching components/templates; works for any final name | Requires rebuild/redeploy of static frontend and passing build args |
| Stable technical IDs | Keep DB/image/cookie/order prefix/Redis namespace | Rename every `bhejodost` occurrence immediately | Avoid breaking persisted data, GHCR packages, tests, Day 1–6 docs | Old working name remains in technical identifiers until a deliberate rename |
| Simulator location | REST-only straight-line simulator in backend scripts | Socket.IO simulator + real maps routing | Simple, uses public API, works before Phase 2 availability endpoints | Less realistic geometry/availability until a future simulator geometry upgrade and Phase 2 availability endpoint |
| Local Compose env | Defaults work without `.env`; optional `--env-file backend/.env` | Require root `.env` symlink/copy | Clean single `backend/.env` file; fresh clone works immediately | Docs must show `--env-file` when backend env values should drive Compose |

### 9. Failure modes and operational notes (Phase 0)

- **Selecting a real provider without keys:** env parsing throws before DB connect/listen; message names the missing variable. Fix backend/.env or deployment `.env.production`; run `npm run check:providers`.
- **Invalid provider selector value:** Zod enum error lists valid values; verify the env var name in `backend/src/providers/definitions.js` / `docs/PROVIDERS.md`.
- **Live provider ping fails:** Could be network/DNS/firewall, wrong credentials/region, rate policy violation (Nominatim missing custom UA), or provider outage. `check:providers` exits 1 and shows the HTTP/error detail; the API can still use mock/local providers if switched back.
- **Live ping hangs:** Each ping timeout (`7–8s`) and registry timeout guard fail the provider cleanly; retries are short for checks so the script stays responsive.
- **Startup from wrong directory / missing backend/.env:** In local dev the schema error lists missing `MONGO_URI`/`JWT_ACCESS_SECRET`; copy `backend/.env.example` to `backend/.env` (never commit it) or start from repo root with root scripts. In Compose, env vars are injected explicitly.
- **Compose ignores backend/.env values:** Plain `docker compose up` uses Compose defaults; prefix commands with `--env-file backend/.env` when you want values from `backend/.env` to feed interpolation. Vite `VITE_*` values are baked at build time — rebuild web images after changing `VITE_APP_NAME` or URLs.
- **Frontend shows wrong/blank brand:** Verify `VITE_APP_NAME` is non-empty (fallback is `BhejoDost`) and rebuild/restart Vite; check `frontend/src/shared/theme.js` and `vite.branding.js` if colors/logo mark differ.
- **Simulator cannot log in existing driver:** It registers a new demo driver, and on `409` logs in with `SIMULATE_DRIVER_PASSWORD`/default. If an existing email uses a different password, override the email/password env vars or use fresh demo emails.
- **Simulator has no active deliveries:** It prints no active deliveries until orders are assigned. Use the admin UI/API or `--auto-assign` with `ADMIN_EMAIL`/`ADMIN_PASSWORD` (or `SIMULATE_ADMIN_*`); confirm API base URL with `SIMULATE_API_URL`.
- **Location update rejected:** Check order is in `assigned`/`picked_up`/`in_transit`, driver owns it, coordinates are valid, and rate limit (`LOCATION_RATE_LIMIT_MAX`) is not exceeded. Simulator only skips orders lacking pickup/dropoff coordinates.
- **Old technical identifiers remain:** `bhejodost` database/GHCR/network/cookie/order-prefix names are stable by design in Phase 0; renaming them later is a coordinated migration (DNS/images/data/volume) separate from display branding.

### 10. Phase 0 checklist

- [x] `/backend`, `/frontend`, `/deploy`, `/docs` structure with `git mv` history; no shared root `node_modules`.
- [x] Thin root `package.json` convenience scripts; backend/frontend packages own dependencies and lockfiles.
- [x] Provider catalog, registry, env selection/validation, startup logging, mock/local + live adapters, `check:providers`, `docs/PROVIDERS.md`.
- [x] Branding single sources: backend `APP_NAME`/`branding.js`, frontend `VITE_APP_NAME`/`theme.js`, `%APP_NAME%` HTML injection, no hard-coded UI brand strings.
- [x] Driver simulator `simulate:drivers` with demo drivers, optional auto-assign, route movement + geo helpers, and Chrome DevTools Sensors docs.
- [x] Env vars added to backend `.env.example`, local `docker-compose.yml`, `deploy/docker-compose.prod.yml`, `deploy/.env.production.example`, and Zod env schema.
- [x] Compose, CI/CD, deploy docs/scripts, and guide path references updated for the new structure.
- [x] Original tests preserved (8/50 backend, 2/9 frontend) plus new provider/branding tests (9/58 backend, 3/13 frontend).
- [x] Frontend builds, Compose config validation, Docker health/smoke, production validation, and Phase 0 git commit completed.

---

## Phase 1 — Vehicle Catalog, Server-Authoritative Pricing, Geocoding and Booking UI

> Working name: **BhejoDost**. This phase turns the booking form into a Porter-style quote → vehicle → order flow. The server owns every rupee: clients send coordinates, vehicle choice and weight, and the API returns and later redeems a single-use, expiring fare quote.

### 1. What was built

**Pricing catalog and pure fare calculator** (`backend/src/constants/pricingCatalog.js`, `backend/src/services/pricing.service.js`)

- Frozen, code-based INR catalog (`catalogVersion: phase1-2026-01`) with four vehicles:
  - `two_wheeler`: 20 kg, ₹30 base, 3 km included, ₹12/km, ₹1/min, ₹45 minimum, ₹5 platform fee.
  - `three_wheeler`: 500 kg, ₹90 base, 3 km included, ₹22/km, ₹1.50/min, ₹120 minimum, ₹10 platform fee.
  - `mini_truck`: 750 kg, ₹180 base, 5 km included, ₹28/km, ₹2/min, ₹250 minimum, ₹15 platform fee.
  - `pickup_truck`: 1,500 kg, ₹300 base, 5 km included, ₹38/km, ₹2.50/min, ₹420 minimum, ₹20 platform fee.
- `calculateFare()` is pure and synchronous: converts rupee rates to integer paise, charges distance only beyond included km, prorates per-minute rate by route seconds, applies the minimum-fare adjustment when needed, adds platform fee and 5% GST, and returns both amounts and rate snapshot fields.
- Weight is validated against the selected vehicle's capacity (`PARCEL_TOO_HEAVY` 400); unknown vehicles return `INVALID_SERVICE_TYPE` 400. The reusable `pricingSchema` and `routeSummarySchema` Mongoose sub-schemas freeze the rate/route snapshot into quotes and orders, so later catalog changes cannot rewrite historical fares.

**Quotes: model, lifecycle and atomic redemption** (`backend/src/models/quote.model.js`, `pricing.validator.js`, `pricing.routes.js`, `pricing.controller.js`, `pricing.service.js`)

- `Quote` stores `customer`, `serviceType`, pickup/dropoff coordinates (+ optional address), optional `parcelWeightKg`, `route` snapshot, `pricing` snapshot, `expiresAt`, `usedAt`, and the resulting `order`. Indexes: `{customer, createdAt}` and `{expiresAt}`.
- `POST /api/v1/pricing/quote` is authenticated and **customer-only** (`authorize(ROLES.CUSTOMER)`). Strict Zod input accepts pickup/dropoff coordinates, optional address, optional `serviceType` (defaults to two-wheeler) and optional `weightKg` from 0.01–1500. Any client amount field such as `total` or `pricing` is rejected with 400.
- Quotes expire after `QUOTE_TTL_SECONDS` (default 900 seconds) and are owned by the requesting customer. Redemption checks: exists (`QUOTE_NOT_FOUND` 404), owner (`QUOTE_ACCESS_DENIED` 403), not used/expired (`QUOTE_ALREADY_USED` / `QUOTE_EXPIRED` 409), and exact match on service type, weight (1 g tolerance) and pickup/dropoff coordinates (1e-5° tolerance) (`QUOTE_MISMATCH` 409).
- Claiming is atomic: `Quote.findOneAndUpdate({ _id, customer, usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } })`. Two concurrent order requests with the same quote cannot both win; loser gets `QUOTE_ALREADY_USED`. If order persistence fails before the order is created, `releaseQuoteClaim()` resets `usedAt` best-effort; after a successful order, `attachQuoteToOrder()` links `quote.order`.

**Order integration** (`backend/src/models/order.model.js`, `order.service.js`, `order.validator.js`)

- Orders now require pickup/dropoff coordinates, store `serviceType`, `route`, `pricing`, and optional `quote` reference, and expose a `{ serviceType, status, createdAt }` index for later dispatch filtering. Parcel weight max was raised to 1,500 kg to match pickup-truck capacity.
- `POST /api/v1/orders` accepts optional `serviceType` and optional `quoteId`, still with `.strict()` Zod validation so client `total`, `pricing`, `status`, `driver`, etc. are rejected. With `quoteId`, the order uses the quote's authoritative snapshot; without it, the server recomputes the route and fare from the catalog and routing provider. Existing order tests continue to pass unchanged because their payloads already included coordinates.

**Routing and geocoding providers** (`routing.providers.js`, `geocoder.providers.js`, `geocoderPlaces.js`, `geocoding.service.js`)

- Routing adapters gain `getRoute({from, to})` returning normalized `{ distanceMeters, durationSeconds, provider, mode, fallbackUsed }`. Local `haversine` multiplies straight-line distance by 1.3 for a road approximation and uses a 24 km/h average speed. Live `osrm` calls `/route/v1/driving/...` with `User-Agent`, 8 s timeout, 1 retry, 1 req/sec spacing, and 60 s route cache.
- Geocoding adapters gain `search(query, {limit})` and `reverse({lat,lng})` returning normalized `{ id, label, address, lat, lng, source }`. Local uses a bundled offline Bengaluru-focused dataset (`geocoderPlaces.js`) with scored search and nearest-place reverse lookup. Live `nominatim` requires `NOMINATIM_USER_AGENT`, sends `countrycodes=in`, enforces 1 req/sec, caches searches 5 minutes and reverse lookups 24 hours.
- `pricing.service.getRouteEstimate()` catches live routing failures and falls back to deterministic haversine, marking `fallbackUsed=true` and logging a warning; `geocoding.service` similarly falls back to the local place dataset for search/reverse failures. Authenticated endpoints: `GET /api/v1/geo/search?q=&limit=` and `GET /api/v1/geo/reverse?lat=&lng=`. Public `GET /api/v1/catalog/services` exposes the vehicle catalog and default selection.
- `QUOTE_TTL_SECONDS` was added to `backend/src/config/env.js` (int 30–3600, default 900), `backend/.env.example`, `docker-compose.yml`, `deploy/docker-compose.prod.yml`, `deploy/.env.production.example`, and `backend/tests/setupEnv.js`.

**Customer and driver UI**

- `frontend/src/shared/format.js` adds `formatCurrency` (Indian `en-IN` grouping and ₹ symbol), `formatDistance`, and `formatDuration`; `frontend/src/shared/pricing.js` adds weight normalization, service-fit/chooser helpers, and `buildQuotePayload` / `buildOrderPayload` that deliberately omit any fare/amount fields.
- New shared `PlaceSearch` component: 250 ms debounced autocomplete, loading/error/empty states, keyboard Escape/blur close, selection required to set coordinates, and optional "Use my location" that reverse-geocodes the device's actual GPS coordinates (falling back to coordinate text if reverse geocoding fails). New shared `FareBreakdown` component shows base fare, billable distance, time charge, minimum-fare adjustment when applied, platform fee, GST and total.
- Customer `NewOrderPage` was redesigned into a two-column booking screen: route section with pickup/dropoff autocomplete, live map preview, vehicle cards showing capacity/rates and disabling overweight choices, recipient/parcel/notes fields, and a sticky fare panel that automatically debounces quote requests, shows route distance/ETA/source/expiry, full fare breakdown, and server errors. Submitting sends only the quote id and order details; if the quote expired/mismatched while filling the form, the UI refreshes the estimate and shows the server error.
- Customer order detail shows vehicle, route distance/ETA, and a Fare summary card; `OrderCard` shows vehicle and formatted fare; driver order detail shows required vehicle and route summary. Styles were added for booking grid, vehicle cards, autocomplete suggestions and fare breakdown with responsive single-column fallbacks.

**Tests**

- New `backend/tests/pricing.test.js` (12 tests): public catalog shape/rates; integer-paise fare math including minimum fare, slab/time/GST for two-wheeler and mini-truck; capacity/unknown-vehicle errors; deterministic local routing and live-to-haversine fallback; geocoding auth/validation/local search/reverse and live-to-local fallback; Nominatim policy User-Agent + cached repeat search via stubbed `fetch`; customer-only quote auth/zod tamper/capacity checks and persisted quote; quote redemption + snapshot + replay 409; ownership/vehicle/weight/coordinate mismatch and expiry; concurrent double-redemption race; direct order pricing without quote including missing coordinates and overweight rejection.
- Frontend tests: `format.test.js` adds currency/distance/duration coverage; new `pricing.test.js` (5 tests) covers weight normalization, vehicle selection, payload builders excluding amounts, and quote expiry detection. Total frontend is now 4 files / 19 tests.

### 2. Project structure (Phase 1 changes)

```text
Delivery/
├── backend/
│   ├── src/
│   │   ├── constants/pricingCatalog.js      # NEW frozen INR vehicle catalog & lookup
│   │   ├── models/
│   │   │   ├── pricing.schema.js            # NEW routeSummarySchema + pricingSchema
│   │   │   ├── quote.model.js               # NEW single-use expiring Quote model
│   │   │   └── order.model.js               # + coords required, serviceType/route/pricing/quote, index
│   │   ├── providers/adapters/
│   │   │   ├── routing.providers.js         # + getRoute / buildHaversineRoute / OSRM route
│   │   │   ├── geocoder.providers.js        # + search/reverse + Nominatim cache/policy
│   │   │   └── geocoderPlaces.js            # NEW bundled offline places dataset
│   │   ├── services/
│   │   │   ├── pricing.service.js           # NEW catalog, calculateFare, quotes, atomic claim
│   │   │   ├── geocoding.service.js         # NEW search/reverse with local fallback
│   │   │   └── order.service.js             # + quote redemption / authoritative pricing
│   │   ├── validators/{pricing,geo,order}.validator.js
│   │   ├── controllers/{catalog,pricing,geo}.controller.js
│   │   ├── routes/{catalog,pricing,geo}.routes.js + routes/index.js
│   │   └── config/env.js                    # + QUOTE_TTL_SECONDS
│   ├── tests/pricing.test.js                # NEW 12 tests (pricing, geo, quotes, race)
│   ├── tests/setupEnv.js                    # + QUOTE_TTL_SECONDS
│   └── .env.example                         # + QUOTE_TTL_SECONDS
├── frontend/
│   ├── customer/src/pages/NewOrderPage.jsx  # redesigned quote-driven booking UI
│   ├── customer/src/pages/OrderDetailPage.jsx # + vehicle/route/fare summary
│   ├── driver/src/pages/OrderDetailPage.jsx # + vehicle/route details
│   └── src/shared/
│       ├── format.js (+ format.test.js)     # + formatCurrency/formatDistance/formatDuration
│       ├── pricing.js (+ pricing.test.js)   # NEW payload/fit/expiry helpers
│       ├── components/{PlaceSearch,FareBreakdown,OrderCard}.jsx
│       └── styles.css                       # booking/service/autocomplete/fare styles
├── deploy/
│   ├── docker-compose.prod.yml              # + QUOTE_TTL_SECONDS
│   ├── .env.production.example              # + QUOTE_TTL_SECONDS
│   └── README.md                            # + Phase 1 guide/env note
├── docs/
│   ├── README.md                            # + Phase 1 architecture/API/catalog docs
│   ├── PROVIDERS.md                         # + domain methods and caching/policy notes
│   └── INTERVIEW_GUIDE.md                   # + this Phase 1 section
├── docker-compose.yml                       # + QUOTE_TTL_SECONDS
```

### 3. How to run and test Phase 1

```powershell
# From D:\Delivery
npm run test:backend             # Jest; needs local MongoDB on TEST_MONGO_URI
npm run test:frontend            # Vitest
npm run build:frontend           # dist/customer + dist/driver
npm run check:providers          # 7/7 mock/local pass
docker compose config --quiet
docker compose --env-file deploy/.env.production.example -f deploy/docker-compose.prod.yml config --quiet

# Manual API smoke (with API running on :4000)
# 1. Register/login customer; capture accessToken.
# 2. GET /api/v1/catalog/services (public)
# 3. GET /api/v1/geo/search?q=MG%20Road&limit=3 (auth)
# 4. POST /api/v1/pricing/quote with pickup/dropoff + serviceType + weightKg (auth customer)
# 5. POST /api/v1/orders with coordinates, recipient, parcel, serviceType, quoteId (auth customer)
# 6. Repeat step 5 with same quoteId -> expect 409 QUOTE_ALREADY_USED.
# Customer UI: http://localhost:5173 -> sign in -> Create order -> search pickup/dropoff ->
# pick vehicle -> observe upfront fare -> fill recipient/parcel -> Create order.
```

Actual Phase 1 verification in this workspace:

- Backend: `npm test -- --runInBand` from `backend/` → **Test Suites: 10 passed, 10 total; Tests: 70 passed, 70 total** (Phase 0's 9 suites / 58 tests intact + new `pricing.test.js` 12 tests).
- Frontend: `npm test` from `frontend/` → **Test Files 4 passed (4); Tests 19 passed (19)** (original 3 files / 13 tests intact + 6 new tests).
- Providers: `npm run check:providers` → active `payment=mock`, `sms=mock`, `routing=haversine`, `geocoder=local`, `email=mock`, `storage=local`, `push=mock`; **7/7 passed (0 live, 7 mock/local)**.
- Builds: customer `vite build` and driver `vite build` both succeeded (customer JS ~490.6 kB / CSS ~34.2 kB; driver JS ~481.7 kB / CSS ~34.2 kB before gzip).
- Compose: root `docker compose config --quiet` OK and production `deploy/docker-compose.prod.yml` with `deploy/.env.production.example` OK; both include `QUOTE_TTL_SECONDS`.
- Live API smoke against local API + local MongoDB: catalog returned `two_wheeler, three_wheeler, mini_truck, pickup_truck` (default `two_wheeler`, INR); `geo/search` used local provider; quote for MG Road → Indiranagar (two-wheeler, 1.5 kg) returned 4,806 m route / 721 s ETA / ₹72.12 total (base ₹30.00, distance ₹21.67, time ₹12.02, platform ₹5.00, GST ₹3.43); order created with route `haversine/4806m` and same ₹72.12 snapshot; replaying the quote returned HTTP 409; fetching the order confirmed the attached quote and matching pricing.
- Live browser smoke on customer app (`http://localhost:5173`): logged in as a registered customer, opened **Book a delivery**, selected MG Road from autocomplete and Indiranagar 100 Feet Road for dropoff (coordinates auto-filled: `12.9756, 77.6068` / `12.9784, 77.6408`), saw the automatic upfront fare ₹72.12 with full breakdown and ETA 13 min, entered recipient/parcel (1.5 kg)/notes, created the order, landed on the order detail page showing **Fare summary** ₹72.12, **Two-wheeler**, route **4.8 km · 13 min**, and verified the home order card shows **Two-wheeler / ₹72.12**.

### 4. Architecture (Phase 1)

```mermaid
flowchart TD
  subgraph CustomerUI["Customer SPA"]
    Place["PlaceSearch<br/>debounced autocomplete + GPS reverse"]
    NewOrder["NewOrderPage<br/>vehicle cards + auto quote + fare breakdown"]
    Detail["OrderDetail / OrderCard"]
  end

  subgraph API["Express API /api/v1"]
    Catalog["GET /catalog/services<br/>(public)"]
    Geo["GET /geo/search · /geo/reverse<br/>(authenticated)"]
    QuoteRoute["POST /pricing/quote<br/>(customer only)"]
    Orders["POST /orders<br/>(customer only)"]
  end

  subgraph Services["Domain services"]
    Pricing["pricing.service<br/>calculateFare (integer paise)<br/>getRouteEstimate + fallback"]
    Geocode["geocoding.service<br/>search/reverse + fallback"]
    OrderSvc["order.service<br/>claim quote atomically<br/>or recompute fare"]
  end

  subgraph Providers["Provider adapters"]
    Routing["routing provider<br/>haversine (local) / OSRM (live)"]
    Geocoder["geocoder provider<br/>local dataset / Nominatim (live)"]
  end

  subgraph Data["MongoDB"]
    QuoteModel["Quote<br/>TTL + usedAt + order ref"]
    OrderModel["Order<br/>serviceType + route snapshot<br/>+ pricing snapshot"]
  end

  Catalog --> Pricing
  Place --> Geo --> Geocode --> Geocoder
  NewOrder --> Place
  NewOrder --> QuoteRoute --> Pricing
  Pricing --> Routing
  Pricing --> QuoteModel
  NewOrder --> Orders --> OrderSvc
  OrderSvc -->|quoteId| QuoteModel
  OrderSvc -->|no quote| Pricing
  OrderSvc --> OrderModel
  Detail --> OrderModel
```

### 5. Concepts explained simply, then in depth

#### 5.1 Server-authoritative fares and integer paise

**Simply:** The browser never tells the server the price. It sends pickup/dropoff, vehicle and optional weight; the server looks up the vehicle's rates and computes the fare. All money math uses paise (integers) so rounding stays exact.

**In depth:** Rates live in one frozen catalog (`pricingCatalog.js`) with `baseFare`, `includedKm`, `perKm`, `perMinute`, `minimumFare`, `platformFee`, `capacityKg` and `gstRate`. `calculateFare()` converts each rupee rate to paise with `Math.round(value * 100)`, computes `billableMeters = max(0, distanceMeters - includedKm * 1000)`, charges `round(billableKm * perKm * 100)` and `round(durationSeconds * perMinute * 100 / 60)`, raises the subtotal to the minimum via an explicit `minimumFareAdjustment`, adds platform fee, and computes GST with `Math.round((subtotal + platformFee) * gstRate)`. The returned snapshot stores both the rates used and the resulting amounts. That makes every order auditable after a rate change and avoids floating-point cents drift. Display formatting happens only in the client (`formatCurrency`), never in the calculation. Strict Zod schemas reject extra amount fields on quote and order requests, and the backend tests cover tampered payloads; the frontend payload builders also omit any pricing fields by construction.

#### 5.2 Quote lifecycle, ownership, expiry and atomic redemption

**Simply:** A quote is a saved, short-lived price offer owned by one customer. When the customer places the order, the server checks it is still valid, still matches the trip and has not been used, then atomically marks it used so two simultaneous clicks cannot create two orders for one price.

**In depth:** `POST /pricing/quote` persists a `Quote` document with `expiresAt = now + QUOTE_TTL_SECONDS`, the route pricing snapshot and the customer id. The client stores only `quote.id`. On `POST /orders`, `claimQuoteForOrder()` loads the quote, checks ownership with `sameId`, checks expiry/usedAt, verifies service type, weight tolerance (1 g) and both coordinate pairs (1e-5°), then executes a conditional `findOneAndUpdate` filtering `{ _id, customer, usedAt: null, expiresAt: { $gt: now } }` and setting `usedAt: now`. MongoDB's single-document atomicity means exactly one concurrent request wins; the other sees no match, re-reads the quote and returns `QUOTE_ALREADY_USED`. Failed validation/mismatch never consumes the quote. The order stores its own copy of `route` and `pricing`, so later quote changes or catalog updates do not alter it. If order creation fails before persistence, `releaseQuoteClaim()` clears `usedAt`; if order creation succeeds, `attachQuoteToOrder()` records the order reference. TTL is enforced in query logic (`expiresAt > now`), not by waiting for MongoDB's background TTL monitor; expired documents are retained for audit and can be pruned by a future maintenance job using the `expiresAt` index.

#### 5.3 Routing/geocoder adapters, policy compliance and graceful fallback

**Simply:** Live map services can be slow or down. The app uses local deterministic providers by default, respects each provider's rate limit and caching rules when live providers are selected, and degrades to local estimates instead of breaking checkout.

**In depth:** The routing provider contract is `getRoute({from, to})`. The local haversine provider computes straight-line distance using the existing geo utility, multiplies by 1.3 to approximate road distance and divides by 24 km/h to estimate duration. The OSRM adapter goes through `requestExternal` with a User-Agent, timeout, bounded retry, per-host 1 req/sec spacing and a 60-second cache keyed by coordinate string; it uses `overview=false` because pricing only needs distance/duration. On any live provider error after retries, `pricing.service.getRouteEstimate()` catches it, logs a warning, returns the haversine route with `fallbackUsed: true`; the quote/order route snapshot therefore records exactly which provider answered. Geocoding uses the same pattern: Nominatim requires a custom User-Agent, restricts `countrycodes=in`, rate-limits to 1 req/sec, caches search queries 5 minutes and reverse lookups 24 hours; failures fall back to the bundled local places dataset. A stubbed `fetch` test verifies the Nominatim User-Agent and lowercase cache-key reuse. Because fallback is explicit, the UI can honestly label an estimate as "Offline route estimate" instead of silently presenting stale/live data as live.

#### 5.4 Address autocomplete and coordinates as first-class input

**Simply:** Users type a landmark, pick a suggestion, and the app stores the suggestion's latitude/longitude. The server then prices real coordinates instead of trusting a typed address or client-computed distance.

**In depth:** `PlaceSearch` debounces input 250 ms, calls the authenticated `/geo/search` endpoint, renders loading/error/empty states, and only calls `onChange` with `{address, lat, lng}` when an option is selected. Editing the text clears coordinates immediately so the form cannot silently price an old pin under new text. "Use my location" calls `navigator.geolocation`, then reverse-geocodes for a readable address while keeping the device's actual GPS coordinates for routing (falling back to coordinate text if reverse geocoding fails). Endpoints are authenticated for all roles so public traffic cannot exhaust third-party geocoder quota. Nominatim's usage policy is enforced in the provider adapter (not just in controllers) via the shared HTTP wrapper. Limitations: the local dataset is city-demo sized, not global; reverse geocoding to the nearest local place can be coarse; geolocation requires HTTPS or localhost and user permission.

#### 5.5 Immutable snapshots and backward-compatible order creation

**Simply:** Each order keeps a copy of the fare rules and route used at booking time. Orders can still be created without pre-fetching a quote, and then the server computes the price itself.

**In depth:** Embedding `pricing` and `route` subdocuments (`_id: false`) avoids joins for order reads and preserves history if rates change. The alternative — joining to a catalog version table — is cleaner for analytics but heavier for this project; the snapshot includes `catalogVersion` and every rate so it is still self-describing. `POST /orders` with no `quoteId` calls `priceOrderInput()` using the same catalog/routing path; this keeps existing clients, simulator, and tests working while still preventing clients from supplying a price. Missing coordinates now return 400 because distance-based pricing cannot be computed without them. Strict schemas and populated customer/driver fields remain unchanged; ownership and role checks stay in existing middleware/services.

#### 5.6 Testing pricing, external policy and races

**In depth:** Pure fare math is unit-tested with exact expected paise totals (including a minimum-fare case, a longer two-wheeler trip and a mini-truck trip) and error cases. Integration tests use real MongoDB and Supertest to exercise quote ownership, tampering, expiry, mismatch, replay and a true concurrent `Promise.all` redemption race; the atomic conditional update is what makes that race deterministic. Provider fallback is tested by injecting failing adapters into `getRouteEstimate` and `searchPlaces`; Nominatim policy/cache is tested with a stubbed `global.fetch` and `clearExternalHttpCache()`, avoiding network calls. Frontend tests cover pure helpers only; live browser smoke verifies the actual React flow end-to-end.

### 6. How to test Phase 1 (checklist)

- [x] Backend tests: **10 suites / 70 tests** pass (existing 9/58 unchanged + new `pricing.test.js` 12 tests).
- [x] Frontend tests: **4 files / 19 tests** pass (existing 3/13 unchanged + new 6 tests).
- [x] `npm run check:providers` → 7/7 default mock/local providers pass.
- [x] Frontend production builds for customer and driver succeed.
- [x] `docker compose config --quiet` passes for root Compose; `deploy/docker-compose.prod.yml` validates with `deploy/.env.production.example`.
- [x] Live API smoke: 4-service catalog, local geocoding, quote creation, order creation with quote, replay returns 409, order retains pricing/quote.
- [x] Live browser smoke: autocomplete selection, auto quote ₹72.12, vehicle/fare breakdown, order creation, detail fare summary, and order-card fare display.

### 7. Interview questions and sample answers (Phase 1)

**Q1. Why keep the quote on the server instead of just recalculating at order time?**

**Sample answer:** "I do both, for different reasons. The quote gives the customer a firm upfront price for 15 minutes, so the number they saw is the number they are charged if the trip details match. Storing the quote also gives us a server-side snapshot and a single-use token that makes replay and race handling explicit. If a client posts an order without a quote, the server still recomputes the fare from the catalog and routing provider, so a client can never supply a price. On redemption I compare the quote's vehicle, weight and coordinates against the order; if anything changed, I return 409 `QUOTE_MISMATCH` and ask for a fresh estimate. The trade-off is that very long booking sessions can see an expired quote and need a retry, which the UI handles by refreshing the estimate."

**Q2. How do you prevent a customer from reusing a quote or racing two orders with one quote?**

**Sample answer:** "The quote document has `usedAt` and `expiresAt`. Redemption uses a single conditional `findOneAndUpdate` filtered on `_id`, owner, `usedAt: null`, and `expiresAt > now`, setting `usedAt: now`. MongoDB guarantees single-document atomicity, so two concurrent requests cannot both match. The loser receives no document and maps that to `QUOTE_ALREADY_USED` after re-reading the quote. If order persistence fails before creating the document, I best-effort clear `usedAt`; after success the quote is linked to the order. A Jest test fires two order requests with the same quote via `Promise.all` and asserts one 201 and one 409."

**Q3. Why calculate fares in paise instead of floating-point rupees?**

**Sample answer:** "Money in IEEE-754 floats produces rounding surprises such as 0.1 + 0.2 not equalling 0.3. I convert each catalog rate to integer paise, do additions and rounding on integers, and only divide by 100 at the boundary for the snapshot/response. GST is rounded once at the end with `Math.round`. The pricing snapshot stores the rupee rates for readability and the computed amounts, and tests pin exact totals such as ₹72.12 for the MG Road → Indiranagar route."

**Q4. How do the routing and geocoding providers avoid becoming hard dependencies or policy violations?**

**Sample answer:** "The services depend on provider contracts, not concrete vendors. Local haversine and a bundled places dataset work with zero network. Live OSRM/Nominatim adapters go through the shared external HTTP wrapper with timeouts, bounded retries, per-host 1 req/sec spacing and TTL caches; Nominatim also requires a descriptive User-Agent and caches searches for 5 minutes and reverse lookups for 24 hours. If a live call fails, the service falls back to the local implementation and marks `fallbackUsed=true`, so checkout continues. Authenticated geocoding endpoints keep anonymous traffic from consuming third-party quota. The limitation is that I verified the live adapters with stubs and pings, not with real keys in this workspace."

**Q5. How does the frontend avoid sending or trusting a price?**

**Sample answer:** "The quote payload builder only includes coordinates, service type and optional weight, and the order payload builder only includes quote id and order fields; neither has a total/pricing path. On the server, Zod `.strict()` schemas reject extra keys like `total`, and the service computes pricing itself. Tests send a tampered `total` to both endpoints and expect 400. The UI treats the server's quote response as the only source for the displayed breakdown."

**Q6. Why snapshot the rates on the order instead of joining to the current catalog?**

**Sample answer:** "Fares are quotes at booking time. If the catalog changes next month, an old order must still explain and charge the rates that applied when it was placed. Embedding a small immutable pricing snapshot with catalog version and every rate is cheap and makes order reads a single document; the downside is duplicated rate data across orders, which is acceptable at this scale and useful for audit."

**Q7. What are the edge cases in the booking UI quote flow?**

**Sample answer:** "Typing a new address immediately clears coordinates so old coordinates are never priced with new text. Quote requests are debounced and cancelled when inputs change; service cards are disabled when weight exceeds capacity. The quote can expire while the form is being filled, so a 409 `QUOTE_EXPIRED`/`QUOTE_MISMATCH` triggers a fresh quote and an inline error. Native form validation handles missing fields, while submit also validates coordinates and quote presence. The map and autocomplete degrade gracefully if geolocation permission is denied or the geocoder is unavailable."

### 8. Trade-offs and "why I chose X over Y" (Phase 1)

| Decision | Chose | Alternative | Why | What I give up |
|---|---|---|---|---|
| Fare authority | Persist server quote + snapshot; also price directly if no quote | Accept client fare or recompute every time from current catalog | Upfront firm price, auditability, replay protection | Quote model, TTL and cleanup; UI handles expiry |
| Money representation | Integer paise internal, rupee fields in snapshot | Floating-point rupees | Exact rounding and testable arithmetic | Small conversion code at boundaries |
| Quote redemption | Single-document atomic conditional update | Transaction or in-memory lock | Works without replica-set transactions; simple and race-safe | Orphan quote expiry docs remain until cleanup job |
| Quote mismatch policy | Reject service/weight/coordinate changes with 409 | Auto-reprice silently on submit | Prevents charging a price the user did not confirm | One extra tap to get a fresh estimate |
| Routing default | Local haversine (1.3× distance, 24 km/h) | Require OSRM/live maps | Zero credentials, deterministic tests/demo | Less realistic ETA/traffic than live roads |
| Live fallback | Catch provider failure, use local route/places, set fallback flag | Fail request with 502 | Booking stays usable during outages | Users may see approximate ETA/addresses during outage |
| Geocoding access | Auth for any signed-in role | Public geocoding endpoint | Protects third-party quota, avoids public abuse | Login required before address search |
| Coordinates input | Suggest/select + current location reverse geocode | Free-text addresses + client geocoding | Server prices real coordinates, less ambiguity | User must pick a suggestion; local data coverage limited |
| Order compatibility | Coordinates required; direct no-quote pricing supported | Require quote for every order | Simulator/existing tests/old clients keep working | Direct orders may use a route estimate different from a prior screen quote |
| Vehicle catalog | Code constants (`pricingCatalog.js`) | Admin-editable database catalog | Fast, versioned, type-safe, zero setup | Rate changes require deploy (admin editing is later work) |

### 9. Failure modes and operational notes (Phase 1)

- **Quote expired while booking:** API returns 409 `QUOTE_EXPIRED`; UI refreshes the quote and shows the message. Increase `QUOTE_TTL_SECONDS` only within the 30–3600 second schema range if needed; this is a deliberate freshness guard.
- **Quote reused or raced:** 409 `QUOTE_ALREADY_USED`; ensure the UI disables submit while `busy`. Failed order persistence releases the claim best-effort.
- **Quote mismatch:** 409 `QUOTE_MISMATCH` when vehicle, weight or pickup/dropoff coordinates differ from the quote. Request a fresh quote; do not try to "fix" the price client-side.
- **Client sends `total`/`pricing`:** 400 `VALIDATION_ERROR` from strict Zod. Remove client price fields; the server never accepts them.
- **Unknown/overweight vehicle:** 400 `INVALID_SERVICE_TYPE` or `PARCEL_TOO_HEAVY` with allowed service types or capacity in error details; UI disables cards that cannot carry the entered weight.
- **Missing coordinates:** 400 validation error; both pickup and dropoff now require lat/lng.
- **OSRM live outage:** After timeout/retries the service falls back to haversine and marks `route.fallbackUsed=true`; quotes still succeed with approximate distance/ETA.
- **Nominatim outage/missing UA:** Missing `NOMINATIM_USER_AGENT` fails env validation when `GEOCODER_PROVIDER=nominatim`. Live failures fall back to the local places dataset; check logs for `[geocoder]` warnings and `npm run check:providers`.
- **Geocoding returns no places / geolocation denied:** UI shows inline empty/error states; user can keep typing a landmark; "Use my location" error is shown in the suggestion panel.
- **Expired Quote documents accumulate:** TTL is enforced on read via expiry checks and `expiresAt` index; add a scheduled cleanup (`deleteMany({ expiresAt: { $lt: now } })`) if volume matters.
- **Legacy orders without pricing snapshot:** UI conditionally renders vehicle/fare/route only when present; old documents remain readable.
- **Real provider pings not exercised:** `check:providers` in this workspace used default mock/local providers. Configure real OSRM/Nominatim and run `npm run check:providers` before relying on them; keep `NOMINATIM_USER_AGENT` descriptive and contactable.

### 10. Phase 1 checklist

- [x] Code-based INR vehicle catalog with four vehicle types, capacity and transparent rates; public `GET /api/v1/catalog/services`.
- [x] Pure integer-paise fare calculation with base, included km, distance/time charges, minimum-fare adjustment, platform fee and GST; immutable pricing/route snapshots.
- [x] Single-use, expiring, customer-owned quotes with strict Zod validation, atomic redemption, mismatch/expiry/ownership errors and race test.
- [x] Orders store authoritative `serviceType`, `route`, `pricing`, optional `quote`; direct pricing fallback; client price fields rejected; coordinates required.
- [x] Routing and geocoding domain adapters with local defaults, live policy/caching, fallback behavior and authenticated geo endpoints.
- [x] `QUOTE_TTL_SECONDS` added to env schema, backend `.env.example`, root Compose, production Compose, production env example and test env.
- [x] Customer booking UI redesigned with autocomplete/current location, vehicle cards, auto quotes and fare breakdown; fare/vehicle/route shown on customer and driver order views.
- [x] Backend 10 suites / 70 tests, frontend 4 files / 19 tests, both builds, Compose validation, provider check, and live API + browser smoke completed.


---

# Day 7 / Phase 2 - Driver onboarding, dispatch, and order offers

## 1. What changed and why

Phase 2 turned manual admin assignment into a working dispatch flow while keeping the existing order state machine intact.

- **Driver onboarding/profile (provider-backed documents).** Added `DriverProfile` (`backend/src/models/driverProfile.model.js`) with approval state (`pending`/`approved`/`rejected`), vehicle details, online/availability fields, GeoJSON `location` (`2dsphere`), and embedded document metadata. Drivers save profile (`PUT /api/v1/drivers/me/profile`) and upload documents (`POST /api/v1/drivers/me/documents`) as base64 payloads validated by Zod (`backend/src/validators/driver.validator.js`). File bytes are stored through the storage provider contract (`backend/src/services/storage.service.js` + `backend/src/providers/adapters/storage.providers.js`), with local disk as default and S3 adapter support. When a live S3 provider is selected but unavailable, storage falls back to local and records `fallbackUsed` in document metadata.
- **Admin review.** Admin endpoints list/review drivers and download documents (`backend/src/routes/admin.routes.js`, `backend/src/controllers/admin.controller.js`, `backend/src/services/driver.service.js`): `GET /api/v1/admin/drivers`, `PATCH /api/v1/admin/drivers/:driverId/approval`, `GET /api/v1/admin/drivers/:driverId/documents/:documentId`. Approval emits a domain event and in-app notification.
- **Driver availability.** Drivers go online/offline with a current GPS point (`PATCH /api/v1/drivers/me/availability`). The server stores location/accuracy/timestamp and only allows approved drivers online. Socket `driver:availability` also updates availability (`backend/src/realtime/socket.js`).
- **Nearest-driver dispatch + time-boxed offers.** New `DriverOffer` model (`backend/src/models/driverOffer.model.js`) stores per-order/per-driver offers with expiry, status, distance and wave. `backend/src/services/dispatch.service.js` finds nearest eligible drivers by approved+online+fresh location+vehicle type+no active order, using haversine distance against pickup coordinates. Order creation triggers dispatch; dispatch creates offers, sets order `dispatch.status` to `searching`, and re-dispatches when offers expire/decline. Expired offers are swept by an in-process interval scheduler started/stopped in `backend/src/server.js`.
- **Atomic accept race safety.** Offer acceptance is a claim sequence: atomically claim pending non-expired offer, atomically lock driver profile (`activeOrder` null -> order), atomically claim order (`pending`, no driver -> `assigned`). Losers roll back and receive 409 conflicts. This prevents two drivers from winning the same order.
- **Order integration.** `order.service` still owns the order state machine. It starts dispatch after creation, cancels pending offers on admin assignment/cancellation, releases driver active-order lock on delivered/cancelled terminal paths, and keeps manual admin assignment as an override (`POST /api/v1/admin/orders/:orderId/dispatch` added for retry). Order model now carries dispatch metadata (`backend/src/models/order.model.js`).
- **Realtime/notifications.** Added `driver.updated` and `offer.updated` domain events (`backend/src/events/orderEvents.js`). Socket emits `driver:updated` and `offer:updated` to driver/admin rooms (`backend/src/realtime/socket.js`). Notification service persists offer/approval notifications (`backend/src/services/notification.service.js`, constants/model updated).
- **Driver UI.** `frontend/driver/src/pages/OrdersPage.jsx` now shows profile save, online/offline toggle (captures browser geolocation), pending offers with accept/decline, and assigned deliveries. Shared API gained `api.put`.
- **Env/config.** Added dispatch/storage envs: `DISPATCH_RADIUS_KM`, `DISPATCH_OFFER_LIMIT`, `DISPATCH_OFFER_TIMEOUT_SECONDS`, `DISPATCH_SWEEP_INTERVAL_SECONDS`, `DISPATCH_PRESENCE_TTL_SECONDS`, `UPLOAD_DIR` (and existing S3 vars) to `backend/src/config/env.js`, `backend/.env.example`, `backend/tests/setupEnv.js`, `docker-compose.yml`, `deploy/docker-compose.prod.yml`, `deploy/.env.production.example`.

## 2. How to test (commands + expected)

```powershell
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run build:customer
npm --prefix frontend run build:driver
docker compose config --quiet
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production.example config --quiet
npm run check:providers
```

Expected: backend tests pass; frontend tests pass; both Vite builds succeed; both compose configs exit 0; provider check reports 7/7 pass (mock/local).

Live API smoke (supertest/app script, temp Mongo): register/login admin+customer+driver -> driver saves profile/uploads 3 docs -> admin approves -> driver goes online with lat/lng -> customer creates quoted order -> dispatch creates pending offer -> driver accepts -> order becomes assigned -> driver updates to picked_up. Observed result: all steps succeeded (see verification section).

## 3. Concepts learned (simple + deep)

- **Simple:** Dispatch means "find a nearby available driver and ask them to take the job". Offers expire so one slow driver does not block the order forever.
- **Deep:** The hard part is correctness under concurrency. "Nearest driver" is a read decision; "accept offer" is a write decision. Reads can be approximate (haversine distance, stale-by-seconds location), but writes must be atomic. The accept path uses conditional updates (`findOneAndUpdate` with state predicates) as a compare-and-set primitive: only one request can move offer pending->accepted, only one can lock `DriverProfile.activeOrder`, and only one can move order pending/undrivered->assigned. Losers get conflicts and roll back prior claims.
- **Simple:** Driver documents are stored through a provider so local dev uses disk and production can switch to S3.
- **Deep:** Storage is a reliability boundary. The adapter returns metadata (key/provider/fallbackUsed). A live S3 write failure falls back to local so onboarding does not fail mid-upload, but metadata records the fallback for operator visibility. Reads try the selected provider first, then local fallback. Deleting tries both where relevant. This keeps the service's contract stable while making failure modes explicit.

## 4. Interview Q&A

**Q (easy): Why not assign the nearest driver directly without offers?**
A: Direct assignment is simpler but gives drivers no choice and makes "driver unavailable" recovery awkward. Offers add a small negotiation window: the server picks eligible candidates, drivers explicitly accept, and timeout/decline naturally rolls to the next wave.

**Q (easy): Why store driver location as GeoJSON?**
A: MongoDB 2dsphere indexes GeoJSON Point coordinates (`[lng, lat]`) and support proximity/radius queries. It also keeps lat/lng ordering explicit.

**Q (medium): How do you prevent two drivers accepting the same order?**
A: The offer is first claimed atomically with `status=pending`, matching driver, and `expiresAt > now`. Then the driver profile is claimed with `activeOrder:null`. Then the order is claimed with `status=pending` and `driver:null`. If any step loses, previous claims are rolled back and the API returns 409. Competing pending offers are cancelled after the order claim succeeds.

**Q (medium): What happens when no driver is nearby?**
A: Dispatch marks the order dispatch state as `exhausted` (order remains pending/unassigned), and admin can retry dispatch. When a driver comes online, the service triggers a best-effort dispatch attempt for pending orders. The scheduler also sweeps expired offers and re-dispatches.

**Q (hard): Why a DB lock/state machine instead of an in-memory mutex?**
A: In-memory locks only protect one Node process. With multiple API instances, restarts, or delayed requests, two processes can accept concurrently. Mongo conditional updates are atomic per document and visible to every instance. This uses the database as the source of truth for state transitions.

**Q (hard): What are the trade-offs of the fallback-to-local storage strategy?**
A: It improves onboarding availability during object-store outages, but creates split-brain storage (some files local, some S3). Metadata records `fallbackUsed` and reads check provider then local. The operator must reconcile/migrate local fallback files to S3. For strict compliance environments, fail-closed would be safer.

## 5. Trade-offs and decisions

| Decision | Chosen | Alternative | Why | Trade-off |
|---|---|---|---|---|
| Dispatch candidate selection | Haversine distance from stored driver location | Live routing ETA per candidate | Cheap, deterministic, no external dependency; good enough for nearby dispatch | ETA/traffic not considered |
| Offer delivery | Persisted offers + REST polling/UI refresh + socket events | Push-only/socket-only | Works even if socket disconnects; easy to test | Polling adds small load |
| Accept atomicity | Mongo conditional updates / compare-and-set | Distributed lock / transaction everywhere | Simple, works on standalone Mongo for per-document atomicity | Multi-document rollbacks are compensating, not a single transaction |
| Driver location source | Driver availability/update includes lat/lng; order GPS uses existing location pipeline | Separate live location heartbeat service | Minimal moving parts for Phase 2 | Dispatch freshness depends on drivers updating/going online |
| Storage fallback | Fallback to local on live-provider failure | Fail hard | Driver onboarding remains usable in demo/dev | Potential local/S3 split-brain; needs reconciliation |
| Admin manual assign | Kept as override; cancels pending offers | Remove manual assignment | Useful for ops/support and fallback | Two assignment paths to maintain |

## 6. Failure modes / edge cases

- **Driver not approved / missing profile fields/docs:** cannot go online or be approved until required data exists; API returns 403/409 with details.
- **No online drivers nearby:** order stays pending; dispatch status becomes exhausted; admin can retry or driver can come online later.
- **Offer expired:** accept/decline returns 409; sweeper/next action marks expired and attempts next wave.
- **Concurrent accepts:** one succeeds (200), others get 409; order has exactly one driver.
- **S3/storage outage:** upload may fall back to local when configured for live provider; `fallbackUsed` is recorded. If local also fails, upload errors.
- **Stale driver location:** dispatch ignores drivers outside presence TTL/radius; driver must refresh availability/location.
- **Duplicate dispatch calls:** pending non-expired offers prevent duplicate waves; unique `(order, driver)` prevents duplicate offer rows.

## 7. Diagram

```mermaid
sequenceDiagram
    autonumber
    participant C as Customer
    participant API as API
    participant D as Dispatch Service
    participant DR as Driver
    participant DB as MongoDB

    C->>API: POST /orders (priced quote/order)
    API->>DB: Insert order (pending)
    API->>D: dispatchOrder(orderId)
    D->>DB: Find approved online nearby drivers
    D->>DB: Create pending DriverOffer(s) + set dispatch.searching
    D-->>DR: offer:updated (socket/poll sees pending offer)

    DR->>API: POST /drivers/me/offers/:id/accept
    API->>DB: Claim offer pending -> accepted
    API->>DB: Lock driver activeOrder null -> orderId
    API->>DB: Claim order pending/unassigned -> assigned
    API->>DB: Cancel competing offers
    API-->>C: order:updated (assigned)
    API-->>DR: offer/order response

    Note over D,DB: If no accept before expiry, sweeper marks offers expired and dispatches next wave.
```

## 8. Phase 2.5 corrections (spec fix-up)

- **Security (fixed):** removed admin auto-creation of approved driver profiles. Manual admin assignment now requires an existing **approved** driver profile with matching `vehicleType` and no active order. Older tests were updated to seed approved profiles via a test helper.
- **Dispatch flow (fixed):** offers are sent **one driver at a time** (default `DISPATCH_OFFER_LIMIT=1`) with expanding radius search steps (3 → 5 → 8 km) using Mongo `2dsphere` / `$nearSphere`; haversine remains for distance calculation/fallback utility. On reject/expiry the next nearest driver is offered. If no drivers remain, order becomes `no_driver_found`, customer is notified, and customer/admin can retry dispatch (`POST /api/v1/orders/:orderId/retry-dispatch`). **Phase 2.6:** retry does **not** delete offers; order `dispatch.attempt` is incremented and each `DriverOffer` stores `attempt`. Already-offered-driver exclusion applies within the current attempt only (unique `(order,driver,attempt)`), preserving full offer history.
- **Multi-instance safety:** offer expiry uses atomic conditional update (`findOneAndUpdate` where `status='pending'` and `expiresAt <= now`) so only one sweeper wins per offer. Added concurrent-sweep test.
- **Realtime:** socket emits spec-named `order:offer` (pickup/drop/distance/fare/expiresAt) and `order:offer:expired` to driver/admin rooms, plus backward-compatible `offer:updated`.
- **UI:** driver dashboard shows a full-screen incoming offer card with countdown, Accept/Reject, and guarded sound/vibration; customer order page shows “Finding your driver…”, `no_driver_found` retry/cancel actions, and assigned-driver card. REST polling remains as reconnect fallback.
- **Tests added/updated:** sequential one-at-a-time offers with no re-offer, decline -> next driver, no drivers -> `no_driver_found` + retry, concurrent sweeps, concurrent accepts; existing tests updated for no_driver_found status-history semantics.
- **Branding cleanup:** test DB default renamed from `bhejodost_test` to `bhejodost_test` (technical compose/DB/network/`LT` identifiers left stable per earlier phase decision).

---

# Day 8 / Phase 3 (foundation slice) - Payment, OTP, cancellation, earnings

## What changed
- **Order payment fields:** payment (method/status/amount/currency/provider/providerRef/paidAt) added to orders; default COD pending; mock UPI intent/confirm supported.
- **Mock payment endpoints:** POST /api/v1/orders/:id/payment/intent (customer, idempotent mock reference), POST /api/v1/orders/:id/payment/confirm (customer, mock paid), POST /api/v1/orders/:id/payment/collect-cod (assigned driver). Server computes/keeps amount from order pricing.
- **OTP (mock SMS):** POST /api/v1/orders/:id/otp/send and /api/v1/orders/:id/otp/verify for pickup/delivery (assigned driver only). OTP is 6-digit, hashed (SHA-256 with server secret), expires (10 min), attempt-limited; mock SMS provider logs OTP.
- **Earnings:** on delivered transition, an earning record is created (idempotent upsert per order). GET /api/v1/drivers/me/earnings returns total/count/list.
- **Cancellation:** existing cancellation rules retained (customer/admin before pickup; server-side state machine).

## Verification
- Backend tests: 14 suites passed, 81 tests passed (includes 	ests/phase3.test.js).
- Frontend builds: customer/driver passed.
- Provider check: 7/7 mock/local PASS.

## Limitations
- Minimal Phase 3 slice (backend-first). No full payment gateway/webhook flow, no driver UI for OTP/payment/earnings, no refunds/payouts, no dispute workflow.
- OTP is not yet enforced as a mandatory gate inside status transition (endpoints exist; enforcement can be added next).


---

## Phase 3a (correction): Server-issued OTP, geofence, GPS plausibility

### What changed
- **OTP redesign (replaced driver-triggered send/verify):** server generates pickup OTP when order becomes ssigned, delivery OTP when it becomes picked_up. Driver never requests or sees OTP; customer app is the main channel. Mock SMS also logs + writes to MessageOutbox (no real SMS).
- **No plaintext / no stored code:** each purpose stores only 
once, ttemptCount, lockedAt, erifiedAt, createdAt. The 4-digit code is derived as HMAC-SHA256(OTP_SECRET, "<orderId>:<purpose>:<nonce>") mapped to 4 digits (uint32(digest)%10000, zero-padded). The customer endpoint recomputes it; verification recomputes and compares with 	imingSafeEqual.
- **Customer endpoint:** GET /api/v1/orders/:orderId/otp (customer only). Returns current code for active stage only: pickup while ssigned, delivery while picked_up/in_transit. Wrong role => 403, wrong stage => 409.
- **Hard gate on status:** PATCH /api/v1/orders/:id/status requires otp for picked_up (pickup) and delivered (delivery). Verification happens before the atomic status update, so a wrong code never changes status. 5 wrong attempts lock the purpose => 423 OTP_LOCKED.
- **Admin override:** POST /api/v1/admin/orders/:orderId/otp/override (reason required) unlocks/resets OTP and logs [OTP OVERRIDE:<purpose>] reason in statusHistory with admin id. Admin status updates may skip OTP/geofence only via reason-logged override (dminOverrideReason / logged admin override path).
- **Geofence:** picked_up requires driver latest location within GEOFENCE_RADIUS_METERS (default 300m) of pickup; delivered requires same for drop. Uses latest DriverLocation (fallback latest ping). Rejects 422 GEOFENCE_VIOLATION with distance; rejects stale ping older than DISPATCH_PRESENCE_TTL_SECONDS. Admin override is reason-logged.
- **GPS plausibility:** every ping (REST + socket share ecordDriverLocation) compares with previous driver ping. If implied speed > MAX_PLAUSIBLE_SPEED_KPH (default 120) reject 422 IMPLAUSIBLE_LOCATION and do not persist/broadcast. Ignored when previous ping older than 10 min or delta < 1s. Rejected count logged.
- **UI:** customer order detail shows active OTP card (code + "share only at pickup/delivery", hidden after delivery). Driver order detail shows 4-digit OTP input for Confirm pickup/Mark delivered, attempts-left/locked state, and clear geofence error messages.

### Security notes (interview)
- **Derivation vs stored hash:** storing a hash would also avoid plaintext, but derivation from (secret, orderId, purpose, nonce) means no OTP value column exists at all; rotation is just a new nonce. Secret must be server-only (OTP_SECRET, required in prod).
- **4-digit brute-force math:** 10,000 possible codes. With 5-attempt lockout, random guess success is 5/10,000 = 0.05% per issued OTP (and the OTP is stage-bound + order-bound). Lock forces admin intervention; attempts are counted server-side atomically.
- **Geofence:** prevents "picked up/delivered" fraud from far away; stale-location rejection avoids trusting old coordinates.
- **Plausibility:** protects route/history from teleport jumps; does not prove truth, just filters impossible telemetry.

### Env/config added
- OTP_SECRET (required in prod; dev default only outside prod)
- GEOFENCE_RADIUS_METERS (default 300)
- MAX_PLAUSIBLE_SPEED_KPH (default 120)

### Verification (actual)
- Backend: 
pm --prefix backend test -> PASS (15 suites, 86 tests).
- Frontend: 
pm --prefix frontend test -> PASS (6 files, 23 tests).
- Builds: 
pm --prefix frontend run build:customer PASS; 
pm --prefix frontend run build:driver PASS.
- Compose: docker compose config --quiet PASS; docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production.example config --quiet PASS.
- Providers: 
pm run check:providers -> PASS (7/7 mock/local).
- Live demo (real app + Mongo + HTTP): order assigned -> customer OTP shown; far pickup => 422 GEOFENCE_VIOLATION (11602 m); near pickup wrong OTP twice => 400 OTP_INVALID (attemptsRemaining 4,3); correct OTP => picked_up; delivery OTP rotated; wrong twice then correct => delivered.

### Known limits
- Admin override on status endpoint is reason-logged (supports dminOverrideReason/admin reason path); UI has no admin override button.
- GPS plausibility uses straight-line speed threshold (not road/path-aware); good enough as a guardrail.
- No rate-limit specific to OTP endpoint beyond global controls; lockout is the primary brute-force control.

---

## Phase 3b (foundation): Payments/webhooks/ledger (mock-first)

### What changed
- **No client-trusted payment confirmation:** removed customer payment/confirm and old payment/intent; added POST /api/v1/orders/:orderId/payments (customer, online only, idempotent active-payment reuse) and GET /api/v1/orders/:orderId/payment.
- **Separate payments collection:** ackend/src/models/payment.model.js (order, customer, method, provider, providerOrderId, providerPaymentId, amountPaise, currency, status, refundedPaise, attempt, failureReason). Unique partial index prevents duplicate active online payment per order.
- **Order payment summary:** order.payment keeps summary (method/status/amountPaise/paymentId/provider/providerRef/paidAt); money is integer paise (ackend/src/utils/money.js).
- **Mock gateway + signed webhook:** POST /api/v1/mock-gateway/payments/:paymentId/action simulates checkout success/failure and posts signed webhook to /api/v1/webhooks/payments/mock (HMAC-SHA256 over raw body using PAYMENT_WEBHOOK_SECRET). Browser never marks paid.
- **Webhook rules:** raw-body signature verification (pp.js captures rawBody for /api/v1/webhooks/), event store with unique (provider,eventId) (payment_events), replay-safe 200, amount/currency mismatch flagged (not paid), atomic conditional payment status updates.
- **COD rule:** no auto-paid-on-delivery shortcut. Delivery requires cashCollected:true for COD (driver confirms cash) and sets payment paid atomically in status transition.
- **Online rule (assumption):** online orders dispatch immediately, but delivered is rejected with 409 PAYMENT_PENDING until payment is paid.
- **Idempotency-Key middleware:** ackend/src/middleware/idempotency.middleware.js (IdempotencyKey model, 24h TTL). Applied to create order, create payment, status update, admin refund. Same key+same payload replays stored response (Idempotency-Replayed:true); different payload => 422; in-progress => 409; 5xx not cached.
- **Cancellation/refund/dues (minimal):** pending/no_driver_found cancel free; assigned-before-pickup cancel charges fee (CANCELLATION_FEE_RUPEES, default 30). Paid online cancel auto-refunds (amount-fee) via provider (idempotent). COD cancel after assignment records outstanding due and blocks new booking (409 OUTSTANDING_DUE) until settled (POST /api/v1/payments/dues/settle, mock settlement). Cancellation compensation credited to driver ledger (80%).
- **Ledger/wallet (minimal):** ledger_entries model; delivered creates idempotent ledger entries (online: net earning+commission; COD: commission due). Existing /api/v1/drivers/me/earnings kept and includes wallet balance; added /api/v1/drivers/me/wallet.
- **UI:** booking payment method (Cash/Online), mock checkout page (/mock-checkout/:paymentId), customer Pay now/payment status, driver COD cash-collection confirmation.
- **Carry-over:** mock SMS/outbox redacts OTP text when NODE_ENV=production.

### Env added
PAYMENT_WEBHOOK_SECRET (required prod), PAYMENT_CURRENCY (INR), COMMISSION_PERCENT (20), CANCELLATION_FEE_RUPEES (30). Razorpay keys remain catalog-driven.

### Verification (actual)
- Backend: 
pm --prefix backend test -> PASS (15 suites, 84 tests).
- Frontend: 
pm --prefix frontend test -> PASS (6 files, 23 tests).
- Builds: customer PASS, driver PASS.
- Compose: root PASS, prod PASS.
- Providers: 
pm run check:providers -> PASS (7/7 mock/local).

### Limits / not done (3c/next)
- No full Razorpay live checkout UI flow; adapter has signature/webhook/refund helpers and server-side order/refund calls but needs live end-to-end credentials validation.
- No payout workflow, no dispute workflow, no ratings/SOS/socket-expiry (3c).
- Idempotency stores JSON response body; not applied to every mutating endpoint.
- Dues settlement endpoint is mock/simple; real flow should settle via online payment.

## Phase 3b.1 - Security/completeness fix-up (mock payments/dues/verify/refund/payouts)

What changed:
- Mock gateway action and dues-settle endpoints are gated to PAYMENT_PROVIDER=mock AND NODE_ENV != production (404 otherwise). Mock gateway action now requires the owning customer auth; the result is still delivered only through the signed webhook path.
- Production boot guard: app refuses to start when PAYMENT_PROVIDER=mock unless ALLOW_MOCK_PAYMENTS=true is explicitly set; when allowed it logs a loud [SECURITY WARNING].
- Due settlement is no longer a free direct-clear shortcut. POST /api/v1/payments/dues/settle (mock/non-prod only) creates an online due-settlement payment (eason: 'due_settlement'), and the outstanding due is cleared only when its signed webhook marks that payment paid.
- Added POST /api/v1/orders/:orderId/payment/verify (server-side re-check; for Razorpay fetches provider payment and reconciles only from provider response, never trusts client data).
- Added admin refund endpoint POST /api/v1/admin/payments/:paymentId/refund (partial allowed, reason required, cannot exceed paid minus refunded, idempotent via Idempotency-Key / replay-safe event handling).
- Driver payouts: POST /api/v1/drivers/me/payouts (ledger payout entry, balance checked, idempotent by key) and admin POST /api/v1/admin/payouts/:payoutId/mark-paid.
- Frontend: Idempotency-Key generated/reused per user action (book, pay, cancel, driver status, payout) via shared api helper; customer cancel dialog states the fee before confirming; New Order shows outstanding-due banner with Pay due button; driver page shows wallet balance/ledger/payout request.
- Razorpay adapter file added (ackend/src/providers/adapters/razorpay.adapter.js) with createOrder, erifyCheckoutSignature, erifyWebhookSignature(rawBody), efund, etchPayment; activated by provider selection; env schema fail-fasts missing Razorpay keys when PAYMENT_PROVIDER=razorpay. No network in tests.

Verification (actual):
- Backend tests: 16 suites passed, 93 tests passed (up from 84 in 3b; +9). Phase 3b had dropped from 86 to 84 because the old direct customer confirm-payment path was replaced by webhook-driven flow and overlapping cases were consolidated; 3b.1 adds security/webhook/idempotency/refund/payout/razorpay coverage.
- Frontend tests: 6 files passed, 23 tests passed.
- Frontend builds: customer and driver builds passed.
- docker compose config --quiet (root): EXIT 0. docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production.example config --quiet: EXIT 0.
- 
pm run check:providers: 7/7 passed (mock/local).

Live scripted smoke (real app server + HTTP, every line):
- login/create online order/payment/webhook paid/picked up/delivered (paid)
- failed payment webhook -> retry (attempt 2) -> paid webhook
- replayed webhook ignored (replayed true)
- tampered webhook rejected (401 INVALID_WEBHOOK_SIGNATURE)
- COD delivered with cashCollected (paid)
- cancel after assignment (paid online) -> auto refund; COD cancel after assignment created due
- due blocked new booking (409 OUTSTANDING_DUE) -> settle created due payment -> signed webhook paid due -> booking unblocked
- driver wallet balance and payout request succeeded

Notes/assumptions:
- Delivery OTP was already issued to recipient phone via SMS_PROVIDER on assignment/pickup->delivery transitions (redacted in production by mock SMS provider); verified by existing flow/tests and live logs.
- Dues-settle endpoint is intentionally mock/non-prod gated per security instruction; real-mode due settlement would use a real provider checkout through the same payment+signed-webhook path.

## Phase 3c - Ratings, SOS, socket hardening, payout atomicity (fast-track)

What changed:
- Fix 1: cancel flow now reloads fresh order after auto-refund and persists cancellationFeePaise; paid-online post-assignment cancellation triggers refund (amount minus fee) and updates payment/refund fields (stale response fixed).
- Fix 2: payouts use atomic wallet guard (driver_wallets balance decremented with $gte condition) plus ledger entry; concurrent different-idempotency-key requests cannot overdraw.
- Fix 3: idempotency middleware persists response before sending (and keeps finish fallback), so fast retries don't rerun handler; same-key near-simultaneous requests are safe.
- Fix 4: fare totals rounded to whole rupees (100 paise) consistently; pricing test updated.
- Ratings: POST /orders/:orderId/rating (customer only, delivered only, 1-5 + optional comment, unique per order). Driver profile stores atingSum/ratingCount/ratingAverage (updated on rating).
- SOS/Issues: POST /orders/:orderId/issues (customer/driver of order, types sos/payment/driver_behaviour/other). Admin GET /admin/issues and PATCH /admin/issues/:id resolve with note. SOS emits socket event to dmins room and creates notification.
- Socket hardening: token expiry stored on socket; scheduled disconnect emits uth:expired. Sensitive events (order:subscribe, location:update) reload user from DB and re-check role; demoted/deleted users rejected. Frontend socket client handles uth:expired by refresh+reconnect.
- UI: customer rating form + SOS form on order detail; driver SOS form on order detail; cancel dialog states fee; wallet list/payout; idempotency key reuse for key actions.

Verification (actual):
- Backend tests: 17 suites passed, 99 tests passed (above 93). No tests deleted.
- Frontend tests: 6 files passed, 23 tests passed.
- Frontend builds: customer/driver passed.
- docker compose config (root/prod): EXIT 0.
- check:providers: 7/7 passed.

Known limits:
- Payout wallet is bootstrapped from ledger for legacy drivers; delivery/commission/cancel deltas are applied on new ledger inserts.
- Socket expiry/disconnect and demoted-user rejection covered by automated socket test; full browser manual E2E not rerun here.
- Cancel-fee live script showed refunded status in one run but did not surface fee field in log; code path sets fee and reloads fresh order (needs a focused live assertion if you want the exact line).

## Admin step (fast-track B) - bug fix + admin foundation

Bug fix:
- syncOrderPaymentSummary was mapping partially_refunded -> efunded and did not persist efundPaise; fixed to map to partially_refunded and persist efundPaise/refundRef. Order payment schema now supports partially_refunded and efundPaise.
- Corrected live cancel (paid online, assigned, before pickup): cancellationFeePaise=3000, payment.status=partially_refunded, payment.refundPaise=2300 (amount 5300 - fee 3000), ledger cancellation_compensation 2400 paise (platform retained 600).

Admin foundation:
- Added rontend/admin Vite app (port 5175, ite.admin.config.js, uild:admin) reusing shared auth/API; admin role guard.
- Added 
pm run seed:demo (idempotent) creating admin/customer/5 approved online drivers/seed delivered orders+payments+ratings+one open issue.
- Added focused cancel-refund tests (after-assignment fee+partial refund+80% compensation, pending full refund, no_driver_found full refund, pickup cancel rejected).

Known limits (scope):
- Full admin tables/charts/live-map/issues/refunds/pricing UI and some requested admin endpoints/devops wiring (CI/CD/deploy.sh/admin compose/Caddy) were not fully completed in this run; admin app is a buildable role-guarded foundation.

## Step B1 - Admin Backend (admin API foundation)

### What was added
- Admin-only, Zod/manual-validated paginated endpoints returning \{ success, data, meta }\:
  - \GET /admin/orders\ filters: \status, from, to, vehicleType, driverId, customerId, search\ (order number or recipient phone; regex-escaped). Newest first. Meta includes \	otal\, \	otalPages\.
  - \GET /admin/orders/:id\ detail: order (populated customer/driver) + payments, offers grouped by attempt, issues, ledger entries, rating.
  - \GET /admin/drivers\ filters: \pprovalStatus, online, vehicleType, search\ (name/email). \GET /admin/drivers/:id\ returns profile + doc metadata + rating + wallet balance.
  - \PATCH /admin/drivers/:id/approval\ requires \eason\ when rejected; preserves profile-completeness check on approval; writes \dmin_audit_logs\ entry (\who/when/before/after/reason\) and sends driver notification.
  - \GET /admin/payments\ (status/from/to) with order/customer summary. \GET /admin/payouts\ (status) reads ledger payout entries. Existing refund/mark-paid endpoints remain mounted.
  - \GET /admin/vehicle-types\, \PATCH /admin/vehicle-types/:key\ (non-negative numeric validation, \capacityKg>0\) persists override in \ehicle_type_configs\, applies in-memory override immediately, invalidates fare cache, writes audit log.
  - \GET /admin/audit-logs\ paginated.
  - \GET /admin/analytics/summary?from&to\ (default 14 days, capped 90 days) aggregation pipelines: ordersPerDay, revenuePerDay (paid/partially_refunded, rupees+paise), averageDeliveryMinutes, acceptanceRate, cancellationRate, activeDriversNow, ordersToday, revenueToday, openIssues.
  - \GET /admin/live\ (online approved drivers + active orders, limit 200 each).
  - \GET /admin/outbox\ paginated mock outbox (filter by channel/type).

### Data/audit design
- \AdminAuditLog\ model records admin action, entity, before/after snapshot, reason, timestamps.
- \VehicleTypeConfig\ stores fare overrides; \pricingCatalog\ merges overrides in-memory so pricing/quote/estimate uses new rates immediately.
- Added order indexes for admin filters (\createdAt\, status+createdAt, driver/customer/serviceType+createdAt) to support list/analytics queries.

### RBAC / validation
- All endpoints behind \uthenticate + authorize(admin)\; anonymous => 401, customer/driver => 403.
- Pagination clamped (page>=1, limit 1..100).
- Strict unknown-field rejection on driver approval and vehicle-type patch; numeric/range validation on fare config.

### Live check (seeded local DB)
- \seed:demo\ + admin login + endpoint calls: orders/payments/drivers/vehicle-types/audit/outbox/live/analytics all 200 with expected keys/meta.
- Analytics summary (seeded): ordersToday=1, revenueToday=600, openIssues=1, activeDriversNow=5, cancellationRate=0, ordersPerDayCount=5, revenuePerDayCount=1.
- Vehicle-type patch \	wo_wheeler.baseFare=55\ -> \/api/v1/pricing/quote\ returned \aseFare=55\ immediately.
- Order detail returned payments/offers/issues/ledger/rating keys (counts 1/0/1/1).

### Known limits
- Admin list endpoints use manual validation/clamping (not full Zod schemas on every query param) but enforce admin RBAC, max limit 100, and strict body checks on mutating endpoints.
- Vehicle-type overrides are merged in-memory and persisted in DB; a fresh process should load overrides on startup (in-memory merge currently applied on update path).
- No admin UI/compose/Caddy/CI wiring in this step (backend only).

## Step B2a - Admin UI (Orders/Issues + action contracts)

### What was built
- Admin UI (React + Vite, rontend/admin) with branded shell (sidebar/topbar, responsive) and pages:
  - **Drivers**: pending/approved/rejected tabs with counts, search/filter, review drawer, doc view, approve/reject (reason required) with audit history.
  - **Orders**: filterable/paginated list + detail page (timeline, customer/driver/route/fare/payment, offers grouped by attempt, issues, ledger). Actions: assign/reassign (approved+online same vehicle type), cancel (reason required), OTP override (purpose+reason), refund (amount <= refundable, reason required).
  - **Issues**: open/resolved/all filter, SOS highlighted/sorted first, resolve dialog with required note, order link, sidebar open-issue badge.
- Shared logic helpers extracted for testability (driverApprovals.logic.js, orderActions.logic.js, issues.logic.js).

### Why actions require reasons
- Cancel/OTP override/refund/driver-reject are operationally sensitive; reasons create an audit trail (and refund/cancel flows affect money/state). UI enforces min reason length and backend enforces validation/role checks.

### API contract note
- Cancel is PATCH /api/v1/orders/:orderId/cancel (not POST). Issue resolve is PATCH /api/v1/admin/issues/:issueId. Admin UI contract test asserts client uses correct method/path.

### Live check (HTTP, local backend on 5002)
- Admin login OK. Orders list total=26, filtered no_driver_found total=13. Order detail keys: order,payments,offers,offersByAttempt,issues,ledger,rating.
- Assigned approved online two_wheeler driver to LT-20261220-8SVFJ5 => 200 assigned.
- Cancelled LT-20261220-EQHY2A via PATCH cancel with reason => 200 cancelled (reason recorded).
- Resolved seeded SOS issue => 200 resolved with note.

## Step B2b - Admin UI (Charts, Live Map, Payments/Pricing/Outbox) + Dispatch Check

### Dispatch check (item 0)
- Cause of prior 
o_driver_found: seeded/demo drivers became stale (default DISPATCH_PRESENCE_TTL_SECONDS=90) and simulator did not refresh idle-driver presence.
- Fix: seedDemo keeps 5 approved drivers within 2km of MG Road pickup with fresh locationUpdatedAt and ctiveOrder=null; simulateDrivers.js refreshes driver presence (PATCH /api/v1/drivers/me/availability) at startup and every tick (supports SIMULATE_USE_SEED_DRIVERS=true).
- Real check (seed + simulator once, then new two_wheeler order near MG Road): order LT-20261220-W5F8XN created pending with 1 pending offer to Ravi Driver (not 
o_driver_found).

### What was built
- Dashboard: 7/14/30-day selector + plain SVG charts (orders/day bars, net revenue/day line INR, avg delivery minutes KPI) with labels/tooltips/empty/loading/responsive.
- Live map (/live, /map): Leaflet OSM map, online drivers colored by vehicle type, active order pickup/drop markers, 15s refresh + socket refresh (order:updated, order:location), issue toast with link on issue:created, legend + counts.
- Payments: status/date/pagination table, refund dialog (amount <= refundable, reason required). Payouts tab: mark paid with confirm.
- Pricing: editable per-vehicle fare table, inline validation (no negatives, capacity > 0), save per row (PATCH /admin/vehicle-types/:key), toast, last-changed-by audit line.
- Outbox: paginated SMS/email list, type filter, copy button.

### Live check (HTTP, local backend 5002)
- seed:demo OK. admin login 200.
- analytics summary: ordersToday=16 revenueToday=0 activeDriversNow=5 openIssues=0 acceptanceRate=47.62 cancellationRate=11.11 avgDeliveryMinutes=44 ordersPerDayPoints=11 revenuePerDayPoints=10.
- /admin/live: drivers=5 activeOrders=2.
- price edit two_wheeler baseFare 30->35 (PATCH 200), new quote (customer) baseFare=35 total=104 INR.
- payout marked paid: payout 6b27c6d995ed7d08ecd2b63e requested -> 200 meta.status=paid.

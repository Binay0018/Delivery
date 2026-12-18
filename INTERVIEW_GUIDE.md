# LiveTrack — README & Interview Guide

LiveTrack is a real-time delivery tracking platform built in **5 days × 2 hours/day** as a fresher full-stack portfolio project.

**Stack:** React + Vite (customer and driver apps), Node.js + Express, MongoDB, Socket.io, Redis, Docker + Docker Compose, Leaflet/OpenStreetMap, JWT auth, Zod, Jest, GitHub Actions.

This file is both the project README and my interview preparation guide. A new section is appended at the end of every day with:

- What was built and how to run/test it
- Concepts explained simply, then in depth
- Likely interview questions with strong sample answers
- Trade-offs and "why I chose X over Y"
- Scaling and failure scenarios
- Mermaid diagrams

> **Day 1 status:** Foundation only. Auth, RBAC, MongoDB models, error handling, tests, and the Docker foundation are implemented. Orders, live GPS, Socket.io, and Redis integration are intentionally **not** built yet.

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
- Dockerfile + `docker-compose.yml` with `api`, `mongo`, and `redis` services, health checks, persistent volumes, and a user-defined bridge network. Redis is started now but not used by the API until Days 3–4.
- Jest + Supertest integration tests: **24 passing tests** across app foundation, auth, and RBAC.
- Seed script for the first admin.

### 2. Project structure

```text
Delivery/
├── .dockerignore
├── .env.example              # committed template (safe dev defaults)
├── .env                      # your local secrets (gitignored)
├── .gitignore
├── Dockerfile
├── docker-compose.yml
├── jest.config.js
├── package.json
├── package-lock.json         # commit this: Docker runs `npm ci`
├── INTERVIEW_GUIDE.md
├── scripts/
│   └── seedAdmin.js
├── src/
│   ├── app.js                # Express app: middleware, routes, error handling
│   ├── server.js             # process bootstrap, DB connect, graceful shutdown
│   ├── config/
│   │   ├── db.js
│   │   └── env.js            # Zod-validated environment variables
│   ├── constants/
│   │   └── roles.js
│   ├── controllers/
│   │   ├── admin.controller.js
│   │   └── auth.controller.js
│   ├── middleware/
│   │   ├── auth.middleware.js
│   │   ├── error.middleware.js
│   │   └── validate.middleware.js
│   ├── models/
│   │   ├── refreshToken.model.js
│   │   └── user.model.js
│   ├── routes/
│   │   ├── admin.routes.js
│   │   ├── auth.routes.js
│   │   ├── health.routes.js
│   │   └── index.js
│   ├── services/
│   │   ├── admin.service.js
│   │   ├── auth.service.js
│   │   └── token.service.js
│   ├── utils/
│   │   ├── ApiError.js
│   │   └── authCookies.js
│   └── validators/
│       ├── admin.validator.js
│       └── auth.validator.js
└── tests/
    ├── setupEnv.js
    ├── app.test.js
    ├── auth.test.js
    ├── rbac.test.js
    └── helpers/
        ├── db.js
        └── http.js
```

### 3. Running the project

#### Option A — Local Node development

Prerequisites: Node.js 22+ (tested on Node 24; Helmet 9 requires Node 22+), MongoDB running on `127.0.0.1:27017`.

```powershell
# 1. Install dependencies
npm install

# 2. Create local env file (already created in this workspace; never commit it)
Copy-Item .env.example .env

# 3. Create the first admin from ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD
npm run seed:admin

# 4. Start API with auto-restart on file changes
npm run dev
```

The API is available at `http://localhost:4000/api/v1`.

#### Option B — Docker Compose (API + MongoDB + Redis)

```powershell
# Build and start all services in the background
docker compose up -d --build

# Create the admin inside the API container (reads ADMIN_* from .env)
docker compose exec api npm run seed:admin

# Check container health
docker compose ps
docker compose logs -f api

# Stop containers (keeps data volumes)
docker compose down

# Stop containers AND delete database/Redis volumes
docker compose down -v
```

Notes:

- Only the API is published to the host: `http://localhost:4000`.
- MongoDB and Redis are reachable only inside the Compose network as `mongo:27017` and `redis:6379`.
  This avoids port conflicts with a locally installed MongoDB and is closer to production.
- The Compose stack is a **local development stack**. It uses default dev secrets, no MongoDB auth, no Redis auth, and no TLS. Do not expose it to the internet as-is.

#### Environment variables

| Variable | Purpose | Default / example |
|---|---|---|
| `NODE_ENV` | Runtime mode | `development` |
| `PORT` | API port | `4000` |
| `MONGO_URI` | MongoDB connection string (local dev/tests) | `mongodb://127.0.0.1:27017/livetrack` |
| `JWT_ACCESS_SECRET` | HMAC secret for access tokens (min 32 chars) | dev-only example in `.env.example` |
| `JWT_ACCESS_EXPIRES_IN` | Access token lifetime | `15m` |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `iss` / `aud` claims, verified on every request | `livetrack-api` / `livetrack-clients` |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh token lifetime | `7` |
| `BCRYPT_ROUNDS` | bcrypt cost factor (4–15) | `12` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | `http://localhost:5173,http://localhost:5174` |
| `COOKIE_SECURE` | Send refresh cookie only over HTTPS | `false` locally, `true` in production |
| `COOKIE_SAME_SITE` | CSRF protection level for the cookie | `lax` |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Seed script only | dev values in `.env.example` |

In Compose, `MONGO_URI` is overridden to `mongodb://mongo:27017/livetrack`, and `.env` values are interpolated into the `api` service's `environment`.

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

MongoDB must be running locally on `127.0.0.1:27017` (already running as a Windows service in this workspace). The test suite uses its own database, `livetrack_test`, drops it between test files, and refuses to run unless the database name ends with `_test`.

```powershell
npm test
```

Expected result:

```text
Test Suites: 3 passed, 3 total
Tests:       24 passed, 24 total
```

If you do not have MongoDB installed locally, start a throwaway one:

```powershell
docker run --rm -d --name livetrack-test-mongo -p 27017:27017 mongo:8.0
npm test
docker stop livetrack-test-mongo
```

What the tests cover:

- **`tests/app.test.js`** — health endpoint, security headers, 404 shape, malformed JSON, oversized body, CORS allow/deny.
- **`tests/auth.test.js`** — registration, email normalization and duplicates, rejected admin self-registration and mass-assignment attempts, password hashing, login with generic errors, JWT claims, `/me`, expired/missing/invalid access tokens, refresh rotation, old-token replay revokes the family, two concurrent refreshes with the same token (at most one succeeds, no active token remains), separate sessions stay isolated, missing/unknown/expired refresh tokens, logout idempotency.
- **`tests/rbac.test.js`** — 401 vs 403, admin-only list, role filter, pagination, strict query validation, immediate role-change effect on existing access tokens, self-demotion guard, invalid IDs.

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
$adminBody = @{ email = 'admin@livetrack.dev'; password = 'Admin@12345' } | ConvertTo-Json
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
docker compose exec mongo mongosh livetrack --eval "db.users.find({}, { name: 1, email: 1, role: 1, passwordHash: 1 }).pretty()"
docker compose exec mongo mongosh livetrack --eval "db.refreshtokens.find({}, { tokenHash: 1, familyId: 1, revokedAt: 1, expiresAt: 1 }).pretty()"
```

You should see `passwordHash` as a bcrypt string (e.g. `$2b$12$...`) and `tokenHash` as a 64-character SHA-256 hex string, never the raw refresh token.

### 6. What to commit after Day 1

Commit everything except secrets and generated folders:

```powershell
git init   # only if this folder is not a Git repository yet
git add .env.example .gitignore .dockerignore Dockerfile docker-compose.yml package.json package-lock.json jest.config.js src scripts tests INTERVIEW_GUIDE.md
git commit -m "feat(day1): scaffold API with JWT auth, refresh rotation, RBAC and Docker"
```

Commit:

- `package.json` **and** `package-lock.json` (Docker runs `npm ci`; reproducible installs need the lockfile)
- `src/`, `scripts/`, `tests/`
- `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.gitignore`
- `.env.example`
- `INTERVIEW_GUIDE.md`

Do **not** commit:

- `.env` (real secrets; already in `.gitignore`)
- `node_modules/`
- `coverage/`, logs

### 7. Architecture diagrams

#### Day 1 deployment view

```mermaid
flowchart LR
    Client["curl / Postman / future React apps"] -->|"host port 4000"| API["api (Express 5, Node 24)"]
    subgraph Net["livetrack_net (user-defined Docker bridge network)"]
        API -->|"mongodb://mongo:27017/livetrack"| Mongo[("mongo (MongoDB 8)")]
        API -.->|"not connected yet: Days 3-4"| Redis[("redis (Redis 7.4)")]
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
- `dotenv` loads `.env` into `process.env` for local development. It does **not** override variables that already exist, so Docker, CI, and tests stay in control.
- Zod parses strings from the environment (`PORT`, `BCRYPT_ROUNDS`, booleans) into typed values and applies constraints (`min(32)` on the JWT secret, enum for `COOKIE_SAME_SITE`, cross-field rule requiring `COOKIE_SECURE=true` when `SameSite=None`).
- `Object.freeze(parsed.data)` prevents accidental mutation at runtime.
- Secrets belong in environment variables or a secrets manager, never in Git. `.env` is ignored and only `.env.example` is committed.
- Docker Compose interpolates `${VARS}` from `.env` into the `api` service. Variables in `.env` are **not** automatically visible inside containers unless listed under `environment` or `env_file`.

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
- Roles are constants in `src/constants/roles.js` and enforced at three layers: Zod (public registration only allows `customer`/`driver`), Mongoose enum (database rejects unknown roles), and route middleware (`authorize(ROLES.ADMIN)`).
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
- **Not done yet (honest gaps):** rate limiting (Day 4 with Redis), email verification, password reset, MFA, account lockout, audit logging, HTTPS termination. Mention them as production hardening, not as if they exist.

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
- Build context excludes `.env`, `node_modules`, tests, and docs via `.dockerignore` — faster builds and no secrets copied into the image.
- Layer caching: `COPY package*.json` + `npm ci` runs before `COPY src`, so code changes do not reinstall dependencies.
- We did not add a multi-stage build because this JavaScript API has no compile step; there is nothing to compile and discard. A multi-stage build would make sense with TypeScript or a frontend `vite build`. We could still use `npm ci --omit=dev` in a builder stage and copy only production artifacts; for Day 1, single-stage keeps the Dockerfile readable.

#### 8.11 Docker Compose networking, volumes, and health checks

**Simply:** Compose starts several containers on one private network. Containers talk to each other using **service names** as hostnames. Only ports you publish are reachable from your laptop.

**In depth:**
- Compose creates a user-defined bridge network, `livetrack_net`. Docker's embedded DNS lets the API resolve `mongo` and `redis` to their container IPs.
- Inside the API container, `MONGO_URI` is `mongodb://mongo:27017/livetrack`. On the host, local development `.env` uses `mongodb://127.0.0.1:27017/livetrack`. Same code, different config.
- **`ports` vs internal network:** `api` publishes `${PORT:-4000}:4000` (host port → container port). `mongo` and `redis` publish nothing. That is deliberate: databases should not be publicly exposed, and not publishing 27017 avoids a conflict with the MongoDB service already running on this machine.
- **Volumes:** `mongo_data` mounts at `/data/db`, `redis_data` at `/data`. Containers can be recreated without losing data. `docker compose down` keeps volumes; `docker compose down -v` deletes them.
- **`depends_on` with `condition: service_healthy`:** the API starts only after MongoDB and Redis health checks pass. A plain `depends_on` only waits for container start, not readiness. Health checks: `mongosh --eval "db.adminCommand('ping').ok"` and `redis-cli ping`. The API image has its own `HEALTHCHECK` calling `/api/v1/health`.
- Compose reads `.env` for `${VAR}` interpolation. It does not automatically inject all `.env` entries into the container; the `api` service lists them explicitly. `MONGO_URI` is hard-overridden to the service name.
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

"A VM virtualizes hardware and runs its own guest kernel, so it is heavier and more strongly isolated. A container is an isolated process using Linux namespaces and cgroups on the shared host kernel, so it starts fast and is small, but the kernel is a shared security boundary — hence non-root users, minimal images, and no secrets baked into layers. In Compose, all services join the user-defined bridge network `livetrack_net`. Docker's embedded DNS resolves service names, so the API connects to `mongo:27017`; on the host, local dev connects to `127.0.0.1:27017`. Only port 4000 is published for the API. I intentionally did not publish 27017 or 6379 because databases should stay on the private network, and it also avoids conflicting with the MongoDB already installed on this machine. Health checks plus `depends_on: condition: service_healthy` control startup order, and named volumes persist database files. This is a dev stack; production would add authentication, TLS, secrets management, and likely a managed database."

#### Q7. How do you handle errors consistently in Express without leaking internals?

**Sample answer:**

"I use a central error-handling middleware registered last. Expected failures throw an `ApiError` with an HTTP status, a stable code like `EMAIL_ALREADY_EXISTS`, a safe message, and optional details. The handler also normalizes framework errors — Zod issues, Mongoose validation, bad ObjectIds, duplicate-key 11000, malformed JSON, oversized payloads, and JWT errors. Every response has the same `{ success: false, error: { code, message, details? } }` shape. Anything unrecognized becomes a generic 500, logged server-side; stack traces are never sent in production. Express 5 forwards rejected promises from async handlers automatically. A subtle one: the unique index can still reject a duplicate email even after my `exists` check, so I catch `11000` in the service and convert it to the same 409."

#### Q8. How did you test this, and what would you add before calling it production-ready?

**Sample answer:**

"I used Jest with Supertest against the real Express app and a real MongoDB test database, because unique and TTL indexes are part of the behavior I want to verify. The setup runs before app imports, overrides env vars, requires `NODE_ENV=test` and a database name ending in `_test`, drops the test database per file, and rebuilds indexes. I test the happy paths and the security-relevant failures: duplicate email, role escalation attempts, 401 vs 403, refresh rotation, replay revoking the family, session isolation, expired tokens, logout idempotency, and immediate role-change behavior. Tests use bcrypt cost 4 for speed. Before production I would add rate limiting on auth endpoints, email verification, password reset with single-use tokens, account lockout/breach-password checks, audit logs, HTTPS and secure cookies, secret rotation, refresh-token cleanup metrics, integration tests in GitHub Actions, and observability — structured logs, metrics, and tracing. I would also reconsider storing user lookups in Redis to reduce DB reads under load."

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
| Tests | Real MongoDB (`livetrack_test`) | `mongodb-memory-server` or mocks | Exercises real unique indexes, `findOneAndUpdate`, TTL index setup; no binary download | Tests require a MongoDB reachable at 127.0.0.1:27017 or `TEST_MONGO_URI` |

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

- **bcrypt is CPU-bound.** Login/register throughput is limited by hashing cost; Node's main thread can be blocked by bcryptjs. Mitigations: rate limiting, worker threads or a native/offloaded hasher, capacity planning, and never lowering rounds below a safe threshold just for throughput. The heavy 100k-driver load later is location updates, not password logins — handled in Days 3–4 with Redis and Socket.io.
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
- [x] `npm test` passes: 3 suites, 24 tests
- [x] Docker image builds and all three Compose services report healthy
- [x] `docker compose exec api npm run seed:admin` works
- [x] Register/login/refresh/me/logout work against the Dockerized API
- [x] Customer/driver get 403 on `/api/v1/admin/users`; admin gets 200
- [x] `.env` is not tracked by Git
- [x] `INTERVIEW_GUIDE.md` includes Day 1 concepts, Q&A, trade-offs, scaling, and diagrams

**Next (not started): Day 2 — Order model and state machine.** Say `Start Day 2` when you are ready.

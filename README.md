# BhejoDost — Real-Time Delivery Tracking Platform

BhejoDost is a full-stack delivery tracking platform. Customers place delivery orders, an admin assigns them to drivers, and drivers share their live GPS location so customers can watch the delivery move on a map in real time.

It was built as a fresher full-stack portfolio project, with a focus on production-style concerns: secure authentication, role and ownership checks, a real-time layer that scales across instances, rate limiting, caching, tests, CI/CD and a deployable container stack.

> **Status:** The application, tests, CI/CD pipelines and production deployment stack are complete and verified locally. A live cloud rollout has not been performed yet (see [Deployment](#deployment)).

<!-- Add screenshots or a short GIF of live tracking here -->
<!-- ![Live tracking demo](docs/demo.gif) -->

---

## Table of contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Order lifecycle](#order-lifecycle)
- [Real-time protocol](#real-time-protocol)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Testing](#testing)
- [CI/CD](#cicd)
- [Deployment](#deployment)
- [Security](#security)
- [Design decisions and trade-offs](#design-decisions-and-trade-offs)
- [Known limitations and roadmap](#known-limitations-and-roadmap)
- [Author](#author)

---

## Features

**Authentication and access control**
- Register and login with bcrypt-hashed passwords
- Short-lived JWT access tokens (15 minutes) and opaque refresh tokens (7 days) in an `HttpOnly` cookie
- Refresh token **rotation**, token **families** and **reuse detection**: replaying an old refresh token revokes that login session
- Role-based access control (`customer`, `driver`, `admin`) plus per-resource **ownership checks**
- Admins are created by a seed script or promoted by another admin, never through public registration

**Orders**
- Customers create, list, view and cancel their own orders
- Admins assign pending orders to drivers and can view or cancel any non-terminal order
- Drivers see only their assigned orders and advance them through the delivery lifecycle
- Server-enforced state machine; illegal transitions return `409`
- Race-safe updates using conditional atomic writes

**Live tracking**
- Drivers share GPS from the browser over Socket.IO, with a REST fallback
- Customers see the driver's position update live on a Leaflet / OpenStreetMap map
- Latest-location snapshot plus location history (GeoJSON, 2dsphere index, TTL retention)
- Admin endpoint for a live map of all driver locations

**Platform features**
- Socket.IO Redis adapter so events reach clients on any API instance
- Redis-backed atomic rate limiting (Lua script) with an in-memory fallback
- Cache-aside caching for order detail and latest location, with authorization re-checked on every cache hit
- Persistent notifications (stored in MongoDB, pushed live over sockets)
- Redis is optional in local development: the API degrades gracefully without it

**Frontend**
- Separate **customer** and **driver** React apps sharing a common module layer
- Access token kept in memory only, with single-flight token refresh
- Role guards, live order timeline, notification bell and session restore on page reload

---

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Node.js, Express 5, Mongoose |
| Database | MongoDB |
| Real-time | Socket.IO, `@socket.io/redis-adapter` |
| Cache / rate limiting | Redis |
| Validation | Zod |
| Auth | JWT (HS256), bcryptjs, refresh token rotation |
| Frontend | React, Vite, Leaflet, OpenStreetMap |
| Testing | Jest, Supertest, socket.io-client; frontend unit tests |
| Containers | Docker, Docker Compose, Nginx |
| Reverse proxy (production) | Caddy (automatic HTTPS) |
| CI/CD | GitHub Actions, GitHub Container Registry (GHCR) |

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        C["Customer app (React)"]
        D["Driver app (React)"]
    end

    C -->|"REST + WebSocket"| API
    D -->|"REST + WebSocket"| API

    subgraph Backend
        API["Express API + Socket.IO"]
        API --> Mongo[("MongoDB<br/>users, orders,<br/>locations, notifications")]
        API --> Redis[("Redis<br/>pub/sub, cache,<br/>rate limits")]
    end
```

**Layered backend:** `routes → controllers → services → models`. Controllers handle HTTP only, services hold business rules, and an internal event bus (`orderEvents`) decouples the order logic from Socket.IO so notifications and live updates are added by listening to events.

### Location update flow

```mermaid
sequenceDiagram
    autonumber
    participant D as Driver app
    participant A as API instance A
    participant R as Redis
    participant B as API instance B
    participant C as Customer app

    D->>A: location:update (socket, JWT-authenticated)
    A->>A: Validate driver owns the order and status is trackable
    A->>A: Rate limit (shared per-driver key)
    A->>A: Save snapshot + history, invalidate cache
    A->>R: Publish order:location
    R->>B: Deliver to other instances
    B->>C: order:location (customer in the order room)
```

### Authentication flow

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as API
    participant M as MongoDB

    C->>A: POST /auth/login
    A-->>C: access token (JSON) + refresh token (HttpOnly cookie)
    Note over C,A: Access token expires after 15 minutes
    C->>A: POST /auth/refresh (cookie)
    A->>M: Atomically claim the active refresh token
    A->>M: Insert new token in the same family
    A-->>C: New access token + rotated cookie
    Note over C,A: An old token is replayed
    C->>A: POST /auth/refresh (old cookie)
    A->>M: Token already used: revoke the whole family
    A-->>C: 401 INVALID_REFRESH_TOKEN
```

---

## Order lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> assigned: admin assigns driver
    assigned --> picked_up: driver
    picked_up --> in_transit: driver
    in_transit --> delivered: driver
    pending --> cancelled
    assigned --> cancelled
    delivered --> [*]
    cancelled --> [*]
```

| Role | Can do |
|---|---|
| Customer | Create orders; list, view and cancel their own orders (before pickup) |
| Driver | List and view assigned orders; advance `assigned → picked_up → in_transit → delivered`; share location |
| Admin | List and view all orders; assign pending orders; cancel non-terminal orders; view all driver locations |

- Illegal transitions return `409 INVALID_ORDER_STATUS_TRANSITION`
- Access to someone else's order returns `403 ORDER_ACCESS_DENIED`
- Location updates are accepted only while the order is `assigned`, `picked_up` or `in_transit` (otherwise `409 ORDER_NOT_TRACKABLE`)
- Order numbers use the format `LT-YYYYMMDD-XXXXXX` (unique index with collision retry)

---

## Real-time protocol

Connect with `auth: { token }` or an `Authorization: Bearer <token>` header. Connections without a valid access token are rejected at the handshake.

**Client → server (with acknowledgements)**

| Event | Purpose |
|---|---|
| `order:subscribe` | Join an order's room (authorized: owner, assigned driver or admin) |
| `order:unsubscribe` | Leave an order's room |
| `location:update` | Assigned driver publishes GPS coordinates |

**Server → client**

| Event | Purpose |
|---|---|
| `order:updated` | Order lifecycle change (`created`, `assigned`, `status_updated`, `cancelled`) |
| `order:location` | New driver location for a subscribed order |
| `notification:new` | New persistent notification |

**Rooms:** `user:<id>` and `admins` are joined automatically; `order:<id>` requires an authorized subscribe.

---

## API reference

Base URL: `/api/v1`. Every response uses `{ "success": true, "data": ... }` or `{ "success": false, "error": { "code", "message", "details?" } }`.

| Area | Method | Endpoint | Access |
|---|---|---|---|
| Health | GET | `/health` | Public (reports MongoDB and Redis status) |
| Auth | POST | `/auth/register` | Public (customer or driver only) |
| Auth | POST | `/auth/login` | Public |
| Auth | POST | `/auth/refresh` | Refresh cookie |
| Auth | POST | `/auth/logout` | Refresh cookie |
| Auth | GET | `/auth/me` | Authenticated |
| Admin | GET | `/admin/users?role=&page=&limit=` | Admin |
| Admin | PATCH | `/admin/users/:userId/role` | Admin |
| Admin | GET | `/admin/driver-locations?limit=` | Admin |
| Orders | POST | `/orders` | Customer |
| Orders | GET | `/orders?status=&page=&limit=` | Authenticated (role-scoped) |
| Orders | GET | `/orders/:orderId` | Owner, assigned driver, admin |
| Orders | PATCH | `/orders/:orderId/assign` | Admin |
| Orders | PATCH | `/orders/:orderId/status` | Assigned driver, admin |
| Orders | PATCH | `/orders/:orderId/cancel` | Owner, admin |
| Tracking | POST | `/orders/:orderId/location` | Assigned driver |
| Tracking | GET | `/orders/:orderId/location` | Owner, assigned driver, admin |
| Tracking | GET | `/orders/:orderId/location/history?limit=` | Owner, assigned driver, admin |
| Notifications | GET | `/notifications` | Authenticated |
| Notifications | PATCH | `/notifications/:notificationId/read` | Authenticated |
| Notifications | PATCH | `/notifications/read-all` | Authenticated |

Rate-limited endpoints return `429 TOO_MANY_REQUESTS` with `Retry-After` and `RateLimit-*` headers.

---

## Project structure

```text
Delivery/
├── src/                      # Express API
│   ├── config/               # env validation (Zod), MongoDB, Redis
│   ├── constants/            # roles, order statuses and transitions
│   ├── controllers/
│   ├── events/               # internal order event bus
│   ├── middleware/           # auth, validation, rate limiting, errors
│   ├── models/               # User, RefreshToken, Order, LocationPing, DriverLocation, Notification
│   ├── realtime/             # Socket.IO server, auth, rooms, handlers
│   ├── routes/
│   ├── services/             # business logic
│   ├── utils/
│   └── validators/           # Zod schemas
├── frontend/
│   ├── customer/             # customer app
│   ├── driver/               # driver app
│   └── src/shared/           # auth, sockets, hooks, map, styles
├── tests/                    # Jest + Supertest API tests
├── scripts/                  # seedAdmin.js, verifyRedis.js
├── deploy/                   # production Compose, Caddyfile, scripts, runbook
├── .github/workflows/        # ci.yml, cd.yml, deploy.yml
├── Dockerfile
├── docker-compose.yml        # local development stack
└── INTERVIEW_GUIDE.md        # concepts, Q&A and trade-offs, day by day
```

---

## Getting started

### Prerequisites

- Node.js 22 or newer
- MongoDB running on `127.0.0.1:27017` (or use the Docker option below)
- Redis (optional locally; the API falls back to in-memory behavior)
- Docker Desktop (optional, for the Compose stack)

### Option A: Run locally (one command)

```powershell
# 1. Install dependencies (root + backend + frontend)
npm install
npm --prefix backend install
npm --prefix frontend install

# 2. Start everything: API, driver simulator and all three apps.
#    --seed also loads demo data (drivers, orders, dashboards).
npm run dev:all -- --seed

# 3. Stop everything when done
npm run stop:all
```

| Service | URL |
|---|---|
| API | http://localhost:5002/api/v1 (health: `/health`) |
| Customer app | http://localhost:5173 |
| Driver app | http://localhost:5174 |
| Admin app | http://localhost:5175 |

**Demo logins** (after `--seed`; password `Password123`):

| Role | Email |
|---|---|
| Admin | `admin@bhejodost.com` |
| Customer | `customer@bhejodost.com` |
| Drivers | `driver1@bhejodost.com` .. `driver5@bhejodost.com` |
| Pending drivers | `pending1@bhejodost.com` .. `pending4@bhejodost.com` (pending4 is missing a document) |

Individual shortcuts also exist: `npm run dev:backend`, `npm run dev:customer`, `npm run dev:driver`, `npm run dev:admin`, `npm run simulate:drivers`.

**Driver simulator modes** (access tokens refresh automatically when they expire):
- **Manual (default)**: `npm run dev:all -- --seed` (or `npm run simulate:drivers`) keeps demo drivers online and refreshes their presence, leaving offers pending so you can accept/drive orders yourself in the browser.
- **Auto-accept (hands-free demo)**: `npm run dev:all -- --seed --auto-accept` (or `npm run simulate:drivers -- --auto-accept`) accepts pending offers after 3 seconds and advances orders through pickup, in-transit (real driver flow), and delivery using the logged OTP-less admin override for OTP-gated steps.

**API smoke test** (needs the stack above running): `npm run smoke` - it drives a full order lifecycle (dispatch, OTP, payment webhook, wallet, admin) and prints PASS/FAIL per check.

**Browser E2E test** (needs the stack above running; install Chromium once with `npx playwright install chromium`): `npm run test:e2e` - drives customer, driver, and admin in separate Playwright browser contexts and saves screenshots to `e2e/screenshots/`.

**LAN access:** the Vite apps listen on all interfaces (`server.host: true`). In development (`NODE_ENV=development`), the backend CORS allowlist (HTTP + Socket.IO) automatically accepts RFC-1918 LAN IPv4 origins (`10.x.x.x`, `172.16-31.x.x`, `192.168.x.x`) on Vite ports `5173`, `5174`, and `5175`, and the frontend dev config automatically rewrites a loopback `VITE_API_URL`/`VITE_SOCKET_URL` host to match `window.location.hostname`. So opening any `Network:` URL printed by Vite works from the same PC or a phone on the same Wi-Fi (including `SameSite=Lax` refresh cookies). In production, `CORS_ORIGINS` remains a strict explicit allowlist with no dev or LAN defaults.

Optional Redis for the full real-time setup:

```bash
docker run -d --name bhejodost-redis -p 6379:6379 redis:7.4
# then set REDIS_URL=redis://127.0.0.1:6379 in .env
```

### Option B: Docker Compose

```bash
docker compose up -d --build
docker compose exec api npm run seed:admin
```

| Service | URL |
|---|---|
| API | http://localhost:4000 |
| Customer app | http://localhost:5173 |
| Driver app | http://localhost:5174 |

```bash
docker compose logs -f api   # follow API logs
docker compose down          # stop, keep data
docker compose down -v       # stop and delete data volumes
```

### Try the full flow

1. Open the customer app and register as a **customer**; create an order.
2. In a different browser (or a private window), open the driver app and register as a **driver**.
3. Log in as the seeded admin through the API and assign the order to the driver (`PATCH /orders/:orderId/assign`).
4. In the driver app, open the delivery and start sharing GPS (allow the browser location permission).
5. Watch the customer's map update live, then move the order through its statuses.

---

## Environment variables

Copy `.env.example` to `.env`. The API validates its environment at startup and refuses to run with a missing or invalid configuration.

| Variable | Purpose |
|---|---|
| `NODE_ENV`, `PORT` | Runtime mode and API port (default `4000`) |
| `MONGO_URI` | MongoDB connection string |
| `JWT_ACCESS_SECRET` | HMAC secret for access tokens (at least 32 characters) |
| `JWT_ACCESS_EXPIRES_IN` | Access token lifetime (default `15m`) |
| `JWT_ISSUER`, `JWT_AUDIENCE` | Claims verified on every request |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh token lifetime (default `7`) |
| `BCRYPT_ROUNDS` | bcrypt cost factor |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins |
| `COOKIE_SECURE`, `COOKIE_SAME_SITE` | Refresh cookie flags (`COOKIE_SECURE=true` in production) |
| `REDIS_URL`, `REDIS_REQUIRED` | Enable Redis; `REDIS_REQUIRED=true` fails startup if Redis is unavailable |
| `TRUST_PROXY` | Set when running behind a reverse proxy so client IPs are correct |
| `LOCATION_RETENTION_DAYS` | How long location history is kept |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Used only by the seed script |

> **Never commit `.env`.** Only `.env.example` (placeholders and safe dev defaults) belongs in Git. Use strong, unique secrets in any deployed environment.

---

## Testing

```bash
npm test                    # API: Jest + Supertest against a real MongoDB test database
cd frontend && npm test     # frontend unit tests
npm run verify:redis        # starts two API instances against real Redis and checks
                            # cross-instance delivery, shared cache invalidation and shared rate limits
```

- API tests use a separate database whose name must end in `_test`, so development data is never touched.
- Coverage includes authentication and refresh-token replay, concurrent refresh, RBAC and ownership, the order state machine, concurrent assignment, Socket.IO authorization and broadcasting, rate limiting, caching and notifications.
- Current results: **128 API tests** and **79 frontend tests** passing.

---

## CI/CD

| Workflow | Trigger | What it does |
|---|---|---|
| `ci.yml` | Push and pull request | Runs API and frontend tests with MongoDB and Redis service containers; validates the production Compose file, Caddyfile and deployment scripts |
| `cd.yml` | Version tag (`v*`) or manual | Builds and publishes API and frontend images to GHCR |
| `deploy.yml` | Manual | Promotes a chosen image tag to a staging or production GitHub Environment over SSH |

---

## Deployment

The `deploy/` folder contains a provider-agnostic **single-VM production stack**:

- `docker-compose.prod.yml`: pulls immutable GHCR images; MongoDB with authentication and a volume; Redis with a password and AOF persistence; health checks, restart policies and log rotation
- `Caddyfile`: automatic HTTPS for `api.`, `app.` and `driver.` subdomains, WebSocket proxying and security headers
- `vm-setup.sh`: bootstraps Docker, a firewall and a deploy user on Ubuntu or Debian
- `deploy.sh`: validates config, pulls the exact tag, starts the stack and runs HTTPS smoke checks (API health, database, Redis, SPA routes, CORS)
- `backup.sh`: validated `mongodump` backups with retention
- `README.md`: the full operator runbook

Only Caddy publishes ports 80 and 443; the API, web apps, MongoDB and Redis stay on the internal network.

**To go live:** provision a VM and DNS records for the three subdomains, run `vm-setup.sh`, create `.env.production` on the server, set the GitHub variables and environment secrets, tag a release, then run the deploy workflow. Follow [`deploy/README.md`](deploy/README.md) for exact commands.

> The production stack has been verified locally with a production-style Compose run. A live cloud deployment is the remaining step.

---

## Security

- Passwords hashed with bcrypt; password hashes are never returned or selected by default
- Short-lived access JWTs with algorithm allowlist, issuer, audience and token-type checks
- Refresh tokens are random, stored only as SHA-256 hashes, rotated on every use, and grouped in families with reuse detection
- Refresh cookie is `HttpOnly`, `SameSite`, path-scoped and `Secure` in production
- The user is reloaded on each request, so role changes and deletions apply immediately
- Strict Zod validation rejects unknown fields (mass-assignment protection); 10 KB JSON body limit
- Helmet security headers and a strict CORS allowlist
- Authorization is checked at socket subscribe time, on every location update, and on every cache hit
- Rate limits on authentication endpoints and on GPS updates (one shared key per driver across REST and sockets)
- Generic 500 responses; internal errors are logged server-side only

---

## Design decisions and trade-offs

| Decision | Chosen | Why | Trade-off |
|---|---|---|---|
| Access token | Short-lived JWT | Stateless verification, easy to scale | Revocation waits for token expiry |
| Refresh token | Opaque token, hashed in DB, rotated | Revocable and replay-detectable | Extra database writes |
| Reuse detection | Revoke the whole token family | Limits the damage of a stolen token | Parallel refreshes look like theft, so the client uses single-flight refresh |
| Role source | Reload the user on each request | Role changes apply immediately | One extra database read per request |
| Real-time scaling | Socket.IO Redis adapter | Events reach clients on any instance | Pub/sub is at-most-once, so notifications are also stored in MongoDB |
| Rate limiting | Redis Lua fixed window | Atomic and shared across instances | Allows brief bursts at window edges; falls back to per-instance counting without Redis |
| Location storage | Latest snapshot plus history | Fast "where is the driver now" reads | Two collections to maintain |
| Caching | Cache-aside, authorization on every hit | Faster reads without leaking data | Short TTLs needed to bound stale data |
| Frontend | Two apps with shared modules | Simple per-role UI, independent deploys | Some duplication |
| Production hosting | Single VM with Caddy | Cheap, simple, automatic HTTPS | Single point of failure |

A day-by-day breakdown with interview Q&A lives in [`INTERVIEW_GUIDE.md`](INTERVIEW_GUIDE.md).

---

## Known limitations and roadmap

- No email verification, password reset, MFA or account lockout
- The access token is checked once per socket handshake; long-lived sockets rely on reconnecting with a fresh token
- No per-request user cache yet, so each authenticated request reads the user from MongoDB
- Single-VM deployment with no automatic failover
- Roadmap ideas: managed MongoDB and Redis, multiple API instances behind a load balancer, ETA calculation and route display, push notifications, an admin dashboard, and observability (structured logs, metrics, tracing)

---

## Author

**Binay Kumar Pal**

- GitHub: [Binay0018](https://github.com/Binay0018)
- LinkedIn: [binay-kumar-pal-000426269](https://www.linkedin.com/in/binay-kumar-pal-000426269)

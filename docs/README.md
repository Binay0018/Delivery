# BhejoDost — delivery platform

> Working product name: **BhejoDost** (configurable). Rename it in one place per side: `APP_NAME` on the backend and `VITE_APP_NAME` on the frontend.

BhejoDost is a Porter-style on-demand delivery platform built in phases: customer and driver web apps, a real-time API, optional Redis, mock/local providers by default, and a provider-agnostic cloud deployment path. The current phase is **Phase 1: vehicle catalog, server-authoritative fares, geocoding and the customer booking UI**.

## Repository layout

```text
Delivery/
├── backend/                 # Express API, tests, scripts, Dockerfile, backend env template
│   ├── src/                 # routes → controllers → services → models, providers, sockets
│   ├── tests/               # Jest + Supertest integration tests
│   ├── scripts/             # seedAdmin, verifyRedis, checkProviders, simulateDrivers
│   ├── package.json
│   ├── package-lock.json
│   ├── jest.config.js
│   ├── Dockerfile
│   ├── .env.example
│   └── .dockerignore
├── frontend/                # Customer app (:5173) + Driver app (:5174), shared React code
│   ├── customer/
│   ├── driver/
│   ├── src/shared/          # api, auth, theme, config, hooks, components
│   ├── Dockerfile           # multi-stage, APP=customer|driver
│   └── .env.example
├── deploy/                  # Single-VM production Compose, Caddy, deploy/backup scripts
├── docs/
│   ├── README.md            # this file
│   ├── PROVIDERS.md         # provider table, env vars, credentials, check script
│   └── INTERVIEW_GUIDE.md   # full phase-by-phase engineering/interview guide
├── .github/workflows/       # CI, GHCR image publish, manual SSH deploy
├── docker-compose.yml       # Local dev stack: API + MongoDB + Redis + customer/driver web
└── package.json             # Thin convenience scripts only (no root node_modules)
```

Documentation has a single home in `docs/`; `deploy/README.md` remains with the deployment files.

## Quick start (no credentials required)

Prerequisites: Node.js 22.12+ (tested on Node 24), npm, MongoDB running locally on `127.0.0.1:27017` for local Node development, or Docker Desktop for the Compose option. Redis is optional locally: without `REDIS_URL` the API uses in-memory rate-limit/cache fallbacks.

### Option A — Local Node development

From the repository root (`D:\Delivery`):

```powershell
# 1. Install backend and frontend dependencies (each package owns its node_modules)
npm --prefix backend install
npm --prefix frontend install

# 2. Create the backend env file (ignored by Git). Defaults are mock/local providers.
Copy-Item backend/.env.example backend/.env

# 3. Create the first admin (idempotent; uses ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD)
npm run seed:admin

# 4. Start the API with auto-restart (http://localhost:4000)
npm run dev:backend
```

In two more terminals:

```powershell
npm run dev:customer   # http://localhost:5173
npm run dev:driver     # http://localhost:5174
npm run simulate:drivers   # optional: demo drivers move assigned orders without phones
```

Default local admin credentials from `backend/.env.example`: `admin@bhejodost.dev` / `Admin@12345`. Demo drivers created by the simulator default to `driver1@bhejodost.dev` / `Driver@12345` and `driver2@bhejodost.dev` / `Driver@12345`.

### Option B — Docker Compose (API + MongoDB + Redis + web apps)

Compose defaults work with no `.env` at all. To pass your local `backend/.env` values (custom admin, provider switches, Vite build args) into Compose interpolation, add `--env-file backend/.env`:

```powershell
# Build and start everything (web images bake VITE_* build args; rebuild after changing them)
docker compose --env-file backend/.env up -d --build

# Create the admin inside the API container (idempotent)
docker compose --env-file backend/.env exec api npm run seed:admin

# Check health and logs
docker compose --env-file backend/.env ps
docker compose --env-file backend/.env logs -f api

# Stop containers (keep data volumes) / stop and delete data volumes
docker compose --env-file backend/.env down
docker compose --env-file backend/.env down -v
```

Services exposed locally: API `http://localhost:4000`, customer app `http://localhost:5173`, driver app `http://localhost:5174`. MongoDB and Redis are only reachable inside the Compose network. This local stack uses dev defaults, no DB/Redis auth, and no TLS — do not expose it to the internet as-is.

## Providers (mock/local by default)

Every third-party integration has a mock or local implementation plus one or more real implementations selected by an env var. Missing credentials never crash startup for the default providers; selecting a real provider without its credentials fails fast naming the missing variable.

```powershell
npm run check:providers
```

This prints the active provider for payments, SMS/OTP, routing, geocoding, email, storage, and push (live vs mock/local) and performs a harmless live ping for each selected real provider. See [`PROVIDERS.md`](PROVIDERS.md) for the full table: env var, default, required credentials, and where to obtain them.

## Phase 1 — upfront pricing, vehicle catalog and geocoding

The customer booking flow is now a Porter-style quote → vehicle → order flow. Prices are never accepted from the client: the API calculates the fare from the active routing provider, the selected vehicle catalog entry and the parcel weight, then stores an immutable pricing snapshot on the order.

### APIs

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/catalog/services` | public | Vehicle catalog with capacity and transparent rates |
| `POST` | `/api/v1/pricing/quote` | customer | Price a route; returns a single-use quote with `id` and `expiresAt` |
| `GET` | `/api/v1/geo/search?q=MG%20Road&limit=5` | any signed-in role | Address autocomplete |
| `GET` | `/api/v1/geo/reverse?lat=12.9756&lng=77.6068` | any signed-in role | Reverse-geocode the current location |
| `POST` | `/api/v1/orders` | customer | Create an order with `serviceType` + optional `quoteId`; coordinates are required |

A quote is owned by the customer who requested it, expires after `QUOTE_TTL_SECONDS` (default `900` = 15 minutes), and is redeemed exactly once. Order creation verifies the quote's vehicle, weight and pickup/dropoff coordinates before an atomic claim, so two concurrent submissions cannot both use the same fare. Omitting `quoteId` still works: the server prices the order directly from the catalog and routing provider.

Example quote request:

```json
{
  "pickup": { "address": "12 MG Road, Bengaluru", "lat": 12.9716, "lng": 77.5946 },
  "dropoff": { "address": "45 Church Street, Bengaluru", "lat": 12.9756, "lng": 77.6036 },
  "serviceType": "two_wheeler",
  "weightKg": 1.5
}
```

### Vehicle catalog and fare formula

| Vehicle | Capacity | Base fare | Included | Per km | Per min | Minimum | Platform fee |
|---|---:|---:|---:|---:|---:|---:|---:|
| Two-wheeler | 20 kg | ₹30 | 3 km | ₹12 | ₹1 | ₹45 | ₹5 |
| Three-wheeler | 500 kg | ₹90 | 3 km | ₹22 | ₹1.50 | ₹120 | ₹10 |
| Mini truck | 750 kg | ₹180 | 5 km | ₹28 | ₹2 | ₹250 | ₹15 |
| Pickup truck | 1,500 kg | ₹300 | 5 km | ₹38 | ₹2.50 | ₹420 | ₹20 |

Fares use integer paise internally: `base + distance beyond included km + time charge`, raised to the minimum fare when needed, plus the platform fee and 5% GST. Every quote/order stores the rates used, so later catalog changes do not rewrite historical fares.

### Booking UI and provider behaviour

- **Customer app:** address autocomplete plus “Use my location”, vehicle cards with capacity/rates, automatic debounced fare quotes, a full fare breakdown, and fare/vehicle details on order cards and order detail.
- **Driver app:** assigned orders show the required vehicle and route distance/ETA.
- **Routing:** `haversine` is the zero-network local default. Selecting `osrm` uses live road distance/duration with a 1 req/sec cap and 60-second route cache; if OSRM fails, pricing falls back to haversine and marks `route.fallbackUsed=true`.
- **Geocoding:** `local` uses a bundled Bengaluru/India demo places dataset. Selecting `nominatim` requires `NOMINATIM_USER_AGENT`, enforces ≤1 req/sec, caches searches for 5 minutes and reverse lookups for 24 hours; provider outages fall back to the local dataset.
- All new variables (`QUOTE_TTL_SECONDS`) are present in `backend/.env.example`, `docker-compose.yml`, `deploy/docker-compose.prod.yml`, `deploy/.env.production.example`, and the Zod schema.

## Branding

- **Backend:** `APP_NAME` in `backend/.env` (default `BhejoDost`), exposed through `backend/src/config/branding.js` and used in logs, seed defaults, notifications, and emails.
- **Frontend:** `VITE_APP_NAME` (default `BhejoDost` in `frontend/src/shared/branding.js`), with one theme file `frontend/src/shared/theme.js` for logo mark and colors; `index.html` titles/meta use the `%APP_NAME%` placeholder injected by `frontend/vite.branding.js`.
- **Docker/CI:** `VITE_APP_NAME` is a Vite build arg; rebuild frontend images after changing it. In production, set the `VITE_APP_NAME` GitHub repository variable before publishing images.
- `backend/.env.example`, `docker-compose.yml`, `deploy/.env.production.example`, and the Zod env schema all include the provider variables.

## Driver simulator (demos without real phones)

`npm run simulate:drivers` creates/logs in demo driver accounts through the public API, marks them online (Phase 2 wires availability to the real endpoint/socket event), optionally assigns pending orders round-robin with admin credentials, and posts realistic location updates along each active pickup → dropoff route. Simulator orders now receive server-computed fares from the Phase 1 catalog.

```powershell
# Run continuously until Ctrl+C (assign orders manually to the printed driver IDs)
npm run simulate:drivers

# One tick, auto-assigning pending orders using ADMIN_EMAIL/ADMIN_PASSWORD (or SIMULATE_ADMIN_*)
npm run simulate:drivers -- --once --auto-assign

# Faster deterministic run for testing
npm run simulate:drivers -- --ticks=10 --interval-ms=1000 --speed-kph=30
```

Environment overrides: `SIMULATE_API_URL`, `SIMULATE_DRIVER_COUNT`, `SIMULATE_DRIVER_EMAILS`, `SIMULATE_DRIVER_PASSWORD`, `SIMULATE_ADMIN_EMAIL`, `SIMULATE_ADMIN_PASSWORD`, `SIMULATE_AUTO_ASSIGN`, `SIMULATE_INTERVAL_MS`, `SIMULATE_SPEED_KPH`, `SIMULATE_MAX_TICKS`. Run `npm run simulate:drivers -- --help` for options.

**Faking GPS in a real browser (Chrome DevTools):** open the driver app at `http://localhost:5174`, log in as a driver and open an assigned order. Open DevTools → **More tools → Sensors** (or `Ctrl+Shift+P` → "Show Sensors"). Under **Location**, choose a preset or **Other…** and enter latitude/longitude (for example Bengaluru pickup `12.9716, 77.5946`), then click **Start sharing location** in the driver app. Change the coordinates every few seconds to simulate movement without a phone or GPS hardware. Keep the driver tab focused or allow location permission; the app sends the browser geolocation fixes over the same REST/Socket.IO path as a real device.

## Verification commands

From the repo root:

```powershell
npm run test:backend        # Jest API integration tests (needs local MongoDB)
npm run check:providers     # provider selection + harmless live pings
npm run test:frontend       # Vitest frontend unit tests
npm run build:frontend      # dist/customer + dist/driver
docker compose config       # validate local Compose (defaults)
docker compose --env-file deploy/.env.production.example -f deploy/docker-compose.prod.yml config --quiet
```

Optional live Redis two-instance verification (MongoDB + Redis required): `npm run verify:redis`.

## Deployment

Production uses a single Ubuntu/Debian VM, GHCR images, private authenticated MongoDB/Redis, Caddy automatic HTTPS on `api.` / `app.` / `driver.` subdomains, and a manual-promotion SSH deploy workflow. See [`../deploy/README.md`](../deploy/README.md) for the complete runbook and [`INTERVIEW_GUIDE.md`](INTERVIEW_GUIDE.md) for architecture, trade-offs, interview Q&A, and failure modes across all phases.

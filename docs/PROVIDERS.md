# Providers

Every external integration in BhejoDost goes through a provider interface selected by an environment variable. The catalog lives in `backend/src/providers/definitions.js`, the active set is built by `backend/src/providers/index.js`, and every selected real provider is checked by `npm run check:providers` (from the repo root) or `npm run check:providers` inside `backend/`.

## Defaults

All providers default to a **mock** or **local** implementation. No account, API key, paid service, or network access is required to run the full demo with `docker compose up` plus `npm run seed:admin`.

| Provider | Env var | Default | Mode | Real credentials needed | Where to get them |
|---|---|---|---|---|---|
| Payments | `PAYMENT_PROVIDER` | `mock` | mock | `razorpay`: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | [Razorpay Dashboard → API Keys](https://dashboard.razorpay.com/app/keys) and Settings → Webhooks; use test-mode keys first |
| SMS / OTP | `SMS_PROVIDER` | `mock` | mock | `twilio`: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`; `msg91`: `MSG91_AUTH_KEY`, `MSG91_SENDER_ID` | [Twilio Console](https://console.twilio.com/) or [MSG91 Dashboard](https://control.msg91.com/) |
| Routing & ETA | `ROUTING_PROVIDER` | `haversine` | local | `osrm`: no key; optional `OSRM_BASE_URL` (default `https://router.project-osrm.org`) | Use the public OSRM demo server for evaluation, or self-host [`osrm/osrm-backend`](https://github.com/Project-OSRM/osrm-backend) for production |
| Geocoding & autocomplete | `GEOCODER_PROVIDER` | `local` | local | `nominatim`: `NOMINATIM_USER_AGENT` is mandatory; optional `NOMINATIM_BASE_URL` (default `https://nominatim.openstreetmap.org`) | Public [OpenStreetMap Nominatim](https://operations.osmfoundation.org/policies/nominatim/) with a real app/contact User-Agent and ≤1 req/sec, or a self-hosted Nominatim instance |
| Transactional email | `EMAIL_PROVIDER` | `mock` | mock | `smtp`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Any SMTP provider (Brevo, Postmark, SES SMTP, Gmail app password) or local Mailpit for testing |
| Document & file storage | `STORAGE_PROVIDER` | `local` | local | `s3`: `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | AWS S3 access keys/console, MinIO (local), Cloudflare R2, or another S3-compatible object store |
| Web Push | `PUSH_PROVIDER` | `mock` | mock | `webpush`: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (no account; generate keys locally) | Generate a P-256 VAPID key pair with `npx web-push generate-vapid-keys`; use a `mailto:` or `https://` subject |

**Mode legend**

- **mock** — simulated provider used by the same service code path as the real one (for local demos and tests). No network calls.
- **local** — bundled local implementation with no account or network (haversine routing, offline places geocoder, local filesystem storage).
- **live** — real external provider. `check:providers` performs a harmless live ping for each selected live provider and reports `PASS`/`FAIL`.

## Selecting a provider

Edit `backend/.env` (local) or `.env.production` on the server (deployment), changing **one provider at a time**:

```dotenv
# Keep defaults for everything you are not configuring yet
PAYMENT_PROVIDER=mock
SMS_PROVIDER=mock
ROUTING_PROVIDER=haversine
GEOCODER_PROVIDER=local
EMAIL_PROVIDER=mock
STORAGE_PROVIDER=local
PUSH_PROVIDER=mock

# Example: switch only geocoding to Nominatim
GEOCODER_PROVIDER=nominatim
NOMINATIM_BASE_URL=https://nominatim.openstreetmap.org
NOMINATIM_USER_AGENT=BhejoDost/1.0 (ops@example.com)
```

The same variables are wired in:

- `backend/src/config/env.js` (Zod validation and fail-fast credential checks)
- `backend/.env.example`
- `docker-compose.yml` (root dev stack; use `docker compose --env-file backend/.env ...` to feed values from `backend/.env`)
- `deploy/.env.production.example` and `deploy/docker-compose.prod.yml`

## Missing credentials fail fast

Mock and local providers never require credentials, so startup succeeds without any keys. If a **real** provider is selected while a required variable is missing or blank, startup/`check:providers` fails immediately with a message naming the exact variable, for example:

```text
Invalid environment configuration:
✖ RAZORPAY_KEY_ID is required when PAYMENT_PROVIDER=razorpay
```

## Checking the active configuration

From the repo root:

```bash
npm run check:providers
```

Example default output:

```text
[providers] BhejoDost provider configuration
[providers] active: payment=mock (mock), sms=mock (mock), routing=haversine (local), geocoder=local (local), email=mock (mock), storage=local (local), push=mock (mock)
PASS  payment   PAYMENT_PROVIDER=mock [mock ] mock payment gateway ready (no network call; signed mock webhooks)
PASS  sms       SMS_PROVIDER=mock [mock ] mock SMS ready (OTPs logged and shown in the local demo UI)
PASS  routing   ROUTING_PROVIDER=haversine [local] local haversine routing ready (no network call; deterministic fallback)
PASS  geocoder  GEOCODER_PROVIDER=local [local] bundled local places geocoder ready (no network call)
PASS  email     EMAIL_PROVIDER=mock [mock ] mock outbox ready (emails stored in the viewable outbox collection)
PASS  storage   STORAGE_PROVIDER=local [local] local filesystem storage ready (backend uploads directory)
PASS  push      PUSH_PROVIDER=mock [mock ] mock web push ready (attempts logged/persisted, no network call)
[providers] 7/7 passed (0 live, 7 mock/local)
```

Inside the Compose API container:

```bash
docker compose --env-file backend/.env exec api npm run check:providers
```

`check:providers` exits `0` when all selected providers pass and `1` when a configuration variable is missing or a live ping fails.

## External HTTP rules

All live provider calls go through `backend/src/services/externalHttp.service.js`, which centralizes:

- request timeouts via `AbortController`
- bounded retries with exponential backoff for network errors, `429`, and `5xx`
- per-host minimum interval rate limiting (Nominatim and the public OSRM server use 1000 ms = max 1 request/second)
- optional in-memory response caching (OSRM routes for 60 s; Nominatim searches for 5 minutes and reverse lookups for 24 hours)
- an optional fallback callback so outages can degrade instead of crashing requests

Live pings are intentionally harmless (`GET`/`HEAD` read or health endpoints, a TCP connect for SMTP, or local VAPID key validation). They do not create payments, send SMS/email, upload files, or deliver notifications.

## Phase 1 routing and geocoding methods

The routing and geocoding providers now expose domain methods used by pricing and booking:

| Domain | Method | Local default | Live implementation |
|---|---|---|---|
| Routing | `getRoute({ from, to })` | Haversine distance × 1.3 at 24 km/h average speed | OSRM `/route/v1/driving/...` with 1 req/sec spacing and 60-second cache |
| Geocoder | `search(query, { limit })` | Bundled local places dataset | Nominatim `/search` with required User-Agent, `countrycodes=in`, 5-minute cache |
| Geocoder | `reverse({ lat, lng })` | Nearest bundled local place | Nominatim `/reverse` with required User-Agent, 24-hour cache |

If a selected live routing or geocoding provider fails after the shared timeout/retry policy, the service falls back to the local implementation and marks the result as a fallback. This keeps booking usable during an OSRM or Nominatim outage. Address lookups require a signed-in user, so third-party quota is not exposed anonymously.

## Notes for later phases

Phase 0 registered the catalog, selection, startup logging, fail-fast validation, live pings, and mock/local providers. Phase 1 added the routing/geocoding domain methods, fare quotes, and the customer booking UI on top of those providers. Later phases add driver documents on storage in Phase 2, OTP/payments/cancellation/email in Phase 3, and Web Push in Phase 5. Real credentials are connected one provider at a time in Phase 7; never commit real keys or local `.env` files.

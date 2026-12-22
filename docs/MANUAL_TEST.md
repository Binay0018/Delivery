# BhejoDost Manual Test Checklist

## Prerequisites
- Local dev (`npm run dev:all -- --seed`):
  - Backend API at `http://localhost:5002/api/v1` (Docker Compose uses `http://localhost:4000/api/v1`)
  - Customer app at `http://localhost:5173`
  - Driver app at `http://localhost:5174`
  - Admin UI at `http://localhost:5175`
- MongoDB running locally on `127.0.0.1:27017` (`bhejodost` for dev; tests use `bhejodost_test`)
- Redis (optional for local; required for full multi-instance feature set)
- Note: opening any Vite `Network:` LAN IP URL works in development (dev CORS allows RFC-1918 origins on `5173`/`5174`/`5175` and the frontend dev config rewrites loopback `VITE_API_URL`/`VITE_SOCKET_URL` host to match `window.location.hostname`). In production, `CORS_ORIGINS` stays strictly explicit.
- Note: service workers are registered **only** in production builds. In development, all three apps actively unregister any stale service worker and clear caches on load.

### Automated checks
```powershell
npm run smoke     # API + Socket.IO lifecycle smoke test against live stack
npm run test:e2e  # Real Chromium E2E test (customer, driver, admin contexts + screenshots)
```

### Simulator modes
- **Manual (default)**: `npm run dev:all -- --seed` keeps demo drivers online without auto-accepting offers so you can test clicking in the driver app.
- **Auto-accept**: `npm run dev:all -- --seed --auto-accept` (or `npm run simulate:drivers -- --auto-accept`) accepts offers after 3 seconds and completes pickup/delivery using the logged OTP-less admin override for OTP-gated steps.
- Expired access tokens refresh automatically in both modes.

---

## 1. Driver Approval

### 1.1 Seed Demo Data
```bash
cd backend && npm run seed:demo
```
- Verifies: 5 approved drivers within 2km of MG Road pickup
- Verifies: Fresh `locationUpdatedAt` timestamps
- Verifies: `activeOrder=null` for all seeded drivers

### 1.2 Start the Stack
```bash
cd frontend && npm run build
docker compose up -d --build
docker compose exec api npm run seed:admin
```

### 1.3 Admin Views Pending Drivers
1. Open admin UI at `http://localhost:5175`
2. Navigate to the driver management section
3. Verify pending drivers list shows drivers awaiting approval
4. Click "Approve" on a pending driver (`PATCH /api/v1/drivers/me/availability`)
5. Verify driver status changes to `available`
6. Verify the driver now appears in the "Available Drivers" list
7. Verify the driver can now accept order assignments

### 1.4 Verify Driver Availability Persists
1. Keep the admin page open
2. Wait 30 seconds - verify driver status persists (the global-setup script refreshes presence every tick)
3. Verify `SIMULATE_USE_SEED_DRIVERS=true` environment variable works if set

---

## 2. Full Delivery with OTP, Payment and Rating

### 2.1 Customer Creates Order
1. Open customer app at `http://localhost:5173`
2. Register as a new customer (or use seeded test account)
3. Create a new order:
   - Enter pickup and dropoff addresses
   - Select vehicle type (two-wheeler/three-wheeler/mini truck/pickup truck)
   - Verify auto-generated fare quote INR
4. Submit order - verify order number format `LT-YYYYMMDD-XXXXXX`
5. Verify order appears in customer's order list with status `pending`

### 2.2 Driver Picks Up Order
1. In a separate browser/window, open driver app at `http://localhost:5174`
2. Register as a new driver (or use seeded test account)
3. The driver should see the new pending order
4. Driver accepts order - verify status transitions `pending` → `assigned`
5. Driver marks order as picked up - verify status transitions `assigned` → `picked_up`
6. Driver shares GPS location (allow browser location permission)
7. Customer sees driver moving on the Leaflet map in real time

### 2.2.3 Complete Delivery and Rate
1. Driver completes delivery - advance status `in_transit` → `delivered`
2. Customer receives delivery confirmation
3. Customer rates the delivery (if rating UI exists)
4. Verify earnings are credited to driver wallet
5. Verify notification: `Order delivered successfully`

### 2.2.4 OTP Verification Flow
1. During order creation, verify OTP is sent via mock SMS provider
2. Customer enters OTP to verify phone number
3. OTP is consumed once and verified against the mock SMS outbox
4. Order proceeds only after valid OTP entry

---

## 3. Cancellation Fee and Refund

### 3.1 Customer-Cancelled Order (Before Pickup)
1. Customer has an order with status `pending` or `assigned`
2. Customer initiates cancellation via `PATCH /api/v1/orders/:orderId/cancel`
3. Verify status transitions to `cancelled`
4. Verify refund amount is calculated correctly
5. Verify refund notification is sent

### 3.2 Admin-Cancelled Order
1. Admin has an order in non-terminal status (`pending`, `assigned`, `picked_up`, `in_transit`)
2. Admin initiates cancellation via `PATCH /api/v1/orders/:orderId/cancel`
3. Verify order status transitions to `cancelled`
4. Verify admin can cancel non-terminal orders (terminal: `delivered`, `cancelled` cannot be cancelled)
5. Verify refund is processed

### 3.3 Refund Status
1. After cancellation, check refund status via API
2. Verify `meta.status=paid` in payout records
3. Verify customer receives refund notification

---

## 4. SOS (Emergency) Feature

### 4.1 Activate SOS
1. During an active delivery (`assigned`, `picked_up`, or `in_transit`)
2. Driver taps the SOS button in the driver app
3. Verify:
   - A high-priority notification is sent to the customer
   - Customer receives an audible/visual alert
   - Admin receives SOS alert in the dashboard
   - Driver's location is flagged as emergency on the map

### 4.2 SOS Reset
1. Admin resets the SOS flag
2. Verify normal operations resume
3. Verify no residual SOS state affects new deliveries

---

## 5. Price Change

### 5.1 Admin Edits Vehicle-Type Fares
1. Admin logs into the admin UI at `http://localhost:5175`
2. Navigate to Pricing section
3. Edit two-wheeler base fare: `30 → 35` INR
4. Verify inline validation: no negatives, capacity > 0
5. Save the change - verify toast confirmation
6. Create a new quote as customer - verify new fare `baseFare=35 total=104 INR`
7. Verify old quotes remain valid until redeemed
8. Verify concurrent double-redemption is rejected (`409`)

### 5.2 Fare Quote Lifecycle
1. Customer requests quote - server generates single-use expiring quote document
2. Quote is atomically redeemed during order creation
3. Tampered price, mismatched quote, expired quote, or reused quote → `409` error
4. Quote has `createdAt` + `expiresAt`; server rejects expired quotes

---

## 6. Geofence

### 6.1 Driver Geofence Check
1. During an active delivery, driver shares GPS location
2. System checks if driver is within geofenced area of the order
3. If driver goes outside geofence:
   - Warning toast: "Driver outside permitted area"
   - Location updates still accepted but marked with warning
   - Admin sees geofence violation in dashboard
4. If driver goes far outside geofence:
   - Order assignment may be revoked
   - `409 ORDER_NOT_TRACKABLE` if status transition is attempted while outside geofence

### 6.2 Customer Geofence Expectation
1. Customer sees driver's current location on map
2. Customer sees approximate pickup/dropoff zones
3. If driver is significantly off-route, customer can report via SOS

---

## 7. Socket.IO Expiry and Aggregation Pipelines

### 7.1 Socket.IO Handshake and Expiry
1. Client connects with `auth: { token }` or `Authorization: Bearer <token>` header
2. Connection without valid access token is rejected at handshake
3. Access tokens expire after 15 minutes - client must reconnect with fresh token
4. Token refresh via `POST /api/v1/auth/refresh` with HttpOnly cookie
5. Concurrent refreshes use single-flight pattern - only one refresh request proceeds, others wait
6. Replay of old refresh token revokes the entire family (`401 INVALID_REFRESH_TOKEN`)

### 7.2 Aggregation Pipelines (Backend)
**Latest Location per Order:**
```javascript
Order.aggregate([
  { $unwind: '$locationPings' },
  { $sort: { 'locationPings.createdAt': -1 } },
  { $group: '_id' },
  { $first: '$locationPings' }
])
```

**Daily Orders Revenue:**
```javascript
Order.aggregate([
  { $match: { createdAt: { $gte: startOfDay, $lt: endOfDay } } },
  { $group: {
    _id: '$vehicleType',
    count: { $sum: 1 },
    revenue: { $sum: '$quote.totalAmount' }
  }},
  { $sort: { revenue: -1 } }
])
```

**Driver Location History (2dsphere, TTL):**
```javascript
db.driverLocations.createIndex({ location: "2dsphere" });
db.driverLocations.createIndex({ createdAt: 1 }, { expireAfterSeconds: LOCATION_RETENTION_DAYS });
```

---

## 8. Provider Pattern

### 8.1 Mock vs Local Providers
All provider paths exercise the same code regardless of real/mock:

| Provider | Mock Mode | Local Mode | Shared Code Path |
|---|---|---|---|
| Payment | Mock gateway (no network; signed webhooks) | Real gateway (Stripe/Razorpay) | `payment/provider.ts` |
| SMS | Mock SMS (OTPs logged, stored in outbox) | Real SMS (Twilio/Vonage) | `sms/provider.ts` |
| Routing | Haversine fallback (deterministic, no network) | Nominatim geocoding (API calls) | `routing/provider.ts` |
| Geocoder | Local bundled lookup | OpenStreetMap/Nominatim API | `geocoder/provider.ts` |
| Email | Mock outbox (emails stored, viewable) | Real SMTP server | `email/provider.ts` |
| Storage | Local filesystem (uploads folder) | AWS S3 / GCS | `storage/provider.ts` |
| Push | Mock web push (attempts logged/persisted) | Real FCM/APNs | `push/provider.ts` |

### 8.2 Check:Providers Verification
```bash
cd backend && npm run check:providers
```
Output:
```
[providers] 7/7 passed (0 live, 7 mock/local)
PASS  payment   PAYMENT_PROVIDER=mock [mock ] mock payment gateway ready
PASS  sms       SMS_PROVIDER=mock [mock ] mock SMS ready
PASS  routing   ROUTING_PROVIDER=haversine [local] local haversine routing ready
PASS  geocoder  GEOCODER_PROVIDER=local [local] bundled local places geocoder ready
PASS  email     EMAIL_PROVIDER=mock [mock ] mock outbox ready
PASS  storage   STORAGE_PROVIDER=local [local] local filesystem storage ready
PASS  push      PUSH_PROVIDER=mock [mock ] mock web push ready
```

### 8.3 Adding a Real Provider
1. Create `src/providers/<name>.provider.ts` with same export shape as mock
2. Update `.env` to set `PROVIDER_<NAME>=real`
3. Set `PROVIDER_<NAME>_URL`, `PROVIDER_<NAME>_KEY`, etc.
4. Run `npm run check:providers` - should fail credential validation (expected; fix env vars)
5. Run full test suite - real provider tests execute alongside mock tests

---

## 9. PWA Installability

### 9.1 Install App Prompt
1. Open customer app at `http://localhost:5173` or driver app at `http://localhost:5174`
2. Click "Install app" button (visible only when not already installed and `display-mode` is not `standalone`)
3. Click "Install" in the Chrome mini-infobar
4. Verify "App installed" toast
5. Click the desktop/mobile app icon - verify it opens the app (serves from cache)
6. Disable internet - verify offline fallback page with retry button appears

### 9.2 Manual Install Check (Chrome DevTools)
1. Open Chrome DevTools → Application tab
2. Expand "Manifest" in the left sidebar
3. Verify:
   - `short_name: "Bhejo"` / `name: "BhejoDost"` (or "BhejoDost Driver")
   - `start_url: "/"`
   - `display: "standalone"`
   - `theme_color: "#1E3A8A"`
   - `background_color: "#F8FAFC"`
   - Icons: 192x192, 512x512, maskable 512x514
4. Expand "Service Workers"
5. Verify registration status: "Registered" (production) or "Not registered" (development)
6. Click "bypass cache and reload" - verify SW takes control after reload
7. Check "Offline" checkbox in DevTools → Network tab
8. Reload - verify offline fallback page with retry button appears

---

## 10. Wake Lock (Driver Extras)

### 10.1 Wake Lock Activation
1. During an active delivery (`assigned`, `picked_up`, or `in_transit`)
2. Driver app triggers `useWakeLock()` hook
3. Verify: `navigator.wakeLock.request('screen')` is called
4. Verify: Screen stays awake during delivery (no timeout)
5. Verify: `wakeLock.release()` is called when delivery completes

### 10.2 Unsupported Browser Guard
1. Test in browser without Wake Lock support (e.g., Safari desktop without experimental features)
2. Verify: No errors in console.log
3. Verify: Wake lock feature gracefully disables; delivery continues without screen lock
4. Verify: `isSupported` flag is `false`; `request()` returns `false`; no UI breakage

### 10.3 Visibility Change Re-acquisition
1. During active delivery, driver switches to another tab/app
2. Return to driver app while delivery is still active
3. Verify: Wake lock re-acquires automatically on `visibilitychange` event
4. Verify: No "wake lock lost" error toast

---

## 11. Location Error Messages

### 11.1 Permission Denied
1. Revoke location permission for the browser
2. Navigate to location-sharing screen
3. Verify: "Location permission denied" error notice appears
4. Verify: "How to enable location" button links to platform instructions
5. Verify: Chrome instructions: settings ➜ Site settings ➜ Location ➜ Allow
6. Verify: Safari instructions: Preferences ➜ Privacy ➜ Location ➜ Allow

### 11.2 Position Unavailable
1. Configure browser to return `POSITION_UNAVAILABLE` (e.g., extension mock)
2. Navigate to location-sharing screen
3. Verify: "Unable to determine your location. Please try again." error notice
4. Verify: "How to enable location" help text is shown

### 11.3 Timeout
1. Configure browser to timeout on geolocation request
2. Navigate to location-sharing screen
3. Verify: "Location request timed out. Please try again." error notice
4. Verify: "How to enable location" help text is shown

### 11.4 All Errors
1. After error is shown, click "How to enable location"
2. Verify platform-specific instructions open in a new tab
3. Verify user can manually enable location and re-attempt

---

## 12. Checklist Summary

| # | Test | Status |
|---|------|--------|
| 1 | Driver approval flow (seed + approve) | |
| 2 | Full delivery: create → pickup → deliver → rate | |
| 3 | OTP verification during order creation | |
| 4 | Cancellation fee and refund (customer + admin) | |
| 5 | SOS feature (activate + reset) | |
| 6 | Price change (fare edit + quote impact) | |
| 7 | Geofence warning during delivery | |
| 8 | Socket.IO handshake with token + refresh | |
| 9 | PWA install + offline fallback | |
| 10 | Wake Lock active during delivery + guard unsupported | |
| 11 | Location error: denied / unavailable / timeout | |
| 12 | All above in Docker Compose production config | |

---
*Documentation generated as part of Step C finalization. Verify against live running stack for accurate results.*
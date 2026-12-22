<div align="center">

# 🚚 BhejoDost

### Real-time delivery platform with separate Customer, Driver and Admin apps

![Node.js](https://img.shields.io/badge/Node.js-22+-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![React](https://img.shields.io/badge/React-Vite-61DAFB?logo=react&logoColor=black)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?logo=mongodb&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-Real--time-010101?logo=socketdotio&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-optional-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

[Screenshots](#-screenshots) · [Features](#-features) · [Quick start](#-quick-start) · [Architecture](#-architecture) · [Testing](#-testing)

</div>

---

Customers book a delivery with an upfront, server-calculated fare. Drivers receive offers and share their live GPS location. Admins watch the whole fleet on a live map and manage drivers, orders, issues, payments and pricing.

> **Status:** runs and is tested locally. It has not yet been deployed to a live cloud server. Map data and drivers in the screenshots are demo data.

## 📸 Screenshots

### Admin: live fleet map
Online drivers by vehicle type and active orders, refreshed every 15 seconds and on real-time events.

<<<<<<< HEAD
![Admin live map](screenshots/admin-live-map.png)
=======
![Admin live map](docs/screenshots/admin-live-map.png)
>>>>>>> 1ed99b9a1921431dde1b817e97ce824b3fd82f9b

### Customer: book a delivery
Search pickup and dropoff, or use your current location.

<<<<<<< HEAD
![Customer booking](screenshots/customer-booking.png)
=======
![Customer booking](docs/screenshots/customer-booking.png)
>>>>>>> 1ed99b9a1921431dde1b817e97ce824b3fd82f9b

### Driver: dashboard and wallet
Go online for offers, request payouts and complete the vehicle profile.

<<<<<<< HEAD
![Driver dashboard](screenshots/driver-dashboard.png)
=======
![Driver dashboard](docs/screenshots/driver-dashboard.png)
>>>>>>> 1ed99b9a1921431dde1b817e97ce824b3fd82f9b

## ✨ Features

| 🧑 Customer | 🛵 Driver | 🛠️ Admin |
|---|---|---|
| Address search and current location | Go online and receive offers | Dashboard and live map |
| Vehicle choice and upfront fare | Accept and complete deliveries | Driver review and approval |
| Live order tracking | Vehicle profile | Orders and issues |
| Order history and alerts | Wallet, ledger and payouts | Payments, pricing and outbox |

**Under the hood**
- 🔐 JWT access tokens, rotating refresh tokens with reuse detection, bcrypt, role and ownership checks
- ⚡ Socket.IO live updates, with a Redis adapter for multiple API instances
- 🗺️ Leaflet and OpenStreetMap, GeoJSON location history with TTL retention
- 🚦 Server-enforced order state machine with race-safe updates
- 🛡️ Zod validation, Helmet, CORS allowlist and rate limiting

## 🚀 Quick start

**You need:** Node.js 22+, MongoDB on `127.0.0.1:27017`. Redis and Docker are optional.

```bash
git clone https://github.com/Binay0018/Delivery.git
cd Delivery
npm install
npm --prefix backend install
npm --prefix frontend install

# configure environment from backend/.env.example, then:
npm run dev:all -- --seed     # API, driver simulator, all apps, demo data
npm run stop:all              # stop everything
```

| Service | URL |
|---|---|
| Customer app | http://localhost:5173 |
| Driver app | http://localhost:5174 |
| Admin app | http://localhost:5175 |
| API health | http://localhost:5002/api/v1/health |

### Demo logins (local development only, password `Password123`)

| Role | Email |
|---|---|
| Admin | `admin@bhejodost.com` |
| Customer | `customer@bhejodost.com` |
| Drivers | `driver1@bhejodost.com` to `driver5@bhejodost.com` |
| Pending drivers | `pending1@bhejodost.com` to `pending4@bhejodost.com` |

For a hands-free demo where drivers accept and deliver automatically:

```bash
npm run dev:all -- --seed --auto-accept
```

## 🏗 Architecture

```mermaid
flowchart LR
    C[Customer app] -->|REST + WebSocket| API
    D[Driver app] -->|REST + WebSocket| API
    A[Admin app] -->|REST + WebSocket| API
    API[Express + Socket.IO] --> M[(MongoDB)]
    API --> R[(Redis)]
```

The backend is layered as `routes → controllers → services → models`. An internal event bus keeps order logic separate from Socket.IO.

### Live location flow

```mermaid
sequenceDiagram
    participant D as Driver
    participant A as API
    participant R as Redis
    participant C as Customer
    D->>A: location:update (authenticated)
    A->>A: Check ownership, status and rate limit
    A->>A: Save snapshot and history
    A->>R: Publish order:location
    R->>C: Live marker update
```

### Order lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> assigned
    assigned --> picked_up
    picked_up --> in_transit
    in_transit --> delivered
    pending --> cancelled
    assigned --> cancelled
    delivered --> [*]
    cancelled --> [*]
```

## 🧰 Tech stack

| Layer | Technology |
|---|---|
| Backend | Node.js, Express 5, Mongoose, Zod |
| Real-time | Socket.IO, Redis adapter |
| Frontend | React, Vite, Leaflet, OpenStreetMap |
| Testing | Jest, Supertest, frontend unit tests, Playwright |
| DevOps | Docker Compose, Nginx, Caddy, GitHub Actions, GHCR |

## 🔌 Core API

Base URL: `/api/v1`

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` |
| Orders | `POST /orders`, `GET /orders`, `GET /orders/:orderId`, `PATCH /orders/:orderId/{assign,status,cancel}` |
| Tracking | `POST` and `GET /orders/:orderId/location`, `GET .../location/history` |
| Admin | `GET /admin/users`, `PATCH /admin/users/:userId/role`, `GET /admin/driver-locations` |
| Notifications | `GET /notifications`, `PATCH /notifications/read-all` |

## 🧪 Testing

```bash
npm --prefix backend test     # API tests
npm --prefix frontend test    # frontend tests
npm run test:e2e              # browser flow (app must be running)
npm run smoke                 # API smoke test (app must be running)
```

| Suite | Latest local result |
|---|---|
| Backend | ✅ 128 passing |
| Frontend | ✅ 79 passing |
| Playwright end-to-end | ✅ 3 passing |
| API smoke checks | ✅ 67 passing |

## 🚢 CI/CD and deployment

- `ci.yml` runs tests and validates deployment files on pushes and pull requests
- `cd.yml` publishes Docker images to GitHub Container Registry on version tags
- `deploy.yml` is a manual deploy over SSH

The single-VM production stack and runbook are in [`deploy/`](deploy/README.md).

## 🗺 Roadmap

- Email verification, password reset and MFA
- Live cloud deployment
- Multiple API instances behind a load balancer
- Push notifications and observability

## 👨‍💻 Author

**Binay Kumar Pal** · [GitHub](https://github.com/Binay0018) · [LinkedIn](https://www.linkedin.com/in/binay-kumar-pal-000426269)

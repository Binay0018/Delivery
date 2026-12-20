# BhejoDost 2-Minute Pitch

## The Problem
Millions of delivery customers track their orders blindly. They get generic "your order is on the way" updates without real GPS location, no ETA, and no way to communicate with the driver. When issues arise (delay, wrong turn, item missing), customers are left guessing and support tickets pile up.

Drivers face the opposite problem - they're dispatching on paper or spreadsheets, manually calling customers to coordinate pickups, and have no efficient way to share live location. The result: delayed deliveries, unhappy customers, and lost revenue.

## The Solution
BhejoDost is a full-stack real-time delivery tracking platform that bridges the gap between customers, drivers, and admins with live GPS tracking, automated notifications, and a complete order lifecycle management system.

## Key Features
- **Live GPS Tracking**: Drivers share location via browser WebSocket; customers see the driver moving on an OpenStreetMap in real time
- **Order State Machine**: Server-enforced transitions (`pending` → `assigned` → `picked_up` → `in_transit` → `delivered`); illegal returns `409`
- **Role-Based Access Control**: Customers create/manage their orders; drivers see only assigned orders; admins manage all orders and drivers
- **Authentication with Refresh Rotation**: Short-lived JWT access tokens (15 min) + opaque refresh tokens (7 days) in HttpOnly cookies; rotation + family revocation prevents replay attacks
- **Socket.IO with Redis Adapter**: Events reach clients on any API instance; persistent notifications stored in MongoDB with TTL
- **Cache-Aside with Authorization**: Redis caching with re-checked auth on every hit; stale data bounded by short TTLs
- **Rate Limiting (Lua Scripts)**: Atomic per-driver key in Redis; in-memory fallback when Redis is offline
- **Optional Redis**: Graceful in-memory fallback for local development; production Compose uses Redis with auth

## Tech Stack
- **Backend**: Node.js + Express 5, MongoDB, Socket.IO, `@socket.io/redis-adapter`, Redis, Zod validation, bcryptjs, JWT
- **Frontend**: React + Vite (separate customer and driver apps sharing `@shared` module), Leaflet/OpenStreetMap, React Router DOM
- **DevOps**: Docker + Docker Compose, Nginx reverse proxy with Caddy automatic HTTPS, GitHub Actions CI/CD
- **Testing**: Jest + Supertest (API), Vitest (frontend), Playwright (E2E)

## Deployment
Single-VM production stack: Docker Compose with authenticated MongoDB/Redis, Caddy for automatic HTTPS on three subdomains (`api.`, `app.`, `driver.`), security headers, health checks, log rotation. Manual SSH promotion workflow with post-deploy smoke checks.

## Why It stands Out
- **Authoritative server**: Fare, state, ownership, OTP, and payment are all server-enforced; no client-side trust
- **Production-ready**: Redis optional locally, in-memory fallback; Compose uses Redis auth; no secrets in code
- **Full lifecycle**: From order creation through cancellation, refund, and payout - all tracked and audited
- **Real-time at scale**: Redis pub/sub + MongoDB notifications ensure events survive across API instances
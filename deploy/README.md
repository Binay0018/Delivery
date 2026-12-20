# BhejoDost cloud deployment runbook

This directory contains a provider-agnostic production deployment for a single Ubuntu/Debian VM:

- `docker-compose.prod.yml` — GHCR images (API, customer, driver), private MongoDB/Redis with auth and persistent volumes, and Caddy as the only public service.
- `Caddyfile` — automatic HTTPS for three subdomains (`api.`, `app.`, `driver.`) with WebSocket proxying and security headers.
- `vm-setup.sh` — one-time VM bootstrap (Docker Engine + Compose plugin, deploy user, UFW rules, deploy directory).
- `deploy.sh` — server-side pull/start/wait/smoke-check script, also invoked by GitHub Actions over SSH.
- `backup.sh` — nightly compressed `mongodump` with retention and archive validation.
- `.env.production.example` — template for `/opt/bhejodost/.env.production` (copy on the server and `chmod 600`; never commit the real file).

For concepts, architecture diagrams, Q&A, trade-offs, and failure modes, see the **Day 6**, **Phase 0**, and **Phase 1** sections of [`../docs/INTERVIEW_GUIDE.md`](../docs/INTERVIEW_GUIDE.md). Provider defaults, env vars, and where to obtain real credentials are documented in [`../docs/PROVIDERS.md`](../docs/PROVIDERS.md).

## 1. Prerequisites

- A fresh Ubuntu 24.04 (or Debian 12+) VM. Minimum: 2 vCPU / 2 GB RAM / 20 GB disk; 4 GB RAM is more comfortable with builds and backups.
- A domain (or delegated subdomain zone) with three DNS records pointing at the VM's public IPv4 (and AAAA if IPv6 is configured):
  - `api.example.com` → API
  - `app.example.com` → customer web app
  - `driver.example.com` → driver web app
- Cloud firewall/security group inbound: `22/tcp`, `80/tcp`, `443/tcp`, `443/udp`. Outbound internet access is needed for Docker/GHCR pulls and Let's Encrypt ACME validation.
- Use DNS-only records (not a TLS-terminating proxy) for the simplest first boot so Caddy can complete ACME challenges directly. If using Cloudflare proxy or another CDN, configure TLS end-to-end appropriately.
- GitHub repository access to run Actions and, if GHCR packages are private, a PAT with `read:packages`.

## 2. Bootstrap the VM (once)

From your workstation, in the repository root:

```bash
scp deploy/vm-setup.sh ubuntu@VM_IP:/tmp/vm-setup.sh
ssh ubuntu@VM_IP 'sudo bash /tmp/vm-setup.sh'
```

The script defaults `DEPLOY_USER` to the invoking sudo user (`ubuntu`) and `DEPLOY_PATH` to `/opt/bhejodost`; override them with `sudo env DEPLOY_USER=... DEPLOY_PATH=... bash /tmp/vm-setup.sh` if needed.

Log out and back in so the deploy user picks up the `docker` group. The deploy user can run Docker, which is root-equivalent on the host, so protect its SSH key.

Add the dedicated deploy public key to `~/.ssh/authorized_keys` for the deploy user. For example, generate a CI-only key pair locally and copy the public half to the server; store the private half only as the GitHub environment secret `DEPLOY_SSH_KEY`.

## 3. Create the server environment file

Copy the template to the server and fill it in there:

```bash
scp deploy/.env.production.example ubuntu@VM_IP:/opt/bhejodost/.env.production
ssh ubuntu@VM_IP
cd /opt/bhejodost
chmod 600 .env.production
# Generate URL-safe secrets:
openssl rand -hex 24   # use for MONGO_ROOT_PASSWORD
openssl rand -hex 24   # use for REDIS_PASSWORD
openssl rand -hex 48   # use for JWT_ACCESS_SECRET
# Edit .env.production with your domains, GHCR_OWNER (lowercase), and secrets.
nano .env.production
```

Important values:

- `APP_NAME` is the backend product display name (default `BhejoDost`); the frontend name is baked into the images from the `VITE_APP_NAME` repository variable.
- `GHCR_OWNER` must be the lowercase GitHub user/org that owns the published packages (`ghcr.io/<owner>/bhejodost-*`; the repository/image names keep their Day 6 technical identifiers).
- `MONGO_ROOT_PASSWORD` must be URL-safe (hex is ideal) because it is embedded in `MONGO_URI`.
- `API_DOMAIN`, `CUSTOMER_DOMAIN`, `DRIVER_DOMAIN`, and `ACME_EMAIL` must be real public values for this target.
- `ADMIN_*` credentials are used by the one-time admin seed command; `ADMIN_NAME` defaults to `BhejoDost Admin`.
- `QUOTE_TTL_SECONDS` (default `900`) controls how long a customer's single-use fare quote stays valid before the booking UI must request a fresh estimate.
- Provider variables default to mock/local implementations in `.env.production.example`; keep them until you intentionally connect a real provider, then add only that provider's credentials. Run `docker compose --env-file .env.production -f docker-compose.prod.yml exec api npm run check:providers` after changing providers.
- Keep `COOKIE_SECURE=true` and `TRUST_PROXY=true` (already set in the Compose file); the API is behind HTTPS Caddy, and rate limiting keys use `X-Forwarded-For` correctly only when proxy trust is configured.

## 4. Configure GitHub repository variables and environments

**Repository variables** (Settings → Secrets and variables → Actions → Variables) must be set **before** publishing frontend images because Vite bakes them in at build time:

| Variable | Example |
|---|---|
| `VITE_APP_NAME` | `BhejoDost` |
| `VITE_API_URL` | `https://api.example.com` |
| `VITE_CUSTOMER_APP_URL` | `https://app.example.com` |
| `VITE_DRIVER_APP_URL` | `https://driver.example.com` |

**GitHub Environments** (Settings → Environments): create `staging` and/or `production`, then add these environment secrets to each target:

| Secret | Value |
|---|---|
| `DEPLOY_HOST` | VM public hostname or IP (must match the host key in `DEPLOY_KNOWN_HOSTS`) |
| `DEPLOY_USER` | SSH user on the VM, e.g. `ubuntu` |
| `DEPLOY_PATH` | Absolute deploy directory, e.g. `/opt/bhejodost` |
| `DEPLOY_SSH_KEY` | Private key whose public key is in the deploy user's `authorized_keys` |
| `DEPLOY_KNOWN_HOSTS` | Verified `ssh-keyscan -H "$DEPLOY_HOST"` output |
| `GHCR_PULL_TOKEN` | PAT with `read:packages` (optional only if all three GHCR packages are public) |
| `GHCR_USERNAME` | Optional username for the token; defaults to the workflow actor |

For production, enable **Required reviewers** and restrict deployment branches/tags to protected releases in the environment settings. Each target has its own VM, DNS names, `.env.production`, and environment secrets; the same workflow deploys to either.

## 5. Publish images, then promote a release

1. Run **Publish container images** by pushing a version tag (`git tag v1.0.0 && git push origin v1.0.0`) or manually via Actions on `main`. The workflow pushes immutable tags (`v1.0.0` and/or `sha-<short>`) plus `latest` on the default branch.
2. Run **Deploy to cloud VM** with:
   - `environment`: `staging` or `production`
   - `image_tag`: an explicit immutable tag such as `v1.0.0` or `sha-abcdef0`
3. The workflow copies only the Compose file, Caddyfile, `deploy.sh`, and `backup.sh` (never `.env.production`), logs in to GHCR if needed using a temporary Docker config directory that is deleted on exit, pulls that exact tag, recreates changed containers with `up -d --wait`, and runs HTTPS smoke checks against:
   - `https://<API_DOMAIN>/api/v1/health` (status `ok`, Mongo connected, Redis ready)
   - both web apps' `/healthz`
   - deep SPA links on both web apps
   - CORS preflight from the customer origin

If a smoke check fails, the workflow fails. Roll back by running the deploy workflow again with the previous known-good image tag.

## 6. Seed the first admin (once, after first deploy)

```bash
ssh ubuntu@VM_IP
cd /opt/bhejodost
docker compose --env-file .env.production -f docker-compose.prod.yml exec api npm run seed:admin
```

The API image is built from `backend/` and includes `scripts/seedAdmin.js` at `/app/scripts/seedAdmin.js`; the container already has `APP_NAME`, `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` from `.env.production`. The seed command is idempotent: an existing admin is left unchanged. Keep `.env.production` mode 600 because it contains the seed password and all runtime secrets; if you rotate the admin credential later, update the value there and manage the account through the API/admin process. Run `docker compose --env-file .env.production -f docker-compose.prod.yml exec api npm run check:providers` at any time to verify provider configuration and live pings.

## 7. Backups

Run `backup.sh` from cron as a user allowed to run Docker (prefer root cron with restricted log file permissions):

```bash
cd /opt/bhejodost
BACKUP_RETENTION_DAYS=14 ./backup.sh
```

Example root crontab entry:

```cron
15 2 * * * cd /opt/bhejodost && BACKUP_RETENTION_DAYS=14 ./backup.sh >> /var/log/bhejodost-backup.log 2>&1
```

Backups are written to `/opt/bhejodost/backups/mongodump-<UTC>.archive.gz` (mode 600). Test restores into a temporary database before relying on them, and copy or sync backups off the VM. Also enable VM disk or provider volume snapshots for Redis AOF and Caddy certificate data, or use managed MongoDB/Redis services for production-grade PITR/HA.

## 8. Operations and hardening notes

- **TLS:** Caddy obtains and renews certificates automatically; persist the `caddy_data` volume. Check `docker compose ... logs caddy` if DNS is not yet propagating.
- **Only Caddy is public:** API, web, MongoDB, and Redis have no host-published ports. Do not add `ports:` for them.
- **Secrets:** `.env.production` stays on the server with mode 600 and is not copied by CI. The GHCR pull token is read from stdin and written only to a temporary `DOCKER_CONFIG` directory removed by an `EXIT` trap. Rotate `JWT_ACCESS_SECRET` to invalidate all sessions; rotate MongoDB/Redis passwords with care and update the matching service data.
- **Zero downtime:** A single VM restarts containers in place; expect a short interruption during rollout. For HA, use managed MongoDB/Redis, multiple API replicas with the Socket.IO Redis adapter, and a load balancer/CDN in front.
- **Observability:** `docker compose ps`, `docker compose logs -f api caddy`, and the API `/api/v1/health` endpoint. Container logs are capped at 3 × 10 MB per service.
- **CI validation:** The API job runs from `backend/` and checks all default mock/local providers with `npm run check:providers`. The Docker job validates the root development Compose config and the production Compose config with the example env file, runs `caddy validate`, and syntax-checks the deployment scripts. Actual cloud rollout requires the target VM, DNS, and GitHub environment secrets above.

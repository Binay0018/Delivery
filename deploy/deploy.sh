#!/usr/bin/env bash
# Server-side deployment helper for the single-VM production stack.
#
# Usage:
#   ./deploy.sh <image-tag> [--read-ghcr-token] [--ghcr-username <user>]
#
# Expects in the same directory:
#   docker-compose.prod.yml
#   Caddyfile
#   .env.production (mode 600, never committed)
#
# The GHCR token is read from stdin when --read-ghcr-token is passed, so it is
# not exposed in the remote command line or process args.

set -Eeuo pipefail

die() {
  printf 'deploy: ERROR: %s\n' "$*" >&2
  exit 1
}

log() {
  printf 'deploy: %s\n' "$*"
}

image_tag=""
read_ghcr_token=0
ghcr_username="${GHCR_USERNAME:-}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --read-ghcr-token)
      read_ghcr_token=1
      shift
      ;;
    --ghcr-username)
      [ "$#" -ge 2 ] || die "--ghcr-username requires a value"
      ghcr_username="$2"
      shift 2
      ;;
    -*)
      die "unknown option: $1"
      ;;
    *)
      [ -z "$image_tag" ] || die "multiple image tags provided"
      image_tag="$1"
      shift
      ;;
  esac
done

[ -n "$image_tag" ] || die "usage: ./deploy.sh <image-tag> [--read-ghcr-token] [--ghcr-username <user>]"
[[ "$image_tag" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || die "invalid image tag: $image_tag"

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir"

[ -f .env.production ] || die ".env.production is missing in $script_dir"
[ -f docker-compose.prod.yml ] || die "docker-compose.prod.yml is missing in $script_dir"
[ -f Caddyfile ] || die "Caddyfile is missing in $script_dir"

command -v docker >/dev/null 2>&1 || die "docker is not installed"
docker compose version >/dev/null 2>&1 || die "docker compose plugin is not installed"
command -v curl >/dev/null 2>&1 || die "curl is not installed"

env_value() {
  local key="$1"
  local line
  line="$(grep -E "^${key}=" .env.production | tail -n 1 || true)"
  [ -n "$line" ] || return 0
  local value="${line#*=}"
  value="${value%$'\r'}"
  value="${value%\"}"
  value="${value#\"}"
  value="${value%\'}"
  value="${value#\'}"
  printf '%s' "$value"
}

api_domain="$(env_value API_DOMAIN)"
customer_domain="$(env_value CUSTOMER_DOMAIN)"
driver_domain="$(env_value DRIVER_DOMAIN)"

[ -n "$api_domain" ] || die "API_DOMAIN is missing from .env.production"
[ -n "$customer_domain" ] || die "CUSTOMER_DOMAIN is missing from .env.production"
[ -n "$driver_domain" ] || die "DRIVER_DOMAIN is missing from .env.production"

validate_domain() {
  local name="$1"
  local value="$2"
  [[ "$value" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] ||
    die "$name must be a bare hostname without scheme, port, or path: $value"
}

validate_domain API_DOMAIN "$api_domain"
validate_domain CUSTOMER_DOMAIN "$customer_domain"
validate_domain DRIVER_DOMAIN "$driver_domain"

compose=(docker compose --env-file .env.production -f docker-compose.prod.yml)

if [ "$read_ghcr_token" = "1" ]; then
  IFS= read -r ghcr_token || true
  [ -n "${ghcr_token:-}" ] || die "expected a GHCR token on stdin"
  export GHCR_PULL_TOKEN="$ghcr_token"
fi

docker_config_dir=""
cleanup() {
  if [ -n "$docker_config_dir" ]; then
    rm -rf -- "$docker_config_dir"
  fi
}
trap cleanup EXIT

if [ -n "${GHCR_PULL_TOKEN:-}" ]; then
  [ -n "$ghcr_username" ] || die "GHCR username is required when pulling private images"
  docker_config_dir="$(mktemp -d)"
  export DOCKER_CONFIG="$docker_config_dir"
  printf '%s' "$GHCR_PULL_TOKEN" |
    docker login ghcr.io --username "$ghcr_username" --password-stdin >/dev/null
  log "logged in to ghcr.io as $ghcr_username (temporary Docker config)"
fi

export IMAGE_TAG="$image_tag"

log "validating Compose configuration for $IMAGE_TAG"
"${compose[@]}" config --quiet

log "pulling images for $IMAGE_TAG"
"${compose[@]}" pull

log "starting stack and waiting for healthchecks"
"${compose[@]}" up -d --remove-orphans --wait --wait-timeout 180

wait_http() {
  local url="$1"
  local label="$2"
  local attempts="${3:-60}"
  local attempt
  for ((attempt = 1; attempt <= attempts; attempt++)); do
    if curl -fsS --max-time 10 "$url" >/dev/null 2>&1; then
      log "$label is reachable ($url)"
      return 0
    fi
    sleep 3
  done
  die "$label health check failed after $attempts attempts: $url"
}

wait_http "https://$api_domain/api/v1/health" "API"
wait_http "https://$customer_domain/healthz" "customer web"
wait_http "https://$driver_domain/healthz" "driver web"

health_json="$(curl -fsS --max-time 10 "https://$api_domain/api/v1/health")"
case "$health_json" in
  *'"status":"ok"'*) ;;
  *) die "API health status is not ok: $health_json" ;;
esac
case "$health_json" in
  *'"db":"connected"'*) ;;
  *) die "API database is not connected: $health_json" ;;
esac
case "$health_json" in
  *'"redis":"ready"'*) ;;
  *) die "API Redis is not ready: $health_json" ;;
esac

customer_html="$(curl -fsS --max-time 10 "https://$customer_domain/orders/deep-link-check")"
case "$customer_html" in
  *'<div id="root">'*) ;;
  *) die "customer SPA deep-link fallback failed" ;;
esac

driver_html="$(curl -fsS --max-time 10 "https://$driver_domain/orders/deep-link-check")"
case "$driver_html" in
  *'<div id="root">'*) ;;
  *) die "driver SPA deep-link fallback failed" ;;
esac

preflight_headers="$(
  curl -sS --max-time 10 -D - -o /dev/null -X OPTIONS \
    "https://$api_domain/api/v1/auth/login" \
    -H "Origin: https://$customer_domain" \
    -H "Access-Control-Request-Method: POST"
)"
if ! grep -qi "^access-control-allow-origin: https://${customer_domain}" <<<"$preflight_headers"; then
  die "CORS preflight failed for https://$customer_domain"
fi

log "deployment $IMAGE_TAG verified successfully"

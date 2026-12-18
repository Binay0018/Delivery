#!/usr/bin/env bash
# One-time bootstrap for a fresh Ubuntu/Debian cloud VM.
#
# Run with sudo from the deploy user's SSH session:
#   sudo bash ./vm-setup.sh
#
# Defaults: DEPLOY_USER=${SUDO_USER:-ubuntu}, DEPLOY_PATH=/opt/livetrack.
# Optional override:
#   sudo env DEPLOY_USER=ubuntu DEPLOY_PATH=/opt/livetrack bash ./vm-setup.sh
#
# Installs Docker Engine + Compose plugin from Docker's apt repository, adds the
# deploy user to the docker group, creates the deployment directory, and enables
# a basic UFW firewall (SSH, 80, 443 TCP/UDP). Also open these ports in your
# cloud provider's firewall/security group.

set -Eeuo pipefail

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Run this script as root (for example: sudo ./vm-setup.sh)" >&2
  exit 1
fi

DEPLOY_USER="${DEPLOY_USER:-${SUDO_USER:-ubuntu}}"
DEPLOY_PATH="${DEPLOY_PATH:-/opt/livetrack}"

[ -r /etc/os-release ] || {
  echo "Cannot read /etc/os-release; Ubuntu/Debian required." >&2
  exit 1
}

# shellcheck disable=SC1091
. /etc/os-release
case "${ID:-}" in
  ubuntu | debian) ;;
  *)
    echo "Unsupported OS '${ID:-unknown}'. This script supports Ubuntu and Debian." >&2
    exit 1
    ;;
esac

if ! id -u "$DEPLOY_USER" >/dev/null 2>&1; then
  echo "DEPLOY_USER '$DEPLOY_USER' does not exist on this host." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg ufw

install -m 0755 -d /etc/apt/keyrings
curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc

architecture="$(dpkg --print-architecture)"
codename="${VERSION_CODENAME:?VERSION_CODENAME missing from /etc/os-release}"
cat >/etc/apt/sources.list.d/docker.list <<EOF
deb [arch=${architecture} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${codename} stable
EOF

apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

systemctl enable --now docker

# Docker socket access is root-equivalent; only trusted deploy users belong here.
usermod -aG docker "$DEPLOY_USER"

install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$DEPLOY_PATH"

ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

cat <<EOF
VM bootstrap complete.
- Docker: $(docker --version)
- Deploy user: ${DEPLOY_USER} (log out and back in for docker group membership)
- Deploy directory: ${DEPLOY_PATH}
- Next: point DNS A/AAAA records at this host, copy deploy files, create
  ${DEPLOY_PATH}/.env.production (mode 600), then publish and deploy via GitHub Actions.
EOF

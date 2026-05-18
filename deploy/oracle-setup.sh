#!/usr/bin/env bash
#
# HTMLForge — Oracle Cloud Always-Free setup script.
#
# Run on a fresh Ubuntu 22.04 LTS Ampere A1 instance (the always-free
# tier gives you 4 OCPU + 24 GB RAM). Idempotent — safe to re-run.
#
# Prereqs (do these yourself before running this script):
#   1. Created an "Always Free eligible" Ampere A1 VM, Ubuntu 22.04 LTS.
#   2. Opened ports 22 (SSH), 80 (HTTP), 443 (HTTPS) in the VCN security list
#      AND in the local iptables (`sudo iptables -I INPUT 6 -p tcp -m state \
#      --state NEW -m tcp --dport 80 -j ACCEPT` etc; persist with iptables-save).
#   3. SSH'd in as `ubuntu` and `git clone`'d your repo to /home/ubuntu/htmlforge.
#   4. Set DOMAIN below to the domain you've pointed at this server's public IP.
#
# Then:  cd /home/ubuntu/htmlforge && sudo bash deploy/oracle-setup.sh

set -euo pipefail

# ─── Config ─────────────────────────────────────────────────────────────
APP_DIR="/home/ubuntu/htmlforge"
APP_USER="ubuntu"
SERVICE_NAME="htmlforge"
NODE_MAJOR="20"
DOMAIN="${DOMAIN:-}"                  # e.g. export DOMAIN=htmlforge.example.com
LETSENCRYPT_EMAIL="${LETSENCRYPT_EMAIL:-}"   # required for HTTPS

if [[ $EUID -ne 0 ]]; then
  echo "Run with sudo (or as root)." >&2
  exit 1
fi

cd "${APP_DIR}"

# ─── System packages ────────────────────────────────────────────────────
echo "==> apt update + base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends \
  curl ca-certificates gnupg git build-essential \
  nginx \
  fonts-liberation \
  libasound2 libatk-bridge2.0-0 libatk1.0-0 libcairo2 libcups2 \
  libdbus-1-3 libexpat1 libfontconfig1 libgbm1 libglib2.0-0 \
  libgtk-3-0 libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 \
  libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 libxdamage1 \
  libxext6 libxfixes3 libxi6 libxrandr2 libxrender1 libxss1 libxtst6 \
  xdg-utils certbot python3-certbot-nginx

# ─── Node 20 (NodeSource) ───────────────────────────────────────────────
if ! command -v node >/dev/null || [[ "$(node -v)" != v${NODE_MAJOR}.* ]]; then
  echo "==> install Node ${NODE_MAJOR}"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi

# ─── App install ────────────────────────────────────────────────────────
echo "==> npm install (backend)"
cd "${APP_DIR}/backend"
sudo -u "${APP_USER}" npm install --omit=dev --no-fund --no-audit

# Make sure data/ exists and is owned by the app user.
mkdir -p "${APP_DIR}/backend/data/files"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}/backend/data"

# ─── .env ───────────────────────────────────────────────────────────────
ENV_FILE="${APP_DIR}/backend/.env"
if [[ ! -f "${ENV_FILE}" ]]; then
  echo "==> writing ${ENV_FILE} (you can edit it later)"
  SECRET="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
  cat > "${ENV_FILE}" <<EOF
PORT=3000
DB_PATH=./data/htmlforge.db
SESSION_SECRET=${SECRET}
SESSION_TTL_DAYS=7
COOKIE_SECURE=true
HTMLFORGE_DEFAULT_WIDTH=1280
HTMLFORGE_DEFAULT_HEIGHT=720
HTMLFORGE_DEFAULT_FPS=30
RENDER_CONCURRENCY=3
EOF
  chown "${APP_USER}:${APP_USER}" "${ENV_FILE}"
  chmod 600 "${ENV_FILE}"
fi

# ─── systemd service ────────────────────────────────────────────────────
echo "==> /etc/systemd/system/${SERVICE_NAME}.service"
cp "${APP_DIR}/deploy/htmlforge.service" "/etc/systemd/system/${SERVICE_NAME}.service"
systemctl daemon-reload
systemctl enable "${SERVICE_NAME}"
systemctl restart "${SERVICE_NAME}"

# ─── nginx reverse proxy ────────────────────────────────────────────────
NGINX_AVAIL="/etc/nginx/sites-available/${SERVICE_NAME}"
NGINX_ENABLED="/etc/nginx/sites-enabled/${SERVICE_NAME}"

if [[ -z "${DOMAIN}" ]]; then
  echo "==> nginx (no DOMAIN set — HTTP only on port 80)"
  sed "s/__DOMAIN__/_/" "${APP_DIR}/deploy/nginx-htmlforge.conf" > "${NGINX_AVAIL}"
else
  echo "==> nginx (DOMAIN=${DOMAIN})"
  sed "s/__DOMAIN__/${DOMAIN}/" "${APP_DIR}/deploy/nginx-htmlforge.conf" > "${NGINX_AVAIL}"
fi
ln -sf "${NGINX_AVAIL}" "${NGINX_ENABLED}"
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl restart nginx

# ─── Let's Encrypt ──────────────────────────────────────────────────────
if [[ -n "${DOMAIN}" && -n "${LETSENCRYPT_EMAIL}" ]]; then
  echo "==> certbot --nginx -d ${DOMAIN}"
  certbot --nginx --non-interactive --agree-tos --redirect \
    -m "${LETSENCRYPT_EMAIL}" -d "${DOMAIN}"
else
  echo "==> Skipping Let's Encrypt. To enable later:"
  echo "    DOMAIN=your.domain LETSENCRYPT_EMAIL=you@example.com sudo bash $0"
fi

# ─── Done ───────────────────────────────────────────────────────────────
echo
echo "✓ HTMLForge is running."
echo "  - service:    systemctl status ${SERVICE_NAME}"
echo "  - logs:       journalctl -u ${SERVICE_NAME} -f"
echo "  - nginx:      systemctl status nginx"
if [[ -n "${DOMAIN}" ]]; then
  echo "  - public URL: https://${DOMAIN}"
else
  echo "  - public URL: http://$(curl -s ifconfig.me)"
fi

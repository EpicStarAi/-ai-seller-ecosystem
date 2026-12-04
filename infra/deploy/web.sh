#!/usr/bin/env bash
# Deploy main to seller.puseta.website.
# Production service: ai-seller-web-mvp (systemd), working dir: /opt/ai-seller-ci/apps/web
set -euo pipefail

ROOT="${ROOT:-/opt/ai-seller-ci}"
SERVICE="${SERVICE:-ai-seller-web-mvp}"

cd "$ROOT"
echo "==> fetching main"
git fetch origin main
git checkout -B main origin/main
git reset --hard origin/main

cd apps/web
echo "==> installing dependencies"
npm ci --no-audit --no-fund

echo "==> building"
bash build-production.sh

echo "==> restarting $SERVICE"
systemctl restart "$SERVICE"
sleep 4
systemctl is-active "$SERVICE"
curl -s -o /dev/null -w "site: HTTP %{http_code}\n" -m 15 https://seller.puseta.website/login

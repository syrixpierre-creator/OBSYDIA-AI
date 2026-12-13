#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$(readlink -f "$0")")"
trap 'echo "✗ Update failed at line $LINENO. Your data and .env are untouched; the previous containers keep running if the build failed." >&2' ERR
[[ $EUID -eq 0 ]] || { echo "Run with sudo" >&2; exit 1; }
BRANCH="${OBSYDIA_BRANCH:-$(git rev-parse --abbrev-ref HEAD)}"
echo "▸ Backing up database before update"
./backup.sh --quiet || echo "! backup failed — continuing"
echo "▸ Fetching latest code ($BRANCH)"
OLD=$(git rev-parse --short HEAD)
git fetch --quiet origin "$BRANCH"
git reset --quiet --hard "origin/$BRANCH"
NEW=$(git rev-parse --short HEAD)
echo "  $OLD → $NEW"
chmod +x ./*.sh scripts/*.sh 2>/dev/null || chmod +x ./*.sh
if [[ -n "$(grep -E '^DOMAIN=.+' .env | cut -d= -f2-)" ]]; then
  sed "s|__DOMAIN__|$(grep -E '^DOMAIN=' .env | cut -d= -f2-)|g" infrastructure/caddy/Caddyfile.domain.template >infrastructure/caddy/Caddyfile
else
  cp infrastructure/caddy/Caddyfile.ip.template infrastructure/caddy/Caddyfile
fi
echo "▸ Rebuilding"
docker compose build --pull app
echo "▸ Restarting (volumes are preserved)"
PROXY_MODE="$(grep -E '^PROXY_MODE=' .env | tail -1 | cut -d= -f2- | tr -d '"' || true)"
if [[ "$PROXY_MODE" != "system" && "$PROXY_MODE" != "none" ]]; then
  OURS="$(docker compose ps -q caddy 2>/dev/null || true)"
  OTHERS="$(docker ps --no-trunc --filter publish=80 --filter publish=443 -q 2>/dev/null | grep -v "^${OURS:-none}" || true)"
  HOSTPROC="$(ss -ltnpH 2>/dev/null | grep -E ':(80|443)\s' | grep -v -E 'docker-proxy|containerd' || true)"
  if [[ -n "$OTHERS" || -n "$HOSTPROC" ]]; then
    echo "! Ports 80/443 are already used by another proxy on this server; leaving it in place (PROXY_MODE=none)."
    PROXY_MODE=none
    grep -q '^PROXY_MODE=' .env || echo "PROXY_MODE=none" >>.env
  fi
fi
if [[ "$PROXY_MODE" == "system" ]]; then
  docker compose rm -sf caddy >/dev/null 2>&1 || true
  docker compose up -d --remove-orphans app mongo
  ./scripts/system-caddy.sh
elif [[ "$PROXY_MODE" == "none" ]]; then
  docker compose rm -sf caddy >/dev/null 2>&1 || true
  docker compose up -d --remove-orphans app mongo
else
  docker compose up -d --remove-orphans
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile </dev/null >/dev/null 2>&1 || docker compose restart caddy >/dev/null 2>&1 || true
fi
for i in $(seq 1 60); do
  if docker compose exec -T app node </dev/null -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    echo "✓ Update complete — application healthy ($NEW)"
    docker image prune -f >/dev/null 2>&1 || true
    exit 0
  fi
  sleep 3
done
docker compose logs --tail=60 app
echo "✗ Application not healthy after update. Roll back with: git reset --hard $OLD && docker compose up -d --build" >&2
exit 1

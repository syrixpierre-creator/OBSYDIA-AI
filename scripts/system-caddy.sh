#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
[[ $EUID -eq 0 ]] || { echo "Run with sudo" >&2; exit 1; }
CF="${CADDYFILE:-/etc/caddy/Caddyfile}"
SNIPPET="$(dirname "$CF")/obsydia.caddy"
envval() { { grep -E "^$1=" .env 2>/dev/null || true; } | tail -1 | cut -d= -f2- | tr -d '"' | tr -d "'" ; }
DOMAIN="$(envval DOMAIN)"
SITES="$(envval SITES_BASE_DOMAIN)"
PORT="$(envval APP_HOST_PORT)"; PORT="${PORT:-8787}"
[[ -n "$DOMAIN" ]] || { echo "✗ DOMAIN is empty in .env" >&2; exit 1; }
command -v caddy >/dev/null || { echo "✗ No Caddy installed on this server (PROXY_MODE=system needs the system Caddy)" >&2; exit 1; }
[[ -f "$CF" ]] || { echo "✗ $CF not found" >&2; exit 1; }
BACKUP="$CF.before-obsydia.$(date +%Y%m%d%H%M%S)"
cp "$CF" "$BACKUP"
OLD_SNIPPET=""
[[ -f "$SNIPPET" ]] && OLD_SNIPPET="$(cat "$SNIPPET")"
sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__PORT__|$PORT|g" infrastructure/caddy/system.template >"$SNIPPET"
if [[ -n "$SITES" ]]; then
  sed -e "s|__SITES__|$SITES|g" -e "s|__PORT__|$PORT|g" infrastructure/caddy/system-sites.template >>"$SNIPPET"
fi
python3 - "$CF" "$SNIPPET" "$PORT" "$SITES" <<'PY'
import re, sys
cf, snippet, port, sites = sys.argv[1:5]
text = open(cf).read()
text = re.sub(r"[ \t]*# obsydia-begin.*?# obsydia-end[^\n]*\n", "", text, flags=re.S)
lines = [l for l in text.splitlines() if l.strip() != f"import {snippet}"]
text = "\n".join(lines).rstrip() + "\n"
if sites:
    block = f"\t# obsydia-begin\n\ton_demand_tls {{\n\t\task http://127.0.0.1:{port}/api/sites/check\n\t}}\n\t# obsydia-end\n"
    first = next((i for i, l in enumerate(text.splitlines()) if l.strip() and not l.strip().startswith("#")), None)
    rows = text.splitlines(keepends=True)
    if first is not None and rows[first].strip() == "{":
        if "on_demand_tls" not in text:
            rows.insert(first + 1, block)
        text = "".join(rows)
    elif "on_demand_tls" not in text:
        text = "{\n" + block + "}\n\n" + text
text = text.rstrip() + f"\n\nimport {snippet}\n"
open(cf, "w").write(text)
PY
if ! caddy validate --config "$CF" --adapter caddyfile >/tmp/obsydia-caddy-validate.log 2>&1; then
  cp "$BACKUP" "$CF"
  if [[ -n "$OLD_SNIPPET" ]]; then printf '%s\n' "$OLD_SNIPPET" >"$SNIPPET"; else rm -f "$SNIPPET"; fi
  tail -5 /tmp/obsydia-caddy-validate.log >&2
  echo "✗ The Caddy configuration was not valid; your previous Caddyfile was restored ($BACKUP)" >&2
  exit 1
fi
systemctl enable caddy >/dev/null 2>&1 || true
if systemctl is-active --quiet caddy; then
  systemctl reload caddy || systemctl restart caddy
else
  systemctl start caddy
fi
echo "✓ System Caddy serves $DOMAIN${SITES:+ and *.$SITES} → 127.0.0.1:$PORT (other sites untouched, backup: $BACKUP)"

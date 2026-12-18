#!/usr/bin/env sh
# Smoke test:  BASE=http://localhost sh scripts/test.sh
set -e
BASE="${BASE:-http://localhost}"
UA="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36"

echo "health:";   curl -fs "$BASE/health"; echo
RES=$(curl -fs -X POST "$BASE/api/v1/urls" -H 'Content-Type: application/json' \
  -d '{"originalUrl":"https://example.com/very/long/url","expiresInDays":30}')
echo "created: $RES"
CODE=$(echo "$RES" | sed -n 's/.*"shortCode":"\([^"]*\)".*/\1/p')
TOKEN=$(echo "$RES" | sed -n 's/.*"manageToken":"\([^"]*\)".*/\1/p')

echo "redirect headers:"; curl -s -o /dev/null -D - -A "$UA" "$BASE/$CODE" | head -3
echo "QR:"; curl -s -o /dev/null -w "%{http_code} %{content_type}\n" "$BASE/api/v1/urls/$CODE/qr"
sleep 2
echo "stats:"; curl -fs "$BASE/api/v1/urls/$CODE"; echo
echo "analytics:"; curl -fs -H "x-manage-token: $TOKEN" "$BASE/api/v1/urls/$CODE/analytics?days=7"; echo

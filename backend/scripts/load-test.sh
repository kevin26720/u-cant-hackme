#!/bin/bash
# =============================================================
# load-test.sh — HTTP load test for CiberSistema API (B-19)
# Requires: curl, ab (apache bench) OR hey
# =============================================================

set -euo pipefail

API_BASE="${API_BASE:-http://localhost:3001}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@ctf.local}"
ADMIN_PASS="${ADMIN_PASS:-Admin123!}"
CONCURRENCY="${CONCURRENCY:-10}"
REQUESTS="${REQUESTS:-100}"
TOOL="${TOOL:-ab}"   # ab | hey | curl-seq

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
title() { echo -e "\n${CYAN}════ $* ════${NC}"; }

# ── Obtain JWT token ───────────────────────────────────────────────────────────
title "Authenticating"
AUTH_RESPONSE=$(curl -sf -X POST "${API_BASE}/auth/login" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"${ADMIN_EMAIL}\",\"password\":\"${ADMIN_PASS}\"}")
TOKEN=$(echo "$AUTH_RESPONSE" | grep -o '"access_token":"[^"]*"' | cut -d'"' -f4)

if [[ -z "$TOKEN" ]]; then
    warn "Could not obtain JWT. Proceeding with unauthenticated requests for public endpoints."
fi
info "Token: ${TOKEN:0:20}..."

# ── Helper: run load test with chosen tool ─────────────────────────────────────
run_test() {
    local label="$1"
    local url="$2"
    local method="${3:-GET}"
    local data="${4:-}"
    local auth_header=""
    [[ -n "$TOKEN" ]] && auth_header="Authorization: Bearer ${TOKEN}"

    title "$label  (${CONCURRENCY}c × ${REQUESTS}r) — $method $url"

    case "$TOOL" in
        ab)
            local extra_args=("-H" "Accept: application/json")
            [[ -n "$auth_header" ]] && extra_args+=("-H" "$auth_header")
            if [[ "$method" == "POST" && -n "$data" ]]; then
                echo "$data" > /tmp/ab_post_data.json
                ab -n "$REQUESTS" -c "$CONCURRENCY" \
                    -p /tmp/ab_post_data.json \
                    -T "application/json" \
                    "${extra_args[@]}" \
                    "${url}" 2>&1 | grep -E "Requests per second|Time per request|Failed"
            else
                ab -n "$REQUESTS" -c "$CONCURRENCY" \
                    "${extra_args[@]}" \
                    "${url}" 2>&1 | grep -E "Requests per second|Time per request|Failed"
            fi
            ;;
        hey)
            local hey_args=("-n" "$REQUESTS" "-c" "$CONCURRENCY" "-m" "$method")
            [[ -n "$auth_header" ]] && hey_args+=("-H" "$auth_header")
            [[ "$method" == "POST" && -n "$data" ]] && hey_args+=("-d" "$data" "-T" "application/json")
            hey "${hey_args[@]}" "$url" 2>&1 | grep -E "Requests/sec|Slowest|Fastest|Average|Error"
            ;;
        curl-seq)
            local ok=0 fail=0 total_time=0
            for (( i=0; i<REQUESTS; i++ )); do
                local t
                t=$(curl -sf -o /dev/null -w "%{time_total}" -X "$method" \
                    -H "Content-Type: application/json" \
                    ${auth_header:+-H "$auth_header"} \
                    ${data:+-d "$data"} \
                    "$url" 2>/dev/null && echo ok || echo fail)
                case "$t" in
                    *ok)   (( ok++ ))  ;;
                    *fail) (( fail++ ));;
                esac
            done
            echo "  Sequential: ${ok} ok / ${fail} fail out of ${REQUESTS} requests"
            ;;
    esac
}

# ── Test suite ─────────────────────────────────────────────────────────────────

# 1. Public endpoints (no auth)
run_test "GET /auth/profile (unauthenticated — expect 401)" \
    "${API_BASE}/auth/profile" "GET"

# 2. Templates list (public)
run_test "GET /labs/templates (public)" \
    "${API_BASE}/labs/templates" "GET"

# 3. Login endpoint (stress test auth)
run_test "POST /auth/login" \
    "${API_BASE}/auth/login" "POST" \
    '{"email":"'"${ADMIN_EMAIL}"'","password":"'"${ADMIN_PASS}"'"}'

# 4. Authenticated: ranking
run_test "GET /ranking (authenticated)" \
    "${API_BASE}/ranking" "GET"

# 5. Authenticated: flags list
run_test "GET /flags (authenticated)" \
    "${API_BASE}/flags" "GET"

# 6. Authenticated: active instance
run_test "GET /labs/active (authenticated)" \
    "${API_BASE}/labs/active" "GET"

title "Load test complete"
echo ""
echo "  Tool:        $TOOL"
echo "  Concurrency: $CONCURRENCY"
echo "  Requests:    $REQUESTS per endpoint"
echo "  API Base:    $API_BASE"

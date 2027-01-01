#!/usr/bin/env bash
# Smoke-test the Stage 1 demo after `docker compose up`:
#
#   ./scripts/smoke.sh                       # via nginx on http://localhost
#   BASE_URL=http://localhost:3000 API_URL=http://localhost:4000 ./scripts/smoke.sh
#
# Checks every demo route returns 200 (and an unknown route 404), that the
# auth endpoints answer, that the API answers health + GraphQL, and that the
# seed produced map pins and coffees, and that image uploads round-trip
# through nginx to the S3 store.
set -euo pipefail
# With pipefail, never pipe a download into `grep -q`: grep exits at the first match, the writer gets SIGPIPE,
# and the check fails although it matched (more likely the larger the page). Let grep read it all (`>/dev/null`).

BASE_URL="${BASE_URL:-http://localhost}"
API_URL="${API_URL:-$BASE_URL}"
fail=0

# Neither helper may fail: under `set -e` + pipefail a failed curl or a grep with no match would end the script at
# `x=$(gql … | field …)` without a FAIL line (#545). An empty result is reported by the checks below instead.
gql() { # token json-body
  curl -s --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' ${1:+-H "Authorization: Bearer $1"} -d "$2" || true
}
field() { { grep -o "\"$1\":\"[^\"]*\"" || true; } | head -1 | cut -d'"' -f4; }
check_status() { # path expected
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$1") || code="000"
  if [[ "$code" == "$2" ]]; then echo "ok   $2 $1"; else echo "FAIL $1 → $code (want $2)"; fail=1; fi
}

for path in / /coffees /shops /map /menu /login /register /account /cart /dashboard /dashboard/coffees/new /admin; do
  check_status "$BASE_URL$path" 200
done
check_status "$BASE_URL/shops/__no-such-shop__" 404

# No-JavaScript rendering (#156): list pages arrive complete, not streamed into
# hidden placeholders behind a loading skeleton. React appends streamed boundaries
# as <div hidden id="S:n"> after the shell; the header search's own boundary may
# stream (its fallback is the same working form), so the check is that the cards
# are in the shell and none of them are in a streamed part.
for path in /coffees /shops; do
  page=$(curl -s --max-time 15 "$BASE_URL$path") || page=""
  shell=${page%%'<div hidden id="S:'*}
  streamed=${page:${#shell}}
  if [[ -n "$page" && "$shell" == *'<article'* && "$streamed" != *'<article'* ]]; then
    echo "ok   $path renders its list without JavaScript"
  else
    echo "FAIL $path should render its list in the HTML, not in a hidden streamed placeholder"; fail=1
  fi
done

# Navigation drawer (#175, every width since #185): the server-rendered header's menu button is a link
# to /menu (the no-JavaScript fallback), which lists the drawer's links.
home=$(curl -s --max-time 15 "$BASE_URL/") || home=""
menu=$(curl -s --max-time 15 "$BASE_URL/menu") || menu=""
if [[ "$home" == *'href="/menu"'* && "$menu" == *'href="/register"'* && "$menu" == *'href="/map"'* \
      && "$menu" == *'noindex'* ]]; then
  echo "ok   header menu link → /menu with the drawer's links (noindex)"
else
  echo "FAIL the header should link to /menu, and /menu should list the menu (and be noindex)"; fail=1
fi
# #416: from another page the link carries ?from=, and /menu's language switch posts it back as next.
listing=$(curl -s --max-time 15 "$BASE_URL/coffees?q=smoke") || listing=""
menu_from=$(curl -s --max-time 15 "$BASE_URL/menu?from=%2Fcoffees%3Fq%3Dsmoke") || menu_from=""
if [[ "$listing" == *'href="/menu?from=%2Fcoffees%3Fq%3Dsmoke"'* && "$menu_from" == *'name="next" value="/coffees?q=smoke"'* ]]; then
  echo "ok   /menu remembers the page it was opened from"
else
  echo "FAIL the menu link should carry ?from= and /menu's language switch should return there"; fail=1
fi

# Site icons (#114): served as images, not the 404 page; the home page links them.
icon_check() { # path content-type-prefix
  local ct
  ct=$(curl -s -o /dev/null -w '%{http_code} %{content_type}' --max-time 15 "$BASE_URL$1") || ct="000"
  if [[ "$ct" == "200 $2"* ]]; then echo "ok   icon $1 ($ct)"; else echo "FAIL icon $1 → $ct (want 200 $2)"; fail=1; fi
}
icon_check /favicon.ico image/
icon_check /icon.svg image/svg+xml
icon_check /apple-icon.png image/png

# Content-Security-Policy from frontend/proxy.ts: a fresh nonce per request,
# and Next puts that same nonce on its own <script> tags.
csp_page=$(curl -s -D - --max-time 15 "$BASE_URL/") || csp_page=""
csp_nonce=$(grep -i '^content-security-policy:' <<<"$csp_page" | grep -o "'nonce-[^']*'" | head -1 | sed "s/'nonce-//; s/'//" || true)
csp_again=$(curl -s -D - -o /dev/null --max-time 15 "$BASE_URL/" | grep -i '^content-security-policy:' | grep -o "'nonce-[^']*'" | head -1 || true)
if [[ -n "$csp_nonce" && "$csp_page" == *"nonce=\"$csp_nonce\""* && "$csp_again" != "'nonce-$csp_nonce'" ]]; then
  echo "ok   CSP nonce on / (per request, on Next's scripts)"
else
  echo "FAIL CSP nonce: header nonce '${csp_nonce}', second request '${csp_again}'"; fail=1
fi

# Response hardening (#100): no X-Powered-By, a Permissions-Policy on pages,
# nosniff on API responses.
page_hdrs=$(grep -i '^\(x-powered-by\|permissions-policy\):' <<<"$csp_page" | tr -d '\r' || true)
if grep -qi '^x-powered-by:' <<<"$page_hdrs"; then
  echo "FAIL page exposes $(grep -i '^x-powered-by:' <<<"$page_hdrs")"; fail=1
elif grep -qi '^permissions-policy:.*camera=().*geolocation=()' <<<"$page_hdrs"; then
  echo "ok   page headers: Permissions-Policy, no X-Powered-By"
else
  echo "FAIL Permissions-Policy missing on /"; fail=1
fi
api_hdrs=$(curl -s -o /dev/null -D - --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ __typename }"}' || true)
if grep -qi '^x-content-type-options: *nosniff' <<<"$api_hdrs"; then echo "ok   API sends nosniff"; else echo "FAIL API lacks X-Content-Type-Options: nosniff"; fail=1; fi

# sitemap.xml lists the seeded shops and coffees with <lastmod> (#80); robots.txt points at it.
sitemap=$(curl -s --max-time 15 "$BASE_URL/sitemap.xml") || sitemap=""
if [[ "$sitemap" == *"<urlset"* && "$sitemap" == *"/shops/"* && "$sitemap" == *"/coffees/"* && "$sitemap" == *"<lastmod>"* ]]; then
  echo "ok   sitemap.xml ($(grep -o '<loc>' <<<"$sitemap" | wc -l) URLs)"
else
  echo "FAIL sitemap.xml: ${sitemap:0:200}"; fail=1
fi
# Detail pages (#41): one seeded coffee and shop from the sitemap render with
# their name and share-card tags (#40); unknown ids / pages are branded 404s.
html_escape() { sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g; s/"/\&quot;/g' <<<"$1"; }
detail_check() { # path graphql-query
  local html name
  html=$(curl -s --max-time 15 -w '\n%{http_code}' "$BASE_URL$1") || html="000"
  name=$(gql "" "$2" | field name)
  if [[ "${html##*$'\n'}" == "200" && -n "$name" && "$html" == *"$(html_escape "$name")"* \
        && "$html" == *'property="og:url"'* && "$html" == *'rel="canonical"'* ]]; then
    echo "ok   200 $1 (\"$name\", og + canonical)"
  else
    echo "FAIL $1 → ${html##*$'\n'}, name '$name', og:url $([[ "$html" == *'og:url'* ]] && echo yes || echo no)"; fail=1
  fi
}
coffee_path=$(grep -o '<loc>[^<]*/coffees/[0-9a-f-]\{36\}</loc>' <<<"$sitemap" | head -1 | sed 's#<loc>[a-z]*://[^/]*##; s#</loc>##' || true)
shop_path=$(grep -o '<loc>[^<]*/shops/[a-z0-9-]*</loc>' <<<"$sitemap" | head -1 | sed 's#<loc>[a-z]*://[^/]*##; s#</loc>##' || true)
if [[ -z "$coffee_path" || -z "$shop_path" ]]; then
  echo "FAIL detail pages: no coffee / shop URL in sitemap.xml"; fail=1
else
  detail_check "$coffee_path" "$(printf '{"query":"{ coffee(id: \\"%s\\") { name } }"}' "${coffee_path##*/}")"
  # Product JSON-LD on the priced demo coffee (one price → an Offer, #740). Not the sitemap's first
  # coffee: with SEED_REFERENCE_SHOPS that can be a price-less reference coffee, which emits no Product.
  ld_path=/coffees/00000000-0000-4000-8000-000000000201
  ld=$(curl -s --max-time 15 "$BASE_URL$ld_path") || ld=""
  if grep '<script type="application/ld+json"[^>]*>{"@context":"https://schema.org","@type":"Product"' <<<"$ld" >/dev/null \
      && grep -F '"offers":{"@type":"Offer","price":450,"priceCurrency":"TWD"' <<<"$ld" >/dev/null; then
    echo "ok   Product JSON-LD with an Offer on $ld_path"
  else
    echo "FAIL no Product JSON-LD with an Offer on $ld_path"; fail=1
  fi
  detail_check "$shop_path" "$(printf '{"query":"{ shop(slug: \\"%s\\") { name } }"}' "${shop_path##*/}")"
fi
check_status "$BASE_URL/coffees/00000000-0000-4000-8000-00000000dead" 404
check_status "$BASE_URL/__no-such-page__" 404
# The 404 page names itself in the tab, not just the site name (#673); zh-TW is the default locale.
nf_title=$(curl -s --max-time 15 "$BASE_URL/__no-such-page__" | grep -o '<title>[^<]*</title>' | head -1 || true)
if [[ "$nf_title" == "<title>找不到這個頁面 | "* ]]; then
  echo "ok   404 title: $nf_title"
else
  echo "FAIL 404 title: ${nf_title:-none}"; fail=1
fi

# nginx (#64): text responses are gzipped when the client asks; the Server
# header carries no version. Skipped when BASE_URL bypasses nginx.
if [[ "$BASE_URL" == "$API_URL" ]]; then
  gz_check() { # label curl-args...
    local label=$1 hdrs; shift
    hdrs=$(curl -s -o /dev/null -D - --max-time 15 -H 'Accept-Encoding: gzip' "$@") || hdrs=""
    if grep -qi '^content-encoding: gzip' <<<"$hdrs" && grep -qi '^vary:.*accept-encoding' <<<"$hdrs"; then
      echo "ok   gzip $label"
    else
      echo "FAIL $label not gzipped: $(grep -i '^content-\(encoding\|type\)' <<<"$hdrs" | tr -d '\r' | tr '\n' ' ')"; fail=1
    fi
  }
  gz_check "/coffees (HTML)" "$BASE_URL/coffees"
  gz_check "/graphql (JSON)" "$BASE_URL/graphql" -H 'Content-Type: application/json' \
    -d '{"query":"{ originCountries { id nameEn nameZh region } processingMethods { id nameEn nameZh description } }"}'
  server=$(curl -s -o /dev/null -D - --max-time 15 "$BASE_URL/robots.txt" | grep -i '^server:' | tr -d '\r' || true)
  if [[ "$server" =~ [0-9] ]]; then echo "FAIL server version exposed: $server"; fail=1; else echo "ok   no server version (${server:-no Server header})"; fi
fi

# A missing build chunk must not be cached as immutable for a year (#383).
# Skipped when BASE_URL bypasses nginx, which adds that header.
if [[ "$BASE_URL" == "$API_URL" ]]; then
  chunk=$(curl -s -o /dev/null -D - --max-time 15 "$BASE_URL/_next/static/does-not-exist.js") || chunk=""
  if grep -qi '^cache-control:.*immutable' <<<"$chunk"; then
    echo "FAIL missing /_next/static chunk is cached immutable: $(grep -i '^\(HTTP\|cache-control\)' <<<"$chunk" | tr -d '\r' | tr '\n' ' ')"; fail=1
  else
    echo "ok   missing /_next/static chunk not immutable"
  fi
fi

# Security headers on every response through nginx, its own errors included (#738):
# each exactly once (upstream copies are hidden). Skipped when BASE_URL bypasses nginx.
if [[ "$BASE_URL" == "$API_URL" ]]; then
  sec_check() { # label curl-args...
    local label=$1 hdrs h missing=""; shift
    hdrs=$(curl -s -o /dev/null -D - --max-time 15 "$@" | tr -d '\r') || hdrs=""
    for h in 'x-content-type-options: nosniff' 'referrer-policy: strict-origin-when-cross-origin' \
             'x-frame-options: DENY' 'cross-origin-opener-policy: same-origin'; do
      [[ $(grep -ic "^$h\$" <<<"$hdrs") == 1 ]] || missing+=" [${h%%:*}]"
    done
    if [[ -z "$missing" ]]; then echo "ok   security headers on $label"; else echo "FAIL $label: missing or repeated$missing"; fail=1; fi
  }
  sec_check "/ (HTML)" "$BASE_URL/"
  sec_check "/api/health" "$BASE_URL/api/health"
  sec_check "/graphql" "$BASE_URL/graphql" -H 'Content-Type: application/json' -d '{"query":"{ __typename }"}'
  sec_check "missing /_next/static chunk" "$BASE_URL/_next/static/does-not-exist.js"
  sec_check "nginx 403 (DELETE on /${S3_BUCKET:-media}/)" -X DELETE "$BASE_URL/${S3_BUCKET:-media}/shops/x.jpg"
fi

# Site icons (#743): the hashed URL the page links is kept a year, the bare path a day.
if [[ "$BASE_URL" == "$API_URL" ]]; then
  icon_href=$(curl -s --max-time 15 "$BASE_URL/" | grep -o 'href="/icon\.svg?[^"]*"' | head -1 | sed 's/^href="//; s/"$//' || true)
  icon_cc() { curl -s -o /dev/null -D - --max-time 15 "$1" | tr -d '\r' | grep -i '^cache-control:' || true; }
  if [[ -n "$icon_href" && "$(icon_cc "$BASE_URL$icon_href")" == *immutable* && "$(icon_cc "$BASE_URL/icon.svg")" == *max-age=86400* ]]; then
    echo "ok   icons cached ($icon_href immutable, /icon.svg a day)"
  else
    echo "FAIL icon caching: '${icon_href:-no icon link}' → $(icon_cc "$BASE_URL${icon_href:-/icon.svg}")"; fail=1
  fi
fi

robots=$(curl -s --max-time 15 "$BASE_URL/robots.txt") || robots=""
if [[ "$robots" == *"Sitemap:"*"/sitemap.xml"* ]]; then echo "ok   robots.txt → sitemap"; else echo "FAIL robots.txt: ${robots:0:200}"; fail=1; fi

# Auth BFF: no refresh cookie → 401 (proves the route handler is reachable).
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST "$BASE_URL/api/auth/refresh") || code="000"
if [[ "$code" == "401" ]]; then echo "ok   401 POST /api/auth/refresh (no session)"; else echo "FAIL POST /api/auth/refresh → $code (want 401)"; fail=1; fi
check_status "$API_URL/health" 200
check_status "$API_URL/health/live" 200
check_status "$API_URL/health/ready" 200

# Readiness body (#221): database and migrations ok; the object store is only reported.
ready=$(curl -s --max-time 15 "$API_URL/health/ready") || ready=""
if [[ "$ready" == *'"database":"ok"'* && "$ready" == *'"migrations":"ok"'* ]]; then echo "ok   /health/ready: database + migrations ok"; else echo "FAIL /health/ready body: ${ready:0:200}"; fail=1; fi

# Frontend health route: build id + whether the API answered.
fe=$(curl -s --max-time 15 "$BASE_URL/api/health") || fe=""
if [[ "$fe" == *'"api":"up"'* && "$fe" == *'"build"'* ]]; then echo "ok   /api/health reports build and API up"; else echo "FAIL /api/health body: ${fe:0:200}"; fail=1; fi

# /metrics must not be reachable from outside: nginx doesn't route it (the page
# router answers 404) and the API's own port doesn't serve it either.
check_status "$BASE_URL/metrics" 404
check_status "$API_URL/metrics" 404
# Inside the compose network the internal listener serves it (skipped without docker).
if command -v docker >/dev/null 2>&1 && docker compose ps --status running backend 2>/dev/null | grep backend >/dev/null; then
  if docker compose exec -T backend wget -qO- http://127.0.0.1:9100/metrics 2>/dev/null | grep '^moni_http_requests_total' >/dev/null; then
    echo "ok   backend :9100/metrics serves Prometheus metrics (internal only)"
  else
    echo "FAIL backend :9100/metrics did not return moni_http_requests_total"; fail=1
  fi
fi

# Auth BFF through the proxy: register sets the httpOnly refresh cookie scoped
# to /api/auth; refresh trades it for a new one; replaying the previous cookie
# right away (an aborted refresh on fast navigation, #24) still works; after
# logout the cookie is cleared and refresh is refused.
jar=$(mktemp); old_jar=$(mktemp); trap 'rm -f "$jar" "$old_jar"' EXIT
bff() { # action [json]
  curl -s -o /dev/null -w '%{http_code}' --max-time 15 -b "$jar" -c "$jar" -X POST \
    -H 'Content-Type: application/json' -d "${2:-{\}}" "$BASE_URL/api/auth/$1" || echo 000
}
cookie() { awk '$6 == "mc_rt" { print $3 " " $7 }' "$1" | tail -1; }
bff_run="smokebff$(date +%s)$RANDOM"
reg=$(bff register "$(printf '{"email":"%s@example.com","password":"smoke-test-pw","displayName":"Smoke"}' "$bff_run")")
first=$(cookie "$jar"); cp "$jar" "$old_jar"
# curl's jar marks an HttpOnly cookie by prefixing its line with #HttpOnly_ (#1077).
http_only=$(awk '$6 == "mc_rt" { print ($1 ~ /^#HttpOnly_/) ? "yes" : "no" }' "$jar" | tail -1)
ref=$(bff refresh); second=$(cookie "$jar")
cp "$old_jar" "$jar"; replay=$(bff refresh); third=$(cookie "$jar")
if [[ "$reg" == "200" && "$http_only" == "yes" && "${first%% *}" == "/api/auth" && "$ref" == "200" && -n "$second" && "$second" != "$first" \
      && "$replay" == "200" && -n "$third" && "$third" != "$first" ]]; then
  echo "ok   auth cookie: register → refresh rotates → replay within grace (via $BASE_URL)"
else
  echo "FAIL auth cookie: register $reg, HttpOnly ${http_only:-no cookie}, cookie '${first%% *}', refresh $ref, replay $replay"; fail=1
fi
# Cross-site requests (#795): the BFF refuses an auth POST from a foreign
# Origin, or one the browser marks cross-site, with 403 and field "origin",
# before it reads the cookie, so the session above still refreshes; the site's
# own Origin is accepted. (The own-origin check uses SITE_URL, as the BFF does.)
xs_body=$(curl -s -w ' %{http_code}' --max-time 15 -b "$jar" -X POST -H 'Content-Type: application/json' \
  -H 'Origin: https://evil.example' -d '{}' "$BASE_URL/api/auth/logout") || xs_body="000"
xs_fetch=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -b "$jar" -X POST -H 'Content-Type: application/json' \
  -H 'Sec-Fetch-Site: cross-site' -d '{}' "$BASE_URL/api/auth/logout") || xs_fetch=000
own_origin=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -b "$jar" -c "$jar" -X POST -H 'Content-Type: application/json' \
  -H "Origin: ${SITE_URL:-$BASE_URL}" -H 'Sec-Fetch-Site: same-origin' -d '{}' "$BASE_URL/api/auth/refresh") || own_origin=000
if [[ "${xs_body##* }" == "403" && "$xs_body" == *'"field":"origin"'* && "$xs_fetch" == "403" && "$own_origin" == "200" ]]; then
  echo "ok   auth BFF: foreign Origin / cross-site POSTs refused (403 origin), own Origin accepted"
else
  echo "FAIL auth BFF origin check: foreign Origin '${xs_body:0:200}', cross-site $xs_fetch, own Origin refresh $own_origin"; fail=1
fi

# Logout (#74) ends only this browser's session, server-side, with no access
# token: the saved pre-logout cookie is refused, a second session still refreshes.
# new_jar (the change-password check below) holds a refresh cookie too, so the
# trap removes it even when a step in between fails (#785).
other_jar=$(mktemp); new_jar=$(mktemp); trap 'rm -f "$jar" "$old_jar" "$other_jar" "$new_jar"' EXIT
curl -s -o /dev/null --max-time 15 -c "$other_jar" -X POST -H 'Content-Type: application/json' \
  -d "$(printf '{"email":"%s@example.com","password":"smoke-test-pw"}' "$bff_run")" "$BASE_URL/api/auth/login" || true
cp "$jar" "$old_jar"
bff logout >/dev/null
out=$(bff refresh)
cp "$old_jar" "$jar"; revoked=$(bff refresh)
cp "$other_jar" "$jar"; kept=$(bff refresh)
if [[ "$out" == "401" && "$revoked" == "401" && "$kept" == "200" ]]; then
  echo "ok   logout: cookie cleared, old token refused, other session kept"
else
  echo "FAIL logout: refresh $out (want 401), old cookie $revoked (want 401), other session $kept (want 200)"; fail=1
fi

# register → logout above send ~12 auth POSTs in well under a second; nginx's /api/ zone allows a burst of 10 at
# 5 r/s, so on a warm stack the login below could get nginx's 429 instead of a token. Let the zone drain first.
sleep 2

# Change password through the BFF (#33): log in again, change it with the
# access token; the response sets a new cookie that refreshes, and the
# pre-change cookie is refused.
login_body=$(curl -s --max-time 15 -b "$jar" -c "$jar" -X POST -H 'Content-Type: application/json' \
  -d "$(printf '{"email":"%s@example.com","password":"smoke-test-pw"}' "$bff_run")" "$BASE_URL/api/auth/login" || true)
access=$(grep -o '"accessToken":"[^"]*"' <<<"$login_body" | cut -d'"' -f4 || true)
cp "$jar" "$old_jar"; before=$(cookie "$jar")
pw=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -b "$jar" -c "$jar" -X POST \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $access" \
  -d '{"currentPassword":"smoke-test-pw","newPassword":"smoke-test-pw-2"}' "$BASE_URL/api/auth/password" || echo 000)
after=$(cookie "$jar"); cp "$jar" "$new_jar"
cp "$old_jar" "$jar"; stale=$(bff refresh)
cp "$new_jar" "$jar"; fresh=$(bff refresh); : >"$new_jar"
if [[ -n "$access" && "$pw" == "200" && -n "$after" && "$after" != "$before" && "$stale" == "401" && "$fresh" == "200" ]]; then
  echo "ok   change password via BFF: new cookie works, old one refused"
else
  echo "FAIL change password: login token '${access:0:8}', /api/auth/password $pw, stale refresh $stale, new refresh $fresh"; fail=1
fi

# The auth calls above come faster than nginx's /api/ zone (5 r/s, burst 10, #214) refills; let it drain so the
# checks below see the app's answers, not nginx's 429.
sleep 2

# Delete account through the BFF (#91): refused without an access token; with
# one (from a refresh on the current cookie) the account goes, the cookie is
# cleared, and neither refresh nor login works afterwards.
nosess=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST -H 'Content-Type: application/json' \
  -d '{"password":"x"}' "$BASE_URL/api/auth/delete-account" || echo 000)
ref_body=$(curl -s --max-time 15 -b "$jar" -c "$jar" -X POST "$BASE_URL/api/auth/refresh" || true)
access=$(grep -o '"accessToken":"[^"]*"' <<<"$ref_body" | cut -d'"' -f4 || true)
del=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -b "$jar" -c "$jar" -X POST \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $access" \
  -d '{"password":"smoke-test-pw-2"}' "$BASE_URL/api/auth/delete-account" || echo 000)
gone_cookie=$(cookie "$jar")
gone_refresh=$(bff refresh)
gone_login=$(bff login "$(printf '{"email":"%s@example.com","password":"smoke-test-pw-2"}' "$bff_run")")
if [[ "$nosess" == "401" && -n "$access" && "$del" == "200" && -z "$gone_cookie" && "$gone_refresh" == "401" && "$gone_login" == "401" ]]; then
  echo "ok   delete account via BFF: cookie cleared, refresh + login refused"
else
  echo "FAIL delete account: no session $nosess (want 401), token '${access:0:8}', delete $del, cookie '$gone_cookie', refresh $gone_refresh, login $gone_login"; fail=1
fi

# Auth rate limit (#27): wrong-password logins for one email are refused with
# 429 + Retry-After once RATE_LIMIT_LOGIN_EMAIL_IP's burst (default 10: failures
# per email + address, #213) is spent.
rl_email="smokerl$(date +%s)$RANDOM@example.com"; rl_code=""; rl_n=0
while (( rl_n < ${SMOKE_LOGIN_BURST:-10} + 1 )); do
  rl_n=$((rl_n + 1))
  rl_code=$(bff login "$(printf '{"email":"%s","password":"wrong-password"}' "$rl_email")")
  [[ "$rl_code" == "429" ]] && break
done
rl_headers=$(curl -s -D - -o /dev/null --max-time 15 -X POST -H 'Content-Type: application/json' \
  -d "$(printf '{"email":"%s","password":"wrong-password"}' "$rl_email")" "$BASE_URL/api/auth/login" || true)
if [[ "$rl_code" == "429" ]] && grep -qi '^retry-after: [0-9]' <<<"$rl_headers"; then
  echo "ok   429 login after $rl_n attempts for one email (Retry-After set)"
else
  echo "FAIL login rate limit: attempt $rl_n → $rl_code, headers: $(head -1 <<<"$rl_headers")"; fail=1
fi

body=$(curl -s --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ shopsForMap { slug lat lng } popularCoffees(limit: 1) { id } }"}') || body=""
pins=$(grep -o '"lat":[0-9.-]*' <<<"$body" | wc -l || true)
coffees=$(grep -o '"id":"' <<<"$body" | wc -l || true)
if [[ "$body" == *'"errors"'* || "$pins" -eq 0 || "$coffees" -eq 0 ]]; then
  echo "FAIL graphql: expected map pins and popular coffees, got: ${body:0:300}"; fail=1
else
  echo "ok   graphql ($pins map pins, popular coffees present)"
fi

# Keyword search (CoffeeFilter.search): the seeded 耶加雪菲 coffee is found by
# a zh word plus its shop's English name, and /coffees?q= renders the results.
body=$(curl -s --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ coffees(filter: { search: \"耶加雪菲 dawn\" }) { total nodes { id } } }"}') || body=""
if [[ "$body" == *'"errors"'* || "$body" != *'"id":"00000000-0000-4000-8000-000000000201"'* ]]; then
  echo "FAIL search: expected the seeded 耶加雪菲 coffee, got: ${body:0:300}"; fail=1
else
  echo "ok   graphql search"
fi
# Provenance search (#120): the seeded Yirgacheffe lists region "Gedeo, Yirgacheffe".
body=$(curl -s --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ coffees(filter: { search: \"gedeo\" }) { nodes { id region altitudeMinM altitudeMaxM } } }"}') || body=""
if [[ "$body" == *'"errors"'* || "$body" != *'"id":"00000000-0000-4000-8000-000000000201","region":"Gedeo, Yirgacheffe","altitudeMinM":1800,"altitudeMaxM":2100'* ]]; then
  echo "FAIL provenance search: expected the seeded Yirgacheffe by region, got: ${body:0:300}"; fail=1
else
  echo "ok   graphql provenance search"
fi
if curl -s --max-time 15 "$BASE_URL/coffees?q=%E8%80%B6%E5%8A%A0%E9%9B%AA%E8%8F%B2" | grep '/coffees/00000000-0000-4000-8000-000000000201' >/dev/null; then
  echo "ok   /coffees?q= lists the match"
else
  echo "FAIL /coffees?q= did not list the seeded match"; fail=1
fi

# The filter checks below add inStock: true: the dev-only reference shops (#170–#174,
# SEED_REFERENCE_SHOPS=true in CI) add ~160 sold-out coffees that would push the
# seeded ones past limit: 100. Every seeded coffee has stock.
# Brew method (#122–#127): the seeded espresso blend (206) and the omni
# Huila (203) match ESPRESSO; the filter-only Yirgacheffe (201) doesn't.
body=$(curl -s --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ coffees(filter: { brewMethod: ESPRESSO, inStock: true }, limit: 100) { nodes { id brewMethod } } }"}') || body=""
if [[ "$body" == *'"errors"'* || "$body" != *'"id":"00000000-0000-4000-8000-000000000206","brewMethod":"ESPRESSO"'* \
      || "$body" != *'"id":"00000000-0000-4000-8000-000000000203","brewMethod":"OMNI"'* || "$body" == *'"brewMethod":"FILTER"'* ]]; then
  echo "FAIL brew filter: expected espresso + omni coffees only, got: ${body:0:300}"; fail=1
else
  echo "ok   graphql brew method filter"
fi

# Harvest year (#129–#134): the seed dates crops relative to the year it ran
# in, so minHarvestYear = the Yirgacheffe's year (201, last year's crop) lists
# it and not the older Huila (203) or the unset blend (206). The year is read
# back from the API, not recomputed, so a volume seeded last December still
# passes in January (#796).
recent=$(curl -s --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ coffee(id: \"00000000-0000-4000-8000-000000000201\") { harvestYear } }"}' \
  | grep -o '"harvestYear":[0-9]*' | cut -d: -f2) || recent=""
[[ "$recent" =~ ^[0-9]{4}$ ]] || recent=0
body=$(curl -s --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' \
  -d "{\"query\":\"{ coffees(filter: { minHarvestYear: $recent, inStock: true }, limit: 100) { nodes { id harvestYear } } }\"}") || body=""
if [[ "$body" == *'"errors"'* || "$body" != *"\"id\":\"00000000-0000-4000-8000-000000000201\",\"harvestYear\":$recent"* \
      || "$body" == *'00000000-0000-4000-8000-000000000203'* || "$body" == *'00000000-0000-4000-8000-000000000206'* ]]; then
  echo "FAIL harvest filter: expected recent crops only, got: ${body:0:300}"; fail=1
else
  echo "ok   graphql harvest year filter"
fi

# Cup profile removed (owner's answer on #176, #189): the coffee page no longer
# shows the scales.
page=$(curl -s --max-time 15 "$BASE_URL/coffees/00000000-0000-4000-8000-000000000201") || page=""
if [[ -n "$page" && "$page" != *'酸度'* && "$page" != *'Acidity'* ]]; then
  echo "ok   coffee page has no cup profile"
else
  echo "FAIL coffee page should not show a cup profile (酸度 / Acidity)"; fail=1
fi

# High-grown (#147, API only): 1,500 m+ leaves out the 1,000–1,400 m blend and
# coffees are judged by the top of their range.
body=$(curl -s --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ high: coffees(filter: { minAltitudeM: 1500, inStock: true }, limit: 100) { nodes { id } } }"}') || body=""
high=$(echo "$body" | grep -o '"high":{"nodes":\[[^]]*\]') || high=""
if [[ "$body" == *'"errors"'* || "$high" != *'000000000201'* || "$high" != *'000000000205'* || "$high" == *'000000000206'* ]]; then
  echo "FAIL altitude filter: got ${body:0:400}"; fail=1
else
  echo "ok   graphql altitude filter"
fi
# The /coffees page checks below add instock=1 for the same reason (the sold-out
# reference coffees would fill page 1).
# /coffees no longer offers these filters (owner, #166, #167): old links show the
# unfiltered list, the sidebar has no such fields, and cards don't show the
# brew method (the coffee page still does).
page=$(curl -s --max-time 15 "$BASE_URL/coffees?brew=espresso&harvest=recent&acidity=low&sweet=high&body=light&altitude=high&roast=dark&flavor=zzz&instock=1") || page=""
if [[ "$page" == *'/coffees/00000000-0000-4000-8000-000000000201'* && "$page" == *'/coffees/00000000-0000-4000-8000-000000000206'* \
      && "$page" != *'name="brew"'* && "$page" != *'name="roast"'* && "$page" != *'name="acidity"'* && "$page" != *'name="body"'* \
      && "$page" != *'name="harvest"'* && "$page" != *'name="sweet"'* && "$page" != *'name="altitude"'* && "$page" != *'name="flavor"'* \
      && "$page" != *' · 手沖'* && "$page" != *' · Filter<'* ]]; then
  echo "ok   /coffees ignores the removed filters and cards drop the brew method"
else
  echo "FAIL /coffees with old roast / brew / cup-profile params should list everything, without those fields or a brew tag"; fail=1
fi

# A malformed id (#179): a truncated or hand-edited link shows the list, not the error page.
page=$(curl -s --max-time 15 "$BASE_URL/coffees?origin=not-a-uuid&variety=x&process=123&instock=1") || page=""
if [[ "$page" == *'/coffees/00000000-0000-4000-8000-000000000201'* && "$page" != *'無法載入資料'* && "$page" != *'Couldn'* ]]; then
  echo "ok   /coffees ignores malformed origin / variety / process ids"
else
  echo "FAIL /coffees?origin=not-a-uuid should list the coffees, not the error state"; fail=1
fi

# A backwards price range (#180) is read the right way round, not an error.
page=$(curl -s --max-time 15 "$BASE_URL/coffees?min=900&max=100") || page=""
if [[ "$page" == *'/coffees/00000000-0000-4000-8000-000000000201'* && "$page" != *'無法載入資料'* && "$page" != *'Couldn'* \
      && "$page" == *'name="min"'*'value="100"'* ]]; then
  echo "ok   /coffees?min=900&max=100 lists NT\$100–900"
else
  echo "FAIL /coffees?min=900&max=100 should list coffees priced 100–900, not the error state"; fail=1
fi

# Filter-option counts (#150, #151): the seed has a published Ethiopian coffee
# and nothing from Laos (nor do the reference shops, #170–#174), so /coffees
# offers Ethiopia (with its count) and leaves Laos out of the origin select.
body=$(curl -s --max-time 15 "$API_URL/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ originCountries { nameEn coffeeCount } coffeeVarieties { coffeeCount } processingMethods { coffeeCount } }"}') || body=""
if [[ "$body" != *'"errors"'* && "$body" =~ \"nameEn\":\"Ethiopia\",\"coffeeCount\":[1-9] && "$body" == *'"nameEn":"Laos","coffeeCount":0'* ]]; then
  echo "ok   graphql coffeeCount on origins / varieties / processes"
else
  echo "FAIL coffeeCount: Ethiopia should be ≥ 1 and Laos 0, got ${body:0:300}"; fail=1
fi
page=$(curl -s --max-time 15 "$BASE_URL/coffees") || page=""
if [[ "$page" == *'Ethiopia（'* || "$page" == *'Ethiopia ('* ]] && [[ "$page" != *'Laos'* && "$page" != *'寮國'* ]]; then
  echo "ok   /coffees origin select lists only origins with coffees, with counts"
else
  echo "FAIL /coffees origin select should list Ethiopia with a count and leave out Laos"; fail=1
fi

# Active-filter chips + phone toggle (#152–#154): each chip links to the list
# without its filter; the toggle counts the active filters.
page=$(curl -s --max-time 15 "$BASE_URL/coffees?min=300&instock=1") || page=""
if [[ "$page" == *'href="/coffees?instock=1"'* && "$page" == *'href="/coffees?min=300"'* \
      && ( "$page" == *'移除篩選'* || "$page" == *'Remove filter'* ) \
      && ( "$page" == *'篩選（2）'* || "$page" == *'Filters (2)'* ) ]]; then
  echo "ok   /coffees shows removable filter chips and \"Filters (2)\""
else
  echo "FAIL /coffees?min=300&instock=1 should show a chip per filter and a Filters (2) toggle"; fail=1
fi

# Shop search (#75, #76): /shops?q=晨光 lists the seeded Dawn Roastery.
if curl -s --max-time 15 "$BASE_URL/shops?q=%E6%99%A8%E5%85%89" | grep '/shops/demo-roastery' >/dev/null; then
  echo "ok   /shops?q= lists the match"
else
  echo "FAIL /shops?q= should list /shops/demo-roastery"; fail=1
fi
# Shop pages have no buyer search, filters or sort (#160): old filter links
# still return the full lineup, and there is no search box or sort select.
dark=$(curl -s --max-time 15 "$BASE_URL/shops/demo-roastery?roast=DARK&q=zzz&sort=price_asc") || dark=""
if [[ "$dark" == *'/coffees/00000000-0000-4000-8000-000000000201'* && "$dark" == *'/coffees/00000000-0000-4000-8000-000000000202'* \
      && "$dark" != *'name="sort"'* && "$dark" != *'在這間店搜尋'* && "$dark" != *'Search this shop'* && "$dark" != *'name="roast"'* ]]; then
  echo "ok   shop page ignores old filter params and shows no buyer controls"
else
  echo "FAIL /shops/demo-roastery?roast=DARK&q=zzz should list the whole lineup with no search / filter / sort form"; fail=1
fi

# Sold-out archive (#163): the seeded 古吉 (its only option has no stock) is
# listed only after the archive heading; the in-stock 耶加雪菲 before it. (The
# RSC payload at the end of the HTML repeats every link, so "after" can't be
# checked for absence.)
shop=$(curl -s --max-time 15 "$BASE_URL/shops/demo-roastery") || shop=""
heading='id="shop-archive"'
before=${shop%%"$heading"*}
after=${shop#*"$heading"}
if [[ "$shop" == *"$heading"* && ( "$after" == *'已售完 · 封存'* || "$after" == *'Sold out · Archive'* ) \
      && "$after" == *'/coffees/00000000-0000-4000-8000-000000000207'* && "$before" != *'/coffees/00000000-0000-4000-8000-000000000207'* \
      && "$before" == *'/coffees/00000000-0000-4000-8000-000000000201'* ]]; then
  echo "ok   shop page lists the sold-out coffee under the archive heading"
else
  echo "FAIL /shops/demo-roastery should list coffee 207 only under 已售完 · 封存 and 201 above it"; fail=1
fi

# Most followed (#107): the seed gives 府城焙煎所 two followers, so it is the
# first shop link on /shops?sort=followers and its card shows the count.
followed=$(curl -s --max-time 15 "$BASE_URL/shops?sort=followers") || followed=""
first_shop=$(grep -o 'href="/shops/[a-z0-9-]*"' <<<"$followed" | grep -v 'href="/shops/"' | head -1 || true)
if [[ "$first_shop" == 'href="/shops/fucheng-roasting"' && "$followed" == *'2 人追蹤'* ]]; then
  echo "ok   /shops?sort=followers puts the most-followed shop first"
else
  echo "FAIL /shops?sort=followers: first shop was ${first_shop:-none}, want fucheng-roasting with 2 人追蹤"; fail=1
fi

# "You may also like" (#83, #84): the seeded 耶加雪菲 page links the seeded Kenya
# washed coffee from another shop (same process; only reachable via Coffee.similar).
if curl -s --max-time 15 "$BASE_URL/coffees/00000000-0000-4000-8000-000000000201" | grep '/coffees/00000000-0000-4000-8000-000000000204' >/dev/null; then
  echo "ok   coffee page: you may also like"
else
  echo "FAIL coffee page: expected a similar coffee from another shop (…0204)"; fail=1
fi

# ── Image storage (S3 store behind nginx at /media/) ────────────────────────
# A missing object must come back from the store as 404 (not nginx's 502/404 page),
# and listing the bucket must be refused.
# nginx caps /graphql bodies at 1 MB (#795): a bigger one never reaches the
# API (whose own cap is 100 KB and answers in JSON) and gets nginx's 413 page.
big=$(head -c 1100000 /dev/zero | tr '\0' 'a' | curl -s -w ' %{http_code}' --max-time 15 -X POST \
  -H 'Content-Type: application/json' --data-binary @- "$API_URL/graphql") || big="000"
if [[ "${big##* }" == "413" && "$big" == *'Request Entity Too Large'* ]]; then
  echo "ok   nginx: /graphql body over 1 MB → 413"
else
  echo "FAIL nginx /graphql body cap: expected nginx's 413, got '${big:0:200}'"; fail=1
fi
check_status "$BASE_URL/media/shops/__no-such-image__.png" 404
check_status "$BASE_URL/media/" 403
check_status "$BASE_URL/media/?list-type=2" 403
check_status "$BASE_URL/media/?list-type=2&prefix=shops/" 403
# Without the slash (how S3 clients list, path-style) nginx passes the request
# on instead of a 301 (#969): refused unsigned, listed when signed (the
# metadata strip in docs/DEPLOY.md syncs the bucket this way). Sorted query:
# curl signs it as written. curl adds x-amz-content-sha256 itself for s3.
check_status "$BASE_URL/media?list-type=2" 403
# Not "curl | grep -q": under pipefail curl's SIGPIPE would fail the check (#1054).
if grep -q -- '--aws-sigv4' <<<"$(curl -s --help all 2>/dev/null)"; then
  signed=$(curl -s -w ' %{http_code}' --max-time 15 \
    --aws-sigv4 "aws:amz:${S3_REGION:-us-east-1}:s3" \
    --user "${S3_ACCESS_KEY:-monica_s3}:${S3_SECRET_KEY:-monica_s3_secret}" \
    "$BASE_URL/media?list-type=2&max-keys=1") || signed="000"
  if [[ "${signed##* }" == "200" && "$signed" == *ListBucketResult* ]]; then
    echo "ok   signed listing of /media (no slash) through nginx"
  else
    echo "FAIL signed listing of /media (no slash): expected 200 + ListBucketResult, got '${signed:0:200}'"; fail=1
  fi
else
  echo "skip signed /media listing (curl has no --aws-sigv4)"
fi

# An error is never cached as if it were the image (#288): the year-long header
# is for a 200 / 206 only, a 404 (say a thumbnail asked for before its upload
# finished) carries no-store.
miss_hdrs=$(curl -s -o /dev/null -D - --max-time 15 "$BASE_URL/media/shops/__no-such-image__.png") || miss_hdrs=""
if grep -qi '^cache-control: no-store' <<<"$miss_hdrs" && ! grep -qi '^cache-control:.*immutable' <<<"$miss_hdrs"; then
  echo "ok   /media/ 404 is Cache-Control: no-store"
else
  echo "FAIL /media/ 404 should be no-store, not cached: $(grep -i '^cache-control' <<<"$miss_hdrs" || echo 'no Cache-Control header')"; fail=1
fi

# Writes need a presigned URL: a PUT with no signature is refused and leaves no object.
unsigned_key="shops/__unsigned-$$-$RANDOM.png"
unsigned_code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X PUT -H 'Content-Type: image/png' --data-binary 'unsigned' "$BASE_URL/media/$unsigned_key") || unsigned_code="000"
unsigned_get=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$BASE_URL/media/$unsigned_key") || unsigned_get="000"
if [[ "$unsigned_code" == 40[0-9] && "$unsigned_get" == "404" ]]; then
  echo "ok   unsigned PUT to /media/ refused ($unsigned_code), nothing stored"
else
  echo "FAIL unsigned PUT to /media/ → $unsigned_code, GET afterwards → $unsigned_get (want 4xx and 404)"; fail=1
fi

# End to end: a throwaway seller opens a shop, gets a presigned URL, uploads a
# file through nginx and reads it back from the public URL. This leaves a
# "smoke…" user and shop behind (fine for a dev stack; SMOKE_UPLOAD=0 skips it).
if [[ "${SMOKE_UPLOAD:-1}" != "0" ]]; then
  run="smoke$(date +%s)$RANDOM"
  token=$(gql "" "$(printf '{"query":"mutation($in: RegisterInput!) { register(input: $in) { accessToken } }","variables":{"in":{"email":"%s@example.com","password":"smoke-test-pw","displayName":"Smoke"}}}' "$run")" | field accessToken)
  shop_id=$(gql "$token" "$(printf '{"query":"mutation($in: CreateShopInput!) { createShop(input: $in) { id } }","variables":{"in":{"slug":"%s","name":"Smoke test","description":"","city":"Taipei"}}}' "$run")" | field id)
  payload="smoke-image-$run"
  size=${#payload}
  upload=$(gql "$token" "$(printf '{"query":"mutation($in: ImageUploadInput!) { createImageUpload(input: $in) { uploadUrl publicUrl } }","variables":{"in":{"kind":"SHOP_LOGO","targetId":"%s","contentType":"image/png","byteSize":%d}}}' "$shop_id" "$size")")
  upload_url=$(field uploadUrl <<<"$upload" | sed 's/\\u0026/\&/g')
  public_url=$(field publicUrl <<<"$upload")
  if [[ -z "$token" || -z "$shop_id" || -z "$upload_url" ]]; then
    echo "FAIL upload: couldn't get a presigned URL: ${upload:0:300}"; fail=1
  else
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X PUT -H 'Content-Type: image/png' --data-binary "$payload" "$upload_url") || code="000"
    got=$(curl -s --max-time 15 "$public_url") || got=""
    if [[ "$code" == "200" && "$got" == "$payload" ]]; then
      echo "ok   upload: presigned PUT + public GET via /media/"
    else
      echo "FAIL upload: PUT → $code, GET $public_url → ${got:0:100}"; fail=1
    fi

    # Uploaded files are untrusted (#214): served sandboxed, never cached on PUT.
    media_hdrs=$(curl -s -o /dev/null -D - --max-time 15 "$public_url") || media_hdrs=""
    if grep -qi "^content-security-policy: default-src 'none'; sandbox" <<<"$media_hdrs" \
      && grep -qi '^x-content-type-options: nosniff' <<<"$media_hdrs"; then
      echo "ok   /media/ GET carries the sandbox CSP + nosniff"
    else
      echo "FAIL /media/ GET headers lack the sandbox CSP / nosniff: $(head -1 <<<"$media_hdrs")"; fail=1
    fi

    # Thumbnail (#235): one presign call also signs a ".thumb.webp" beside the original.
    thumb_payload="smoke-thumb-$run"
    tsize=${#thumb_payload}
    tup=$(gql "$token" "$(printf '{"query":"mutation($in: ImageUploadInput!) { createImageUpload(input: $in) { publicUrl thumbnail { uploadUrl publicUrl } } }","variables":{"in":{"kind":"SHOP_LOGO","targetId":"%s","contentType":"image/png","byteSize":%d,"thumbnailByteSize":%d}}}' "$shop_id" "$size" "$tsize")")
    thumb_put=$(grep -o '"uploadUrl":"[^"]*"' <<<"$tup" | head -1 | cut -d'"' -f4 | sed 's/\\u0026/\&/g' || true)
    thumb_pub=$(grep -o '"publicUrl":"[^"]*"' <<<"$tup" | sed -n 2p | cut -d'"' -f4 || true)
    orig_pub=$(field publicUrl <<<"$tup")
    tcode=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X PUT -H 'Content-Type: image/webp' --data-binary "$thumb_payload" "$thumb_put") || tcode="000"
    tgot=$(curl -s --max-time 15 "$thumb_pub") || tgot=""
    if [[ -n "$thumb_put" && "$thumb_pub" == "${orig_pub%.*}.thumb.webp" && "$tcode" == "200" && "$tgot" == "$thumb_payload" ]]; then
      echo "ok   upload: thumbnail PUT + GET beside the original"
    else
      echo "FAIL upload: thumbnail PUT → $tcode, GET $thumb_pub → ${tgot:0:100} (original $orig_pub)"; fail=1
    fi

    # Mid-size (#698): the key gets an "m" marker and a ".mid.webp" is signed beside it.
    mid_payload="smoke-mid-$run"
    msize=${#mid_payload}
    mup=$(gql "$token" "$(printf '{"query":"mutation($in: ImageUploadInput!) { createImageUpload(input: $in) { publicUrl mid { uploadUrl publicUrl } } }","variables":{"in":{"kind":"SHOP_LOGO","targetId":"%s","contentType":"image/png","byteSize":%d,"midByteSize":%d}}}' "$shop_id" "$size" "$msize")")
    mid_put=$(grep -o '"uploadUrl":"[^"]*"' <<<"$mup" | head -1 | cut -d'"' -f4 | sed 's/\\u0026/\&/g' || true)
    mid_pub=$(grep -o '"publicUrl":"[^"]*"' <<<"$mup" | sed -n 2p | cut -d'"' -f4 || true)
    mid_orig=$(field publicUrl <<<"$mup")
    mcode=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X PUT -H 'Content-Type: image/webp' --data-binary "$mid_payload" "$mid_put") || mcode="000"
    mgot=$(curl -s --max-time 15 "$mid_pub") || mgot=""
    if [[ -n "$mid_put" && "${mid_orig%.*}" == *m && "$mid_pub" == "${mid_orig%.*}.mid.webp" && "$mcode" == "200" && "$mgot" == "$mid_payload" ]]; then
      echo "ok   upload: mid-size PUT + GET beside the original"
    else
      echo "FAIL upload: mid-size PUT → $mcode, GET $mid_pub → ${mgot:0:100} (original $mid_orig)"; fail=1
    fi

    # A good read carries the year-long cache header (#288: only a 200 / 206 does).
    if grep -qi '^cache-control: public, max-age=31536000, immutable' <<<"$media_hdrs"; then
      echo "ok   /media/ 200 is cached for a year"
    else
      echo "FAIL /media/ 200 should carry the year-long Cache-Control: $(grep -i '^cache-control' <<<"$media_hdrs" || echo none)"; fail=1
    fi

    # The signature covers Content-Type: a presigned PUT sent with another type
    # than the one signed (image/png) is refused (SeaweedFS answers 403) and
    # stores nothing. If a different S3 store ever accepts it, the sandbox CSP +
    # nosniff above still keep a text/html body from running, but this check
    # should then become an "info" again.
    upload2=$(gql "$token" "$(printf '{"query":"mutation($in: ImageUploadInput!) { createImageUpload(input: $in) { uploadUrl publicUrl } }","variables":{"in":{"kind":"SHOP_LOGO","targetId":"%s","contentType":"image/png","byteSize":%d}}}' "$shop_id" "$size")")
    upload_url2=$(field uploadUrl <<<"$upload2" | sed 's/\\u0026/\&/g')
    public_url2=$(field publicUrl <<<"$upload2")
    if [[ -n "$upload_url2" ]]; then
      ct_code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X PUT -H 'Content-Type: text/html' --data-binary "$payload" "$upload_url2") || ct_code="000"
      ct_get=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$public_url2") || ct_get="000"
      if [[ "$ct_code" == 40[0-9] && "$ct_get" == "404" ]]; then
        echo "ok   presigned PUT with another Content-Type refused ($ct_code), nothing stored"
      else
        echo "FAIL presigned PUT with Content-Type text/html (signed image/png) → $ct_code, GET afterwards → $ct_get (want 4xx and 404)"; fail=1
      fi
    else
      echo "FAIL upload: couldn't get a second presigned URL: ${upload2:0:300}"; fail=1
    fi
  fi
fi

# nginx only lets GET / HEAD / PUT through to the media store (#214). The
# store refuses an unsigned DELETE with 403 as well, so the check wants nginx's
# own HTML 403 page, not the store's S3 XML: without limit_except it fails (#1078).
del_resp=$(curl -s -w '\n%{http_code}' --max-time 15 -X DELETE "$BASE_URL/media/x") || del_resp=000
del_code=${del_resp##*$'\n'}
if [[ "$BASE_URL" == "$API_URL" ]]; then
  if [[ "$del_code" == "403" && "$del_resp" == *"<title>403 Forbidden</title>"* ]]; then
    echo "ok   DELETE /media/x refused by nginx (403)"
  else
    echo "FAIL DELETE /media/x → $del_code, body '${del_resp:0:120}' (want nginx's own 403 page)"; fail=1
  fi
fi

# Next's hashed assets are cached for a year (#214): scrape one href from the home page.
static_path=$(grep -o '/_next/static/[^"]*\.\(js\|css\)' <<<"${home:-}" | head -1 || true)
if [[ -n "$static_path" ]]; then
  static_hdrs=$(curl -s -o /dev/null -D - --max-time 15 "$BASE_URL$static_path") || static_hdrs=""
  if [[ "$BASE_URL" != "$API_URL" ]]; then
    # nginx sets this header; don't report a pass that wasn't checked (#674).
    echo "skip /_next/static/ cache header (BASE_URL bypasses nginx)"
  elif grep -qi '^cache-control: public, max-age=31536000, immutable' <<<"$static_hdrs"; then
    echo "ok   /_next/static/ asset has the long immutable cache header"
  else
    echo "FAIL $static_path cache-control: $(grep -i '^cache-control:' <<<"$static_hdrs" | tr -d '\r')"; fail=1
  fi
else
  echo "FAIL no /_next/static/ asset found on the home page"; fail=1
fi

# Spoofed client addresses (#211): through nginx, made-up X-Forwarded-For /
# X-Real-IP headers must not give each login attempt a fresh per-IP budget
# (RATE_LIMIT_LOGIN_IP, default 20/1m). Distinct emails, so the per-email limit
# can't be what stops it. Last, because it spends this address's login budget.
# Paced under nginx's own auth zone (5 r/s, #214), and only a 429 carrying
# Retry-After counts: that is the app's limiter, nginx's 429 has none (#571).
# Skipped when BASE_URL bypasses nginx (nothing overwrites X-Real-IP there).
if [[ "$BASE_URL" == "$API_URL" ]]; then
  sp_code=""; sp_n=0; sp_retry=""
  while (( sp_n < ${SMOKE_LOGIN_IP_BURST:-20} + 5 )); do  # +5: the bucket refills (1 per 3 s) while we pace
    sp_n=$((sp_n + 1))
    fake="203.0.113.$((sp_n % 250 + 1))"
    sp_headers=$(curl -s -D - -o /dev/null --max-time 15 -X POST -H 'Content-Type: application/json' \
      -H "X-Forwarded-For: $fake" -H "X-Real-IP: $fake" \
      -d "$(printf '{"email":"smokespoof%s%s@example.com","password":"wrong-password"}' "$RANDOM" "$sp_n")" \
      "$BASE_URL/api/auth/login" | tr -d '\r' || true)
    sp_code=$(awk 'NR == 1 { print $2 }' <<<"$sp_headers")
    sp_retry=$(grep -i '^retry-after: [0-9]' <<<"$sp_headers" || true)
    [[ "$sp_code" == "429" ]] && break
    sleep 0.3
  done
  if [[ "$sp_code" == "429" && -n "$sp_retry" ]]; then
    echo "ok   spoofed X-Forwarded-For / X-Real-IP don't reset the login limit (app 429 after $sp_n)"
  elif [[ "$sp_code" == "429" ]]; then
    echo "FAIL spoofed client addresses: 429 after $sp_n without Retry-After, so nginx answered, not the app's per-IP login limit"; fail=1
  else
    echo "FAIL spoofed client addresses: $sp_n logins with made-up addresses, last → ${sp_code:-000} (want 429)"; fail=1
  fi
fi

if [[ $fail -ne 0 ]]; then echo "smoke test FAILED"; exit 1; fi
echo "smoke test passed"

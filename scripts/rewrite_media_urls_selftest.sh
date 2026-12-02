#!/bin/sh
# Self-test for scripts/rewrite_media_urls.sql (#624). Copies the database at
# DATABASE_URL (which needs at least one shop and one coffee, e.g. the demo
# seed) into a throwaway database, saves image URLs under one media base,
# rewrites them to another and back, and checks that only that base changed:
# keys, order, other hosts and NULLs stay; a second run changes nothing; bad
# arguments fail before touching anything. Drops the copy afterwards.
#
#   DATABASE_URL=postgres://… ./scripts/rewrite_media_urls_selftest.sh
set -eu

: "${DATABASE_URL:?set DATABASE_URL}"
here=$(dirname "$0")
sql="$here/rewrite_media_urls.sql"
copy=rewrite_media_selftest
src=$(printf '%s' "$DATABASE_URL" | sed -E 's#^.*/([^/?]*)(\?.*)?$#\1#')
url=$(printf '%s' "$DATABASE_URL" | sed -E "s#/[^/?]*(\?|\$)#/$copy\1#")

q() { psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }
# Without -q, so the UPDATE n tags come through.
run() { psql -X -At -v ON_ERROR_STOP=1 "$@"; }
fail() { echo "rewrite_media_urls_selftest: $*" >&2; exit 1; }

q "$DATABASE_URL" -c "DROP DATABASE IF EXISTS $copy WITH (FORCE)" -c "CREATE DATABASE $copy TEMPLATE \"$src\""
trap 'q "$DATABASE_URL" -c "DROP DATABASE IF EXISTS $copy WITH (FORCE)" >/dev/null 2>&1 || true' EXIT

q "$url" <<'EOF'
CREATE TABLE selftest_ids AS
  SELECT (SELECT id FROM shops ORDER BY id LIMIT 1) AS shop, (SELECT id FROM coffees ORDER BY id LIMIT 1) AS coffee;
UPDATE shops SET logo_url = 'https://old.example/media/shops/' || id || '/logo.jpg', banner_url = NULL
  WHERE id = (SELECT shop FROM selftest_ids);
UPDATE coffees SET image_urls = ARRAY[
    'https://old.example/media/coffees/' || id || '/a.jpg',
    'https://elsewhere.example/media/b.jpg',
    'https://old.example/media-other/c.jpg',
    'https://old.example/media/coffees/' || id || '/d.jpg']
  WHERE id = (SELECT coffee FROM selftest_ids);
EOF

snapshot() {
  q "$url" -c "SELECT s.logo_url || '|' || COALESCE(s.banner_url, 'NULL') || '|' || array_to_string(c.image_urls, ',')
    FROM selftest_ids i JOIN shops s ON s.id = i.shop JOIN coffees c ON c.id = i.coffee"
}
before=$(snapshot)

out=$(run "$url" -v old=https://old.example/media/ -v new=https://cdn.example/m -f "$sql")
printf '%s\n' "$out" | grep -qx 'UPDATE 1' || fail "expected one shop and one coffee updated, got: $out"
after=$(snapshot)
want=$(printf '%s' "$before" | sed 's#https://old\.example/media/#https://cdn.example/m/#g')
[ "$after" = "$want" ] || fail "rewrite: got $after, want $want"
case "$after" in *'https://old.example/media-other/c.jpg'*'/d.jpg') ;; *) fail "order or a look-alike prefix changed: $after" ;; esac

again=$(run "$url" -v old=https://old.example/media -v new=https://cdn.example/m -f "$sql")
[ "$(printf '%s\n' "$again" | grep -c '^UPDATE 0$')" = 2 ] || fail "a second run changed rows: $again"

if q "$url" -v old=https://cdn.example/m -v new=https://cdn.example/m/ -f "$sql" >/dev/null 2>&1; then fail "same base accepted"; fi
if q "$url" -v old=cdn.example -v new=https://x.example -f "$sql" >/dev/null 2>&1; then fail "a base without a scheme accepted"; fi
if q "$url" -f "$sql" >/dev/null 2>&1; then fail "missing -v old / new accepted"; fi
[ "$(snapshot)" = "$after" ] || fail "a refused run changed rows"

q "$url" -v old=https://cdn.example/m -v new=https://old.example/media -f "$sql" >/dev/null
[ "$(snapshot)" = "$before" ] || fail "the round trip didn't restore the original URLs"
echo "rewrite_media_urls_selftest: ok"

#!/usr/bin/env bash
# Self-test for scripts/migrate.sh (#209), run by CI. Needs a role that can
# create databases; uses (and drops) two scratch databases on the same server.
#
#   DATABASE_URL=postgres://monica:monica_secret@localhost:5432/monicacafe ./scripts/migrate_selftest.sh
#
# 1. A fresh database gets every migration; a second run changes nothing.
# 2. An "old" database (migrations applied by hand, as before #209) is refused,
#    then brought up to date with MIGRATE_BASELINE, ending with the same columns
#    as the fresh one. Run again, it changes nothing.
# 3. A failing migration rolls back: nothing it created is left, nothing is recorded.
# 4. Every migration has a baseline marker, false at every version before it and
#    true after (#352, #1013), so MIGRATE_BASELINE works at any version.
# 5. Migrations in a folder whose path has a space, a quote and a backslash
#    apply (a checkout under "My Projects", #523).
# 6. 041 (NFC) applies over decomposed text: shop names are composed, audit-log
#    reasons stay as written (its append-only trigger refused the update, #1047),
#    and rows NFC would push past a length CHECK keep their text (#1056).
# 7. MIGRATE_LOCK_TIMEOUT needs a unit (or is 0): "10" would be 10 ms (#1081).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
url="${DATABASE_URL:?set DATABASE_URL to a database on the server to test against}"
base="${url%/*}"          # postgres://user:pw@host:port
query=""
case "$url" in *\?*) query="?${url#*\?}"; base="${url%%\?*}"; base="${base%/*}" ;; esac
fresh="mig_selftest_fresh"
odd="mig_selftest_path"
old="mig_selftest_old"
marks="mig_selftest_marks"
nfc="mig_selftest_nfc"
admin="$base/postgres$query"
db() { echo "$base/$1$query"; }

migrations=("$root"/migrations/[0-9][0-9][0-9]_*.sql)
total=${#migrations[@]}
(( total >= 2 )) || { echo "need at least two migrations"; exit 1; }
# The "old" database stops one migration short of the newest.
upto=$(basename "${migrations[total-2]}" | cut -c1-3)

scratch=$(mktemp -d)
cleanup() {
  rm -rf "$scratch"
  psql "$admin" -X -q -c "DROP DATABASE IF EXISTS $fresh" -c "DROP DATABASE IF EXISTS $old" -c "DROP DATABASE IF EXISTS $marks" -c "DROP DATABASE IF EXISTS $odd" -c "DROP DATABASE IF EXISTS $nfc" >/dev/null 2>&1 || true
}
trap cleanup EXIT
psql "$admin" -X -q -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $fresh" -c "DROP DATABASE IF EXISTS $old" \
  -c "DROP DATABASE IF EXISTS $marks" -c "DROP DATABASE IF EXISTS $odd" -c "DROP DATABASE IF EXISTS $nfc" -c "CREATE DATABASE $nfc" -c "CREATE DATABASE $odd" -c "CREATE DATABASE $fresh" -c "CREATE DATABASE $old" -c "CREATE DATABASE $marks" 2>/dev/null

fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }
count() { psql "$(db "$1")" -X -At -c "SELECT count(*) FROM schema_migrations"; }
columns() {
  psql "$(db "$1")" -X -At -c "SELECT table_name, column_name, data_type, is_nullable, coalesce(column_default, '')
    FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2"
}

# 1 ─ fresh
if DATABASE_URL="$(db $fresh)" "$root/scripts/migrate.sh" >/dev/null && [[ "$(count $fresh)" == "$total" ]]; then
  ok "fresh database: all $total migrations applied and recorded"
else
  bad "fresh database: $(count $fresh 2>/dev/null || echo none) of $total recorded"
fi
out=$(DATABASE_URL="$(db $fresh)" "$root/scripts/migrate.sh")
if [[ "$out" == *"up to date ($total migrations)"* && "$out" != *applying* ]]; then
  ok "second run on the fresh database changes nothing"
else
  bad "second run: $out"
fi

# 2 ─ old, then baseline
for f in "${migrations[@]:0:total-1}"; do
  psql "$(db $old)" -X -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || bad "applying $(basename "$f") by hand"
done
if DATABASE_URL="$(db $old)" "$root/scripts/migrate.sh" >"$scratch/out" 2>&1; then
  bad "an untracked database with tables was not refused"
elif grep -q MIGRATE_BASELINE "$scratch/out"; then
  ok "untracked database refused, pointing at MIGRATE_BASELINE"
else
  bad "refused without explaining: $(cat "$scratch/out")"
fi
out=$(MIGRATE_BASELINE="$upto" DATABASE_URL="$(db $old)" "$root/scripts/migrate.sh")
newest=$(basename "${migrations[total-1]}" .sql)
if [[ "$out" == *"applying $newest"* && "$(grep -c applying <<<"$out")" == 1 && "$(count $old)" == "$total" ]]; then
  ok "MIGRATE_BASELINE=$upto recorded 001–$upto and applied only $newest"
else
  bad "baseline run: $out"
fi
if diff <(columns $fresh) <(columns $old) >"$scratch/diff"; then
  ok "the upgraded database has the same columns as the fresh one"
else
  bad "columns differ after the upgrade:"; cat "$scratch/diff"
fi
out=$(DATABASE_URL="$(db $old)" "$root/scripts/migrate.sh")
[[ "$out" != *applying* ]] && ok "second run on the upgraded database changes nothing" || bad "rerun after baseline: $out"

# 3 ─ a failing migration
cp "$root"/migrations/*.sql "$scratch/"
printf 'CREATE TABLE selftest_half_done (id int);\nSELECT 1/0;\n' >"$scratch/999_selftest_broken.sql"
if MIGRATIONS_DIR="$scratch" DATABASE_URL="$(db $fresh)" "$root/scripts/migrate.sh" >/dev/null 2>&1; then
  bad "a failing migration was reported as success"
fi
left=$(psql "$(db $fresh)" -X -At -c "SELECT (to_regclass('selftest_half_done') IS NOT NULL)::int + (SELECT count(*) FROM schema_migrations WHERE version LIKE '999%')")
[[ "$left" == "0" ]] && ok "a failing migration is rolled back and not recorded" || bad "a failing migration left $left things behind"

# 4 ─ every migration's baseline marker (#352): false at every version before
# its migration (not only just before it: 015's "no acidity" also held before 013
# added the column, #1013) and true after.
marker_fail=0
conds=()
for f in "${migrations[@]}"; do
  v=$(basename "$f" | cut -c1-3)
  if ! cond=$(MIGRATE_PRINT_MARKER="$v" "$root/scripts/migrate.sh" 2>/dev/null); then
    bad "migration $v has no baseline marker in scripts/migrate.sh"; marker_fail=1; cond="NULL"
  fi
  conds+=("$cond")
done
# Every marker ahead of position $1 (0-based, the next migration to apply) must
# not hold. One that errors (its table isn't there yet) doesn't hold either:
# migrate.sh refuses the baseline then.
later_false() {
  local j got
  for (( j = $1; j < ${#conds[@]}; j++ )); do
    got=$(psql "$(db $marks)" -X -At -c "SELECT ${conds[$j]}" 2>/dev/null) || got="error"
    if [[ "$got" == "t" ]]; then
      bad "marker for $(basename "${migrations[$j]}" | cut -c1-3) already holds before $(basename "${migrations[$1]}")"; marker_fail=1
    fi
  done
}
for i in "${!migrations[@]}"; do
  f="${migrations[$i]}"
  later_false "$i"
  psql "$(db $marks)" -X -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || bad "applying $(basename "$f") by hand"
  after=$(psql "$(db $marks)" -X -At -c "SELECT ${conds[$i]}" 2>&1)
  if [[ "$after" != "t" ]]; then
    bad "marker for $(basename "$f" | cut -c1-3) is '$after' after it (want t)"; marker_fail=1
  fi
done
(( marker_fail == 0 )) && ok "all $total baseline markers are false at every earlier version and true after"

# 5 ─ an awkward checkout path (#523)
oddir="$scratch/my proj's \\dir/migrations"
mkdir -p "$oddir"
cp "${migrations[@]}" "$oddir/"
if MIGRATIONS_DIR="$oddir" DATABASE_URL="$(db $odd)" "$root/scripts/migrate.sh" >"$scratch/out" 2>&1 && [[ "$(count $odd)" == "$total" ]]; then
  ok "migrations under a path with a space, a quote and a backslash apply"
else
  bad "path with a space / quote / backslash: $(cat "$scratch/out")"
fi

# 6 ─ 041 over decomposed text (#1047, #1056)
nfc_fail=0
for f in "${migrations[@]}"; do
  v=$(basename "$f" | cut -c1-3)
  (( 10#$v < 41 )) || break
  psql "$(db $nfc)" -X -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { bad "applying $(basename "$f") by hand"; nfc_fail=1; }
done
psql "$(db $nfc)" -X -q -v ON_ERROR_STOP=1 >/dev/null 2>&1 <<'SQL' || { bad "inserting decomposed rows"; nfc_fail=1; }
INSERT INTO users (id, email, password_hash, display_name)
  VALUES ('00000000-0000-0000-0000-000000001047', 'nfc@example.com', 'x', 'Nfc');
INSERT INTO shops (owner_id, name, slug, city)
  VALUES ('00000000-0000-0000-0000-000000001047', U&'Jose\0301 Roasters', 'nfc-selftest', 'Taipei');
-- Composition exclusions double on NFC: 40 → 80 (city ≤ 40), 30 → 60 (display name ≤ 50) (#1056).
INSERT INTO users (id, email, password_hash, display_name)
  VALUES ('00000000-0000-0000-0000-000000001056', 'nfc-long@example.com', 'x', repeat(U&'\0958', 30));
INSERT INTO shops (owner_id, name, slug, city)
  VALUES ('00000000-0000-0000-0000-000000001056', 'Long', 'nfc-long', repeat(U&'\0958', 40));
INSERT INTO audit_log (action, target_type, target_id, reason)
  VALUES ('SUSPEND_USER', 'USER', '00000000-0000-0000-0000-000000001047', U&'Jose\0301');
SQL
if (( nfc_fail == 0 )) && out=$(psql "$(db $nfc)" -X -q -v ON_ERROR_STOP=1 -f "$root/migrations/041_text_nfc.sql" 2>&1); then
  got=$(psql "$(db $nfc)" -X -At -c "SELECT (SELECT name IS NFC NORMALIZED FROM shops WHERE slug = 'nfc-selftest')::text
    || ' ' || (SELECT reason = U&'Jose\0301' FROM audit_log)::text
    || ' ' || (SELECT city = repeat(U&'\0958', 40) FROM shops WHERE slug = 'nfc-long')::text
    || ' ' || (SELECT display_name = repeat(U&'\0958', 30) FROM users WHERE email = 'nfc-long@example.com')::text")
  [[ "$got" == "true true true true" ]] && ok "041 composes shop names, leaves audit-log reasons and rows too long once composed as written" || bad "041 over decomposed text: '$got' (want 'true true true true')"
elif (( nfc_fail == 0 )); then
  bad "041 failed over decomposed text: $out"
fi

# 7. Checked before connecting, so an unreachable URL shows which values pass.
for v in 10 10x s ms 1.5s 10S -1s " 10s"; do
  out=$(MIGRATE_LOCK_TIMEOUT="$v" MIGRATE_WAIT=0 DATABASE_URL="postgres://x@127.0.0.1:1/x" "$root/scripts/migrate.sh" 2>&1) || true
  if [[ "$out" == *"MIGRATE_LOCK_TIMEOUT must look like"* ]]; then ok "MIGRATE_LOCK_TIMEOUT '$v' handled"; else bad "MIGRATE_LOCK_TIMEOUT '$v' accepted: $out"; fi
done
for v in 0 500ms 10s 1min ""; do  # "" is the default, 10s
  out=$(MIGRATE_LOCK_TIMEOUT="$v" MIGRATE_WAIT=0 DATABASE_URL="postgres://x@127.0.0.1:1/x" "$root/scripts/migrate.sh" 2>&1) || true
  [[ "$out" != *"MIGRATE_LOCK_TIMEOUT"* ]] && ok "MIGRATE_LOCK_TIMEOUT '$v' accepted" || bad "MIGRATE_LOCK_TIMEOUT '$v' refused: $out"
done

(( fail == 0 )) && echo "migrate self-test passed" || { echo "migrate self-test FAILED"; exit 1; }

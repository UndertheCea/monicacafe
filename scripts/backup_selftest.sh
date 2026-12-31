#!/bin/sh
# Self-test for backup.sh's retention guard (#348), with no database: a fake
# pg_dump on PATH writes a dump of FAKE_DUMP_BYTES bytes into a temporary
# BACKUP_TARGET directory. Checks that a shrunk dump stops pruning on every
# run (not just the first), that BACKUP_ACCEPT_SHRINK=true lets one run prune,
# and that a normal run prunes old days; also the loop's start-up catch-up and the
# healthcheck (#1010). Runs in CI (backend job).
#
#   ./scripts/backup_selftest.sh
set -eu

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/store"

cat >"$tmp/bin/pg_dump" <<'EOF'
#!/bin/sh
out=""
while [ $# -gt 0 ]; do
  case "$1" in --file) out=$2; shift ;; esac
  shift
done
[ -z "${FAKE_DUMP_STARTED:-}" ] || : >"$FAKE_DUMP_STARTED"
[ -z "${FAKE_DUMP_SLEEP:-}" ] || exec sleep "$FAKE_DUMP_SLEEP"
# No --file: the encrypted path streams to stdout (dies of SIGPIPE if age has gone).
[ -n "$out" ] || exec head -c "${FAKE_DUMP_BYTES:?}" /dev/zero
head -c "${FAKE_DUMP_BYTES:?}" /dev/zero >"$out"
EOF
# A fake age (#962): FAKE_AGE_FAIL=1 exits at once, as a bad recipient or key does.
# Encrypting copies stdin to -o; decrypting (-d) copies the file to stdout.
cat >"$tmp/bin/age" <<'EOF'
#!/bin/sh
[ -z "${FAKE_AGE_FAIL:-}" ] || { echo "fake age: bad key" >&2; exit 1; }
out=""; dec=0; in=""
while [ $# -gt 0 ]; do
  case "$1" in -o) out=$2; shift ;; -r|-i) shift ;; -d) dec=1 ;; *) in=$1 ;; esac
  shift
done
if [ "$dec" = 1 ]; then exec cat "$in"; fi
exec cat >"$out"
EOF
# A fake psql (restore.sh's empty-database check) and pg_restore: FAKE_RESTORE_FAIL=1
# stops at once without reading, as an --exit-on-error restore does on its first error.
cat >"$tmp/bin/psql" <<'EOF'
#!/bin/sh
echo 0
EOF
cat >"$tmp/bin/pg_restore" <<'EOF'
#!/bin/sh
[ -z "${FAKE_RESTORE_FAIL:-}" ] || { echo "fake pg_restore: error" >&2; exit 1; }
cat >/dev/null
EOF
# A fake curl that records the URL it was asked for (the BACKUP_PING_URL pings).
cat >"$tmp/bin/curl" <<'EOF'
#!/bin/sh
for a in "$@"; do last=$a; done
echo "$last" >>"${FAKE_PINGS:?}"
echo "$*" >>"$FAKE_PINGS.args"
EOF
chmod +x "$tmp/bin/pg_dump" "$tmp/bin/curl" "$tmp/bin/age" "$tmp/bin/psql" "$tmp/bin/pg_restore"

fail() { echo "backup_selftest: FAIL: $*" >&2; exit 1; }
count() { find "$tmp/store" -maxdepth 1 -type f -name 'monicacafe_*.dump' | wc -l | tr -d ' '; }

# Ten good dumps on old days (all Mondays by name, so no weekly keeps).
for d in 01 02 03 04 05 06 07 08 09 10; do
  head -c 10000 /dev/zero >"$tmp/store/monicacafe_202601${d}_030000_mon.dump"
done

run() { # $1: dump size; extra env as further args. Prints the exit status.
  bytes=$1; shift
  sleep 1 # file names carry the second; two runs must not share one
  rc=0
  env PATH="$tmp/bin:$PATH" FAKE_DUMP_BYTES="$bytes" DATABASE_URL=postgres://x@localhost/x \
    BACKUP_TARGET="$tmp/store" BACKUP_ALLOW_PLAINTEXT=true BACKUP_TARGET_ANY=true "$@" \
    sh "$here/backup.sh" >"$tmp/out" 2>"$tmp/err" || rc=$?
  echo "$rc"
}

# 1. An emptied database: kept, nothing pruned, non-zero exit.
[ "$(run 100)" = 1 ] || fail "a shrunk dump should exit 1: $(cat "$tmp/err")"
[ "$(count)" = 11 ] || fail "a shrunk dump pruned something ($(count) dumps left)"
grep -q 'under 50% of the largest' "$tmp/err" || fail "no shrink error logged"

# 2. The next night is just as small: still refused, still nothing pruned.
[ "$(run 100)" = 1 ] || fail "the second shrunk dump in a row should exit 1 (#348)"
[ "$(count)" = 12 ] || fail "the second shrunk dump pruned something ($(count) dumps left)"

# 3. A bad override value is refused before anything is dumped.
[ "$(run 100 BACKUP_ACCEPT_SHRINK=yes)" = 1 ] || fail "BACKUP_ACCEPT_SHRINK=yes should be refused"
grep -q 'BACKUP_ACCEPT_SHRINK must be' "$tmp/err" || fail "no message for a bad BACKUP_ACCEPT_SHRINK"
[ "$(count)" = 12 ] || fail "a refused run stored a dump"

# 4. The operator accepts the shrink: this run prunes (today + the 6 newest old days stay).
[ "$(run 100 BACKUP_ACCEPT_SHRINK=true)" = 0 ] || fail "BACKUP_ACCEPT_SHRINK=true should succeed: $(cat "$tmp/err")"
grep -q '"pruned":6' "$tmp/out" || fail "expected 6 pruned, got: $(cat "$tmp/out")"
[ "$(count)" = 7 ] || fail "expected 7 dumps after pruning, found $(count)"

# 5. The accepted shrink left a marker, and it is not a dump: never counted, never pruned.
ls "$tmp/store"/shrink_accepted_* >/dev/null 2>&1 || fail "no shrink_accepted marker stored (#380)"
[ "$(find "$tmp/store" -maxdepth 1 -name 'shrink_accepted_*' | wc -l | tr -d ' ')" = 1 ] || fail "expected one marker"

# 6. The next night is just as small. The old big dumps are still kept, but the
# baseline starts at the accepted dump, so this passes and prunes (#380).
[ "$(run 100)" = 0 ] || fail "a small dump after an accepted shrink should pass (#380): $(cat "$tmp/err")"
grep -q '"pruned":1' "$tmp/out" || fail "expected 1 pruned (the accepted dump, same day), got: $(cat "$tmp/out")"
[ "$(count)" = 7 ] || fail "expected 7 dumps, found $(count)"
ls "$tmp/store"/shrink_accepted_* >/dev/null 2>&1 || fail "the marker was pruned"

# 7. A normal dump, then a further big drop: still caught against the new baseline.
[ "$(run 6000)" = 0 ] || fail "a bigger dump should succeed: $(cat "$tmp/err")"
[ "$(run 2000)" = 1 ] || fail "a further drop under 50% should still exit 1 (#380)"
grep -q 'under 50% of the largest' "$tmp/err" || fail "no shrink error logged for the further drop"

# 10. A local target that is not on a volume is refused (#382); a bad override value too.
[ "$(run 100 BACKUP_TARGET_ANY=false)" = 1 ] || fail "a target outside /backups should be refused (#382)"
grep -q 'neither /backups' "$tmp/err" || fail "no message for a target outside the volume: $(cat "$tmp/err")"
[ "$(run 100 BACKUP_TARGET_ANY=false BACKUP_TARGET=/backups/../tmp/x)" = 1 ] || fail "a .. path out of /backups should be refused"
[ "$(run 100 BACKUP_TARGET_ANY=maybe)" = 1 ] || fail "BACKUP_TARGET_ANY=maybe should be refused"
[ "$(count)" = 8 ] || fail "a refused run stored a dump ($(count))"

# 8. SIGTERM mid-dump (docker stop, #381): exit 143, a /fail ping, no work dir, no partial.
mkdir -p "$tmp/tmpdir"
sleep 1
env PATH="$tmp/bin:$PATH" TMPDIR="$tmp/tmpdir" FAKE_DUMP_BYTES=100 FAKE_DUMP_SLEEP=30 \
  FAKE_DUMP_STARTED="$tmp/started" FAKE_PINGS="$tmp/pings" BACKUP_PING_URL=http://ping.invalid/x \
  DATABASE_URL=postgres://x@localhost/x BACKUP_TARGET="$tmp/store" BACKUP_ALLOW_PLAINTEXT=true BACKUP_TARGET_ANY=true \
  sh "$here/backup.sh" >"$tmp/out" 2>"$tmp/err" &
pid=$!
i=0
while [ ! -e "$tmp/started" ] && [ "$i" -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
[ -e "$tmp/started" ] || fail "the slow fake pg_dump never started"
kill -TERM "$pid"
rc=0; wait "$pid" || rc=$?
[ "$rc" = 143 ] || fail "SIGTERM should exit 143, got $rc: $(cat "$tmp/err")"
grep -qx 'http://ping.invalid/x/fail' "$tmp/pings" || fail "no /fail ping after SIGTERM: $(cat "$tmp/pings" 2>&1)"
# The ping's retries must end inside the compose stop_grace_period (30 s, #543): 5 s attempts, none after 15 s.
grep -q -- '-m 5 .*--retry-max-time 15 ' "$tmp/pings.args" || fail "the ping has no time cap: $(cat "$tmp/pings.args")"
[ -z "$(ls -A "$tmp/tmpdir")" ] || fail "the work dir was left behind: $(ls -A "$tmp/tmpdir")"
[ -z "$(find "$tmp/store" -maxdepth 1 -name '.*.partial')" ] || fail "a .partial was left in the target"
[ "$(count)" = 8 ] || fail "SIGTERM changed the stored dumps ($(count))"

# 9. backup_loop.sh stops promptly on SIGTERM while waiting for the next night.
BACKUP_HOUR=3 sh "$here/backup_loop.sh" >"$tmp/loop.out" 2>&1 &
pid=$!
sleep 1
kill -TERM "$pid"
i=0
while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 30 ]; do sleep 0.1; i=$((i + 1)); done
if kill -0 "$pid" 2>/dev/null; then kill -9 "$pid"; fail "backup_loop.sh ignored SIGTERM"; fi
rc=0; wait "$pid" || rc=$?
[ "$rc" = 143 ] || fail "backup_loop.sh should exit 143 on SIGTERM, got $rc"

# 10. The weekday in the name is English whatever the host locale (#694): the weekly
# keep matches "_sun". Setting the variables is enough, the locale needn't be installed.
[ "$(run 10000 LC_ALL=zh_TW.UTF-8 LANG=zh_TW.UTF-8 LC_TIME=zh_TW.UTF-8)" = 0 ] || fail "run under zh_TW failed: $(cat "$tmp/err")"
newest=$(find "$tmp/store" -maxdepth 1 -name 'monicacafe_2*' | sort | tail -n 1 | xargs basename)
echo "$newest" | grep -Eq '^monicacafe_[0-9]{8}_[0-9]{6}_(mon|tue|wed|thu|fri|sat|sun)\.dump$' || fail "name under zh_TW is not English: $newest"

# 11. Which side failed (#962). An age that refuses the recipient is named, not the
# pg_dump that broke on the pipe after it.
mkdir -p "$tmp/enc"
rc=0
env PATH="$tmp/bin:$PATH" FAKE_DUMP_BYTES=1000000 FAKE_AGE_FAIL=1 DATABASE_URL=postgres://x@localhost/x \
  BACKUP_TARGET="$tmp/enc" BACKUP_TARGET_ANY=true BACKUP_AGE_RECIPIENT=age1fake \
  sh "$here/backup.sh" >"$tmp/out" 2>"$tmp/err" || rc=$?
[ "$rc" != 0 ] || fail "a failing age should fail the backup"
grep -q 'age failed' "$tmp/err" || fail "a failing age was not named: $(cat "$tmp/err")"
if grep -q 'pg_dump failed' "$tmp/err"; then fail "a failing age was blamed on pg_dump: $(cat "$tmp/err")"; fi
# A restore whose pg_restore stops early (age then dies of SIGPIPE) names pg_restore;
# a wrong key still names the key. The dump is larger than a pipe buffer.
head -c 1000000 /dev/zero >"$tmp/enc/x.dump.age"
: >"$tmp/key"
restore() {
  rc=0
  env PATH="$tmp/bin:$PATH" DATABASE_URL=postgres://x@localhost/x BACKUP_AGE_IDENTITY="$tmp/key" "$@" \
    sh "$here/restore.sh" "$tmp/enc/x.dump.age" >"$tmp/out" 2>"$tmp/err" || rc=$?
  echo "$rc"
}
[ "$(restore FAKE_RESTORE_FAIL=1)" = 1 ] || fail "a failing pg_restore should exit 1: $(cat "$tmp/err")"
grep -q 'pg_restore failed' "$tmp/err" || fail "a failing pg_restore was not named: $(cat "$tmp/err")"
if grep -q 'BACKUP_AGE_IDENTITY' "$tmp/err"; then fail "a failing pg_restore was blamed on the key: $(cat "$tmp/err")"; fi
# The same where SIGPIPE is ignored (as on some CI runners): age then exits 1 on a
# "broken pipe" write error instead of dying of the signal.
rc=0
env PATH="$tmp/bin:$PATH" DATABASE_URL=postgres://x@localhost/x BACKUP_AGE_IDENTITY="$tmp/key" FAKE_RESTORE_FAIL=1 \
  sh -c 'trap "" PIPE; exec sh "$1" "$2"' sh "$here/restore.sh" "$tmp/enc/x.dump.age" >"$tmp/out" 2>"$tmp/err" || rc=$?
[ "$rc" = 1 ] && grep -q 'pg_restore failed' "$tmp/err" || fail "SIGPIPE ignored: a failing pg_restore was not named: $(cat "$tmp/err")"
[ "$(restore FAKE_AGE_FAIL=1)" = 1 ] || fail "a wrong key should exit 1"
grep -q 'wrong BACKUP_AGE_IDENTITY' "$tmp/err" || fail "a wrong key was not named: $(cat "$tmp/err")"

# 12. restore_media.sh --from-backup-bucket reads the media folder backup.sh wrote,
# whatever the prefix's spelling (#963). A fake aws records each sync's source and
# drops one file into a local destination.
cat >"$tmp/bin/aws" <<'EOF'
#!/bin/sh
while [ $# -gt 2 ]; do shift; done
echo "$1" >>"${FAKE_AWS_LOG:?}"
case "$2" in s3://*) ;; *) mkdir -p "$2" && : >"$2/img.jpg" ;; esac
EOF
chmod +x "$tmp/bin/aws"
media_src() { # $@: env for the prefix; prints the s3:// source read
  : >"$tmp/aws.log"
  env PATH="$tmp/bin:$PATH" FAKE_AWS_LOG="$tmp/aws.log" S3_BUCKET=media S3_ACCESS_KEY=k S3_SECRET_KEY=s \
    S3_INTERNAL_ENDPOINT=http://s3 BACKUP_S3_BUCKET=bk BACKUP_S3_ACCESS_KEY=k BACKUP_S3_SECRET_KEY=s "$@" \
    sh "$here/restore_media.sh" --from-backup-bucket >"$tmp/out" 2>"$tmp/err" || fail "restore_media failed: $(cat "$tmp/err")"
  head -n 1 "$tmp/aws.log"
}
[ "$(media_src BACKUP_S3_PREFIX=prod)" = "s3://bk/prod/media" ] || fail "prefix without a slash: $(cat "$tmp/aws.log")"
[ "$(media_src BACKUP_S3_PREFIX=prod/)" = "s3://bk/prod/media" ] || fail "prefix with a slash: $(cat "$tmp/aws.log")"
[ "$(media_src BACKUP_S3_PREFIX=)" = "s3://bk/media" ] || fail "empty prefix: $(cat "$tmp/aws.log")"
unset BACKUP_S3_PREFIX
[ "$(media_src)" = "s3://bk/monicacafe/media" ] || fail "default prefix: $(cat "$tmp/aws.log")"

# 13. S3 mode with the key BACKUP.md describes (write / list / delete, no read):
# head-object is refused, so dump sizes must come from the listing (#985). A fake
# aws keeps the bucket in a directory.
mkdir -p "$tmp/bucket/monicacafe"
cat >"$tmp/bin/aws" <<'EOF'
#!/bin/sh
bucket=${FAKE_BUCKET:?}
case "$1 $2" in
  "s3api head-object") echo "An error occurred (403) when calling the HeadObject operation: Forbidden" >&2; exit 254 ;;
  "s3api list-objects-v2")
    prefix=""; query=""
    while [ $# -gt 0 ]; do
      case "$1" in --prefix) prefix=$2; shift ;; --query) query=$2; shift ;; esac
      shift
    done
    rows=$(cd "$bucket" && find . -type f | sed 's|^\./||' | sort | while read -r k; do
      case "$k" in "$prefix"*) ;; *) continue ;; esac
      case "${k#"$prefix"}" in */*) continue ;; esac
      case "$query" in *Size*) printf '%s\t%s\n' "$k" "$(wc -c <"$bucket/$k" | tr -d ' ')" ;; *) printf '%s\n' "$k" ;; esac
    done)
    if [ -z "$rows" ]; then echo None
    else case "$query" in *Size*) printf '%s\n' "$rows" ;; *) printf '%s\n' "$rows" | paste -s - ;; esac; fi ;;
  "s3 cp")
    for a in "$@"; do case "$a" in s3://*) dst=${a#s3://*/} ;; -*|s3|cp) ;; *) src=$a ;; esac; done
    mkdir -p "$bucket/$(dirname "$dst")" && cp "$src" "$bucket/$dst" ;;
  "s3 rm") for a in "$@"; do case "$a" in s3://*) rm -f "$bucket/${a#s3://*/}" ;; esac; done ;;
  *) echo "fake aws: unexpected $*" >&2; exit 2 ;;
esac
EOF
chmod +x "$tmp/bin/aws"
s3run() { # $1: dump size. Prints the exit status.
  sleep 1
  rc=0
  env PATH="$tmp/bin:$PATH" FAKE_BUCKET="$tmp/bucket" FAKE_DUMP_BYTES="$1" DATABASE_URL=postgres://x@localhost/x \
    BACKUP_S3_BUCKET=bk BACKUP_S3_ACCESS_KEY=k BACKUP_S3_SECRET_KEY=s BACKUP_ALLOW_PLAINTEXT=true \
    sh "$here/backup.sh" >"$tmp/out" 2>"$tmp/err" || rc=$?
  echo "$rc"
}
head -c 10000 /dev/zero >"$tmp/bucket/monicacafe/monicacafe_20260101_030000_thu.dump"
[ "$(s3run 10000)" = 0 ] || fail "S3 backup with an earlier dump and no read access failed: $(cat "$tmp/err")"
[ "$(find "$tmp/bucket/monicacafe" -name 'monicacafe_*.dump' | wc -l | tr -d ' ')" = 2 ] || fail "S3 backup did not upload: $(ls "$tmp/bucket/monicacafe")"
# The listing's sizes still drive the shrink guard: a tiny dump fails the run.
[ "$(s3run 100)" != 0 ] || fail "S3: a dump under 50% of the largest should fail"
grep -q 'may have been emptied' "$tmp/err" || fail "S3 shrink guard not named: $(cat "$tmp/err")"

# 14. The healthcheck (#1010): .loop_started counts only before the first success.
mkdir -p "$tmp/hc"
health() { rc=0; BACKUP_MARKER="$tmp/hc/.last_success" sh "$here/backup_healthcheck.sh" 2>"$tmp/err" || rc=$?; echo "$rc"; }
now=$(date +%s)
old=$((now - 100 * 3600))
[ "$(health)" = 1 ] || fail "healthcheck passes with no marker at all"
echo "$now" >"$tmp/hc/.loop_started"
[ "$(health)" = 0 ] || fail "a new setup should get a full window: $(cat "$tmp/err")"
echo "$old" >"$tmp/hc/.loop_started"
[ "$(health)" = 1 ] || fail "a setup that never succeeded should become unhealthy"
echo "$old" >"$tmp/hc/.last_success"
echo "$now" >"$tmp/hc/.loop_started"
[ "$(health)" = 1 ] || fail "a fresh .loop_started hid an old last success (#1010)"
echo "$now" >"$tmp/hc/.last_success"
[ "$(health)" = 0 ] || fail "healthcheck fails right after a success: $(cat "$tmp/err")"
# A zero-padded limit is decimal, not octal (#1043): "08" works, "010" is 10 h, not 8.
echo $((now - 9 * 3600)) >"$tmp/hc/.last_success"
[ "$(BACKUP_MAX_AGE_HOURS=08 health)" = 1 ] || fail "BACKUP_MAX_AGE_HOURS=08 passed a 9 h old backup"
grep -q 'limit 8h' "$tmp/err" || fail "BACKUP_MAX_AGE_HOURS=08 misread: $(cat "$tmp/err")"
[ "$(BACKUP_MAX_AGE_HOURS=010 health)" = 0 ] || fail "BACKUP_MAX_AGE_HOURS=010 read as octal 8: $(cat "$tmp/err")"
echo "$now" >"$tmp/hc/.last_success"

# 15. backup_loop.sh at start (#1010, #1014): an overdue backup runs before the first sleep,
# a recent one does not, and BACKUP_RUN_NOW on top of an overdue one runs only once.
# $1: age of the last success in seconds, or "none" for no marker; extra env as
# further args. $started_at: what .loop_started holds, empty for no file. Sets $runs.
started_at=1000
loop_start() {
  rm -rf "$tmp/loop" && mkdir -p "$tmp/loop/store"
  [ "$1" = none ] || echo $(($(date +%s) - $1)) >"$tmp/loop/.last_success"
  [ -z "$started_at" ] || echo "$started_at" >"$tmp/loop/.loop_started"
  shift
  env PATH="$tmp/bin:$PATH" FAKE_DUMP_BYTES=1000 DATABASE_URL=postgres://x@localhost/x \
    BACKUP_TARGET="$tmp/loop/store" BACKUP_ALLOW_PLAINTEXT=true BACKUP_TARGET_ANY=true \
    BACKUP_MARKER="$tmp/loop/.last_success" BACKUP_HOUR=3 "$@" \
    sh "$here/backup_loop.sh" >"$tmp/loop.out" 2>&1 &
  pid=$!
  i=0
  while ! grep -q 'next backup in' "$tmp/loop.out" && [ "$i" -lt 100 ]; do sleep 0.1; i=$((i + 1)); done
  grep -q 'next backup in' "$tmp/loop.out" || { kill "$pid"; fail "backup_loop.sh never got to sleep: $(cat "$tmp/loop.out")"; }
  # Only what ran before the first sleep.
  runs=$(sed '/next backup in/,$d' "$tmp/loop.out" | grep -c '"file":' || true)
  kill -TERM "$pid"
  wait "$pid" || true
}
loop_start $((25 * 3600))
[ "$runs" = 1 ] || fail "an overdue backup should run before sleeping: $(cat "$tmp/loop.out")"
[ "$(cat "$tmp/loop/.loop_started")" = 1000 ] || fail ".loop_started was overwritten"
loop_start 3600
[ "$runs" = 0 ] || fail "a recent success should not dump at start: $(cat "$tmp/loop.out")"
loop_start $((25 * 3600)) BACKUP_RUN_NOW=true
[ "$runs" = 1 ] || fail "BACKUP_RUN_NOW with an overdue backup should run once, ran $runs: $(cat "$tmp/loop.out")"
# No success yet (#1014): the first start counts instead.
started_at=$(($(date +%s) - 25 * 3600))
loop_start none
[ "$runs" = 1 ] || fail "a setup with no success for 25h should run once at start, ran $runs: $(cat "$tmp/loop.out")"
started_at=$(date +%s)
loop_start none
[ "$runs" = 0 ] || fail "a new setup should not dump at start: $(cat "$tmp/loop.out")"
started_at=""
loop_start none
[ "$runs" = 0 ] || fail "a first ever start should not dump at once: $(cat "$tmp/loop.out")"

# 16. A tiny dump stored later the same day (a run while the database was empty) never
# wins over that day's good one (#1037), in the daily slots and in the weekly one.
days="$tmp/days"
mkdir -p "$days"
dump() { head -c "$2" /dev/zero >"$days/monicacafe_$1.dump"; }
dump 20260104_030000_sun 1000 # a Sunday older than the 7 latest days: weekly keep only
dump 20260104_140000_sun 10
for d in 05_030000_mon 06_030000_tue 07_030000_wed 08_030000_thu 09_030000_fri 10_030000_sat; do
  dump "202601$d" 1000
done
dump 20260112_030000_mon 1000 # "yesterday"
dump 20260112_140000_mon 10
[ "$(run 1000 BACKUP_TARGET="$days")" = 0 ] || fail "a normal run after a tiny dump failed: $(cat "$tmp/err")"
[ -f "$days/monicacafe_20260112_030000_mon.dump" ] || fail "a 10-byte dump won over the same day's 1000-byte one (#1037)"
[ -f "$days/monicacafe_20260104_030000_sun.dump" ] || fail "the weekly slot dropped Sunday's good dump (#1037)"
# The new dump is kept even when it is the day's small one, next to the large one.
[ "$(run 10 BACKUP_TARGET="$days" BACKUP_ACCEPT_SHRINK=true)" = 0 ] || fail "accepted shrink failed: $(cat "$tmp/err")"
[ "$(find "$days" -name "monicacafe_$(TZ=UTC-8 date +%Y%m%d)_*.dump" | wc -l | tr -d ' ')" = 2 ] \
  || fail "expected today's good and new dumps: $(ls "$days")"

# 17. restore_media.sh restores each .webp with the type its bytes say (#1065): Safari's
# derivatives are JPEG under ".thumb.webp" keys. A fake aws logs each upload sync as
# "<content type or guess> <relative file>" lines.
cat >"$tmp/bin/aws" <<'EOF'
#!/bin/sh
ct=guess; ex=""
while [ $# -gt 2 ]; do
  case "$1" in --content-type) ct=$2; shift ;; --exclude) ex=$2; shift ;; esac
  shift
done
case "$2" in s3://*) ;; *) echo "fake aws: unexpected download $*" >&2; exit 2 ;; esac
(cd "$1" && find . -type f | sed 's|^\./||') | while IFS= read -r f; do
  case "$f" in $ex) ;; *) echo "$ct $f" ;; esac
done >>"${FAKE_AWS_LOG:?}"
EOF
chmod +x "$tmp/bin/aws"
m="$tmp/media-src"
mkdir -p "$m/coffees/c1"
printf '\377\330\377\340JFIF' >"$m/coffees/c1/a.thumb.webp"
printf 'RIFF\0\0\0\0WEBPVP8 ' >"$m/coffees/c1/b.mid.webp"
printf '\377\330\377\340JFIF' >"$m/coffees/c1/c.jpg"
: >"$tmp/aws.log"
env PATH="$tmp/bin:$PATH" FAKE_AWS_LOG="$tmp/aws.log" S3_BUCKET=media S3_ACCESS_KEY=k S3_SECRET_KEY=s \
  S3_INTERNAL_ENDPOINT=http://s3 sh "$here/restore_media.sh" "$m/" >"$tmp/out" 2>"$tmp/err" \
  || fail "restore_media failed: $(cat "$tmp/err")"
want="guess coffees/c1/c.jpg
image/jpeg coffees/c1/a.thumb.webp
image/webp coffees/c1/b.mid.webp"
[ "$(cat "$tmp/aws.log")" = "$want" ] || fail "restore_media uploads, want:
$want
got:
$(cat "$tmp/aws.log")"
grep -q '"restored_objects":3' "$tmp/out" || fail "restore_media count: $(cat "$tmp/out")"

echo "backup_selftest: ok"

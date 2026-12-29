#!/bin/sh
# Healthcheck of the compose `backup` service (#289): exits 1 when the last
# successful backup is older than BACKUP_MAX_AGE_HOURS (default 26: one nightly
# run plus slack). backup.sh writes the epoch seconds of each success to
# BACKUP_MARKER. Until the first success there is no marker, and the time in
# .loop_started beside it (written once by backup_loop.sh) is used instead, so a new
# setup gets one full window before it can be unhealthy. A restart never extends
# a window (#1010).
set -eu

marker="${BACKUP_MARKER:-/backups/.last_success}"
started="$(dirname "$marker")/.loop_started"
max_hours="${BACKUP_MAX_AGE_HOURS:-26}"
case "$max_hours" in ""|*[!0-9]*) echo "backup_healthcheck: BACKUP_MAX_AGE_HOURS must be a whole number" >&2; exit 1 ;; esac
# Leading zeros dropped: shell arithmetic reads "08" as bad octal and "010" as 8 (#1043).
max_hours=${max_hours#"${max_hours%%[!0]*}"}; max_hours=${max_hours:-0}

f="$marker"
[ -f "$f" ] || f="$started"
newest=$(cat "$f" 2>/dev/null || echo 0)
case "$newest" in ""|*[!0-9]*) newest=0 ;; esac

if [ "$newest" -eq 0 ]; then
  echo "backup_healthcheck: no success recorded in $marker" >&2
  exit 1
fi
age=$(( $(date +%s) - newest ))
if [ "$age" -gt $((max_hours * 3600)) ]; then
  what="last backup success"
  [ "$f" = "$marker" ] || what="no backup has succeeded yet; first start"
  echo "backup_healthcheck: $what is $((age / 3600))h old (limit ${max_hours}h)" >&2
  exit 1
fi

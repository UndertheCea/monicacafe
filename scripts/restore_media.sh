#!/bin/sh
# Copies backed-up images (made by BACKUP_MEDIA=true in scripts/backup.sh, #288)
# back into the media bucket.
#
#   S3_BUCKET=media S3_ACCESS_KEY=… S3_SECRET_KEY=… S3_INTERNAL_ENDPOINT=http://seaweedfs:8333 \
#     ./scripts/restore_media.sh /backups/media
#   … BACKUP_S3_BUCKET=… BACKUP_S3_ACCESS_KEY=… BACKUP_S3_SECRET_KEY=… [BACKUP_S3_ENDPOINT=…] \
#     ./scripts/restore_media.sh s3://BACKUP_BUCKET/monicacafe/media
#   … BACKUP_S3_BUCKET=… [BACKUP_S3_PREFIX=…] … ./scripts/restore_media.sh --from-backup-bucket
#
# The argument is a directory (a BACKUP_TARGET's media/ folder, or the S3 target's
# cache) or an s3:// URL in the backup bucket, which is downloaded first with the
# BACKUP_S3_* credentials. --from-backup-bucket is that URL for the media folder
# backup.sh writes: BACKUP_S3_BUCKET under BACKUP_S3_PREFIX (default monicacafe/,
# empty for the bucket root), with its trailing slash added the same way (#963).
# Reading the backup bucket needs a read + list key, not the server's backup key
# (write / list / delete only): keep it off the server and pass it for this run with
# `docker compose ... run --rm -e BACKUP_S3_ACCESS_KEY=… -e BACKUP_S3_SECRET_KEY=…` (#995).
# The destination is the bucket the API uses: S3_BUCKET,
# S3_ACCESS_KEY, S3_SECRET_KEY, S3_REGION and S3_INTERNAL_ENDPOINT (or S3_ENDPOINT).
# It only adds and overwrites objects (never deletes), so it is safe to run on a
# live bucket, and to run again. Object keys are random per upload, so an
# existing key is the same image. Prints the number of objects restored as JSON.
# POSIX sh; needs the AWS CLI (the compose `backup` image has it).
set -eu

die() { echo "restore_media: $*" >&2; exit 1; }

[ $# -eq 1 ] || die "usage: restore_media.sh <directory, s3://bucket/prefix/media or --from-backup-bucket>"
src="$1"
if [ "$src" = --from-backup-bucket ]; then
  [ -n "${BACKUP_S3_BUCKET:-}" ] || die "--from-backup-bucket needs BACKUP_S3_BUCKET"
  # The same prefix backup.sh writes under (#963): "prod" is prod/, empty is the bucket root.
  prefix="${BACKUP_S3_PREFIX-monicacafe/}"
  [ -z "$prefix" ] || case "$prefix" in */) ;; *) prefix="$prefix/" ;; esac
  src="s3://$BACKUP_S3_BUCKET/${prefix}media"
fi
endpoint="${S3_INTERNAL_ENDPOINT:-${S3_ENDPOINT:-}}"
[ -n "${S3_BUCKET:-}" ] && [ -n "${S3_ACCESS_KEY:-}" ] && [ -n "${S3_SECRET_KEY:-}" ] && [ -n "$endpoint" ] \
  || die "set S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY and S3_INTERNAL_ENDPOINT (or S3_ENDPOINT): where the images go"

work=$(mktemp -d)
chmod 700 "$work"
trap 'rm -rf "$work"' EXIT
printf '[default]\ns3 =\n    addressing_style = path\n' >"$work/aws-config"

case "$src" in
  s3://*)
    [ -n "${BACKUP_S3_ACCESS_KEY:-}" ] && [ -n "${BACKUP_S3_SECRET_KEY:-}" ] || die "BACKUP_S3_ACCESS_KEY and BACKUP_S3_SECRET_KEY are needed to read $src"
    mkdir -p "$work/media"
    AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY" AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_KEY" \
      AWS_DEFAULT_REGION="${BACKUP_S3_REGION:-us-east-1}" AWS_EC2_METADATA_DISABLED=true AWS_PAGER="" AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
      aws ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"} s3 sync --only-show-errors "$src" "$work/media"
    src="$work/media"
    ;;
  /*) ;;
  *) die "the source must be an absolute directory or an s3:// URL, got '$src'" ;;
esac
src=${src%/}
[ -d "$src" ] || die "no such directory: $src"
count=$(find "$src" -type f | wc -l | tr -d ' ')
[ "$count" -gt 0 ] || die "$src holds no files; nothing to restore"

media_aws() {
  AWS_ACCESS_KEY_ID="$S3_ACCESS_KEY" AWS_SECRET_ACCESS_KEY="$S3_SECRET_KEY" \
    AWS_DEFAULT_REGION="${S3_REGION:-us-east-1}" AWS_EC2_METADATA_DISABLED=true AWS_PAGER="" AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
    AWS_CONFIG_FILE="$work/aws-config" \
    aws --endpoint-url "$endpoint" "$@"
}

# A backup keeps bytes, not each object's Content-Type, and sync guesses the type
# from the extension. That is right for everything but .webp: Safari's thumbnails
# and mid-sizes are JPEG bytes under ".thumb.webp" / ".mid.webp" keys, served as
# the image/jpeg they were signed with (#725). So .webp files are sorted by their
# first bytes into two staging trees (hard links where possible) and each tree is
# synced with its type named (#1065).
media_aws s3 sync --only-show-errors --exclude '*.webp' "$src" "s3://$S3_BUCKET"
mkdir "$work/as-jpeg" "$work/as-webp"
find "$src" -type f -name '*.webp' | while IFS= read -r f; do
  rel=${f#"$src"/}
  if [ "$(head -c 3 "$f" | od -A n -t x1 | tr -d ' \n')" = ffd8ff ]; then tree="$work/as-jpeg"; else tree="$work/as-webp"; fi
  mkdir -p "$tree/$(dirname "$rel")"
  ln "$f" "$tree/$rel" 2>/dev/null || cp -p "$f" "$tree/$rel"
done
for pair in "as-jpeg image/jpeg" "as-webp image/webp"; do
  tree="$work/${pair% *}"
  [ -n "$(find "$tree" -type f | head -n 1)" ] || continue
  media_aws s3 sync --only-show-errors --content-type "${pair#* }" "$tree" "s3://$S3_BUCKET"
done
printf '{"restored_objects":%s}\n' "$count"

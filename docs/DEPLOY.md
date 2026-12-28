# Deploying Moni Cafe

Hosting is not settled yet (see `PROJECT_BRIEF.md`, question #199); this file collects the operational notes that
hold on any host. For now it covers the pre-exposure checklist, payments and monitoring.

## Before you expose it

`docker compose up` is a development stack. Out of the box it publishes nginx on `127.0.0.1` only (`HTTP_BIND`), with
published JWT secrets, demo data and plain HTTP. A full production compose file and HTTPS are tracked in #219; until
then, work through this list before anything listens on a public address.

1. **Terminate TLS in front of nginx.** nginx here speaks plain HTTP on port 80. Put a TLS terminator / load balancer
   (Caddy, a cloud LB, Cloudflare) in front and point it at nginx. Then set `HTTP_BIND` to the address that proxy
   reaches (`0.0.0.0` only if nothing else on the host's public interface can reach port 80 directly; a firewall or a
   private network is better).
2. **Tell nginx who the proxy is.** Set `REAL_IP_FROM` to the proxy's IP or CIDR (one value; the default `127.0.0.1`
   trusts nothing real). nginx then takes the visitor's address from `X-Forwarded-For`, so its `limit_req` buckets,
   `X-Real-IP` and logs are per visitor instead of one bucket for the proxy. The proxy must set `X-Forwarded-For`
   itself and drop any value the client sent. Several proxies: edit `nginx/real-ip.conf.template` and add one
   `set_real_ip_from` line each.
   **A proxy on the same host** (Caddy pointed at `127.0.0.1:80`) does not reach nginx from `127.0.0.1`: Docker forwards
   host connections to a published port from the compose network's gateway, the first address of `COMPOSE_SUBNET`
   (`172.30.89.1` by default). Set `REAL_IP_FROM` to that address; with `127.0.0.1` every visitor is the gateway, and
   nginx's `limit_req` zones and the API's per-IP register / login limits become one bucket for the whole site (#824).
   Check it: `docker compose logs nginx` shows each visitor's own address as `remote_addr`, not `172.30.89.1`.
3. **Set `APP_ENV=production`.** This turns GraphQL introspection and `/playground` off and enables the checks below. The
   API (and worker) refuse to start with a message naming the first setting that is wrong:
   - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`: at least 32 characters, different from each other, not published.
   - `POSTGRES_PASSWORD` (checked inside `DATABASE_URL`), `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `MEILI_KEY`: not the values
     printed in `.env.example` (or containing `dev-` / `change`). Empty S3 / Meilisearch keys mean "not used".
   - `CORS_ORIGIN`: set, every origin `https://` and not localhost.
   - `SITE_URL`: set, `https://`, not localhost. (An `http://` value leaves the refresh cookie without `Secure`.)
   - With uploads on (`S3_ACCESS_KEY` set): `S3_ENDPOINT` set to the public `https://` origin browsers upload to (e.g.
     `https://monicafe.tw` when nginx serves the bucket), and `MEDIA_PUBLIC_URL`, if set, `https://` too. The dev default
     `http://localhost` would sign every upload for localhost and save image links that never work.
     `S3_INTERNAL_ENDPOINT` is where the API and `backup` reach the bucket from the server side (the orphaned-image sweep,
     media backups and restores), and it may stay private `http://`. Under compose, empty means the bundled SeaweedFS
     (`http://seaweedfs:8333`). With an external store, set it (usually to the same value as `S3_ENDPOINT`), otherwise
     those use the local SeaweedFS. Outside compose, empty means `S3_ENDPOINT`.
   - `TRUSTED_PROXIES`: set explicitly. Empty, the API's built-in default (every private range) and `0.0.0.0/0` are
     refused. The compose default (loopback plus `COMPOSE_SUBNET`: nginx, the Next server and the network's gateway,
     through which host processes arrive) is right for the compose stack; anything on the host can therefore claim a
     client address on `/graphql`, so the production compose file (#219) should trust nginx's and Next's fixed addresses only; do not add the TLS proxy there, nginx has already resolved the client address (step 2).
   - `SEED_DEMO_DATA=false` and `BACKUP_ALLOW_PLAINTEXT=false` (set `BACKUP_AGE_RECIPIENT`, see `docs/BACKUP.md`).
4. **Change `POSTGRES_PASSWORD` before the first start**, with letters and digits only (`openssl rand -hex 32`): compose
   puts it into `DATABASE_URL` unescaped, so a base64 `/`, `?`, `#` or `%` breaks the URL (the API says so and stops).
   Postgres only reads it when the volume is created; changing it later needs `ALTER USER` as well.
   On a managed Postgres instead of the compose one, the migration user must be able to `CREATE EXTENSION pg_trgm`
   (migration 033, the keyword-search index): it is a trusted contrib extension, so the database owner can; some
   providers want it enabled in their console first.
5. **Keep the other ports private.** The API (`BACKEND_PORT`), Next server (`FRONTEND_PORT`) and Postgres are bound to
   `127.0.0.1`, and `/metrics` is on the internal port only. Don't change those binds, and firewall everything except
   the proxy's port.
6. **Grant the first admin** with `docker compose exec backend /app/admin grant <email>` and check the nightly backup
   (`--profile prod`) restores (`docs/BACKUP.md`).
7. **Background jobs (optional).** `docker compose --profile worker up -d` also starts the River worker (same image and
   environment as the API; healthy when the database answers). Off by default.
8. **Payments (optional, Stage 2).** Leave the three `ECPAY_*` values empty until checkout ships; then see
   [Payments (ECPay)](#payments-ecpay) below.

## Payments (ECPay)

The platform is one ECPay (綠界) merchant; every shop's sales are paid to it (#205 decides how orders are split, #12 the
payouts). The code that signs and verifies ECPay's messages is in `backend/internal/payments/ecpay` (#601–#606); the
checkout page and the callback routes still wait on #205.

- **Settings.** `ECPAY_MERCHANT_ID` (特店編號, digits), `ECPAY_HASH_KEY` and `ECPAY_HASH_IV` (16 letters / digits each)
  come from ECPay's merchant console (廠商後台 › 系統開發管理 › 系統介接設定). Set all three or none: none means
  payments are off, a partial set refuses to start. `ECPAY_ENV` is `stage` (ECPay's test servers,
  `payment-stage.ecpay.com.tw`) or `production` (`payment.ecpay.com.tw`).
- **What production refuses.** With `APP_ENV=production` and a merchant set, the API refuses ECPay's published test
  merchants (any of their IDs, HashKeys or HashIVs, listed commented out in `.env.example`) and `ECPAY_ENV=stage`. The
  test credentials are public, so anyone could sign a "paid" notification for them.
- **Treat the HashKey / IV as secrets.** They sign every checkout and are the only proof a notification came from
  ECPay. Keep them out of the repo and logs, like the JWT secrets.
- **Callbacks must be public https.** ECPay posts the payment result to the ReturnURL and ATM / CVS payment numbers to
  the PaymentInfoURL from its own servers, and sends the buyer back through ClientBackURL / OrderResultURL; the code
  refuses anything but absolute `https://` URLs of at most 200 characters, and the two server callbacks only on port 443
  (ECPay posts to 80 / 443 only, #609). They are built from `SITE_URL`, so ECPay
  must reach that host through the TLS proxy (no IP allow-list that leaves ECPay out). Answers other than `1|OK` make
  ECPay retry a notification; a lost one is recovered with the trade query (`QueryTradeInfo`, #605).
- **Rotating the HashKey / IV.** When ECPay issues a new pair, set it and recreate the API straight away with
  `docker compose up -d backend` (with the worker: `docker compose --profile worker up -d backend worker`; `docker compose
  restart` keeps the old environment, #970): the API holds one pair, so anything signed with the other one in between is
  refused (ECPay retries refused notifications, and a lost one can be queried, #605).
- **Try it on stage first.** In development set the commented test merchant in `.env.example` with `ECPAY_ENV=stage`;
  ECPay's stage servers accept its test cards and never move money.

## Monitoring

Goal: when the site is slow or broken, someone finds out from an alert, not from a seller.

### What the stack exposes

| Endpoint | Where | Meaning |
|---|---|---|
| `GET /health/live` | API, and through nginx | The process serves requests. No dependencies. Use it to decide whether to restart. |
| `GET /health/ready` | API, and through nginx | Postgres answers **and** `schema_migrations` records the migration this build expects (`health.ExpectedMigration`). The object store is listed in the body (`ok` / `fail` / `disabled`) but never fails readiness: uploads break, browsing does not. Returns 503 when not ready. |
| `GET /health` | API, and through nginx | Alias of `/health/ready`. |
| `GET /api/health` | Next server, through nginx | `{"status","build","api"}`: the frontend build id and whether the API's `/health/ready` answered within 1.5 s. 503 when the API did not. |
| `GET /metrics` | API, **internal port only** (`METRICS_ADDR`: `:9100` in compose, default `127.0.0.1:9100` (loopback) outside it) | Prometheus text format. Never routed by nginx and not published to the host: scrape it from inside the compose network (or a private network on your host), and keep that port closed in the firewall. |

The health bodies name checks only, never error text; the reason is in the API log (`readiness check failed`).

`ExpectedMigration` is a constant in `backend/internal/health/health.go`, bumped in the same commit that adds a
`migrations/NNN_*.sql` file; a Go test fails when the newest migration file and the constant differ. Readiness asks
whether *that* migration is recorded (not whether it is the newest), so during a rolling deploy an old API instance
stays ready against a database that is already one migration ahead.

### Metrics worth knowing

| Metric | Labels | Use |
|---|---|---|
| `moni_graphql_operation_duration_seconds` (`_count`, `_bucket`) | `operation`, `status` = `ok` / `client_error` / `server_error` | Request count and latency per GraphQL operation. `server_error` = an `INTERNAL_SERVER_ERROR` in the response (GraphQL answers HTTP 200 even then). Only the site's own operation names get a label (`internal/metrics/operations.go`, kept equal to the frontend by a test); any other name is `other`, no name is `anonymous` (#821). |
| `moni_http_requests_total` | `route` (`graphql`, `health`, `playground`, `other`), `status` | HTTP status mix, including 429 and 5xx. |
| `moni_http_request_duration_seconds` | `route` | Latency per route. |
| `moni_db_pool_*` | | Connections max / total / idle / in use, acquires, **empty acquires** (waited for a connection), cancelled acquires. |
| `moni_rate_limit_rejections_total` | `bucket` (`login_ip`, `comment_user`, ...) | Who is being throttled. |
| `moni_sweep_runs_total`, `moni_sweep_deleted_total` | `job` (`token_prune`, `cart_prune`, `media_cleanup`), `outcome` (`ok`, `error`, `skipped`) | Background sweeps. `skipped` = another instance held the advisory lock. |
| `moni_panics_total` | | Recovered panics. |

No Prometheus or Grafana containers ship with the repo. Use your host's agent or a hosted Prometheus-compatible
service (many have a free tier) and point it at the internal `:9100/metrics`.

### The three alerts worth having

1. **Not ready for 2 minutes.** `/health/ready` fails (HTTP 503 or no answer) for 2 consecutive minutes. This
   catches a down database, a failed or forgotten migration, and a crashed API. Page someone.
2. **5xx rate above 2 % for 5 minutes.** GraphQL answers HTTP 200 even when a resolver fails, so count both
   failed operations and real HTTP 5xx on `/graphql` (a panic outside a resolver, a proxy error) against all
   `/graphql` requests. A labelled series exists only after its first observation, so each term has `or vector(0)`:
   a missing one would otherwise empty the whole sum.
   ```
   (
     (sum(rate(moni_graphql_operation_duration_seconds_count{status="server_error"}[5m])) or vector(0))
     + (sum(rate(moni_http_requests_total{route="graphql", status=~"5.."}[5m])) or vector(0))
   )
   / sum(rate(moni_http_requests_total{route="graphql"}[5m]))
   > 0.02
   ```
3. **Backup job failed.** The nightly backup (#220) reports to a dead-man's-switch style check: set
   `BACKUP_PING_URL` (for example a healthchecks.io URL with a 1-day period; `backup.sh` pings it on success and
   `$BACKUP_PING_URL/fail` on failure, #289) and alert on "no ping in 26 hours". An alert on a missing success is the
   only kind that also catches a job that never ran. The compose `backup` service is also `unhealthy` when its newest
   success is older than 26 hours (`docker compose ps backup`). Setup: [BACKUP.md](BACKUP.md#knowing-it-failed).

### Free external uptime check

Add a monitor from outside your network, so a dead host or an expired certificate is noticed too:

- Service: any free uptime monitor (UptimeRobot, Better Stack, healthchecks.io, ...), HTTP(S), every 1 to 5 minutes.
- URL: `https://<your domain>/health/ready`, expecting HTTP 200 (the body contains `"status":"ok"`).
- Optionally a second monitor on `https://<your domain>/api/health` (the frontend, and the API as the frontend sees it).
- Send alerts to email or a chat webhook that more than one person reads.

### Error reporting

Set `SENTRY_DSN` (Sentry, or a compatible self-hosted server such as GlitchTip) to report:

- the API: recovered panics and internal GraphQL errors (what the client sees only as "internal server error");
- the Next.js server: errors thrown while rendering on the server (`instrumentation.ts`, `onRequestError`).

Unset, reporting is a no-op. Events carry the error text, a stack, the HTTP method, the path without its query
string, the GraphQL operation name and the request id, and nothing else: no user, IP, headers, cookies or request
bodies, and emails, tokens, JWTs and database URLs are scrubbed from the text. Reporting is server-side only, so
the browser never sees the DSN and the Content-Security-Policy is unchanged; errors that happen only in the
browser are not reported (the error page shows the visitor a reference digest). `SENTRY_RELEASE` (for example the
git SHA) tags events with the build.

### Several API instances

The token-prune and orphaned-image sweeps take a Postgres advisory lock before each run, so with more than one API
instance only one runs a given sweep at a time. On shutdown the API stops the sweeps and waits for them before it
closes the database pool. Rate limits are still per instance (in memory).

### Tuning (#667)

The defaults suit one small VPS. Every value below is read at start: after a change, recreate with
`docker compose up -d backend` (with the worker: `docker compose --profile worker up -d backend worker`);
`docker compose restart` keeps the old environment (#970). `.env.example` documents the format of each, and the API
refuses to start on a value out of range.

| Setting | Default | Change it when |
|---|---|---|
| `DB_MAX_CONNS` (5–1000) | 10 | `moni_db_pool_*` shows empty acquires climbing (requests waiting for a connection). Keep `DB_MAX_CONNS` × API instances (+ the worker, + `backup`, + a few for `psql`) below Postgres `max_connections` (100 by default). At least 5: the sweeps can hold 4 at once. |
| `DB_STATEMENT_TIMEOUT` (≥ 1s, 0 = none) | 10s | Raise only if a slow log shows a legitimate query near the limit; it is what stops one bad query from holding a connection. |
| `RATE_LIMIT_GRAPHQL_IP` | 600/1m | Many visitors share one address (an office, a carrier NAT) and get `RATE_LIMITED`; check `REAL_IP_FROM` / `TRUSTED_PROXIES` first, a wrong proxy list makes everyone one address. |
| `RATE_LIMIT_LOGIN_*`, `RATE_LIMIT_REGISTER_IP`, `RATE_LIMIT_REFRESH_IP` | see `.env.example` | Only with a reason from the access log: lower under a credential-stuffing run, never off (0) in production. |
| `RATE_LIMIT_*_USER` | see `.env.example` | `moni_rate_limit_rejections_total` shows a bucket throttling ordinary use. Limits are per instance, so N instances allow N× the burst. |
| `MEDIA_CLEANUP_INTERVAL` (≥ 1m, 0 = off) / `MEDIA_CLEANUP_MIN_AGE` (≥ 1h) | 6h / 24h | Turn the sweep off (0) while restoring or moving the bucket; keep the age well above the 10-minute presign window. |
| `MEDIA_CLEANUP_MAX_FRACTION` (0–1) / `MEDIA_CLEANUP_DRY_RUN` | 0.2 / false | A sweep logs that it refused to run (more than this share would go): run once with `DRY_RUN=true`, check the count, then raise the fraction for that one run. |
| `UPLOAD_DAILY_BYTES_PER_SHOP` (whole bytes, 0 = no budget) | 209715200 (200 MiB) | Sellers get `UPLOAD_QUOTA` while uploading the photos of a normal catalogue; it counts declared sizes per shop over a rolling 24 hours. Raise it rather than telling sellers to wait; 0 removes the abuse cap (#217). |
| `TOKEN_PRUNE_INTERVAL` / `CART_PRUNE_INTERVAL` (≥ 1m, 0 = off) | 1h / 6h | Rarely; 0 only to stop a sweep while investigating. |

## Upgrading Postgres to a new major (manual, #317)

For ordinary upgrades the `migrate` service applies new migrations on every start. A volume created before
`schema_migrations` existed (#209) is refused once: set `MIGRATE_BASELINE` (see `.env.example`) for one start.

Dependabot never proposes a new major of `postgres`, `redis` or `getmeili/meilisearch`: a new Postgres major can't
start on the old data directory, and CI (which starts from an empty volume) wouldn't notice. To upgrade:

1. Take a fresh backup and check it restores (`docs/BACKUP.md`, the drill steps).
2. In one change, bump both `postgres:` images in `docker-compose.yml`, the CI service image in
   `.github/workflows/ci.yml` and `postgresqlNN-client` in `scripts/backup.Dockerfile` (`pg_dump` refuses a newer server).
3. Stop the stack and keep the old volume: Docker can't rename volumes, so point `postgres` at a new one instead
   (e.g. `postgres_data_18` under `volumes:` and in the service's mount) and leave the old one untouched. For
   Postgres 18 and later, mount the new volume at `/var/lib/postgresql` (`postgres_data_18:/var/lib/postgresql`), not
   at `/var/lib/postgresql/data` as `docker-compose.yml` does for 17: the image keeps its data in a subfolder per
   major (`/var/lib/postgresql/18/docker`) and refuses to start with a volume at the old path. Start `postgres` on
   the new, empty volume with `SEED_DEMO_DATA=false`. `initdb.sh` applies the migrations on first start and
   `restore.sh` restores only into an empty database, so empty `public` first (`docs/BACKUP.md`, Restore step 2), then
   restore the backup with `scripts/restore.sh` (step 3).
4. Start the rest and rebuild the images: `docker compose --profile prod up -d --build` (add `--profile worker` if you
   run the worker). Without `--build`, `backup` reuses its old image, and the older `pg_dump` in it refuses the new
   server.
5. Check the backup by hand. `docker compose --profile prod run --rm backup pg_dump --version` must show the new
   major. Then run one backup: `docker compose --profile prod run --rm backup sh /monicacafe/scripts/backup.sh`. It
   must exit without an error and end with a JSON line (`{"file":…}`).
6. Delete the old volume only after a few days of normal running.

## Changing the media URL (e.g. putting a CDN in front)

Every saved image URL is the media base (`MEDIA_PUBLIC_URL`, or `S3_ENDPOINT/S3_BUCKET` when that is empty) plus the
object key. After changing the base, the old URLs would fall outside the CSP's `img-src`, and sellers couldn't save their
galleries (the API accepts only URLs under the current base). Point the saved URLs at the new base in the same deploy:

```bash
docker compose exec -T postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v old=https://monicafe.tw/media -v new=https://cdn.monicafe.tw/media -f -' < scripts/rewrite_media_urls.sql
```

Only the prefix changes (keys, the bucket and the orphan sweep are untouched); it runs in one transaction, prints how many
shops and coffees changed, and a second run changes nothing. The frontend's catalogue cache catches up within 60 s.

## Stripping metadata from existing images (one-off, before launch)

Since #285 the browser removes EXIF / XMP / GPS before every upload (`frontend/lib/dashboard/stripMetadata.ts`).
Images uploaded before that may still carry a seller's GPS position and phone model. Strip them once, before launch.
The API never sees image bytes, so this runs against the bucket with any S3 client and `exiftool`
(<https://exiftool.org>). Take a backup of the bucket first.

```bash
# 1. Mirror the bucket (use the S3_* values from .env; in dev S3_ENDPOINT is http://localhost)
export AWS_ACCESS_KEY_ID=$S3_ACCESS_KEY AWS_SECRET_ACCESS_KEY=$S3_SECRET_KEY AWS_DEFAULT_REGION=$S3_REGION
mkdir media-mirror && aws s3 sync "s3://$S3_BUCKET" media-mirror --endpoint-url "$S3_ENDPOINT"

# 2. See what is there (any GPS* line is a leak), then strip every tag in place.
#    -all= removes everything; --icc_profile:all keeps the ICC colour profile (phones' Display P3 photos would
#    otherwise lose colour; the browser stripper keeps it too); -tagsfromfile @ -Orientation:all keeps the
#    rotation so photos stay upright;
#    -overwrite_original keeps the file name, so the stored URLs stay valid.
exiftool -r -ext jpg -ext jpeg -ext png -ext webp -if '$GPSLatitude' -p '$Directory/$FileName' media-mirror
exiftool -r -ext jpg -ext jpeg -ext png -ext webp -overwrite_original \
  -all= --icc_profile:all -tagsfromfile @ -Orientation media-mirror

# 3. Check nothing is left, then upload back with the same content types.
exiftool -r -ext jpg -ext jpeg -ext png -ext webp -if '$GPSLatitude or $Make or $Model or $XMP:all' -p '$Directory/$FileName' media-mirror
aws s3 sync media-mirror "s3://$S3_BUCKET" --endpoint-url "$S3_ENDPOINT"
```

Step 3's check should print nothing. The stripped files have a newer modified time, so `sync` re-uploads them
(content types come from the extension). Thumbnails (`*.thumb.webp`) are made by a canvas and carry no metadata, but
the same commands cover them. Delete the local mirror afterwards: it holds the originals' copies.

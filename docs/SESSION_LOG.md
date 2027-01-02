# Moni Cafe — Session Log

The full history of every build session, **newest first**. This file is append-only history; the current
state of the project, the plan and the reasoning live in [`PROJECT_BRIEF.md`](../PROJECT_BRIEF.md).

Agents: you don't need to read this file to start work. Read it only when you need the details of a past
session (e.g. why something was built a certain way). Add your own session at the top, under this paragraph,
using the template below.

<!--
## Session N — YYYY-MM-DD — <one-line theme>
PR: #<number>
### Shipped (one line per slice: area — what — key files)
### Verification (what ran and passed; what was NOT tested and why)
### Decisions / deferred (anything the next session or the owner should know)
-->

## Session 175 — 2027-01-02 — session start in the export, stale gallery saves, delete-account errors, map view, uploads, audit reasons (seven slices)
PR: #1102

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. Only #1094
was pickable; four Sonnet read-only audits (image uploads; admin / moderation; /account and the export; /map and the shop profile form)
found the rest. Each finding was checked against the code before it became a slice.

### Shipped (one line per slice: area — what — key files)
- #1094 backend — migration 042 `refresh_tokens.session_started_at` (backfilled from `created_at`); `RotateRefreshToken` copies it to the
  successor; the export's `signedInAt` reads it and `lastRefreshedAt` is the row's `created_at`. `health.ExpectedMigration` = 042.
  `TestMyDataExportSessionStart`.
- #1098 cross-cutting — `UpdateCoffeeInput.expectedImageUrls` (only with `imageUrls`), checked in the UPDATE's WHERE; a different stored
  gallery is `ErrImagesChanged` → CONFLICT on `imageUrls`. `CoffeeGallery` sends the list each change came from, reloads (`COFFEE_IMAGES`,
  `CoffeeImages` in `metrics.KnownOperations`) and shows `img.error.changedElsewhere`; an upload is appended to the fresh list once.
  `TestExpectedImageURLs`, `TestImageUploads`, `writeError.test.mjs`.
- #1100 cross-cutting — `deleteAccount` refusals carry field `role` / `shop` (`errForbiddenField`); `deleteAccountErrorKey` maps them to
  blockedAdmin / blockedShop, a bare FORBIDDEN (older backend) to blockedShop, other failures to `account.error.deleteFailed`.
- #1096 frontend — `lib/taiwan.ts` (`TAIWAN_BOUNDS`, `inTaiwan`, re-exported from `validate.ts`) + `boundsPins`: /map's first view fits the
  pins inside Taiwan, every marker stays. `mapBounds.test.mjs`. (Sonnet sub-agent.)
- #1097 frontend — dashboard location picker says `shop.mapLoadFailed` (no "shop list below"); `shopProfileDirty` counts unparseable
  coordinates as unsaved. (Sonnet sub-agent.)
- #1099 frontend — `pickUpload(…, { scaled })`: a photo scaled for its pixel size is sent scaled when ≤ `MAX_IMAGE_BYTES`, even if bigger
  in bytes. `upload.test.mjs`. (Sonnet sub-agent.)
- #1101 frontend — `auditReasonMessage` (`lib/moderation.ts`) translates ADMIN_EDIT mutation names (the 12 `shopWrite` mutations; a test
  reads the Go source so a new one needs a label) and the `owner suspended: ` prefix. (Sonnet sub-agent.)

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests against a local **PostgreSQL 16** (`test_db.sh`, all pass, migration 042 applied);
  frontend `tsc`, lint, `npm test` (778 pass), `npm run build`; `docker compose config --quiet`; `check_brief.sh`.
- Not run locally: `-race`, the compose stack, `smoke.sh`, e2e; CI runs them. No screenshots (text-only changes on /admin and the
  dashboard; the /map change only picks the initial bounds, and the seeded shops are all in Taiwan so the view is unchanged there).

### Decisions / deferred (anything the next session or the owner should know)
- Not filed: reloading /account after a FORBIDDEN delete (the message is now right; the form swap waits for the next load).
- Rejecting shop locations outside Taiwan in `updateShop` stays a warning (by design); only the public map's view ignores them.

## Session 174 — 2027-01-02 — as-typed search snippets, U+2028 in names, duplicate contact check, option rows, e2e CSS flake (seven slices)
PR: #1095

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. #1086
and #1088 were pickable; three Sonnet read-only audits (seller dashboard frontend; accounts / auth; the seller write path on the
backend) found the rest. Each finding was checked against the code before it became a slice.

### Shipped (one line per slice: area — what — key files)
- #1086 cross-cutting — `searchTerms` (`graph/helpers.go` `expandSearch`) appends the other spellings the store tries (as typed, full-width
  punctuation) after the alternatives; `lib/searchMatch.ts` `typedSpellings` (same NFKC fold as the first) counts as "typed", so 92℃ in a
  description gets a snippet and a visible Guji still doesn't. Go + `searchMatch.test.mjs` cases.
- #1088 cross-cutting — e2e nav flake: reproduced exactly by blocking the page's CSS (the sr-only heading is ~150 px, all else passes).
  `e2e/lib.mjs` `gotoStyled` loads until every linked stylesheet applied, logging sheet / status / time / screenshot; the assertion prints
  width, position and class.
- #1089 backend — `badTextRune`: U+2028 / U+2029 refused in single-line text; `cleanMultiline` turns them into `\n`. Frontend
  `hasInvisibleChars` names them. Table cases (cleanText, flavour notes, textInput).
- #1090 backend — `duplicateTextCheck`: a duplicate contact-checks description, flavour notes, producer and region on the row read under the
  lock; `duplicateCoffeeErrorKey` shows `dash.error.duplicateContactText` for those fields.
- #1091 frontend — new-coffee form: a weight change clears duplicate grind + weight errors on every row (`clearedByOptionChange`, was
  `clearedByGrindChange`); `coffeeFields.test.mjs`. (Sonnet sub-agent.)
- #1092 frontend — new-coffee option rows are fieldsets with an sr-only legend `cf.optionN` ("Option {n}" / 選項 {n}); `optionRows.test.mjs`.
  (Sonnet sub-agent.)
- #1093 backend — `updateProfile` checks reserved / contact names before the ProfileUser limit; `account_integration_test.go`.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests against a local **PostgreSQL 16** (`test_db.sh`, all pass); frontend `tsc`, lint,
  `npm test` (773 pass), `npm run build`; `docker compose config --quiet`; `check_brief.sh`.
- `e2e/nav.test.mjs` passed against a local backend + `next start` (no nginx); `gotoStyled` checked with the CSS aborted once (retried)
  and always (returned unstyled after the last try).
- Not run locally: `-race`, the compose stack, `smoke.sh`, the other e2e files, shellcheck; CI runs them. No screenshot of the
  new-coffee form (the legend is sr-only and the fieldset has no border, margin or padding; the dashboard needs a signed-in seller).

### Decisions / deferred (anything the next session or the owner should know)
- #1094 (new, p3): the data export's `signedInAt` is the last refresh, not the sign-in.
- Not filed (too marginal): `expectedStock` capped at 100,000 while a released hold could lift stock past it (no checkout yet); the
  login form's dotted-domain email check is stricter than the login API (only pre-#439 accounts).

## Session 173 — 2027-01-01 — compatibility characters in search, slug redirects, lock timeout, NFC counts (six slices)
PR: #1087

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing
was pickable, so five Sonnet read-only audits ran (public browse pages; the coffee / shop read path; ops scripts, compose, worker,
admin CLI; comments / saves / follows / reports; platform validators and their frontend twins). Each finding was checked against the
code before it became a slice.

### Shipped (one line per slice: area — what — key files)
- #1080 frontend — `lib/shopQuery.ts` `canonicalShopSlug` decodes the percent-encoded param Next passes (malformed → null), so
  `/shops/ｍｙ－ｓｈｏｐ` redirects to `/shops/my-shop` instead of 404ing; `tests/shopQuery.test.mjs`.
- #1081 cross-cutting — `scripts/migrate.sh`: `MIGRATE_LOCK_TIMEOUT` must be digits + `ms` / `s` / `min` or `0` (a bare `10` was 10 ms);
  `migrate_selftest.sh` step 7; `.env.example` mentions `0`.
- #1082 backend — search words stay NFC as typed; `search.Spellings` (fold, full-width punctuation, as typed) feeds `store.LikePatterns`;
  synonyms and the `searchTerms` query use the fold; `trigramSearchable` checks every spelling. Unit tests + `compat_search_integration_test.go`.
- #1083 frontend — `lib/moderation.ts` `reportNoteTooLong` (NFC count) used by `ReportButton` and `canSubmitReport`.
- #1084 backend — `twfmt/contact.go` `measurementRe`: `bars`, `gram(s)`, `degree(s)`, `degc`, `ft`, `feet`; table cases.
- #1085 frontend — `lib/dashboard/validate.ts` `parseFlavorNotes` composes (NFC) before de-duplicating, as `cleanFlavorNotes` does.

### Verification (what ran and passed; what was NOT tested and why)
- Integration tests against a local **PostgreSQL 16** (`test_db.sh` + `go test ./... -count=1`, all pass); `migrate_selftest.sh` passes.
  gofmt, build, vet; frontend `tsc`, lint, `npm test` (766 pass), `npm run build`; `docker compose config --quiet`; `check_brief.sh`.
- Not run locally: `-race`, the compose stack, `smoke.sh`, e2e, shellcheck (no Docker daemon / shellcheck here); CI runs them.
  No screenshot (no visual change).

### Decisions / deferred (anything the next session or the owner should know)
- #1086 (new, p3): the card's "Matched" line finds only folded alternatives, so a match only through an as-typed spelling (℃) or
  full-width punctuation shows no snippet; the search itself finds the coffee.
- A full-width query now also sends its as-typed pattern (one more ILIKE alternative); harmless, the fold still matches.

## Session 172 — 2027-01-01 — ECPay item names with '&', /cart sign-in label, two smoke checks (four slices)
PR: #1079

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing
was pickable, so three Sonnet read-only audits ran (cart end to end; the ECPay package, money and ECPAY_* config; proxy / CSP, BFF,
sitemap, nginx and smoke.sh). Each finding was checked against the code before it became a slice.

### Shipped (one line per slice: area — what — key files)
- #1075 backend — `payments/ecpay/checkout.go` `itemName`: `&` becomes `＆` (like `#` → `＃`, one `strings.Replacer`). QueryTradeInfo
  echoes ItemName unencoded, so a raw `&` split the field and CheckMacValue never matched; `checkout_test.go` + `TestParseTradeRawValues`.
- #1076 frontend — `components/cart/CartView.tsx`: the signed-out /cart button is `cart.loginToView` ("Log in to see your cart" /
  登入以查看購物車), not the coffee page's "Log in to add to cart" (e2e only asserts that label on the coffee page).
- #1077 cross-cutting — `scripts/smoke.sh`: the auth-cookie check requires curl's `#HttpOnly_` jar prefix on `mc_rt`.
- #1078 cross-cutting — `scripts/smoke.sh`: `DELETE /media/x` must return nginx's own HTML 403 page; the store's S3 403 no longer passes.

### Verification (what ran and passed; what was NOT tested and why)
- Integration tests against a local **PostgreSQL 16** (`test_db.sh` + `go test ./... -count=1`, all pass). gofmt, build, vet; frontend
  `npm ci`, `tsc`, lint, `npm test` (765 pass), `npm run build`; `docker compose config --quiet`; `check_brief.sh`; `bash -n smoke.sh`;
  the `#HttpOnly_` awk tested on a hand-made jar.
- Not run locally: `-race`, the compose stack, `smoke.sh`, e2e, shellcheck (no Docker daemon, nginx or shellcheck here); CI's `stack`
  job runs the two changed smoke checks. No screenshot (a button label only).

### Decisions / deferred (anything the next session or the owner should know)
- Not filed: `proxy.ts` skips requests with `purpose: prefetch`, so such a response has no CSP. It is Next's documented matcher, and
  browsers send that header only for prefetches, not for the navigation itself.
- The ECPay order handler (#205) must still compare the notified amount with the order total.

## Session 171 — 2027-01-01 — admin and dashboard links that opened 404 pages (four slices)
PR: #1074

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing
was pickable, so three Sonnet read-only audits ran (auth / validation / rate limits / platform; store SQL, counters, jobs and
migrations; frontend dashboard, account, admin, BFF). Backend and store found nothing; the frontend audit found the admin report
"View" link opening a 404 for a coffee that is no longer public. Following that rule through the code (the public pages fetch
without a token, so anything the API shows only to owners and admins 404s there) gave three more places; each became a slice.

### Shipped (one line per slice: area — what — key files)
- #1070 frontend — `lib/moderation.ts` `reportTargetHref`: a COFFEE report on a coffee that isn't public (unpublished, taken down,
  suspended shop) links to `/dashboard/coffees/<id>/preview`; a suspended shop gets no link. `REPORT_FIELDS` asks for
  `isPublished` / `suspended`; `tests/moderation.test.mjs`.
- #1071 frontend — `components/admin/AdminScreen.tsx`: the Shops and Taken-down tabs show a suspended shop's name without a link
  (`shopPageHref`, new `ShopName`); a taken-down coffee's name opens its preview (`coffeePreviewHref`).
- #1072 frontend — a COMMENT report on a hidden coffee (the API returns it to admins) links to the preview, not `/coffees/<id>`.
- #1073 frontend — `Dashboard.tsx`, `VariantManager.tsx`, `CoffeePreview.tsx`: no "View shop page" / "View" links while the shop is
  suspended (`coffeeIsPublic`); `previewBannerKey(isPublished, shopSuspended)` → new `preview.hiddenBanner` (zh-TW + en). The
  coffee detail and editable-coffee queries ask for `shop { suspended }` (true only for the owner and admins).

### Verification (what ran and passed; what was NOT tested and why)
- Integration tests against a local **PostgreSQL 16** (`test_db.sh` + `go test ./... -count=1`, all pass; no Go change this session).
  gofmt, build, vet; frontend `npm ci`, `tsc`, lint, `npm test` (765 pass), `npm run build`; `docker compose config --quiet`;
  `check_brief.sh`. The changed report / taken-down queries were validated against `schema.graphqls` with gqlparser (throwaway).
- Not run: `-race`, the full compose stack, `smoke.sh`, e2e (no Docker daemon); no screenshots (the changes remove links or swap a
  banner sentence only in suspended / hidden states, which need a running stack and an admin to reach).

### Decisions / deferred (anything the next session or the owner should know)
- Rule of thumb now applied everywhere links are built: public pages fetch without the viewer's token, so a link to `/coffees/<id>`
  or `/shops/<slug>` is only offered when `coffeeIsPublic` / `!shop.suspended`; otherwise the dashboard preview or no link.

## Session 170 — 2026-12-31 — similar-coffee tie-break and README cart line (two slices)
PR: #1069

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing
was pickable, so three Sonnet read-only audits ran (frontend i18n / JSON-LD / helpers / BFF / cart; store paging, CHECKs vs Go,
cart and holds, private resolvers; env vars, compose, CI, docs, scripts). All three found no bug; the backend audit confirmed the
`SimilarCoffees` tie gap noted in session 169 and the config audit found the README's stale cart line. Both became slices.

### Shipped (one line per slice: area — what — key files)
- #1067 backend — `store/coffees.go` `SimilarCoffees`: the three candidate groups order by `created_at DESC, id DESC`, so rows
  sharing one `created_at` (seeds in one transaction) are cut at the cap the same way every time; `TestSimilarCandidateTies`
  (6 tied coffees, cap 2 → the two highest ids, three runs). The 037 indexes still lead; Postgres adds an incremental sort on ties.
- #1068 cross-cutting — `README.md`: the intro and the Stage 2 row say the cart is built; orders / ECPay / pickup wait on decisions.

### Verification (what ran and passed; what was NOT tested and why)
- Integration tests against a local **PostgreSQL 16** (no 17 or Docker daemon here): `test_db.sh` + `go test ./... -count=1`, all
  pass; the new test fails on the old query and passes on the new. gofmt, build, vet; frontend `npm ci`, `tsc`, lint, `npm test`
  (764 pass); `docker compose config --quiet`; `check_brief.sh`.
- Not run: `-race`, the full compose stack, `smoke.sh`, e2e (no Docker daemon); no EXPLAIN at 60k coffees for the new group order.

### Decisions / deferred (anything the next session or the owner should know)
- Audit note, not filed: script-only knobs (`SMOKE_*`, `ADMIN_URL`, `TEST_DB`, `MIGRATE_WAIT`, …) are documented in their scripts,
  not `.env.example`; none is a deployment setting.

## Session 169 — 2026-12-31 — media restore keeps JPEG derivatives' type (one slice)
PR: #1066

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing
was pickable, so three Sonnet read-only audits ran (graph resolvers / loaders / store vs migration CHECKs; frontend pages, BFF, lib
helpers; ECPay, jobs, auth, platform validators, storage, scripts, nginx, compose, env vars). Graph and frontend found nothing; the
platform audit's one finding held up against the code and became #1065. One slice, not more.

### Shipped (one line per slice: area — what — key files)
- #1065 cross-cutting — `scripts/restore_media.sh`: syncs everything but `*.webp` as before, then sorts `.webp` files by their first
  bytes (`FF D8 FF` → JPEG) into two staging trees (hard links, `cp -p` across filesystems) synced with `--content-type image/jpeg` /
  `image/webp`. Safari's derivatives (#725) were restored as `image/webp` (or `binary/octet-stream`) with JPEG bytes. A trailing
  slash on the source is dropped. `backup_selftest.sh` case 17 (fake `aws`); `docs/BACKUP.md` step 4 says so.

### Verification (what ran and passed; what was NOT tested and why)
- Case 17 fails on the old script (all three files "guessed") and passes on the new; `backup_selftest.sh`; shellcheck
  `--severity=warning` on every script; frontend `npm test` (764 pass); `docker compose config --quiet`; `check_brief.sh`.
- Not run: the CI image drill (no Docker daemon here; it restores Chromium's WebP derivatives, so it covers the WebP path only),
  busybox `od` (the alpine `backup` image; the spelled-out `-A n -t x1` form is used), Go / integration tests (no Go change).

### Decisions / deferred (anything the next session or the owner should know)
- Audit note, not filed again: `SimilarCoffees`' candidate groups still lack an `id` tie-break (reference seeds share one
  `created_at` per transaction, so ties are common in dev; only which rows fill the 200 cap changes).

## Session 168 — 2026-12-31 — search folding gaps, contact filter dashes and "co-ferment" (three slices)
PR: #1064

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing
was pickable, so three Sonnet read-only audits ran (graph resolvers / loaders / store; frontend pages and components; platform,
search, ratelimit, middleware, cmd/*, jobs). Graph and frontend found nothing; the platform audit's three findings held up against the
code and became #1061–#1063.

### Shipped (one line per slice: area — what — key files)
- #1061 backend — `internal/search/synonyms.go` `simplified` gains 24 one-to-one characters (龙 黄 绿 麦 凤 枫 浆 饱 满 圆 润 顺 丝 绵
  长 韵 净 鲜 体 气 华 优 炼 烟): `Expand("乌龙")` gave 烏龙, which matched neither spelling; `TestTraditional` table.
- #1062 backend — `twfmt/contact.go` `digitRun`: figure dash U+2012, em dash U+2014 and horizontal bar U+2015 join phone digits
  (`0912—345—678` was allowed); the en dash stays out; an em-dash altitude range stays prose.
- #1063 backend — `twfmt/contact.go` `hasDomain`: a `domainRe` match followed by `-` + letter is not a domain, so "fruit.Co-ferment"
  (missing space) is allowed; `shop.co-op.tw`, `moni.co`, `moni.com-123` still refused.

### Verification (what ran and passed; what was NOT tested and why)
- New cases fail on the old `contact.go` (4 of them) and pass on the new one; gofmt, build, vet, `go test ./...`; frontend `tsc`,
  lint, `npm test` (764 pass); `docker compose config --quiet`; `check_brief.sh`.
- Not run: integration tests, `npm run build`, Docker stack / smoke / e2e (pure Go helper changes, no SQL / frontend; CI's `stack`).

### Decisions / deferred (anything the next session or the owner should know)
- Audit notes, not filed: `SimilarCoffees` orders candidate groups by `created_at DESC` without an `id` tie-break (which rows survive
  the 200 cap is undefined only on exact timestamp ties); full-width tilde `～` between phone groups is not a separator (ASCII `~`
  marks ranges such as `1900~2100m`). `IsMobile`, `IsPostalCode`, `IsCVSStoreID`, `IsTaxID` have no non-test callers yet (Stage 2).

## Session 167 — 2026-12-30 — branch cleanup passed on GitHub API errors (one slice)
PR: #1060

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing
was pickable, so four Sonnet read-only audits (store SQL + graph resolvers / loaders; frontend `lib/` helpers, auth, i18n parity;
scripts / compose / nginx / workflows / env vars; migrations vs Go limits, jobs, ECPay, auth, ratelimit, search) ran. Only the
branch-cleanup finding held up against the code: one slice, not more.

### Shipped (one line per slice: area — what — key files)
- #1059 cross-cutting — `branch-cleanup.yml`: the manual job captures the branch list before `mapfile` (a `< <(gh api …)` failure was
  invisible to `set -e`, so the run ended green on an empty list); a `ref_sha` helper in both jobs reads only HTTP 404 as a missing
  branch / tag and fails on any other error; pinned in `composeRuntime.test.mjs`.

### Verification (what ran and passed; what was NOT tested and why)
- Both job scripts extracted from the YAML and run against a fake `gh`: 404 → "already gone" / "not found", exit 0; 500 → error, exit 1;
  success → delete. The old manual script exited 0 on a 500.
- gofmt, `go test ./...`; frontend `tsc`, lint, `npm test` (764 pass), `npm run build`; `check_brief.sh`.
- Not run: integration tests, Docker stack / smoke / e2e (no Go or app change; CI's `stack`), shellcheck / actionlint (not installed).

### Decisions / deferred (anything the next session or the owner should know)
- Audit note, not filed: `DeleteUser` and a concurrent coffee delete could in theory deadlock (both touch the user's comments and the
  coffee row); unreproduced, and Postgres aborts one side with a retryable error. Full-width letters in a search miss text stored
  full-width: deliberate (`internal/search/width.go`).

## Session 166 — 2026-12-30 — migration 041 vs NFC-lengthened rows, S3 host case / IPv6 (two slices)
PR: #1058

No session PR was open (dependabot's #892 and #1055 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing
was pickable, so six Sonnet read-only audits (backend cart / holds / ECPay / jobs; frontend pages; frontend seller forms + i18n key
parity; infra; server / middleware / storage / auth; seeds / CSP / e2e) gave #1056 and #1057. Each was checked against the code before
filing. Two slices, not more: the audits found nothing else real.

### Shipped (one line per slice: area — what — key files)
- #1056 cross-cutting — 041 skips rows that NFC would push past their length CHECK (composition exclusions such as U+0958 become two
  code points: a 500-character comment becomes 1000), instead of aborting `migrate` and the stack; header corrected; `migrate_selftest.sh`
  case 6 adds a 40 × U+0958 city and a 30 × U+0958 display name. Like #1047, an edit to a shipped migration: a database where 041 failed
  hasn't recorded it, one where it passed had no such rows.
- #1057 backend — `storage.New` lowercases the `S3_ENDPOINT` host (browsers send Host lowercased; the signature covers it) and strips a
  default port without dropping IPv6 brackets (`[::1]:80` → `[::1]`); `TestNew` cases + `TestPresignPutHostCase`.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; `go test -race` with integration tests on a local PostgreSQL 16 (`test_db.sh`);
  `migrate_selftest.sh` (the new case 6 fails on the old 041 with the city CHECK, passes on the new one).
- Frontend `tsc`, lint, `npm test` (763 pass), `npm run build`; `docker compose config`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e (CI's `stack`); shellcheck isn't installed here (CI runs it).

### Decisions / deferred (anything the next session or the owner should know)
- #1056: a row too long once composed stays decomposed (it still displays the same; exact filters on it won't match until the seller
  shortens it). Since #1026 the API counts after NFC, so no new such row can be stored.

## Session 165 — 2026-12-30 — migration 041 vs the append-only audit log, contact-filter false positives, NFC lengths in the browser, city param, CI concurrency, smoke pipefail (seven slices)
PR: #1053

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so three Sonnet read-only audits (backend, frontend, infra) gave #1047–#1052; each was checked against the code before
filing (#1047 reproduced on PostgreSQL 16). #1050 and #1051 were built by a Sonnet agent in a worktree, reviewed and cherry-picked.

### Shipped (one line per slice: area — what — key files)
- #1047 cross-cutting — 041 drops its `UPDATE audit_log` (017's append-only trigger refused it, so one decomposed pre-#1026 reason
  aborted `migrate` and the stack never started); `migrate_selftest.sh` case 6 applies 001–040, adds decomposed rows, runs 041.
  An edit to a shipped migration, the only way out; databases that applied 041 had no such rows and end up the same.
- #1048 backend — `monthYearAltRe` also takes year-first dates (`2025-02`) and an altitude range (`1900-2100m`, `1850 - 1950 m`, `~`, en dash).
- #1049 backend — `isPourSchedule`: no phone window starts at a lone `0` followed by ≥ 3 strictly increasing 2–3-digit groups (`0-40-100-160-220`).
- #1050 frontend — `apiLength` (code points after NFC) behind `textLength`, `capChars`, `commentLength`, dashboard `runes`, display name, moderation, city.
- #1051 frontend — `dropFormatChars` (Cf except ZWJ) in `parseCityParam` and `parseSearchParam`.
- #1054 cross-cutting — `smoke.sh` SigV4 check reads curl's help via `<<<`, not `| grep -q` (SIGPIPE under pipefail; newer shellcheck SC2337).
- #1052 cross-cutting — CI concurrency group is the ref for PRs and the SHA for pushes; branch cleanup per head branch; pinned in `composeRuntime.test.mjs`.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; `go test -race` with integration tests on a local PostgreSQL 16 (`test_db.sh`);
  `migrate_selftest.sh` (case 6 fails on the old 041 with `audit_log is append-only`, passes on the new one).
- Frontend `tsc`, lint, `npm test` (763 pass), `npm run build`; `docker compose config`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e (CI's `stack`); #1052's GitHub queueing behaviour is from GitHub's documentation, not reproduced.

### Decisions / deferred (anything the next session or the owner should know)
- #1047: audit-log reasons stay as written (evidence; never searched or compared).
- #1049: a number deliberately spaced as `0 37 123 456` is no longer caught; no one writes a Taiwan number that way.

## Session 164 — 2026-12-29 — seller sign-out view, filter lengths after cleaning, ECPay failed-trade amount, zero-padded script numbers, reference_gaps flags, search test flake (six slices)
PR: #1046

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so four Sonnet read-only audits (backend, frontend, infra, then a targeted round on admin / worker / storage / CSP / scripts)
gave #1040–#1044; each was checked against the code before filing. #1045 is a test flake the race run hit. Six slices,
not more: the audits found nothing else real.

### Shipped (one line per slice: area — what — key files)
- #1040 frontend — `sellerSessionView(status, hadSession, signedOut)`: after a deliberate sign-out (this tab, another tab, bfcache
  restore) seller forms show `LoginNeeded`, not the locked form with the seller's data and email (`lib/dashboard/session.ts`, `useSellerSession`).
- #1041 backend — `boundedFilterText`: `coffees(filter:{flavorNote})` and `shops(city:)` caps are measured after `filterText` (`graph/helpers.go`).
- #1042 backend — ECPay `parseTrade` accepts TradeAmt 0 / empty only for a failed status (Amount 0); paid / unpaid keep NT$1+ (`ecpay/query.go`).
- #1043 cross-cutting — `backup_healthcheck.sh` / `migrate.sh` drop leading zeros ("08" aborted, "010" was octal 8); `backup_selftest.sh` case.
- #1044 cross-cutting — `reference_gaps.sh` exits 2 with a usage line on any argument other than `--strict`.
- #1045 backend — `TestCoffeeSearch` run token is letters only (a UnixNano holding "2024" matched the harvest-year case by name).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests on a local PostgreSQL 16 (`test_db.sh`): all pass but
  `TestCoffeeSearch`, which flaked (#1045) and then passed 3 times after the fix; `migrate_selftest.sh`;
  `backup_selftest.sh`; `migrate.sh` with `MIGRATE_WAIT=08`; `reference_gaps.sh` arguments by hand.
- Frontend `tsc`, lint, `npm test` (754 pass), `npm run build`; `docker compose config`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e (CI's `stack`); #1040 in a browser (no screenshots: no visual change, an existing view is reused).
- #1042 rests on ECPay's reported reply for an unknown trade (status 10200047, TradeAmt 0); not checked against ECPay's stage server.

### Decisions / deferred (anything the next session or the owner should know)
- #1040: a sign-out from another tab now drops unsaved edits in that tab's seller form too (the new-coffee draft stays in sessionStorage).
- Not filed: `seed_dev.sql` re-run resets demo coffees' details by design (dev-only fixed rows).

## Session 163 — 2026-12-29 — NFC filters + migration, archived-coffee reports, self-suspend IDs, report drawer sign-in, upload announcements, coordinate / password field errors, backup retention, CSP report limit (ten slices)
PR: #1039

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so three Sonnet read-only audits (backend, frontend, infra) gave #1029–#1038; each was checked against the code before filing.
Frontend (#1033–#1036) and infra (#1037, #1038) slices were built by two Sonnet agents in worktrees, reviewed and cherry-picked.

### Shipped (one line per slice: area — what — key files)
- #1029 backend — `filterText` (Cf dropped, trimmed, NFC) for `coffees(filter:{flavorNote})` and `shops(city:)`; blank = no filter (`graph/helpers.go`).
- #1030 cross-cutting — migration 041 composes pre-#1026 text to NFC (coffees, shops, comments, display names, report notes, audit
  reasons; flavour notes de-duplicated); marker = the `coffees.flavor_notes` column comment; `ExpectedMigration` 041.
- #1031 backend — `CreateReport` refuses an archived coffee (`archived_at IS NULL` on the lock); `TestReportOnArchivedCoffee`.
- #1032 backend — `setUserSuspended` compares `canonicalUUID(id)`, so an upper-case / braced own ID is "yourself" (field `id`).
- #1033 frontend — `ReportButton` keeps an open drawer when the session ends and shows `report.error.signIn` + a login link
  (`reportView` in `lib/moderation.ts`). Sonnet.
- #1034 frontend — finished uploads announced in mounted status regions (`CoffeeGallery`, `ShopImages`; `uploadDoneKey`). Sonnet.
- #1035 frontend — `invalidCoord` names the bad half; the shop form fails longitude when longitude is wrong. Sonnet.
- #1036 frontend — the delete-account password box carries and takes focus for a wrong-password error (`Field` + `useFormErrors`). Sonnet.
- #1037 cross-cutting — `backup.sh` also keeps a kept day's largest dump when its newest is under half of it; selftest case 16;
  BACKUP.md stops `backup` during a restore and says to delete a hand-removed image from the media cache too. Sonnet.
- #1038 cross-cutting — nginx `location = /api/csp-report` with its own `cspreport` zone; `tests/nginxCspReport.test.mjs`. Sonnet.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests on a local PostgreSQL 16 (`test_db.sh`); `migrate_selftest.sh`
  (41 markers); 041 checked on decomposed rows ("Narin\u0303o" → "Nariño", notes {Cafe\u0301, café} → {Café}); `backup_selftest.sh`.
- Frontend `tsc`, lint, `npm test` (753 pass), `npm run build`; `docker compose config`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e (no Docker daemon; CI's `stack`); `nginx -t`, shellcheck (not installed; CI); #1033–#1036 in a
  browser or screen reader, and no 390 / 1440 px screenshots of the new sign-in line (#1033) or the password Field (#1036).

### Decisions / deferred (anything the next session or the owner should know)
- A report note is lost if the visitor follows #1033's login link (same tab); keeping it across login wasn't built.
- After a deliberate `BACKUP_ACCEPT_SHRINK` a day can hold two dumps until it ages out of the 7 days (#1037).

## Session 162 — 2026-12-29 — Back / Forward guard, form dirty state, name box sync, NFC text, admin search announcements (five slices)
PR: #1028

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so three Sonnet read-only audits (backend, frontend, infra; infra found nothing) plus two gaps noted in Sessions 160–161
gave #1023–#1027; each was checked against the code before filing.

### Shipped (one line per slice: area — what — key files)
- #1023 frontend — `useUnsavedChanges` cancels a Navigation API `traverse` to another page when the seller stays
  (`shouldConfirmTraverse` in `lib/dashboard/session.ts`); no history entries pushed; browsers without the API unchanged.
- #1024 frontend — `NewCoffeeForm`'s `fieldsDirty` comes from the named fields only (`namedFieldsTyped`): the form onChange saw stale
  option rows, so typing then erasing a price left a blank form "unsaved". Restored drafts use it too. Sonnet.
- #1025 frontend — `ProfileForm` follows a newer stored display name while the box is untouched (`followName` in `lib/auth/account.ts`),
  so Save can't revert a rename made on another device. Sonnet.
- #1026 backend — `cleanTextMode` and `cleanFlavorNotes` store NFC (decomposed "Narin\u0303o" now matches the NFKC-folded search);
  full-width punctuation kept; table cases in `graph/helpers_test.go`.
- #1027 frontend — /admin `Section` keeps an sr-only polite live region; users / shops fill it after a submitted search
  (`searchResultCount` in `lib/moderation.ts`, `admin.searchFound`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests on a local PostgreSQL 16 (`test_db.sh`).
- Frontend `tsc`, lint, `npm test` (746 pass), `npm run build`; `check_brief.sh`.
- The Navigation API mechanism (#1023) was checked in Playwright's Chromium on a test page (`cancelable=true`, `preventDefault` keeps
  the page); not in the real dashboard. #1024, #1025, #1027 by helper + source tests only (no browser / screen reader).
- Not run: Docker stack / smoke / e2e (no Docker daemon; CI's `stack`); shellcheck (CI runs it).

### Decisions / deferred (anything the next session or the owner should know)
- Rows stored before #1026 keep their bytes (no production data yet); a migration with `normalize(col, NFC)` would cover old dev rows.
- Safari / Firefox versions without the Navigation API still leave on Back / Forward without asking (#1023).

## Session 161 — 2026-12-28 — baseline markers, backup catch-up, S3 key shape, scalar input errors, search / reserved-name Unicode, seller form guards (nine slices)
PR: #1022

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so three Sonnet read-only audits (backend, frontend, infra) gave #1013–#1021; each was checked against the code before filing.

### Shipped (one line per slice: area — what — key files)
- #1013 cross-cutting — the 015 baseline marker also needs `shop_position` (it held at 012 and earlier); `migrate_selftest.sh` checks every
  marker is false at every earlier version (failed on 015 before the fix).
- #1014 cross-cutting — `backup_loop.sh` `overdue()` falls back to `.loop_started` before the first success; `backup_selftest.sh` cases. Sonnet.
- #1015 backend — `config.Validate` refuses an `S3_ACCESS_KEY` with '/' or a space (SigV4 splits the credential at '/'); `.env.example`
  names `openssl rand -hex 20`.
- #1016 backend — `money.InputError` from `TWD.UnmarshalGQL`; `ErrorPresenter` answers BAD_USER_INPUT with the argument as `field`,
  not INTERNAL + a report (`graph/scalar_input_test.go`, literals and variables, no DB).
- #1017 backend — `IsReservedDisplayName` uses NFKD so accents drop ("Moni Café", "Adḿin"); `reserved_test.go` rows.
- #1018 backend + frontend — `searchTerms` and `parseSearchParam` drop Cf characters except U+200D.
- #1019 frontend — `HeaderSearch` asks through `confirmLeave` (`mayLeave` in `lib/dashboard/session.ts`, tested). Sonnet.
- #1020 frontend — the card tile's aria-label is the name plus its printed lines (`tileLabel`). Sonnet.
- #1021 frontend — `coffeeDetailsDirty` (cleared required field / unparseable number counts) drives unsaved + Save; an empty patch is never sent.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests on a local PostgreSQL 16 (`test_db.sh`); `migrate_selftest.sh`, `backup_selftest.sh`.
- Frontend `tsc`, lint, `npm test` (742 pass), `npm run build`; `docker compose config`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e (no Docker daemon; CI's `stack`); #1019–#1021 in a browser or screen reader (helper + source tests
  only); shellcheck (not installed; CI runs it).

### Decisions / deferred (anything the next session or the owner should know)
- In-app Back / Forward isn't covered by the unsaved-changes prompt (only reload / close, links and now the header search); not filed.

## Session 160 — 2026-12-28 — panic logs, bcrypt length, cart error clearing, admin a11y, backup catch-up, CI image tags (seven slices)
PR: #1012

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so three Sonnet read-only audits (backend, frontend, infra) gave #1005–#1011; each was checked against the code before filing.

### Shipped (one line per slice: area — what — key files)
- #1005 backend — `RecoverFunc` logs `stack`, `path`, `request_id`; the recovered error is marked (`IsRecoveredPanic`) so the presenter
  doesn't report it again as `internal_error`; wiring moved from `cmd/server` to `graph.Reporting` (`graph/reporting_test.go`).
- #1006 backend — `auth.CheckPassword` refuses input past 72 bytes (still one bcrypt comparison); table test.
- #1007 frontend — `problemAfterPick` (`lib/cartUi.ts`): picking a new quantity clears that cart line's error.
- #1008 frontend — admin `_blank` links carry `common.newTab`; `tests/newTab.test.mjs` scans app/ + components/. Sonnet.
- #1009 frontend — admin row buttons get aria-labels naming the target (`adminTargetName` in `lib/moderation.ts`, 9 keys). Sonnet.
- #1010 cross-cutting — `backup_loop.sh` runs one backup at start when the last success is > 24 h old; `.loop_started` written once and
  read only before the first success (`backup_healthcheck.sh`); `backup_selftest.sh` cases 14–15; BACKUP.md. Sonnet.
- #1011 cross-cutting — `tests/ciImages.test.mjs`: ci.yml's postgres / seaweedfs tags equal compose's.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests on a local PostgreSQL 16 (`test_db.sh`).
- Frontend `tsc`, lint, `npm test` (737 pass), `npm run build`; `backup_selftest.sh`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e (CI's `stack`); #1007–#1009 in a browser or screen reader (helper + source tests only); shellcheck
  (not installed; CI runs it).

### Decisions / deferred (anything the next session or the owner should know)
- A backup container restarting repeatedly while the last success is > 24 h old tries a backup on each start (accepted).
- Not filed: CSP reports sharing nginx's `/api/` auth rate-limit zone (unreproduced), admin search results not announced, ECPay
  `10200047` replies (no capture of the format).

## Session 159 — 2026-12-28 — nested search pricing, Postgres upgrade + metadata strip docs, errors that clear on edit (seven slices)
PR: #1004

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so three Sonnet read-only audits (backend, frontend, infra) gave #997–#1003; each was checked against the code before filing.

### Shipped (one line per slice: area — what — key files)
- #1003 backend — `complexityRoot`: `Shop.coffees` with a non-blank `filter.search` adds `scanQueryCost` per parent, so
  `shops(limit:100){nodes{coffees(filter:{search})}}` is refused (the audit's aliased form ran ~12,000 statements); a shop page's
  search still fits (`graph/server.go`, `TestQueryShapeAndCost`, two cases fail on the old code).
- #997 cross-cutting — DEPLOY.md metadata strip uses `-all= --icc_profile:all …` so phone P3 photos keep colour; `stripIccDocs.test.mjs`. Sonnet.
- #998 cross-cutting — DEPLOY.md Postgres upgrade: for 18+ mount the new volume at `/var/lib/postgresql`. Sonnet.
- #999 cross-cutting — same steps: `up -d --build`, then `pg_dump --version` and one backup by hand; `postgresUpgradeDocs.test.mjs`. Sonnet.
- #1000 frontend — `CreateShopForm`: description edits clear its error; `clearedByNameChange(slugTouched)` clears a followed slug's
  error on a name edit (`lib/dashboard/createShop.ts`, tested).
- #1001 frontend — `NewCoffeeForm.discardDraft` calls `fe.clear()`.
- #1002 frontend — `ReportButton`: note edits clear the error (`errorsClearOnEdit.test.mjs`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests on a local PostgreSQL 16 (`test_db.sh`).
- Frontend `tsc`, lint, `npm test` (727 pass; new tests fail on the old code), `npm run build`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e (CI's `stack`, no Docker daemon here); the Postgres 18 mount and exiftool commands (no Docker /
  exiftool; #998 is checked against docker-library/postgres's entrypoint only); #1000–#1002 in a browser (wiring + source tests only).

### Decisions / deferred (anything the next session or the owner should know)
- The audit also proposed skipping `resolveSearch` when `ShopID` is set; not done (it changes which words match), pricing alone closes it.

## Session 158 — 2026-12-27 — contact filter false positives, open-a-shop form through session loss, form errors that clear, restore read key (eight slices)
PR: #996

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. #987 and #988 were
pickable; three Sonnet read-only audits (backend, frontend, infra) gave #990–#995, each reproduced or checked against the code before filing.
An audit's Postgres 18 `PGDATA` note for DEPLOY.md's upgrade steps was not verified against the image, so it isn't filed.

### Shipped (one line per slice: area — what — key files)
- #988 backend — `breakMonthYearAltitude`: a month-year then a 3–4 digit altitude with m / masl / 公尺 ends the digit run
  (`批次 03-2025 1900m` allowed; `02-2024-1800` and `02-2024 1800 mobile` refused) (`twfmt/contact.go`).
- #987 frontend — `CreateShopForm` stays mounted, disabled, under `SignInAgain` when the session ends (Dashboard uses `useSellerSession`;
  `LoginNeeded` only when there's no form to keep); fields are controlled, `createShopDirty` (tested) drives `useUnsavedChanges`.
- #990 backend — `normalise` reads ". " before a capitalised word the sentence goes on after as a space (`sweet. Net weight 200 g.`);
  `mybeans . com`, `mybeans. com`, `visit mybeans. Com` stay refused.
- #991 backend — `calendarDateRe` takes ROC (民國) years 100–119, so `114.03.05 - 114.04.05` doesn't read as a landline.
- #992 backend — `measurementRe` takes min(s) / minute(s) / h / hr(s) / hour(s) after "@"; `@4mincafe` stays refused.
- #993 frontend — `clearedByGrindChange` (`lib/dashboard/coffeeFields.ts`): a grind change clears only `cf.error.duplicate` weight
  errors, in VariantManager's add form and on every NewCoffeeForm row. Sonnet.
- #994 frontend — `afterEdit` (`lib/formErrors.ts`) + `useFormErrors().editField`: AuthForm drops the edited field's error and the
  form message on change. Sonnet.
- #995 cross-cutting — BACKUP.md Restore asks for a read + list key kept off the server (step 1 via `AWS_ACCESS_KEY_ID`, step 4 via
  `run -e BACKUP_S3_ACCESS_KEY=… -e BACKUP_S3_SECRET_KEY=…`); `restore_media.sh` header; `restoreReadKeyDocs.test.mjs`. Sonnet.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests with `-race` on a local PostgreSQL 16 (`test_db.sh`): all pass. New contact
  rows fail on the old code; `FuzzValidators` 15 s clean.
- Frontend `tsc`, lint, `npm test` (720 pass), `npm run build`; `docker compose config`; `check_brief.sh`.
- #987 in Chromium against a local API + `next start`: at 390 and 1440 px a sign-out broadcast keeps the typed shop (fieldset disabled,
  inline sign-in); a link asks only when something was typed. #994: /register's email error clears while retyping.
- Not run: Docker stack / smoke / e2e (CI's `stack`, no Docker daemon here); #993 in a browser (helper test only); shellcheck (not
  installed; #995 changed only comments); a real restore with a read-only key.

### Decisions / deferred (anything the next session or the owner should know)
- ". Capitalised word …" ends a sentence for the contact filter like 。 did (#438): `mybeans. Com today` now passes; reports are the backstop.

## Session 157 — 2026-12-27 — contact filter separators and units, need-JS seller pages, map gestures, S3 backup sizes, restore profiles (six slices)
PR: #989

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so three Sonnet read-only audits (backend, frontend, infra) gave #981–#988; each was checked against the code before filing.
#987 (open-shop form keeps text through session loss) and #988 (month-year then altitude reads as a landline) are filed for later.

### Shipped (one line per slice: area — what — key files)
- #981 backend — `twfmt.normalise` maps every Zs space (U+1680 too) to ' ' and U+2028 / U+2029 to '\n', so numbers and "line id"
  split by them are caught like ASCII-split ones (`contact.go`, `contact_test.go`).
- #982 backend — `measurementRe` exempts bar / sec(s) / rpm / msnm / meter(s) / metre(s) / click(s) after "@"; `@9barista` and
  `@1900coffee` stay refused.
- #983 frontend — /dashboard/shop, /dashboard/coffees/new, /dashboard/coffees/[id] and /preview render `<NeedsJs>`; `needsJs.test.mjs`
  discovers every dashboard page. Sonnet.
- #984 frontend — `mapGestureOptions(mobile)` (`lib/mapControls.ts`) for both maps: no one-finger panning on touch screens, with the
  two-finger hint now also on the location picker; `insideDisabledFieldset` makes a click or pin drag on a locked form do nothing (the
  pin snaps back). Follow-up: on touch screens the top controls move below the hint (`TOUCH_HINT_CLEARANCE`, important because
  leaflet.css is unlayered); /map had the same overlap.
- #985 cross-cutting — `backup.sh` reads dump sizes from one `list-objects-v2` (`[Key,Size]`) instead of `head-object` per dump, which
  needs `s3:GetObject` and so stopped every run after the first with the key BACKUP.md describes; `backup_selftest.sh` case 13 runs S3
  mode against a fake `aws` that refuses head-object (fails on the old script), plus the shrink guard from listing sizes.
- #986 cross-cutting — BACKUP.md's "Start again" uses `--profile prod` (and `--profile worker`), then `ps backup`;
  `restoreProfilesDocs.test.mjs`. Sonnet.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests with `-race` on a local PostgreSQL 16 (`test_db.sh`): all pass.
  #981's new rows fail on the old code.
- Frontend `tsc`, lint, `npm test` (715 pass), `npm run build`; `check_brief.sh`; `backup_selftest.sh`; shellcheck on the changed scripts.
- #984 driven in Chromium against a local API + `next start` as a signed-in seller: at 390 px (iPhone 13 emulation) the map has no
  one-finger drag and shows the hint, with the zoom control below it; at 1440 px dragging stays on and there is no hint.
- Not run: Docker stack / smoke / e2e (CI's `stack`); backup against real AWS; #983 with JS off in a browser (source test only).

### Decisions / deferred (anything the next session or the owner should know)
- The backup key really needs only write / list / delete on its bucket now.
- Unicode line separators count as line breaks for the contact filter; single-line fields still accept them (not refused).

## Session 156 — 2026-12-27 — fragment expansion cap, export report handling, kept focus, account fragments, alert and restore docs (six slices)
PR: #980

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so three Sonnet read-only audits (backend, frontend, infra) gave #974–#979; each was checked against the code before filing.

### Shipped (one line per slice: area — what — key files)
- #978 backend — `expandsPast` (`graph/server.go`) counts an operation's selections with fragments expanded, memoised per fragment and
  capped at `MaxExpandedSelections` (= `ParserTokenLimit`), before `rootFieldCount` / `checkStringArgs` / `shapeOf` / complexity. Each
  of those re-walks every spread, so `fragment Fi { ...Fi+1 ...Fi+1 }` cost 2^n (1 KB held a core for seconds, signed out).
- #979 backend — the seller's `shop.events` in `myDataExport` leaves out `DISMISS_REPORT` / `ACTION_REPORT` (they revealed a report and
  the admin's note); `export_integration_test.go`. Sonnet.
- #974 frontend — `components/FollowFocus.tsx`: the chips' watcher is now `followLink`; `KeepFocus` wraps the empty-state clear links
  (/coffees, /shops), "Back to first page" and the filter Reset; focus goes to the results heading, or the open drawer's first control.
- #975 frontend — /account scrolls a known `#fragment` into view once signed in (`lib/accountHash.ts`), unless already scrolled. Sonnet.
- #976 cross-cutting — DEPLOY.md's 5xx alert wraps each numerator term in `or vector(0)`; `alertExprDocs.test.mjs`. Sonnet.
- #977 cross-cutting — BACKUP.md: on a new server, images (step 4) start `seaweedfs` + `seaweedfs-init` first and come before start
  again (step 5); `imageRestoreDocs.test.mjs`. Sonnet.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests with `-race` on a local PostgreSQL 16 (`test_db.sh`). #978's test hangs past
  30 s on the old code; against a locally run API a 34-level chain (1.4 KB) is refused in 1 ms. #979's test fails on the old SQL.
- Frontend `tsc`, lint, `npm test` (711 pass), `npm run build`; `check_brief.sh`. #974 driven in Chromium against a local API + `next
  start`: focus lands on the results heading (1440 px) / the drawer's close button (390 px); screenshots at both widths unchanged.
- Not run: Docker stack / smoke / e2e (CI's `stack`); the alert expression in Prometheus; the restore steps on a fresh server; #975 in
  a browser (needs a signed-in account; helper test only).

### Decisions / deferred (anything the next session or the owner should know)
- A query may expand to at most 5000 selections with fragments expanded; the site's largest is about 100.
- The seller export omits how reports were handled; the takedown / suspension events themselves stay.

## Session 155 — 2026-12-26 — comment refill, cart focus, slashless bucket listing, deploy recreate, ECPay names, archived takedown (six slices)
PR: #973

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable, so three Sonnet read-only audits (frontend, backend, infra) gave #967–#972 (two of them Session 154's unfiled leads);
each was checked against the code before filing.

### Shipped (one line per slice: area — what — key files)
- #967 frontend — `CommentFeed.removed` applies each delete to a ref of the latest state (`removeRow`, `lib/loadMore.ts`), so two
  overlapping deletes that empty the rows on screen refill the list.
- #968 frontend — AddToCart's "none left" message takes focus with `focusIfLost`, not after an option switch mid-add. Sonnet.
- #969 cross-cutting — `location = /${S3_BUCKET}` (GET / HEAD, sandbox headers, no-store) in `nginx/media.conf.template`: S3
  clients list path-style without the slash, which got a 301; smoke checks unsigned 403 and a `curl --aws-sigv4` listing.
- #970 cross-cutting — DEPLOY.md: `docker compose up -d backend` (and worker) after a .env change; `restart` keeps the old env. Sonnet.
- #971 backend — ECPay `itemName` removes Cf characters (ZWJ in emoji names the catalogue allows); other fields stay strict. Sonnet.
- #972 backend — `existsOrNoChange` takes extra conditions; admin takedown / restore of an archived coffee is `ErrNotFound`
  (`admin_archived_test.go` fails on the old code).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests with `-race` on a local PostgreSQL 16 (`test_db.sh`); #972's test was also
  run against the old code and failed. Frontend `tsc`, lint, `npm test` (705 pass), `npm run build`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e and `nginx -t` (no Docker daemon or nginx here; CI's `stack` runs them, including #969's new
  smoke checks); shellcheck (CI). #967 / #968 not driven in a browser (helper / source tests only).

### Decisions / deferred (anything the next session or the owner should know)
- Item names for ECPay lose invisible format characters (incl. bidi overrides) instead of being refused (#971).
- Audit leads not filed: `duplicateCoffee` checks only the new name for contact details; description / notes stored before the
  contact filter (#225) are copied unchecked (matters only if such legacy rows exist).

## Session 154 — 2026-12-26 — late-answer fixes, similar-coffee cap, shop-lock deadlock, backup blame and prefix (nine slices)
PR: #966

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Only #956 was
pickable, so three Sonnet read-only audits (frontend async, backend correctness, scripts / infra) gave #958–#965; each was checked
against the code before filing.

### Shipped (one line per slice: area — what — key files)
- #956 frontend — a report failure that lands after the drawer closed is dropped: each close starts a new opening
  (`reportFailureShown`, `lib/moderation.ts`, `ReportButton.tsx`).
- #964 backend — `SimilarCoffees`' candidate groups filter with `publicCoffee` before their cap, so a suspended shop's newest
  coffees can't fill a group and then drop out (`store/coffees.go`); `similar_cap_test.go` fails on the old code. Also the
  `unfollowShop` schema comment says null, not NOT_FOUND (#782).
- #965 backend — `LockShopCoffeeCount` takes `FOR NO KEY UPDATE` (was `FOR UPDATE`, which deadlocked with a follow insert whose
  counter trigger waited on `LockShopForWrite`); `coffee_count_lock_race_test.go` gets 40P01 on the old code.
- #958 frontend — deleting a draft from its editor pushes /dashboard only while the editor is mounted (`VariantManager.tsx`). Sonnet.
- #959 frontend — the add-to-cart note carries its variant and shows only under it (`noteFor`, `lib/cartUi.ts`, `AddToCart.tsx`). Sonnet.
- #960 frontend — comment save / post refocus only when focus was lost (`focusIfLost`; `returnFocusAfterPost`, `lib/focusReturn.ts`,
  counts the form's own submit as lost). Sonnet.
- #961 frontend — a slow login / register redirects only while the form is mounted (`AuthForm.tsx`; refresh still runs). Sonnet.
- #962 cross-cutting — `backup.sh` checks age before pg_dump; `restore.sh` doesn't blame the key when age only died of SIGPIPE (141)
  behind a failed pg_restore; `backup_selftest.sh` has fake age / psql / pg_restore.
- #963 cross-cutting — `restore_media.sh --from-backup-bucket` normalises `BACKUP_S3_PREFIX` like backup.sh (docs/BACKUP.md uses it);
  compose passes an empty prefix through (`${BACKUP_S3_PREFIX-…}`); selftest checks four spellings.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests with `-race` on a local PostgreSQL 16 (`test_db.sh`); the #964 / #965 tests
  were also run against the old code and failed. Frontend `tsc`, lint, `npm test` (703 pass), `npm run build`; `backup_selftest.sh`
  (new cases fail on the old scripts); `docker compose config`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e (no Docker daemon; CI's `stack` runs them); shellcheck (not installed; CI runs it). The
  frontend fixes were not driven in a browser (helper / source tests only).

### Decisions / deferred (anything the next session or the owner should know)
- A later lock on a shop row in a transaction that holds `LockShopForWrite` must be `NO KEY UPDATE`, never `FOR UPDATE` (#965).
- Audit leads not filed (unverified or minor): DEPLOY.md's metadata-strip `aws s3 sync` through nginx may hit a 301 on the slashless
  bucket listing; `CommentFeed` two overlapping deletes skip the auto-refill (recoverable with "load more"); AddToCart's "none left"
  focus effect (#633) can still fire after an option switch; `migrate.sh` exits silently if a future migration lacks a
  `baseline_marker` and `MIGRATE_BASELINE` is set.

## Session 153 — 2026-12-26 — S3 error hygiene, report locks, transaction retry, dashboard / admin async fixes (seven slices)
PR: #957

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. #948–#951 were
pickable; a lock-order look at #949 gave #953, and a Sonnet frontend audit gave #954–#956 (two shipped).

### Shipped (one line per slice: area — what — key files)
- #948 backend — S3 transport errors wrap the `*url.Error`'s cause and name the URL without its query, so no signature reaches logs
  (`withoutURL`, `storage/objects.go`). Sonnet sub-agent.
- #950 backend — `validateRefs` looks origin / variety / process ids up by `canonicalUUID` and writes the canonical id back
  (`graph/helpers.go`). Sonnet sub-agent.
- #949 backend — `ResolveReport` reads the report unlocked, runs the takedown (target lock), then locks the target's open reports
  `ORDER BY id FOR UPDATE` and re-reads; `ActionReportsOn` shares `closeReportsOn`. Race test fails with 40P01 on the old code.
- #953 backend — outermost `InTx` retries 40P01 / 40001 (3 attempts, jittered 5–15 ms doubling, not after the context ends);
  `NoTxRetryForTest` keeps the lock-order tests strict (`store/store.go`, `tx_retry*_test.go`).
- #951 frontend — re-sign-in refetches as much of the coffee list as was shown (`shownCoffees`, `Dashboard.tsx`).
- #954 frontend — a new /admin user / shop search closes the open suspend prompt (`AdminScreen.tsx`).
- #955 frontend — a new coffee saved after the seller left the form doesn't push /dashboard (`NewCoffeeForm.tsx`, like #939).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests with `-race` on a local PostgreSQL 16 (`test_db.sh`). Frontend `tsc`, lint,
  `npm test` (697 pass), `npm run build`; `docker compose config`; `check_brief.sh`.
- Not run: Docker stack / smoke / e2e (no Docker daemon; CI's `stack` runs them). #951, #954, #955 not driven in a browser
  (helper / source tests only).

### Decisions / deferred (anything the next session or the owner should know)
- `InTx` callbacks must be safe to re-run (set outputs, never append; nothing outside the database) — documented on `InTx`.
- Filed, open p3: #956 (a report failure that lands after the drawer closed shows on the next opening). The audit also doubts the
  deferred MoreComments note (Session log ~line 1722): with extra pages loaded, a skipped comment may last until a reload, not the refresh.

## Session 152 — 2026-12-25 — contact-filter false positives, S3 tests, no-JS menu, dashboard form fixes (six slices)
PR: #952

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. #941–#943 were
pickable; two Sonnet audits (backend, frontend) found seven more real gaps, filed as #945–#951; three of them shipped.

### Shipped (one line per slice: area — what — key files)
- #942 backend — after "line" / "threads" a value counts only when ID-shaped (underscore, dotted name with a 3+ part, digits with 3+
  letters); a plain word after "line:" is a handle unless an English word precedes it (`hasWordNetHandle`, `twfmt/contact.go`).
- #943 backend — httptest tests for S3 list / ping / delete: statuses, 300-byte snippet, continuation token, bad 200s, cancel
  (`storage/objects_http_test.go`). Sonnet sub-agent.
- #945 backend — stand-alone calendar dates end the phone digit run, so "2025.03.01 - 2025.04.30" isn't an 03 landline (`breakDates`).
- #941 frontend — /menu without a return target returns the language switch to / (`menuReturnTo`, `app/menu/page.tsx`). Sonnet sub-agent.
- #946 frontend — option-row form errors pass their vars ("{n}" seconds after RATE_LIMITED); source test over all components.
- #947 frontend — ProfileEditor follows a reloaded shop in untouched boxes, lat / lng as a pair, server copy after save
  (`lib/dashboard/shopDraft.ts`, `ShopProfileForm.tsx`). Sonnet sub-agent.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; twfmt fuzz 15 s; integration tests with `-race` on a local PostgreSQL 16 (`test_db.sh`) passed. Frontend `tsc`, lint, `npm test` (694 pass), `npm run build`; `check_brief.sh`.
- CI's first backend run failed `TestMyDataExport`: its three audit rows shared one `now()` and the export breaks ties by random id, so
  the expected order held about half the time (likely the "flaky graph test" of Sessions 150–151). The test now gives distinct times.
- Not run: Docker stack / smoke / e2e (no Docker daemon; CI's `stack` runs them). #941, #946, #947 not driven in a browser (helper /
  source tests only).

### Decisions / deferred (anything the next session or the owner should know)
- Filed, open p3: #948 (S3 transport errors log the presigned URL), #949 (two resolveReport calls on one target deadlock; suspendShop
  vs REMOVE lock order), #950 (createCoffee / updateCoffee refuse upper-case reference ids), #951 (re-auth on /dashboard resets to page 1).

## Session 151 — 2026-12-25 — audit: Unicode tricks in filters, slugs, dashboard reload races, language switch remount (seven slices)
PR: #944

No session PR was open (dependabot's #892 only: typescript-eslint 8.77 still caps TypeScript at < 6.1); no question has a new owner answer;
#219, #223, #226 stay blocked. Nothing was pickable. Four Sonnet audits: dashboard client races (Session 150's deferral confirmed + three
more), text normalisation (reserved names, contact filter, slugs), locale vs caching (catalogue cache clean; app remounts on a switch),
Go coverage gaps (phone separators, "line" false positives). Nine slices filed; seven shipped, #941 / #942 / #943 left open (p3).

### Shipped (one line per slice: area — what — key files)
- #934 backend — reserved display / shop names drop format characters and combining marks before the word split ("Ad\u200dmin"), and
  simplified 管理员 is reserved (`twfmt/reserved.go`).
- #935 backend — the contact filter drops combining marks (U+034F, variation selectors) and joins phone digit groups across up to three
  separators, line breaks, Unicode hyphens / minus and middle dots ("0912 - 345 - 678") (`twfmt/contact.go`).
- #936 cross-cutting — shop slugs NFKC-fold (full-width IME input) in Go and the frontend; `/shops/My-Shop` 308s to `/shops/my-shop`
  (`graph/helpers.go`, `lib/dashboard/validate.ts`, `lib/shopQuery.ts` `canonicalShopSlug`).
- #937 frontend — a stale-reorder refetch is fetched again when a delete / publish settles meanwhile (`latestReload`), a failed refetch keeps
  the list with a message, and the arrows wait while a delete is pending (`Dashboard.tsx`, `DeleteCoffeeButton.tsx`). Sonnet sub-agent.
- #938 frontend — a failed reload after an inline sign-in keeps the option / shop-profile forms (`keepShopOnFailedReload`, `VariantManager`
  through the guarded reload, `ShopProfileForm` retry). Sonnet sub-agent.
- #939 frontend — a slow Duplicate reply opens the copy only while its button is still mounted (`DuplicateCoffeeButton.tsx`). Sonnet sub-agent.
- #940 frontend — switching language no longer remounts the app: the per-locale message chunks are childless siblings and `WhenRegistered`
  holds the page until the locale is registered (`LocaleMessages.tsx`, `whenRegistered` in `lib/i18n/core.ts`). Sonnet sub-agent.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests (`test_db.sh`) on a local **PostgreSQL 16**: as in Session 150, the first
  full run had one `graph` failure (run beside `npm run build`; `tail` lost the name, a recovered resolver panic was logged near it); a rerun
  of `graph` on a fresh `test_db.sh` passed. Next time, save the whole log to find the flaky test. twfmt + slug fuzzers 10–15 s.
  Frontend `tsc`, lint, `npm test` (687 pass), `npm run build`. #936 checked with `next start`: `/shops/My-Shop?page=2` → 308
  `/shops/my-shop?page=2` (a percent-encoded full-width slug in the URL still 404s; typed slugs fold). #940 checked in Chromium on a production
  build at 390 / 1440 px: a typed email on /login survives English ↔ zh-TW, same DOM nodes, no hydration errors on cold starts.
- #937–#939 weren't driven in a browser (helper / source tests only); the new dashboard message wasn't screenshotted. `LocationPicker`'s relabel
  (#910) after #940 untested in a browser. Not run: Docker stack / smoke / e2e (no Docker daemon; CI's `stack` runs them).

### Decisions / deferred (anything the next session or the owner should know)
- Open, pickable p3: #941 (no-JS language switch from the home menu stays on /menu), #942 ("line" prose refused as a LINE handle; needs an
  ID-shaped rule), #943 (S3 list / delete / ping unit tests).
- A successful reload after signing in again still replaces the ShopProfileForm shop wholesale and resets the dashboard list to page 1.

## Session 150 — 2026-12-25 — audit: catalogue cache age, stuck "load more", dashboard paging, cap whitespace, restore docs (five slices)
PR: #933

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was
pickable; direct Go / npm dependencies current. Six Sonnet audits: text limits across DB / Go / frontend (consistent; one cap nit),
background jobs and sweeps (clean), ops scripts and configs (doc bugs), paging (client-side edge cases), Next caching (one real bug),
DB error mapping (clean).

### Shipped (one line per slice: area — what — key files)
- #928 frontend — `capChars` doesn't count leading whitespace (the API trims first), so a paste starting with a newline keeps its end (`lib/textInput.ts`).
- #929 cross-cutting — BACKUP.md restore commands set / expand `BACKUP_S3_BUCKET` and `BACKUP_S3_PREFIX` (the image restore lets the container
  expand them); DEPLOY.md's Postgres upgrade points at a new volume (Docker can't rename); compose notes `next dev` can't upload images.
- #930 frontend — `cachedServerQuery` uses an in-process `TtlCache` (`lib/catalogueCache.ts`): a stale entry is refetched before it is served,
  a failed refetch serves the old answer ≤ 10 min more, errors never stored, concurrent misses share one load, ≤ 500 entries.
  `unstable_cache` was stale-while-revalidate with no maximum age; the unused cache tags are gone.
- #931 frontend — "load more" skips past full pages of rows already shown (≤ 3 extra fetches, `fetchNextPage` / `pageAddsNothing` in
  `lib/loadMore.ts`) in comments, saved, followed, coffee comments and admin lists. Sonnet sub-agent.
- #932 frontend — the dashboard coffee list uses `useLoadMore` (deletes during a load don't skip a coffee) and refills when every loaded draft
  is deleted; "no coffees" only when the total is 0 (`Dashboard.tsx`). Sonnet sub-agent.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests (`test_db.sh`) on a local **PostgreSQL 16** (no Go changes this session):
  the first run had one `graph` failure whose name the truncated output lost (run beside a local API / seed); a rerun on a fresh `test_db.sh` passed.
  Frontend `tsc`, lint, `npm test` (678 pass), `npm run build`; #930 checked with `next start` against a local API: a renamed shop stays
  cached for 60 s, and the first home page request after that shows the new name. check_brief.
- #931 / #932 weren't driven in a browser (helper tests + source checks only). Not run: Docker stack / smoke / e2e (no Docker daemon; CI's
  `stack` runs them).

### Decisions / deferred (anything the next session or the owner should know)
- The catalogue cache is per frontend process; with several frontend instances each asks the API once a minute per query.
- A failed first-start seed (initdb) leaves a stack without demo data after the restart (dev only; `docker compose down -v` re-runs it).
- `stock_holds` has no expiry job yet; whatever wires up checkout (#205) needs one. The worker's health check only pings the database.
- The dashboard's stale-reorder refetch (#902) doesn't account for a delete in flight during the refetch.

## Session 149 — 2026-12-24 — #920 dashboard / admin focus; audit: auth return paths, export events, page errors (six slices)
PR: #927

No session PR was open (dependabot's #892 only); no question has a new owner answer; #219, #223, #226 stay blocked. Only #920 was
pickable. Direct Go / npm dependencies and image pins current. Two Sonnet audits: data export / deletion / paging (one export gap,
deletion and paging clean) and server-rendered page errors (two bugs); two of Session 148's deferrals became slices.

### Shipped (one line per slice: area — what — key files)
- #920 frontend — focus after a control unmounts: draft discard → name, shop created → its heading, reload retry → options heading, last
  photo → gallery heading, 10th option → limit note, stale admin action whose row left → section heading with the message
  (`focusIfLost`, `staleRowGone`, `tests/actionFocus.test.mjs`). Sonnet sub-agent.
- #922 frontend — `isAuthPath` ignores trailing slashes, so `?next=/login/` isn't a return target (`lib/auth/token.ts`).
- #923 frontend — header search updates its field in place on a query-only Back / Forward instead of remounting it (`HeaderSearch.tsx`).
- #924 backend — the seller's export has `shop.events`: moderation of the shop and its coffees (action, reason, time; no actor) (`store/export.go`).
- #925 frontend — a rate-limited page load says how long to wait (`loadErrorMessage`, `ErrorState.tsx`).
- #926 cross-cutting — the proxy rewrites paths with malformed %-escapes (`/shops/%E0`) to the 404 page, with its headers; Next answered a
  bare 500 (`proxy.ts`, `lib/badPath.ts`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests (`test_db.sh`) on a local **PostgreSQL 16**; #924's case fails on the old
  code. Frontend `tsc`, lint, `npm test` (668 pass), `npm run build`; #926 checked with `next start` (404 + CSP on four bad paths); check_brief.
- #920, #923 and #925 weren't driven in a browser (source-level / helper tests only). Not run: Docker stack / smoke / e2e (no Docker
  daemon; CI's `stack` runs them).

### Decisions / deferred (anything the next session or the owner should know)
- The export still leaves out `upload_grants` (≤ 24 h of upload sizes) and admin deletions of the user's comments (the comment row is gone).
- During an outage or a 429, pages answer 200 + `noindex` with the error panel (#426); a 503 would need another mechanism.

## Session 148 — 2026-12-24 — audit: hidden coffees in carts and seller errors, focus after search / chips / lost session (seven slices)
PR: #921

No session PR was open (dependabot's #892 only: TypeScript 7 still fails the frontend job); no question has a new owner answer; #219,
#223, #226 stay blocked. Nothing was pickable; direct Go / npm dependencies current, `npm audit` 0. Five Sonnet audits: dataloaders +
field privacy (one cart leak, one oracle), SEO / JSON-LD (clean), `lib/` helpers (clean), existence oracles across the API (two more),
keyboard focus after actions (ten cases: three fixed here, the rest in #920).

### Shipped (one line per slice: area — what — key files)
- #913 backend — a cart line whose coffee is hidden (draft, taken down, shop suspended) shows the price it was added at, no stock, not
  on sale, the line's own time; `acceptCartPrice` on it is NOT_FOUND, so a guessed draft price isn't confirmed (`graph/cart.go`, `store/cart.go`).
- #914 backend — `ownedCoffee`: another shop's non-public coffee is NOT_FOUND, not FORBIDDEN (`mayManageShop` shares the shop checks).
- #915 backend — `ownedVariant` says "variant not found" for an option of such a coffee, exactly as for a random id.
- #916 backend — `mayManageShop`: another owner's suspended shop is NOT_FOUND "shop not found"; its owner still gets SHOP_SUSPENDED.
- #917 frontend — header search: a submit or navigation that closes the panel puts focus on the search icon (`SearchToggle.tsx`, `lib/searchPanel.ts`). Sonnet sub-agent.
- #918 frontend — following a filter chip / "Clear all" focuses the chip now in its place, else the results heading (`ChipNav.tsx`, `lib/chipFocus.ts`). Sonnet sub-agent.
- #919 frontend — inline sign-in: when a form locks, focus moves to the sign-in; after signing in it returns (`SignInAgain.tsx`, `lib/dashboard/sessionFocus.ts`). Sonnet sub-agent.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` and `go test -race` with integration tests (`TEST_DATABASE_URL`, `test_db.sh`) on a local
  **PostgreSQL 16**; #913's and #915's cases fail on the old code. Existing tests that expected FORBIDDEN on another shop's draft now expect
  NOT_FOUND (delete, publish, upload, variant tests). Frontend `tsc`, lint, `npm test` (656 pass), `npm run build`; check_brief.
- #917–#919 were driven in Chromium by the sub-agent against a local stack (coffee edit page's option editor not driven); no Firefox /
  Safari. Not run: Docker stack / smoke / e2e (no Docker daemon; CI's `stack` runs them).

### Decisions / deferred (anything the next session or the owner should know)
- Rule now applied in all seller paths: what a viewer can't see through queries answers exactly like a missing id (code and message).
  Public coffees and visible shops of others stay FORBIDDEN.
- A hidden line's grind / weight are still the option's current ones (no snapshot of them); only price, stock, sale state and time are frozen.
- On /coffees, Back that changes only the query while the search panel is open still drops focus (field remounts, panel stays open).
- `/login/` with a trailing slash isn't treated as an auth page by `isAuthPath` (needs a hand-made `?next=`); left as is.

## Session 147 — 2026-12-24 — audit: GET-query UTF-8, wrapped UUIDs, smoke pipefail, pager landmarks, picker language (seven slices)
PR: #912

No session PR was open (dependabot's #891 / #892 only); no question has a new owner answer; #219, #223, #226 stay blocked.
Nothing was pickable. Four Sonnet audits: GraphQL validation vs DB constraints (two INTERNAL errors on anonymous reads); shell scripts
(one smoke.sh exit); worker / sweeps / stock holds (clean); frontend pages outside recent audits (two small findings + one nesting nit).

### Shipped (one line per slice: area — what — key files)
- #905 cross-cutting — backup image on `alpine:3.25.1`, as the backend image (`scripts/backup.Dockerfile`; dependabot's #891).
- #906 cross-cutting — `smoke.sh`'s thumbnail / mid presign extractions end in `|| true`, so a failed presign prints its FAIL line
  instead of ending the script under pipefail.
- #907 backend — `badString` refuses invalid UTF-8: a raw `%FF` in a GET query literal reached SQL (22021) as INTERNAL (`graph/server.go`).
- #908 backend — `isUUID` takes a 38-character ID only as `{…}`; `x…y` passed `uuid.Parse` and coffee list filters returned INTERNAL
  (`graph/helpers.go`, integration case in `query_limits_integration_test.go`).
- #909 frontend — the sold-out archive pager on /shops/[slug] has its own landmark name (`Pagination` `label`, `shops.archivePages`). Sonnet sub-agent.
- #910 frontend — the dashboard location picker relabels its zoom buttons and pin after a language switch (`LocationPicker.tsx`). Sonnet sub-agent.
- #911 frontend — the coffee page's report button sits in a `<div>`, not a `<p>` (its dialog holds div / h2 / form).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with integration tests (`TEST_DATABASE_URL`, DB from `test_db.sh`) on a local **PostgreSQL 16**;
  #907's and #908's cases fail on the old code; frontend `tsc`, lint, `npm test` (651 pass), `npm run build`; `docker compose config`; check_brief.
- Not run: `go test -race`, Docker stack / smoke / e2e (no Docker daemon; CI's `stack` runs them, incl. #905's image and #906).
  #909–#911 weren't exercised in a browser; #909 / #910 have source-level tests.

### Decisions / deferred (anything the next session or the owner should know)
- When orders release several holds in one transaction, release them in `ReserveLines`' coffee-then-option order (worker audit note).
- `mapErr` has no case for 22021 / 23514; no input reaches them now that `badString` checks UTF-8.

## Session 146 — 2026-12-23 — audit of sessions 141–145's fixes: /cart freeze, dashboard "Saved", reorder refetch, admin full-width search (four slices)
PR: #904

No session PR was open (dependabot's #891 / #892 only); no question has a new owner answer; #219, #223, #226 stay blocked.
Nothing was pickable; direct Go / npm dependencies are current (TypeScript 7 left to #892), `npm audit` 0. Two Sonnet audits of the
diff of the last five session PRs (`0a442ee..93100ad`), backend and frontend, looked for fixes that broke something or stopped short.

### Shipped (one line per slice: area — what — key files)
- #903 backend — `adminSearch` (/admin users + shops) matches `ILIKE ANY(LikePatterns)`, so a full-width-punctuation name is found
  after the query's NFKC fold, as #861 did for the public searches (`store/moderation.go`, `fullwidth_search_integration_test.go`).
- #900 frontend — a /cart write first stores the cart on screen as the page's copy; #898 showed the older copy mid-write, so a line
  added in another tab vanished with its focused control (`CartView.tsx`).
- #901 frontend — shop profile, coffee details and option rows show "Saved" only if the boxes still hold what was sent
  (`unchangedSinceSend` in `lib/savedStatus.ts`, `useLatest`); an option row keeps a box set back to its old value while saving. Sonnet sub-agent.
- #902 frontend — a stale-reorder refetch (#883) loads pages until the list is as long as before, or to the end when all were listed
  (`refetchNeedsPage` in `lib/dashboard/coffeePages.ts`, `Dashboard.tsx`). Sonnet sub-agent.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with integration tests (`TEST_DATABASE_URL`, DB from `test_db.sh`) on a local **PostgreSQL 16**;
  #903's admin case fails on the old code; frontend `tsc`, lint, `npm test` (649 pass), `npm run build`; `docker compose config`; check_brief.
- Not run: `go test -race`, Docker stack / smoke / e2e (no Docker daemon; CI's `stack` runs them). #900–#902 weren't exercised in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- The backend half of the audit found nothing else in #882–#897's fixes (auth lock order, createShop, ECPay replies, rate-limit epsilon,
  health probe, migration 040).

## Session 145 — 2026-12-23 — audit: in-flight typing, cart across tabs, snippet surrogates, shop updated_at (six slices)
PR: #899

No session PR was open (dependabot's #891 / #892 only); no question has a new owner answer; #219, #223, #226 stay blocked.
Nothing was pickable. Four Sonnet audits (GraphQL nullability vs resolvers: clean; time / timezone handling: clean but for the
shop trigger; frontend client state; Unicode in display) gave the slices below.

### Shipped (one line per slice: area — what — key files)
- #893 frontend — `snippet()` widens a cut that would split a surrogate pair, so the "Matched:" line never shows U+FFFD for an
  emoji / CJK extension-B character at the radius (`lib/searchMatch.ts`).
- #894 frontend — a posted comment empties the box, and a saved edit closes the editor, only if the box still holds what was sent
  (`settledAfterSend` in `lib/savedStatus.ts`; `CommentForm.tsx`, `CommentBody.tsx`).
- #895 frontend — /account's display name typed during a save stays, and "Saved" shows only for the saved name (`AccountSettings.tsx`).
- #896 frontend — `CartLink` re-reads the cart on `visibilitychange` (visible) / bfcache `pageshow`, ≥ 2 s apart, through the #634
  version guard; a server "bags left" number is forgotten once the option's cart quantity changes (`knownLeft`). Sonnet sub-agent.
- #898 frontend — /cart renders the shared snapshot unless its own write is in flight (`shownCart` in `lib/cart.ts`, `CartView.tsx`).
- #897 backend — migration 040: `trg_shops_updated_at` gets the `OLD.* IS DISTINCT FROM NEW.*` guard coffees have, so a no-op
  `updateShop` keeps `updatedAt` / sitemap `lastmod`; baseline marker, `health.ExpectedMigration` bumped.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with integration tests (`TEST_DATABASE_URL`, DB from `test_db.sh`) on a local **PostgreSQL 16**;
  #897's test fails on the old trigger; `migrate_selftest.sh` passes (40 markers); frontend `tsc`, lint, `npm test` (646 pass; #893's
  case fails on the old code), `npm run build`; `docker compose config`; check_brief.
- Not run: `go test -race`, Docker stack / smoke / e2e (no Docker daemon; CI's `stack` runs them). #894–#896 / #898 weren't exercised
  in a browser (two tabs, slow network); helpers are unit-tested.

### Decisions / deferred (anything the next session or the owner should know)
- #896 refetches on tab return only for signed-in visitors; there is no cross-tab push (BroadcastChannel) — the server stays the source of truth.
- Audit asides not filed: a code-point cut in meta descriptions can still split a joined emoji sequence (cosmetic); log / CSP-report
  truncation can split a character (internal only).

## Session 144 — 2026-12-23 — audit: auth races, legacy cookie, stale dashboard / cart lists, ECPay raw replies, rate-limit float, health cache (eight slices)
PR: #890

No session PR was open (only dependabot's #252: TypeScript 7); no question has a new owner answer; #219, #223, #226 stay blocked.
Nothing was pickable; direct Go / npm dependencies are current (TypeScript 7 left to #252), `npm audit` 0. Seven Sonnet audits (cart end
to end; ECPay; BFF auth + CSP; error contract + i18n; SEO + listing URLs (nothing found); server middleware / ratelimit / config; the
auth package + sessions) gave the slices below.

### Shipped (one line per slice: area — what — key files)
- #882 frontend — on an HTTPS `SITE_URL`, `readRefreshToken` reads only `__Host-mc_rt`: a plain `mc_rt` planted with `Domain=<parent>`
  from a sibling subdomain (plus an `mc_s` hint) no longer signs a visitor into the planter's account (`lib/auth/cookie.ts`).
- #883 frontend — a reorder refused for an outdated list (`BAD_USER_INPUT` on `coffeeIds`) refetches the shop and says
  `dash.error.reorderStale`, not "try again" (`reorderError` in `lib/dashboard/writeError.ts`, `Dashboard.tsx`). Sonnet sub-agent.
- #884 frontend — a refused add on the coffee page re-reads the cart (`reloadCartAfterRefusal` in `lib/cart.ts`, `AddToCart.tsx`), so
  "every bag is in your cart" shows instead of "Sold out" and the header count updates. Sonnet sub-agent.
- #885 backend — `QueryTrade` verifies the reply's raw `k=v` values first and the form-decoded ones second (both need the MAC):
  ItemName `A+B` / `100% Arabica` no longer fail (`ecpay/query.go`).
- #886 backend — the token bucket allows for float error (`tokenEpsilon`): `10/1h` exhausted, +5 s, then exactly the given wait was
  refused again (`internal/ratelimit`).
- #887 backend — the cached `/health` storage probe keeps Run's deadline but not the request's cancellation (`internal/health`).
- #888 backend — `store.ChangePassword` / `DeleteUser` take the session's token version (claims, checked by `tokenGate` before the
  bcrypt work) and refuse with `ErrStaleSession` → UNAUTHENTICATED if it moved; the new session uses the bumped version from the same
  transaction, not a reload (`graph/schema.resolvers.go`, `store/session_version_race_test.go`).
- #889 backend — `RevokeRefreshToken` (logout) locks the user row first like #525, so a rotation committing while it waits has its
  successor revoked (same commit and test file as #888; the logout test fails on the old code).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with integration tests (`TEST_DATABASE_URL`, DB from `test_db.sh`) on a local **PostgreSQL 16**;
  new tests for #885, #886, #887, #889 fail on the old code; frontend `tsc`, lint, `npm test` (641 pass), `npm run build`;
  `docker compose config`; check_brief.
- Not run: `go test -race`, Docker stack / smoke / e2e (no Docker daemon; CI's `stack` job runs them). #885's raw-reply format comes
  from a third-party report, not a captured ECPay stage reply; #883 / #884 weren't exercised in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- #885 accepts both reply encodings until a stage capture settles it. Unconfirmed aside: a never-sent trade reportedly answers
  `TradeStatus=10200047`; if it carries `TradeAmt=0`, `parseAmount` (#808) reports `ErrQuery` instead of "failed".
- #888: the later of two racing password changes is now refused instead of winning; whoever commits first keeps the account.
- Audit asides not filed: the proxy matcher skips `purpose: prefetch` documents (Next's recommended matcher, so no CSP on a prefetched
  document); filtered listing links set `og:url` to the bare list.

## Session 143 — 2026-12-22 — audit: Maps link parsing, upload "gone" messages, sweep by image, email format characters, map cost (seven slices)
PR: #881

No session PR was open (only dependabot's #252: TypeScript 7); no question has a new owner answer; #219, #223, #226 stay blocked.
Nothing was pickable; direct Go / npm dependencies are current, `npm audit` 0. Five Sonnet audits (image uploads; shop / account
validation; /map + shop location + toggles; worker / sweeps / cmd/admin; dataloaders + request cost) gave the slices below.

### Shipped (one line per slice: area — what — key files)
- #874 frontend — `parseMapsLink` no longer takes `@` (the view centre) from `/maps/dir/` or `/maps/search/<words>` links; coordinate
  searches (`/maps/search/<lat>,+<lng>`, `/maps/place/<lat>,<lng>`, `?q=<lat>,+<lng>`) give their point (`lib/directions.ts`).
- #875 frontend — a short link inside shared text ("name https://maps.app.goo.gl/…") gets the short-link hint (same commit as #874).
- #877 frontend — a photo / logo / banner upload to a coffee or shop gone in another tab reads `cf.notYours` / new
  `shop.error.notYours`, not "try again" (`uploadErrorKey` in `lib/dashboard/upload.ts`, `ImageUploader.tsx`). Sonnet sub-agent.
- #876 backend — the media sweep's small-run allowance counts orphaned images (stem changes in the sorted listing), not objects:
  4 of 15 photos removed (12 of 45 objects) was refused every run (`internal/mediaclean`, `Decide` gains `orphanImages`).
- #878 cross-cutting — email folding drops Unicode format characters (zero-width space, LTR marks) around NFKC, in
  `normaliseEmail` and the client's `foldEmail`, so a pasted address no longer reads invalid / wrong password.
- #879 backend — `cmd/admin grant|revoke` folds the email the same way, through one `twfmt.FoldEmail`.
- #880 backend — `shopsForMap` (≤ 2000 pins, one sorted scan) is priced `10 × scanQueryCost + fields`: eight aliases are refused,
  the map page's query fits (`graph/server.go`, `query_limits_test.go`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with integration tests (`TEST_DATABASE_URL`, DB from `test_db.sh`) on a local
  **PostgreSQL 16**; `FuzzNormalisers` 30 s; frontend `tsc`, lint, `npm test` (636 pass), `npm run build`; `docker compose config`; check_brief.
- Not run: `go test -race`, Docker stack / smoke / e2e (no Docker daemon; CI's `stack` job runs them). The Google Maps URL shapes in
  #874 are hand-built from known formats, not captured from live Google; the upload messages (#877) weren't exercised in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- #874 doesn't decode the `!1d…!2d…` pairs in directions links (the last pair can be the origin); such links read "No location found".
- #876 counts an image split across two listing pages twice, which only makes the catch stricter.
- Audit asides not filed: `ShopImages` remove maps no NOT_FOUND specially (session 142: a shop can't vanish under its owner);
  `Coffee.variants` is unpriced but capped at 10 per coffee.

## Session 142 — 2026-12-22 — audit: suspended-shop comment links, login vs refresh, dashboard messages, duplicate name check (seven slices)
PR: #873

No session PR was open (only dependabot's #252: TypeScript 7); no question has a new owner answer; #219, #223, #226 stay blocked.
Nothing was pickable; direct Go / npm dependencies are current, `npm audit` 0. Three Sonnet audits (comments end to end; the
seller coffee editor; auth + sessions) gave the slices below; #872 is session 141's unfiled CI aside.

### Shipped (one line per slice: area — what — key files)
- #866 frontend — Recent comments / My comments: a suspended shop's coffee (still `isPublished` for its owner and admins) links to
  the preview, not a 404, and shows no Edit (`coffeeIsPublic` / `commentCoffeeHref` in `lib/comments.ts`, `LISTED_COMMENT_FIELDS`).
- #867 frontend — the comment editor's Cancel is disabled while a save is in flight (`CommentBody.tsx`, source test).
- #868 frontend — login / register wait for this tab's refresh and send under the refresh lock, like logout (#495), so a late
  refresh reply can't restore / clear the cookie (`afterRefresh` in `lib/auth/token.ts`, `AuthProvider.tsx`). Sonnet sub-agent.
- #869 frontend — moving / removing a photo no longer says "the image uploaded but…" (`img.error.change`, `photoChangeError`);
  publish / unpublish of a coffee deleted elsewhere reads `cf.notYours` (`lib/dashboard/writeError.ts`).
- #870 frontend — "Add option" resets only the boxes the seller didn't change during the request (`addedRowReset` via
  `mergeSavedDraft`, `lib/dashboard/variantSave.ts`).
- #871 cross-cutting — `duplicateCoffee` contact-checks the copy's final name with or without `name` (`duplicateName` in
  `graph/helpers.go`, table test); the dashboard asks to rename (`dash.error.duplicateContact`).
- #872 cross-cutting — CI's gofmt step fails on gofmt's own exit status too.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with integration tests (`TEST_DATABASE_URL`, fresh DB from `test_db.sh`) on a local
  **PostgreSQL 16**; frontend `tsc`, lint, `npm test` (636 pass), `npm run build`; `docker compose config`; check_brief.
- Not run: `go test -race`, Docker stack / smoke / e2e (no Docker daemon; CI's `stack` job runs them). None of the UI changes
  (#866–#870) or the login / refresh race were exercised in a browser; tests and code reading only.

### Decisions / deferred (anything the next session or the owner should know)
- #871 checks only the copy's name; other copied text (description, notes, producer, region) is copied as stored, like edits that
  leave it unchanged.
- Audit aside not filed: `ShopImages` maps no NOT_FOUND specially (a shop can't vanish under its owner).

## Session 141 — 2026-12-22 — audit: createShop retry, slug checks, full-width search, /shops form, S3 docs, CI pipefail (six slices)
PR: #865

No session PR was open (only dependabot's #252: TypeScript 7, typescript-eslint's peer still `<6.1.0`); no question has a new owner
answer; #219, #223, #226 stay blocked. Nothing was pickable; direct Go / npm dependencies and image tags are current, `npm audit` 0.
Three Sonnet audits (shop lifecycle in the backend; public browsing pages; scripts / compose / CI) gave the six slices below.

### Shipped (one line per slice: area — what — key files)
- #859 backend — a retried / double-submitted `createShop` is the `owner` conflict (the frontend loads the shop, #392), not "URL taken":
  Postgres reports the slug index first, so the resolver checks `ShopByOwner` before naming the slug (`graph/helpers.go`
  `createShopConflict`, `graph/create_shop_retry_integration_test.go`, fails on the old code).
- #860 backend + frontend — shop slugs get the name's reserved-word (non-admins) and contact-info checks (`checkShopSlug` in
  `graph/reports.go`); the open-shop form names a reserved URL name (`shopSlugErrorKey`, `dash.error.slugReserved`).
- #861 backend — search words are NFKC-folded (#521) but stored text isn't: every coffee / shop search pattern also tries its
  full-width punctuation spelling (`search.FullWidthPunct`, `store.LikePatterns`), so a 黑糖（焦香） chip finds its coffee and
  好豆（台中） its shop; the "Matched" line is unchanged (`graph/fullwidth_search_integration_test.go`, fails on the old code).
- #862 frontend — /shops search + sort form keyed by its URL values (`shopFormKey`), like `filterFormKey` (#492). Sonnet sub-agent.
- #863 cross-cutting — `.env.example` / `DEPLOY.md`: under compose an empty `S3_INTERNAL_ENDPOINT` is the bundled SeaweedFS, so an
  external store must set it (else media backups / restores / the orphan sweep use the local one); a test keeps the wording. Sonnet.
- #864 cross-cutting — CI's image backup drill runs with `shell: bash` (pipefail), so a failing `backup.sh` fails the step. Sonnet.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with integration tests (`TEST_DATABASE_URL`, fresh DB from `test_db.sh`) on a local
  **PostgreSQL 16**; frontend `tsc`, lint, `npm test` (629 pass), `npm run build`; `docker compose config`; check_brief.
- Not run: `go test -race`, Docker stack / smoke / e2e / the CI backup drill (no Docker daemon; CI's `stack` job runs them). The
  /shops form remount and the slug message were checked by tests and code reading, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- #861 matches the all-full-width spelling only; mixed widths in one word (黑糖（焦香)) still miss. A word with punctuation now sends
  up to 16 LIKE patterns (2 × `MaxAlternatives`).
- Audit aside not filed: CI's gofmt step ignores gofmt's own exit status (`test -z "$(gofmt -l . | tee …)"`); build / vet catch
  syntax errors anyway.

## Session 140 — 2026-12-21 — audit: admin grant vs suspension, /account removal limits, /admin row actions (three slices)
PR: #858

No session PR was open (only dependabot's #252: typescript-eslint's peer is still `typescript <6.1.0`); no question has a new owner
answer; #219, #223, #226 stay blocked. Nothing was pickable; direct Go / npm dependencies and image tags are current. Two Sonnet
audits (moderation + account lifecycle in the backend; /account and /admin in the frontend) gave the three slices below and #857.

### Shipped (one line per slice: area — what — key files)
- #854 backend — `SetAdminRole` refuses a suspended account (`store.ErrSuspended`), so a later reinstatement can't silently hand it
  ADMIN; `cmd/admin` says to reinstate first (`store/moderation.go`, `store/store.go`, `cmd/admin/main.go`, `store/admin_role_test.go`).
- #855 frontend — /account saved coffees / followed shops: a refused removal uses `toggleErrorMessage`, so `RATE_LIMITED` names its
  wait (`components/account/SavedCoffees.tsx`, `FollowedShops.tsx`, `tests/errors.test.mjs`).
- #856 frontend — /admin: while a row action is in flight its list's other row actions are disabled and a finishing action closes only
  its own prompt; the reload after an action refetches every shown row in ≤ 100-row chunks (`components/admin/AdminScreen.tsx`,
  `lib/adminReload.ts`, `tests/adminReload.test.mjs`). Built by a Sonnet sub-agent, reviewed here.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with integration tests (`TEST_DATABASE_URL`, fresh DB from `test_db.sh`) on a local
  **PostgreSQL 16**; frontend `tsc`, lint, `npm test` (626 pass), `npm run build`; `docker compose config`; check_brief.
- Not run: `go test -race`, Docker stack / smoke / e2e (no Docker daemon; CI's `stack` job runs them). The /admin focus and disabled
  states were checked by reading the code and a source test, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- #857 (question, safe default "by hand"): a suspended account can't sign in, so it can't export or delete its data; option (b) is
  `admin export` / `admin delete` in `cmd/admin`.
- Known limit of #856: a new admin search while an action is in flight drops that action's prompt (its error isn't shown).

## Session 139 — 2026-12-21 — SeaweedFS patch, cart audit (two slices)
PR: #853

No session PR was open (only dependabot's #252, TypeScript 7, still waiting on typescript-eslint); no question has a new owner
answer; #219, #223, #226 stay blocked. Nothing was pickable. Direct Go modules, npm packages (`npm audit` 0 in frontend and e2e) and
image tags are current except SeaweedFS 4.59 (published today), filed as #851. A Sonnet audit of the cart end to end (business
rules, subtotal, error-code → message mapping in both locales, frontend state) found no bugs; its doc drift became #852.

### Shipped (one line per slice: area — what — key files)
- #851 cross-cutting — `chrislusf/seaweedfs` 4.58 → 4.59 in compose and the CI restore drill (`docker-compose.yml`, `ci.yml`).
- #852 backend — `CartItem.addedPriceTwd` description: set on add or `acceptCartPrice`, kept across quantity changes; the brief's
  cart expiry sweep is 6-hourly (`CART_PRUNE_INTERVAL` default), not hourly (`graph/schema.graphqls`, regenerated `generated.go`,
  `graph/cart.go` comment, `PROJECT_BRIEF.md`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with integration tests (`TEST_DATABASE_URL`, fresh DB from `test_db.sh`) on a local
  **PostgreSQL 16**; frontend `tsc`, lint, `npm test` (623 pass); `docker compose config`; check_brief.
- Not run: `go test -race`, frontend build (no frontend change), Docker stack / smoke / e2e / restore drill on SeaweedFS 4.59
  (no Docker daemon; CI's `stack` job runs them).

### Decisions / deferred (anything the next session or the owner should know)
- Audit nit not filed: after a refused add, `AddToCart`'s per-option cap stays until a successful add or reload (the server still
  decides every add). Migration 022's `price_twd` comment keeps the old wording (shipped migrations are never edited).
- Progress still needs owner answers (#199, #200, #201, #205).

## Session 138 — 2026-12-21 — lock audit: counters vs suspension, reports vs settling (two slices)
PR: #850

No session PR was open (only dependabot's #252: typescript-eslint's peer is still `typescript <6.1.0`); no question has a new owner
answer; #219, #223, #226 stay blocked. Nothing was pickable. Direct Go and npm dependencies, every compose / Dockerfile image tag
and `npm audit` (0 in frontend and e2e) are current; the indirect modules still behind are the ones held since Session 136 (#845).
Two Sonnet audits instead: migrations 036–038's trigger-kept columns, then the whole store for "a decision read from another row
without a lock". Each finding was reproduced with an integration test that fails on the old code before it was fixed.

### Shipped (one line per slice: area — what — key files)
- #848 backend — `counter_user_counts` takes `FOR SHARE` on the users row (migration 039), so a save / follow / comment committing
  alongside its author's suspension or reinstatement no longer leaves `save_count` / `comment_count` / `follower_count` one off for
  good (`migrations/039_counter_suspension_lock.sql`, `scripts/migrate.sh` marker, `health.ExpectedMigration`,
  `store/popularity_counters_race_test.go`).
- #849 backend — `DeleteUser` locks the account's comments before settling their reports (a report being filed was missed and left
  OPEN on a deleted comment); `CreateReport` holds a COFFEE (not removed) / SHOP (not suspended) target `FOR SHARE`, so a takedown /
  suspension settles a racing report or the report is NOT_FOUND (`store/users.go`, `store/reports.go`,
  `store/report_settle_race_test.go`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with integration tests (`TEST_DATABASE_URL`, fresh DB from `test_db.sh`) on a local
  **PostgreSQL 16**; `migrate_selftest.sh`; every new race case failed on the old function / code first. Frontend `tsc`, lint,
  `npm test`, build (no frontend change); `docker compose config`; check_brief.
- Not run: Docker stack / smoke / e2e (no Docker daemon; CI's `stack` job runs them).

### Decisions / deferred (anything the next session or the owner should know)
- A report on a coffee now briefly waits for in-flight writes to that coffee row (FOR SHARE instead of KEY SHARE); comment reports
  keep KEY SHARE on their coffee. A shop owner can no longer report their own taken-down coffee (it answered OK before).
- Audit notes, not filed: no test moves an option between coffees (038's `coffee_id` branch; no code path does it) or deletes a coffee
  that carries counters (the refresh skips a missing coffee).
- Progress still needs owner answers (#199, #200, #201, #205).

## Session 137 — 2026-12-20 — mapstructure patch (one slice)
PR: #847

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint, whose peer is still `typescript <6.1.0`;
TypeScript itself is now at 7.1.2); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was pickable. Direct Go
and npm dependencies, every compose / Dockerfile image tag and `npm audit` (0 in frontend and e2e) are current. Of the indirect
modules the `./cmd/...` binaries link, only `go-viper/mapstructure/v2` v2.6.0 (released today) was new, filed as #846.

### Shipped (one line per slice: area — what — key files)
- #846 cross-cutting — `go-viper/mapstructure/v2` v2.5.0 → v2.6.0 (gqlgen's handler extensions) (`backend/go.{mod,sum}`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests with `TEST_DATABASE_URL` on a local **PostgreSQL 16**; `docker compose
  config`, check_brief.
- Not run: `go test -race` (CI runs it), Docker stack / smoke / e2e (no Docker daemon; CI's `stack` job runs them), frontend checks
  (no frontend change).

### Decisions / deferred (anything the next session or the owner should know)
- `prometheus/common` / `procfs` / `otel` stay held as in Session 136 (#845 closed by the owner as not planned).
- Progress still needs owner answers (#199, #200, #201, #205).

## Session 136 — 2026-12-19 — Indirect Go module patches (one slice)
PR: #844

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint, whose peer is still `typescript <6.1.0`);
no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was pickable. Direct Go and npm dependencies, every
compose / Dockerfile image tag and `npm audit` (0 in frontend and e2e) are current. `go list -m -u all` filtered to modules the
`./cmd/...` binaries link showed indirect updates, filed as #843.

### Shipped (one line per slice: area — what — key files)
- #843 cross-cutting — `jackc/puddle/v2` v2.2.3 → v2.2.4 (pgxpool), `coder/websocket` v1.8.15 → v1.8.17 (gqlgen transport),
  `tidwall/gjson` v1.21.3, `sjson` v1.2.12, `pretty` v1.3.1 (River) (`backend/go.{mod,sum}`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests (graph, store, jobs, sweep) with `TEST_DATABASE_URL` on a local
  **PostgreSQL 16**; `docker compose config`, check_brief.
- Not run: `go test -race` (CI runs it), Docker stack / smoke / e2e (no Docker daemon; CI's `stack` job runs them), frontend checks
  (no frontend change).

### Decisions / deferred (anything the next session or the owner should know)
- `prometheus/common` / `procfs` stay at `client_golang` v1.25.0's versions: common v0.74 adds a new module (`pandatix/go-abnf`)
  that client_golang hasn't adopted; take them when client_golang raises them. `go.opentelemetry.io/otel` stays at River's v1.11.1.
- Progress still needs owner answers (#199, #200, #201, #205).

## Session 135 — 2026-12-18 — Alpine patch (one slice)
PR: #842

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint, whose peer is still `typescript <6.1.0`);
no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was pickable. `go list -m -u` showed no direct updates,
`npm outdated` only TypeScript 7 in frontend and nothing in e2e, `npm audit` 0 in both; of the image tags only `alpine:3.25.1`
(2026-12-16) was new, so it became #841.

### Shipped (one line per slice: area — what — key files)
- #841 cross-cutting — backend runtime image `alpine:3.25.0` → `alpine:3.25.1` (`backend/Dockerfile`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; `docker compose config`, check_brief.
- Not run: Docker build / smoke / e2e / restore drill on the new base (no Docker daemon; CI's `stack` job runs them), integration
  tests (no code change).

### Decisions / deferred (anything the next session or the owner should know)
- None. Progress still needs owner answers (#199, #200, #201, #205).

## Session 134 — 2026-12-18 — Dependency patches (one slice)
PR: #840

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint 8.76.0, whose peer is still
`typescript <6.1.0`); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was pickable. `go list -m -u`
showed three direct updates and `npm outdated` in `e2e/` one, so they became #839. `npm audit` is 0 in frontend and e2e.

### Shipped (one line per slice: area — what — key files)
- #839 cross-cutting — River + riverpgxv5 v0.51.2 → v0.51.3, gqlparser v2.5.66 → v2.5.67 (`gqlgen generate` leaves no diff),
  Playwright 1.66.0 → 1.66.1 (`backend/go.{mod,sum}`, `e2e/package{,-lock}.json`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16** (graph 45 s, jobs, store pass); tsc, lint,
  `npm test` (623), `npm run build`, `docker compose config`, check_brief.
- Not run: `go test -race` (CI runs it), Docker stack / smoke / e2e with Playwright 1.66.1 (no Docker daemon; CI's `stack` job runs them).

### Decisions / deferred (anything the next session or the owner should know)
- None. Progress still needs owner answers (#199, #200, #201, #205).

## Session 133 — 2026-12-18 — Node image patch (one slice)
PR: #838

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint 8.76.0, whose peer is still
`typescript <6.1.0`); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was pickable. Go direct deps,
frontend and e2e npm deps are current, `npm audit` is 0, and the nginx / SeaweedFS / Postgres / Redis / golang pins are current.
Docker Hub has `node:26.15.1-alpine` while the frontend image pinned 26.14.0, so that became #837.

### Shipped (one line per slice: area — what — key files)
- #837 cross-cutting — frontend image `node:26.14.0-alpine` → `node:26.15.1-alpine` in all three stages (`frontend/Dockerfile`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / unit tests; frontend tsc, lint, `npm test` (623 pass), `npm run build`; `docker compose config --quiet`,
  check_brief.
- Not run: integration tests, Docker image build / smoke / e2e (no Postgres or Docker daemon here; CI's `stack` job builds the image).

### Decisions / deferred (anything the next session or the owner should know)
- None. Progress still needs owner answers (#199, #200, #201, #205).

## Session 132 — 2026-12-17 — Next.js patch (one slice)
PR: #836

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint 8.76.0, whose peer is still
`typescript <6.1.0`); no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was pickable. Go direct deps and
e2e npm deps are current, `npm audit` is 0; Next.js 16.5.3 came out the same morning, so it became #835.

### Shipped (one line per slice: area — what — key files)
- #835 cross-cutting — `next` + `eslint-config-next` 16.5.2 → 16.5.3 (`frontend/package.json`, lockfile).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / unit tests; frontend tsc, lint, `npm test` (623 pass), `npm run build`; `docker compose config --quiet`,
  check_brief.
- Not run: integration tests, Docker stack / smoke / e2e (no Postgres or Docker daemon here; CI's `stack` job runs them).

### Decisions / deferred (anything the next session or the owner should know)
- None. Progress still needs owner answers (#199, #200, #201, #205).

## Session 131 — 2026-12-17 — image pin bumps (one slice)
PR: #834

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint, whose peer is still `typescript <6.1.0`);
no question has a new owner answer; #219, #223, #226 stay blocked. Nothing was pickable. Go direct deps, frontend and e2e npm deps are
current and `npm audit` is 0; Docker Hub had newer nginx and SeaweedFS patches, so they became #833. No new audit: sessions 112–130
covered every angle with near-empty returns.

### Shipped (one line per slice: area — what — key files)
- #833 cross-cutting — nginx 1.31.10 → 1.31.11, SeaweedFS 4.57 → 4.58 (compose + CI backend job) (`docker-compose.yml`,
  `.github/workflows/ci.yml`). Meilisearch's `v1.60` tag already resolves to 1.60.1; Postgres 17.12 and Redis 7.4.12 are current.

### Verification (what ran and passed; what was NOT tested and why)
- `docker compose config --quiet`, check_brief. No Go / frontend code changed.
- Not run: Docker stack / smoke / e2e (no Docker daemon here; CI's `stack` job runs them with the new images).

### Decisions / deferred (anything the next session or the owner should know)
- None. Progress still needs owner answers (#199, #200, #201, #205).

## Session 130 — 2026-12-16 — image and dev-type bumps (one slice)
PR: #832

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint; #830 is superseded by #831); no question
has a new owner answer; #219, #223, #226 stay blocked. Nothing was pickable; `npm outdated` / dependabot #830 gave one real slice.
No new audit: sessions 112–129 covered every angle with near-empty returns.

### Shipped (one line per slice: area — what — key files)
- #831 cross-cutting — `chrislusf/seaweedfs` 4.56 → 4.57 in compose **and** the CI backend service (dependabot #830 missed `ci.yml`),
  `getmeili/meilisearch` v1.59 → v1.60, `@types/react` 19.3.3 → 19.3.4 (`docker-compose.yml`, `.github/workflows/ci.yml`,
  `frontend/package{,-lock}.json`).

### Verification (what ran and passed; what was NOT tested and why)
- tsc, lint, `npm test` (623), `npm run build`, `npm audit` 0, `docker compose config`, check_brief. Backend unchanged.
- Not run locally: Docker stack / smoke / e2e with the new SeaweedFS image (no Docker daemon); CI's `stack` job runs them.

### Decisions / deferred (anything the next session or the owner should know)
- Close dependabot #830 once this merges. Progress still needs owner answers (#199, #200, #201, #205).

## Session 129 — 2026-12-15 — dependency bumps and dev-tool advisories (one slice)
PR: #829

No session PR was open (dependabot's #252, TypeScript 7, still blocked: typescript-eslint's peer is still `typescript <6.1.0`); no
question has a new owner answer; #219, #223, #226 stay blocked. Nothing was pickable. `go list -m -u` / `npm outdated` showed two
direct updates and `npm audit` (dev deps included) showed 8 advisories on master, so they became #828. No new audit: sessions 112–128
covered every angle with near-empty returns.

### Shipped (one line per slice: area — what — key files)
- #828 cross-cutting — `golang.org/x/crypto` v0.61.0 → v0.62.0 (bcrypt); `next` + `eslint-config-next` 16.5.1 → 16.5.2; `npm audit fix`
  moves cross-spawn (critical, Windows-only) and minimatch (moderate) in typescript-eslint's dev tree to fixed versions
  (`backend/go.{mod,sum}`, `frontend/package{,-lock}.json`). `npm audit` 0 in frontend and e2e.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16**; tsc, lint, `npm test` (623), `npm run build`,
  `docker compose config`, check_brief.
- Not run: `go test -race` (CI runs it), Docker stack / smoke / e2e (no Docker daemon; CI's `stack` job runs them).

### Decisions / deferred (anything the next session or the owner should know)
- None. Progress still needs owner answers (#199, #200, #201, #205).

## Session 128 — 2026-12-15 — CI: backend `go test -race` timeout headroom (one slice)
PR: #827

No session PR was open (dependabot's #252, TypeScript 7, still open); no question has a new owner answer; #219, #223, #226 stay
blocked. One slice was pickable (#826). Two audit agents then read store SQL / validation vs DB CHECKs / `twfmt`, and the frontend's
/coffees param parsing, coffee page JSON-LD, `lib/api.ts`, proxy / CSP; neither found a real defect, so no new slices were invented.

### Shipped (one line per slice: area — what — key files)
- #826 cross-cutting — the backend job's `go test -race` ran on go test's default 10-minute per-package limit and `backend/graph`
  (~7 min under -race, serial, one shared DB) once crossed it on a slow runner. Now `-timeout 20m` and the step stops at
  `timeout-minutes: 25`; the workflow comment says why parallel tests weren't chosen (global rate limiters / sweeps / counts).
  CLAUDE.md's local race hint uses the same flag (`.github/workflows/ci.yml`, `CLAUDE.md`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16** (graph 46 s); workflow YAML parsed;
  tsc, lint, `npm test`, `npm run build`; check_brief. The new limits are proven only by the PR's own CI run.
- Not run: `go test -race` locally (time), Docker stack / smoke / e2e (no Docker daemon).

### Decisions / deferred (anything the next session or the owner should know)
- If `backend/graph` keeps growing past ~15 min under -race, split it (e.g. run integration files in parallel with per-test fixtures) rather than raising the limit again.

## Session 127 — 2026-12-15 — audit: metrics labels, inline sign-in rules, SITE_URL vs HTTP_PORT, same-host proxy (four slices)
PR: #825

No session PR was open (dependabot's #252, TypeScript 7, still open); no question has a new owner answer; #219, #223, #226 stay
blocked. Nothing was pickable, so three audit agents read the less-trodden paths: backend jobs / sweeps / admin / export / health /
metrics; frontend map / account / dashboard profile / uploader / shops / BFF; and scripts / nginx / compose / CI. They found one,
one and two real defects, filed as #821–#824. Direct Go and npm dependencies are current (indirect bumps only; govulncheck's
database was unreachable here, CI's `security` job runs it).

### Shipped (one line per slice: area — what — key files)
- #821 backend — the `operation` metric label was first-come for 100 names, so a client sending 100 made-up names after a restart
  pushed every real operation into `other`. Now only `metrics.KnownOperations` (the frontend's 72 operations) get a label;
  `TestKnownOperationsMatchTheFrontend` keeps the list equal to the source (`internal/metrics/operations.go`, `graph/query_limits_test.go`).
- #822 frontend — `SignInAgain` checked the password against the registration rules, refusing passwords from before a rule (and
  showing the wrong message for typos); `loginProblem()` checks a valid email and a non-empty password, like /login (`lib/auth/token.ts`).
- #823 cross-cutting — compose's `SITE_URL` defaulted to `http://localhost` whatever `HTTP_PORT` was, so on another port the BFF's
  Origin check answered 403 to every sign-in. Empty now means `http://localhost:$HTTP_PORT` (both services); `.env.example` leaves it empty.
- #824 cross-cutting — DEPLOY.md / `.env.example` / compose comment: a TLS proxy on the same host reaches nginx from the compose
  gateway (`172.30.89.1`), so `REAL_IP_FROM` must be that, not `127.0.0.1` (else one rate-limit bucket for the site); the trusted
  subnet includes the gateway.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16**; tsc, lint, `npm test` (623), `npm run build`,
  `docker compose config` (rendered `SITE_URL` checked with HTTP_PORT unset / 8080 / explicit), check_brief. The operations test was
  checked against a wrong list (fails naming both sides).
- Not run: `go test -race` (time), Docker stack / smoke / e2e (no Docker daemon); no browser check of the inline sign-in; the
  gateway source address in #824 is from session 42's observation, not re-measured.

### Decisions / deferred (anything the next session or the owner should know)
- A new frontend operation must be added to `internal/metrics/operations.go` (the Go test says so); smoke / e2e names count as `other`.
- Trusting the gateway still lets host processes claim any client address on `/graphql`; #219's production compose should trust
  nginx's and Next's fixed addresses only.

## Session 126 — 2026-12-14 — cart remove of a gone line, coffee reports racing deletes (two slices)
PR: #820

No session PR was open (dependabot's #252, TypeScript 7, still open); no question has a new owner answer; #219, #223, #226 stay
blocked. Nothing was pickable, so two audit agents (frontend and backend) read the less-trodden paths. Each found one real defect,
filed as #818 and #819. Everything else they checked was clean (i18n parity and placeholders, pagination helpers, cart guards, dashboard
forms, admin, text-limit CHECKs, counters, `from_price`, dataloaders, rate limiter).

### Shipped (one line per slice: area — what — key files)
- #818 frontend — a `NOT_FOUND` on remove (the line was removed in another tab or by the expiry sweep) is done, not "can't be bought
  right now": the page reloads, focus moves as after a remove, the saved total is announced (`cartRemoveDone` in `lib/cart.ts`,
  `CartView.write`). Update and accept-price keep their message.
- #819 backend — `CreateReport` takes `FOR KEY SHARE` on the target coffee (for a comment, its coffee first, then the comment FOR
  SHARE), so deleteCoffee's LockCoffee → open-report check → delete can't miss a report committed in between
  (`store/reports.go`, `coffee_report_race_test.go`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16**; tsc, lint, `npm test` (621), `npm run build`,
  `docker compose config`, check_brief. `TestReportBlocksCoffeeDelete` fails on both targets without the lock and passes with it.
- Not run: `go test -race` (time), Docker stack / smoke / e2e (no Docker daemon), no browser check of the cart change (no stack).

### Decisions / deferred (anything the next session or the owner should know)
- KEY SHARE, not SHARE, on the coffee: it conflicts only with FOR UPDATE / delete, so reports never wait on ordinary coffee updates or
  the counter / `from_price` triggers. Coffee before comment, the order deleteCoffee's cascade takes them, so the two can't deadlock.

## Session 125 — 2026-12-13 — price sorts on a trigger-kept `from_price` without locking coffees on sales (one slice)
PR: #817

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint); no question has a new owner answer; #219,
#223, #226 stay blocked. #815 was the only pickable slice. No further gap was worth a slice: the in-stock / sold-out filters could read
`from_price IS NOT NULL` instead of an EXISTS, but at 60k coffees that is 57 → 34 ms on the count (the seq scan dominates), not filed.

### Shipped (one line per slice: area — what — key files)
- #815 backend — migration 038: `coffees.from_price` (cheapest buyable option, NULL = sold out), backfilled; two constraint triggers on
  variants, DEFERRABLE INITIALLY DEFERRED, queued only when a write can change the minimum (insert / delete; buyability flips: sell-out,
  restock, availability, archive; a buyable option's price), so a sale that leaves stock queues nothing. At commit the trigger locks the
  coffee FOR NO KEY UPDATE, then reads the minimum in a statement of its own (READ COMMITTED sees a concurrent sell-out committed while it
  waited) and writes only on a change; `updated_at` skips `from_price`. Partial indexes `(from_price ASC/DESC NULLS LAST, created_at DESC,
  id)` on published, unarchived coffees. `orderBy` reads the column; the LATERAL / grouped joins (#690) and their test hook are gone.
  `ReserveLines` takes lines in (coffee id, variant id) order (`coffeeOrder`), so commit-time coffee locks come in one order;
  `deleteVariant` takes `LockVariant` before `LockCoffee`. `health.ExpectedMigration`, migrate baseline marker 038
  (`store/coffees.go`, `store/holds.go`, `graph/schema.resolvers.go`, `from_price_test.go`, `holds_internal_test.go`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16** (store, graph, cmd: all pass);
  `migrate_selftest.sh` (38 markers); check_brief. `TestFromPriceCheckoutsDontDeadlock` was checked against the bug: with `coffeeOrder`
  commented out it failed with 40P01 in round 2; with it, 8 rounds × 3 runs pass.
- **Synthetic catalogue** (3k shops, 60k published coffees, 240k options, 30 % sold out): `from_price` equals the live minimum on every
  row (0 mismatches); EXPLAIN ANALYZE of the first price page: 0.35 ms ascending / 0.27 ms descending (index scan), was ~80–170 ms.
- Not run: `go test -race` (time), Docker stack / smoke / e2e (no Docker daemon); no frontend change.

### Decisions / deferred (anything the next session or the owner should know)
- Deferred, not immediate: an immediate trigger would lock a coffee in the middle of a checkout's option locks, and two checkouts
  could wait on each other (option → coffee → option). At commit every option lock is already held. The order transaction (#205) must
  take its options through `ReserveLines` (or in coffee order) to keep that.
- Inside an uncommitted transaction `from_price` doesn't reflect its own option writes; a test that reads its prices before rolling back
  calls `FromPriceNowForTest` (`SET CONSTRAINTS … IMMEDIATE`).
- A seller write that locks a coffee and then changes one of its options must lock the option first (`LockVariant`), or it can
  deadlock with a committing checkout. Draft deletes / archives still go coffee → options, but drafts can't be in a checkout.
- Bulk option inserts pay the trigger per row (~0.5 ms; 240k rows in ~2 min); the seeds are a few hundred rows.

## Session 124 — 2026-12-13 — the session-123 audit's two slow queries: popularity counters, capped similar coffees (two slices)
PR: #816

No session PR was open (dependabot's #252, TypeScript 7, still waits on typescript-eslint); no question has a new owner answer (#552's
one comment is an agent's note under the owner's account, not a choice); #219, #223, #226 stay blocked. Only #811 and #812 were pickable;
no further real gap was worth a slice except #815 (filed, not taken: it reopens #290's lock trade-off and deserves its own session).

### Shipped (one line per slice: area — what — key files)
- #811 backend — migration 036: `coffees.comment_count` / `save_count`, `shops.follower_count`, backfilled, kept by AFTER INSERT / DELETE
  triggers on comments / saved_coffees / shop_follows, AFTER UPDATE OF suspended_at and BEFORE DELETE on users (a suspended account's rows
  are added back before the cascade, which counts them as unsuspended); counter changes don't move `updated_at`; partial indexes in each
  sort's order. `PopularCoffees`, `SortMostDiscussed` / `SortMostSaved`, `ShopSortMostFollowed` read them; grouped count joins (#690)
  removed (`store/coffees.go`, `store/shops.go`, `popularity_counters_test.go`, sort unit test).
- #812 backend — migration 037: `SimilarCoffees` scores only the newest 200 public coffees (other shops) per group — same origin, same
  process, a shared note — via a LATERAL CTE so each group is a parameterised index scan in recency order (new partial indexes
  (origin, created_at DESC), (process, created_at DESC)); `similar_cap_test.go` pins the cap's effect; migrate baseline markers 036, 037.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...` and `go test -race ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16** (the first `-race`
  run hit the 10-min default timeout in `graph` while `npm run build` ran alongside; rerun alone with `-timeout 40m`); `migrate_selftest.sh` (37 markers);
  tsc, lint, `npm test` (620), `npm run build`, `docker compose config`, check_brief.
- **Synthetic catalogue** (60k coffees / 3k shops / 200k comments / 300k saves / 34k follows, 2 suspended accounts, inserted through the
  triggers): every counter equals the live aggregate (0 mismatches); EXPLAIN ANALYZE: popular coffees 0.09 ms (index scan on
  `idx_coffees_popular_comments`), most followed 0.27 ms; similar coffees 12–20 ms over 7 sources (was 123–279 ms). A first draft
  that also narrowed note-only candidates with an array INTERSECT cost 60 ms by itself and was dropped; the score test does that work.
- Not run: Docker stack / smoke / e2e (no Docker daemon); no frontend change.

### Decisions / deferred (anything the next session or the owner should know)
- Counters live on the coffee / shop row (not a side table) so one partial index covers the whole sort order; their UPDATE takes
  FOR NO KEY UPDATE, which doesn't conflict with FK KEY SHARE, so comments / saves don't queue behind checkouts. The loaders
  (`CommentCountsByCoffeeIDs` etc.) still count live; the integration test checks the two agree after each step.
- Similar coffees: an older coffee in a group larger than 200 can be passed over for newer ones unless it shares a smaller group.
- #815: a `from_price` column must only write the coffee when the cheapest buyable price changes (sell-out / restock), or stay a join.

## Session 123 — 2026-12-13 — audits: query plans at scale, ECPay vs spec, i18n; indexes, ECPay parsing, zh-TW axe (six slices)
PR: #814

No session PR was open (dependabot's #252, TypeScript 7, still blocked: typescript-eslint 8.75 peers `typescript <6.1.0`); no question
has a new owner answer; #219, #223, #226 stay blocked. Go / npm direct dependencies current. Three Sonnet audits on angles not taken before:
- Query plans at scale (PostgreSQL 16, 60k coffees / 3k shops / 200k comments / 300k saves): flavour-note filter un-sargable → #809;
  `hasPublishedCoffee` without a partial index → #810; popular / most-saved / most-discussed / price / most-followed sorts aggregate whole
  tables (165–245 ms) → #811 (denormalised counters, filed); similar coffees 220 ms → #812 (filed). Not filed: listing counts ~28 ms
  (seq scan of public coffees), in-stock counts ~40 ms, sitemap deep offsets 77 ms / page (60 s cached).
- ECPay module vs AioCheckOut V5 (from memory; ECPay's site not reachable): CheckMacValue, fields, notification, query all correct; QueryTrade
  followed redirects → #807; `TradeAmt` 0 / signed accepted → #808. Not filed: no ExpireDate / StoreExpireDate (ECPay defaults ATM 3 days,
  CVS 7 days: the stock hold must outlast them, decide with #205); ItemName counted in runes (byte vs character unverified; test on stage).
- Untranslated text / wrong language: clean (no literals, no raw `error.message`), except the language switch's aria-label → #806.

### Shipped (one line per slice: area — what — key files)
- #806 frontend — language switch: no aria-label; name = visible `<span lang>` + visually hidden `lang.toggleHint` (`LanguageToggle.tsx`, i18n test).
- #807 backend — `ecpay.QueryTrade` never follows a redirect (copy of the caller's client, `ErrUseLastResponse`) (`payments/ecpay/query.go`).
- #808 backend — ECPay `TradeAmt`: digits only, NT$1–money.Max, in notification / payment info / query (`payments/ecpay/notify.go`).
- #809 backend — `flavorNote` filter as `coffee_notes_lower(flavor_notes) @> ARRAY[lower($n)]` (GIN index from 032) + store test (`store/coffees.go`).
- #810 cross-cutting — migration 035 `idx_coffees_published_shop_id` (coffees (shop_id) WHERE is_published), baseline marker, ExpectedMigration.
- #813 cross-cutting — e2e axe in zh-TW (8 public pages, `<html lang>`), plus /menu and a 404 in English (`e2e/a11y.test.mjs`, `lib.mjs`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16**; migrate self-test (35 markers); ECPay fuzz
  30 s; tsc, lint, `npm test` (620), `npm run build`, `docker compose config`, check_brief.
- **`e2e/a11y.test.mjs` ran locally** (24 / 24) against the Go API + `next start` behind a small Node proxy standing in for nginx (no Docker
  daemon); the switch's computed name read back with Playwright ("English （切換語言）", "中文 (switch language)"). EXPLAIN on synthetic
  data shows 035 picked (index-only scan).
- NOT tested locally: smoke and the other e2e files (CI's `stack` job runs them); Postgres 17 only in CI.

### Decisions / deferred
- No new questions. #811 / #812 are p3 performance slices for a future session (no owner input needed).

## Session 122 — 2026-12-12 — dependency bumps; audit: option-editor, register and admin error messages, env docs (seven slices)
PR: #805

No session PR was open (dependabot's #252, TypeScript 7, still blocked: typescript-eslint 8.75 peers `typescript <6.1.0`); no question
has a new owner answer; #219, #223, #226 stay blocked. Three Sonnet audits on angles not taken before:
- Clearing / empty-vs-null on optional fields (roast, brew, harvest, altitude max, descriptions, logo / banner, pin): clean. Not filed:
  pre-#176 coffees missing a required detail can't save an unrelated edit from the form (the API would take it; follows #176); a pin
  set through the API with > 6 decimals opens the shop form dirty (cosmetic).
- Env / docs drift: no hard mismatch; doc gaps → #803.
- Every mutation error reaching the form: option editor → #801, register → #802, admin → #804. Not filed: an UNAUTHENTICATED
  cart / comment / save after a failed refresh says "try again" (the failed refresh already signs the visitor out).

### Shipped (one line per slice: area — what — key files)
- #798 backend — gqlparser v2.5.66 (`gqlgen generate` no diff) (`go.mod`).
- #799 frontend — lockfile: eslint 10.17.0, @types/node 26.6.12 (`package-lock.json`).
- #800 cross-cutting — e2e Playwright 1.66.0 (`e2e/package.json`).
- #801 cross-cutting — addVariant's option cap is `LIMIT_REACHED`; addVariant / updateVariant range errors name `priceTwd` / `stock` /
  `weightG` (createCoffee keeps `variants`) and land under their box; NOT_FOUND / FORBIDDEN on option writes get a message and reload;
  deleting an already-deleted option drops the row (`graph/helpers.go`, `lib/dashboard/variantSave.ts`, `VariantManager.tsx`).
- #802 frontend — register's "email already registered" goes under the email box (`authErrorField` in `lib/errors.ts`, `AuthForm.tsx`).
- #803 cross-cutting — `.env.example` / `docs/DEPLOY.md`: MEILI_KEY is checked, SOURCE_COMMIT, UPLOAD_DAILY_BYTES_PER_SHOP row,
  S3_INTERNAL_ENDPOINT, MIGRATE_BASELINE (docs only).
- #804 cross-cutting — suspending an admin account: FORBIDDEN field `role` → "That account is an admin" + list reload, not "log in again"
  (`graph/errors.go`, `lib/moderation.ts`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16** (all integration tests incl. the new
  variant-field / cap and admin-target checks); tsc, lint, `npm test` (620), `npm run build`, `docker compose config`, check_brief.
- NOT tested locally: e2e with Playwright 1.66 and smoke (no Docker daemon; CI's `stack` job runs them); the editor / register / admin
  messages were not clicked through in a browser (pure helpers tested).

### Decisions / deferred
- API: addVariant's 11th option is now `LIMIT_REACHED` (was BAD_USER_INPUT), like the shop's coffee cap. No new questions.

## Session 121 — 2026-12-12 — audit: untested authorization, stock, limiter and BFF guards get tests (six slices)
PR: #797

No session PR was open (dependabot's #252, TypeScript 7, still blocked: typescript-eslint 8.75 peers `typescript <6.1.0`); no question
has a new owner answer; #219, #223, #226 stay blocked. Go and npm direct dependencies are current. Audits on angles not taken before:
- Dead i18n keys: all 699 keys used (70 only through dynamic keys: plurals, enums). A Sonnet dead-code audit was refused by the sandbox; not run.
- Test robustness (Sonnet): Taipei year handled everywhere (`validateHarvestYear`, `taipeiYear`, seed, tests inject instants); one stale-volume
  smoke failure → #796. Not filed: 5–20 ms sleeps for distinct timestamps and 300 ms "still blocked" windows in two race tests (weak, not flaky).
- Coverage gaps (Sonnet): serious behaviours with no check at any level → #791–#795. Not filed: frontend GraphQL documents unvalidated (false:
  `TestFrontendOperationsFitTheLimits` validates every one), `lib/serverQuery.ts` X-Real-IP forwarding untested (needs a `next/headers` mock).

### Shipped (one line per slice: area — what — key files)
- #791 backend — `updateVariant` with a stale `expectedStock` → STOCK_CHANGED (field stock), stock unchanged (`graph/stock_changed_integration_test.go`).
- #792 backend — another seller gets FORBIDDEN on updateCoffee / unpublishCoffee / add / update / deleteVariant, nothing changes (`graph/ownership_integration_test.go`).
- #793 backend — `buildLimits` (`cmd/server/limits.go`) + reflection test that every `graph.Limits` field is set from its same-named rule;
  cart / upload / account-write buckets refuse past their burst, per account (`graph/user_limits_integration_test.go`).
- #794 backend — account deletion also removes follows and cart lines; filed reports stay with `reporter_id` NULL (`delete_account_integration_test.go`).
- #795 cross-cutting — smoke: foreign Origin / cross-site POST to `/api/auth/logout` → 403 field origin, own Origin refreshes; /graphql body > 1 MB → nginx 413.
- #796 cross-cutting — smoke reads the seeded Yirgacheffe's harvest year back from the API instead of `date +%Y` (`scripts/smoke.sh`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16** (all integration tests incl. the four new ones);
  tsc, lint, `npm test` (617), `npm run build`, `docker compose config`, check_brief, `bash -n scripts/smoke.sh`.
- NOT tested locally: the smoke changes (no Docker daemon; CI's `stack` job runs them), shellcheck (not installed; CI runs it).

### Decisions / deferred
- No new questions. Smoke's own-Origin check sends `SITE_URL` (default `$BASE_URL`), matching the BFF's allowed origin.

## Session 120 — 2026-12-12 — audits clean; untested security helpers get tests, smoke jar leak, gqlparser (six slices)
PR: #790

Session 119's PR #783 was still open: its `stack` job failed on a Docker Hub 504 (`auth.docker.io/token`) while pulling
postgres, not on the diff; one re-run of the failed job, then merged before this session's PR. No question has a new owner answer
(the #552 comment is an earlier session's note); #219, #223, #226 stay blocked. Five Sonnet audits on angles not taken before:
- pgx correctness (rows closed + `Err()`, rollbacks, tx vs pool, NULL scans, contexts): clean.
- Locale formatting + metadata (Taipei dates on server and client, `formatTWD`, plurals, `og:locale`, locale cookie): clean. Not
  filed: the locale cookie has no `Secure` (holds only `zh-TW` / `en`).
- ECPay / money against AioCheckOut v5 (MAC encoding, trade no / date, item names, SimulatePaid, ATM / CVS expiry, QueryTrade): clean.
  The future #205 handler must compare `Notification.Amount` with the order total itself (`ParseNotification` doesn't take it).
- Ops (dockerignore, image contents, PID 1 signals, depends_on, volumes, backup TZ, CI wiring): one leak → #785.
- Test coverage: `graph` pure helpers that hold security rules had no test of any kind → #786, #787; frontend auth / paging helpers → #788, #789.

### Shipped (one line per slice: area — what — key files)
- #784 backend — gqlparser v2.5.64 → v2.5.65 (only direct Go dependency behind; `gqlgen generate` no diff) (`go.mod`).
- #785 cross-cutting — smoke.sh: the change-password cookie-jar copy is created with the others and removed by the EXIT trap (`scripts/smoke.sh`).
- #786 backend — table tests for `mediaURL` / `checkMediaURL` / `coffeeImageURLs` (41 cases) (`graph/media_url_test.go`).
- #787 backend — table tests for `checkDisplayName` / `checkShopName` / `noNewContactInfo*` / `moderationReason` (43 cases) (`graph/name_checks_test.go`).
- #788 frontend — `isHttpsSite`, both refresh-cookie shapes, `isAuthPath` (`tests/authCookie.test.mjs`).
- #789 frontend — `parsePage` / `pageHref` cases; `pageHref` writes `COFFEE_PARAM.page` (`tests/pageHref.test.mjs`, `lib/coffeeFilters.ts`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on a local **PostgreSQL 16** (all integration tests); tsc, lint,
  `npm test` (617), `npm run build`, `docker compose config`, check_brief, `shellcheck --severity=warning scripts/smoke.sh`.
- NOT tested: compose stack / smoke / e2e locally (no Docker daemon) — CI's `stack` job runs smoke.sh with the trap change.

### Decisions / deferred
- `isAuthPath("/login/")` is false and `parsePage` stays `parseInt`-lenient; both harmless, left as is. No new questions.

## Session 119 — 2026-12-11 — audit: deep offsets, "gone" toggles, invisible notes, unfollow oracle (five slices)
PR: #783

No session PR was open (only dependabot's #252, TypeScript 7, still blocked: typescript-eslint 8.75 peers `typescript <6.1.0`), no
question has a new owner answer, and every open slice (#219, #223, #226) is still blocked. Seven Sonnet audits on angles not taken before:
- Paging / sort determinism: clean (every offset-paged ORDER BY ends in a unique id; counts share the page's WHERE; loaders keyed by id).
- Numeric bounds end to end: clean except an unbounded backend offset → #778.
- Error codes → UI: clean except save / follow showing "try again" on NOT_FOUND → #779. Not filed (stale / tampered forms only):
  `BAD_USER_INPUT` on `variants` and `createCoffee` FORBIDDEN (no shop) fall to the form's generic message.
- DB constraints vs Go validation: every Go limit matches its CHECK (runes vs `char_length`), pairs set together, 23505 / 23503 mapped;
  only invisible flavour notes → #781. 23514 stays INTERNAL on purpose (a validator gap should page someone, not read as user error).
- zh-TW / English copy: no Simplified / Mainland wording, no hardcoded strings; two outliers → #780.
- Client bundle: one locale's dictionary per visitor, leaflet only on /map and the location picker, no page / layout marked client; ~135 KB
  gz baseline is React + Next. Not filed: a possibly duplicated `ErrorSummary` chunk on the dashboard coffee pages (unconfirmed).
- Field-level authz across traversal: clean except `unfollowShop`'s NOT_FOUND for suspended shops → #782. `Report.*` / `AuditEntry.actor`
  resolvers rely on their only parents being admin-gated (noted, not changed).

### Shipped (one line per slice: area — what — key files)
- #778 backend — `page()`: an offset past 1,000,000 gives `LIMIT 0` (Postgres stops before reading a row; totalCount unchanged) (`graph/helpers.go`).
- #779 frontend — save / follow toggles: NOT_FOUND says "This coffee / shop is no longer on the site" (`lib/errors.ts` `toggleErrorMessage`,
  `SaveButton.tsx`, `FollowButton.tsx`, `save.gone` / `follow.gone`).
- #780 frontend — zh-TW: `shops.emptyCity` 店家 (not 咖啡館), `cf.weightG` 「重量（g）」.
- #781 backend — `cleanFlavorNotes` refuses a note with no visible rune (only joiners / combining marks) (`graph/helpers.go`).
- #782 backend — `unfollowShop` on a suspended shop answers null like a missing shop, not NOT_FOUND (`schema.resolvers.go`, `takedown_integration_test.go`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test ./...`; integration tests with `TEST_DATABASE_URL` against a local **PostgreSQL 16** (`TestTakedownsStick`,
  `TestFollowShops` after #782; full `-race` run — see PR); tsc, lint, `npm test` (610), `npm run build`, `docker compose config`, check_brief.
- NOT tested: compose stack / smoke / e2e locally (no Docker daemon) — CI's `stack` job covers them; the new messages in a real browser.

### Decisions / deferred
- `?page=` stays `parseInt`-lenient (`3abc` → 3, full-width → 1): harmless, canonical keeps only the page. Partial `updateCoffee` with only
  `altitudeMinM` clears the max (documented "updates replace both ends").
- No new questions.

## Session 118 — 2026-12-11 — audit: vanished comment author, stale reference snapshot, overlay keyboard / pointer edges (six slices)
PR: #777

No session PR was open (only dependabot's #252, TypeScript 7, still blocked by typescript-eslint's peer range), no question has a
new owner answer, and every open slice (#219, #223, #226) is still blocked. Go / npm direct dependencies are current (Playwright
1.66.0 came out yesterday; left to dependabot). Three Sonnet audits on angles not taken before:
- HTTP caching / freshness: clean. Only the home page, filter options and sitemap use the 60 s anonymous catalogue cache (documented
  in `lib/catalogueCache.ts`; nothing revalidates it on takedown, bounded by the TTL); every page is dynamic and nginx has no
  `proxy_cache`, so no per-locale or private page reaches a shared cache. Media keys are random per upload, so `immutable` is right.
- Schema nullability vs resolvers: a vanished comment author → #771; a stale reference snapshot → #772. Dataloaders, cart lines
  on archived variants, nullable cross-references and frontend types all fine.
- Overlay keyboard / focus: the `<dialog>` drawers are sound (trap, Esc, focus return, scroll lock); edges → #773–#776.

### Shipped (one line per slice: area — what — key files)
- #771 cross-cutting — `Comment.user` resolves a loader miss (author deleted mid-request) to a stand-in author instead of an error that
  nulled the whole coffee page; "已刪除的帳號 / Deleted account" label (`graph/helpers.go` `deletedAuthor`, `CommentItem.tsx`, `lib/comments.ts`).
- #772 backend — `refCache.find`: a miss on a snapshot older than `refRetry` reloads once, so a migration-added origin / process can't
  blank a listing for the 5-min TTL (`graph/refcache.go`, resolvers for originCountry / variety / processingMethod).
- #773 frontend — drawers close only on a press that began and ended on the backdrop (text selection released outside no longer
  closes the report drawer) (`Drawer.tsx`, `lib/drawer.ts`).
- #774 frontend — `ConfirmButton` ignores the blur caused by pressing inside its group (Safari / Firefox on macOS don't focus clicked
  buttons, so Yes after tabbing to Cancel cancelled) (`ConfirmButton.tsx`, `lib/confirmGroup.ts`).
- #775 frontend — Esc closes the header search panel (focus back on the icon) and `ReasonPrompt` (its field already carries the label; a group label duplicated it and broke `getByLabel`).
- #776 frontend — modified clicks on menu links don't close the drawer (`isPlainLeftClick`); `scrollbar-gutter: stable` on `html`
  so locking scroll behind a drawer doesn't shift the page.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` against a local **PostgreSQL 16**; note the `graph` package now
  needs more than go test's default 10 min under `-race` here (`-timeout 40m`). tsc, lint, `npm test` (609), `npm run build`,
  `docker compose config`, check_brief.
- #776: header width measured at 390 / 1440 px with the menu closed and open (unchanged) in headless Chromium.
- NOT tested: #774 in Safari / Firefox on macOS (helper test + code reading only); Esc handling (#775) in a real browser; compose
  stack / smoke / e2e locally (no Docker daemon) — CI's `stack` job covers them.

### Decisions / deferred
- Not filed: revalidating the catalogue cache on takedowns (60 s TTL is the documented bound); year-long `immutable` on media
  (keys are unique per upload; a takedown of an illegal image would also need a CDN purge — a hosting (#199) concern).
- None; no new questions.

## Session 117 — 2026-12-11 — Go 1.27.5 for six stdlib vulnerabilities; audits clean (one slice)
PR: #769

No session PR was open (only dependabot's #252, TypeScript 7, still blocked by typescript-eslint 8.75's `typescript <6.1.0` peer),
no question has a new owner answer, and every open slice (#219, #223, #226) is still blocked. Go direct dependencies are current
(npm: only an @types/node patch, left to dependabot). Three Sonnet audits on angles not taken before, plus two spot checks:
- Deterministic ordering / paging: every paged store query ends on `id`; listings read count + rows in one snapshot; load-more
  lists de-duplicate (`lib/loadMore`). Offset paging across `?page=N` navigations is inherent, not filed.
- Unicode / length limits: Go (runes), frontend (`[...s].length`) and DB `char_length` CHECKs agree on every field; email and
  search NFKC-folded; `overflow-wrap: anywhere` on body. Names aren't NFC-normalised, but nothing treats them as unique.
- DB integrity / migrations: each migration + its `schema_migrations` row in one transaction under an advisory lock; constraints
  match the store's assumptions; indexes cover the growing tables. Tied `shop_position` after concurrent inserts is harmless
  (reorder renumbers the whole line-up).
- Spot checks: metric labels are bounded (`Route`, `OpNamer`); no Enter-key handler can fire mid-IME composition (the only one is
  on a password field).

### Shipped (one line per slice: area — what — key files)
- #770 cross-cutting — Go 1.27.5: govulncheck turned red on this PR with six go1.27.4 stdlib vulnerabilities (GO-2026-7037/7038/
  7039/7049/7051/7052: net/http, http2, mime/multipart, encoding/json), all fixed in 1.27.5 (`backend/go.mod`, `backend/Dockerfile`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, vet, `go test -race ./...` with `TEST_DATABASE_URL` against a local **PostgreSQL 16** (34 migrations apply), on go1.27.4
  and again on go1.27.5; tsc, lint, `npm test` (605), `npm run build`, check_brief.
- govulncheck can't reach vuln.go.dev from here; CI's `security` job checks it. The `golang:1.27.5-alpine` image is built in CI only.
- NOT run locally: compose stack / smoke / e2e (no Docker daemon) — CI's `stack` job covers them.

### Decisions / deferred
- None; no new questions.

## Session 116 — 2026-12-10 — audit: background sweeps, listing canonicals, sitemap cap, hydration (five slices)
PR: #768

No session PR was open (only dependabot's #252, TypeScript 7, still blocked by typescript-eslint's peer range), no question has a
new owner answer, and every open slice (#219, #223, #226) is still blocked. Go / npm direct dependencies are current. Three Sonnet
audits on angles not taken before:
- Background work (sweeps, River): no panic recovery in `sweep.Runner` → #763; no per-run deadline and an unbounded `Wait` at
  shutdown → #764. Fine: advisory locks, batch termination, statement timeout, media sweep caps, worker drain. Not filed: startup
  jitter (the lock makes a re-run on deploy harmless); River job options (only `noop` exists; set them with the first real job);
  stock-hold expiry (part of the #205 order work).
- Crawl / HTTP status: filtered page 2+ canonicalised to the unfiltered page N → #765; the sitemap cap is silent → #766. Fine: real
  404s for missing / hidden coffees and shops (smoke checks them), robots + noindex pairing, `?page=` clamping, sitemap lastmod.
  Past-the-end `?page=` stays 200 + noindex (deliberate, #402).
- Dates / numbers / hydration: every date goes through Asia/Taipei; NT$ formatting is locale-independent; one hydration edge → #767.

### Shipped (one line per slice: area — what — key files)
- #763 backend — `sweep.Runner` recovers a panicking job (logged with stack, `OnPanic` → panics metric + error report), outcome
  error, lock still released (`internal/sweep/sweep.go`, `cmd/server/main.go`).
- #764 backend — `Job.Timeout` (default half of `Every`, 1–30 min) bounds each run; `Runner.WaitTimeout`, server waits ≤ 5 s for
  sweeps (10 s drain + 5 s + 3 s flush < compose's 20 s grace) (`sweep.go`, `main.go`, `docker-compose.yml` comment).
- #765 frontend — `listingCanonicalPath(base, page, filtered)`: any filter / sort / search → the bare base path (`lib/seo.ts`,
  `app/coffees/page.tsx`, `app/shops/page.tsx`).
- #766 frontend — `sitemapCapWarning` logs when shops / coffees exceed `MAX_PER_KIND` (`lib/sitemap.ts`, `app/sitemap.ts`).
- #767 frontend — harvest-year placeholder via `useSyncExternalStore` (empty on the server, last Taipei year after hydration)
  (`components/dashboard/ProvenanceFields.tsx`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, build, vet; `go test -race ./...` with `TEST_DATABASE_URL` against a local **PostgreSQL 16** (all 34 migrations apply);
  new table tests: panicking job (string / error / nil deref), deadlines, `WaitTimeout`, `DefaultTimeout`.
- tsc, lint, `npm test` (605), `npm run build`; check_brief.
- NOT run locally: compose stack / smoke / e2e (no Docker daemon) — CI's `stack` job covers them. Postgres 17 only in CI.

### Decisions / deferred
- Sweep run deadline defaults to half the interval, capped at 30 min (media cleanup: 6 h → 30 min; the rest waits for the next tick).
  No new questions.

## Session 115 — 2026-12-10 — audit: hung requests, share previews, layout crash, concurrent writes (six slices)
PR: #762

No session PR was open (only dependabot's #252, TypeScript 7, still blocked by typescript-eslint's `typescript <6.1` peer), no
question has a new owner answer, and every open slice (#219, #223, #226) is still blocked. Go / npm direct dependencies are current.
Three Sonnet audits on angles not taken before:
- A slow (not down) backend: the auth BFF's `authedClient` and every browser request had no timeout → #756, #757. Fine: SSR clients
  (8 s), sitemap, `/api/health`. No `loading.tsx` stays deliberate (#156, `tests/noLoadingBoundary.test.mjs`). No `global-error.tsx` → #759.
- Share previews / installability: no og:image on home, listings, map or photo-less coffees, no `metadataBase`, no theme colour
  → #758. A web app manifest isn't worth it in Stage 1 (no offline / install use).
- The same mutation twice at once (double-click, two tabs): no duplicates or drifting counters; two narrow races surfaced → #760, #761.
  Not filed: `addComment` sent twice posts twice (rate limit only; the form disables its button while sending).

### Shipped (one line per slice: area — what — key files)
- #756 frontend — `authedClient` (change password, sign out everywhere, delete account in the BFF) times out at 8 s on the server (`lib/graphql.ts`).
- #757 frontend — browser `/api/auth/*` calls and the browser GraphQL clients abort after 15 s (below nginx's 30 s) → UNAVAILABLE;
  `sideTimeoutFetch` / `browserTimeoutFetch` / `fetchTimeoutMs` (`lib/fetch-timeout.ts`, `AuthProvider.tsx`, `tests/fetch-timeout.test.mjs`).
- #758 frontend — `public/share.png` (1200 × 630, the icon's "m") is the og:image fallback with its size; `metadataBase` from
  `SITE_URL`; `viewport` theme colour white, light only (`lib/seo.ts`, `app/layout.tsx`, `tests/seo.test.mjs`).
- #759 frontend — `app/global-error.tsx`: the crash panel with its own `<html>` / `<body>`, locale from the cookie (`localeFromCookie` in `lib/i18n/core.ts`).
- #760 backend — `addToCart` maps a racing option delete's FK refusal to NOT_FOUND via `cartWriteErr` (`graph/cart.go`).
- #761 backend — `UpdateCommentBody` / `DeleteOwnComment` lock the comment `FOR UPDATE` before their report check; `CreateReport`
  takes `FOR SHARE` on a reported comment (gone → NOT_FOUND) (`internal/store/comments.go`, `reports.go`, `comment_report_race_test.go`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, vet, `go test ./...`; integration tests for store + graph comment / report / cart (`-race`) against a local **PostgreSQL 16**
  (no Docker daemon here; all 34 migrations apply on 16); the full `go test -race ./...` ran on 16 too (in the sub-agent's worktree).
  The new #761 tests fail on the old store code (checked).
- tsc, lint, `npm test` (601), `npm run build`; check_brief.
- #758: `next start` build → home has og:image `https://<SITE_URL>/share.png` with 1200 × 630, `summary_large_image`, theme-color; `/share.png` 200.
- #759: layout made to throw in a local build: zh-TW and en panels render at 390 / 1440 px (screenshots looked right).
- NOT run locally: compose stack / smoke / e2e (no Docker daemon) — CI's `stack` job covers them on the PR. Postgres 17 only in CI.

### Decisions / deferred
- Browser timeout 15 s: above the server's 8 s (its JSON answer wins), below nginx's 30 s (a test reads nginx.conf). No new questions.

## Session 114 — 2026-12-10 — audit: text at 200% on phones, Go fuzzing (five slices)
PR: #754

No session PR was open (only dependabot's #252, TypeScript 7, still blocked by typescript-eslint 8.75's `typescript <6.1` peer), no
question has a new owner answer, and every open slice (#219, #223, #226) is still blocked. Angles not yet taken:
- Sonnet audit, reflow at 320 px / text resize / text spacing / keyboard only: the header overflowed at 200% root font size → #751, and
  #752 makes e2e guard every layout page at that size. Fine: text spacing (1.4.12) on all renderable pages, the drawer (native modal
  `<dialog>`, Esc, focus return), every confirm / prompt refocuses its trigger, global `:focus-visible` outline, admin tables scroll
  inside `overflow-x-auto`.
- Sonnet fuzzing (never done before) of search, twfmt, money, client IP, storage keys, ECPay and the graph text helpers: no defects;
  the targets became #753. `search.key` isn't idempotent on invalid UTF-8, which can't reach it (encoding/json replaces bad bytes).
- A dead-code audit (deadcode / staticcheck via `go run …@version`) was refused by the sandbox; not run.
- `go list -m -u`: x/crypto and x/text had updates dependabot hadn't opened → #750.

### Shipped (one line per slice: area — what — key files)
- #750 backend — golang.org/x/crypto 0.61.0, x/text 0.45.0 (+ x/sys, x/tools via tidy) (`backend/go.mod`).
- #751 frontend — `ICON_BUTTON` is `h-[44px] w-[44px]` (icons, not text), the header wordmark `text-[clamp(20px,7vw,26px)]
  sm:text-[32px]` (a logo, exempt from 1.4.4); at 390 px × 200% the page was 471 px wide, now 390 (`lib/ui.ts`, `Wordmark.tsx`,
  `CartLink.tsx`, `tests/headerReflow.test.mjs`).
- #752 cross-cutting — `e2e/layout.test.mjs` runs its 13 pages again with `html { font-size: 200% }` (context `bypassCSP` for the
  injected style).
- #755 frontend — found by #752 in CI: the coffee page's "Sold by" card was 437 px wide at 390 px × 200%; it wraps now (`flex-wrap`, name
  `basis-24` so it stays one row at normal sizes), checked by injecting the card into a built page (438 → 390 px, 100% unchanged). The
  e2e failure message lists visible elements only (`CoffeeDetailView.tsx`, `e2e/layout.test.mjs`).
- #753 backend — 13 `Fuzz*` targets in `fuzz_test.go` of search, twfmt, money, middleware, storage, ecpay, graph; CLAUDE.md verify
  block says how to fuzz one.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go vet, **`go test ./...` incl. integration tests** against `postgres:17-alpine` in Docker (`scripts/test_db.sh`); each fuzz
  target fuzzed 20–40 s; tsc, lint, `npm test` (597), `npm run build`; compose config; check_brief.
- #751 with Playwright against `next start`: /login at 320 / 390 px × 100 / 150 / 200% has no sideways scroll; screenshots at 390 and
  1440 px look as before. 11 pages at 390 px × 200% checked without a backend (only the closed search field sits past the edge, inside
  a closed `<details>`, no scroll).
- NOT run locally: the full compose stack / smoke / e2e (`docker compose build` can't verify the session proxy's TLS inside the build),
  so #752's backend-backed pages (coffee, shop, dashboard, account) at 200% are first checked by CI's `stack` job on the PR.

### Decisions / deferred
- Icon buttons no longer grow with the text size (still 44 px tap targets); text around them still does. No new questions.

## Session 113 — 2026-12-09 — dependabot bumps + age keys, private data out of logs, shellcheck (four slices)
PR: #749

No session PR was open (only dependabot's #735–#737), no question has a new owner answer, and every open slice (#219, #223, #226) is
still blocked. #735 and #736 were green; #737 (Alpine 3.25.0, Node 26.14.0) failed the restore drill with `age: unknown identity type`.
Two Sonnet audits on angles not yet taken:
- Dates / time zones end to end (server-rendered dates, Taipei day boundaries in Go / SQL, backups, sitemap): nothing found.
  `formatTaipeiDate`, `taipeiYear`, `tz.ToTaipei` and the `TZ=UTC-8` backup stamps are all consistent.
- Private data in logs / reports / responses → #746 (nginx logged `$request_uri`: presigned S3 signatures and `?q=`) and #747 (raw
  panic / resolver errors in slog). Fine: error-report payloads (scrubbed, path only), no GraphQL variables logged, BFF silent,
  ECPay never logged, backup scripts don't echo secrets.
staticcheck was not run (an unpinned `go run …@latest` was refused by the sandbox); shellcheck 0.11 was → #748.

### Shipped (one line per slice: area — what — key files)
- #745 cross-cutting — #735 / #736 / #737 applied (Alpine 3.25.0 in three images, Node 26.14.0, SeaweedFS 4.56 incl. the backend job,
  Meilisearch 1.59, setup-node 7.2.0); the drill's key extraction takes the whole `AGE-SECRET-KEY-` line and the `# public key:` value
  instead of `[A-Z0-9]*`, which cuts a dashed key type such as age 1.3's `AGE-SECRET-KEY-PQ-1…` (`ci.yml`).
- #746 cross-cutting — `map $request_uri $log_path` / `map $http_referer $log_referer` cut at `?` (and `#`); the JSON log uses them
  (`nginx/nginx.conf`, `tests/nginxAccessLog.test.mjs`). nginx's error log still prints the request line of a failed upstream request.
- #747 backend — `errreport.ScrubAttr` (slog ReplaceAttr: strings, errors, Stringers, []byte, the message) + `errreport.NewLogger`, used
  by `cmd/server` and `cmd/worker`; `logscrub_test.go`.
- #748 cross-cutting — CI `shellcheck --severity=warning` over every committed `.sh` (compose job); `migrate.sh` baseline compare `\>` →
  `-gt` (checked in dash, bash, busybox 1.37).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go vet, **`go test ./...` incl. integration tests** against `postgres:17.12-alpine` in Docker (`scripts/test_db.sh`; no `-race`
  here, CI runs it); `migrate_selftest.sh` passes; tsc, lint, `npm test` (594), `npm run build`; compose config; check_brief; shellcheck.
- #746 against the real `nginx:1.31.10-alpine` with the compose templates: a signed `/media/` URL and a search-page Referer log as
  `/media/a.webp` and `http://127.0.0.1/coffees`.
- #745 NOT reproduced here: Alpine's package mirror is refused by the session proxy, so the age version in 3.25 couldn't be checked; CI's
  stack job (build + drill) on the PR is the test. No full compose stack / smoke / e2e locally this session.

### Decisions / deferred
- Log scrubbing uses the same rules as error reports, so an email in a log line becomes `[email]` everywhere (no server log names a user
  by email today; ids are kept). No new questions.

## Session 112 — 2026-12-09 — audit: security headers, abandoned-request rollback, JSON-LD offers, LCP images (six slices)
PR: #744

No session PR was open (only dependabot's), no question has a new owner answer, and every open slice (#219, #223, #226) is still
blocked. Go and npm direct dependencies are current (TypeScript 7 stays with dependabot's #252). Angles not yet taken:
- Sonnet audit, HTTP headers / caching through nginx → #738, #743. Fine: `/_next/static` and `/media/` immutable only for hits,
  random never-reused media keys, `/graphql` and BFF `no-store`. Not filed: CORP (a CDN may serve `/media/` cross-origin), `Vary: Cookie`
  (dynamic pages are `private, no-store` already).
- Sonnet audit, Go context / timeouts / goroutines / shutdown order → #739 only; every outbound client has a timeout, no per-request goroutines.
- Sonnet audit, page weight: Leaflet and the locale dictionaries are split correctly; measured LCP with Playwright → #742.
- Sonnet audit, JSON-LD vs Google's Product / merchant-listing rules → #740. Not filed: no BreadcrumbList / WebSite (optional),
  `shippingDetails` / return policy (wait on #201 / #205), Store address is city-only (nothing more is stored).
- Sonnet audit, copy terminology (zh-TW + English): no simplified / mainland terms; 收藏 vs 儲存 is a deliberate split → #741.

### Shipped (one line per slice: area — what — key files)
- #738 cross-cutting — `nginx/security-headers.conf` (nosniff, Referrer-Policy, X-Frame-Options DENY, COOP same-origin, `always`, upstream
  copies hidden) included at server level and in every location with its own `add_header`; compose mounts it;
  `tests/nginxSecurityHeaders.test.mjs`; smoke checks HTML, `/api/health`, `/graphql`, a missing chunk and nginx's 403.
- #739 backend — `store.rollback`: ROLLBACK on `context.WithoutCancel` + 5 s in `InTx` / `inSnapshot`; sweep unlock fallback closes on its
  bounded context; integration test `TestInTxRollbackAfterCancelKeepsConnection` (fails before: one new connection dialled).
- #740 frontend — `coffeeJsonLd` returns null without a usable price (page emits no Product), `Offer` for one distinct price,
  `AggregateOffer` for several, both with `seller` + `itemCondition`; `#product` / `#store` `@id`s (`lib/seo.ts`, `tests/seo.test.mjs`).
- #741 frontend — English Log in / Log out / Sign up (12 strings), zh-TW 保存 → 儲存 and 咖啡店家 → 店家; `tests/authWords.test.mjs`; e2e names.
- #742 frontend — `lib/cardImage.ts` `cardImageLoading(index)` (high, eager ×3, lazy); `Picture` `eager`; /coffees, home coffees, /shops.
- #743 cross-cutting — nginx icon location: `$icon_cache_control` (hashed query → a year immutable, bare path a day, errors no-store); smoke.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go build / vet, **`go test ./...` incl. integration tests** against local PostgreSQL 16 (`scripts/test_db.sh`; no `-race` here, CI
  runs it); tsc, lint, `npm test` (590), `npm run build`; compose config; check_brief.
- Docker works in this container, but compose image builds don't (build containers can't verify the session's TLS proxy for
  proxy.golang.org). Instead: API binary + `next start` + the real `nginx:1.31.10-alpine` (host network, `--add-host` upstreams) +
  `chrislusf/seaweedfs:4.55`: `smoke.sh` all ok except "spoofed client addresses" (curl comes from 127.0.0.1, which the local real-ip
  config trusts; compose differs). nginx-generated 502s checked by hand for headers before the upstreams were up.
- LCP: Playwright + PerformanceObserver at 390 / 1440 px with photos uploaded to seed coffees (filer + DB): before, a lazy card image
  on /coffees (both) and / (1440); after, eager.
- e2e (Playwright 1.65.2 pointed at the pre-installed headless shell, same local stack): 10 suites, 37 tests pass; moderation and cart
  first hit the register limit (three smoke runs had used it) and passed after an API restart. The buyer journey covers #741's renames.

### Decisions / deferred
- COOP same-origin and X-Frame-Options DENY everywhere: nothing frames the site or relies on `window.opener` (Maps links are `noopener`).
  Revisit COOP if ECPay checkout ever uses a popup (#205).
- No new questions.

## Session 111 — 2026-12-09 — audit: Taiwan input / ordering, partial failures, bfcache (six slices)
PR: #734

Session 110's PR #727 was still open, green and clean: merged it first. No question has a new owner answer (the only new-looking
comment on #552 is agent-written), and every open slice (#219, #223, #226) is still blocked. Go / npm direct dependencies are current
(TypeScript 7, dependabot #252, still blocked by typescript-eslint 8.75's `typescript <6.1` peer). Three Sonnet audits on angles not
yet taken:
- Taiwan-specific input and ordering (full-width digits / IME, Chinese collation): DB sorts names by code point while /map sorts
  with ICU → #733; the /coffees price filter drops `１２００` / `1,200` → #730; full-width emails don't fold → #731. IME composition
  clean (no Enter handlers on text an IME types into); seller number fields already fold (`parseWhole`).
- Partial failures (does an extra take a page down?): the coffee page bundled similar / more-from-shop with the coffee → #728; the
  shop page bundled the archive → #729. Home, /coffees search terms, client sections already isolate their extras.
- bfcache / multi-tab session state: no `pageshow` handling; cross-tab sign-out landed on /login, not home → #732.
Sonnet sub-agents built #730 and #731 in worktrees (cherry-picked); the rest by hand.

### Shipped (one line per slice: area — what — key files)
- #728 frontend — `COFFEE_EXTRAS` (more from shop + similar) fetched next to `COFFEE` and caught; `coffeeExtras` (`lib/moreFromShop.ts`,
  `app/coffees/[id]/page.tsx`). `COFFEE_PAGE` is gone.
- #729 frontend — `SHOP_ARCHIVE` its own caught query; `emptyLineupKey` falls back to the published count (`lib/shopQuery.ts`,
  `app/shops/[slug]/page.tsx`); archive-page noindex only when the archive loaded.
- #730 frontend — price fields `type=text inputMode=numeric`; `wholeNTD` NFKC-folds and drops correctly grouped commas
  (`lib/coffeeFilters.ts`, `FilterSidebar.tsx`, `coffeeQuery.test.mjs`).
- #731 backend — `normaliseEmail` NFKC-folds before trim / lowercase (register, login, per-email limits); `cmd/admin` too; frontend
  `foldEmail` in `validateCredentials`. `TestNewEmail`'s `ａ@x.com` now folds to `a@x.com` (accepted).
- #732 frontend — `pageshow` with `persisted`: no hint cookie → drop the session, else re-check (`bfcacheRestoreAction` in
  `lib/auth/token.ts`, `AuthProvider.tsx`); a cross-tab `logout` clears the retry and sets `signedOut` (lands home, #647).
- #733 cross-cutting — migration 034 `CREATE COLLATION zh_tw (icu, zh-Hant-TW)`; /shops name sort and map pins `COLLATE zh_tw`
  (integration test `TestListShopsSortNameZhTW`); `byLabel` (Intl.Collator) orders filter + seller-form option lists;
  `health.ExpectedMigration` = 034.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go build / vet, **`go test ./...` incl. integration tests** against local PostgreSQL 16 (`scripts/test_db.sh`; Debian build
  with ICU; no `-race` here, CI runs it); tsc, lint, `npm test` (581), `npm run build`; compose config; check_brief.
- `zh_tw` ordering checked by hand in PostgreSQL 16: 一山, 大, 山嶺咖啡, 台北, 阿里山, apple, Zebra (Han first, by stroke). Not run on the
  alpine `postgres:17.12` image here (no Docker); CI's backend job uses that image and runs the integration test.
- Not run here: `smoke.sh`, e2e, real-browser checks of bfcache / extras failing (no compose stack); the price-field type change
  was not screenshotted.

### Decisions / deferred
- ICU's zh-TW order puts Han before Latin; accepted for a Taiwan marketplace. Column collations are unchanged (indexes untouched).
- Emails stored with full-width characters before #439 would now be unreachable by login; none can exist outside dev (not launched).
- No new questions.

## Session 110 — 2026-12-08 — audit: forced colours, Safari image encoding (four slices)
PR: #727

No session PR was open (only dependabot's #252, TypeScript 7), no question has a new owner answer, and every open slice (#219, #223,
#226) is still blocked. Go, npm and e2e direct dependencies are current. Angles not yet taken:
- Chromium with `forcedColors: 'active'` (Windows High Contrast) on /, /coffees, a coffee, /shops, /login, /map: Tailwind rings are
  box-shadows, which that mode drops, so cards / pills / badges / panels / secondary buttons lost their edge, filled buttons read as
  plain text, and the map pins vanished → #723, #724.
- WCAG 1.4.12 text spacing (line-height 1.5, letter 0.12em, word 0.16em, paragraph 2em) at 390 / 1440 px, both locales, 12 routes:
  no clipped text (only the Leaflet container, by design).
- Sonnet audit, browser support (Next 16 targets: Safari 16.4, Firefox 111, Chrome 111): Safari's canvas can't encode WebP, so
  iPhone uploads got no thumbnail / mid-size (#725) and an oversized PNG stayed over 5 MB (#726). Everything else is supported or
  feature-checked (`navigator.locks`, `BroadcastChannel`; `AbortSignal.any` is server-only); the file input's `accept` makes iOS
  convert HEIC to JPEG.

### Shipped (one line per slice: area — what — key files)
- #723 frontend — in `@media (forced-colors: active)` `.ring-1` / `.ring-2` are CanvasText outlines (before `:focus-visible`, which
  still wins); `primary` / `danger` buttons get `forced-colors:border` (`app/globals.css`, `lib/ui.ts`, `tests/forcedColors.test.mjs`).
- #724 frontend — `forced-color-adjust-none` on the /map and location-picker pins, `LinkPending` and the upload progress track.
- #725 cross-cutting — `ImageUploadInput.derivativeContentType` (`image/webp` default or `image/jpeg`, `storage.DerivativeType`) signs
  both derivative PUTs; keys keep `.thumb.webp` / `.mid.webp`. The browser tries WebP, then JPEG drawn on white; one type for both
  (`derivativeUpload` in `lib/thumb.ts`, `shrinkImage.ts`, `ImageUploader.tsx`); Go table test + integration test, `derivatives.test.mjs`.
- #726 frontend — `needsJpegFallback`: when WebP was asked for, something else came back and it's still over 5 MB, re-encode as JPEG
  on white (`lib/dashboard/upload.ts`, `shrinkImage.ts`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go build / vet, **`go test ./...` incl. the integration tests** against a local PostgreSQL 16 (`scripts/test_db.sh`; prod is
  17; no `-race` here, CI runs it); tsc, lint, `npm test` (574), `npm run build`; compose config; check_brief.
- Local PostgreSQL 16 + API binary + `next start` (Playwright routes `/graphql`): forced-colours screenshots before / after at 1440 px
  (/coffees, a coffee page, /map with pins), normal-mode 390 / 1440 px unchanged.
- #725 / #726's canvas path checked in Chromium with `toBlob('image/webp')` patched to return PNG: JPEG comes back, transparent pixels
  white. Not run on a real Safari / iPhone (none here), and no upload end to end (no S3 store locally); CI `stack` uploads a WebP pair.
- Not run here: `smoke.sh` and e2e (no compose stack); CI `stack` runs them.

### Decisions / deferred
- JPEG derivatives keep the `.webp` key names: every reader derives them from the original's key, and S3 serves the signed type.
- No new questions.

## Session 109 — 2026-12-08 — audit: seller-form autofill, grind select on phones (two slices)
PR: #722

No session PR was open (only dependabot's #252, TypeScript 7), no question has a new owner answer, and every open slice (#219, #223,
#226) is still blocked. Go and npm direct dependencies are current. Angles not yet taken:
- Sonnet audit, form-field semantics (`autoComplete`, `inputMode`, search types, labels): one gap → #720. Nits not filed: sign-in
  uses `email` rather than `username` (either works); the delete-account password has no hidden username field; no `enterKeyHint`.
- Sonnet audit, server / client component boundary (non-public env in client bundles, `dict` vs `core`, props crossing the
  boundary, hydration-unsafe render): clean.
- Playwright reflow at 320 px (WCAG 1.4.10), zh-TW + en: 15 public / signed-out routes plus /account, /dashboard (before and after
  opening a shop), /dashboard/coffees/new, /dashboard/shop and /cart signed in: no page scrolls sideways. Screenshots showed the
  grind select cut off at 320 / 360 px → #721.

### Shipped (one line per slice: area — what — key files)
- #720 frontend — every `<Input>` in `components/dashboard/` sets `autoComplete` (`off` for catalogue data), so Chrome stops
  offering the seller's own name for Coffee / Shop name, their city for City, their county for Region; `tests/autofill.test.mjs`.
- #721 frontend — the grind field is `col-span-2 sm:col-span-1` in Add a coffee and the dashboard's Add option form, so phones
  read "Whole bean" instead of "Whole be…"; `tests/grindRow.test.mjs`.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go vet, **`go test ./...` incl. the integration tests** against a fresh local PostgreSQL 16 (`scripts/test_db.sh`;
  prod is 17; a `-race` run here was stopped at the 30-minute limit, CI runs `-race`); no Go changed; tsc, lint, `npm test` (564), `npm run build`; compose config; check_brief.
- Local PostgreSQL 16 + API binary + `next start`, with Playwright standing in for nginx's `/graphql` route: reflow pass above;
  #721 screenshots at 320 / 390 / 1440 px, both locales (1440 px layout unchanged).
- Not run here: `smoke.sh` and e2e (no compose stack); CI `stack` runs them. Real browser autofill can't be driven from Playwright;
  #720 is the attribute plus its test.

### Decisions / deferred
- No new questions.

## Session 108 — 2026-12-08 — Next 16.5.1, reduced motion, heading outline + error titles, no-JS header query (six slices)
PR: #718

No session PR was open (only dependabot's #252, TypeScript 7), no question has a new owner answer, and every open slice (#219, #223,
#226) is still blocked. `npm outdated` showed Next / eslint-config-next 16.5.1 (no dependabot PR yet); Go direct deps current. Two
Sonnet audits on angles not yet taken:
- per-route document structure axe can't see (one h1 in every state, heading skips, unique titles, noindex, sitemap, `lang`): three
  gaps → #715, #716, #717; noindex / sitemap / `lang` clean;
- Go outbound I/O and resources (HTTP timeouts, body close / limits, rows / tx, goroutine shutdown, server timeouts): clean.
Session 107's unfiled note (transitions outside `motion-safe:`) became #714, built by a Sonnet sub-agent.

### Shipped (one line per slice: area — what — key files)
- #713 cross-cutting — next + eslint-config-next 16.5.0 → 16.5.1 (`frontend/package.json`, lockfile).
- #714 frontend — every `transition-*` is `motion-safe:` (filter chevron + chips, More details chevron, upload progress, pending dot,
  `lib/ui.ts` buttons); `design.test.mjs` refuses a bare `transition-<x>`.
- #715 frontend — /coffees results always have an h2 (`sr-only` "Coffee list" / 「咖啡豆列表」 without a search), so phones no longer
  go h1 → h3 (`app/coffees/page.tsx`, key `coffees.resultsAll`).
- #716 frontend — coffee preview shows the "Preview coffee page" h1 while loading / signed out / refused / failed
  (`components/dashboard/CoffeePreview.tsx`); the ready state keeps the coffee's own h1.
- #717 frontend — a failed coffee / shop page's tab title is `error.title`, not the listing's title (`app/coffees/[id]`, `app/shops/[slug]`).
- #719 frontend — found by this PR's CI `stack` (e2e "/menu without JavaScript" timed out: nginx served `/menu?from=%2Fcoffees`). The
  header's `useSearchParams` boundaries can stream in a hidden `S:n` chunk only JS reveals, so no-JS visitors got the fallback (no
  query in the menu link, empty header search). `proxy.ts` sets `x-mc-search` (always overwritten), the layout passes it to
  `SiteHeader` → `NavDrawer` / `SearchToggle` fallbacks; `headerSearchValue` in `lib/coffeeQuery.ts` (tested).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go build / vet / test (no Go changed); tsc, lint, `npm test` (559), `npm run build`; compose config; check_brief.
- `next start` + Playwright at 390 px and 1440 px: signed-out preview shows one h1 「預覽咖啡頁面」 above the sign-in card.
- #719 against a local PostgreSQL 16 + API binary + `next start`: before, the header search boundary streamed (`S:0`) and its
  visible fallback field was empty; after, the visible menu link and field carry `?q=`, and a sent `x-mc-search` is ignored.
- Not run here: Go integration tests, `smoke.sh`, e2e (no compose stack); CI `stack` runs them. Reduced motion not checked in a
  browser with the OS setting (class change only, test-guarded).

### Decisions / deferred
- No new questions. Audit notes not filed: `errreport` / `storage` close response bodies without draining (keep-alive only).

## Session 107 — 2026-12-07 — audit: abandoned requests, drawer aria-current, reorder announcements, error summary (four slices)
PR: #712

No session PR was open (only dependabot's #252, TypeScript 7, still unsupported by typescript-eslint 8.75: peer `typescript <6.1`),
no question has a new owner answer, and every open slice (#219, #223, #226) is still blocked. Go and npm direct dependencies are
current. Two Sonnet audits on angles not yet taken:
- keyboard / screen-reader flows axe can't see (focus after removal, live regions, aria-current / expanded, reduced motion, error
  wiring): three gaps → #709, #710, #711;
- GraphQL non-null fields vs reachable states, client cancellation, dataloader keys: nullability and loaders clean; one gap → #708.
A Sonnet sub-agent built #709–#711; #708 was built by hand.

### Shipped (one line per slice: area — what — key files)
- #708 cross-cutting — `ErrorPresenter`: when the request's own context is cancelled and the error wraps `context.Canceled`, answer
  new code `CLIENT_CLOSED_REQUEST` (info log, no error report, `client_error` in metrics) instead of INTERNAL; deadlines and
  server-side cancels stay internal. In `API_ERROR_CODES` (BFF status 499). `graph/errors.go`, `errors_cancel_test.go`, `lib/errors.ts`.
- #709 frontend — navigation drawer links carry `aria-current="page"` (`isCurrentPage` in `lib/navMenu.ts`: exact path, query /
  trailing slash ignored, `#` links never current); `NavMenuList.tsx`.
- #710 frontend — seller dashboard ↑ / ↓ and photo reorder announce "“X” moved to position N of M" in an always-mounted sr-only
  status (`lib/dashboard/moveStatus.ts`, `Dashboard.tsx`, `CoffeeGallery.tsx`; keys `dash.movedTo`, `img.movedTo`).
- #711 frontend — `ErrorSummary` is `role="alert"` only when focus goes to a field; a form-only error is focused, not also a live
  alert, so it is read once (`summaryRole` in `lib/formErrors.ts`; `VariantManager` now passes `firstFieldId`).

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go build / vet; **`go test -race ./...` incl. the integration tests** against a fresh local PostgreSQL 16 (`scripts/test_db.sh`;
  prod is 17); tsc, lint, `npm test` (557), `npm run build`; compose config; check_brief.
- Not run here: `smoke.sh` and e2e (no Docker daemon); CI `stack` runs them. The announcements were not heard in a real screen
  reader; the helpers and wiring are tested / read.

### Decisions / deferred
- No new questions. Audit note not filed: a few `transition-transform` / `transition-colors` aren't `motion-safe:` (chevron flip,
  progress bar, chip colour; non-essential).

## Session 106 — 2026-12-07 — audit: card city width, sign-out-everywhere wait, "coffee gone" messages (three slices)
PR: #707

No session PR was open (only dependabot's #252, TypeScript 7, which typescript-eslint 8.74 still doesn't support: peer
`typescript <6.1`), no question has a new owner answer, and every open slice (#219, #223, #226) is still blocked. Go and npm
direct dependencies are current. Three Sonnet audits on angles not yet taken:
- hardcoded user-facing strings / zh-TW ↔ en meaning / concatenated fragments: clean;
- long seller text at 390 px (every field at its DB limit; `overflow-wrap: anywhere` on body): one clipping case → #704;
- every frontend mutation's error codes vs the resolvers: two message gaps → #705, #706.

### Shipped (one line per slice: area — what — key files)
- #704 frontend — coffee card city: `max-w-[60%] shrink-0 truncate whitespace-pre`, so a 40-character city no longer squeezes
  the shop name to 0 px and runs past the card edge (`CoffeeCard.tsx`; test in `coffeeTile.test.mjs`).
- #705 frontend — "sign out everywhere" shows the wait on RATE_LIMITED (`lib/auth/account.ts` `sessionsErrorMessage`,
  `AccountSettings.tsx`; `account.test.mjs`).
- #706 frontend — `updateCoffee` NOT_FOUND → `cf.notYours` (`coffeeSaveErrorKey` in `lib/dashboard/writeError.ts`), `addComment`
  NOT_FOUND → new `comments.postGone` (`commentPostErrorKey` in `lib/comments.ts`); tests in `writeError` / `comments` tests.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go build / vet / test (no Go changed); tsc, lint, `npm test` (552), `npm run build`; compose config; check_brief.
- #704 measured with Playwright on an equivalent static row at 390 px: shop name 0 → 120 px, city 490 → 196 px (ellipsis).
- Not run here: Go integration tests, `smoke.sh`, e2e (no compose stack); CI `stack` runs them. The two message changes were
  not clicked through in a browser (they need a rate limit / a race); the pure helpers are tested.

### Decisions / deferred
- No new questions. Audit returns stay nearly empty; further progress needs owner answers (#199, #200, #201, #205, #12).

## Session 105 — 2026-12-07 — audits + test-only slices: ECPay merchant (#701), store guards (#702) (two slices)
PR: #703

No session PR was open (only dependabot's #252, TypeScript 7), no question has a new owner answer, and every open slice
(#219, #223, #226) is still blocked. Go and npm direct dependencies are current. Three Sonnet audits on new angles:
- DB indexes vs store queries (FKs, sweeps, paging tiebreakers, partial-index predicates): clean (`TestEveryForeignKeyIndexed` guards FKs);
- dates / time zones (frontend formatting, Taipei day boundaries, `Time` scalar): clean;
- test coverage per mutation / helper: no untested mutation; a few guards without a test of their own → #701, #702.
A Sonnet sub-agent built #702; #701 was built by hand.

### Shipped (one line per slice: area — what — key files)
- #701 backend — `ecpay/merchant_test.go`: `ParseEnv` case / whitespace / refusals, `CheckoutURL` falls back to stage for any Env
  but exactly `production`, `IsSandbox` catches each published ID / key / IV alone, `Check` refuses each malformed field.
- #702 backend — `store/moderation_internal_test.go` (`truncateRunes` rune-safe on CJK, `adminSearch` SQL / placeholders / LIKE
  escaping) and `store/users_rehash_test.go` (integration: a stale-hash `RehashPassword` leaves a newer hash; `PromoteToSeller`
  leaves ADMIN / SELLER alone). Each test was checked to fail when its guarded line is broken.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go build / vet / test; **Go integration tests ran locally** against PostgreSQL 16 (`scripts/test_db.sh`; prod is 17);
  tsc, lint, `npm test` (548), `npm run build`; compose config; check_brief.
- Not run here: `smoke.sh` and e2e (no compose stack started); CI `stack` runs them. No runtime code changed.

### Decisions / deferred
- Not filed: admin lists of users / shops / taken-down coffees sort without an index (admin-only, tiny); the `/api/locale` and
  auth route handlers have no unit test of their own (their helpers are unit-tested, the flows are covered by smoke / e2e).

## Session 104 — 2026-12-06 — one locale per visitor (#697) + 1280 px photo derivative (#698) (two slices)
PR: #700

No session PR was open (only dependabot's #252, TypeScript 7), and no question has a new owner answer. #697 and #698 (p3, stage-3)
were the only pickable slices; #219, #223 and #226 are still blocked. No new gaps worth a slice turned up, so two slices, not six.
A Sonnet sub-agent built #698; #697 was built by hand.

### Shipped (one line per slice: area — what — key files)
- #697 frontend — messages split into `lib/i18n/messages.{zh-TW,en}.ts`; `lib/i18n/core.ts` holds `t()` over a per-locale
  registry. `dict.ts` (server + tests) registers both; the root layout renders `components/i18n/LocaleMessages`, which loads
  `ZhTWMessages` or `EnMessages` through `next/dynamic`. A static import of both providers put both in the layout chunk
  (Turbopack groups a layout's client references), hence the dynamic import; Next preloads the rendered one in the HTML.
  Measured on `next start`: /login loads one ~32 KB locale chunk instead of a 70 KB chunk with both. 50 client modules (and
  the shared helpers they reach: plural, mapControls, CoffeeCard, CoffeeDetailView, AuthorBadge, dashboard/ui, localeForm,
  useLocale) import `core`. `tests/i18nBundle.test.mjs` walks the client import graph so nothing reaches `dict.ts` and only
  the providers import a messages file. `t()` falls back to the default locale, then the key, outside the provider.
- #698 cross-cutting — uploads of photos wider than 1280 px also store `<key>.mid.webp` (≤ 1 MB, counts in the daily budget).
  Only the original's URL is saved, so the key says whether a mid exists: `storage.NewMidKey` ends the random part with `m`
  (not a hex digit), and `thumbSrcSet` offers 640w / 1280w / 2000w only for such keys; old photos keep 640w / 2000w. The sweep
  treats a mid like a thumbnail via `ReferenceKey` / `Orphans`. GraphQL `ImageUploadInput.midByteSize` / `ImageUpload.mid`.
  Tests: `storage/mid_test.go`, `mediaclean/mid_test.go`, an integration case, `thumbnails.test.mjs`, smoke PUT + GET.

### Verification (what ran and passed; what was NOT tested and why)
- gofmt, go build / vet / test; tsc, lint, `npm test` (548), `npm run build`; compose config; check_brief.
- #697 by hand with Playwright on `next start`: both locales hydrate, the drawer reads in the right language, switching
  language with `router.refresh()` swaps the messages, and each locale's HTML references only its own chunk.
- Not run here (no Docker / Postgres): Go integration tests (incl. the new mid-size case), `smoke.sh`, e2e. CI `stack` runs them.

### Decisions / deferred
- A failed mid PUT leaves a 1280w candidate that 404s; `<Picture>`'s onError falls back to the original (same as thumbnails).
- Narrower photos get no mid and an unmarked key, since the original already serves 2x / 3x phones.

## Session 103 — 2026-12-06 — keyword-search index (#691) + audit fixes: /graphql no-store, backup locale, hero srcset (four slices)
PR: #699

No session PR was open (only dependabot's #252, TypeScript 7), and no question has a new owner answer. #691 (p3, stage-3) was the only
pickable slice; #219, #223 and #226 are still blocked. There were no direct Go or npm dependency updates. Five Sonnet audits covered
angles not taken before:
- text length units across frontend / Go / DB: clean;
- HTTP caching headers: found `/graphql` sends no `Cache-Control`;
- shell scripts: found the backup weekday depends on the locale;
- River jobs and sweeps: clean;
- frontend page weight: found the hero and banner load the full original, and the dictionary ships in both languages.
Sonnet sub-agents built #694, #695 and #696. #691 was built by hand.

### Shipped (one line per slice: area — what — key files)
- #691 backend — the keyword search uses a pg_trgm index. Migration 033 adds the `pg_trgm` extension, `coffee_search_text()` (a
  coffee's own text joined by U+001F, IMMUTABLE wrapper), a GIN trigram index on it, and one on `shops.name`. A word takes the
  indexed form when two things hold:
  - every alternative has a 3-letter / 3-digit run (`trigramSearchable`);
  - a capped probe finds < 5000 matches (`searchIndexCap`). Postgres keeps no statistics for values this wide, so it always guesses
    "rare".
  The indexed form looks up the word's shop / origin / variety / process ids first, so the planner ORs index scans. Other words
  keep a row-by-row filter, now one ILIKE instead of six. A word containing U+001F matches nothing, as before. Tests: an integration
  test sends every field through both paths, plus negative cases across fields; a mutation was checked to fail it. Unit tests cover
  `trigramSearchable` and the `where()` forms. Files: `internal/store/coffees.go`, `migrations/033_coffee_search_index.sql`,
  `scripts/migrate.sh` marker, `health.ExpectedMigration`, `docs/DEPLOY.md` (managed Postgres needs `pg_trgm`).
- #695 backend — `middleware.NoStore("/graphql")`, registered before CORS / limits, so preflights, 413s and refusals carry
  `Cache-Control: no-store` too. Router table test (`cmd/server/router.go`, `internal/middleware/headers.go`).
- #694 cross-cutting — `backup.sh` takes the stamp and the weekday from one `LC_ALL=C date` call, so the weekly `_sun` keep works on
  a zh_TW host. The self-test runs a backup under zh_TW variables.
- #696 frontend — `Picture` gets a `sizes` mode: `srcSet` = 640 px thumbnail + 2000 px original. It drops the srcSet and shows the
  original if the chosen candidate fails. The coffee hero and shop banner use it; `thumbSrcSet` has a table test (`lib/thumb.ts`,
  `components/ui/Picture.tsx`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test -race ./...` passed, including the integration tests against a fresh local **PostgreSQL 16**
  test DB (migrated to 033). A `pg_dump` / `pg_restore --single-transaction` round trip recreates both trigram indexes. Frontend
  `tsc`, lint, `npm test` (541 pass) and `next build` passed; so did `backup_selftest.sh` and `check_brief.sh`.
- #691 measurements come from a synthetic catalogue (80k coffees, 5k shops) on one machine. Results matched the old SQL on all 22
  test queries. Times for count + page:
  - selective words: 690–1400 → 2–140 ms;
  - broad / short words: 500–1000 → 300–650 ms.
  Multi-word queries with a broad word were 2–3× slower before the probe was added; now they are no slower than before.
- Not run: smoke and Playwright (no Docker daemon); CI's `stack` job runs them. #696 has no browser check or screenshots (no backend
  here; no visual change is intended), and the `onError` fallback is reasoned, not exercised.

### Decisions / deferred (anything the next session or the owner should know)
- Words with a two-character synonym (Kenya ↔ 肯亞, Huila ↔ 薇拉, 水洗) and words matching ≥ 5000 coffees still filter (~150 ms per
  word at 80k coffees). Meilisearch (#66) remains the long-term plan.
- #696 helps only DPR-1 screens and Chrome at 2×, because a 390 px phone at 3× needs ~1170 px: #698 (p3) adds a ~1280 px
  derivative.
- #697 (p3): ship one locale's dictionary (~10 KB gzipped per route).
- No new questions.

## Session 102 — 2026-12-06 — audit: catalogue query plans, auth test gaps (five slices)
PR: #693

No session PR was open (only dependabot's #252, TypeScript 7), and no question has a new owner answer. Nothing was pickable (#219,
#223, #226 blocked on #199 / #200 / #201); no direct Go / npm dependency had an update. Two Sonnet audits on angles not yet taken:
EXPLAIN ANALYZE of the store's hot SQL on a synthetic catalogue (100k coffees, 200k comments, 5k shops), and test quality (tests that
can't fail, untested security branches). Sonnet sub-agents wrote the tests and the two query changes; the sort join choice was reworked
by hand after the first version made filtered pages slower.

### Shipped (one line per slice: area — what — key files)
- #687 backend — table test: token parsing refuses alg none, HS512, no exp, another issuer, an empty subject, a refresh token without
  jti; expiry boundary ±1 s. Each case was checked to fail with its protection removed (`internal/auth/jwt_test.go`).
- #688 backend — `middleware.Auth` unit test: missing / Basic / bare Bearer / garbage / expired / refresh tokens stay anonymous, `next`
  always runs, never 401; `WithClaims(ctx, nil)` clears claims (`internal/middleware/auth_test.go`).
- #689 backend — the login timing equaliser's dummy hash is built by `mustDummyHash` (panics at init) and tested at `BcryptCost`.
- #690 backend — PRICE / MOST_DISCUSSED / MOST_SAVED: `ListCoffees` picks the join by its match count: grouped joins from 5000
  (counts) / 10000 (price) matches, per-coffee LATERAL below. Measured at 80k coffees: unfiltered 470–530 → 100–170 ms; shop / origin
  pages keep 1–10 ms (an all-grouped version took them to 40–80 ms). The integration sort test runs both kinds (`GroupedSortsForTest`).
- #692 backend — `SimilarCoffees` scores only the union of three index lookups (same origin, same process, shared lower-cased note;
  the only ways to reach score 2). Migration 032: `coffee_notes_lower()` (IMMUTABLE wrapper) + GIN index. ~500 → 95–300 ms at 80k
  coffees (a plain OR prefilter seq-scanned and was slower). Test per qualifying / non-qualifying path.

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test -race ./...` with the integration tests against a fresh local **PostgreSQL 16** test database
  (migrated to 032). Migration 032 applied over the seeded dev DB; a `pg_dump` / `pg_restore` round trip recreates its index.
  Frontend `tsc`, lint, `npm test` (539 pass) on the session start (no frontend change); `docker compose config`; `check_brief.sh`.
- Timings come from EXPLAIN ANALYZE on synthetic data on one noisy machine; the thresholds (5000 / 10000) are derived from them, not
  from production. Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them and the restore drill.

### Decisions / deferred (anything the next session or the owner should know)
- #691 (keyword search: a full filter per word, ~300 ms at 30k coffees) stays open at p3 / stage-3: Meilisearch (#66) is the plan; a
  trigram index or a capped count are the alternatives written in the issue. `PopularCoffees` (82 ms at 100k) and MOST_FOLLOWED shops
  were left as they are. Counter columns are the next step if the sorts need more. No new questions.

## Session 101 — 2026-12-05 — audit: dashboard save / reload races, API doc drift, metrics timeouts (five slices)
PR: #686

No session PR was open (only dependabot's #252, TypeScript 7), and no question has a new owner answer. Nothing was pickable (#219,
#223, #226 blocked on #199 / #200 / #201); no direct Go / npm dependency had an update. Three Sonnet audits on angles not yet taken
(Go concurrency / lifecycle / timeouts; client-side async lifecycle; the GraphQL contract schema ↔ resolvers ↔ frontend types), then a
fourth on the race class the second one found. The Go concurrency audit was clean apart from the metrics listener's timeouts.

### Shipped (one line per slice: area — what — key files)
- #681 frontend — shop logo / banner: Remove is locked while that slot's upload runs (`withFlag`, `onBusyChange`), so the two saves
  can't race and drop the photo just uploaded (`components/dashboard/ShopImages.tsx`).
- #682 frontend — coffee editor: once showing, an options reload takes only `variants` + `isPublished` (`afterReload`), so a photo
  saved meanwhile isn't replaced by the reload's older list (the next upload would then drop it on the server, as #665).
- #685 frontend — the editor's reloads are ordered (`reloadGuard`): an overtaken reload is dropped, one an option save / add / delete
  overtook is fetched again (it held the old price / stock); the details form leaves `isPublished` to the reloads.
- #683 backend — schema comments: `Coffee.updatedAt` doesn't move on stock-only changes (#290); `unfollowShop` on a suspended shop
  removes the follow and answers NOT_FOUND (#282). Generated code regenerated (comments only).
- #684 backend — the internal metrics listener sets ReadTimeout and IdleTimeout (idle keep-alives were held forever;
  `newMetricsServer`, `cmd/server`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test -race ./...` with the integration tests against a local **PostgreSQL 16** test database (on
  master before the slices; the follow / takedown integration tests and `cmd/server` again after). Frontend `tsc`, lint, `npm test`
  (539 pass), `next build`; `docker compose config`; `check_brief.sh`.
- Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them. The races are covered by pure-helper tests, not forced
  browser timing. No screenshots (no visual change: Remove shows its existing busy state).

### Decisions / deferred (anything the next session or the owner should know)
- `unfollowShop` keeps answering NOT_FOUND for a suspended shop (documented rather than changed; the frontend already treats it as
  done, #669). `onceLoader` caches a cancelled-context error for the rest of that one request (per-request loaders; left as is).
  No new questions.

## Session 100 — 2026-12-05 — dependency bumps, sitemap outage answer (three slices)
PR: #680

No session PR was open (only dependabot's #252, TypeScript 7, which typescript-eslint doesn't support yet), and no question has a new
owner answer (#552's one comment is a session's own note). Nothing was pickable (#219, #223, #226 blocked on #199 / #200 / #201).
`go list -m -u` and `npm outdated` showed updates dependabot hadn't opened; two Sonnet audits on angles not yet taken (time / dates /
time zones end to end; dropped or mis-handled errors in Go and server components). The time audit was clean; the errors audit found one.

### Shipped (one line per slice: area — what — key files)
- #677 backend — `golang.org/x/crypto` v0.59.0 → v0.60.0 (`backend/go.mod`).
- #678 frontend — `next` + `eslint-config-next` 16.4.6 → 16.5.0 (lock adds Next's optional `@next/safe-image-optimization-*` packages).
- #679 frontend — `/sitemap.xml` rethrows a failed catalogue fetch (500) instead of a 200 with only the static pages, so crawlers keep
  the previous sitemap during an outage (`app/sitemap.ts`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test ./...`, and `go test -race ./...` with the integration tests against a local **PostgreSQL 16**
  test database. Frontend `tsc`, lint, `npm test` (536 pass), `next build`, `npm audit --omit=dev` (0). `next start` with an
  unreachable API: `/sitemap.xml` 500 (error logged), `/robots.txt` 200. `docker compose config`; `check_brief.sh`.
- Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them (smoke checks the healthy sitemap).

### Decisions / deferred (anything the next session or the owner should know)
- Audit note not filed: the suspended-refresh path ignores a best-effort `RevokeUserRefreshTokens` error (tokens were already revoked
  at suspension). No new questions.

## Session 99 — 2026-12-05 — audit only: nothing to fix (no slices)
PR: #676

No session PR was open (only dependabot's #252), and no question has a new owner answer. Nothing was pickable (#219, #223, #226
blocked on #199 / #200 / #201). Four Sonnet audits on areas the last sessions hadn't covered: /map + /shops + /shops/[slug] pages and
helpers; SEO (sitemap, robots, every `generateMetadata`, Product / Store JSON-LD); migrations 001–031 vs `internal/store` (CHECKs vs
validation, FK actions on account deletion, triggers, indexes); open-a-shop + logo / banner / photo upload journeys end to end. All
four came back clean. `npm audit` (frontend prod deps, e2e) reports 0 vulnerabilities.

### Shipped (one line per slice: area — what — key files)
- None. No real defect was found, so nothing was invented.

### Verification (what ran and passed; what was NOT tested and why)
- On master: backend gofmt / vet / `go test ./...`; frontend `tsc`, lint, `npm test` (536 pass); `check_brief.sh`.
- Not run: integration tests, smoke, Playwright (no Docker daemon); govulncheck locally (CI's `security` job runs it).

### Decisions / deferred (anything the next session or the owner should know)
- Seen, not changed: a /shops card counts every published coffee (sold-out included) while the shop page's lineup header counts
  in-stock ones, so a fully sold-out shop reads "5 coffees" on the card and "0" on its page; the page explains it ("Nothing in stock
  right now…" + the archive count), so it was left as is. A reporter's `reports.note` stays (unlinked) after their account is deleted.
- Audits have now covered the whole codebase several times with clean returns: further progress needs owner answers (#199, #200,
  #201, #205). No new questions.

## Session 98 — 2026-12-04 — audit: logout offline, 404 title, smoke honesty (three slices)
PR: #675

No session PR was open (only dependabot's #252), and no question has a new owner answer. Nothing was pickable (#219, #223, #226
blocked on #199 / #200 / #201). Seven Sonnet audits on areas the last sessions hadn't covered: nginx / Dockerfiles / compose /
migrate.sh / env drift, BFF auth routes + CSP proxy, /admin UI + admin resolvers, DB indexes vs store queries, i18n + form labels,
frontend form limits vs backend validation, and tests that can't fail. Five came back clean. Each finding was checked in the code;
two were false (admin `deleteComment` already spends the write token before `requireAdmin`; a suspended account's refresh answers
401, not 403, so the BFF does clear its cookie). Three real ones became slices.

### Shipped (one line per slice: area — what — key files)
- #672 frontend — a logout POST that fails (offline, proxy error) left the readable `mc_s` hint, so the next page load refreshed and
  signed the user back in; AuthProvider now drops the hint itself when the handler didn't answer 2xx (`clearSessionHintCookie`,
  `lib/auth/token.ts`). The httpOnly refresh cookie is overwritten by the next sign-in and expires on its own.
- #673 frontend — the root 404 (`app/not-found.tsx`) titles itself "找不到這個頁面 / Page not found" with noindex
  (`errorPageMetadata`); before, the tab showed only the site name.
- #674 cross-cutting — smoke.sh printed "ok" for the `/_next/static` cache header without reading it when `BASE_URL` bypasses nginx;
  it now prints `skip`. Smoke also asserts the 404 title.

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test -race ./...` with the integration tests against a local **PostgreSQL 16** test database.
  Frontend `tsc`, lint, `npm test` (536 pass), `next build`; `next start` + curl: the 404 title in zh-TW and English, noindex.
  `docker compose config`; `check_brief.sh`; `bash -n scripts/smoke.sh`.
- Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them (incl. the new 404 title check). The offline logout was
  not reproduced in a browser; the helper is unit-tested.

### Decisions / deferred (anything the next session or the owner should know)
- Seen, not changed: the admin taken-down-coffees queue sorts by `removed_at` without an index (admin-only, low volume); native
  `minLength={8}` on password boxes counts UTF-16 units, so eight emoji are refused by the browser though the API accepts them
  (theoretical). Audit returns are now mostly clean: further progress needs owner answers (#199, #200, #201, #205). No new questions.

## Session 97 — 2026-12-04 — audit: dashboard save merges, flavour-note separators, comment "load more", tuning docs (six slices)
PR: #671

No session PR was open (only dependabot's #252), and no question has a new owner answer. Nothing was pickable (#219, #223, #226
blocked on #199 / #200 / #201). Five Sonnet audits (seller dashboard frontend, dataloaders / shop + coffee visibility backend, scripts /
compose / CI / backup docs, account + comments frontend, worker / sweeps / rate limits); the backend visibility, scripts and sweeps
audits came back clean. Real gaps became slices.

### Shipped (one line per slice: area — what — key files)
- #665 frontend — the coffee details form and the gallery (and the shop profile form and its logo / banner) merge only the fields they
  saved (`pickFields` / `omitFields`, `lib/dashboard/editorState.ts`): a slower details answer put back the old photo list, and the
  next upload then sent it and dropped a photo on the server. The shop page now merges into the current shop.
- #666 cross-cutting — `cleanFlavorNotes` refuses a note holding `,` `，` or `、` (the dashboard splits on them); `coffeeDetailsPatch`
  compares against the notes as the box shows them, so a stored comma note isn't rewritten by an unrelated save.
- #667 cross-cutting — DEPLOY.md "Tuning" table: range, default and the metric that says when to change `DB_*`, `RATE_LIMIT_*`,
  `MEDIA_CLEANUP_*` and the prune intervals; the sweep metric lists `cart_prune`.
- #668 frontend — a comment restore (after posting, or Back) that asks for fewer than a page and gets all of it no longer reads as the
  end and hides "load more" (`fetchedPageSize`, `lib/comments.ts`).
- #669 frontend — /account: NOT_FOUND from unfollow / unsave still removes the row (`removalDone`, `lib/saved.ts`); unfollowing a shop
  suspended after the list loaded deletes the follow and answers NOT_FOUND (#282).
- #670 frontend — the coffee page's "load more" counts deletes of loaded comments (`loadMoreOffset` / `loadMoreStale`, as #338) and
  drops removed ids from the page (`withoutRemoved`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test -race ./...` with the integration tests against a local **PostgreSQL 16** test database.
  Frontend `tsc`, lint, `npm test` (534 pass), `next build`; `docker compose config`; `check_brief.sh`.
- Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them. The races (#665, #670) are covered by pure-helper tests,
  not a forced browser timing. No screenshots (no visual change).

### Decisions / deferred (anything the next session or the owner should know)
- Flavour notes can't contain `,` `，` `、` (#666); stored rows aren't rewritten. A delete on the server-rendered first comment page
  while "load more" is in flight can still skip one comment until the refresh (#670 notes it). Legacy coffees missing #176's
  required details must be completed before the edit form saves (by design). No new questions.

## Session 96 — 2026-12-04 — audit: FK race codes, comment edit probing + reported edits, ECPay URL hosts, METRICS_ADDR (five slices)
PR: #664

No session PR was open (only dependabot's #252), and no question has a new owner answer. Nothing was pickable (#219, #223, #226
blocked on #199 / #200 / #201). Four Sonnet audits (ECPay + money / twfmt / config, frontend listing helpers + SEO pages, store
follows / saved / comments / users / reports / moderation, docs ↔ config drift); the listing helpers, money / twfmt and pagination /
count agreement came back clean. Real gaps became slices; #663 (cards' "from NT$" vs stock) was filed, then closed: the API's
`isAvailable` already means in stock (#456).

### Shipped (one line per slice: area — what — key files)
- #658 backend — `addComment` / `saveCoffee` / `followShop`: a foreign-key refusal is UNAUTHENTICATED only for the viewer's own
  row (`*_user_id_fkey`); a coffee or shop deleted between lookup and insert is NOT_FOUND (`errMissingReference`, `graph/helpers.go`).
- #659 backend — `updateComment` on someone else's comment answers NOT_FOUND like a missing one (as `deleteComment`), so ids can't be probed.
- #660 cross-cutting — an author can't rewrite a comment while a report on it is open (reports keep no copy of the text):
  `UpdateCommentBody` checks in the same statement → `ErrCommentReported` → CONFLICT on `reports`; the edit box says why
  (`comments.editReported`, `commentEditErrorKey`). Same text is still a no-op.
- #661 backend — ECPay checkout URLs need a host name (`https://:443/x` passed) and no `#fragment` (`httpsURL`).
- #662 cross-cutting — `.env.example` no longer sets an active `METRICS_ADDR=:9100`, which overrode the loopback default for an
  API run outside compose (compose sets `:9100` itself); DEPLOY.md names the default; the brief's axe count is 13 pages.

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test -race ./...` with the integration tests against a local **PostgreSQL 16** test database.
  Frontend `tsc`, lint, `npm test` (528 pass), `next build`; `docker compose config`; `check_brief.sh`.
- Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them. No browser check of the new edit message; no
  screenshots (no visual change). The #658 race is covered by a unit test of the mapping, not a forced concurrent delete.

### Decisions / deferred (anything the next session or the owner should know)
- Seen, not changed: a report created in the instant between `DeleteOwnComment`'s check and its commit can stay OPEN on a deleted
  comment (/admin shows it with no target; very unlikely); `parseTrade` refuses a raw `;` in a QueryTradeInfo reply (fails safe);
  DEPLOY.md lacks a tuning table for `DB_*`, `RATE_LIMIT_*`, `MEDIA_CLEANUP_*`. No new questions.

## Session 95 — 2026-12-03 — audit: admin prompt action flip, announced prompt errors, ECPay paid date, e2e ready waits, search caps (five slices)
PR: #657

No session PR was open (only dependabot's #252), and no question has a new owner answer. Nothing was pickable (#219, #223, #226
blocked on #199 / #200 / #201). Six Sonnet audits (cart backend + frontend, comments / reports / admin / ECPay backend, admin /
comments / i18n frontend, ops / compose / CI / e2e, i18n dictionary + data export, frontend ↔ backend validation parity); cart,
moderation backend, compose / nginx / scripts, the dictionary and the export came back clean. Real gaps became slices.

### Shipped (one line per slice: area — what — key files)
- #652 frontend — the admin user / shop suspend prompt sends the action it was opened for: after a stale refusal reloads the row
  (another admin acted), a second Confirm no longer sends the opposite action (`SuspendRow`, `AdminScreen.tsx`).
- #653 frontend — `ReasonPrompt` errors are announced (`Field`'s new opt-in `alertError` → `role="alert"`); focus stays on
  Confirm, so `aria-describedby` alone was silent. Covers admin actions and the comment takedown.
- #654 backend — `ParseNotification` refuses `RtnCode=1` with no `PaymentDate` (as `parseTrade` does); `CheckMacValue` breaks
  ties between keys equal but for case on the raw key (`internal/payments/ecpay`).
- #655 cross-cutting — the e2e a11y and 390 px layout scans wait for each client page's finished view (`READY` in `e2e/lib.mjs`;
  `loaded()` takes a label or a locator). The cart's "Loading your cart…" never matched the "Loading…" wait at all.
- #656 frontend — /admin user / shop search goes through `parseSearchParam` (the API refuses > 8 words or > 100 characters after
  NFKC); the public search inputs drop native `maxLength` (UTF-16 units: 50 emoji filled the box).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test -race ./...` with the integration tests against a local **PostgreSQL 16** test database.
  Frontend `tsc`, lint, `npm test` (528 pass), `next build`; `docker compose config`; `check_brief.sh`; `node --check` on the e2e files.
- Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them, including the new e2e ready waits. No screen-reader
  check of the announced prompt error; no screenshots (no visual change).

### Decisions / deferred (anything the next session or the owner should know)
- Seen, not changed: the client email check stays light (login must accept addresses stored before `normaliseNewEmail`; the
  server's `field=email` message is right); an author can still edit a comment with an open report (delete is refused, #630);
  the nav drawer test needs no hydration wait (the ☰ is a link until hydrated). No new questions.

## Session 94 — 2026-12-03 — audit: media sweep re-check, auth Origin refusal, account sign-out, JPEG stripping (six slices)
PR: #651

No session PR was open (only dependabot's #252), and no question has a new owner answer. Nothing was pickable (#219, #223, #226
blocked on #199 / #200 / #201). Four Sonnet audits (catalogue search / listing backend, uploads + worker + sweeps, auth / account
frontend, ops scripts + migrations); search, listing pagination, presigning, URL ownership, migrations and compose came back clean.
Real gaps became slices; #647–#649 were built by a Sonnet sub-agent in a worktree and reviewed here.

### Shipped (one line per slice: area — what — key files)
- #645 backend — the orphan image sweep re-checks each batch of 100 planned deletes against the database just before deleting, so
  an old upload saved while the listing ran is kept (`Result.Rescued`, logged) (`internal/mediaclean`).
- #646 cross-cutting — the BFF's Origin refusal (site opened on another host name) is 403 FORBIDDEN with field `origin`: login no
  longer says "suspended", delete account no longer says "you own a shop", refresh treats it as signed out instead of retrying
  every minute (`route.ts`, `lib/errors.ts`, `lib/auth/token.ts`, `lib/auth/account.ts`).
- #647 frontend — Log out from the drawer on /account goes home, not to /login?next=/account (`AuthContext.signedOut`,
  `accountLoginRedirect`); an offline logout no longer leaves an unhandled rejection (`NavMenuList`).
- #648 frontend — "Password changed" clears when a password field is edited; the delete-account error clears on typing.
- #649 frontend — `stripJpeg` walks the whole file: APPn / COM between progressive scans are dropped, and an FF D9 inside a header
  payload no longer truncates; no EOI → fallback re-encode (`lib/dashboard/stripMetadata.ts`).
- #650 cross-cutting — `test_db.sh` refuses an ADMIN_URL with no database path; `reference_gaps.sh` reports psql's connection
  error instead of "no reference seed".

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test -race ./...` with the integration tests against a local **PostgreSQL 16** test database.
  Frontend `tsc`, lint, `npm test`, `next build`; `docker compose config`; `check_brief.sh`; both scripts run against good / bad URLs.
- Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them. No browser check of the drawer sign-out or a
  cross-host login; no screenshots (no visual change).

### Decisions / deferred (anything the next session or the owner should know)
- Seen, not changed: `search.Phrases` joins split spellings of one-word members on purpose ("Yirga Cheffe"), so "ro se" → Rose
  too; the sweep's "nothing referenced" refusal also blocks a tiny bucket whose only old images are orphans (safety over
  tidiness); stock-hold expiry (River job) belongs to the checkout work waiting on #205. No new questions.

## Session 93 — 2026-12-03 — audit: PORT validation, previous account's toggles, dashboard focus and stale errors (five slices)
PR: #644

No session PR was open (only dependabot's #252: typescript-eslint 8.74 still caps TypeScript below 6.1), and no question has a new
owner answer. Nothing was pickable (#219, #223, #226 blocked on #199 / #200 / #201). Five Sonnet audits (seller write paths backend,
seller dashboard frontend, server / worker / config / rate limits / loaders, coffee + shop pages / JSON-LD / sitemap, coffee and
shop client components); the backend seller paths and the server-rendered pages came back clean. Real gaps became slices; the four
frontend ones were built by a Sonnet sub-agent and reviewed here.

### Shipped (one line per slice: area — what — key files)
- #639 backend — `Config.ListenPort` refuses a PORT that isn't 1–65535 digits (`abc`, `:4000`, `0` passed and failed only at
  ListenAndServe); METRICS_ADDR vs PORT compared as numbers (`04000` vs `:4000`); the server listens on the parsed port.
- #640 frontend — save / follow toggles and the home following feed go back to the anonymous state on sign-out, so the next
  account in the tab never sees the previous one's "Saved" / count / feed (`ownValueOnStatus` in `lib/retry.ts`).
- #641 frontend — option row and shop profile Save use `aria-disabled` (focus stays, #423), "Saved" regions always mounted,
  adding an option announces "Option added" (`VariantManager`, `ShopProfileForm`).
- #642 frontend — new-coffee option rows have stable keys; Remove focuses the nearest row (or "Add option"), Add focuses the new
  row (`lib/dashboard/optionRows.ts`, `NewCoffeeForm`).
- #643 frontend — a successful upload clears the gallery / shop-image error; reorder, delete and load more clear a publish error
  (`CoffeeGallery`, `ShopImages`, `Dashboard`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test ./...` with the integration tests against a local **PostgreSQL 16** test database.
  Frontend `tsc`, lint, `npm test` (520 pass), `next build`; `docker compose config`; `check_brief.sh`.
- Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them. Focus / live-region changes are covered by helper and
  source tests, not a screen reader or a browser; no 390 / 1440 px screenshots (no visual change beyond `opacity-50` on Save).

### Decisions / deferred (anything the next session or the owner should know)
- Seen, not changed: an owner can still edit a taken-down coffee (errors.go lists only publish / duplicate / delete as blocked);
  /coffees comment "more" can need one extra click after deleting a loaded comment; requests with no parseable client IP share
  one rate-limit key (only reachable over a unix socket). Next 16.5.0 is a day old; left for dependabot. No new questions.

## Session 92 — 2026-12-02 — audit: cart prune race, reported comments, admin edits audited (ten slices)
PR: #638

No session PR was open (only dependabot's #252), and no question has a new owner answer. Nothing was pickable (#219, #223, #226
blocked on #199 / #200 / #201). Four audits (cart + holds backend, cart / admin / map frontend, moderation + reports + export,
home / shops / account / i18n frontend); map, i18n parity, export and admin authorisation came back clean. Real gaps became slices;
the five frontend ones were built by a Sonnet sub-agent in a worktree and reviewed here.

### Shipped (one line per slice: area — what — key files)
- #628 backend — the 90-day cart prune deleted a line a buyer refreshed while the DELETE waited on its row lock (only the outer
  WHERE is re-checked); the age test is now on the outer statement; concurrent integration test (`store/cart.go`).
- #629 backend — `ReserveLines` sent the raw id (`urn:uuid:…` → Postgres 22P02 → NOT_FOUND); `holdOrder` returns canonical ids.
- #630 backend + frontend — the author can't delete a comment with an open report (CONFLICT, field `reports`; row says why);
  account deletion settles those reports instead of leaving them on nothing (`DeleteOwnComment`, `DeleteUser`, `CommentForm`).
- #631 backend — `suspendUser`'s shop cascade now closes the shop's open reports like `suspendShop` (#610).
- #632 cross-cutting — admin writes to someone else's shop through seller mutations record `ADMIN_EDIT` (reason = mutation name) in
  the write's transaction (`shopWrite`, `LockShopForWrite` returns the owner); new `AuditAction` value + /admin labels.
- #633 frontend — Add to cart says "sold out" (not "already in your cart") when an add finds no stock; the message takes focus.
- #634 frontend — `cartStore` has a write version; the mount-time cart fetches in AddToCart / CartLink can't overwrite a newer add.
- #635 frontend — /cart keeps focus after "Accept new price" and after a refused write drops the line; the status line is always
  mounted and says the cart is empty after the last removal (`cartUi.ts`).
- #636 frontend — a moderation action refused because the row changed (NOT_FOUND / state BAD_USER_INPUT) reloads the /admin lists.
- #637 frontend — sign-up with site data blocked: reading `sessionStorage` threw after the account was created; `sessionStore()`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test ./...` with the integration tests against a local **PostgreSQL 16** test database; the
  #628 test failed before the fix. Frontend `tsc`, lint, `npm test` (514 pass), `next build`; `docker compose config`;
  `check_brief.sh`.
- Not run: smoke, Playwright (no Docker daemon); CI's `stack` job runs them. The focus / live-region changes are covered by
  helper and source tests, not a screen reader.

### Decisions / deferred (anything the next session or the owner should know)
- Reported comments follow the coffee rule (#282): kept for the admin. Account deletion is never blocked by a report (anyone can
  file one), so it settles them. Seen, not changed: /account hash links don't scroll after auth loads; /shops canonical drops
  `sort`; CartView's own mount fetch still writes unconditionally (it renders from its own load). No new questions.

## Session 91 — 2026-12-02 — audit: auth clock skew, S3 upload origin in the CSP, IPv6 limits in nginx (seven slices)
PR: #627

No session PR was open (only dependabot's #252: TypeScript 7 still waits on typescript-eslint), and no question has a new owner
answer. Nothing was pickable (#219, #223, #226 blocked on #199 / #200 / #201). Six audits (auth + BFF, comments / saves / account,
image uploads, listings / search / SEO, scripts / CI / backups, rate limits / client IP / CSP); comments and account came back
clean. Go and npm direct dependencies are current. Real gaps became slices.

### Shipped (one line per slice: area — what — key files)
- #620 cross-cutting — DEPLOY.md's Postgres upgrade restored into a migrated volume (restore.sh refuses); now empties `public`
  first; BACKUP.md's empty-schema command reads `$POSTGRES_USER` / `$POSTGRES_DB` like CI.
- #621 frontend — `parseSearchParam` NFKC-normalises before the 100-character cap, so `㍻` / `ﷺ` pastes no longer get
  BAD_USER_INPUT and the error page (`coffeeQuery.ts`).
- #622 frontend — the BFF sends `expiresInMs` and AuthProvider sets `expiresAt` on the browser's clock (`localExpiry`); a clock
  14+ min fast refreshed every 5 s per tab (`route.ts`, `AuthProvider.tsx`, `token.ts`).
- #623 frontend — `/api/auth/refresh` without the refresh cookie clears `mc_s` too (it kept calling refresh for 7 days).
- #624 cross-cutting — `scripts/rewrite_media_urls.sql` (+ CI self-test on a copy of the seeded DB) moves saved image URLs to a
  new `MEDIA_PUBLIC_URL`; without it galleries can't be saved and old links fall outside `img-src`; DEPLOY.md section.
- #625 frontend — compose passes `S3_ENDPOINT` as `UPLOAD_URL`; the CSP adds its origin to `connect-src` (and `img-src` when
  `MEDIA_URL` is empty), so a bucket on an S3 provider's host can take uploads (`csp.ts`, `proxy.ts`).
- #626 cross-cutting — nginx `limit_req` keys on a `map` giving IPv6 clients their /64 in one canonical spelling (IPv4 as is);
  test runs the regexes over 20,000 addresses printed like `ngx_inet6_ntop` (`nginx.conf`, `nginxLimitKey.test.mjs`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test ./...` with the integration tests against a local **PostgreSQL 16** test database.
  Frontend `tsc`, lint, `npm test` (508 pass), `next build`; `docker compose config`; `check_brief.sh`. The media rewrite
  self-test ran locally (and was checked to fail on a broken prefix match).
- Not run: smoke, Playwright, `nginx -t` (no Docker daemon here); CI's `stack` job starts nginx with the new map. #625 with a
  real separate-origin bucket is untested (no such provider here); #622 is covered by helper / source tests, not a browser.

### Decisions / deferred (anything the next session or the owner should know)
- A media base change is handled by rewriting stored URLs, not by loosening `checkMediaURL`: old URLs would fail the CSP anyway.
- Seen, not changed: nginx's 429 has no Retry-After (frontend handles it, #214); `/api/*` responses lack nosniff (JSON only).
  No new questions.

## Session 90 — 2026-12-02 — audit: stale option stock, mid-save typing, production S3 / DB URLs (seven slices)
PR: #619

No session PR was open (only dependabot's #252: TypeScript 7 still waits on typescript-eslint), and no question has a new owner
answer. Nothing was pickable (#219, #223, #226 blocked on #199 / #200 / #201). Five audits (public shop / coffee reads, frontend
i18n + rule 10, ops / compose / config, seller write mutations, seller dashboard); public reads and seller-write authorisation
came back clean. Real gaps became slices.

### Shipped (one line per slice: area — what — key files)
- #612 cross-cutting — tailwind-merge 3.7.3 (frontend), Playwright 1.65.2 (e2e).
- #613 frontend — zh-TW password hint / error said 英數 (letters and digits only); the API takes any characters. Dead `brew.OMNI`
  key removed; test in `password.test.mjs`.
- #614 cross-cutting — `Validate` refuses a postgres:// DATABASE_URL a password broke ('/', '?', '#', bad '%'), naming
  POSTGRES_PASSWORD without echoing it; `.env.example` + DEPLOY.md: generate it with `openssl rand -hex 32` (`config.go`).
- #615 backend — production with uploads on refuses an http / localhost `S3_ENDPOINT` or `MEDIA_PUBLIC_URL` (the dev default
  signed uploads for localhost and saved dead image links); `S3_INTERNAL_ENDPOINT` stays free (`checkMediaOrigins`).
- #616 frontend — option rows kept mount-time stock after a reload, so an untouched row went dirty and a save sent the old
  stock with the new `expectedStock`, restoring sold bags; boxes now follow the stored value unless edited (`followStored`);
  an 11th option says "at most 10" and reloads (`VariantManager.tsx`, `variantSave.ts`).
- #617 frontend — coffee details save replaced the draft with the server copy, losing typing done in flight
  (`mergeSavedDraft`, `draftMerge.ts`).
- #618 frontend — Publish used native `disabled` and never refocused the row; now `pending` + `focusRowToggle`, ConfirmButton
  `rowToggle` (`Dashboard.tsx`, `ConfirmButton.tsx`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test ./...` with the integration tests against a local **PostgreSQL 16** test database
  (`scripts/test_db.sh`). Frontend `tsc`, lint, `npm test` (499 pass), `next build`; `check_brief.sh`.
- Not run: `docker compose config`, smoke, Playwright (no Docker here); CI's `stack` job runs them. The dashboard fixes are
  covered by pure-helper / source tests, not a browser run. #618's source test landed in #617's commit (fails at that commit
  alone, passes at the head).

### Decisions / deferred (anything the next session or the owner should know)
- Seen, not changed: `duplicateCoffee` copies a pre-#176 coffee missing required details, or pre-#358 NT$0 options, and
  `publishCoffee` checks only for an option. Only rows stored before those rules can hit it and there is no production database
  yet (#199), so no slice; revisit if legacy data is ever imported. No new questions.

## Session 89 — 2026-12-01 — audit: ECPay callback ports, reports closed by direct takedowns (two slices)
PR: #611

No session PR was open (only dependabot's #252: TypeScript 7 still waits on typescript-eslint, which allows < 6.1), and no
question has a new owner answer. Nothing was pickable (#219, #223, #226 blocked on #199 / #200 / #201). Four audits (ECPay package
+ config, cart backend + frontend, sweeps / River worker, moderation / reports / `/admin`) found no wrong results; two real gaps
became slices. Go and npm direct dependencies are current (Playwright 1.65.2 is left to dependabot).

### Shipped (one line per slice: area — what — key files)
- #609 backend — `CheckoutForm` refuses a ReturnURL / PaymentInfoURL with an explicit port other than 443 (ECPay posts server
  callbacks to 80 / 443 only); browser redirects keep any port; `docs/DEPLOY.md` says so (`ecpay/checkout.go`).
- #610 backend — deleting someone's comment, `adminUnpublishCoffee` and `suspendShop` close the target's OPEN reports as ACTIONED
  in the takedown's transaction (`store.ActionReportsOn`, `graph/moderation.go`, `schema.resolvers.go`); new integration test
  `takedown_reports_integration_test.go`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet; `go test -race ./...` with the integration tests against a local **PostgreSQL 16** test database
  (`scripts/test_db.sh`, migrations 001–031). Frontend `tsc`, lint, `npm test` (491 pass), `next build`; `check_brief.sh`.
- Not run: `docker compose config`, smoke, Playwright (no Docker in this container); CI's `stack` job runs them. The port rule
  follows ECPay's documentation from memory (developer site not reachable from here).

### Decisions / deferred (anything the next session or the owner should know)
- Closing reports on a direct takedown writes no extra audit row: the takedown's own row (DELETE_COMMENT / UNPUBLISH_COFFEE /
  SUSPEND_SHOP) records it, and `handled_by` names the admin. Reinstating a shop or restoring a coffee reopens nothing.
- Seen, not changed: a comment its author deletes leaves its reports open ("target gone", dismissable); `adminUnpublishCoffee` on an
  archived coffee answers "already taken down". No new questions.

## Session 88 — 2026-12-01 — ECPay trade query, ATM / CVS payment info, deploy notes (three slices)
PR: #608

No session PR was open (only dependabot's #252), and no question has a new owner answer. Nothing was pickable (#219, #223,
#226 blocked on #199 / #200 / #201). Go and npm direct dependencies are current (TypeScript 7 still waits on typescript-eslint,
8.74 allows < 6.1). Real gaps found and opened as slices: two more ECPay pieces every order design needs whatever #205 decides,
and the deploy guide, which didn't mention the `ECPAY_*` settings.

### Shipped (one line per slice: area — what — key files)
- #605 backend — `Merchant.QueryTrade`: signed QueryTradeInfo/V5 request (MerchantID, MerchantTradeNo, TimeStamp), 15 s timeout,
  64 KB reply cap; reply verified (CheckMacValue, our merchant, that trade), TradeStatus → unpaid / paid / failed, amount and
  dates parsed; form helpers shared with `ParseNotification` (`ecpay/query.go`, `notify.go`).
- #606 backend — `Merchant.ParsePaymentInfo`: the PaymentInfoURL 取號結果 for ATM (bank code + virtual account, deadline = end of
  that day), CVS code and barcodes, issued only on RtnCode 2 / 10100073; `Checkout.PaymentInfoURL` / `OrderResultURL` (https,
  signed when set) (`ecpay/paymentinfo.go`, `checkout.go`).
- #607 cross-cutting — `docs/DEPLOY.md`: checklist line + "Payments (ECPay)" (settings, what production refuses, public https
  callbacks from `SITE_URL`, HashKey / IV rotation).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test ./...`; the `ecpay` package with `-race` (QueryTrade against an `httptest` server).
  `check_brief.sh`.
- Not run: integration tests, frontend checks, smoke / Playwright (no Docker here; nothing outside `internal/payments/ecpay`
  and docs changed); CI runs them all. ECPay's developer site isn't reachable from this container, so the QueryTradeInfo and
  PaymentInfo field names / codes follow ECPay's documented API from memory, not a live call; check them against the stage
  servers when the callback routes are built.

### Decisions / deferred (anything the next session or the owner should know)
- A paid trade from QueryTradeInfo without a PaymentDate is refused (retry later) rather than trusted.
- The checkout page, ReturnURL / PaymentInfoURL routes and the `payments` tables still wait on #205. No new questions.

## Session 87 — 2026-12-01 — ECPay groundwork that #205 doesn't change, frontend bumps (four slices)
PR: #604

No session PR was open (only dependabot's #252), and no question has a new owner answer (#552's only owner-account comment is a
session's). Nothing was pickable (#219, #223, #226 blocked on #199 / #200 / #201). Real gaps found and opened as slices: eslint /
tailwind-merge patch releases, and the ECPay pieces every order design needs whatever #205 decides (the platform is one ECPay
merchant either way): merchant settings, the signed checkout request, the verified payment notification.

### Shipped (one line per slice: area — what — key files)
- #600 frontend — eslint 10.15 → 10.16 (lockfile; range stays `^10`), tailwind-merge 3.7.1 → 3.7.2 (`frontend/package*.json`).
- #601 cross-cutting — `ECPAY_MERCHANT_ID` / `ECPAY_HASH_KEY` / `ECPAY_HASH_IV` (all or none = payments off) + `ECPAY_ENV`
  (stage / production) in `config.Load`, compose and `.env.example`; `Config.ECPay()`; production refuses ECPay's published test
  merchants (any of their IDs / keys / IVs) and the stage env (`ecpay/merchant.go`, `config.go`).
- #602 backend — `ecpay.NewTradeNo` (20 chars from `crypto/rand.Text`) and `Merchant.CheckoutForm`: amount NT$1–Max, trade number,
  line names joined by `#` (`#` in a name → `＃`, cut at 400 characters with `…`), TradeDesc ≤ 200, https Return / ClientBack URLs,
  date in Taipei time, ChoosePayment ALL, signed (`ecpay/checkout.go`).
- #603 backend — `Merchant.ParseNotification(url.Values)`: CheckMacValue, our MerchantID, no repeated fields, TradeAmt as
  `money.TWD`, PaymentDate in Taipei; `Paid` = RtnCode 1 and not `SimulatePaid`; `ecpay.AckOK` (`ecpay/notify.go`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet; `go test -race ./...` with the integration tests against a local **PostgreSQL 16** test database
  (`scripts/test_db.sh`, migrations 001–031): all green. Frontend `tsc`, lint, `npm test` (491 pass), `next build`;
  `check_brief.sh`; compose file parsed as YAML.
- Not run: `docker compose config`, smoke, Playwright (no Docker in this container); CI's `stack` job runs them. The ECPay code was
  not run against ECPay's stage servers (no handler posts to them yet); the signature matches ECPay's documented example (#378).

### Decisions / deferred (anything the next session or the owner should know)
- Payments are off unless all three ECPay values are set; the sandbox merchant is documented (commented) in `.env.example`.
- The checkout page, the ReturnURL handler and the `payments` / `payment_events` tables still wait on #205. No new questions.

## Session 86 — 2026-11-30 — golang-jwt v5.4.0 (one slice)
PR: #599

No session PR was open (only dependabot's #252), and no question has a new owner answer (#552's only comment is a session's).
Nothing was pickable (#219, #223, #226 stay blocked on #199 / #200 / #201). Checked for real gaps: npm direct dependencies
(frontend, e2e) are current; #252 still waits on typescript-eslint (8.x allows typescript < 6.1); compose / Dockerfile images are
covered by dependabot. The one real gap: `golang-jwt/jwt/v5` v5.4.0, the only direct Go dependency behind its latest. One slice.

### Shipped (one line per slice: area — what — key files)
- #598 backend — `github.com/golang-jwt/jwt/v5` v5.3.1 → v5.4.0 (`backend/go.mod`, `go.sum`); no code change needed.

### Verification (what ran and passed; what was NOT tested and why)
- Backend gofmt / build / vet / `go test ./...`; integration tests against a local **PostgreSQL 16** test database
  (`scripts/test_db.sh`, migrations 001–031): every package passed with `-race` except `graph`, which ran past Go's 10-minute
  default under `-race` on this container's CPU and passed in 54 s without it; CI's `-race` run is the check of record.
  `check_brief.sh`, `docker compose config --quiet`.
- Not run: frontend checks, smoke / Playwright (no Docker here; frontend unchanged); CI runs them all.

### Decisions / deferred (anything the next session or the owner should know)
- No new questions; the remaining work is gated on owner answers (#199, #200, #201, #205, #12).

## Session 85 — 2026-11-30 — roadmap brought up to date (one slice)
PR: #597

No session PR was open (only dependabot's #252), and no question has a new owner answer (the latest owner-account comments
are sessions'). Nothing was pickable. Checked for real gaps: Go and npm direct dependencies are all at their latest; #252
(TypeScript 7) still waits on typescript-eslint (8.x allows typescript < 6.1); last session's `lib/gqlClient.ts` reviewed (no
defect: no document uses fragments, the API names operations from the document anyway). The one real gap was
`docs/ROADMAP.md`, which still described 2026-11-10 (no backups, no migrations on live data, no admin screen). One slice.

### Shipped (one line per slice: area — what — key files)
- #596 cross-cutting — `docs/ROADMAP.md`: current "Where the project stands" with the four owner gates, done markers on M1–M5,
  M5's groundwork + cart rows done, decisions table lists the open questions (#197 dropped; #306, #292, #307, #552, #93 added),
  stale bullets (data export, synonyms, reference shops) updated.

### Verification (what ran and passed; what was NOT tested and why)
- `check_brief.sh`, `docker compose config --quiet`; backend gofmt / build / vet / `go test ./...` (code unchanged).
- Not run: frontend checks, integration tests, smoke / Playwright: no code changed (docs only); CI runs them all.

### Decisions / deferred (anything the next session or the owner should know)
- No new questions; the remaining work is gated on owner answers (#199, #200, #201, #205, #12).

## Session 84 — 2026-11-30 — frontend dependencies: own GraphQL client, TypeScript 6, @types (three slices)
PR: #595

No session PR was open (only dependabot's #252, #316, #591), and no question has an owner answer (#552's only comment is a
session's). Nothing was pickable. The real gap was the frontend's blocked dependency PRs: #316 (graphql 17) can never pass
because graphql-request@7.4.0, the latest, pins graphql 14–16; #252 (TypeScript 7) fails because typescript-eslint@8.74 allows
typescript < 6.1. Three slices, opened as issues and shipped; no busywork beyond them.

### Shipped (one line per slice: area — what — key files)
- #592 frontend — `lib/gqlClient.ts`: POST `{query, variables, operationName}` (name read by a regex, so metrics / Sentry keep it),
  a 200 with `errors` throws (#361), non-2xx throws `GraphQLRequestError` with status / headers / parsed errors (none for nginx's
  HTML 429 / 502), a non-JSON 200 and network / timeout errors read as UNAVAILABLE. `toApiError` matches the new class;
  `graphql` + `graphql-request` removed; `tests/gqlClient.test.mjs` (8 cases). Classes use plain fields, not parameter properties,
  because `npm test` loads `.ts` with Node's type stripping.
- #593 frontend — TypeScript 6.0.3 (bridge to 7); no tsconfig deprecations reported.
- #594 frontend — @types/leaflet 1.9.23, @types/node 26.6.11, @types/react 19.3.3 (dependabot #591).

### Verification (what ran and passed; what was NOT tested and why)
- Frontend: `npm ci`, tsc, lint, `npm test` (491), `next build` after each slice.
- Live: the new client against the real Go API (local **PostgreSQL 16**, migrations 001–031, `seed_dev.sql`): data, a 400
  validation error, a coded 200 error (UNAUTHENTICATED), RATE_LIMITED with `retryAfter` (register limit 2/h), a refused
  connection (TypeError → UNAVAILABLE); `/metrics` labelled the operation by the name the client sent.
- Backend (unchanged): gofmt, build, vet, `go test ./...`; `check_brief.sh`.
- Not run here: `docker compose up` + smoke / Playwright (no Docker daemon); CI `stack` runs them, including the browser
  journeys that sign in, add to cart and comment through the new client.

### Decisions / deferred (anything the next session or the owner should know)
- #316 closed as not needed (no `graphql` package any more). #252 stays open until typescript-eslint allows TypeScript 7.
- No new questions; the remaining work is gated on owner answers (#199, #200, #205, #12, #201).

## Session 83 — 2026-11-29 — dependency bumps dependabot left open (one slice)
PR: #590

No session PR was open (only dependabot's), and no question has been updated since 2026-11-27 (no owner answers). Nothing was
pickable. Sessions 81–82's audits came back nearly empty, so instead of a fourth round this session took a real gap: six
minor / patch dependabot PRs had sat open for weeks (sessions only merge their own PR), and #518 alone would have let compose
and CI run different postgres / seaweedfs images. One slice; no busywork.

### Shipped (one line per slice: area — what — key files)
- #589 cross-cutting — tailwind-merge 3.7.1, axe-core 4.14.1, setup-go v7.1.0, pgx 5.13 + x/crypto / text / sync / sys,
  node 26.13.1, postgres 17.12, meilisearch v1.58, seaweedfs 4.55, nginx 1.31.10 (from #314, #315, #516–#519); `ci.yml`
  (postgres service, seaweedfs start) and `migrate.sh` now name compose's tags; `backup.Dockerfile` pins `alpine:3.24.4`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go mod verify`, `go test ./...`; `go test -race ./...` against `scripts/test_db.sh` on a local
  **PostgreSQL 16** cluster (CI uses 17.12). Locally `graph` takes ~11 min under `-race` (53 s without), past `go test`'s
  default 10-min timeout: pass `-timeout 30m` here. CI's run (same command) finishes in time.
- Frontend: `npm ci`, tsc, lint, `npm test` (483), `next build`; `check_brief.sh`, `docker compose config`.
- Not run here: image builds, `docker compose up` + smoke / Playwright (no Docker daemon, and the Alpine / Docker Hub hosts are
  outside this session's network policy). CI `stack` builds every image, including the backup image (alpine 3.22 → 3.24,
  `postgresql17-client`) that the restore drill uses.

### Decisions / deferred (anything the next session or the owner should know)
- The majors stay open as dependabot PRs: #252 (TypeScript 7) and #316 (graphql 17) each need their own slice and review.
- No new questions; the remaining work is gated on owner answers (#199, #200, #205, #12, #201).

## Session 82 — 2026-11-29 — audit: DB limits for slug, flavour notes and photo lists (one slice)
PR: #588

No session PR was open (only dependabot's), and there were no owner answers (#552's only comment is a session's). With no
pickable slice, three Sonnet audits covered areas the last sessions hadn't: DB CHECKs against the Go validators and the frontend
form limits; i18n coverage and error-code copy; and the worker, River and periodic sweeps. None found a defect. The constraints
audit did find three caps that only Go enforced, a gap against #217's rule that the DB holds every text limit, and that became
the one slice. I shipped one slice rather than invent busywork.

### Shipped (one line per slice: area — what — key files)
- #587 backend — migration 031: `shops_slug_length` (3–48), `shops_logo_url_length` / `shops_banner_url_length` (≤ 2048),
  `coffees_flavor_notes_limit` (≤ 10 notes, each 1–30) and `coffees_image_urls_limit` (≤ 8, each ≤ 2048). Per-element checks
  go through an IMMUTABLE `text_items_within()`. Also a `migrate.sh` marker for 031, `health.ExpectedMigration` bumped, and a
  table-driven `TestListAndSlugLimits` with each edge accepted and one step past it refused (23514 + constraint name).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against `scripts/test_db.sh` on a local **PostgreSQL 16** cluster (CI uses
  17). The new test failed on the 030 schema (10 refusals missing) and passes on 031.
- Seed data: `seed_dev.sql`, `seed_reference.sql` (159 coffees, unchanged) and `reference_selftest.sql` load on 031;
  `migrate_selftest.sh` (31 markers) passes; a `pg_dump` → `psql` restore of the seeded DB succeeds with the function-backed CHECKs.
- Frontend (unchanged): tsc, lint, `npm test` (483), `next build`; `check_brief.sh`, `docker compose config`.
- Not run here: `docker compose up --build` + smoke / Playwright (no Docker daemon); CI `stack` covers them, including the
  encrypted restore drill.

### Decisions / deferred (anything the next session or the owner should know)
- No new questions. The audits keep coming back empty; the remaining work is gated on owner answers (#199, #200, #205, #12, #201).
- Coffee slugs have no length CHECK: they're built from the 120-character name by `slugify` plus a suffix, and no API caps them.

## Session 81 — 2026-11-29 — audit: urn:uuid: IDs refused before SQL (one slice)
PR: #586

No session PR open (only dependabot's), no owner answers (#552's only comment is a session's). No pickable slice, so three Sonnet
audits (backend store / resolvers / auth; frontend pages + lib; ops scripts, compose, worker, CI) looked for real defects. The
frontend and ops audits confirmed none; the backend one found one, verified here by a failing integration test before the fix.
Shipping one slice rather than inventing busywork.

### Shipped (one line per slice: area — what — key files)
- #585 backend — `isUUID` refuses the `urn:uuid:` spelling (`uuid.Parse` takes it, Postgres' `uuid` type does not), so every ID
  argument gets `BAD_USER_INPUT` with its field; `reorderShopCoffees` passes canonical IDs to `SetShopPositions` (it returned
  `INTERNAL` for `urn:uuid:<own coffee>`). `TestIsUUID`, `TestCanonicalUUID` updated, reorder integration case "urn spelling".

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, `go test -race ./...` against `scripts/test_db.sh` on a local **PostgreSQL 16**
  cluster (no Docker here; CI uses 17). The new reorder case failed with INTERNAL before the fix and passes after.
- Frontend (unchanged): tsc, lint, `npm test`, `next build`; `check_brief.sh`, `docker compose config`.
- Not run here: `docker compose up --build` + smoke / Playwright (no Docker daemon); CI `stack` covers them.

### Decisions / deferred (anything the next session or the owner should know)
- No new questions. The audits are finding little now: the remaining work is gated on owner answers (#199, #200, #205, #12, #201).

## Session 80 — 2026-11-28 — audit fixes: cart state + a11y, refresh race, compose redeploys, CI on master (seven slices)
PR: #584

No session PR open (only dependabot's), no owner answers (#552's only comment is a session's). No pickable slice, so three Sonnet
audits (backend, frontend, cross-cutting) looked for real defects; seven were confirmed in the code and filed as #578–#583 (+ #581).
Left out on purpose: the dead `UpdateCoffeeParams.ClearVariety` (harmless), `ResolveReport` closing a report on an already-archived
coffee as ACTIONED (cosmetic), `seaweedfs.sh` not escaping hand-picked dev secrets, `branch-cleanup.yml`'s manual mode keeping
squash-merged branches (this repo merges with merge commits).

### Shipped (one line per slice: area — what — key files)
- #578 frontend — `forgetCartOnUserSwitch()` (`lib/cartStore.ts`), called from `AuthProvider.apply()` when the remount key changes:
  another tab signing in as someone else no longer leaves the old user's bag count in the header and picker; `tests/cartStore.test.mjs`.
- #579 frontend — `cartLinkLabel(null)` = plain "Cart" / 「購物車」 while the count is unknown (loading or failed), never "0 bags".
- #580 frontend — /cart: loading line `role="status"`; an always-mounted sr-only status says "Cart updated. Total NT$…" after each
  saved change (`cart.saved`); source test.
- #581 backend — `RotateRefreshToken` returns the token version read under the user lock; `RefreshToken` refuses when it moved
  (`refreshOutcome`, table test); the #525 race test asserts the bump. Before, the access token carried the new version and passed.
- #582 cross-cutting — nginx `depends_on` frontend / backend / seaweedfs with `restart: true` (static upstreams are resolved once, so
  a recreated container meant 502s); `backend` `stop_grace_period: 20s` (10 s drain + sweeps + 3 s flush); `tests/composeRuntime`.
- #583 cross-cutting — CI `cancel-in-progress` only for `pull_request`, so quick merges to master each get a finished run.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (PostgreSQL 17 in Docker).
- Frontend: tsc, lint, `npm test` (483), `next build`; `check_brief.sh`, `docker compose config`.
- Not run here: `docker compose up --build` + smoke / Playwright (CI `stack` covers them); the nginx restart-on-recreate behaviour
  was not exercised locally. No screenshots: the only visible-markup change is a visually hidden status line.

### Decisions / deferred (anything the next session or the owner should know)
- No new questions.

## Session 79 — 2026-11-28 — audit fixes: cart a11y, no-JS pages, smoke / CI / nginx, backend resilience (eight slices)
PR: #577

No session PR open (only dependabot's), no owner answers (#552's only comment is a session's). No pickable slice, so three Sonnet
audits (backend, frontend, cross-cutting) looked for real defects; eight were confirmed in the code and filed as #569–#576. Audit
items left out on purpose: tests for already-correct pure helpers (busywork), `CommentForm`'s `?next=` dropping a query the page
doesn't have, and the self-suspend id spelling (still refused, by the admin check).

### Shipped (one line per slice: area — what — key files)
- #569 frontend — `cartLineName()` is "coffee · grind · N g", so two options of one coffee get different control names; test.
- #570 frontend — `components/NeedsJs.tsx` `<noscript>` ("This page needs JavaScript", `common.needsJs`) on /cart, /account,
  /dashboard, /admin, which showed "Loading…" forever without JS; `tests/needsJs.test.mjs`; e2e no-JS step on /cart.
- #571 cross-cutting — smoke's spoofed X-Forwarded-For check paces under nginx's auth zone (0.3 s) and passes only on a 429
  with Retry-After (the app's limiter); nginx's own 429 used to make it pass with the per-IP limit broken.
- #572 cross-cutting — CI `stack` starts the `worker` profile container last and waits for its healthcheck; failure logs and
  tear-down include the profile.
- #573 cross-cutting — nginx `/health` forwards Host / X-Real-IP / X-Forwarded-* + HTTP/1.1 like `/graphql`.
- #574 backend — `store.CommentsByIDs` + `CommentByID` loader for `Report.comment` (was one query per report) (Sonnet sub-agent).
- #575 backend — `refCache` builds snapshots outside the lock, warm readers never wait, a failed reload serves the old snapshot
  (warning, retry after 10 s); cold still errors; table test with an injected loader + clock, `-race` test for non-blocking reads.
- #576 backend — `PruneStaleCartLines` refuses maxAge < 1 s (would have matched every line); DB-free table test.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (PostgreSQL 17 in Docker).
- Frontend: tsc, lint, `npm test` (476), `next build`; `check_brief.sh`, `docker compose config`; `nginx -t` in the pinned image.
- Not run here: `docker compose up --build` (backend `go mod download` fails the sandbox's TLS proxy), so smoke, Playwright and
  the new worker step run only in CI `stack`.

### Decisions / deferred (anything the next session or the owner should know)
- The reference cache may serve lists up to refTTL + a failed-reload streak old; the tables are migration-seeded, so stale is safe.
- No new questions.

## Session 78 — 2026-11-28 — #293 answered: Google Maps directions for shop pins (four slices)
PR: #568

No session PR open (only dependabot's). The owner answered #293 (2026-11-27): exact pins are fine, and sellers can "share their
Google Maps link" with a "show on map" button for navigation. Recorded as (a) + a platform-built Google Maps link, #293 closed,
and four slices opened and built (#564–#567). No other owner answers (#552's only comment is a session's). Four on purpose: no busywork.

### Shipped (one line per slice: area — what — key files)
- #564 frontend — `lib/directions.ts` `googleMapsUrl()` (Google's documented `maps/search/?api=1&query=lat%2Clng`, null without a
  usable pin); "Open in Google Maps" under the city on `/shops/[slug]`, new tab, 44 px, screen-reader "(opens in a new tab)"
  (`common.newTab`).
- #565 frontend — the same link in each /map popup (DOM nodes, no HTML strings); `globals.css` keeps popup + attribution links ink
  (Leaflet's unlayered `#0078A8` beat Tailwind's layered `text-ink`, so popup shop names were blue too).
- #566 frontend — `parseMapsLink()`: place `!3d!4d` (before the `@` view centre), `q` / `query` / `ll` / `center` / `destination`,
  bare "lat, lng" (NFKC), range-checked, 6 decimals; short links (`maps.app.goo.gl`) → a message to copy the full URL. New "Paste
  a Google Maps link" field on the shop profile fills lat / lng and moves the pin; the URL is never saved. Location card says the
  point is public and suggests a nearby landmark for home roasters.
- #567 cross-cutting — Store JSON-LD `hasMap` next to `geo`; e2e: the seed shop's link + `hasMap` without JS, no link on a shop
  without a pin.

### Verification (what ran and passed; what was NOT tested and why)
- Backend (unchanged): gofmt, build, vet, `go test ./...`, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (PostgreSQL 17 in Docker).
- Frontend: tsc, lint, `npm test` (474), `next build`; `check_brief.sh`, `docker compose config`.
- Local stack (compose Postgres + seed, Go API, `next start`, /graphql routed by Playwright): shop page link at 390 / 1440 px,
  /map popup (ink), dashboard: short link message, a place URL fills 25.033964 / 121.564468, save, the new shop shows the link.
- Not run here: `docker compose up --build` (image builds can't verify the sandbox's TLS proxy for `go mod download`), smoke and
  Playwright; CI `stack` covers them, incl. the new e2e steps. OSM tiles are blocked here, so maps render without tiles.

### Decisions / deferred (anything the next session or the owner should know)
- The directions link is built by the platform from stored coordinates, never a seller-pasted URL: sellers still can't link out,
  and a pasted link is only read for its point. Google Maps is used for directions only; the map tiles stay OSM (#10).
- Short links can't be expanded in the browser (no CORS) and we don't fetch URLs server-side; sellers copy the full URL instead.

## Session 77 — 2026-11-27 — #552 E (copy, zero counts) on its safe default; design-guide conformance (five slices)
PR: #563

No session PR open (only dependabot's), no owner answers on questions (none since 2026-11-15). #552 E (a) is a safe default the
issue says a scheduled session may build, so it became #558 / #559. One Sonnet audit of the code against
`docs/FRONTEND_DESIGN.md` (rules the tests don't check) gave #560–#562. Five slices on purpose: no busywork.

### Shipped (one line per slice: area — what — key files)
- #558 frontend — no "！" in the dictionary (four strings rewritten, allow-list gone) and no full stop on any one-sentence string
  in either locale (257 strings; `…Body` / `….body` / `site.*` prose and multi-sentence strings keep theirs);
  `tests/design.test.mjs` enforces both; e2e text matches updated (the account "Saved" check now targets the status line).
- #559 frontend — `cardCount()` in `lib/plural.ts`: coffee cards drop "0 則留言", followed-shop rows drop "0 coffees"; test.
- #560 frontend — buttons / icon buttons / chips transition colours by name, the chevron transform, the upload bar scales with
  `scaleX` (no width animation); `p-5` cards → `p-4` / `p-6`; test bans bare `transition`, layout transitions and `p-5`.
- #561 frontend — `shops.title` 精選店家 → 店家 (the English said Shops; the list isn't curated), `img.galleryTitle` 照片,
  slug note without a trailing colon; test: no dict string ends with a colon.
- #562 frontend — /coffees filter placeholder 名稱、產地、風味 / "Name, origin, flavor" (was cut mid-word at 1440 px).

### Verification (what ran and passed; what was NOT tested and why)
- Backend (unchanged): gofmt, build, vet, `go test ./...`, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (PostgreSQL 16).
- Frontend (Node 22): tsc, lint, `npm test` (468), `next build`; `check_brief.sh`, `docker compose config`.
- Local stack without nginx / S3 (Go API + `next start` + seed): screenshots of /coffees, a coffee page, /shops, /map at 390 and
  1440 px; the filter placeholder measured in Chromium (scrollWidth == clientWidth, both locales, both widths).
- Not run here: compose stack, smoke and Playwright (no image builds); CI `stack` covers them, incl. the changed e2e strings.

### Decisions / deferred (anything the next session or the owner should know)
- "One-line note" = a string with exactly one sentence end, at the end. English strings of two sentences ("Couldn't load. Please
  try again.") keep their stops even where the zh-TW is one sentence.
- Audit notes not filed: other placeholders are examples on dashboard forms and fit; `ShopLogo` is round (avatar, not on the
  guide's pill list) and error headings use one-off classes: matters for #552 C / D. No new questions.

## Session 76 — 2026-11-27 — Audit: foreign-key indexes, "Saved" status on edit (two slices)
PR: #557

No session PR open (only dependabot's), no owner answers on questions (none since 2026-11-15; #552 has no comments), nothing
pickable. Three Sonnet audits: store SQL vs migrations (one: #555), backend moderation / comments / reports / account deletion /
cmd/admin (no bugs), frontend dashboard / account / admin / cart (one cosmetic: #556). Two slices on purpose: no busywork.

### Shipped (one line per slice: area — what — key files)
- #555 backend — migration 030: indexes for `variants.coffee_id` (004 dropped it; 020's is partial), `refresh_tokens.replaced_by`
  and `.user_id` (was live-only), `reports.reporter_id` / `handled_by`, `coffees.removed_by`, `audit_log.actor_id`;
  `store.TestEveryForeignKeyIndexed` fails on any FK without an index on its leading columns (failed with 7 before 030);
  `migrate.sh` marker for 030; `health.ExpectedMigration` bumped.
- #556 frontend — `lib/savedStatus.ts` `savedAfterEdit`: display name (ProfileForm) and the option's on-sale checkbox clear
  "Saved" on edit like the other fields; `tests/savedStatus.test.mjs`.
- CI fix (no issue) — e2e `badges`: the buyer's reload goes through `gotoUntilShown` like #504 / #506; this PR's first `stack`
  run timed out waiting for the seller's reply after a plain reload (stack-logs artifact not downloadable from this sandbox).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16);
  `scripts/migrate_selftest.sh` (all 30 markers).
- Frontend (Node 22 locally): tsc, lint, `npm test` (461), `next build`; `check_brief.sh`, `docker compose config`.
- Not run here: compose stack, smoke and Playwright (no image builds in this sandbox); CI `stack` covers them.

### Decisions / deferred (anything the next session or the owner should know)
- Audit notes not filed: open reports on a comment deleted by its author / account deletion stay in the queue with "target
  gone" (by design, 019: the report outlives the comment); an admin can reinstate a shop whose owner is still suspended
  (an admin's explicit act, audited); the admin removed-coffees list has no index (tiny list). No new questions.

## Session 75 — 2026-11-27 — Audit: NaN shop coordinates, locale-aware fallback description (two slices)
PR: #551

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-15), nothing pickable.
Three Sonnet audits: backend Go validation vs DB CHECKs / pagination tie-breaks / time / sentinel mapping (one: #549),
frontend i18n / cart / error codes / query-schema drift (one: #550), docs vs code drift and CI references (none).
Two slices on purpose: no busywork.

### Shipped (one line per slice: area — what — key files)
- #549 backend — `validateCoords` refuses NaN (gqlgen parses the JSON string "NaN" as a Float; range comparisons were all
  false, so the migration 003 CHECK failed the update as INTERNAL). `TestValidateCoords` (fails without the fix).
- #550 frontend — `app/layout.tsx` uses `generateMetadata`: fallback description / keywords from `site.description` /
  `site.keywords` in the reader's language instead of a hard-coded zh/en string; case in `tests/fonts.test.mjs`.
- #553 frontend (owner request, after merge of #551, PR of its own) — `docs/FRONTEND_DESIGN.md`: design guide adapted from
  unslop (CC BY 4.0); CLAUDE.md rule 11 points to it; `tests/design.test.mjs` bans emoji, `transition-all` / hover scale /
  stray animation, heavy or italic type outside the wordmark, off-grid px values, hype words and new "!" strings.
  Owner question #552 (unslop audit options A–H) filed from a local run of the stack with screenshots.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, and `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (453), `next build`; `check_brief.sh`, `docker compose config`.
- Not run here: compose stack, smoke and Playwright (no image builds in this sandbox); CI `stack` covers them.

### Decisions / deferred (anything the next session or the owner should know)
- Audit notes not filed: `mapErr` doesn't map 23514 (check violation), so any future validation gap surfaces as INTERNAL;
  kept on purpose, since the log line is what reveals the gap. `ErrInsufficientStock` / `ErrDuplicateLine` have no resolver
  mapping yet; their only callers are the Stage 2 order code (waits on #205). The brief is at 249 / 250 lines. No new questions.

## Session 74 — 2026-11-26 — Audit: smoke failures, documented env vars, branch cleanup (three slices)
PR: #548

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-15), nothing pickable.
Three Sonnet audits found no confirmed bugs: backend auth / cart / stock / listing queries, frontend public pages / SEO /
URL helpers, ops (nginx, compose, Dockerfiles, migrate / restore / seed scripts, migrations vs Go limits). Shipped the
three notes Session 73 left unfiled, as new issues. Fewer than six on purpose: no busywork.

### Shipped (one line per slice: area — what — key files)
- #545 cross-cutting — `scripts/smoke.sh`: `gql` and `field` can't fail (curl error / grep no match swallowed), so under
  `set -e` + pipefail a refused register prints `FAIL upload: …` instead of ending the script; `detail_check` uses them too.
- #546 cross-cutting — `.env.example` documents `PORT` (commented; compose fixes it to 4000); `TestEnvExampleDocumentsEveryLoadedVar`
  checks every `get` / `getOrEmpty` key in `config.go` is in `.env.example` (fails without the line).
- #547 cross-cutting — `branch-cleanup.yml` merged-only mode: a 0-ahead branch is deleted only if a merged PR came from it.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (452), `next build`; `check_brief.sh`, `docker compose config`.
- smoke.sh: `bash -n` and the helpers checked in isolation (missing field, API down → empty, no exit); the full run is CI `stack`.
- branch-cleanup: YAML parse + `bash -n` on the run block only; the manual workflow wasn't dispatched.

### Decisions / deferred (anything the next session or the owner should know)
- Audit notes not filed: flavour notes stored in full-width form don't match an NFKC'd search (by design, #521); a price
  filter with "sold out only" can't match (the UI doesn't offer that pair); `SOURCE_COMMIT` (build-only) isn't in
  `.env.example`. No new questions. Stage 1 still waits on #199 / #200 / #201; orders on #205.

## Session 73 — 2026-11-26 — Audit: drawer sign-in query, map hint, e2e hangs and waits, backup ping (six slices)
PR: #544

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-15), nothing pickable.
Three Sonnet audits: backend storage / jobs / saves / follows / loaders / platform (none), frontend shell / i18n / map / a11y
(three: #538–#540), ops: compose / scripts / CI / e2e / docs (three: #541–#543).

### Shipped (one line per slice: area — what — key files)
- #538 frontend — NavDrawer reads the search params (under Suspense) and passes `pageWithQuery(pathname, search)` as the
  list's `returnTo`, so drawer Log in / Register return to `/coffees?q=…&page=2`; `pageWithQuery` also backs
  `loginHrefFrom` / `menuHref`. Cases in `tests/navMenu.test.mjs`.
- #539 frontend — ShopMap's wrapper is `isolate`, so the z-500 two-finger hint no longer paints over the sticky header.
- #540 frontend — `map.subtitle`: 瀏覽台灣各地的烘豆師與咖啡店 / Browse roasters and cafés across Taiwan (the map never uses
  location); a test keeps "near you" / 附近 out of `map.*`.
- #541 cross-cutting — e2e journeys / cart close the browser in a `finally` after the page-error check (a failure used to
  hang `stack` until its 25-min timeout); `--test-timeout=300000` per test.
- #542 cross-cutting — e2e a11y / layout wait for the new-coffee form's Name field (`loaded(page, label)`) instead of
  scanning the "Loading…" skeleton.
- #543 cross-cutting — backup ping: `curl -m 5 --retry 3 --retry-max-time 15` (≤ ~20 s, inside the 30 s
  `stop_grace_period`); `backup_selftest.sh` checks the cap.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (452), `next build`; `check_brief.sh`, `docker compose config`,
  `backup_selftest.sh`.
- Not run here: compose stack, smoke and Playwright (no image builds in this sandbox); CI `stack` runs the changed e2e files.
  The map hint's stacking was not checked on a real phone.

### Decisions / deferred (anything the next session or the owner should know)
- Audit notes not filed: `PORT` isn't in `.env.example` (compose pins it to 4000); smoke.sh exits without a FAIL line if a
  register call is rate-limited; `branch-cleanup.yml` would delete a brand-new branch with no commits. No new questions.
  Stage 1 still waits on #199 / #200 / #201; orders on #205.

## Session 72 — 2026-11-26 — Audit: createShop vs suspension, rate-limit waits, blank provenance (six slices)
PR: #537

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-15), nothing pickable.
Three Sonnet audits: backend comments / reports / moderation / cart / jobs / ECPay (one: #534), frontend dashboard / cart /
admin / account / i18n (three: #532, #533, #535), backend seller writes / uploads / validation / export (one: #531, plus the
export note that became #536). A Sonnet sub-agent built #536; reviewed and committed.

### Shipped (one line per slice: area — what — key files)
- #534 backend — `store.LockCurrentUser` holds the user row FOR SHARE in createShop's transaction and refuses a moved token
  version or a suspended account (UNAUTHENTICATED). Before: the shop INSERT's FK lock (KEY SHARE) didn't wait for
  `SetUserSuspended`, whose shop UPDATE missed the uncommitted shop. `TestCreateShopRacingSuspension` (fails without the fix).
- #531 backend — `cleanProvenanceText`: createCoffee refuses a producer / region of only joiners / combining marks, like
  updateCoffee (#419). Cases in `TestCleanProvenance`.
- #532 frontend — `deleteCoffeeError` / `duplicateCoffeeError` go through `dashWriteError`, so RATE_LIMITED shows the wait.
- #533 frontend — `adminError` (lib/moderation.ts) for `ReasonPrompt`: RATE_LIMITED shows the wait.
- #535 frontend — `passwordLengthOk` counts the trimmed password for the minimum (byte cap on the raw one); new
  `tests/password.test.mjs`.
- #536 backend — export: coffees carry `archivedAt` / `takenDownAt`, options `archivedAt`; `TestMyDataExport` checks them.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (448), `next build`; `check_brief.sh`, `docker compose config`.
- Not run here: compose stack, smoke and Playwright (no image builds in this sandbox); CI `stack` runs them. The rate-limit
  messages are tested in the pure helpers only.

### Decisions / deferred (anything the next session or the owner should know)
- A createShop that loses the race with a suspension / password change answers UNAUTHENTICATED; the client refreshes.
- Audit notes not filed: admin unpublish / restore of an archived coffee says "no change"; open reports on a comment stay
  open after the comment is deleted (by design, migration 019: reports outlive targets). No new questions. Stage 1 still
  waits on #199 / #200 / #201; orders on #205.

## Session 71 — 2026-11-25 — Audit: revoke-all vs rotation, login limit race, gateway errors (seven slices)
PR: #530

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-15), nothing pickable.
Three Sonnet audits: backend auth / middleware / ratelimit / config (two: #525, #526), frontend shops / map / SEO / graphql
client (three: #527–#529), ops: nginx / compose / scripts / migrations / CI (two: #523, #524). Sonnet sub-agents built
#526 and #527–#529 in worktrees; reviewed and cherry-picked.

### Shipped (one line per slice: area — what — key files)
- #525 backend — `RevokeUserRefreshTokens` locks the user row and bumps `token_version` before revoking; `RotateRefreshToken`
  and `SaveRefreshToken` hold the row `FOR SHARE`, so a rotation in flight is waited for and its successor revoked (before:
  the revoke's snapshot missed it). New sessions go through `StartSession`, which refuses a version that moved since the user
  was read (`ErrStaleSession` → UNAUTHENTICATED). `TestRevokeAllWaitsForRotation`, `TestStartSession` (both
  fail without the fix).
- #526 backend — `Limiter.Refund`; `Login` reserves on `LoginEmail` / `LoginEmailIP` before bcrypt (`reserveKeys`) and
  refunds on success / suspended / DB error, so parallel guesses can't all pass a check first. Concurrency table test.
- #527 frontend — `unavailableFromStatus` (502 / 503 / 504 without GraphQL errors → UNAVAILABLE) used by `toApiError`.
- #528 frontend — `absoluteUrl` appends a root-relative path to `SITE_URL` with its sub-path, like the sitemap.
- #529 frontend — `lib/fetch-timeout.ts`: server-side GraphQL clients abort after 8 s (`AbortSignal.timeout`, combined with a
  caller signal); the browser client is unchanged.
- #523 cross-cutting — `migrate.sh` splits lists on newlines and escapes the `\i` path; self-test step 5 runs from
  `my proj's \dir/` (fails without the fix).
- #524 backend — migration 029: indexes on `refresh_tokens.expires_at` and `cart_items.updated_at` (prune batches no longer
  end in a full scan; EXPLAIN shows the index); marker + `ExpectedMigration` bumped.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16);
  `migrate_selftest.sh` passes (and fails on step 5 with the old `migrate.sh`).
- Frontend (Node 22 locally): tsc, lint, `npm test` (444), `next build`; `check_brief.sh`, `docker compose config`.
- Not run here: compose stack, smoke and Playwright (no image builds in this sandbox); CI `stack` runs them. #526 has no
  graph-level parallel-login test (the limiter's reserve / refund is tested directly).

### Decisions / deferred (anything the next session or the owner should know)
- A login that loses the race with a password change / suspension answers UNAUTHENTICATED; the user signs in again.
- `SaveRefreshToken` stays for tests and fixtures (no version check); production sessions use `StartSession`.
- Audit notes not filed: `ErrWeakPassword` says "8–72 bytes" though the minimum counts characters; `IPRateLimit` puts
  requests with no client IP in one bucket (only a non-TCP listener). No new questions. Stage 1 still waits on #199 / #200 /
  #201; orders on #205.

## Session 70 — 2026-11-25 — Gallery lock after the 8th photo, full-width search (two slices)
PR: #522

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-20), nothing pickable. Two
Sonnet audits: frontend coffee pages / /coffees / uploader / account (one: #520), backend listings / search / sitemap /
similar / worker / storage / migrations 020–028 (one: #521). Nothing else filed.

### Shipped (one line per slice: area — what — key files)
- #520 frontend — the 8th photo fills the gallery, which unmounts `ImageUploader` in the same render as its end of upload, so
  `onBusyChange(false)` never ran and ← / → / Remove stayed locked until a reload. The uploader reports the end on unmount,
  and `galleryLocked(saving, uploading, count)` (`lib/dashboard/upload.ts`, tested) ignores an uploader the gallery hides.
- #521 backend — `searchTerms` NFKC-normalises the query (zh-TW IME full-width `Ｇｕｊｉ`, combining accents, ideographic
  spaces); `search.key` uses NFKD and drops combining marks instead of the precomposed `accentFold` table. Table cases in
  `TestSearchTerms` and `TestExpand`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (438), `next build`; `check_brief.sh`, `docker compose config`.
- Not run here: compose stack, smoke and Playwright (no image builds in this sandbox); CI `stack` runs them. The gallery fix
  has no browser test (filling 8 photos in e2e costs 8 uploads); the pure lock rule is unit-tested.

### Decisions / deferred (anything the next session or the owner should know)
- Only the query is normalised: seller text stored with full-width Latin still matches only a full-width query. Rare; not filed.
- No new questions. Stage 1 still waits on #199 / #200 / #201; orders on #205.

## Session 69 — 2026-11-25 — Focus kept by busy and retry buttons, cart unit, NT$0 stock (four slices)
PR: #515

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-20), one pickable slice
(#510). Three more real gaps found while building it or noted by Session 68's cart audit (#512–#514); nothing else filed.

### Shipped (one line per slice: area — what — key files)
- #510 frontend — `Button pending` = `aria-disabled` + `aria-busy` + a click handler that swallows activation (so Enter in a
  field can't submit either); `disabled` waits until the work is over (`buttonState` in `lib/ui.ts`). Every busy-only
  `disabled={busy}` became `pending`; dashboard ↑ / ↓ and gallery ← / → ignore clicks while saving and hand focus to the
  row's other arrow at the ends (`focusRowToggle(id, "[data-move]")`). The last "load more" focuses the first row it added
  (`firstNewRow` + `focusLoadedRow`) on comments, /account lists, my comments, dashboard and every admin list (user / shop
  rows now carry `data-row`). e2e step `busy-buttons-keep-focus` (saved-coffees page 2 via a routed response, keyboard Save).
- #512 frontend — `components/RetryButton.tsx`: every in-page "Try again" keeps focus in its section (heading, or the Save /
  Follow toggle, while it reloads; the new Try again if it fails again). `retryFocusStep` table test; a scan keeps
  `crash.retry` inside it (page-level `ErrorState` / `app/error.tsx` reload the page and are exempt).
- #513 frontend — the header cart count says 包 in zh-TW, like the cart page and the English "bags"; test on both locales.
- #514 backend — `ReserveStock` (so `ReserveLines`) also requires `price_twd >= 1`: NT$0 rows from before #358 read sold out
  and now can't be bought either. `TestStockEdits` steps for NT$0 (refused) and NT$1 (taken); fails without the fix.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (437), `next build`; `check_brief.sh`, `docker compose config`;
  `node --check` on the e2e file.
- Not run here: compose stack, smoke and Playwright. A Docker daemon started, but image builds can't reach the Go / npm
  proxies from inside containers (the sandbox's proxy CA). CI `stack` is the first run of `busy-buttons-keep-focus`.
- CI caught two faults in it: focus was looked for one frame after the update, before React's commit (now `rescueFocus`
  watches the page for 2 s; checked with a late commit and a late `disabled` in Chromium), and the routed second page
  cloned the real, empty page. Re-checked locally with `next start` + routed auth / GraphQL: focus lands on the new row.

### Decisions / deferred (anything the next session or the owner should know)
- A busy button is never `disabled`: `pending` wins over `disabled` until the work ends (a disabled focused button loses
  focus for good). "Cancel" / "No" beside a busy button may still be disabled; focus is on the busy one.
- No new questions. Stage 1 still waits on #199 / #200 / #201; orders on #205.

## Session 68 — 2026-11-24 — e2e flake (#504) and its family, comment-edit / report focus (six slices)
PR: #511

No session PR open (only dependabot's), no owner answers on questions, one pickable slice (#504). Three Sonnet audits:
cart + stock (none), comments / reports / admin (two focus losses: #508, #509; a third, busy buttons, filed as #510),
e2e + CI flakiness (three: #505, #506, #507).

### Shipped (one line per slice: area — what — key files)
- #504 cross-cutting — the `stack` job saves every service's full timestamped logs as the `stack-logs` artifact on failure;
  the seller's reload of the coffee page goes through `gotoUntilShown` (`e2e/lib.mjs`): it checks the server HTML for the
  buyer's comment, logs status / size / error page / time + a `stale-*` screenshot and loads again (≤ 3). Cause not found:
  the failed run's logs were replaced by the passing re-run.
- #505 cross-cutting — smoke + e2e register exactly 10 accounts from one IP = the whole `RATE_LIMIT_REGISTER_IP` (10/1h). The
  stack job sets 100/1h in its copied `.env` (default unchanged); `register()` fails at once on "Too many requests".
- #506 cross-cutting — the seller's Report step and the /coffees listing after publishing use `gotoUntilShown`; the /admin
  takedown check waits for every client-loaded list (`loaded()`) and refuses an error state before counting 0 rows;
  `e2e/artifacts` is uploaded whenever it has files (stale screenshots from passing runs).
- #507 cross-cutting — `addCoffee` defaults to Rwanda · Red Honey · "plum, black tea" (was the seeded 耶加雪菲's profile), so
  in-stock test coffees can't push the seeded Kenya coffee out of the smoke "you may also like" check.
- #508 frontend — `CommentBody`: Save / Cancel return focus to the comment's Edit button; a save says `comments.updated` in a
  status region that stays mounted (e2e step `comment-edit-focus`).
- #509 frontend — `ReportButton`: the thanks lives in an always-mounted status region and takes focus (moderation e2e step).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (431), `next build`; `check_brief.sh`, `docker compose config`; e2e files
  pass `node --check`; workflow YAML parses.
- Not run here (no Docker daemon): compose stack, smoke, the Playwright / axe suite — CI `stack` is the first run of the
  changed e2e steps. Checked in local Chromium: a focused button that becomes `disabled` loses focus to `<body>` for good.

### Decisions / deferred (anything the next session or the owner should know)
- #510 (new slice): `Button pending` and `disabled={busy}` drop focus site-wide; use `aria-disabled` while working and hand
  focus on after the last "load more". Not built here: it touches every form's submit button.
- Cart audit notes, not filed: zh-TW header count says 件 while the cart says 包; `ReserveStock` doesn't check the NT$1
  floor (checkout must not rely on it). No new questions.

## Session 67 — 2026-11-24 — Audit: invisible characters named on every form (four slices)
PR: #503

No session PR open (only dependabot's), no owner answers on questions (none commented since 2026-11-15), nothing pickable.
Four Sonnet audits: tests / CI / scripts / compose / i18n (none), backend GraphQL + store (none), seller dashboard forms (one:
wrong message for invisible characters in coffee names, #499), every form's error mapping vs the API (one more: the client
check missed blank-looking letters, #502). Checking the rest of the forms by hand gave #500 and #501. Only four real gaps.

### Shipped (one line per slice: area — what — key files)
- #499 frontend — coffee new / edit forms: an API refusal of a name, producer, region, description or flavour note for
  invisible characters shows `form.error.badChars` under the field, not "Name, origin and process are required" / the producer
  rule (`coffeeTextHasBadChars` in `lib/dashboard/validate.ts`, `coffeeBadInput` takes the sent text).
- #500 frontend — register: a display name refused for invisible characters says so (`authErrorMessage(..., displayName)`).
- #501 frontend — report note and admin reason: `reportErrorKey` / `adminErrorKey` take the API's field and the text sent; an
  admin no longer reads "this changed, reload" for a pasted zero-width space.
- #502 cross-cutting — `hasInvisibleChars` matches `badTextRune` / `cleanTextMode`: blank-looking letters (U+3164, U+2800, …),
  text that draws nothing, ZWJ allowed. `twfmt/blank_sync_test.go` fails if `isBlankLooking` gains a rune `textInput.ts` lacks
  (checked: fails with U+2800 removed).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (431), `next build`, `check_brief.sh`, `docker compose config`.
- Not run here (no Docker daemon): compose stack, smoke, the Playwright / axe suite (CI `stack` runs them). The four fixes are
  message mapping in pure helpers with unit tests; not clicked through in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- Not filed: a coffee made before #176 (no producer / variety / altitude) can't be saved from the edit form until those are
  filled — deliberate (#176: edits can't leave required details empty). Seed shops with > 6 decimal coordinates open the shop
  form as "unsaved" (dev data only). FormData doesn't turn textarea newlines into CRLF in Chromium (checked), so the description
  length check is right. No new questions.

## Session 66 — 2026-11-24 — Audit: password change vs refresh, /admin restore, frontend APP_ENV (four slices)
PR: #498

No session PR open (only dependabot's), no owner answers on questions (none commented since 2026-11-15), nothing pickable.
Four Sonnet audits: frontend auth BFF / proxy / account (two: #494, #495), map / shops / home / sitemap / admin lists (none),
ops scripts / nginx / compose / CI (one: #496), admin screen + image uploader (none, but noted `adminRestoreCoffee` has no
caller: #497). Only four real gaps, so only four slices.

### Shipped (one line per slice: area — what — key files)
- #494 frontend — /account's "leaving" flag is state, not a ref (`accountLoginRedirect` in `lib/auth/account.ts`), so a failed
  sign out everywhere / delete on an already-ended session re-runs the /login redirect. Hardening: in a browser the old code
  also redirected (React renders after the catch clears the ref), so the stuck "Loading…" never reproduced.
- #495 frontend — `changePassword` waits for this tab's refresh, sends under the cross-tab refresh lock and bumps the auth epoch
  before applying the new session (like logout, #344), so a late refresh can't put back a revoked cookie. Source check in
  `tests/auth.test.mjs` (fails without the fix).
- #496 cross-cutting — compose passes `APP_ENV` to the frontend (Sentry environment tag); new `tests/composeEnv.test.mjs` checks
  every run-time `process.env` read in the frontend is in the compose frontend service (fails without the fix).
- #497 cross-cutting — `adminTakenDownCoffees` (admin only, newest takedown first, archived left out, priced by limit) +
  `Coffee.takenDownAt`; /admin "Taken-down coffees" section with Restore (reason required) → `adminRestoreCoffee`, row leaves,
  every list reloads. `TestTakedownsStick` / `TestModeration` extended; `withoutRow` in `lib/moderation.ts`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (428), `next build`, `check_brief.sh`, `docker compose config`.
- Browser (local API + `next dev`, the pre-installed Chromium): #494 failed and successful sign out everywhere; #495 password change
  then reload stays signed in; #497 take down via API → listed on /admin → Restore → list empty, audit row, coffee still a draft.
- Not run here (no Docker daemon): compose stack, smoke, the Playwright / axe suite (CI `stack` runs them). #495's race itself
  wasn't reproduced (timing); the fix mirrors logout's.

### Decisions / deferred (anything the next session or the owner should know)
- Not filed (low value): two admins resolving the same report — the second sees "state changed" and the row stays until a reload;
  a frontend 403 from an Origin that differs from `SITE_URL` (www vs bare domain) reads as "account suspended" on login — a
  deployment config matter for #199. No new questions.

## Session 65 — 2026-11-23 — Audit: cart hint on sold-out coffees, stale /coffees filter form (two slices)
PR: #493

No session PR open (only dependabot's), no owner answers on questions (none commented since 2026-11-15), nothing pickable.
Four Sonnet audits: backend cart / stock / holds / jobs (none), backend comments / reports / moderation / export / delete
(none), frontend public pages (one: #491), frontend shared components (one hypothesis, confirmed in a browser: #492). Only two
real gaps, so only two slices.

### Shipped (one line per slice: area — what — key files)
- #491 frontend — the coffee page's "add to your cart now" line shows only beside the add-to-cart form (`showsCartHint` in
  `lib/cart.ts`): not on sold-out / unavailable / below-NT$1 coffees, not on the draft preview. Case in `tests/cart.test.mjs`.
- #492 frontend — /coffees' filter form is keyed by `filterFormKey(filter, sort)` (`lib/coffeeQuery.ts`): a chip / Clear / sort
  link is a soft navigation that kept the form mounted, and a `<select>` ignores a new `defaultValue`, so a removed origin stayed
  selected and came back on Apply. New `e2e/filters.test.mjs` (fails without the key). `.gitignore` drops the `AGENTS.md` that
  `next dev` writes into `frontend/`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16); no backend change.
- Frontend (Node 22 locally): tsc, lint, `npm test` (424), `next build`, `check_brief.sh`, `docker compose config`.
- Browser (local API + `next dev`, the pre-installed Chromium): #492 reproduced, then fixed; `e2e/filters.test.mjs` passes with the
  fix and fails without it; #491 checked by fetching a sold-out and an in-stock seeded coffee page.
- Not run here (no Docker daemon): compose stack, smoke, the full Playwright / axe suite (CI `stack` runs them).

### Decisions / deferred (anything the next session or the owner should know)
- /shops' search + sort form and the header search were checked for the same stale-form bug: the city field is rendered from
  props and the header search is already keyed by the query, so neither is affected. No new questions.

## Session 64 — 2026-11-23 — Audit: owner writes vs suspension, focus after confirm, dashboard error messages (three slices)
PR: #490

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-15), nothing pickable. Session
63's deferred note (owner writes racing a suspension) became #487. Two Sonnet audits ran: seller write paths end to end found no
real bugs, only two error-message gaps (#489); keyboard / screen reader / no-JS behaviour found focus lost after a confirm (#488),
and no real test gaps. A Sonnet sub-agent built #488 in a worktree (cherry-picked after review). Only three real gaps, so only
three slices.

### Shipped (one line per slice: area — what — key files)
- #487 backend — every owner mutation (updateShop, reorder, create / update / publish / unpublish / delete / duplicate coffee,
  options, upload grants) writes through `shopWrite` (`graph/helpers.go`): one tx that takes the shop row `FOR NO KEY UPDATE`
  (`store.LockShopForWrite`) and refuses `SHOP_SUSPENDED` unless admin. `ownedVariant` also returns the shop id.
  `TestOwnerWriteRacingSuspension` holds a suspension open while each write queues on the lock (fails with the check off).
- #488 frontend — `ConfirmButton` refocuses its resting button after a confirm once it is enabled again, if focus was lost;
  dashboard coffee / option / photo rows use `focusAfterRemoval`; unpublish lands on the row's Publish (`focusRowToggle`); a
  removed logo / banner lands on the upload button.
- #489 frontend — `publishToggleError` / `reorderError` (`lib/dashboard/writeError.ts`) put `dashWriteError` first, so the
  toggle shows the rate-limit wait and a suspended shop's reorder says so. Cases in `tests/writeError.test.mjs`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (422), `next build`, `check_brief.sh`, `docker compose config`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack` runs them). #488's focus moves were not
  tried in a browser (DOM code, read and type-checked only).

### Decisions / deferred (anything the next session or the owner should know)
- Lock order for owner writes is shop → coffee → variants; moderation takes coffees alone or users → shops, so no cycle.
  `FOR NO KEY UPDATE` queues writes on one shop without blocking buyers' follow inserts.
- Not filed: `createShop` racing `suspendUser` can leave a new, empty (so hidden) shop unsuspended; the owner's tokens are
  already revoked, so they can't use it. No new questions.

## Session 63 — 2026-11-23 — Audit: NT$0 options, full-width coords / altitude, copy and suspend races (five slices)
PR: #486

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-15), nothing pickable. Two
Sonnet audits (backend: loaders, pagination, CHECKs vs validation, transactions, server wiring, twfmt / money — found sound
apart from three narrow races; frontend: dashboard forms vs backend validators, cart, auth / graphql client, proxy / CSP,
lib helpers) gave #481–#485. A Sonnet sub-agent built #482 and #483 in a worktree (cherry-picked after review).

### Shipped (one line per slice: area — what — key files)
- #481 frontend — `variantUpdateInput` sends `priceTwd` only when it changed (null = nothing to send) and `rowPrice` keeps an
  untouched stored price, so an option stored at NT$0 before #358 can be switched off or restocked (`lib/dashboard/variantSave.ts`,
  `VariantManager`). Cases in `tests/variantSave.test.mjs`.
- #482 frontend — `parseCoords` NFKC-normalises, so ２５．０３３ / １２１．５６ from a zh-TW IME are accepted ("25,033" still refused).
- #483 frontend — `parseAltitude` only trims and lets `parseWhole` judge grouping ("1,8,00" / "1 800" now refused);
  `problemField("altitude")` asks `parseAltitude`, so a full-width lowest value focuses the highest box.
- #484 backend — `duplicateCoffee` locks the source (`LockCoffee`) and re-reads `removed_at` in its tx; `store.DuplicateCoffee`
  skips archived / taken-down rows. `TestDuplicateCoffeeSource`.
- #485 backend — `SetUserSuspended` refuses ADMIN rows in the UPDATE (`store.ErrIsAdmin` → FORBIDDEN), so a grant racing the
  resolver's role check can't leave a suspended admin. `TestSuspendRefusesAdmin`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend (Node 22 locally): tsc, lint, `npm test` (420), `next build`, `check_brief.sh`.
- `docker compose config` passed. Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack` runs them). The
  option row was checked by its helper tests and reading, not in a browser. The races were tested at the store level, not raced.

### Decisions / deferred (anything the next session or the owner should know)
- Not filed: an owner write (`updateShop`, coffee edits, reorder) racing an admin's shop suspension still lands, because
  `ownedShop` checks `suspended_at` before the write; every owner mutation shares that pattern, the window is milliseconds and
  the admin can revert the edit. Worth one shared fix (a `FOR SHARE` on the shop in each write tx) if it ever matters.
  No new questions.

## Session 62 — 2026-11-22 — Audit: comment gap after posting, S3_BUCKET in nginx, cart sweep, restore message (five slices)
PR: #480

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-15), nothing pickable. Two
Sonnet audits (backend / ops: rate limiter, client IP, River worker, sweeps, cmd/admin, health / metrics, backup / restore /
migrate scripts, nginx vs compose vs `.env.example`; frontend: coffee page comments / gallery, shop pages, /map, /account,
rule 3 strings) gave #475–#479. A Sonnet sub-agent built #477 and #478 in a worktree (cherry-picked after review).

### Shipped (one line per slice: area — what — key files)
- #475 frontend — `firstPageShifted` (`lib/comments.ts`): after "load more", a refresh that puts a new comment on top of the
  first page pushed its last row out of both lists; `MoreComments` now drops the loaded pages and fetches them again (as many
  as were on screen plus the new ones). Case in `tests/commentsState.test.mjs`.
- #476 cross-cutting — the media location moved to `nginx/media.conf.template` (`location /${S3_BUCKET}/`, rendered by the
  nginx image like `real-ip.conf`; compose passes `S3_BUCKET` to nginx). `config.Validate` refuses, when uploads are on, a
  bucket that isn't a valid S3 name or is a route (`ReservedBuckets`); `TestReservedBucketsCoverFrontendRoutes` reads
  `frontend/app`. Rendered config checked with `nginx -t` for `media` and `moni-photos`.
- #477 backend — `PruneStaleCartLines` loops until a short batch (refuses batch ≤ 0), like `PruneRefreshTokens`;
  `TestPruneStaleCartLinesBatches`.
- #478 cross-cutting — `restore.sh` captures pg_restore's status, so a wrong `BACKUP_AGE_IDENTITY` dies with the
  "decrypting … failed" message; the CI restore drill (`backup_drill.sh restore`) tries a wrong key first.
- #479 frontend — the report drawer clears a failed attempt's error on close (the draft still stays).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend: tsc, lint, `npm test` (418), `next build`. `docker compose config`, `check_brief.sh`. `nginx -t` on the rendered
  templates (local nginx, upstream hosts mapped to 127.0.0.1).
- #478 by hand (sub-agent): an age-encrypted dump restored with a different key printed the decrypting message, exit 1, target
  left empty. The drill step itself needs Docker (CI `stack`).
- Not run here (no Docker daemon): compose stack, smoke (incl. the upload through the templated location), Playwright / axe.
  The comment refetch was checked by its helper test and reading, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- `S3_BUCKET` stays configurable (an outside S3 provider may need its own name); compose's nginx follows it. A new top-level
  page in `frontend/app` must be added to `ReservedBuckets` (the test says so). No new questions.

## Session 61 — 2026-11-22 — Audit: control chars in ?q=, archived-coffee edits, cart prune setting, dates (five slices)
PR: #474

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-15), nothing pickable. Two
Sonnet audits (backend: export, counts, pagination tiebreakers, snapshots, config parsing, shutdown, ECPay / money; frontend: i18n
keys + placeholders, metadata / JSON-LD, searchParams, dates, effects, untested helpers) gave #469–#473. A Sonnet sub-agent built
#471 in a worktree (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #469 frontend — `parseSearchParam` splits on control characters (`\p{Cc}`) as on spaces: /coffees?q=%07 and /shops?q=a%01b
  showed the error panel because the API refuses them. Cases in `tests/coffeeQuery.test.mjs`.
- #472 backend — `store.UpdateCoffee` adds `AND archived_at IS NULL`: an edit racing `deleteCoffee`'s archive is NOT_FOUND
  (like `LockCoffee` / `SetCoffeePublished`, #453). `TestVariantArchive` (fails without the fix).
- #471 cross-cutting — `CART_PRUNE_INTERVAL` (default 6h, ≥ 1m, 0 = off; `config.CartPruneEvery`, shared
  `parsePruneInterval`): the 90-day cart expiry no longer stops when `TOKEN_PRUNE_INTERVAL=0`. `.env.example`, compose,
  `TestCartPruneEvery`.
- #473 frontend — `formatTaipeiDate(iso)` is `YYYY/MM/DD` in Taipei time for both languages (English gave US "11/04/2026");
  the unused locale argument is gone from its four callers. New `tests/utils.test.mjs` (day roll-over, `formatTWD`).
- #470 frontend — `ownStateOnStatus` (`lib/retry.ts`): Save / Follow go back to "loading" when signed out, so signing back in
  as the same user waits for the fresh fetch. A different user was already covered by the #436 remount (issue rescoped).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend: tsc, lint, `npm test` (417), `next build`. `docker compose config`, `check_brief.sh`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack` runs them). The buttons and dates were
  checked by tests and reading, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- Comment / admin dates now read 2026/11/04 in English too. No new questions.
- Not filed (audit notes, low value): `UpdateCoffee`'s altitude min / max check reads the row outside a lock (the DB CHECK
  still holds); `ReleaseHold` / `ReleaseStock` add stock back with no ceiling (review when orders use them, Stage 2).

## Session 60 — 2026-11-22 — Audit: coffee renames, no-op updated_at, nested ?next=, typed numbers, auth 4xx (five slices)
PR: #468

No session PR open (only dependabot's), no owner answers on questions (none updated since 2026-11-20), nothing pickable. Two Sonnet
audits (backend: seller coffee / variant / shop mutations vs CHECKs, storage URL checks, loaders in mutation payloads, twfmt;
frontend: dashboard forms / options / uploader, auth BFF, proxy / CSP / sitemap / robots, the dictionary) gave #463–#467. A Sonnet
sub-agent built #463–#465 in a worktree (cherry-picked; #463 then adjusted so /menu from /login keeps its language-switch return).

### Shipped (one line per slice: area — what — key files)
- #466 backend — `UpdateCoffee` uses `noNewContactInfo` for the name again; #444 had applied `checkShopName` (reserved staff
  words) to coffee renames only, so "Official House Blend" could be created but not renamed. Contact-filter integration test.
- #467 backend — `emptyCoffeeUpdate`: `updateCoffee` with nothing to change is BAD_USER_INPUT (like shops #445 / variants);
  migration 028 recreates `trg_coffees_updated_at` with `OLD.* IS DISTINCT FROM NEW.*`, so re-saves, publishing a published
  coffee or unpublishing a draft don't move `updatedAt` / sitemap lastmod. `migrate.sh` marker 028, health expects 028. Tests:
  `TestEmptyCoffeeUpdate`, `TestUpdatedAt`; roast / brew / harvest / provenance tests now expect `clear*: false` alone and `{}`
  to be refused.
- #463 frontend — `isAuthPath` (`lib/auth/token.ts`, pathname only): `authHref` and `safeNext` (sign-in redirect) never return
  to /login, /register, /menu with a query; `safeNext(…, true)` for the language switch; `menuFrom` refuses only /menu.
- #464 frontend — `parseWhole` NFKC-normalises and accepts grouped thousands ("1,200", "1，200", "１２００"), refuses "12,00" /
  "1,2,,"; `variantRowDirty` treats a typed "1,200" for a stored 1200 as unchanged.
- #465 frontend — `authErrorStatus` maps every API error code exhaustively (`never` check): CONTACT_INFO_NOT_ALLOWED 400,
  NOT_FOUND 404, STOCK_CHANGED 409, LIMIT_REACHED / UPLOAD_QUOTA 429, SHOP_SUSPENDED / TAKEN_DOWN / OWN_SHOP 403; only
  INTERNAL_SERVER_ERROR and unknown codes are 500.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, and `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local
  PostgreSQL 16). `scripts/migrate_selftest.sh` (all 28 baseline markers).
- Frontend: tsc, lint, `npm test` (415), `next build`. `docker compose config`, `check_brief.sh`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack` runs them). The menu links, dashboard
  inputs and BFF statuses were checked by tests and reading, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- `updateCoffee` with no fields (or only `clear*: false`) is now refused; the dashboard only saves a dirty form, so nothing sends it.
- Not filed: an `?origin=` id with no published coffees still shows a bare "Origin" chip over an empty list (Session 59 note);
  "Washed.Top lot"-style notes trip the domain check (ambiguous). No new questions.

## Session 59 — 2026-11-21 — Audit: NT$0 isAvailable, /shops city param, empty-list SEO (six slices)
PR: #462

No session PR open (only dependabot's), no owner answers on questions, nothing pickable. Two Sonnet audits (backend: coffee / shop
listing queries, filter counts, similar, search expansion, platform packages, variant validation vs CHECKs; frontend: home,
/coffees, coffee page, /shops, shop page, their lib helpers and metadata) gave #456–#461. A Sonnet sub-agent built #459–#461 in a
worktree (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #456 backend — `toVariant`: `isAvailable` also needs `PriceTWD >= MinCartPriceTWD`, like `buyableVariant` and the cart, so a
  legacy NT$0 option no longer reads buyable through the API. Schema doc updated; `TestToVariantOnSale`.
- #457 cross-cutting — `parseCityParam` (`lib/shopQuery.ts`): `/shops?city=` over 40 code points or with control characters is no
  filter (it was the error page); spaces kept as typed. Go `TestCityLimitMatchesFrontend` pins `CITY_MAX_CHARS` = `maxCityLen`.
- #458 backend — `storeFilter` checks origin / variety / process ids in a fixed order, so `extensions.field` is stable.
- #459 frontend — `shareMetadata` `fallback`: blank shop / coffee descriptions use the list subtitle for meta / og / twitter.
- #460 frontend — `per100gShown` (`lib/pricing.ts`): no "per 100 g" in the coffee headline for a 100 g bag, same rule as the table.
- #461 frontend — `beyondEnd` (`lib/pagination.ts`) drives `listingRobots` on /coffees, /shops, shop pages: page 2+ of an empty
  list is `noindex`; the UI keeps `pastLastPage`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend: tsc, lint, `npm test` (410), `next build`. `docker compose config`, `check_brief.sh`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack` runs them). Metadata and
  the coffee headline were checked by tests and reading, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- Audit notes not filed: counts and weights aren't thousands-grouped (altitude and prices are); the sidebar "Reset" drops `q` /
  `sort` while "Clear all" keeps them; an unknown but valid UUID in `?origin=` shows "Any" with a bare "Origin" chip. No new
  questions.

## Session 58 — 2026-11-21 — Audit: retry on dashboard loads, admin lists in sync, archived coffees (six slices)
PR: #455

No session PR open (only dependabot's), no owner answers on questions, nothing pickable. Two Sonnet audits (backend: comments,
export, follows / saves, reference, upload grants, reports, moderation, cmd/admin, jobs, migrations 020–027, backup / restore /
migrate scripts; frontend: comments UI, /account, login / register, /menu, /map, /admin, error-code use, dict keys, e2e
selectors) gave #449–#454. A Sonnet sub-agent built #452 in the working tree.

### Shipped (one line per slice: area — what — key files)
- #449 frontend — `FollowedShops` gets the #437 "Try again" (`attempt` + `nextLoadKey`) after a failed first load.
- #450 frontend — /admin: Reports, Users and Shops take `version={auditVersion}` too (users / shops via `adminListKey(searchKey,
  version)`, `lib/moderation.ts`), so suspending a user no longer leaves their shop "Active" in the Shops list.
- #451 frontend — `html { scroll-padding-top: 5rem }` (`globals.css`): /account jump links land below the sticky header; the two
  per-target `scroll-mt-20` removed. Static check in `tests/a11y.test.mjs`.
- #452 frontend — `LoadFailed` (`components/dashboard/ui.tsx`) with "Try again" on the dashboard, shop profile, preview, options
  and both coffee forms' option lists. `tests/dashboardRetry.test.mjs`.
- #453 backend — `LockCoffee` / `SetCoffeePublished` skip archived rows; publish / unpublishCoffee map ErrNotFound to NOT_FOUND
  (a coffee deleted or archived after the ownership check was INTERNAL). `TestVariantArchive`.
- #454 backend — test only: a suspension bumps `token_version` once (via `RevokeUserRefreshTokens`), reinstating doesn't.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend: tsc, lint, `npm test` (405), `next build`. `docker compose config`, `check_brief.sh`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack` runs them). The retry buttons, admin
  reloads and anchor offset were checked by tests and reading, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- Audit claims checked and dropped: "suspension doesn't bump the token version" (it does, through `RevokeUserRefreshTokens`;
  #454 became a test); "open reports orphaned when a comment is deleted" (by design, migration 019: reports outlive their
  target and /admin shows `admin.targetGone`, still resolvable). Not filed: `refCache` serves a new reference value up to
  5 min late; `cmd/admin` doesn't run `cfg.Validate()`; `/map` builds shop links without `encodeURIComponent` (slugs are
  normalised). No new questions.

## Session 57 — 2026-11-21 — Audit: reserved shop names, empty shop updates, secret check false positives (six slices)
PR: #448

No session PR open (only dependabot's), no owner answers on questions, nothing pickable. Two Sonnet audits (backend: auth,
middleware, rate limits, config, ECPay, migration CHECKs vs Go validation, admin CLI; frontend: map, shop pages, dashboard shop
forms, uploader, BFF auth routes, CSP, sitemap, i18n, query shapes vs schema) gave #442–#447. A Sonnet sub-agent built #446 and
#447 in a worktree (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #442 frontend — `/api/csp-report` reads the body through `readCappedText` (`lib/cspReport.ts`): 413 once it passes 8 KB in
  bytes, even without Content-Length.
- #443 frontend — Save / Follow: a failed own-state load keeps the toggle disabled and shows `save.loadError` /
  `follow.loadError` with "Try again" (`OwnStateLoad`, `toggleEnabled` in `lib/retry.ts`).
- #444 cross-cutting — `checkShopName` (`graph/reports.go`): createShop and a changed name in updateShop refuse
  `IsReservedDisplayName` (admins exempt; stored names never re-checked); dashboard shows `shop.error.nameReserved`
  (`shopNameErrorKey`). Integration test in `contact_filter_integration_test.go`.
- #445 backend — `emptyShopUpdate`: updateShop with nothing to change is BAD_USER_INPUT `input` (it bumped `updated_at`).
- #446 cross-cutting — `config.hasWordMark`: `dev-` / `change` count only at the start or after a non-alphanumeric, so
  "Exchange-rate-2024" / "Sandev-key99" pass in production; printed secrets still refused. `.env.example`, brief decision.
- #447 backend — `ValidatePassword` measures the trimmed password: eight spaces are `ErrWeakPassword` (stored untrimmed).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend: tsc, lint, `npm test` (402), `next build`. `docker compose config`, `check_brief.sh`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack` runs them). The Save / Follow retry and
  the shop-name message were checked by tests and reading, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- Shop names now share the display-name reserved list, so "某某咖啡 官方" or "… Support" is refused for new / renamed shops.
- Audit notes not filed: `store.mapErr` maps every 22P02 to not-found; `twfmt.IsMobile` / `IsPostalCode` / `IsTaxID` /
  `IsCVSStoreID` unused until checkout. No new questions.

## Session 56 — 2026-11-20 — Audit: legacy NT$0 rows, cart drafts, cross-tab user switch, contact-filter false positives (seven slices)
PR: #441

No session PR open (only dependabot's), no owner answers on questions, nothing pickable. Two Sonnet audits (frontend: cart, admin,
account, dashboard options, auth provider; backend: dataloaders, cart, jobs, storage, admin CLI, contact filter, email, store
listings) gave #434–#440. Sonnet sub-agents built #437 and #440 in worktrees (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #434 frontend — `variantRowDirty` treats a field whose text equals the stored value as unchanged, so an untouched NT$0 option
  (stored before #358) no longer opens as "unsaved changes"; saving still refuses it. `lib/dashboard/variantSave.ts`.
- #435 frontend — `chosenQuantity` / `quantityChanged` take the line's choices and ignore a draft a reload no longer offers.
  `lib/cartUi.ts`, `CartView`.
- #436 frontend — `nextSessionKey` (`lib/auth/token.ts`): `AuthProvider` remounts its children when a different user signs in
  (another tab), so cart / saved / dashboard don't keep the old user's data; same-user re-sign-in (#228) stays mounted.
- #437 frontend — "Try again" (`crash.retry`) re-runs a failed first load in the cart, saved coffees, comment feed and `/admin`
  lists; re-submitting the same admin search refetches. `lib/retry.ts`.
- #438 backend — contact filter: an @ before a measurement ("@1900m", "@94c") isn't a handle; 。 before a capitalised word
  ("filter。Top 10") is a sentence end, not a dot. `twfmt/contact.go`.
- #439 backend — `normaliseNewEmail` on register: ASCII only, local part ≤ 64, domain of ≥ 2 DNS labels, no literals. Login keeps
  the looser check so stored accounts stay reachable. `graph/helpers.go`.
- #440 backend — saved / followed / comment pages / reports / audit log / admin users + shops count and page in one
  `inSnapshot` (like #418); tracer test `store/snapshot_test.go`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend: tsc, lint, `npm test` (399), `next build`. `docker compose config`, `check_brief.sh`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack` runs them). The cross-tab remount and
  the retry buttons were checked by tests and reading, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- Contact filter: "foo。Com" (capitalised TLD after 。) is now allowed; "foo。com" and "foo。COM" are still refused. A digit-led
  handle that isn't a measurement ("@1900coffee") is still refused. `line:` false positives ("Top line: jasmine") left as is.
- Audit notes not filed: "希爪" as a Sidra synonym (unverified); `setUserSuspended`'s admin check outside the transaction
  (only the CLI grants admin). No new questions.

## Session 55 — 2026-11-20 — Audit: error pages noindex, search terms optional, suspended shops can't add coffees (seven slices)
PR: #433

No session PR open (only dependabot's), no owner answers on questions, nothing pickable. Two Sonnet audits (backend: resolvers,
store SQL, migrations, scripts, nginx, compose, CI; frontend: home, /coffees params, lib helpers, metadata, error pages, API
routes, JSON-LD) gave #426–#432. A Sonnet sub-agent built #428 and #429 in a worktree (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #426 frontend — `listingRobots(q, pastEnd, failed)`; /coffees (list + filter options), /shops and /map share one `cache()`d
  load between metadata and page, so an API failure is `noindex, follow`. Tests in `tests/seo.test.mjs`.
- #427 frontend — `optionalSearchTerms` (`lib/searchMatch.ts`): a failed `searchTerms` lookup gives no "Matched" lines instead of
  the error page.
- #428 frontend — price chips group thousands (`groupTwd` in `lib/filterChips.ts`): "NT$1,200–3,000", also in the remove label.
- #429 frontend — `ShopCard` `headingLevel` prop; the home page's featured roasters are h3 under their h2.
- #430 backend — `clampPriceFilter`: `minPriceTwd` / `maxPriceTwd` above 2^31−1 are clamped (was a pgx encode error → 500).
- #431 cross-cutting — `createCoffee` returns SHOP_SUSPENDED for a suspended shop (it skipped `ownedShop`); the dashboard hides
  "New coffee" while suspended (`canAddCoffee`). Integration test in `takedown_integration_test.go`.
- #432 backend — `CommentsByShop` skips archived coffees (they resolved to `coffee: null`); the author's own list is unchanged.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend: tsc, lint, `npm test` (392), `next build`. `docker compose config`, `check_brief.sh`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack` runs them). The noindex-on-failure
  metadata and the optional search terms were checked by tests and reading, not against a failing API in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- Price filter bounds are clamped, not refused: the site's URL parser allows up to 7 digits, and refusing would turn those
  into error pages. No new questions.

## Session 54 — 2026-11-20 — Audit: password never in the URL, takedown reasons, invisible / look-alike names (seven slices)
PR: #425

No session PR open (only dependabot's), no owner answers on questions, nothing pickable. Two Sonnet audits (backend: cart / holds,
moderation, auth, jobs, config, text checks; frontend: cart, coffee page, shops, auth forms, account, dashboard forms) plus the
count / page gap noted in Session 53 gave #418–#424. Sonnet sub-agents built #420, #423 and #424 in worktrees (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #418 backend — `ListCoffees` / `ListShops` run count + page in one read-only REPEATABLE READ transaction (`Store.inSnapshot`).
- #419 backend — required text needs a visible rune (`hasVisibleRune` in `graph/helpers.go`): only ZWJ, U+034F, variation
  selectors or combining marks is BAD_USER_INPUT. Emoji sequences and accented letters pass. Table test.
- #420 backend — `twfmt.foldConfusables` maps Cyrillic / Greek look-alikes to Latin before `IsReservedDisplayName`
  ("Аdmin", "Suрport" refused; "Наташа", "Γιώργος" allowed).
- #421 cross-cutting — admin `deleteComment` on someone else's comment needs a reason (`moderationReason`); the coffee page
  gives admins `ReasonPrompt` (moved to `components/admin/ReasonPrompt.tsx`), `deleteControl` helper + test; integration test.
  `MEDIA_CLEANUP_MAX_FRACTION` refuses NaN / Inf; `holdOrder` sorts / dedupes canonical UUIDs (non-UUID = insufficient stock).
- #422 frontend — `AuthForm` and the account password forms `method="post"` + `<noscript>` "needs JavaScript" note
  (`auth.needsJs`); `tests/passwordForms.test.mjs` guards every form in a file with a password field.
- #423 frontend — Save / Follow / coffee-details save use `aria-disabled` + guard (focus stays); "Added to cart", details saved
  and account "Saved" messages sit in always-mounted `role="status"` nodes. Source tests in `tests/a11y.test.mjs`.
- #424 cross-cutting — while auth is `loading` (no JS) the comment form, Save and Follow show their sign-in links
  (`showSignInLink`, `followControl`); e2e no-JS step `nojs-comment-signin-link`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend: tsc, lint, `npm test` (386), `next build`; `next start` + curl: /login's form is `method="post"` with the noscript note,
  and a form POST to /login re-renders the page (200). `docker compose config`, `check_brief.sh`.
- Not run here: compose stack, smoke, Playwright / axe incl. the new no-JS step (CI `stack` runs them). #423's focus and
  announcements and #421's admin prompt were checked by reading and source tests, not in a browser or screen reader.

### Decisions / deferred (anything the next session or the owner should know)
- An admin can no longer delete someone else's comment without a reason (API and UI); authors still delete their own freely.
- Confusables cover common Cyrillic / Greek look-alikes only, not the full Unicode confusables table; reports stay the backstop.

## Session 53 — 2026-11-19 — Audit: loaders per mutation field, image key shape, no-JS menu return, region names (eight slices)
PR: #417

No session PR open (only dependabot's), no owner answers on questions, nothing pickable. Two Sonnet audits (backend: jobs /
worker, storage, rate limits, search, loaders, list resolvers, admin; frontend: cart, map, shops, dashboard options / uploader,
i18n, CSP, auth routes, sitemap, /admin) gave #409–#415; a Sonnet sub-agent built #411–#415 in a worktree (cherry-picked).
Checking #412 showed no-JS visitors only reach the switch on /menu, which led to #416.

### Shipped (one line per slice: area — what — key files)
- #410 backend — `checkMediaURL` also requires `storage.IsImageKey` (NewKey's `<kind>-<24 hex>.<jpg|png|webp>`), so an
  un-issued path under the own prefix (`x.html`, a bare name, a thumbnail) is refused. Table test + integration assertions.
- #409 backend — `freshLoadersPerMutation` (`AroundRootFields` in `NewServer`): each mutation root field gets new request
  loaders, so a later alias never reads a comment count / shop coffee count / variants / coffee / shop cached before an
  earlier alias's write. Integration test (two comments; unpublish + publish) fails without it.
- #411 frontend — origin `<optgroup>` headings through `t()` (`regionKey` in `lib/filterOptions.ts`, `region.*` keys incl.
  Middle East); unknown regions shown as stored.
- #412 frontend — `LanguageToggle`'s form `next` keeps the query string (`nextWithSearch`; `useSearchParams` under Suspense).
- #413 frontend — deleting an option drops it from the editor at once (`withoutVariant`) and clears busy in `finally`, so a
  failed reload no longer leaves a dead row.
- #414 frontend — dashboard `stockStatus` counts only `isBuyable` options (NT$0 rows are sold out, as buyers see them).
- #415 frontend — the location picker's draggable pin has a `title` / `alt` (`dash.pinLabel`).
- #416 cross-cutting — no-JS header menu link is `/menu?from=<path + query>` (`menuHref`); /menu validates it (`menuFrom`,
  `safeNext`) and sends the language switch and login / register back there. e2e no-JS step + `smoke.sh` check the round trip.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (local PostgreSQL 16).
- Frontend: tsc, lint, `npm test` (381), `next build`; `next start` + curl confirmed the `/menu?from=` link, the switch's
  `next` and the login `?next=` in the rendered HTML (and that a foreign `from` is ignored). `docker compose config`, `check_brief.sh`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe incl. the changed no-JS nav step (CI `stack` runs
  them). #411, #413–#415 checked by helper tests, not in a browser or screen reader.

### Decisions / deferred (anything the next session or the owner should know)
- Fresh loaders per mutation field replace per-key clearing as the general rule; `ClearSaved` / `ClearFollowed` stay for
  reads inside one field. Queries keep one loader set for the whole request.
- Minor, not filed: `ListCoffees` / `ListShops` count and page in separate statements, so a concurrent publish can make
  `total` and `nodes` disagree for one response.

## Session 52 — 2026-11-19 — Finished a stalled run's branch; emptied /account pages, focus after removal, "comment posted" (nine slices)
PR: #408

No open session PR (only dependabot's). An earlier run (branch `claude/gracious-davinci-zpddi2`, 2026-11-19 00:09–00:18 UTC)
opened #399–#407, committed six of them and stopped before opening a PR. This session fast-forwarded onto that branch, reviewed
it, built the three left (#404–#406) and shipped all nine. No owner answers on questions; nothing else is pickable.

### Shipped (one line per slice: area — what — key files)
- #399 frontend — listings clamp `?page=` (huge values no longer error) and hide the pager past the last page (`lib/pagination.ts`).
- #400 frontend — /coffees `?min=0` is no filter: no "NT$0+" chip, not counted in "Filters (n)" (`coffeeFilters`, `coffeeQuery`).
- #401 backend — `canonicalUUID`: unsave / unfollow and `reorderShopCoffees`' lineup check use the canonical spelling, so
  uppercase / braced IDs clear the right loader keys (`graph/helpers.go`, integration test).
- #402 frontend — past-the-end listing pages are `noindex` (`lib/seo.ts`).
- #403 frontend — "load more comments" reads the first page's size from props, so it survives a refresh after posting.
- #407 frontend — "sign out everywhere" / delete account cancel a pending refresh retry and bump the auth epoch, as logout does.
- #404 frontend — /account Saved coffees, Followed shops, My comments (and the dashboard feed): emptying the shown rows while
  more exist fetches the next page instead of the empty state (`emptiedWithMore` in `lib/loadMore.ts`).
- #405 frontend — after unsave / unfollow / delete comment / resolve report, focus goes to the next row's action, else the
  previous, else the section heading (`lib/rowFocus.ts` + `components/focusAfterRemoval.ts`, rows marked `data-row` /
  `data-row-action`); admin reason prompts return focus to their trigger on cancel and after suspend / reinstate.
- #406 frontend — posting a comment announces `comments.posted` in a `role="status"` line and refocuses the textarea.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`; integration tests with `-race` against a local PostgreSQL 16 (`scripts/test_db.sh`).
- Frontend: `tsc --noEmit`, lint, `npm test` (376 pass), `npm run build`; `docker compose config`, `check_brief.sh`.
- Not run here: no Docker daemon, so no full stack, `smoke.sh` or Playwright / axe (CI's `stack` job runs them). The focus
  moves (#405, #406) were not tried in a real browser or screen reader.

### Decisions / deferred (anything the next session or the owner should know)
- Focus after removal waits for the row to leave the DOM with a MutationObserver (≤ 10 s), so it also works for
  server-rendered rows removed by `router.refresh()`; it only moves focus if focus was lost (on `<body>`).
- The queue is empty apart from slices blocked on #199 / #200 / #201 / #205; the owner's answers are what unblock work.

## Session 51 — 2026-11-18 — Audit: confirm focus, NT$0 card price, refresh chains, display names, char limits (seven slices)
PR: #398

No session PR open (only dependabot's #252 / #314–#316 / #377), no owner answers on questions, one pickable slice (#389). Two
Sonnet audits (backend: auth, twfmt, account / shop / comment resolvers, CHECKs vs Go; frontend: login / register, shop forms,
coffee page, lib helpers) gave #392–#397. A Sonnet sub-agent built #394 / #395 in a worktree (cherry-picked); the rest here.

### Shipped (one line per slice: area — what — key files)
- #389 frontend — /account "sign out everywhere" / "delete account" rows: Yes focused on open (and after a failed sign-out),
  trigger refocused on Cancel / Esc / failed delete (`useConfirmFocus`, `confirmFocusTarget`); e2e step `account-confirm-focus`.
- #393 frontend — `fromPrice` (moved to `lib/pricing.ts`, re-exported from `lib/api.ts`) skips NT$0 options like `isBuyable`.
- #392 frontend — create shop: `CONFLICT` on `owner` reloads and shows the existing shop; only `slug` says "URL taken"
  (`lib/dashboard/createShop.ts`).
- #397 backend — `RevokeUserRefreshTokens` clears `replaced_by` on the user's tokens, so replaying an older chain token after
  password change / sign out everywhere is refused, not treated as theft (which ended the new session). Integration test.
- #396 backend — `IsReservedDisplayName`: admin / staff / support / official / moderator match whole ASCII words (case-change
  split, single letters joined, plural s); brand and CJK words still match anywhere. "Badminton", "Stafford" accepted.
- #394 frontend — `pickComment`: a local edit wins only while its `editedAt` is not older than the props'.
- #395 frontend — native `maxLength` dropped where limits are in characters (display name, shop create / profile, producer /
  region); coffee name / description cut by characters (`capChars` / `capInput`); create-shop checks lengths by runes;
  `tests/maxLength.test.mjs` allows only slug 48, year 4, admin search 100, `SEARCH_MAX_CHARS`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (PostgreSQL 16 here); the #397 test
  fails without the fix (replay reported as theft) and passes with it.
- Frontend: tsc, lint, `npm test` (369), `next build`; `docker compose config`, `check_brief.sh`.
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe incl. the new /account focus step (CI `stack` runs it).
  Form changes (#392, #394, #395) checked by helper tests, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- Not filed: the contact filter refuses "Honey.Me" / "Natural.Top" (bare `name.tld` with no space after a full stop) — a
  deliberate trade-off of #286 (filters only raise the cost); revisit if sellers complain. An unconfirmed note: two concurrent
  refreshes of one token could leave a browser holding the revoked successor; the BFF serialises refreshes, so not filed.
- New `question` issues: none.

## Session 50 — 2026-11-18 — ECPay vector, cart write locking, backup / ops fixes, dashboard state races (twelve slices)
PR: #391

No session PR open (only dependabot's #252 / #314–#316 / #377), no owner answers on questions, no pickable slices. Three
general-purpose audits (backend Stage 2 code, ops scripts / nginx / compose, dashboard / account / auth UI) gave the findings
filed as #379–#390; #378 is the ECPay vector (recomputed here and matched to ECPay's published value). Sonnet sub-agents built
#380–#388 in worktrees (cherry-picked); #378, #379, #390 were built here. #389 was filed and left open.

### Shipped (one line per slice: area — what — key files)
- #378 backend — `TestCheckMacValueOfficialVector` holds ECPay's documented example (Apple iphone 15, NT$30000, stage
  HashKey / HashIV → `6C51C9E6…B840`) and no longer skips; `Verify` table test (lowercase, missing, tampered, extra field).
- #379 backend — `acceptCartPrice` / `removeFromCart` run under `LockCart`; existing lines change through `SetCartLineQuantity`
  (quantity only, `ErrNotFound` if gone), so an accepted price isn't written back and a removed line isn't revived.
- #380 cross-cutting — an accepted shrink stores a `shrink_accepted_<stamp>` marker; the size guard compares only with dumps
  from then on (`store_markers`, `backup.sh`); self-test covers fail → accept → pass → fail again.
- #381 cross-cutting — backup service `init: true` + 30 s grace; `backup.sh` traps TERM / INT (long steps run in the
  background, age via a FIFO) so /fail is pinged and work dir / `.partial` removed; loop forwards TERM. Self-test cases 8–9.
- #382 cross-cutting — local `BACKUP_TARGET` must be `/backups`, under it, or a mount point (`BACKUP_TARGET_ANY=true` to skip).
- #383 cross-cutting — nginx `/_next/static/` sends immutable only for 200 / 206 / 304 (`$static_cache_control`); smoke check.
- #384 cross-cutting — `migrate.sh` creates `schema_migrations` / baseline rows inside the advisory-locked transaction.
- #385 cross-cutting — `.env.example` leaves `S3_ENDPOINT` empty so compose derives it from `HTTP_PORT`; HTTP_BIND comment fixed.
- #386 frontend — Dashboard row actions update the current list (`updateCoffees`, `restoreOrder`, pending id Set, deleted ids
  kept out of later "load more" pages).
- #387 frontend — option editor: functional updates (`lib/dashboard/editorState.ts`); a failed refetch keeps the editor with
  an inline retry (`cf.reloadFailed` / `cf.reloadRetry`).
- #388 frontend — `ImageUploader` one busy phase until `onUploaded` settles, `onBusyChange`; gallery locks its buttons and
  appends to the latest list (`appendImage`).
- #390 frontend — `SignInAgain` ignores a second Enter while signing in (ref guard).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a fresh `scripts/test_db.sh` DB (PostgreSQL 16 here).
- Frontend: tsc, lint, `npm test` (363), `next build`; `docker compose config`, `check_brief.sh`; `backup_selftest.sh`.
- `migrate.sh`: two concurrent runs on fresh DBs (3 rounds × 2) exit 0 — the old script also passed, so the race was not
  reproduced; the fix follows from the code.
- Not run here (no Docker daemon): compose stack, smoke (incl. the new chunk-cache check), nginx `-t`, Playwright / axe, the
  encrypted S3 backup drill (CI `stack` covers them). Backup S3-mode marker path untested locally. Dashboard / editor / gallery
  races were checked by unit tests of the helpers, not in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- #389 (/account confirm steps lose focus) filed as an open p3 slice for the next session.
- Not filed: the worker's 10 River slots can wait for connections when `DB_MAX_CONNS=5` (no deadlock; only a no-op job today).
- New `question` issues: none.

## Session 49 — 2026-11-18 — No-JS language switch, cart price consent and a11y, proxy CIDRs (eight slices)
PR: #376

No session PR open (only dependabot's #252 / #314–#316), no owner answers on questions, one pickable slice (#367). Session 48's
audit leftovers and a general-purpose cart audit became #369–#375. Sonnet sub-agents built #367 / #373, #370 and #372 / #374 in
worktrees (cherry-picked; one CartView conflict with #371 merged by hand); #369, #371, #375 were built here.

### Shipped (one line per slice: area — what — key files)
- #369 backend — `ParsePrefixes` turns `::ffff:a.b.c.d/N` (N ≥ 96) into the IPv4 prefix (clients are unmapped before matching);
  the production guard refuses any entry covering a whole family, incl. `::ffff:0:0/96` (`trustsEveryone`, `config.go`).
- #371 cross-cutting — `acceptCartPrice(id, expectedPriceTwd: TWD!)`: one CTE updates only while the option still costs that,
  else `ErrPriceMoved` → BAD_USER_INPUT field `expectedPriceTwd`, /cart reloads with `cart.error.priceMoved`; integration test.
- #370 frontend — /admin: a moderation action bumps a version that reloads the audit log's first page (`nextReloadVersion`).
- #373 frontend — language switch's accessible name starts with its visible word (`lang.toggleAria`; WCAG 2.5.3).
- #367 frontend — `LanguageToggle` is a `<form method=post action=/api/locale>`; the route checks Origin like the auth BFF, sets
  the same cookie and 303s to `safeNext` (`lib/i18n/localeForm.ts`); JS path unchanged; e2e no-JS step on /menu.
- #375 frontend — `cartProblem(code, field, available, "add" | "set")`: "you can add N more" / "no more" after an add, "at most N"
  / "sold out" after a quantity change; `available` was never the stock.
- #372 frontend — `AddToCart` shows the "Log in to add to cart" link while auth is loading (so in no-JS HTML), not a dead
  button (`lib/cartUi.ts` `addToCartMode`); e2e no-JS step.
- #374 frontend — /cart: quantity is a draft saved once by "Update"; busy controls `aria-disabled` + guards instead of
  `disabled`; focus moves to the next / previous line or the heading after remove (`focusTargetAfterRemove`); e2e updated.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...` against a fresh `scripts/test_db.sh` DB (PostgreSQL 16 here); `-race` left to CI.
- Frontend: tsc, lint, `npm test` (352), `next build`; `docker compose config`, `check_brief.sh`; e2e files syntax-checked.
- `/api/locale` checked live on `next start`: same-site POST → 303 `/menu` + `locale=en; Path=/; Max-Age=31536000; SameSite=lax`;
  foreign Origin → 403; `next=//evil.example` → `/`.
- Not run here: compose stack, smoke, Playwright / axe (CI `stack`), so the no-JS steps, the Update button and focus moves are
  checked only by CI. With JS, a signed-in visitor briefly sees the sign-in link until auth resolves (#372 trade-off).

### Decisions / deferred (anything the next session or the owner should know)
- Accepted, not filed: `ErrorState` pages answer HTTP 200 (they are `noindex` since #347; Next can't set a status from a server
  component without losing the specific message).
- New `question` issues: none.

## Session 48 — 2026-11-17 — Audit: pool floor, NT$0 options, error caching, map / admin / drawer fixes (ten slices)
PR: #368

No session PR open (only dependabot's #252 / #314–#316) and no owner answers on questions; every open slice was blocked. Two
general-purpose agents audited less-covered code (backend: loaders, config, sweeps, listings; frontend: home, /map, /menu, /admin,
graphql client, Leaflet, i18n); their confirmed findings became #357–#367. Sonnet sub-agents built #360, #362 / #363 / #365 and
#364 / #366 in worktrees (cherry-picked); the rest were built here.

### Shipped (one line per slice: area — what — key files)
- #357 backend — `DB_MAX_CONNS` must be ≥ 5: each sweep holds a lock connection while its SQL needs another, so 1–3 could hang
  the pool and every request (`config.DBPool`, `minDBConns`; `.env.example`).
- #358 backend (+ frontend) — options cost ≥ NT$1 (`checkPrice`, #292 2a); stored NT$0 rows aren't buyable: one `buyableVariant`
  rule in `buyableCond`, the from-price join, the price filter and similar's in-stock order; `isBuyable` (`lib/pricing.ts`),
  JSON-LD and the dashboard forms (`LIMITS.minPriceTwd`) follow. Integration test `free_option_integration_test.go`.
- #359 cross-cutting — `METRICS_ADDR=` (set, empty) disables /metrics (`getOrEmpty`); compose uses `${METRICS_ADDR-:9100}`.
- #360 backend — `saveCoffee` / `unsaveCoffee` / `followShop` / `unfollowShop` clear their loader keys (`ClearSaved`,
  `ClearFollowed`), so a later alias in the same request sees the write.
- #361 frontend — `cachedServerQuery` caches the parsed answer with `unstable_cache` (same 60 s + tags), not the HTTP 200, so a
  GraphQL error isn't served to everyone for a minute (`catalogueClient`, `catalogueCacheKey`, `tests/catalogueCache.test.mjs`).
- #362 frontend — `ReportButton` keeps its `Drawer` mounted so Esc / × returns focus to "Report"; a test forbids `&& <Drawer`.
- #363 frontend — Leaflet zoom titles + popup close label translated (`mapControlLabels`), plain attribution prefix (no yellow
  flag) on /map and the dashboard `LocationPicker`.
- #364 frontend — /map "N more — see all" links to `/shops?city=` (`cityShopsHref`); /shops reads `city` with a removable chip,
  noindex like `?q=`, canonical unchanged; `shops.emptyCity`.
- #365 frontend — footer year via `taipeiYear()` (moved to `lib/taipei.ts`).
- #366 frontend — /admin "More" drops pages from an older search (`mergeAdminPage`, generation ref) and shows `admin.loadError`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, fresh `scripts/test_db.sh`); `-race` left
  to CI. Frontend: tsc, lint, `npm test` (345), `next build`; `docker compose config`, `check_brief.sh`.
- #361 checked live: API + `next start` behind a fake GraphQL proxy answering 200 + `errors`: the home page showed "unavailable",
  then data on the very next request once the proxy recovered; four further home loads made no API request (cache still works).
- Not run here (no Docker daemon): compose stack, smoke, Playwright / axe (CI `stack`). Drawer focus and the Leaflet labels were
  not checked in a browser here; e2e covers /map and the report flow in CI.

### Decisions / deferred (anything the next session or the owner should know)
- NT$0 options follow #292's safe default 2a (NT$1 minimum for anything a cart can hold); stored rows aren't rewritten.
- New slice #367 (no-JS language switch on /menu) left open, unclaimed. Audit leftovers not filed: `ErrorState` pages answer
  HTTP 200, an IPv4-mapped CIDR in `TRUSTED_PROXIES` matches nothing, the audit log doesn't refresh after a moderation action.

## Session 47 — 2026-11-17 — Audit: SEO on errors and stock, backup / migrate guards, search phrases (nine slices)
PR: #356

No session PR open (only dependabot's #252 / #314–#316) and no owner answers on questions; every open slice is blocked. An
Explore agent audited the areas earlier audits skipped (coffee / shop page SEO, sitemap, save / follow, search, rate limiter,
worker, i18n, migrate / backup / restore scripts); its confirmed findings became #347–#355. Two Sonnet sub-agents built
#347 / #353 and #349 / #350 / #355 in worktrees (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #347 frontend — coffee / shop pages whose data failed to load are `noindex, follow` (`errorPageMetadata`, `lib/seo.ts`).
- #348 cross-cutting — `backup.sh` compares with the **largest** stored dump, so the shrink guard holds every night until an
  operator runs once with `BACKUP_ACCEPT_SHRINK=true`; a failed S3 listing fails the run. `scripts/backup_selftest.sh` (fake
  pg_dump, local target) in CI; docs/BACKUP.md, `.env.example`.
- #349 frontend — coffee JSON-LD offers priced from options that are available **and** in stock (as the page); else OutOfStock.
- #350 frontend — options table: available but 0 stock reads sold out (`variantState`, `lib/pricing.ts`).
- #351 backend — `ratelimit` rounds the wait **up** (`ceilSecond`): waiting Retry-After is enough (2.4 s was reported as 2 s).
- #352 cross-cutting — `migrate.sh`: marker for 024 (every migration has one; the self-test checks each is false before and true
  after its migration via `MIGRATE_PRINT_MARKER`), error lists the versions, server wait by the clock + `PGCONNECT_TIMEOUT`.
- #353 frontend — Save / Follow sign-in links keep `?page=` / `?archive=` (`loginHrefFrom`, `lib/navMenu.ts`).
- #354 backend — coffee search joins adjacent words spelling a synonym member ("Costa Rica" → 哥斯大黎加), `search.Phrases`;
  `searchTerms` query reports it as one term. Shop / admin search unchanged.
- #355 frontend — shop JSON-LD: coffees as a separate `ItemList` (positions continue across pages), no price-less Offers.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, fresh `scripts/test_db.sh`); the local
  `-race` run hit a 10-minute limit, so race checking is CI's. `migrate_selftest.sh` (all 27 markers) and `backup_selftest.sh` locally; the backup self-test fails against the old script.
  Frontend: tsc, lint, `npm test` (334), `next build`; `docker compose config`, `check_brief.sh`.
- Not run here: compose stack, smoke, Playwright, the S3 backup drill (CI `stack`). JSON-LD not run through Google's validator.

### Decisions / deferred (anything the next session or the owner should know)
- `BACKUP_ACCEPT_SHRINK` is per run only (not in compose's environment), so the guard can't be left off by accident.
- Audit leftovers not filed: the worker's River concurrency equals its DB pool (only a noop job exists yet; revisit with real
  jobs), and `CommentForm`'s sign-in link (coffee pages carry no list query, so nothing is lost today).

## Session 46 — 2026-11-17 — Audit: error messages, load-more races, logout race (eight slices)
PR: #346

No session PR open (only dependabot's #252 / #314–#316) and no owner answers on questions; every open slice is blocked. An
Explore agent audited the auth BFF, /account, dashboard forms, cart, /map and comment UI (rules 2, 6, 10, 12 found clean); its
confirmed findings became #338–#345. Two Sonnet sub-agents built #339 / #341 and #342 / #343 / #345 in worktrees (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #338 frontend — "Load more" with removals in flight: `useLoadMore` (`components/useLoadMore.ts`, `lib/loadMore.ts`) subtracts rows
  removed since the load began from the offset, refetches a page a removal overtook, and merges into the list as it is now
  minus removed ids. Saved coffees, followed shops, both comment feeds.
- #339 frontend — `dashWriteError` (`lib/dashboard/writeError.ts`): SHOP_SUSPENDED / TAKEN_DOWN / RATE_LIMITED messages in every
  seller form (shop profile, create shop, coffee details, new coffee, options, uploader, shop images, gallery).
- #340 cross-cutting — `updateProfile` with the unchanged name returns the user without writing or spending `ProfileUser`; the form
  skips the request (`displayNameChanged`) and shows the wait on RATE_LIMITED. `TestAccount` cases.
- #341 frontend — BAD_USER_INPUT on shop / profile text names invisible characters (`lib/textInput.ts`, `form.error.badChars`)
  unless the value really is too long; CreateShopForm handles `description`.
- #342 frontend — deleting an already-deleted comment removes the row (`deleteOutcome`); RATE_LIMITED shows the wait.
- #343 frontend (stage 2) — a cart problem whose line vanished on reload shows above the lines (`orphanProblem`).
- #344 frontend — logout during a token refresh: `createAuthEpoch` drops refresh results that started before a login / logout
  (here or another tab); logout waits for the in-flight refresh and posts under the cross-tab refresh lock.
- #345 frontend — password minimum counted in characters like `auth.ValidatePassword` (`lib/auth/password.ts`), max 72 bytes.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, fresh `scripts/test_db.sh`).
  Frontend: tsc, lint, `npm test` (all pass), `next build`; `check_brief.sh`.
- Not run here: compose stack, smoke, Playwright (CI `stack`). None of the UI changes were exercised in a browser; the races
  (#338, #344) are covered by the pure helpers' tests only.

### Decisions / deferred (anything the next session or the owner should know)
- A display-name save with the same name is a no-op and is not rate limited (the limit counts changes).
- #339 doesn't add the "shop suspended" banner to the dashboard sub-pages; each write now explains it instead.

## Session 45 — 2026-11-16 — Audit: upload keys, past-the-end pages, /admin count (four slices)
PR: #337

No session PR open (only dependabot's #252 / #314–#316) and no owner answers on questions; every open slice is blocked. An
Explore agent audited uploads, comments / reports, listings and /admin; four confirmed findings became #333–#336. Its fifth
("N more" on /map should filter /shops by city) was dropped: the owner chose no city filter on #50. A Sonnet sub-agent built
#334 and #335 in a worktree (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #333 backend — `createImageUpload` / `updateShop` / `updateCoffee` build S3 prefixes from the loaded row's id, not the
  client's spelling (upper-case / braced UUIDs passed `isUUID` but made keys the sweep and thumbnails never recognise); the
  thumbnail key is checked before the daily budget is spent. `graph/schema.resolvers.go`, `TestImageUploads` cases.
- #334 frontend — `pastLastPage()` (`lib/pagination.ts`): `/coffees`, `/shops`, `/shops/[slug]` (+ archive) past the last page
  show "This page is empty" + a link to page 1 (`components/PastLastPage.tsx`) instead of "no coffees yet".
- #335 frontend — the uploader's progress bar has `aria-label` (`img.progress`); `tests/progressbar.test.mjs` keeps every
  `role="progressbar"` named.
- #336 cross-cutting — `Report.closedCount` (only on `resolveReport`'s answer: open reports closed on that target);
  `withoutTarget` subtracts it, so /admin's total counts reports on pages not loaded. `store.ResolveReport` returns the count.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, fresh `scripts/test_db.sh`); the
  #333 test fails without the fix. Frontend: tsc, lint, `npm test` (317), `next build`; `docker compose config`, `check_brief.sh`.
- Not run here: compose stack, smoke, Playwright (CI `stack`). Past-the-end pages not rendered in a browser.

### Decisions / deferred (anything the next session or the owner should know)
- `closedCount` is null outside `resolveReport`, rather than a separate payload type, so the mutation's shape stays `Report!`.

## Session 44 — 2026-11-16 — Navigation drawer tidy-up (one slice)
PR: #332

No session PR open (only dependabot's #252 / #314–#316) and no owner answers on questions. The only pickable slice was the
owner's #331; everything else waits on #199 / #200 / #201 / #205. Session 43 had just audited the code, so no new slices
were invented. The ECPay CheckMacValue vector is still missing: `developers.ecpay.com.tw` is outside this session's network.

### Shipped (one line per slice: area — what — key files)
- #331 frontend — drawer heading kept only for screen readers (`Drawer` `hideTitle`, sr-only `h2` still names the dialog);
  `NAV_HOME` 首頁 / Home first, above the sections, in the drawer and on /menu (its `h1` sr-only too); language switch in a
  row labelled 語言 / Language (`role=group`). `lib/navMenu.ts`, `NavMenuList`, `NavDrawer`, `app/menu/page.tsx`,
  `tests/navMenu.test.mjs`; new `e2e/nav.test.mjs` (keyboard open, name, Home, Esc returns focus; /menu without JS).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...` (no Go changes). Frontend: tsc, lint, `npm test` (315), `next build`;
  `docker compose config --quiet`, `check_brief.sh`.
- `e2e/nav.test.mjs` passed locally against `next start` (no backend; Chromium at `/opt/pw-browsers/chromium`, the e2e
  package's Playwright differs). Screenshots of the drawer and /menu checked by eye. Full stack / smoke / axe only in CI.

### Decisions / deferred (anything the next session or the owner should know)
- Home is a link above the sections rather than a section of its own (owner's sketch on #331). The sr-only headings keep
  the section labels at h3 (drawer) / h2 (/menu) so the heading outline doesn't change.

## Session 43 — 2026-11-16 — Audit: moderation gaps, stock holds, English plurals (six slices)
PR: #330

No session PR open (only dependabot's #252 / #314–#316) and no owner answers on questions. Only #324 was pickable, so an
Explore agent audited the store, resolvers, worker and frontend strings; its confirmed findings became #325–#329. A Sonnet
sub-agent built #329 in a worktree (cherry-picked; #324's `listCountKey` folded into its `pluralKey`).

### Shipped (one line per slice: area — what — key files)
- #324 frontend — `coffees.count` / `shops.count` `.one` / `.other` ("1 coffee", "1 shop") on /coffees, /shops, /account lists.
- #325 cross-cutting — `createShop` / `updateShop` run the city through `noContactInfo` / `noNewContactInfo` (stored cities can
  be sent back); both shop forms already place the error under the named field. `TestContactInfoRefused` cases.
- #326 backend — `ReserveStock`'s UPDATE also requires `publicCoffee` (draft, taken down, suspended shop → `ErrInsufficientStock`);
  `MaxHoldQuantity` = 1000 (stock_holds' CHECK) refused before SQL. `TestReserveStockOnlyPublic`, `TestHoldOrder` cases;
  `committedVariant` now publishes its coffee.
- #327 backend — `SaveCountsByCoffeeIDs`, `FollowerCountsByShopIDs`, `saveCountJoin`, `shopFollowerCountJoin` skip suspended
  users. `TestSuspendedUsersDontCount` (counts + MOST_SAVED / MOST_FOLLOWED, suspend and lift).
- #328 frontend — `commentInputErrorKey`: BAD_USER_INPUT on add / edit is "too long" only when over 500, else
  `comments.badChars` (invisible characters, e.g. a pasted zero-width space).
- #329 frontend — `pluralKey` (`lib/plural.ts`) for `coffees.comments`, `shops.coffeesCount`, `dash.variantsCount`, `map.count`,
  `map.moreShops`, `comments.remaining`, `error.rateLimited{Sec,Min}` (`rateLimitMessage()` now "1 minute"); unused-key test
  counts `x.one` / `x.other` as used when `x` is referenced.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, vet, `go test -race ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, fresh `scripts/test_db.sh`).
- Frontend: tsc, lint, `npm test` (314), `next build`; `docker compose config --quiet`, `check_brief.sh`.
- Not run here: the compose stack, smoke and Playwright (image builds can't reach the Go / npm proxies). CI's `stack` job runs them.

### Decisions / deferred (anything the next session or the owner should know)
- A reservation on a coffee buyers can't see answers like a sold-out one (`ErrInsufficientStock`); checkout can re-read the cart
  to say which line went away.
- Saves / follows by suspended accounts are kept, only not counted, so lifting a suspension restores them.

## Session 42 — 2026-11-15 — Audit of the cart and dashboard; dependabot majors (six slices)
PR: #323

No session PR open (only dependabot's #247 / #252 / #313–#316) and no owner answers on questions. Every open slice is
blocked (#219, #223, #226), so an Explore agent audited the newest code (cart, stock holds, worker, dashboard, account)
and its confirmed findings became #318–#322; #317 came from dependabot's #313. A Sonnet sub-agent built #320, #321 and the
cart half of #322 in a worktree (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #317 cross-cutting — `.github/dependabot.yml` ignores semver-major for `postgres`, `redis`, `getmeili/meilisearch`
  (compose); `docs/DEPLOY.md` "Upgrading Postgres to a new major" (backup → new volume → restore, bump the backup client).
- #319 backend — `cartUpdateProblem` refuses raising a line priced under NT$1 (same floor as add); `cart_test.go` cases.
- #318 backend + frontend — `Variant.onSale` (the raw switch; `isAvailable` stays "on sale AND stock > 0"); the dashboard
  row starts its checkbox from it, `variantRowDirty` (`lib/dashboard/variantSave.ts`) + test; `TestToVariantOnSale`.
- #320 frontend — `MIN_CART_PRICE_TWD`, `canAddToCart`, `lineQuantityChoices` (unavailable lines: lowering only) in `lib/cart.ts`.
- #321 frontend — `shouldReloadCart`: a refused write (`BAD_USER_INPUT` / `NOT_FOUND`) refetches the cart, message kept.
- #322 frontend — cart line controls named after the coffee (`cart.quantityFor` / `removeNamed` / `acceptPriceFor`),
  `.one` / `.other` for `cart.itemCount` and `nav.cartCount` ("bag(s)", `bagCountKey`); dashboard option rows are fieldsets
  with a hidden "{grind} · {weight} g" legend; e2e `headerCart` matches "Cart, N bags".

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, fresh `scripts/test_db.sh`).
- Frontend: tsc, lint, `npm test` (309), `next build`; `docker compose config --quiet`, `check_brief.sh`.
- Not run here: the compose stack, smoke and Playwright (Docker ran, but image builds can't reach the Go / npm proxies:
  the session's proxy CA isn't trusted inside build containers). CI's `stack` job runs them, incl. the changed cart e2e.

### Decisions / deferred (anything the next session or the owner should know)
- `Variant.onSale` is public like `stock`: on a sold-out option it only says whether the seller means to sell it again.
- Dependabot's #313 (postgres 18) and #247 (redis 8) should be closed by the owner; future majors won't be proposed.
- The audit also noted English "1 coffees" / "1 shops" counts (`coffees.count`, `shops.count`): #324.

## Session 41 — 2026-11-15 — Stage 1 closed out; Stage 2 groundwork before orders (six slices)
PR: #312

No session PR open (only dependabot's #247 / #248 / #252) and no owner answers on questions. Only three slices were
pickable (#295, #290, #291), each a batch, so each was split: the operations bullet of #295 became #309, points 2 + 5 of
#290 became #310 and the browser half of #291 became #311. Sonnet sub-agents built #309 (+ the worker part of #290) and
#311 in worktrees (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #295 backend — deleteComment answers NOT_FOUND for others' comments; "Most discussed" / popular skip suspended users'
  comments; the data export nulls names of coffees / shops the user can't see; `updateShop` lat / lng as a pair +
  `clearLocation` (migration 025 `shops_location_pair`; dashboard sends it when both fields are blanked); coffee cap
  re-counted under the shop row lock (`LockShopCoffeeCount`, two statements so READ COMMITTED sees the last insert);
  BFF forwards X-Real-IP on password / sign-out-everywhere / delete; password copy says a Chinese character counts as 3;
  `scripts/test_db.sh` (own test DB). Register enumeration + per-email lock-out accepted until #223 (brief).
- #309 cross-cutting — compose `x-hardening` (no-new-privileges, json-file rotation) + memory limits on every service;
  `cap_drop: ALL` on backend / frontend / migrate; backend `read_only` + tmpfs; nginx `/nginx-health` healthcheck and
  `limit_req` on `/health`; CI SeaweedFS 4.53 = compose; dependabot docker `/scripts`; `npm audit` on `e2e/`.
- #290 backend — migration 026: the variants → coffees touch trigger skips stock-only updates; `ShopCoffeeIDsForUpdate`
  skips archived coffees; `/app/worker` in the backend image with `worker health`, compose service under profile `worker`.
- #310 backend — migration 027 `stock_holds`; `store.ReserveLines` (sorted variant ids, all-or-nothing, hold ids in line
  order) and `store.ReleaseHold` (one statement, idempotent). Concurrency tests: opposite-order orders, duplicate releases.
- #291 backend — `OWN_SHOP` code; NT$1 minimum (never buyable below); `extensions.available` on "not enough";
  snapshot kept on add-more / quantity change, `acceptCartPrice(id)`; `cart_prune` sweep (90 days).
- #311 frontend — one line under Add to cart; header cart link with count (`CartLink`, `lib/cartStore.ts`); picker = stock
  minus cart; option + qty through login (`?option=&qty=`); accept-new-price on /cart; `e2e/cart.test.mjs`, axe on /cart
  (empty + filled), smoke requests /cart.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, and `go test -race ./...` with `TEST_DATABASE_URL` on a fresh `monicacafe_test`
  (PostgreSQL 16, migrations 001–027 via `scripts/test_db.sh`), incl. the error-code contract and the frontend
  query-cost test with the new `AcceptCartPrice` operation.
- Frontend: tsc, lint, `npm test` (303), `next build`. `docker compose config --quiet` (+ `--profile worker`),
  `check_brief.sh`.
- Not run here (no Docker daemon): the compose stack with the hardening, smoke and every Playwright test incl. the new
  cart journey and axe on /cart; the header at 390 px with the cart link was not looked at in a browser. CI's `stack`
  job runs them.

### Decisions / deferred (anything the next session or the owner should know)
- #292: 2a / 3a / 4a / 5a built as the safe defaults; 1 (exact stock shown to everyone) still waits for the owner.
- Paid holds stay unreleased; the orders slice (after #205) links order lines to holds and adds the expiry job.
- `migrate` runs with `cap_drop: ALL`: it needs the mounted scripts world-readable (a normal checkout is). If the stack
  job fails on it, drop that line.

## Session 40 — 2026-11-15 — Nine reference roasters, the values they need, UI polish, UI review analysis (thirteen slices)
PR: #308

No open session PR (only dependabot's) and no owner answers on questions. The owner had unblocked the reference-shop
slices by attaching locally collected lists (branch `platform-feature-sumry`, #168 (b)), so this session took all nine
(#170–#173, #299–#303) and #174, which they feed. Sonnet sub-agents built #294 and #298 in worktrees (cherry-picked).

### Shipped (one line per slice: area — what — key files)
- #170 cross-cutting — `reference_add(slug, jsonb)` loads a roaster's JSON array as printed; `reference_catalogue`
  origin / process / roast nullable + `blend`; `reference_accepted_gaps` (reviewed values with a reason, shown as
  "accepted", don't fail `--strict`); gap report shows loaded counts; self-test rewritten around made-up values and
  covering NULL origins, blends and accepted gaps; removal drops the new objects. Lab19: 21 coffees.
- #171 SEY (9), #172 Poma (18), #173 Onyx (33), #299 Coffee Collective (12), #300 La Cabra (8), #301 September (15),
  #302 Phil & Sebastian (20), #303 Monogram (45) — one `reference_add` block each in `scripts/seed_reference.sql`;
  the owner's files kept in `docs/reference-data/` (+ README).
- #174 backend — migration 024: Ecuador, Mexico; 18 varieties incl. `Mixed` (several cultivars in one lot); White
  Honey, Pulped Natural, Lactic, Yeast Inoculated, Co-Fermented, Thermal Shock, Sugarcane Decaf. ~80 aliases (spelling
  variants, multi-cultivar lists → Mixed, multi-step processes → the defining step). Accepted gaps: multi-country blends,
  lots printing no country / process, Poma's Danish research station. 159 of 181 coffees load; `--strict` passes.
  `health.ExpectedMigration` = 024. Smoke's limit-100 filter checks add `inStock: true` (reference coffees are sold out).
  Search synonym 厄瓜多 / 厄瓜多爾.
- #294 frontend — a coffee without a photo says its words once (tile on cards, plain tile on the coffee page;
  `lib/coffeeCard.ts`); no forced capitals in tiles; shop name truncates on cards; coffee page: price → add to cart →
  save → facts; /account: saved / following first + "Jump to"; seller form explains itself, "Shop web address"; solid
  danger button; /map lists cities with ≤ 5 shops + "N more" (`lib/mapList.ts`), no "no location" rows, overflow fix;
  `e2e/layout.test.mjs` (no sideways scroll at 390 px on 13 pages). Declined: 5 (#203), 9 (#177 (b) / #291), 11 (#226),
  the options table on the coffee page (only place sold-out options / stock show).
- #298 cross-cutting — `docs/ui-ux-review.md` (owner's review, verbatim) + `docs/ui-review-analysis.md` (13 ideas;
  recommends three: spec block, roast twin link, seller-made shop sections). Question #306, default "build none" (safe).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, and `go test -race ./...` with `TEST_DATABASE_URL` (PostgreSQL 16,
  migrations 001–024). Reference seed: CI's sequence (seed → `reference_gaps.sh --strict` → re-run → self-test → gaps →
  removal → nothing left) on a fresh DB, and an upgrade from master's seed on an existing DB. Local API: the three changed
  smoke filter checks pass with the reference shops loaded; reference shop / processes queried through GraphQL.
- Frontend: tsc, lint, `npm test` (297), `next build`. `docker compose config --quiet`, `check_brief.sh`.
- Not run here: the compose stack, `smoke.sh` in full and the Playwright suite (incl. the new layout test) — no Docker
  daemon; CI's `stack` job runs them. No before / after screenshots for #294 for the same reason.

### Decisions / deferred (anything the next session or the owner should know)
- Several cultivars in one lot → variety "Mixed"; multi-country blends aren't listable as such (main country +
  description). Question #307 (default: keep it so, safe).
- Onyx "Cold Brew" / "Eclipse" are blends printing one country: loaded as that country.
- Next: #295 (p3), then stage-2 #290 / #291; orders still wait on #205.

## Session 39 — 2026-11-14 — Audit fixes: moderation, query abuse, private reads, privacy, exposure, backups (eight slices)
PR: #296

No open session PR (only dependabot's) and no owner answers on any question. Every pickable slice was from the
2026-11-14 audit; all `stage-1`, so stage-2 #290 / #291 wait. I built #282–#284 and reviewed / merged #285–#289, which
Sonnet sub-agents built in worktrees (cherry-picked; conflicts in config / compose / backup.sh resolved by hand).

### Shipped (one line per slice: area — what — key files)
- #282 backend (+ dashboard) — migration 023 `coffees.removed_at / removed_by` (backfilled from the audit log);
  `adminUnpublishCoffee` is a takedown, new `adminRestoreCoffee` (`RESTORE_COFFEE`); publish / duplicate / delete answer
  `TAKEN_DOWN`; delete refuses (CONFLICT, field `reports`) while the coffee or its comments have an open report;
  `ownedShop` → `SHOP_SUSPENDED` for a suspended shop's owner; `suspendUser` also suspends the user's shop; follow /
  unfollow NOT_FOUND for suspended shops. Dashboard badge + messages (`lib/dashboard/takedown.ts`), /admin note.
- #283 backend — `User.shop` via a `ShopByOwner` loader; `TestFieldResolversHittingTheStoreArePriced` (AST scan of
  `schema.resolvers.go` vs `complexityRoot`); ≤ 20 root fields per operation; scan cost 100 on coffees / shops /
  popular / following; `checkStringArgs` refuses control characters (NUL) and > 10,000-character strings before SQL;
  slug / city / flavorNote caps; comment / save / follow / report limiters spent before lookups;
  `RATE_LIMIT_ACCOUNT_WRITE_USER` (60/5m) for deleteComment, logoutEverywhere and every admin mutation.
- #284 backend — `tokenGate` checks signed-in queries too (one PK read): a stale token runs as anonymous, `me` answers
  UNAUTHENTICATED (the client refreshes). Rule 12 in CLAUDE.md. Integration test after changePassword / admin revoke.
- #285 frontend — `lib/dashboard/stripMetadata.ts` (JPEG APPn / COM, PNG text / eXIf / tIME, WebP EXIF / XMP; a
  minimal EXIF keeps a non-1 orientation), wired for originals, re-encodes and thumbnails; canvas fallback, else refused;
  DEPLOY.md: exiftool procedure for existing objects.
- #286 backend — `twfmt` contact filter normalises (NFKC, Chinese / circled numerals, `[.]`, 小老鼠 …) and knows
  platform words; runs on shop / coffee name, producer, region, flavour notes, display name; blank-looking letters
  refused; reserved display names (admins exempt); `RATE_LIMIT_PROFILE_USER` (10/1h); `User.role` nullable, hidden from
  other viewers.
- #287 cross-cutting — nginx bound to `${HTTP_BIND:-127.0.0.1}`; `REAL_IP_FROM` template (`real-ip.conf`, included by
  name: the image's own `default.conf` must not load); production `Validate` refuses localhost / non-https
  CORS_ORIGIN and SITE_URL, default TRUSTED_PROXIES, published S3 key, SEED_DEMO_DATA, BACKUP_ALLOW_PLAINTEXT; MEILI_KEY
  passed; DEPLOY.md "before you expose it".
- #288 cross-cutting — `mediaclean.Decide` refuses a sweep when nothing is referenced or > `MEDIA_CLEANUP_MAX_FRACTION`
  (0.2) would go, `MEDIA_CLEANUP_DRY_RUN`; nginx long cache only on GET / HEAD 200 / 206 / 304, errors `no-store`;
  `BACKUP_MEDIA` mirror + `restore_media.sh` + CI image drill; smoke asserts unsigned PUT, wrong type, listing refused.
- #289 cross-cutting — backup.sh streams pg_dump into age, keeps 7 days + 4 Sundays by date, keeps-but-doesn't-prune a
  dump < 50 % of the last, `BACKUP_PING_URL` (+ `/fail`), success marker + compose healthcheck (26 h); restore.sh
  `--single-transaction`; migrate.sh verifies `MIGRATE_BASELINE` markers (001–023) and sets `lock_timeout`; passwords via
  PGPASSWORD; CI drill runs the encrypted S3 path (`backup_drill.sh`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, migrations 001–023) after every
  merge; `migrate.sh` on a fresh database, `migrate_selftest.sh`. Frontend: tsc, lint, `npm test` (295). `docker compose
  config --quiet`, `check_brief.sh`. Sub-agents: `next build` (#285), backup / restore / healthcheck / baseline in
  directory mode with age (#289), smoke assertions against a bare SeaweedFS 4.53 (#288), `nginx -t` (#288).
- NOT run locally: `docker compose up --build` (a Docker daemon started, but image builds fail on `go mod download`
  through the session proxy), so smoke, e2e, the nginx real-ip include, the cache headers, the aws-cli media / S3 backup
  paths and both CI drills are proven only in CI's `stack` job. No browser check of the dashboard takedown badge.

### Decisions / deferred (anything the next session or the owner should know)
- A suspended user's shop is suspended with them (own audit entry); reinstating the user leaves the shop suspended.
- Duplicating a taken-down coffee is refused outright (rather than copying the flag).
- Signed-in queries now cost one DB read each (#284); anonymous requests are unchanged.
- Invalid comment / report / save targets now spend a token (#283); input-validation errors still don't.
- No admin UI yet for `adminRestoreCoffee` (API only); add a coffee list to /admin with #294 or a new slice.
- Admins are exempt from the reserved display-name check (#286).

## Session 38 — 2026-11-14 — Stage 2 opens: groundwork (#237) and the cart (six slices)
PR: #281

The owner answered #197: start Stage 2 now and keep the blocked stage-1 slices in the queue. Recorded in the brief and closed
#197. No other question had owner answers; no open session PR (only dependabot's). #237 (groundwork) was one large issue, so
I split it into four slices (#276–#279) and closed it with the order-table design note in the PR; then the cart API (#21)
and a new UI slice (#280). A Sonnet sub-agent built #279 in a worktree (cherry-picked and reviewed); the rest I did.

### Shipped (one line per slice: area — what — key files)
- #276 backend — `money.TWD.UnmarshalGQL` refuses fractions, negatives, NaN / Inf and amounts above `money.Max`
  (NT$10,000,000), accepts whole json.Number / strings; table test (`platform/money`).
- #278 backend — migration 020: `variants.updated_at` (trigger, `clock_timestamp()`, only on a real change),
  `variants.archived_at` / `coffees.archived_at` with CHECKs (archived ⇒ unavailable / unpublished), live-only unique
  grind + weight, `delete_or_archive_variant()` / `delete_or_archive_coffee()` (archive when a foreign key refuses the
  delete). Every read skips archived rows (`publicCoffee`, owner lists, variant reads, duplicate). `Variant.updatedAt`.
- #279 backend — River v0.51.2 (`internal/jobs`: `NoopArgs` / `NoopWorker` / `NewClient`), `cmd/worker` with
  `signal.NotifyContext`, 25 s drain then `StopAndCancel`; migration 021 = River's own SQL v1–8 (the `pending` enum value
  moved into `CREATE TYPE`, since one transaction can't use a value it just added) + `river_migration` rows. ECPay vector
  test added but skipped: developers.ecpay.com.tw is blocked by the session proxy.
- #277 cross-cutting — `store.ReserveStock` / `ReleaseStock`; `UpdateVariantInput.expectedStock` → `STOCK_CHANGED` (Go +
  `lib/errors.ts`); dashboard option row sends stock only when changed, with the stock it loaded, and on STOCK_CHANGED
  reloads and asks to save again (`lib/dashboard/variantSave.ts`). 50-goroutine test: exactly 10 of the last 10 bags sold.
- #21 backend — migration 022 `cart_items` (1–20, price snapshot, unique per buyer + option, cascades); `cart`,
  `addToCart`, `updateCartItem`, `removeFromCart` (`graph/cart.go`, `store/cart.go`); 50-line cap under an advisory lock;
  `RATE_LIMIT_CART_USER` (120/5m); cart in the data export; `Cart.items` priced at 50 × child.
- #280 frontend — `AddToCart` on the coffee page (option + quantity, sign-in link when signed out), `/cart` (`CartView`:
  grouped by shop, quantity, remove, price-changed / unavailable flags, totals, "checkout coming"), drawer link
  (`lib/navMenu.ts`); helpers in `lib/cart.ts`, queries in `lib/cartQueries.ts`; `tests/cart.test.mjs`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...` and `-race` on store / jobs with `TEST_DATABASE_URL` (PostgreSQL 16,
  migrations 001–022); `migrate.sh` on a fresh database and `migrate_selftest.sh` (sub-agent, with 021).
- Frontend: `npm ci`, tsc, lint, `npm test` (284), `next build`. The Go query-limit test validates the four cart operations
  against the schema (cost 954 each).
- Browser (API binary + `next start`, Playwright at 390 px): register → coffee page → add 2 → /cart → change to 1 → remove;
  no page errors. Fixed the phone layout it showed (line details and option picker squeezed).
- Not tested locally: `docker compose up --build` (image builds can't verify the session proxy's TLS certificate), so
  `smoke.sh` and the e2e suite run only in CI's `stack` job. ECPay's official vector (docs unreachable).

### Decisions / deferred (anything the next session or the owner should know)
- Order tables (design note on #237, built after #205 is answered): `orders` one per shop per checkout (if #205 (a)),
  `order_items` with snapshots of coffee name, grind, weight and unit price and `variant_id … ON DELETE RESTRICT` (so
  #278's archive path kicks in), `payments` (unique `merchant_trade_no`, amount, status), `payment_events` (raw ECPay
  callback log, unique on ECPay's trade number + type, idempotent), status enums `order_status` (PENDING_PAYMENT, PAID,
  SHIPPED, COMPLETED, CANCELLED, REFUNDED) and `payment_status` (PENDING, PAID, FAILED, REFUNDED).
- Cart lines cascade with a deleted option (a cart isn't history); order lines will not.
- Compose has no `worker` service; add it with the first real job (payment callbacks or hold expiry).
- Moved from the brief to keep it under 250 lines (still true):
  - **Coffee tile colour from the coffee id; Radix hex values copied, not a dependency** — the same coffee is the same
    colour everywhere and a rename doesn't change it; 85 MIT-licensed constants need no package (#111).
  - **JSON-LD via one escaped `dangerouslySetInnerHTML`** — React would HTML-escape script text and break the JSON;
    `serializeJsonLd` escapes `< > &` so seller text can't leave the script (#63).
  - **Revoked ≠ reused refresh tokens** — only a *rotated* token presented again means a copy exists (theft); a token
    revoked by logout or password change is just invalid, so old devices can't end the session that revoked them.
  - **Orphan cleanup matches keys by shape after listing first** — a CDN / `MEDIA_PUBLIC_URL` change can't make saved
    images look unreferenced; 24 h minimum age protects uploads not saved yet; ≤1000 deletes per run.

## Session 37 — 2026-11-14 — Search synonyms, data export, toolchain majors (six stage-1 slices)
PR: #275

No open PR from an earlier session (only dependabot's). No owner answers on any question (#203's safe defaults 3 / 5 / 6 / 7
are already built). Every open slice was blocked as in Session 36, so I filed six real `stage-1` gaps
(#269–#274) from the roadmap's "Things nobody has considered yet" (search in Chinese, data requests) and the open dependabot
majors, and built them. A Sonnet sub-agent did #271–#273 in a worktree (cherry-picked and reviewed); the rest I did.

### Shipped (one line per slice: area — what — key files)
- #269 backend — `internal/search`: curated zh-TW ↔ English synonym groups (regions, varieties, processes, tasting notes,
  mainland country names), accent / punctuation-insensitive lookup, simplified → traditional fold; each search word becomes
  `ILIKE ANY($n)` over ≤ 8 patterns (`store/coffees.go` `searchPatterns`). Table tests + integration test (Yirgacheffe →
  耶加雪菲, 埃塞俄比亚 → Ethiopia, 瑰夏 → Geisha, AND across words).
- #274 cross-cutting — `searchTerms(q)` query (same Go table); /coffees with `?q=` fetches descriptions (`@include`) and each
  card whose match isn't visible shows "Matched: <field> <mark>…</mark>" (`lib/searchMatch.ts`, longest synonym marked,
  ±24-char snippet; black underline, no colour). `tests/searchMatch.test.mjs`.
- #270 cross-cutting — `myDataExport`: one SQL `jsonb_build_object` snapshot (account, active sessions, comments, saves,
  follows, reports filed, account events, seller's shop + coffees + options); no hashes / tokens / other people's data;
  `RATE_LIMIT_EXPORT_USER` (10/1h, `.env.example`, compose). /account "Download my data" saves
  `monicafe-data-<Taipei date>.json`. Go integration test (contents, no secrets, no other user's data, rate limit); e2e
  journey downloads the buyer's file and checks saves / follows.
- #271 cross-cutting — Go 1.27.4 (`go.mod`, builder image, CLAUDE.md / README); Playwright 1.65.1 in `e2e/`. Supersedes
  dependabot #267 / #268 (1.27.5+ weren't on the toolchain proxy yet).
- #272 frontend — Node 26 LTS: `node:26.13.0-alpine` stages, CI `node-version: 26`, `@types/node` ^26. Supersedes #244 / #254.
- #273 frontend — ESLint 10.15 with `eslint-config-next` 16.4.6; no rule changes. Supersedes #251.

### Verification (what ran and passed; what was NOT tested and why)
- Backend on Go 1.27.4: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, migrations 001–019).
- Frontend on Node 26.13.1: `npm ci`, tsc, lint (ESLint 10), `npm test` (279), `next build`, `npm audit --omit=dev` (0).
  `docker compose config`, `check_brief.sh`.
- Local API binary + `next start` on the seed data: /coffees?q=jasmine / 瑰夏 / 埃塞俄比亚 show the matched line; the export
  downloads through the real UI (build with `NEXT_PUBLIC_GRAPHQL_URL`, since there was no nginx for same-origin `/graphql`).
- Not tested locally: `docker compose up --build`, the `golang:1.27.4-alpine` / `node:26.13.0-alpine` images and the e2e
  suite through nginx (CI's `stack` job covers them).

### Decisions / deferred (anything the next session or the owner should know)
- `eslint-config-next`'s bundled plugins (import / react / jsx-a11y) still declare `eslint <=9` as a peer; `npm ci` accepts
  the lockfile and every rule runs. Watch for a config release that lifts it.
- Open dependabot majors left: TypeScript 7 (#252), PostgreSQL 18 (#248, needs a volume dump / restore plan), Redis 8 (#247,
  Redis is reserved and unused; licence changed).
- Search: multi-word phrases ("Yirga Cheffe", "Costa Rica") only expand when typed as one word; CJK words glued to other text
  (耶加雪菲日曬) don't expand. Good enough for now; Meilisearch (Stage 3) would replace it.

## Session 36 — 2026-11-13 — Browser checks in CI, dependency upkeep, router tests (six stage-1 slices)
PR: #266

No open PR from an earlier session (only dependabot's). No owner answers on any question. Every open slice was blocked
(#170–#174 still can't reach the roasters' domains; #219 / #223 / #226 on #199–#201; #21 / #237 are `stage-2` and #197's safe
default keeps the stage rule), so I filed six real `stage-1` gaps (#260–#265) and built them. A Sonnet sub-agent did #262
in a worktree (cherry-picked and reviewed); the rest I did.

### Shipped (one line per slice: area — what — key files)
- #260 frontend — removed `framer-motion`, `zustand`, `@tanstack/react-query` (never imported); `tests/dependencies.test.mjs`
  fails when a runtime dependency isn't imported (peers / Next-loaded ones listed with a reason).
- #262 backend — `cmd/server/router.go` `newRouter(routerDeps)` (same middleware order); `router_test.go`: health routes,
  404 keeps security headers, no `/metrics` on the public router, playground only outside production, CORS allow / deny,
  oversized body refused, request ids kept / replaced.
- #261 cross-cutting — dependabot's Go group (gqlgen 0.17.98 → regenerated, chi 5.5, pgx 5.12, x/crypto 0.58), npm
  minor / patch, nginx 1.31.8, SeaweedFS 4.53, Meilisearch 1.56, alpine 3.24.4, checkout 7.0.1 / setup-go 7.0.0 /
  setup-node 7.1.0. New gqlgen returns the parser's token cut-off as `GRAPHQL_PARSE_FAILED`; `ErrorPresenter` maps it to
  `QUERY_TOO_COMPLEX` (contract unchanged, `TestTokenLimitErrorIsQueryTooComplex`). The builder stays on golang 1.26.11.
- #263 cross-cutting — `e2e/` (playwright 1.63.0, own lockfile, dependabot): seller registers, opens a shop, adds a coffee,
  uploads a photo (original + `.thumb.webp` PUT and readable via nginx), publishes, sees it on /coffees with the photo
  loaded; buyer saves / follows (counts, reload, /account), comments, the Roaster badge only on the seller's reply; no-JS
  list + coffee page. Runs after smoke in `stack`; failure screenshots uploaded (upload-artifact 7.0.2, SHA-pinned).
- #264 frontend — `e2e/a11y.test.mjs`: axe-core 4.14.0 on 13 pages (6 public, login / register signed out, account,
  dashboard, shop profile, new and edit coffee); serious / critical fail. It found `label-content-name-mismatch` on the
  header wordmark on every page (visible "monicafe" vs name "Moni Cafe"): a real space between the spans fixes it.
- #265 cross-cutting — `e2e/admin.test.mjs`: report a comment → non-admin sees nothing on /admin → `cmd/admin grant`
  (`E2E_GRANT_ADMIN`) → the admin takes it down with a reason → report closed, comment gone. Required in CI.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, migrations 001–019) on the
  updated dependencies.
- Frontend: tsc, lint, `npm test` (267), `next build`, `npm audit --omit=dev` (0). `docker compose config`, `check_brief.sh`.
- Local stack without compose builds (the containers can't trust the session proxy's CA for `go mod download` / `npm ci`):
  API binary + `next start` + SeaweedFS 4.52 and **nginx 1.31.8** containers on the host network. `smoke.sh` passed, and
  all 21 browser checks passed (journeys, axe, moderation).
- Not tested: `docker compose up --build` itself and the new Actions majors (CI covers both); SeaweedFS 4.53 locally (4.52
  was cached); the browser checks only run in Chromium.

### Decisions / deferred (anything the next session or the owner should know)
- Dependabot majors left open on purpose: TypeScript 7 (#252), ESLint 10 (#251), @types/node 26 (#254), Node 26 (#244),
  PostgreSQL 18 (#248, existing volumes need dump / restore), Redis 8 (#247). Golang 1.27 for the builder waits for go.mod.
  #253 (framer-motion) is moot: the package is gone.
- Browser checks register 5 users per run; with smoke's 2 that is 7 of `RATE_LIMIT_REGISTER_IP` (10/h) before the restore
  drill restarts the API. Raise the CI limit if more journeys are added.

## Session 35 — 2026-11-12 — Design system, forms, observability, reports, images (six stage-1 slices)
PR: #256 (also carries #255, session 34)

Session 34's PR #255 had two CI runs stuck in "queued" since 2026-11-11 20:31 UTC with no jobs; GitHub refused to cancel
or re-run them. Rather than push an empty commit, I verified #255 locally (backend `-race` with `TEST_DATABASE_URL` on
PostgreSQL 16, frontend tsc / lint / 219 tests / build), started this branch from its head and opened #256. Its first
CI run (#255 + #230) was green, incl. the full-stack smoke and restore drill. Merging #256 lands #255's commits and closes
#215, #217, #220, #222, #224, #229 and #231 via their `Closes` lines. No owner answers on any question. I built #230's primitives and
#232's helpers myself; Sonnet / Opus sub-agents did #230's sweep, #232's form wiring, #221, #225, #235 and #236 (worktrees,
then cherry-picked; #221 and #225 rebased by their agents onto the design system).

### Shipped (one line per slice: area — what — key files)
- #230 frontend — `lib/ui.ts` recipes + `components/ui/` (Button primary / secondary / quiet / danger, md 44 px / sm
  36 px, Link or button, pending; Field + Input / Select / Textarea with `aria-describedby` / `aria-invalid`; Card,
  PageTitle, SectionTitle, Label, Badge); `rounded-box` radius token; focus = the global ink outline; every hand-rolled
  copy replaced, `dashboard/ui.tsx` re-exports. `tests/ui.test.mjs` bans hand-rolled pill buttons, `outline-none` /
  focus rings, stray radii. Solid red buttons became the outlined `danger` variant.
- #232 frontend — `lib/formErrors.ts` (API `field` → form field, aliases), `useFormErrors` (focus + scroll to the first
  problem, no smooth scroll under reduced motion), `ErrorSummary`, `FormSummary`; login, register, display name,
  password, new coffee (opens "More details" when needed), coffee details, option rows, shop profile, open a shop,
  comments. `ConfirmButton` replaces every destructive `window.confirm` and guards unpublish; the leave-without-saving
  guard (#228) keeps its synchronous confirm. `lib/dashboard/coffeeFields.ts`, `tests/confirm.test.mjs`.
- #221 backend — `internal/metrics` (`/metrics` on `METRICS_ADDR`, compose `:9100` exposed only): GraphQL operation
  count / duration (bounded names), HTTP routes, pool stats, rate-limit rejections per bucket, sweeps, panics;
  `/health/live`, `/health/ready` (DB + `health.ExpectedMigration`, S3 reported only), `/health` alias; frontend
  `/api/health`; `internal/errreport` Sentry envelope sender when `SENTRY_DSN` is set (scrubbed; Next `onRequestError`);
  `internal/sweep` runner (WaitGroup, `pg_try_advisory_lock`); `docs/DEPLOY.md` "Monitoring".
- #225 cross-cutting — migration 019 `reports` (one open per reporter + target, `ON DELETE SET NULL`); `report`,
  admin `reports` / `resolveReport` (DISMISS / ACTIONED / REMOVE, audited); `RATE_LIMIT_REPORT_USER` 10/1h;
  `twfmt.ContainsContactInfo` (62 cases) → `CONTACT_INFO_NOT_ALLOWED` on new / changed comments and descriptions;
  Report drawer on comments, shops and coffees; `/admin` (reports, user / shop search + suspend, audit log); hint under
  every comment / description field.
- #235 cross-cutting — `createImageUpload(thumbnailByteSize)` presigns `<key>.thumb.webp` (640 px WebP made in the
  browser), counted in one quota reservation; sweep keeps a thumb while its original is referenced; thumbs can't be
  saved as URLs; `components/ui/Picture` replaces all 11 `<img>` (lazy / `fetchPriority`, width / height, thumb →
  original fallback); filter options, home and sitemap data cached 60 s (`lib/catalogueCache.ts`) with no per-viewer
  headers.
- #236 frontend — map overlay only after hydration; one-finger drag off on touch + hint, 50vh on phones; ErrorState
  retry + home; first / last pagination links (`lib/pagination.ts`); header search submit button; "歡迎，{name}" after
  registering (`lib/welcome.ts`, `WelcomeNotice`); "load more" comments survive Back via `history.state`.
- smoke — the #156 check now asserts the cards are in the shell and none are streamed; the header search's own
  Suspense boundary started streaming in CI (same form as its fallback, so no change without JS).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` (PostgreSQL 16, migrations 001–019) incl.
  `TestReports`, `TestContactInfoRefused`, the advisory-lock and readiness tests.
- Frontend: tsc, lint, `npm test` (264), `next build`. `docker compose config` (also with all profiles), `check_brief.sh`.
- Local stack (API binary + `next start`, no nginx): login error focus lands on the field (Playwright); screenshots of
  login, a coffee page and /shops on a phone looked right (sort label wrap fixed). The smoke run against my local DB
  fails on seed-dependent checks only, because integration tests had filled it; CI runs it on a fresh stack.
- Not tested: docker compose here (CI covers it); a real Sentry; the thumbnail PUT / WebP encoding and `<Picture>`
  fallback in a real browser; the map touch behaviour on a device; "load more" restore across Back in a browser;
  `/admin` by hand.

### Decisions / deferred (anything the next session or the owner should know)
- Reports and contact-details rule: see the brief's Decisions. Grant the first admin with `cmd/admin grant <email>`.
- With dragging off on touch, two fingers pinch-zoom the map rather than pan it; revisit with a device if it annoys.
- Every unblocked `stage-1` slice is now done; what's left waits on #199 / #200 / #201 and the roasters' domains (#168).

## Session 34 — 2026-11-11 — Moderation, backups, design tokens, accessibility (eight stage-1 slices)
PR: #255

Session 33's PR (#240) was still open and green against master, so I merged it first. No question had a new answer
from the owner; #170–#174, #219, #223 and #226 stay blocked. I built #224 myself; Sonnet sub-agents built #215,
#217, #220 / #222, #229 and #231 in git worktrees (#231 on top of #229), which I reviewed, cherry-picked and
re-verified together.

### Shipped (one line per slice: area — what — key files)
- #224 backend — migration 017 (`users.suspended_at` + `token_version`, `shops.suspended_at`, `audit_log` with an
  append-only trigger); `publicCoffee` / `hasPublishedCoffee` hide suspended shops and their coffees from every public
  query, `Coffee.Public()` for lookups, `suspendedUserIDs` hides comments; admin-only `suspendUser` / `unsuspendUser` /
  `suspendShop` / `unsuspendShop` / `adminUnpublishCoffee` (reason required) and `adminUsers` / `adminShops` / `auditLog`
  (role re-read from the DB); `deleteComment(reason)` audited for admins; `deleteAccount` / `changePassword` audited;
  `tokenGate` (gqlgen interceptor) drops a mutation's claims when the token version is behind or the user suspended;
  suspended login → FORBIDDEN (`auth.error.suspended`), refresh refused; `Shop.suspended` / `User.suspended` (owner /
  self / admin) + dashboard notice; `cmd/admin grant|revoke <email>` in the backend image. `graph/moderation.go`,
  `internal/store/moderation.go`.
- #215 frontend — refresh cookie `__Host-mc_rt` (Secure, Path /) when `SITE_URL` is https, old `mc_rt` read and cleared
  for one release; Origin checked against `SITE_URL` (+ localhost:3000 in dev) and `Sec-Fetch-Site`; CSP
  `upgrade-insecure-requests` on https, `report-to` / `report-uri` → `app/api/csp-report` (logs one JSON line).
  `lib/auth/cookie.ts`, `lib/csp.ts`, `lib/cspReport.ts`.
- #222 cross-cutting — Redis (profile `cache`) and Meilisearch (profile `search`) no longer start by default; the backend
  doesn't wait for Redis; `MEILI_ENV`.
- #220 cross-cutting — `scripts/backup.sh` (`pg_dump -Fc`, `age`, S3 via aws-cli or a directory, 7 daily + 4 Sunday
  dumps, one JSON line), `scripts/restore.sh`, `backup_loop.sh` + `backup.Dockerfile`, compose `backup` (profile
  `prod`, 03:00 Taipei); CI `stack` backs up, wipes `public`, restores and smokes again; `docs/BACKUP.md`.
- #229 frontend — tokens `ink` #111 / `muted` #595959 / `faint` / `line` / `paper` #f7f7f7 / `danger` #b91c1c in
  `globals.css`; no raw `neutral-` / `red-` / shadows / blur (palette test); `components/Page.tsx` (max-w-6xl) on every
  route; `lib/contrast.ts` + test.
- #231 frontend — archive greys only the image; 44 px header / drawer / reorder / comment / chip / pagination targets;
  `lang` spans on the language toggle and wordmark; `aria-live` only on the /coffees count; `.label-caps` 12 px, no
  letter-spacing for zh; `tests/a11y.test.mjs`.
- #217 backend — `cleanText` refuses Cc / Cf characters and invalid UTF-8 (ZWJ allowed), `cleanMultiline` allows `\n`
  in descriptions and comments; migration 018: length CHECKs (display name 50, shop name 80 / description 2000 / city
  40, coffee name 120 / description 5000) + `upload_grants`; `UPLOAD_DAILY_BYTES_PER_SHOP` (200 MiB, advisory-locked
  reserve) → `UPLOAD_QUOTA`; `Sweep` pages the bucket and asks the DB per page (`ReferencedImageKeys`). Magic-number
  check not done.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 — all pass, incl. the new
  `TestModeration` (24 authorisation subtests: anonymous / buyer / seller on every admin field; suspended shop invisible
  on shop, coffee, shops, coffees, popular, map; owner still sees it; suspended user's comments hidden, login / refresh /
  writes refused; old access token refused after a password change; audit log order + actors; DELETE on audit_log
  fails), `TestTokenCurrent`, `TestParseArgs`. `cmd/admin` run against the DB (grant, unknown email, no-op).
- Frontend: tsc, lint, `npm test`, `npm run build` on the combined branch.
- Local stack (API binary + `next start`, fresh migrate + seed): `smoke.sh` 55 ok, only the three `/media/` checks fail
  (they need nginx, as in sessions 32–33). axe-core (WCAG 2.2 AA tags) on home, /coffees, a coffee page, a shop page,
  /login, /dashboard at 390 and 1280 px: **0 violations**. Screenshots of the shop and coffee pages look as intended.
- Not run here (docker can't build images in this environment): the compose stack, the `backup` image and the CI
  restore drill, the S3 path of `backup.sh`. CI runs all but the S3 path.

### Decisions / deferred (anything the next session or the owner should know)
- Token version: mutations only (queries keep the 15-minute window); the role isn't compared, because opening a shop
  promotes a buyer without a new token. Admin fields re-read the role from the database.
- Admins can't suspend themselves or another admin (revoke with `cmd/admin` first).
- #232 (forms) and #230 (design system part 2) are next; #225 can now build the report flow and admin screen on #224.
- Reference-shop slices still blocked (#168). Owner: secret scanning + a branch rule on `master` (#216) still pending.

## Session 33 — 2026-11-11 — Abuse limits, nginx and CI hardening, seller work that survives (seven stage-1 slices)
PR: #240

No PR was open at the start and no question had a new answer. #170–#174 stay blocked (roasters' domains, #168), #219 /
#223 / #226 wait on #199 / #200 / #201. I built #213 and #228 / #234 myself; Sonnet sub-agents built #214, #216, #227 and
#233 in git worktrees, which I reviewed, cherry-picked and re-verified together.

### Shipped (one line per slice: area — what — key files)
- #213 backend — `RATE_LIMIT_SELLER_WRITE_USER` (60/5m) on every shop / coffee / option mutation; ≤ 200 coffees per shop
  (`LIMIT_REACHED`, new code in `graph/errors.go` + `lib/errors.ts`); `/shops`, `shopsForMap` (≤ 2000) and the sitemap
  list only shops with a published coffee; failed logins only spend `RATE_LIMIT_LOGIN_EMAIL` (now 50/10m) and the new
  `RATE_LIMIT_LOGIN_EMAIL_IP` (10/10m); limiter keys by IPv6 /64, ≤ 100k keys with LRU-tenth eviction
  (`internal/ratelimit`); bcrypt 12 with rehash on login; 1,000 most common 8+ char passwords refused
  (`internal/auth/common_passwords.txt`, SecLists MIT).
- #214 cross-cutting — `nginx/nginx.conf`: `/media/` GET / HEAD / PUT only with `sandbox` CSP + nosniff, cache header on
  reads only; `limit_req` per IP (/graphql 20 r/s burst 40, /api/ 5 r/s burst 10, 429); 10 s client timeouts, 30 s
  proxy read; 1m / 6m body caps; `location = /graphql`; /playground no longer via nginx; `/_next/static/` immutable;
  `X-Request-ID` to upstreams + JSON access log. API keeps a sane incoming request id
  (`internal/middleware/requestid.go`). Non-JSON 429 → RATE_LIMITED in the UI (`rateLimitedFromStatus`). Smoke checks.
- #216 cross-cutting — CI job `security` (govulncheck v1.1.4, `npm audit --audit-level=high --omit=dev`);
  `.github/dependabot.yml` (gomod, npm, docker, docker-compose, actions; weekly, grouped); actions pinned by SHA; images
  pinned to patch versions; `--legacy-peer-deps` dropped (no longer needed). The first CI run of govulncheck found 42
  reachable vulnerabilities: stdlib fixes exist only on Go 1.25 / 1.26 (1.24 is out of support), so the backend moved to
  **Go 1.26.11**, with chi 5.2.2, pgx 5.9.2, mapstructure 2.4.0 and x/text 0.41.0.
- #227 frontend — flavour chips link to `/coffees?q=<note>` (`flavorNoteHref`); `COFFEE_PARAM` map is the single list
  `parseCoffeeSearch` reads, and a test fails on any `/coffees?<param>` link outside it; `?q=` shows a removable chip.
- #228 frontend — only a 401 from refresh signs out (`refreshOutcome`); hiccups keep the session and retry 2 s / 5 s /
  15 s / 1 min; dashboard forms stay mounted (disabled fieldset) under `SignInAgain` when the session ends; new-coffee
  draft in sessionStorage per user; `useUnsavedChanges` (beforeunload + in-app link confirm). `lib/dashboard/session.ts`.
- #233 frontend — "NT$X 起 · 每 100 g" or "已售完" under the coffee name; JSON-LD availability from the same
  `coffeeAvailability`; unavailable option rows keep full contrast.
- #234 frontend — Geist / Geist Mono removed (only Inter Tight for the wordmark); `data-scroll-behavior="smooth"` +
  `motion-safe:scroll-smooth`; `mc_s` hint cookie so signed-out visitors make no auth request (was one per page load).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 — all pass, incl. new
  `TestLoginLockout`, `TestPasswordPolicy`, `TestSellerWriteLimitAndCoffeeCap` and the updated listing / map tests.
- Frontend: tsc, lint, `npm test` (202), `npm run build`; the built CSS has no Geist faces.
- Playwright against the API binary + `next start`: anonymous home load makes 0 auth requests; #228 end to end (draft
  restored after reload, leave prompt, aborted refresh keeps the form, 401 → panel with values kept, sign-in restores
  them, save clears the draft); coffee page at 390 px shows "NT$400 起 每 100 g NT$200"; `?q=茉莉花` shows the chip.
- `smoke.sh` against that local stack (fresh migrate + seed): all pass except `/media/` (needs nginx, as in session 32).
- `nginx -t` on the new config in `nginx:1.27.5-alpine`: OK. Not run here: the compose stack (image builds can't reach
  the Go module proxy from inside docker in this sandbox) and govulncheck (vuln.go.dev blocked) — CI covers both.

### Decisions / deferred (anything the next session or the owner should know)
- Sessions from before #234 need one new sign-in (the hint cookie can only be set by a login / refresh response).
- The coffee cap counts before inserting, so two concurrent creates can overshoot by one; the seller write limit bounds it.
- The owner should enable secret scanning + push protection and a `master` branch rule requiring CI (#216).

## Session 32 — 2026-11-11 — Security and hosting groundwork (seven stage-1 slices)
PR: #239

No PR was open at the start, and no question had a new answer. #170–#173 stay blocked (the four roasters' domains
still return 403 through the proxy) and #174 depends on them. The owner had opened four security slices (#206–#208,
#211) and seven questions (#199–#205); I opened three more slices for gaps found in the code (#209, #210, #212). The
worker restarted once mid-session; the work in the tree survived and carried on.

### Shipped (one line per slice: area — what — key files)
- #208 frontend — `safeNext` refuses control characters and backslashes, must resolve to our own origin, and returns
  the parsed path (`/%09/evil.com` used to reach another site). `lib/auth/token.ts`, `tests/auth.test.mjs`.
- #206 backend — production refuses every secret printed in `.env.example` / compose and anything with `dev-` / `change`
  (JWT, DB password, S3, Meilisearch); `APP_ENV` must be development / test / production; the worker validates and logs
  host/db only. A test parses both files. `internal/platform/config`, `cmd/worker`.
- #207 backend — `graph/server.go` (shared by the API and tests): list fields cost limit × child, per-parent queries +10,
  `similar` +400, max 8000; depth ≤ 8; similar-of-similar refused; token limit enforced by us because gqlgen v0.17.73
  silently truncates; 100 KB body; 200 cached docs; new code `QUERY_TOO_COMPLEX`; `RATE_LIMIT_GRAPHQL_IP` (600/1m,
  `graph/ratelimit_http.go`). Server components forward the visitor's address (`lib/serverQuery.ts`).
- #211 cross-cutting — Postgres / API / Next published on 127.0.0.1 only; fixed compose subnet (`COMPOSE_SUBNET`) and
  `TRUSTED_PROXIES` = loopback + it; the BFF forwards nginx's X-Real-IP (`clientAddress`), never the client's XFF;
  `initdb.sh` stops on demo seeds with `APP_ENV=production`; `smoke.sh` checks spoofed headers still hit 429.
- #209 cross-cutting — `scripts/migrate.sh` + `schema_migrations`, advisory lock, one transaction per file,
  `MIGRATE_BASELINE` for old volumes; compose `migrate` one-shot before the API; Postgres healthcheck over TCP;
  `scripts/migrate_selftest.sh` in CI; the stack job re-runs `migrate` and expects "up to date".
- #210 frontend — browser calls `/graphql` on the page origin (`lib/endpoint.ts`), CSP media origin from runtime
  `MEDIA_URL` (= `MEDIA_PUBLIC_URL`); no build args in the Dockerfile / compose.
- #212 frontend — `shrinkImage` scales photos to 2000 px and re-encodes before the presigned PUT (used only when
  smaller); files up to 25 MB accepted if the result fits 5 MB. Pure rules in `lib/dashboard/upload.ts`.

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL **16**, the database
  built the CI way (`migrate.sh`, seed, reference-shop seed / self-test / removal) — all passed. New: the abusive
  queries refused by the real handler; all 53 frontend operations validate and fit the limits at page size 100.
- `migrate_selftest.sh` (fresh, re-run, refused + baselined upgrade with identical columns, failing migration rolled
  back), two concurrent runs (each migration once), and the socket path `initdb.sh` uses.
- Frontend: `npm ci`, tsc, lint, `npm test` (185), `npm run build`. `next start`: the CSP lists a CDN only when
  `MEDIA_URL` is set; the bundle resolves `/graphql` against the page origin. `shrinkImage` run in Chromium
  (Playwright): 4032×3024 JPEG 14.9 MB → 2000×1500 1.4 MB, small image untouched, PNG with alpha → WebP, undecodable
  file unchanged. Not tested: a real upload from the dashboard (no S3 store here).
- Local stack without nginx (API binary + `next start` on a fresh `migrate.sh` + seed database):
  `BASE_URL=:3000 API_URL=:4000 SMOKE_UPLOAD=0 smoke.sh` passed everything except `/media/` (needs nginx), twice in a
  row without tripping the per-IP GraphQL limit. (Reseeding under a running API fails the smoke: it caches reference
  rows for its lifetime. Restart it after recreating the database.)
- `docker compose config --quiet`, `check_brief.sh`. Not run: `docker compose up` + `smoke.sh` (no Docker Hub pulls
  here), so the `migrate` service, loopback ports, X-Real-IP path and the new smoke check are proven only by CI.

### Decisions / deferred (anything the next session or the owner should know)
- `RATE_LIMIT_GRAPHQL_IP` defaults to 600/1m, not the issue's suggested 120: a page view makes 1–3 requests and the
  dashboard more; 120 would throttle one busy seller. Cost limit 8000, not 500: measured, the shop page at page size
  100 costs ~5,200.
- Host-local traffic reaches nginx from the Docker gateway, which sits inside the trusted subnet, so a process on the
  same machine could still spoof X-Forwarded-For on `/graphql`. External traffic can't. The production compose file
  (#199) should trust nginx's and Next's addresses only.
- Existing dev volumes need `MIGRATE_BASELINE=016` once (the `migrate` service says so), or `docker compose down -v`.
- #203 and #200 mention slices "already filed" (UI tidy-ups 3/5/6/7, password reset) that don't exist: open them.
- Stray copies of the migrations and `migrate.sh` were left in this container's `/tmp` (removal was blocked); the
  container is discarded, nothing in the repo is affected.

## Session 31 — 2026-11-10 — Five owner answers recorded, tagline gone, share cards on listings
PR: #198

No PR was open at the start. The owner had answered five questions; each is recorded in the brief and closed:
#159 (a) "never display 台灣精品咖啡市集, people should know the brand is called moni cafe"; #9 (a) cart in Postgres;
#10 keep OSM for the demo; #42 (c) author and admin only; #50 (b) no city filter. `blocked` is off #21.

No existing slice was pickable: #170–#173 need the roasters' sites, which still answer `403` through the proxy
(lab19coffee.com, seycoffee.com, pomacoffee.com, onyxcoffeelab.com), #174 depends on them, and #21 is Stage 2. So I
opened three slices for real gaps and shipped those, rather than ten.

### Shipped (one line per slice: area — what — key files)
- #194 frontend — the home tab title is "Moni Cafe" (was "Moni Cafe — 台灣精品咖啡市集"). `pageTitle` takes no tagline,
  and a test keeps the phrase out of `app/`, `components/` and `lib/` (`lib/brand.ts`, `app/layout.tsx`).
- #195 frontend — home, /coffees, /shops and /map get Open Graph / Twitter tags and a canonical through
  `shareMetadata`. New pure helpers `listingCanonicalPath` (keeps only `page`) and `listingRobots` (`?q=` →
  `noindex, follow`) in `lib/seo.ts`. The home description follows the locale instead of the layout's mixed string.
- #196 cross-cutting — `shops.allCities` removed; `VariantManager` shows "最多 10 種規格" where the add form was at the
  limit (the string existed but nothing used it); `tests/i18n.test.mjs` fails on a dictionary key nothing references.

### Verification (what ran and passed; what was NOT tested and why)
- Backend (unchanged): gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on a local PostgreSQL **16**
  (migrations 001–016 + seed).
- Frontend: tsc, lint, `npm test` (179), `npm run build`. `docker compose config --quiet` and `check_brief.sh`.
- Against the API on :4000 and `next start` on :3000: `curl` of `/`, `/coffees`, `/shops`, `/map` in both locales
  showed the expected title, description, canonical, `og:*` and robots tags (e.g. `/coffees?q=geisha&page=2&sort=…` →
  canonical `/coffees?page=2`, `noindex, follow`).
- Playwright: signed in as a seller whose coffee has 10 options; the note renders and the add form is gone.
- Not run: `docker compose up` + `smoke.sh` (no Docker Hub pulls here). The CI `stack` job runs it.

### Decisions / deferred (anything the next session or the owner should know)
- New question **#197**: may Stage 2 (the cart, #21) start while #170–#174 wait for network access? Default (a) keeps
  the stage rule. Until it is answered, or the four domains are reachable, there is little left to build.
- The home hero's small label "台灣烘豆師 · 精品咖啡" stays: it isn't the tagline the owner ruled out, and #186 kept it.
- A `?q=` page is `noindex` and also carries a canonical to the unfiltered listing; crawlers honour the `noindex`.

## Session 30 — 2026-11-10 — Header at every width, the owner's #176 answer built
PR: #193

Finished the open PR #187 first, as #188 asked: I read the full diff and checked that no `home.title*` / `home.cta*`
references were left. The page has exactly one `h1`. tsc, lint, `npm test` and the build passed, and I took Playwright
screenshots of `/` at 390 / 900 / 1280 px in zh-TW and English. CI was green on b998388, so I merged it. #177 is closed
as answered (b). The owner had also answered #176 in a comment. Its decisions are recorded in the brief and #176 is
closed, with four new slices (#189–#192) to carry it out.

### Shipped (one line per slice: area — what — key files)
- #188 frontend: re-check of the 2026-11-10 owner changes. PR #187 merged, #177 closed, and the brief's drawer
  decision rewritten.
- #185 frontend: header is ☰ · centred wordmark · search icon at every width. The inline nav, `AccountMenu`, the
  `lg` auto-close and the header search's "row" variant are gone. The drawer gains "Open a shop", its login / register
  links carry `?next=` (`authHref`), and its links show the pending dot (`SiteHeader`, `NavDrawer`, `SearchToggle`,
  `NavMenuList`, `lib/navMenu.ts`).
- #189 cross-cutting: cup profile removed. Migration 015 drops the columns. The schema, store, the four filters,
  forms, coffee page, JSON-LD, strings, seed and smoke all lose it.
- #190 backend: migration 016 adds `EXTRA_LIGHT` and makes `roast_level` nullable. `Coffee.roastLevel` is nullable
  and optional on create, with a new `clearRoastLevel` (`roastLevelParam`, integration test).
- #191 backend: `createCoffee` requires a variety, producer, region and altitude (`requireCoffeeEssentials`).
  `clearVariety` / `clearAltitude` are removed, and a blank producer / region is refused on update. Tests cover
  empty and unknown origin / process ids. Test coffees are built with `withEssentials`, and every seed coffee has
  all the details.
- #192 frontend: both forms put the required details in Essentials. Roast is optional and offers 極淺焙. More
  details holds description, brew and harvest. Cards and the coffee page show no roast when it's unset
  (`lib/dashboard/validate.ts`, `ProvenanceFields` / `HarvestYearField`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, and `go test -race ./...` with `TEST_DATABASE_URL` on a local PostgreSQL **16**
  (migrations 001–016 + seed applied fresh).
- Frontend: tsc, lint, `npm test`, `npm run build`.
- Playwright (API on :4000, `next start` on :3000):
  - Header at 390 / 900 / 1280 px: ☰ · wordmark centred at 640 px of 1280 · search. The drawer is 384 px wide on
    desktop, and Esc closes it. Search focuses its field and lands on `/coffees?q=`. Signed in as a buyer, the drawer
    shows 開設店家.
  - New-coffee form: the variety, producer and altitude errors show in order, and the coffee saves. In the edit form,
    choosing 極淺焙 saved `EXTRA_LIGHT`.
  - A shop page shows no roast pill for a NULL roast and 極淺焙 for `EXTRA_LIGHT`.
  - Every screenshot I checked is black and white only.
- Not run: `docker compose` + `smoke.sh` (no Docker Hub pulls here). The CI `stack` job runs it.

### Decisions / deferred (anything the next session or the owner should know)
- Owner's #176 answer as built: roast optional + extra light. Variety, producer, region and altitude are required,
  and flavour notes stay required (#181). Cup profile deleted, with its data dropped in migration 015. Blends (#176
  point 2) weren't answered and stay deferred.
- Coffees saved before #176 can lack the new required details. The API accepts edits that don't touch them, but the
  dashboard edit form asks for them before saving any change (like #181's notes). Every demo seed coffee has them.
- The store keeps `UpdateCoffeeParams.ClearVariety` (unused by the API now) to avoid renumbering the SQL parameters.
- Still blocked: #170–#174 (roaster sites unreachable from sessions, checked again).

## Session 29b — 2026-11-10 — Owner follow-ups: #177 answered, home hero trimmed
PR: #187

The owner answered #177 in the session, choosing (b): the navigation drawer at every width. I posted the answer on the
issue from the owner's account and opened #185 (p1) to build it; the brief's decision is updated when #185 lands. The
owner also asked for the home hero's "一杯咖啡，一段台灣的故事" headline and its two buttons to go (#186). The tagline,
the intro paragraph, 熱門咖啡豆, 精選店家 and 為什麼選擇 stay.

### Shipped (one line per slice: area — what — key files)
- #186 frontend — the hero shows only the tagline and the intro. A visually hidden `h1` (`home.heading`) keeps one
  heading per page. The unused `home.title*` / `home.cta*` strings are gone (`app/page.tsx`, `lib/i18n/dict.ts`).

### Verification (what ran and passed; what was NOT tested and why)
- tsc, lint, `npm test`, `npm run build`. Playwright at 390 / 1280 px: one `h1`, black and white only.

### Decisions / deferred (anything the next session or the owner should know)
- #185 is next: drawer at every width. The desktop header still shows the inline links until it lands.

## Session 29 — 2026-11-09 — Flavour notes required, coffee forms grouped into Essentials + More details
PR: #184

No owner answers on any open question. The reference roasters' domains still don't connect from the session, so
#170–#173 stay `blocked` and #174 waits on them; #21 waits on #9. That left two pickable slices (#181, #182), both
building on #176's safe default. No real gaps turned up that justified new slices, so this session ships two.

### Shipped (one line per slice: area — what — key files)
- #181 cross-cutting — `createCoffee` always, and `updateCoffee` whenever `flavorNotes` is given, refuse an empty or
  all-blank list (`BAD_USER_INPUT`, `field: "flavorNotes"`) via `requireFlavorNotes` (`graph/helpers.go`, table test);
  `flavor_required_integration_test.go` covers omitted / null / empty / blank, and a legacy note-less coffee that
  still edits (without notes) and publishes. Every integration test that created coffees without notes now sends
  one. Frontend: `coffeeDetailsProblem` returns `notesRequired`, `apiDetailsProblem(field, notesSent)` tells it
  apart from too-many / too-long; shared `FlavorNotesField` marks 風味描述 * and shows the message inline
  (`aria-invalid`).
- #182 frontend — both coffee forms show Essentials (name, origin, process, roast, notes; plus options on the new
  form) and fold description, variety, brew method, provenance, harvest year and cup profile into `MoreDetails`
  (native `<details>`, summary "更多細節（已填 N 項）" from `filledOptionalCount`). It opens on an altitude / harvest /
  cup / producer / region problem, and on the edit form when the coffee already has optional details. The unused
  `cf.details` key is gone (the edit form's heading is `cf.essentials`).

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` against a local Postgres **16** (Docker
  Hub answered 429 for `postgres:17`), migrations + seed applied; all 7 demo coffees have notes.
- Frontend: tsc, lint, `npm test` (180), `npm run build`; `docker compose config`; `check_brief.sh`.
- Playwright (API on :4000, `next start` on :3000) at 390 px and 1280 px: empty notes → inline zh message +
  `aria-invalid`; summary counts typed optional fields while folded; an altitude error opens the fold; a coffee
  saves and its edit page opens the fold with "已填 1 項". Screenshots checked: black and white only.
- **Not run:** `docker compose up` + `scripts/smoke.sh` (image pulls rate-limited); CI's `stack` job covers it.

### Decisions / deferred (anything the next session or the owner should know)
- The dashboard edit form asks for a flavour note before saving any change, even on a coffee saved before #181
  (the API itself still accepts edits that leave notes alone). The demo seed has no such coffees.
- #176 stays open (its defaults are built: points 1, 3, 4, 5; point 2, blends, is deferred to a later slice).

## Session 28 — 2026-11-09 — /coffees filters trimmed, navigation drawer, no-JS list pages, reference-shop scaffolding
PR: #183

No new owner answers since Session 27 (all open questions were last updated before it). The reference roasters'
domains still answer `CONNECT tunnel failed, response 403`, so #170–#173 stay `blocked` and #174 (depends on them)
waits. Took the two p1 slices (#167, #175) and the two unblocked p2 slices (#156, #169). Probing /coffees with
junk URLs found two error-page bugs, opened and fixed as #179 and #180.

### Shipped (one line per slice: area — what — key files)
- #167 cross-cutting — /coffees keeps search, sort, origin, variety, process, price and in stock; roast / brew /
  flavour / harvest / cup-profile / altitude fields, parsers, chip kinds, constants and strings removed, old params
  ignored; cards show only the roast; `CARD_FIELDS` drops `brewMethod`; `SimilarCoffees` no longer adds a point for
  a close acidity; schema comment on `CoffeeFilter`; smoke page checks replaced (`FilterSidebar.tsx`,
  `FilterChips.tsx`, `lib/coffeeQuery.ts`, `lib/coffeeFilters.ts`, `lib/filterChips.ts`, `internal/store/coffees.go`)
- #175 frontend — below `lg` the header is one row (menu button, wordmark, search icon); the menu opens the shared
  `Drawer` (now 85vw / max 24rem, 24rem from `sm`) with a two-level menu from `lib/navMenu.ts` (signed out / buyer /
  seller / admin) and the language switch; no-JS fallback `/menu` (noindex); search icon is a `<details>` panel
  (`components/NavDrawer.tsx`, `NavMenuList.tsx`, `SearchToggle.tsx`, `SiteHeader.tsx`, `app/menu/page.tsx`)
- #156 frontend — the `(list)` route groups and their `loading.tsx` / `ListSkeleton` are gone, so /coffees and /shops
  are complete HTML without JavaScript; header and pagination links show a pending dot (`useLinkStatus`,
  `components/LinkPending.tsx`); a test keeps `loading.*` out of `app/`
- #169 cross-cutting — `scripts/seed_reference.sql` (staging tables, aliases, matching functions, `reference_load()`,
  `reference_gaps` view; applied by `initdb.sh` when `SEED_REFERENCE_SHOPS=true`), `reference_gaps.sh` (`--strict`),
  `remove_reference_shops.sql`, `reference_selftest.sql`; CI backend job seeds / self-tests / removes, stack job runs
  with the flag on and prints the gap report
- #179 frontend — malformed `?origin` / `?variety` / `?process` ids are dropped instead of erroring (`parseIdParam`)
- #180 frontend — a backwards price range is swapped instead of erroring (`priceRange`)

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, and `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16
  (migrations 001–014 + seed). `TestSimilarCoffees` now expects the close-acidity coffee below the same-brew one.
- Frontend: tsc, lint, `npm test` (178 pass), `npm run build`. `check_brief.sh` and `docker compose config` pass.
- Reference seed on a scratch database: loads with an empty catalogue, re-runs cleanly, the self-test passes
  (3 of 5 fixtures inserted, 3 gap rows, `--strict` exits 1), and removal leaves the 7 demo coffees and 3 shops.
- Smoke against Go API :4000 + `next start` :3000 on a fresh DB: everything passes except the two `/media/` checks (no
  nginx / SeaweedFS; Docker isn't available here). CI's compose job covers those and runs the stack with
  `SEED_REFERENCE_SHOPS=true` for the first time.
- Playwright (Chromium): drawer at 390 px (332 px wide) and 820 px (384 px): opens, `aria-expanded`, scroll lock, Esc /
  backdrop / link close it, focus returns to the button; search icon focuses the field and closes after a search;
  no menu button at 1280 px. Signed in: Saved / Following / Settings / Log out, and logging out from the drawer
  switches it back to Log in / Register. JS off: header links to /menu, /coffees and /shops show their content, the
  /coffees phone filter toggle unfolds the form. Screenshots looked at, not attached to the PR (no image upload
  from this environment).
- **Not verified:** the seller "Seller dashboard" entry in a real session (covered by the `navMenu` unit test only);
  the CI stack's initdb with the reference flag (runs for the first time in this PR's CI).

### Decisions / deferred (anything the next session or the owner should know)
- #169: `shops.owner_id` is unique, so each reference shop has its own `reference+<slug>@monicacafe.local` account
  (disabled password) rather than one shared user (commented on #169). Reference coffees have no options (no prices
  copied), so they read as sold out. Once #170–#173 add rows, newest-first lists put them ahead of the demo coffees,
  and smoke checks that expect demo coffees on /coffees page 1 may need narrowing.
- #175 built on #177's safe default (drawer below `lg` only); the question stays open. The drawer shows "Seller
  dashboard" only to accounts with a shop; "Open a shop" stays in the lg+ account menu and on /account.
- #156: no loading skeletons anywhere now; the brief's decision is rewritten.
- Next: #181 (≥ 1 flavour note required) and #182 (dashboard form "Essentials" / "More details"), opened from #176's
  safe default. #174 and #170–#173 wait on network access to the roasters' sites (#168).

## Session 27 — 2026-11-09 — Seller-curated shop pages, sold-out archive, wordmark, /coffees filter drawer
PR: #178

Owner answers since Session 26: #166 (filters on /coffees: keep origin / variety / process / price / in stock; drop
the brew method from cards; the work is #167) and #168 ((a): allow the four reference roasters' domains in the
environment's network settings). Both were recorded in the brief and closed. The domains still returned
`CONNECT tunnel failed, response 403` from this session's proxy, so #170–#173 stay `blocked` (commented on #168).
Took the six lowest-numbered p1 slices (#160–#165), which build on each other: shop page → order API → dashboard
order → archive. They build on the safe defaults of #158 and #159.

### Shipped (one line per slice: area — what — key files)
- #160 frontend — shop page has no buyer search / filters / sort / chips; old `?q`, `?roast`, `?sort` … links show the
  whole lineup; `ShopCoffeesForm`, `shopCoffeesHref`, `shopCoffeeFilter` and their tests and strings removed; smoke
  swaps the shop-filter checks for "old params ignored, no form" (`app/shops/[slug]/page.tsx`)
- #161 backend — migration 014 `coffees.shop_position` (backfilled newest first; a BEFORE INSERT trigger appends new,
  duplicated and seeded coffees; the `updated_at` trigger skips position-only updates so sitemap lastmod doesn't
  move); `Mutation.reorderShopCoffees(shopId, coffeeIds)` (owner / admin, exact set incl. drafts, one transaction with
  rows locked); `CoffeeSort.SHOP_ORDER`, the default for `Shop.coffees` (`store/coffees.go`, `graph/helpers.go`
  `checkLineup`, `graph/shop_order_integration_test.go`)
- #162 frontend — dashboard rows get ↑ / ↓ buttons (labelled with the coffee name), optimistic with rollback and an
  error line; a note says this is the buyers' order; reordering needs every coffee loaded (`moveItem`, `canReorder`
  in `lib/dashboard/coffeePages.ts`)
- #163 cross-cutting — `CoffeeFilter.inStock: false` = only sold out (store `SoldOut`); shop page shows the lineup
  (`?page`) and "已售完 · 封存 / Sold out · Archive" (`?archive`, own pagination, `#archive` anchor, greyscale, hidden
  when empty); seed adds a sold-out 晨光 coffee (207, dated last season); smoke checks it sits under the archive
  heading (`lib/shopQuery.ts` `parseShopPagePages` / `shopPageHref`, `Pagination` `hrefFor`)
- #164 frontend — header wordmark without the tagline (#159 default (a)); "moni cafe" on one line, both words the same
  size; `sub` prop and the unused `brand.tagline` string removed (`components/Wordmark.tsx`, `tests/brand.test.mjs`)
- #165 frontend — /coffees sidebar from `md` (15rem, 18rem from `lg`); below `md` the "Filters (N)" button opens a
  shared `components/Drawer.tsx` (modal `<dialog>`, 85vw / max 22rem, black/40 backdrop, Esc / backdrop / close
  button, scroll lock, closes when widened to md); no-JS keeps the CSS toggle (`components/coffees/FilterPanel.tsx`,
  `lib/drawer.ts`)

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, and `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16
  (migrations 001–014 + seed). New: `TestCheckLineup`, `SHOP_ORDER` in `TestStoreSort` / `TestCoffeeSortOrderBy`,
  sold-out cases in `TestCoffeeFilterWhere` / storeFilter, `TestReorderShopCoffees` (auth, validation, draft
  visibility, `updatedAt` unchanged, create + duplicate append), `TestShopArchiveFilter`; `TestShopCoffeesSort`'s
  default case now expects shop order.
- Frontend: tsc, lint, `npm test` (178 pass), `npm run build`. `check_brief.sh` passes.
- Smoke against Go API :4000 + `next start` :3000 on a fresh DB: 53 ok; only the two `/media/` checks fail (no nginx /
  SeaweedFS locally; Docker isn't available here). CI's compose job covers those.
- Playwright (Chromium): the drawer at 390 px (opens at 332 px wide, Esc / backdrop / close button close it, focus goes
  back to the button, scroll lock is set and restored, Apply submits); no toggle at 820 / 960 / 1280 (sidebar). Dashboard
  reorder by mouse and keyboard persists across a reload. Shop page at 390 / 1280 shows the archive greyed out under
  its heading. Screenshots looked at, not attached.
- **Not verified:** the no-JS fallback of the /coffees toggle. Without JS, /coffees renders nothing because of #156
  (the loading boundary), so it can't be seen until that's fixed. On phones the header still wraps to two rows (91 px).
  #175 (navigation drawer) replaces that row.

### Decisions / deferred (anything the next session or the owner should know)
- Built on the safe defaults of #158 (manual order, new coffees at the end, archive by stock, /coffees unchanged) and
  #159 (a) (no tagline). Both questions stay open for the owner.
- Shop positions aren't unique: the reorder rewrites them all at once, and ties (only from concurrent inserts) fall
  back to newest first. Reordering leaves `updated_at` alone.
- `Query.coffees` accepts `SHOP_ORDER` too, but across shops it only interleaves positions. The site uses it only on
  shop pages.
- The dashboard reorder needs every coffee loaded (50 per page). Sellers with more than 50 click "load more" first.
- Next p1 work: #167 (remove the dropped /coffees filters and the brew tag on cards) and #175 (navigation drawer,
  reusing `Drawer`). Then p2: #156, #169, #174.

## Session 26 — 2026-11-09 — Filter options with coffees, active-filter chips, phone filter toggle
PR: #157

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from gaps in browsing: the /coffees sidebar listed every curated origin, variety and
process (most with no coffees, so picking one gave an empty page), and on phones the ~15-control form sat above
the results with nothing showing which filters were narrowing the list.

### Shipped (one line per slice: area — what — key files)
- #150 backend — `coffeeCount: Int!` on `OriginCountry`, `CoffeeVariety`, `ProcessingMethod` (published coffees only):
  one `GROUPING SETS` query per request via a new `onceLoader` on the request-scoped Loaders; resolvers forced in
  `gqlgen.yml` (`store.PublishedCoffeeCountsByReference`, `graph/loaders.go`)
- #151 frontend — /coffees sidebar uses `BROWSE_FILTER_OPTIONS` (with counts) and lists only values with coffees plus
  whatever the URL selects, as "Ethiopia (3)"; empty region optgroups go; dashboard forms keep the full lists
  (`lib/filterOptions.ts`)
- #152 frontend — removable chips above /coffees results, one per active filter (price = one chip), each a plain link
  without that filter (page reset, search + sort kept); "Clear all" for 2+ (`lib/filterChips.ts`,
  `components/coffees/FilterChips.tsx`)
- #153 frontend — below `lg` the filter form folds behind a "Filters (N)" toggle (visually hidden checkbox + label,
  pure CSS); N = `activeFilterCount()` (`components/coffees/FilterPanel.tsx`)
- #154 frontend — the same chips on shop pages; the page's filter builder moved to `shopCoffeeFilter()` in
  `lib/coffeeQuery.ts` so it's tested
- #155 cross-cutting — smoke: `coffeeCount` (Ethiopia ≥ 1, Rwanda 0), Rwanda absent from the /coffees origin select,
  chips + "Filters (2)" on /coffees, chips on a shop page

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, and `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16
  (migrations + seed). New: `TestAddReferenceCount`, `TestOnceLoader` (concurrent callers, shared error),
  `TestReferenceCoffeeCount` (published vs draft, a coffee without variety, anon + owner).
- Frontend: tsc, lint, `npm test` (172; new `filterOptions.test.mjs`, `filterChips.test.mjs`), `next build`;
  `docker compose config`, `check_brief.sh`.
- API binary + `next start` on a fresh seeded DB: `scripts/smoke.sh` all ok incl. the four new checks, except
  `/media/` (no nginx / SeaweedFS here). Playwright: desktop sidebar + chips, iPhone 13 collapsed / opened toggle,
  shop page chips. Not run: `docker compose up` (no Docker daemon; CI's stack job covers it).

### Decisions / deferred (anything the next session or the owner should know)
- Options with no published coffees are hidden rather than greyed out; the selected one always stays. Counts are
  catalogue-wide, not narrowed by the other active filters (true facets would need a query per filter combination).
- The phone toggle is a checkbox + label, not `<details>`: Chromium kept a closed `<details>`' content at zero height
  on desktop even with `::details-content { content-visibility: visible }`, and this needs no JavaScript.
- Found, not fixed: /coffees doesn't render without JavaScript, because its `(list)` loading boundary streams the
  results inside a hidden Suspense placeholder. Pre-existing; filed as #156.
- No new owner questions.

## Session 25 — 2026-11-09 — Sweet, body and high-grown filters
PR: #149

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no new owner answers on any question), so
the six below were filed from gaps next to last session's work: the cup profile (#136) stored sweetness and body
but only acidity could be filtered, altitude (#116) was shown everywhere but never filterable, and an empty
/coffees result only offered "clear search" even when a filter emptied it.

### Shipped (one line per slice: area — what — key files)
- #143 backend — `CoffeeFilter.minSweetness`, `minBody`, `maxBody` (1–5) on `Query.coffees` and `Shop.coffees`; unset
  scales never match; `minBody > maxBody` is BAD_USER_INPUT on `minBody`; the cup checks (incl. `maxAcidity`) share one
  loop in `storeFilter` (`graph/helpers.go`, `store.CoffeeFilter.where`)
- #144 backend — `CoffeeFilter.minAltitudeM` (0–6000): `COALESCE(altitude_max_m, altitude_min_m) >= $n`, i.e. judged by
  the top of the range or the single height; no altitude never matches
- #145 frontend — "Sweet (sweetness 4–5)" checkbox (`?sweet=high`) and a body select (`?body=light|full` → ≤ 2 / ≥ 4) in
  the /coffees sidebar and the shop page's filters; `cupFilter()` maps all cup choices for both pages; the shop page now
  hands its cached loader one JSON filter key instead of a growing positional list (`lib/coffeeQuery.ts`,
  `app/shops/[slug]/page.tsx`, `FilterSidebar.tsx`, `ShopSortForm.tsx`)
- #146 frontend — "High-grown (1,500 m+)" checkbox, `?altitude=high` → `minAltitudeM: 1500` (`HIGH_GROWN_MIN_M`), on
  both pages; `shopCoffeesHref` keeps it
- #148 frontend — empty /coffees result offers "Clear filters" (keeps search + sort) whenever a non-search filter is set,
  next to "Clear search" (`hasFiltersBesidesSearch`, `clearFiltersHref`). Shop pages already had "Clear search and filters"
- #147 cross-cutting — seed: the espresso blend grows at 1,000–1,400 m so ?altitude=high has something to exclude; smoke
  checks the four GraphQL filters against seeded ids, /coffees?altitude=high&body=light, an empty
  /coffees?q=dawn&sweet=high&body=full with "Clear filters", and /shops/demo-roastery?sweet=high

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test ./...`, and `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16
  (migrations 001–013 + seed). New: `TestStoreFilter` sweetness / body / altitude cases, two `where()` cases,
  `TestCoffeesSweetnessBodyFilter` and `TestCoffeesAltitudeFilter` (Query + Shop, anon + owner with drafts, bad input).
- Frontend: tsc, lint, `npm test` (163; new parser / `cupFilter` / clear-filters cases in `coffeeQuery.test.mjs`),
  `next build`; `docker compose config`, `check_brief.sh`.
- API binary + `next start` on a fresh DB: `scripts/smoke.sh` all ok (incl. the four new checks) except the two `/media/`
  checks (no SeaweedFS / nginx here). Playwright screenshots: sidebar with all new filters checked (desktop), shop page
  filters + "no matches" state, mobile empty state with both clear links. Not run: `docker compose up` (no Docker daemon
  here; CI's stack job covers it).

### Decisions / deferred (anything the next session or the owner should know)
- "Sweet" = sweetness 4–5, "light body" = 1–2, "full body" = 4–5: the outer two steps, mirroring "low acidity" = 1–2.
- "High-grown" = 1,500 m+, judged by the top of the coffee's altitude range (a 1,200–1,800 m lot counts). One
  checkbox rather than a numeric field keeps the sidebar short; the API takes any height for later UI.
- No new owner questions.

## Session 24 — 2026-11-08 — Cup profile (酸度 / 甜度 / 醇厚度)
PR: #142

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from a gap: Taiwan roasters print acidity / sweetness / body scales on bags and menus,
and "低酸" (low acidity) is one of the most common ways buyers here shop for coffee, but a coffee could only say
so in its description. Roast level is a proxy, not the same thing.

### Shipped (one line per slice: area — what — key files)
- #136 backend — migration 013: `coffees.acidity / sweetness / body` (SMALLINT, NULL = not given, CHECK 1–5);
  `Coffee.acidity / sweetness / body`; create / update take `CupProfileInput` which sets the three as a group (an
  omitted scale becomes null, an empty input is BAD_USER_INPUT on `cupProfile`); `clearCupProfile` removes them;
  `duplicateCoffee` copies them (`cupProfileParam` in `graph/helpers.go`, `store.CupProfile`)
- #137 backend — `CoffeeFilter.maxAcidity` (1–5) on `Query.coffees` and `Shop.coffees`; unset never matches
  (`storeFilter`, `CoffeeFilter.MaxAcidity` → `acidity <= $n`, partial index `idx_coffees_acidity`)
- #138 frontend — dashboard new + edit forms: "Cup profile" fieldset with three 1–5 selects (blank = not given);
  `coffeeDetailsPatch` sends all three as `cupProfile` or `clearCupProfile`; API cup errors get their own message
  (`CupProfileFields.tsx`, `parseCupValue` / `cupProfileFromForm` in `lib/dashboard/validate.ts`, `lib/cupProfile.ts`)
- #139 frontend — coffee page + draft preview: five black/white steps per set scale, `role="img"` labels
  ("Acidity 2 of 5" / "酸度 2 / 5"); Product JSON-LD PropertyValues with minValue 1 / maxValue 5
  (`components/coffees/CupProfile.tsx`, `lib/seo.ts`)
- #140 frontend — `?acidity=low` → `maxAcidity: 2` (`parseAcidityParam`, `LOW_ACIDITY_MAX`): "Low acidity (1–2 of 5)"
  checkbox in the /coffees sidebar and the shop page's in-shop filters, kept by `shopCoffeesHref`
- #141 cross-cutting — demo seed gives five coffees a profile (Huila + blend low acid, Antigua unset); smoke checks the
  GraphQL filter, /coffees?acidity=low and the coffee page's scale; "similar coffees" adds +1 to the ordering for an
  acidity within one step (like the brew method: it never qualifies a coffee alone)

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations
  001–013 + seed). New: `TestCupProfileParam`, `TestStoreFilter` maxAcidity cases, a `where()` case,
  `TestCoffeeCupProfile`, `TestCoffeesAcidityFilter` (Query + Shop, anon + owner with drafts), two new rows in
  `TestSimilarCoffees`.
- Frontend: tsc, lint, `npm test` (157; new `tests/cupProfile.test.mjs`, cup cases in dashboard / coffeeQuery tests),
  `next build`; `docker compose config`, `check_brief.sh`.
- API binary + `next start` on a fresh DB: `scripts/smoke.sh` all ok (incl. the three new cup checks) except the two
  `/media/` checks (no SeaweedFS / nginx here). Playwright (en): sidebar "Low acidity" → 203, 206; shop page
  `?acidity=low` keeps the box checked; coffee page scales + JSON-LD; seller registers, opens a shop, creates a coffee
  with acidity 2 / body 5 → edit form shows it → blanking both saves null → sweetness 4 survives a reload and shows in
  the draft preview; no page errors. Not run: `docker compose up` (CI's stack job covers it).

### Decisions / deferred (anything the next session or the owner should know)
- Three 1–5 scales, set as a group (like altitude): that's how bags and menus print them, and a group avoids a
  per-field null/absent ambiguity in GraphQL. An empty `CupProfileInput` is an error rather than a silent clear.
- "Low acidity" = 1–2. Cards don't show the profile (they already carry roast + brew method); the coffee page does.
- Not done: a sweetness / body filter, or sorting by acidity — file them if buyers ask.

## Session 23 — 2026-11-08 — Harvest year (產季)
PR: #135

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from a gap: Taiwan specialty roasters print the crop on every bag ("2025 產季") and buyers
check it for freshness — green coffee fades, so an old crop is a different coffee — but a coffee couldn't say it
anywhere except its description.

### Shipped (one line per slice: area — what — key files)
- #129 backend — migration 012: `coffees.harvest_year` (INTEGER, NULL = not given, CHECK 2000–2100); `Coffee.harvestYear`;
  create / update inputs accept 2000 through the current year in Asia/Taipei (`clearHarvestYear` removes it, can't be
  combined with a value); `duplicateCoffee` copies it (`validateHarvestYear` in `graph/helpers.go`)
- #130 backend — `CoffeeFilter.minHarvestYear` on `Query.coffees` and `Shop.coffees`: that year or later, unset never
  matches, outside 2000–2100 is BAD_USER_INPUT (`storeFilter`, `CoffeeFilter.MinHarvestYear` → `harvest_year >= $n`)
- #131 frontend — dashboard new + edit forms: optional "Harvest year" in the provenance fieldset; `parseHarvestYear` /
  `taipeiYear` mirror the API; `coffeeDetailsPatch` sends `harvestYear` or `clearHarvestYear`; its own error message
  (`lib/dashboard/validate.ts`, `ProvenanceFields.tsx`)
- #132 frontend — coffee page + draft preview list 產季 / Harvest ("2025 產季" / "2025 harvest"); Product JSON-LD
  "Harvest year" PropertyValue (`lib/harvest.ts`, `CoffeeDetailView.tsx`, `lib/seo.ts`)
- #133 frontend — `?harvest=recent` → `minHarvestYear` = last year in Taipei (`parseHarvestParam`, `recentHarvestFrom`):
  checkbox "Recent harvest (YYYY or later)" in the /coffees sidebar and the shop page's in-shop filters, kept by
  `shopCoffeesHref`
- #134 cross-cutting — demo seed dates five crops relative to the current Taipei year (Huila two years back, the blend
  unset); keyword search matches the harvest year; smoke checks the GraphQL filter and /coffees?harvest=recent

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations
  001–012 + seed). New: `TestValidateHarvestYear` (incl. Taipei new year), `TestStoreFilter` harvest cases, a `where()`
  case, `TestCoffeeHarvestYear`, `TestCoffeesHarvestYearFilter` (Query + Shop, anon + owner with drafts), a harvest
  case in `TestCoffeeSearch`.
- Frontend: tsc, lint, `npm test` (149; new `tests/harvest.test.mjs`, harvest cases in dashboard / coffeeQuery tests),
  `next build`; `docker compose config`, `check_brief.sh`.
- API binary + `next start` on a fresh DB: `scripts/smoke.sh` all ok (incl. the two new harvest checks) except the two
  `/media/` checks (no SeaweedFS / nginx here). Playwright (en): sidebar "Recent harvest" → 201, 202, 204, 205 (not the
  older Huila or the unset blend); coffee page fact + JSON-LD; seller registers, opens a shop, a future year is refused,
  creates a 2025 coffee → edit form shows it → clearing saves null → 2024 survives a reload; no page errors.
  Not run: `docker compose up`.

### Decisions / deferred (anything the next session or the owner should know)
- One harvest year per coffee (the year the harvest ended), not a "2024/25" range: that's what the bag label says and
  what a filter can compare. Future years are refused by the API (Taipei calendar); the DB CHECK is a wide 2000–2100.
- "Recent harvest" = this year's and last year's crops: green coffee ships for a year or more after harvest, so last
  year's crop is still the current one for many origins. A filter with an unknown year (`minHarvestYear` 2027 today) is
  an empty list, not an error.
- Cards don't show the harvest year (their pill already carries roast + brew method); the coffee page does.

## Session 22 — 2026-11-08 — Brew method: filter, espresso or omni
PR: #128

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from a gap: specialty roasters label every bag 手沖 / 義式 / 全方位 (filter / espresso /
omni) and buyers shop by it, but a coffee could only say so in its description. Roast level isn't the same thing.

### Shipped (one line per slice: area — what — key files)
- #122 backend — migration 011: `coffees.brew_method` (FILTER | ESPRESSO | OMNI, NULL = not given, CHECK);
  `enum BrewMethod`, `Coffee.brewMethod`; create / update inputs (`clearBrewMethod` removes it, can't be combined
  with a value); `duplicateCoffee` copies it (`brewMethodParam`, `toBrewMethod` in `graph/helpers.go`)
- #123 backend — `CoffeeFilter.brewMethod` on `Query.coffees` and `Shop.coffees`: FILTER / ESPRESSO also match OMNI,
  OMNI matches only OMNI, unset never matches (`brewMethodsMatching`, `CoffeeFilter.BrewMethods` → `= ANY($n)`)
- #124 frontend — dashboard new + edit forms: optional "Roasted for" select; `coffeeDetailsPatch` sends `brewMethod`
  or `clearBrewMethod` (`lib/dashboard/validate.ts`, `brewOptions` in `CoffeeDetailsForm.tsx`)
- #125 frontend — coffee page + draft preview list 適合沖煮 / Roasted for (omni spelled out as "filter and
  espresso"); Product JSON-LD "Roasted for" PropertyValue; card pills read "淺焙 · 手沖" (`lib/brew.ts`)
- #126 frontend — `?brew=filter|espresso|omni` (`parseBrewParam`, `brewParam`): radio group + hint in the /coffees
  sidebar, select in the shop page's in-shop filters, kept by `shopCoffeesHref`
- #127 cross-cutting — demo seed gives five coffees a brew method (Antigua unset); smoke checks the ESPRESSO filter in
  GraphQL and /coffees?brew=espresso; `Coffee.similar` adds 1 for the same brew method, only to order coffees that
  already pass the minimum score

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations
  001–011 + seed). New: `TestBrewMethodParam`, `TestBrewMethodsMatching`, a `where()` case, `TestCoffeeBrewMethod`,
  `TestCoffeesBrewMethodFilter` (Query + Shop, anon + owner with drafts); `TestSimilarCoffees` gained brew cases.
- Frontend: tsc, lint, `npm test` (142; new `tests/brew.test.mjs`, brew cases in dashboard / coffeeQuery tests),
  `next build`; `docker compose config`, `check_brief.sh`.
- API binary + `next start` on a fresh DB: `scripts/smoke.sh` all ok (incl. the two new brew checks) except the two
  `/media/` checks (no SeaweedFS / nginx here). Playwright (en): card pills, sidebar Espresso → 2 coffees, coffee
  page fact + JSON-LD, shop page `?brew=filter`; seller creates an espresso coffee → edit form shows it → clearing
  saves null → OMNI survives a reload → draft preview lists it; no page errors. Not run: `docker compose up`.

### Decisions / deferred (anything the next session or the owner should know)
- One brew method per coffee, not a set: "omni" covers coffees roasted for both, which is how roasters label them.
- Asking for filter or espresso also lists omni roasts; asking for omni lists only omni.
- Keyword search doesn't match the brew method (a coffee's own text still matches, e.g. "義式配方"); buyers use the
  `?brew=` filter instead.

## Session 21 — 2026-11-08 — Coffee provenance: producer, region, growing altitude
PR: #121

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the five below were filed from a gap in the product: a specialty buyer's first questions — which farm or washing
station, which region, how high — had nowhere to go but the free-text description; a coffee knew only its country.

### Shipped (one line per slice: area — what — key files)
- #116 backend — migration 010: `producer` / `region` (TEXT, '' = not given, ≤ 100) and `altitude_min_m` /
  `altitude_max_m` (0–6000, max needs a min and is ≥ it) with CHECKs; `Coffee.producer / region / altitudeMinM /
  altitudeMaxM`; create / update inputs (update sets both altitude ends together, `clearAltitude` removes them);
  `duplicateCoffee` copies them (`validateAltitude`, `cleanProvenance` in `graph/helpers.go`)
- #117 frontend — dashboard new + edit forms: `ProvenanceFields` (producer, region, lowest / highest altitude);
  `parseAltitude` mirrors the API ("1,800" accepted), `coffeeDetailsPatch` sends changes / `clearAltitude`,
  `apiDetailsProblem` maps API fields to messages (`lib/dashboard/validate.ts`)
- #118 frontend — coffee page (and the draft preview) lists 生產者 / 產區 / 海拔 when set; Product JSON-LD gets
  `additionalProperty` PropertyValues (`lib/provenance.ts`: `formatAltitude`, `provenanceFacts`)
- #119 frontend — cards show "Producer · Region" under the name; the colour tile writes "Region · Country"
  (`originLine`); every card query fetches producer / region via `CARD_FIELDS`
- #120 cross-cutting — keyword search also matches producer and region; the demo seed gives five coffees provenance;
  smoke finds the seeded Yirgacheffe by "gedeo" with its altitude; search hint mentions farms

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations
  001–010 + seed). New: `TestValidateAltitude`, `TestCleanProvenance`, `TestCoffeeProvenance` (create / update / clear /
  validation / duplicate), provenance cases in `TestCoffeeSearch`. The DB CHECK was confirmed to refuse a max without a min.
- Frontend: tsc, lint, `npm test` (138), `next build`; `docker compose config`, `check_brief.sh`.
- API binary + `next start` locally on a fresh DB: `scripts/smoke.sh` all ok (incl. the new provenance search) except
  the two `/media/` checks (no SeaweedFS / nginx here). Playwright (en): coffee page facts + JSON-LD, cards on /coffees;
  register → open shop → new coffee with producer / region / "1,900"–1500 (altitude error shown) → –2100 saves → edit
  form shows the values → clearing region + altitude saves and survives a reload → draft preview lists the producer;
  no page errors. Not run: `docker compose up`.

### Decisions / deferred (anything the next session or the owner should know)
- Altitude is metres only (what Taiwan roasters print); a single height is stored as the lowest with no highest.
- The API sets both altitude ends together on update, so a half-edited range can't leave max < min.
- No filter by region / altitude yet: search covers region words; a range filter can come if buyers ask.

## Session 20 — 2026-11-08 — White + black visual direction, wordmark, colour tiles, site icon
PR: #115

The owner filed a new visual direction (#109–#112, after comparing with SEY / La Cabra / Coffee Collective / Poma);
all four were taken, plus one gap found while doing them (no site icon: every page load 404'd on /favicon.ico).

### Shipped (one line per slice: area — what — key files)
- #109 frontend — white page + black type: palette tokens `ink / paper / muted / line` in `globals.css` (`@theme`),
  every amber accent → black / neutral, stone → neutral, the dark home hero → white with black buttons, gradients
  gone, black map pins, visible black focus outline, `label-caps` for SEY-style small uppercase labels; a follow-up
  commit also turned the rose "saved" pill and emerald "published" / success colours black / grey.
  `tests/palette.test.mjs` allows only neutral, black / white tokens and error red in `app/` + `components/`.
- #110 frontend — `Wordmark`: heavy italic lowercase "moni" (Inter Tight 800 italic via `next/font`) with "cafe"
  under its right edge, in header (tagline beside "cafe" from `sm`) and footer; `lib/brand.ts` (`BRAND_NAME`,
  `pageTitle`); "MONI CAFE" → "Moni Cafe" in metadata / OG / copy.
- #111 frontend — `lib/coffeeTile.ts`: Radix light scales steps 4–8 (17 hues, copied from @radix-ui/colors 3.0.0, MIT,
  attributed), `coffeeTile(id)` (FNV-1a, deterministic), `tileLines()`; `CoffeeTile` on cards, the detail image,
  /account saved thumbnails and new dashboard row thumbnails (dashboard query now fetches `imageUrls`).
- #112 frontend — `lib/shopInitials.ts` + `ShopLogo` (black-outlined circle with initials) on shop cards, shop page,
  seller box, followed shops; no banner → no band at all; last emoji decorations removed (404 shows an italic "404",
  home "why" cards numbered 01–03).
- #114 cross-cutting — `app/icon.svg` (italic "m" drawn as a path), `favicon.ico` (16/32/48 RGBA) and
  `apple-icon.png` (180 px); CSP proxy matcher skips them; `smoke.sh` checks all three.

### Verification (what ran and passed; what was NOT tested and why)
- Frontend: tsc, lint, `npm test` (132), `next build`; `docker compose config`, `check_brief.sh`.
- Backend (unchanged): gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16
  (migrations 001–009 + seed).
- API binary + `next start` locally: `scripts/smoke.sh` all ok (incl. the new icon checks) except the two `/media/`
  checks (no SeaweedFS / nginx here). Playwright screenshots (desktop + 390 px phone) of home, /coffees, a coffee page,
  /shops, a shop page and the 404 checked by eye. Not run: `docker compose up`; dashboard and /account were not
  screenshotted signed in (type-checked and unit-tested only).

### Decisions / deferred (anything the next session or the owner should know)
- Radix hex values are copied into `lib/coffeeTile.ts` (with the MIT notice) rather than adding `@radix-ui/colors`
  as a dependency — 85 constants, no runtime cost.
- Tile colour comes from the coffee id, so it never changes when a coffee is renamed; 17 hues × 5 steps.
- List thumbnails (/account, dashboard) show the tile colour only — words don't fit at 48–56 px.
- Error red is the one semantic colour kept; the published / draft badge is now filled black vs outlined grey.

## Session 19 — 2026-11-07 — Follow roasters: follows, following feed, most-followed shops
PR: #108

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from a gap in the product: the brief calls Moni Cafe a "Shop app for roasters", yet a buyer
could save a coffee but had no way to keep track of a roaster, and sellers had no audience signal for their shop.

### Shipped (one line per slice: area — what — key files)
- #102 backend — migration 009 `shop_follows` (UUID id, unique per user + shop, both sides cascade);
  `followShop` (own shop → BAD_USER_INPUT, unknown → NOT_FOUND) / `unfollowShop` (null when the shop is gone), both
  idempotent, `SaveUser` rate-limit bucket; `Shop.isFollowed` + `followerCount` via request-scoped loaders (the
  viewer-flag loader is now shared with `Coffee.isSaved`: `viewerFlagLoader`); `User.followedShops` (self / admin
  only) (`store/follows.go`)
- #103 frontend — `FollowButton` on shop pages: login link signed out, count only for the shop's owner, optimistic
  toggle with rollback (`followControl`, `toggleFollow`, `settleFollow` in `lib/follows.ts`)
- #104 frontend — /account "追蹤的店家 / Shops you follow": logo, city, coffee count, Unfollow, load more
  (`FollowedShops`; reuses the generic list helpers in `lib/saved.ts`)
- #105 backend — `Query.followingCoffees(limit, offset)`: published coffees from followed shops, newest first,
  UNAUTHENTICATED when signed out (`store.FollowingCoffees`)
- #106 frontend — home page "你追蹤的烘豆師 / From roasters you follow": client-side section, hidden when signed out,
  on error or when empty (`FollowingFeed`, `showFollowingFeed`)
- #107 cross-cutting — `ShopSort.MOST_FOLLOWED` (store + GraphQL, ties newest first), `?sort=followers` "最多追蹤 /
  Most followed" on /shops, "N 人追蹤 / Followed by N" on shop cards, "N followers" on the dashboard header
  (`followerPart`); the demo seed adds three follows and smoke checks the order

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations 001–009
  + seed). New: `TestShopFollows`, `TestFollowingCoffees` (store + GraphQL), `TestFollowShops`, MOST_FOLLOWED in
  `TestListShopsSort` / `TestStoreShopSort`.
- Frontend: tsc, lint, `npm test` (115), `next build`; `docker compose config`, `check_brief.sh`.
- API binary + Next locally: `scripts/smoke.sh` all ok (incl. the new most-followed check) except the two `/media/`
  checks (no SeaweedFS / nginx here). Playwright: register → follow 山嵐咖啡 (count 1 → 2) → home feed shows its 2
  coffees → /account lists it → unfollow → empty state, home section gone; a seller sees "1 位追蹤者" on the dashboard
  and no follow button on their own shop; no page errors. Not run: `docker compose up`.

### Decisions / deferred (anything the next session or the owner should know)
- Follower counts are public (like save counts); the list of who follows a shop is not exposed to anyone, the
  seller included — only the count. Revisit if sellers ask for follower lists (that would be a privacy decision).
- The following feed is "newest coffees" only; "new coffee from a shop you follow" emails belong to Stage 3
  notifications and can read `shop_follows`.

## Session 18 — 2026-11-07 — Roaster replies, most-saved sort, seller engagement, header hardening
PR: #101

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from gaps found in the code: a roaster answering in a coffee's comments looked like any
buyer, the new save counts were invisible to sellers and couldn't be browsed by, and a header review found three gaps.

### Shipped (one line per slice: area — what — key files)
- #95 backend — `Comment.fromShop: Boolean!`: the author owns the coffee's shop, computed by an `EXISTS` over
  `shops.owner_id` in every comment read (`commentCols(alias)` in `store/comments.go`), so it follows ownership
- #96 frontend — "店家 / Roaster" badge next to the author on coffee pages (+ load more) and the dashboard's recent
  comments (`AuthorBadge`, `commentAuthorBadge` in `lib/comments.ts`)
- #97 backend — `CoffeeSort.MOST_SAVED` (Query.coffees + Shop.coffees): save count desc, then newest, then id
  (`saveCountJoin` in `store/coffees.go`)
- #98 frontend — `?sort=saved` "最多收藏 / Most saved" on /coffees and shop pages (shared `SORT_PARAMS`)
- #99 frontend — dashboard coffee rows read "… · N comments · N saves" with singular forms (`engagementParts` in
  `lib/dashboard/engagement.ts`; the query fetches `saveCount`)
- #100 cross-cutting — `poweredByHeader: false`; pages send `Permissions-Policy` denying camera / microphone /
  geolocation / payment / usb (`buildPermissionsPolicy` in `lib/csp.ts`); the API sets `X-Content-Type-Options:
  nosniff` on every response, panics included (`middleware.SecurityHeaders`); smoke checks all three

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations +
  seed). New: `TestCommentFromShop`, MOST_SAVED in `TestListCoffeesSort` / `TestCoffeeSortOrderBy` /
  sort mapping, `TestSecurityHeaders(+OnPanic)`.
- Frontend: tsc, lint, `npm test` (109), `next build`; `docker compose config`, `check_brief.sh`.
- API binary + Next standalone locally: `scripts/smoke.sh` all ok (incl. the new header checks) except the two
  `/media/` checks (no SeaweedFS / nginx here). curl: exactly one 店家 badge on a coffee with owner + buyer comments,
  "Roaster" in English, `?sort=saved` selected. Playwright: seller login → dashboard row "3 則留言 · 0 人收藏", badge
  in recent comments, no page errors. Not run: `docker compose up`.

### Decisions / deferred (anything the next session or the owner should know)
- `fromShop` is derived, not stored: if a shop ever changes owner (not possible today), old replies follow the new
  owner's identity rule rather than who wrote them as the roaster.
- Permissions-Policy denies `payment`: ECPay checkout (Stage 2) redirects to ECPay, so it isn't needed; revisit if
  an embedded payment sheet is ever used.

## Session 17 — 2026-11-07 — Saved coffees, account deletion, shop structured data
PR: #94

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from gaps found in the code: buyers had nothing to do with a coffee but comment, and an
account could only be removed by running SQL (Taiwan's PDPA gives people that right).

### Shipped (one line per slice: area — what — key files)
- #87 backend — migration 008 `saved_coffees` (UUID id, unique per user + coffee, both sides cascade);
  `saveCoffee` (published only) / `unsaveCoffee` (any state; null when the viewer can't see the coffee), both
  idempotent; `Coffee.isSaved` + `saveCount` via request-scoped loaders; `User.savedCoffees` (self / admin only,
  drafts hidden); new per-user bucket `RATE_LIMIT_SAVE_USER` (60/5m) (`store/saved.go`)
- #88 frontend — `SaveButton` under the coffee name (`CoffeeDetailView` takes an `actions` slot; the draft preview
  has none): login link when signed out, optimistic toggle with rollback (`toggleSave`, `settleSave`)
- #89 frontend — /account "我的收藏 / Saved coffees": rows with from-price, Remove, load more, empty state
  (`SavedCoffees`, `appendSaved` / `withoutSaved` / `hasMoreSaved` in `lib/saved.ts`)
- #90 backend — `deleteAccount(password)`: password re-checked (PasswordUser bucket), comments deleted, saves +
  refresh tokens cascade, user row locked so a concurrent `createShop` can't slip in; shop owners and admins get
  FORBIDDEN (`store.DeleteUser`, `ErrOwnsShop`)
- #91 cross-cutting — `POST /api/auth/delete-account` clears the httpOnly cookie; `AuthProvider.deleteAccount`;
  /account "刪除帳號 / Delete account" with password + confirm, explanation instead of a form for shop owners /
  admins (`accountDeletionBlock`, `deleteAccountErrorKey`); smoke covers the route
- #92 frontend — shop pages emit a schema.org `Store` (address in TW, geo when valid, OfferCatalog of the listed
  coffees, left out on filtered lists) (`shopJsonLd` in `lib/seo.ts`); the shop query now fetches lat / lng

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations +
  seed). New: `TestSavedCoffees`, `TestSaveRateLimit`, `TestDeleteAccount`.
- Frontend: tsc, lint, `npm test` (106), `next build`; `docker compose config`, `check_brief.sh`.
- API binary + Next standalone locally: `scripts/smoke.sh` all ok (incl. the new delete-account check) except the
  two `/media/` checks (no SeaweedFS / nginx here). Playwright: register → shop page JSON-LD (Store, geo, 3 offers)
  → save a coffee (count 0 → 1, survives reload) → /account lists it → Remove → empty state → delete account
  (wrong password message, then success → home, refresh 401). Not run: `docker compose up`.
- Local gotcha: Next renames its process to `next-server`, so `pkill -f server.js` doesn't stop it; and the CSP's
  `connect-src` needs `NEXT_PUBLIC_GRAPHQL_URL` set at runtime when the API isn't behind nginx.

### Decisions / deferred (anything the next session or the owner should know)
- Saved coffees are public as a count only; the list itself is private (self / admin), like "My comments".
- Account deletion removes the user's comments rather than anonymising them (personal data goes with the
  account). Sellers can't delete themselves yet: closing a shop is an owner decision (question to file if asked).

## Session 16 — 2026-11-07 — Sitemap lastmod, comment editing, similar coffees, skip link
PR: #86

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from gaps found in the code.

### Shipped (one line per slice: area — what — key files)
- #80 cross-cutting — `Shop.updatedAt` / `Coffee.updatedAt`; migration 006 makes variant insert / update / delete
  touch the parent coffee (trigger), so price and stock changes count. sitemap.xml has `<lastmod>`: a coffee's own,
  a shop's the later of its own and its listed coffees' (`laterDate`, `sitemapEntries` in `lib/sitemap.ts`)
- #81 backend — `updateComment(id, body)` + `Comment.editedAt` (migration 007): author only (admins delete, never
  rewrite), same validation and per-user token bucket as `addComment`, refused (`NOT_FOUND`) once the coffee is
  back in draft; unchanged text is a no-op that leaves `editedAt` null (`store.UpdateCommentBody`)
- #82 frontend — `CommentBody` (client): inline edit with counter / save / cancel for the author while the coffee
  is published, "(已編輯 / edited)" marker everywhere comments list; coffee page, load more, /account My comments,
  dashboard Recent comments (`canEditComment`, `commentEditState`, `commentEditErrorKey`, `withEditedComment`)
- #83 backend — `Coffee.similar(limit)`: other shops' published coffees scored origin 3 + process 2 + roast 1 +
  shared notes (1 each, ≤ 3); below 2 left out; in-stock first, then score, then newest; limit 4 (max 12)
- #84 frontend — coffee page "你可能也喜歡 / You may also like" (`AlsoLike`, `alsoLike` drops the current coffee and
  anything already on the page); smoke checks the seeded 耶加雪菲 page links the seeded Kenya coffee
- #85 frontend — skip link (first focusable, visible on focus) to the layout's single `<main id="main">`; pages,
  error / 404 states and skeletons render a `div`; `tests/landmarks.test.mjs` guards it

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations +
  seed). New: `TestUpdatedAt`, `TestUpdateComment`, `TestSimilarCoffees` (uses its own reference rows — the first
  version flaked when coffees from earlier runs crowded the limit), `TestSimilarLimit`.
- Frontend: tsc, lint, `npm test` (96), `next build`; `docker compose config`, `check_brief.sh`.
- API binary + Next standalone locally: `scripts/smoke.sh` all ok except the two `/media/` checks (no SeaweedFS /
  nginx here). Playwright: Tab → skip link → Enter focuses `#main` (one `main`); register → comment → edit →
  "(已編輯)" survives reload → edit again from /account; "你可能也喜歡" renders. Not run: `docker compose up`.

### Decisions / deferred (anything the next session or the owner should know)
- Edits keep the comment's place and date; only an "edited" marker shows. No edit history is kept.
- Similar coffees are a SQL score, no new infra; Meilisearch (Stage 3) could replace it behind the same field.
- `Coffee.similar` runs one query per coffee, like `Coffee.comments`; only the detail page asks for it.

## Session 15 — 2026-11-07 — Per-device logout, sign out everywhere, shop search, in-shop filters
PR: #79

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from gaps found in the code. The main one: `logout` revoked **every** session, and the BFF
skipped revocation entirely when the access token had expired.

### Shipped (one line per slice: area — what — key files)
- #73 backend — `logout(refreshToken: String)` ends only that session (signature checked, no access token needed,
  unknown tokens still `true`); revokes the token plus anything it was rotated into and detaches them from the
  rotation chain (`store.RevokeRefreshToken`, recursive CTE), so a late grace replay is refused, not treated as
  theft. `logoutEverywhere` (and token-less `logout`) end all sessions
- #74 cross-cutting — `/api/auth/logout` sends the httpOnly cookie's token; new `/api/auth/logout-all`;
  /account "登入中的裝置 / Signed-in devices" with a confirm step → home (`bearerToken` helper in `lib/auth/token.ts`)
- #75 backend — `shops(search:)`: every word in name or description (ILIKE, escaped; same limits as coffee search);
  city is not searched (#50). `ListShops` takes a `ShopFilter` (`where()` table-tested)
- #76 frontend — /shops search box (`?q=`) in the sort form, results heading, empty state + "clear search" keeping
  the sort (`shopListHref`); `SortForm` takes extra fields and a submit label
- #77 backend — `Shop.coffees(filter: CoffeeFilter)`: same validation as `Query.coffees`; shop scope and draft
  visibility are set from the parent shop / viewer after validation
- #78 frontend — shop page keyword + roast filter (`?q=&roast=`), "no matches" state with a clear link
  (`shopCoffeesHref`); `ROAST_LEVELS` + `parseRoastParam` moved to import-free `coffeeQuery.ts`

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations +
  seed). New: `TestRevokeRefreshToken`, `TestLogoutSessions` (checked it fails without the chain detach),
  `TestShopFilterWhere`, `TestShopSearch`, `TestShopCoffeesFilter`.
- Frontend: tsc, lint, `npm test` (86), `next build`; `docker compose config`, `check_brief.sh`.
- API binary + Next standalone locally; Playwright: /shops search → empty state → clear keeps `sort`; shop page
  roast + search → "no matches" → clear; register → /account → sign out of all devices → `/` and refresh 401. That
  run caught /account redirecting to /login instead of home after the sign-out (fixed in f3115e9).
- `scripts/smoke.sh` (new: logout keeps a second session and refuses the old cookie; /shops?q=; shop page filter)
  against that stack: all ok except the two `/media/` checks (no SeaweedFS / nginx here). Back-to-back smoke runs
  exhaust the in-memory per-IP login limit (20/min); one run per API start is fine. Not run: `docker compose up`.

### Decisions / deferred (anything the next session or the owner should know)
- Logout is per device now. Access tokens already issued stay valid until expiry (≤ 15 min) after any logout.
- Shop search deliberately skips city until #50 is answered.

## Session 14 — 2026-11-06 — Coffee keyword search, seller recent comments, My comments
PR: (this session's PR into master)

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from gaps found in the code.

### Shipped (one line per slice: area — what — key files)
- #66 backend — `CoffeeFilter.search`: every word must appear (ILIKE substring, `% _ \` escaped by
  `store.LikePattern`) in name, description, a flavor note, shop name, origin / variety / process (zh + en);
  > 100 chars or > 8 words → `BAD_USER_INPUT` (`searchTerms` in `graph/helpers.go`)
- #67 frontend — /coffees search field (`?q=`, `parseSearchParam` collapses + caps to the API limits), results
  heading, search-specific empty state with "clear search" that keeps other filters
- #68 frontend — header `role="search"` GET form → `/coffees?q=` (`HeaderSearch`, `searchHref`), works without JS,
  prefilled on /coffees; hidden below `sm` (the /coffees form covers phones)
- #69 backend — `Shop.recentComments(limit, offset): CommentConnection!` (owner / admin; drafts included) and
  `Comment.coffee: Coffee` (nullable; `CoffeeByID` loader; null for someone else's draft)
- #70 frontend — dashboard "最新留言 / Recent comments" via a shared `CommentFeed` (author, coffee link — public page
  or draft preview — date, text-only body, load more, delete for your own rows)
- #71 cross-cutting — `User.comments` (self / admin; empty for others, never an error) + /account "我的留言 / My
  comments" with delete and load more (`withoutComment`, `commentCoffeeHref` in `lib/comments.ts`)

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations +
  seed). New: `TestLikePattern`, `TestSearchTerms`, `TestCoffeeSearch`, `TestShopRecentComments`, `TestUserComments`.
- Frontend: tsc, lint, `npm test` (82), `next build`; `docker compose config`, `check_brief.sh`.
- Ran the API binary + Next standalone locally; Playwright: header search → /coffees?q= with both fields prefilled,
  empty state + clear link keeps `roast`, dashboard shows a buyer comment (`<b>` rendered as text), /account lists
  it and deletes it (empty state after). Only console errors: the existing anonymous `/api/auth/refresh` 401.
- `scripts/smoke.sh` (with new search checks) against that local stack: all ok except the two `/media/` checks (no
  SeaweedFS / nginx here). Not run: `docker compose up --build` (Go / npm proxies fail inside the build here).

### Decisions / deferred (anything the next session or the owner should know)
- Search is Postgres ILIKE (no index): fine for the Stage 1 catalogue; Stage 3 swaps in Meilisearch behind the same
  `CoffeeFilter.search` field.
- Sellers still can't delete buyers' comments in the new dashboard panel (#42 default); the delete button there
  only appears on comments the viewer wrote (or for admins).

## Session 13 — 2026-11-06 — Shop coffee counts + sort, photo gallery, Product JSON-LD, nginx gzip
PR: (this session's PR into master)

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from gaps found in the code.

### Shipped (one line per slice: area — what — key files)
- #59 backend — `Shop.coffeeCount` (published only, even for the owner) via a `CoffeeCountByShop` dataloader
  (`store.PublishedCoffeeCountsByShopIDs`); count loaders share `countLoader`
- #60 backend — `shops(city, sort: ShopSort { NEWEST NAME MOST_COFFEES })`; whitelisted `store.ShopSort.orderBy`,
  ties newest-then-id; MOST_COFFEES counts published coffees like `coffeeCount`
- #61 frontend — shop cards show "N 款咖啡" / "尚未上架咖啡" (also on home); `/shops` GET sort form
  (`?sort=name|coffees`, kept across pages) — `lib/shopQuery.ts`, shared `SortForm` in `ShopSortForm.tsx`
- #62 frontend — `PhotoGallery` (client): every photo (≤ 8) as a thumbnail button (`aria-pressed`, arrow keys),
  click swaps the large image; used by the public page and the draft preview — `lib/gallery.ts`
- #63 frontend — schema.org `Product` + TWD `AggregateOffer` JSON-LD on public coffee pages (`coffeeJsonLd`,
  `serializeJsonLd` escaping `< > &` U+2028/9 in `lib/seo.ts`), with the CSP nonce; smoke checks it
- #64 cross-cutting — nginx `gzip` for text types (HTML, JS, CSS, JSON, XML, SVG; ≥ 1 KB, `Vary`) and
  `server_tokens off`; smoke checks both

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations +
  seed). New: `TestPublishedCoffeeCountsByShopIDs`, `TestListShopsSort`, `TestShopSortOrderBy`,
  `TestShopColumnsAs`, `TestStoreShopSort`, `TestShopCoffeeCount` (incl. every sort through the API).
- Frontend: tsc, lint, `npm test` (77), `next build`.
- Stack: `docker compose up --build` can't build here (Go / npm proxies fail TLS inside the build). Instead ran
  the API binary + Next standalone locally behind the real `nginx/nginx.conf` (nginx:1.27-alpine container,
  upstreams pointed at localhost) and ran `scripts/smoke.sh`: everything passed (incl. new gzip, server version
  and JSON-LD checks) except the two `/media/` checks — no SeaweedFS here (502). CI `stack` covers media.
- Playwright: `/shops?sort=coffees` orders by count and keeps the sort on page links; a coffee with 3 photos
  shows 3 thumbnails, click and ArrowRight swap the hero; JSON-LD present. No page errors.

### Decisions / deferred (anything the next session or the owner should know)
- JSON-LD is the one `dangerouslySetInnerHTML` in the app: JSON escaped by `serializeJsonLd` (tested), no HTML.
- Shop page header keeps using `coffees.total` (anonymous fetch = published only), same number as `coffeeCount`.

## Session 12 — 2026-11-06 — DB pool limits, JSON panic logs, duplicate coffee, shop sort, per-100 g, stock badges
PR: (this session's PR into master)

No slices were pickable at the start (Stage 2 still blocked on #9 / #12; no owner answers on any question), so
the six below were filed from gaps found in the code.

### Shipped (one line per slice: area — what — key files)
- #52 backend — `DB_MAX_CONNS` (10) and `DB_STATEMENT_TIMEOUT` (10s, 0 = off), validated by `config.DBPool`,
  applied by `db.New(ctx, dsn, db.Options)` over the DSN; `.env.example` + compose
- #53 backend — `middleware.Recover` replaces chi's `Recoverer`: one slog Error record (panic, stack, method, path,
  request_id, headers_sent), 500 unless headers went out, `http.ErrAbortHandler` re-panicked
- #54 cross-cutting — `duplicateCoffee(id, name)`: new draft in one transaction with details, notes and every
  variant (price, stock, availability); no photos (keys are scoped to the source coffee), no comments. Dashboard
  "Duplicate" → opens the copy's edit page; name gets a localized suffix trimmed to 120 chars (`copyName` in Go
  and `lib/dashboard/duplicateCoffee.ts`)
- #55 cross-cutting — `Shop.coffees(sort:)` reuses `storeSort`; `/shops/[slug]` GET sort form (`ShopSortForm`),
  kept across pagination, canonical unchanged
- #56 frontend — "NT$X / 100 g" under each variant price (`lib/pricing.ts`, integer round-half-up; hidden for
  100 g bags), on the coffee page and the draft preview
- #57 frontend — dashboard "Sold out" / "Low stock (n)" badges (`lib/dashboard/stockStatus.ts`, low ≤ 5 units
  across available options)

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations +
  seed). New: `TestPoolConfig`, `TestDBPool`, `TestRecover`, `TestRecoverRepanicsAbortHandler`, `TestCopyName`,
  `TestDuplicateCoffee`, `TestShopCoffeesSort`. S3 tests skipped (no store).
- Frontend: tsc, lint, `npm test` (68), `next build`. Ran the standalone server against the local API and drove
  it with Playwright: shop sort form → `?sort=price_asc` gives Cheap, Mid, Pricey, SoldOut; coffee page shows
  "每 100 g NT$150"; dashboard shows 已售完 / 庫存偏低（3）badges; "複製" opens the new draft named
  "Low Bean（複本）" and the list grows to 4. No page errors.
- NOT run here: `docker compose up` + `smoke.sh` (no Docker daemon) — left to the CI `stack` job. The statement
  timeout was checked by unit test only (no slow-query test against a live server).

### Decisions / deferred (anything the next session or the owner should know)
- `duplicateCoffee` copies variant stock as-is; sellers adjust it on the edit page.
- Names: the frontend sends the localized copy name; the API's default suffix is " (copy)".

## Session 11 — 2026-11-06 — Sorting, in-stock filter, more-from-shop, JSON access logs, dashboard paging
PR: (this session's PR into master)

No slices were pickable at the start (Stage 2 still blocked on #9 / #12), so the six below were filed from gaps
found in the code.

### Shipped (one line per slice: area — what — key files)
- #44 backend — `coffees(filter, sort, …)` with `CoffeeSort { NEWEST PRICE_ASC PRICE_DESC MOST_DISCUSSED }`;
  price sorts use the lowest available, in-stock variant (LATERAL join), sold-out last both ways, ties
  newest-then-id — `store.CoffeeSort.orderBy`, `graph.storeSort`
- #45 frontend — sort `<select>` in the GET filter form, `?sort=price_asc|price_desc|discussed` —
  `lib/coffeeQuery.ts` (import-free so `npm test` loads it)
- #46 cross-cutting — `CoffeeFilter.inStock` (EXISTS an available variant with stock) + sidebar checkbox
  `?instock=1`; store `where()` now has a table-driven test
- #47 frontend — "More from {shop}" on the coffee page: `COFFEE_PAGE` aliases `more: shop { coffees(limit: 5) }`
  in the same request (no extra fetch, none on 404); `lib/moreFromShop.ts`; shared `CARD_FIELDS`
- #48 backend — `middleware.AccessLog` (slog JSON: method, path without query, status, bytes, duration_ms,
  request_id, client_ip) replaces chi's text Logger; 5xx Error, 4xx Warn, `/health` Debug (hidden)
- #49 frontend — dashboard lists 50 coffees + "load more" (`MY_SHOP_COFFEES`, `lib/dashboard/coffeePages.ts`);
  publish / unpublish update the row in place instead of refetching page one

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations +
  seed). New: `TestListCoffeesSort` (all four orders, paging, in-stock), `TestCoffeeSortOrderBy`,
  `TestCoffeeFilterWhere`, `TestStoreSort`, `TestAccessLevel` / `TestAccessLog`. S3 tests skipped (no store).
- Frontend: tsc, lint, `npm test` (63), `next build`. Ran the standalone server against the local API and drove
  it with Playwright: sort + in-stock via the form (kept after submit), "more from" shows 2 cards on a 3-coffee
  shop and nothing on a 1-coffee shop, dashboard with 57 coffees shows 50 → 57 after "load more", publishing a
  loaded-more row keeps all 57. Access log lines checked by eye in the server output.
- NOT run here: `docker compose up` + `smoke.sh` — left to the CI `stack` job.

### Decisions / deferred (anything the next session or the owner should know)
- New question #50: city filter on /shops? Safe default: no (nothing built).
- `sort` is a top-level argument, not part of `CoffeeFilter` (it orders, it doesn't narrow).
- chi's `Recoverer` still prints panic stacks as text to stderr; the access log records the resulting 500.

## Session 10 — 2026-11-06 — Next.js 16, lint gate, comment paging, 404/error/loading pages, share cards
PR: (this session's PR into master)

### Shipped (one line per slice: area — what — key files)
- #35 frontend — Next 16.4.5 / React 19.3.1; `middleware.ts` → `proxy.ts` (Next 16 rename, same nonce'd CSP);
  `next lint` gone → flat `eslint.config.mjs`; tsconfig `jsx: react-jsx`. `npm audit`: 0 high (sharp + Next's
  bundled postcss fixed), 8 moderate left in eslint/typescript-eslint dev tooling. smoke checks the CSP nonce
- #37 cross-cutting — `npm run lint` (`--max-warnings 0`) passes and runs in CI; fixed 7 react-hooks errors
  (dashboard loaders return the next state and the mount effect sets it from the promise with a stale-response
  guard; AccountMenu closes on navigation during render; LocationPicker ref updated in an effect)
- #38 cross-cutting — `Coffee.comments(limit, offset)` (default 20, max 100; was a fixed 100). Coffee page
  server-renders 20 + "load more" (`MoreComments`, `lib/comments.ts` dedupes rows shifted by new comments);
  deleting a loaded-more comment removes it locally
- #39 frontend — global `app/not-found.tsx` (zh/en) and `app/error.tsx` (locale from `<html lang>` via
  `useHtmlLocale`), list-page skeletons, Pagination aria-label via t(). Skeletons sit in `(list)` route groups:
  a loading boundary above `/coffees/[id]` streamed the response and turned `notFound()` into **200**
- #40 frontend — `lib/seo.ts`: canonical + Open Graph + Twitter card on coffee and shop pages from `SITE_URL`
  (first usable image made absolute; non-http schemes dropped)
- #41 cross-cutting — smoke loads one coffee + one shop from the sitemap (200, name, og:url, canonical), and
  expects 404 for an unknown coffee id and an unknown path

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with `TEST_DATABASE_URL` on local PostgreSQL 16 (migrations +
  seed); `TestMarketplaceFlow` now pages three comments over two pages. No S3 store this session, so the S3 tests
  skipped.
- Frontend: tsc, lint, `npm test` (56), `next build`. Ran the standalone server against the local backend: the
  smoke route/CSP/sitemap/detail/404 sections pass; Playwright clicked "load more" on a coffee with 45 comments
  (20 → 40 → 45, no duplicates, button gone at the end); zh/en 404 checked with the locale cookie.
- NOT run here: `docker compose up` + the full `smoke.sh` (nginx, media, BFF) — left to the CI `stack` job.
  `app/error.tsx` wasn't triggered by a real render error.

### Decisions / deferred (anything the next session or the owner should know)
- Owner answered #8 (b) and #11 (b): recorded in the brief, both closed.
- New question #42: may sellers delete comments on their coffees? Safe default: no change.
- Detail pages have no loading skeleton on purpose (status codes > skeletons). The comment offset paging can skip
  one row if someone *else* deletes a comment between two "load more" clicks; acceptable for now.
- Shops could be filtered by city (the API supports it) but nothing in the UI uses it; not filed because rule 9
  (no location-based *coffee* filters) makes it worth asking first.

## Session 9 — 2026-11-05 — Rate limits, account settings, orphaned-image cleanup, one error contract
PR: #36

### Shipped (one line per slice: area — what — key files)
- #27 backend — in-memory token buckets (`internal/ratelimit`) on `login` (per IP + per email), `register` and
  `refreshToken` (per IP) → `RATE_LIMITED` + `retryAfter`; BFF answers 429 + `Retry-After`, forms say "try again in
  N" (zh/en). Client IP from new `middleware.ClientIPMiddleware`: walks X-Forwarded-For only past
  `TRUSTED_PROXIES` (replaces chi `RealIP`, which trusted anyone); the BFF forwards nginx's XFF — `RATE_LIMIT_*`
- #31 backend — per-user limits on `addComment` (valid comments only) and `createImageUpload`; comment form and
  uploader show the shared message from `frontend/lib/errors.ts`
- #32 backend — `updateProfile(displayName)` and `changePassword(current, new)`: new hash + revoke every refresh
  token in one tx, fresh tokens for this session; wrong current password is `BAD_USER_INPUT` on
  `currentPassword` (clients retry `UNAUTHENTICATED` after a refresh); per-user limit. **Behaviour change to #24:**
  a refresh token revoked on purpose (logout / password change) is now just invalid, not "reuse" — otherwise an
  old device refreshing after a password change would end the new session. Rotated tokens replayed outside the
  grace window still revoke everything — `auth.ClassifyRefresh`
- #33 frontend — `/account` (menu link "帳號設定"): display name + change password; BFF action
  `/api/auth/password` puts the rotated refresh token in the cookie; AuthProvider `changePassword()` retries once
  after a refresh on 401 and tells other tabs. robots.txt disallows /account
- #34 cross-cutting — deleted the never-imported `internal/apperr`; `lib/errors.ts` documents the real contract
  (`code`, `field`, `retryAfter`) with `parseGraphQLErrors`; `ApiError` lost the never-sent zh/en messages;
  `ErrorState` shows a `t()` message by code instead of the raw English backend message. Go test
  `graph/errors_contract_test.go` fails when backend codes and `API_ERROR_CODES` drift
- #29 backend (stage-2) — `internal/mediaclean.Sweep`: lists `shops/` + `coffees/` (ListObjectsV2 via the SigV4
  presigner, now with signed query params), then reads every saved URL (`store.ImageURLs`), deletes unreferenced
  objects older than `MEDIA_CLEANUP_MIN_AGE` (24h), ≤1000 per run, every `MEDIA_CLEANUP_INTERVAL` (6h). Keys are
  matched by shape, not by `MEDIA_PUBLIC_URL`, so a CDN switch can't orphan everything. New
  `S3_INTERNAL_ENDPOINT` (compose: `http://seaweedfs:8333`) for server-side calls

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against local PostgreSQL 16 (migrations + seed) **and** a local
  SeaweedFS 4.52 container (`TEST_S3_*`), so `TestImageUploads` and the new `TestMediaCleanup` ran for real. New:
  `TestParseRule`, `TestLimiterAllow`, `TestClientIP`, `TestRateLimits`, `TestMediaCleanup` (config),
  `TestAuthRateLimits`, `TestCommentRateLimit`, `TestAccount`, `TestValidatePasswordChange`, `TestImageKeyIn`,
  `TestOrphans`, `TestParseListObjects`, `TestSweep`, `TestErrorCodesMatchFrontend` (also checked it fails on drift).
- Frontend: tsc, `npm test` (49 cases), `next build`.
- Full stack: dockerd in the session, images built with the sandbox CA via local-only Dockerfile copies (not
  committed); `docker compose up --wait` healthy; `smoke.sh` passes, incl. the new checks: `/account` 200, change
  password via BFF (new cookie refreshes, old one 401), 11th wrong login for one email → 429 + Retry-After. Backend
  logs show BFF calls from the browser's IP (docker gateway), not the frontend container.
- NOT tested: `/account` forms and the rate-limit messages driven in a real browser (only via smoke/curl and unit
  tests); the periodic cleanup ticker itself in compose (6 h; `Sweep` is covered against SeaweedFS).

### Decisions / deferred (anything the next session or the owner should know)
- `TRUSTED_PROXIES` defaults to loopback + private ranges (fits compose). Production must list only its own
  proxies and not expose :3000 / :4000, or anyone can claim any client IP.
- Limits are per API instance (in memory); move to Redis when scaling out. Per-email login limit also counts
  unknown emails (doesn't reveal accounts) — the cost is that someone can lock an account's logins for minutes.
- Other sessions' *access* tokens stay valid up to 15 min after a password change (only refresh is revoked).
- Stage 1 has no open slices after this PR; Stage 2 is still blocked on #9 (cart) and #12 (commission). New slice
  #35: Next.js 16 upgrade (#11 default "after Stage 1" now applies).

## Session 8 — 2026-11-05 — Stack proven end to end, refresh grace window, draft preview / delete, sitemap
PR: (see the merged PR for this branch)

### Shipped (one line per slice: area — what — key files)
- #24 cross-cutting — refresh rotation is one transaction that records the successor (migration 005
  `refresh_tokens.replaced_by`). A just-rotated token presented again within `auth.RefreshReuseGrace` (20 s) while
  its successor is unused retires that successor and issues a new token; outside the window, after logout, or
  once the successor was used, it is reuse and revokes everything — `internal/auth/refresh.go`
  (`ClassifyRefresh`), `store.RotateRefreshToken`
- #19 frontend — `/dashboard/coffees/[id]/preview`: client fetch with the seller's token, same
  `CoffeeDetailView` as the public page (extracted from it), bilingual draft banner; public `/coffees/[id]` still
  404s for drafts. `canManageCoffee` replaces the inline ownership check — `components/dashboard/CoffeePreview.tsx`
- #20 cross-cutting — `docker compose up` + `smoke.sh` verified on a real Docker daemon; smoke now drives the
  `/api/auth` cookie through nginx (register → refresh rotates → replay within grace → logout → 401). New CI job
  `stack` runs compose + smoke on every PR
- #25 backend — `store.PruneRefreshTokens` deletes expired rows in batches; the API runs it at start and every
  `TOKEN_PRUNE_INTERVAL` (default 1h, ≥1m, 0 = off) — `cmd/server/main.go`, `config.TokenPruneEvery`
- #26 cross-cutting — `deleteCoffee(id)`: owner/admin, drafts only (CONFLICT when published, checked under a row
  lock), variants + comments cascade; dashboard Delete with inline confirm on list rows and the edit page
- #28 frontend — `app/sitemap.ts` (static pages + every shop + every published coffee, paged through the API) and
  `app/robots.ts` (replaces `public/robots.txt`; Sitemap line from new `SITE_URL`; disallows /dashboard, /api/)

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` against a local PostgreSQL 16 with migrations 001–005 + seed.
  New: `TestClassifyRefresh`, `TestTokenPruneEvery`, `TestPruneRefreshTokens`, `TestDeleteCoffee`, and the
  marketplace test now replays a rotated token inside (accepted) and outside (family revoked) the window.
  `TestImageUploads` skipped locally (no `TEST_S3_*`); CI runs it.
- Frontend: tsc, `npm test` (38 cases), `next build`.
- Full stack: `dockerd` started in the session; images built with the sandbox's TLS-proxy CA injected through a
  local-only Dockerfile copy (not committed — CI and real machines don't need it). `docker compose up --wait` on
  fresh volumes: all services healthy; `smoke.sh` passes (pages, sitemap, robots, auth cookie flow, GraphQL,
  `/media/` upload). Playwright against that stack: draft preview (banner, 404 publicly), delete from the list
  and from the edit page, rapid navigation stays signed in.
- NOT reproduced in a browser: an actually aborted refresh (Playwright's rapid navigation didn't abort one this
  time); the replay path is covered by smoke.sh and the integration test instead. The new `stack` CI job runs for
  the first time on this PR.

### Decisions / deferred (anything the next session or the owner should know)
- Grace window trade-off: a stolen refresh token replayed within 20 s of a legitimate rotation isn't detected.
- Deleting a coffee leaves its images in the bucket (unreachable): new slice #29 (orphan-image cleanup, stage-2).
- New slice #27: rate-limit login / register / refresh (no throttling today).

## Session 7 — 2026-11-05 — Dashboard edits, image uploads end to end, CSP
PR: #23

### Shipped (one line per slice: area — what — key files)
- #13 frontend — edit coffee details on `/dashboard/coffees/[id]` (only changed fields sent; shared
  `coffeeDetailsProblem` validation with the new-coffee form); backend `updateCoffee.clearVariety` —
  `components/dashboard/CoffeeDetailsForm.tsx`, `lib/dashboard/validate.ts`
- #14 frontend — `/dashboard/shop`: name / city / description + Leaflet click-to-place (draggable) pin or typed
  lat/lng, warning outside Taiwan's rough bounds (incl. Penghu, Kinmen, Matsu) — `ShopProfileForm.tsx`,
  `LocationPicker.tsx`
- #15 backend — `createImageUpload(kind, targetId, contentType, byteSize)`: ownership check, jpeg/png/webp ≤ 5 MB,
  10-minute presigned PUT with Content-Type + Content-Length **signed** (size enforced by the store). Hand-written
  SigV4 presigner (no AWS SDK) checked against AWS's published example. `updateShop` logo/banner and new
  `updateCoffee.imageUrls` (≤ 8, ordered, deduped) accept only bucket URLs under that shop's / coffee's prefix;
  `""` clears a logo/banner — `internal/storage/`, `S3_*` + `MEDIA_PUBLIC_URL` in `config.Load()`
- #16 cross-cutting — S3 store in compose + nginx `/media/` (same-origin uploads and image URLs, Host kept for the
  signature), smoke checks incl. a real presigned PUT + GET. **SeaweedFS** (`chrislusf/seaweedfs:4.52`) instead
  of MinIO: `minio/minio` is no longer pullable from Docker Hub (CI failed on it). `scripts/seaweedfs.sh` writes
  the identities (admin key; anonymous GET on `shops/*` + `coffees/*` only) and creates the bucket
- #17 frontend — `ImageUploader` (client type/size check, XHR PUT with progress) for shop logo + banner and the
  coffee gallery (add / remove / reorder, first = cover); bilingual alt text — `ImageUploader.tsx`,
  `ShopImages.tsx`, `CoffeeGallery.tsx`, `lib/dashboard/upload.ts`
- #18 cross-cutting — nonce'd CSP from `middleware.ts` (pure builder `lib/csp.ts`): img-src self + media + OSM
  tiles, connect-src self + GraphQL + media, frame-ancestors none, etc. New build arg `NEXT_PUBLIC_MEDIA_URL`

### Verification (what ran and passed; what was NOT tested and why)
- Backend: gofmt, build, vet, `go test -race ./...` with a local PostgreSQL 16 (migrations + seed). New:
  `internal/storage` tests (AWS SigV4 vector, URL ownership, config), `TestImageUploads`, clearVariety check.
- CI additionally runs SeaweedFS and `TestImageUploads` does a **real** presigned PUT (and a wrong-size PUT that
  must fail) plus an anonymous GET — green.
- Frontend: tsc, `npm test` (31 cases), `next build`. Playwright (Chromium) against local backend + Postgres:
  #13 save incl. clearing variety, #14 map click / outside-Taiwan warning / save, #17 uploads, reorder, oversize
  rejection, logo on `/shops/[slug]` (a stand-in S3 endpoint, no signature check, served the files). #18: a
  production build swept every `smoke.sh` page plus the signed-in dashboard pages and an upload — no CSP violations.
- NOT tested: `docker compose up` + `smoke.sh` (no Docker daemon here; that's #20), SeaweedFS behind nginx (the
  Host-preserving proxy is configured but only exercised directly on :8333 in CI), OSM tiles (blocked egress).

### Decisions / deferred (anything the next session or the owner should know)
- Dev image store is SeaweedFS, not MinIO (images gone from Docker Hub). Same S3 code path; #7's default stands.
- Image URLs must come from our bucket; pre-existing off-bucket URLs (none in the seed) would be blocked by the CSP.
- A shop's saved location can't be cleared (`updateShop` null = unchanged); the page says so.
- New slice #24: navigating away while `/api/auth/refresh` is in flight loses the rotated cookie and the next load
  trips reuse detection, logging the user out everywhere. Found while testing; needs a grace window.
- `smoke.sh` now creates a throwaway "smoke…" user + shop each run (`SMOKE_UPLOAD=0` skips).

---

## Maintenance — 2026-11-05 — CLAUDE.md, backlog in GitHub Issues, brief check

- `CLAUDE.md` (auto-loaded by Claude Code): rules, architecture, verify commands, issue workflow.
- Backlog and owner questions moved from the brief to GitHub Issues: questions #7–#12 (`question`),
  slices #13–#21 (`slice` + `priority:*` + `area:*` + `stage-*`; #21 `blocked` on #9).
- `PROJECT_BRIEF.md` cut to goal / status / last session / current focus / decisions (86 lines).
- `scripts/check_brief.sh` in CI: brief ≤ 250 lines and required sections present.

---

## Maintenance — 2026-11-05 — Split PROGRESS.md into brief + log

- `PROGRESS.md` (467 lines and growing) replaced by `PROJECT_BRIEF.md` (current state, plan, open questions,
  architecture, rationale — rewritten each session, kept short) and this log (full history, newest first).
  Iteration sections moved here unchanged.

---

## Iteration 6 — Frontend auth, comments, seller dashboard

**Completed** (six slices, one commit each)

### Slice 1 (backend) — Variant management mutations
- Schema: `addVariant(coffeeId, input: VariantInput!)`, `updateVariant(id, input: UpdateVariantInput!)`
  (price / stock / isAvailable, all optional, at least one required), `deleteVariant(id)`. Grind + weight are
  fixed once created (delete and re-add to change them)
- Store: `VariantByID`, `LockCoffee` (`SELECT … FOR UPDATE`), `AddVariant`, `UpdateVariant`, `DeleteVariant`
- Rules: owner/admin only; max 10 variants; duplicate grind+weight → `CONFLICT`; the last variant of a
  **published** coffee can't be deleted (`BAD_USER_INPUT`). `publishCoffee` now takes the same row lock, so
  publish and delete can't race into "published with no variants"
- **Migration 004**: unique index `(coffee_id, grind, weight_g)` on `variants` (replaces the single-column index;
  dedupes any old rows first)
- Table-driven tests: `TestValidateVariant`, `TestValidateVariantUpdate`

### Slice 2 (cross-cutting) — Variant test coverage
- `graph/variants_integration_test.go`: auth checks, conflict, partial updates, last-variant guard, a
  **concurrent `deleteVariant` race** (exactly one of two wins), 10-variant cap. Passed 3× with `-race`
- `internal/store/variants_test.go`: CRUD + the migration-004 index (`ViolatedConstraint` name), rolled back

### Slice 3 (frontend) — Auth: login / register, token refresh, account menu
- Backend-for-frontend route handlers `POST /api/auth/{login,register,refresh,logout}`: the refresh token sits in
  an **httpOnly, SameSite=Lax cookie scoped to `/api/auth`** (Secure behind https); page JS never sees it.
  Cross-origin `Origin` headers → 403. Logout calls the backend `logout` (revokes every session) and clears the cookie
- `AuthProvider` (root layout): access token in memory only; refresh 1 min before the 15-min expiry; one refresh
  at a time per tab and **serialised across tabs with the Web Locks API** (the backend revokes every session when
  a rotated refresh token is reused, so two tabs refreshing with the same cookie would log the user out);
  `request()` retries once after refreshing on `UNAUTHENTICATED`; login/logout synced across tabs (`BroadcastChannel`)
- `/login`, `/register` (safe `?next=` redirects — same-origin paths only), header `AccountMenu`
- Pure helpers `lib/auth/token.ts` + `tests/auth.test.mjs`

### Slice 4 (frontend) — Comments: add / delete on `/coffees/[id]`
- `CommentForm` for signed-in users (rune-counted 500-char limit like the backend, live counter); anonymous
  visitors get a login link back to the coffee. `DeleteCommentButton` only for the author or admins
- `COFFEE` query now fetches `user { id }` for each comment

### Slice 5 (frontend) — Seller dashboard `/dashboard`
- Signed out → login prompt; no shop → `CreateShopForm` (slug suggested from the name, validated like the backend,
  taken slug → bilingual message); otherwise shop header + every coffee **including drafts** with status badge,
  option count, from-price, comment count, publish / unpublish
- After `createShop` the session is reloaded so the token carries the SELLER role and the header shows 賣家後台
- Pure helpers `lib/dashboard/validate.ts` + `tests/dashboard.test.mjs`

### Slice 6 (frontend) — Coffee editor
- `/dashboard/coffees/new`: name, origin / process / variety / roast from the curated lists, flavor notes
  (`,` `，` `、` separated), description, 1–10 option rows (whole-NT$ prices — decimals rejected); saves a draft
- `/dashboard/coffees/[id]`: edit price / stock / on-sale per option, delete options, add options — all via the
  slice-1 mutations. `isAvailable` is only sent when the seller toggles it (the API reports `false` for any
  out-of-stock row, so the stored flag isn't visible)

### Also
- `scripts/smoke.sh` now checks `/login`, `/register`, `/dashboard`, `/dashboard/coffees/new` and that
  `POST /api/auth/refresh` without a cookie returns 401
- ~150 new `t()` keys (zh-TW + en); i18n parity tests still pass

### Verification
- Backend: `gofmt`, `go build`, `go vet`, `go test -race ./...` pass, with `TEST_DATABASE_URL` against
  PostgreSQL 16 (migrations 001–004 + seed; also applied to a fresh DB)
- Frontend: `npm ci`, `tsc --noEmit`, `npm test` (18 tests), `npm run build` (13 routes) pass
- `docker compose config --quiet` passes; `scripts/smoke.sh` passes against `next start` + the Go server
- Playwright against `next start` + Go server: register (client + server validation), session survives reload,
  two tabs refreshing at once stay signed in, logout propagates to the other tab, wrong password message,
  cross-origin refresh → 403; comment add / counter / too-long / delete; open shop (bad slug message) → new coffee
  (decimal price and duplicate row rejected) → publish → edit price → add option (duplicate rejected) → delete down
  to the last option (refused while published) → public page shows the option; a second user can't manage the
  coffee; no horizontal scroll at 390px, no page errors
- **Not tested:** full `docker compose up` (no Docker daemon in this sandbox) and nginx in front of the auth
  route handlers; behaviour without the Web Locks API (older Safari falls back to per-tab single-flight only)

### Decisions / deferred
- BFF cookie flow instead of storing refresh tokens in `localStorage` (XSS can't steal a 7-day credential)
- Server components still fetch anonymously, so a seller's **draft** coffee pages 404 at `/coffees/[id]`;
  sellers manage drafts from the dashboard. A server-side session (forwarding the access token to RSC fetches)
  would fix this — deferred
- Coffee **text** fields (name, description, notes) can't be edited from the UI yet — `updateCoffee` exists
- The backend's role claim is in the access token; after `createShop` we refresh to pick up SELLER

---

## Repo maintenance — branch cleanup + leftover tests

After PR #3, five unmerged `claude/focused-mendel-*` branches remained from runs that duplicated iteration 5.
Every feature on them is in master; the only code not yet ported was tests, now added:
- `backend/internal/store/shops_test.go` (from `-8b57gy`, adapted): DB-backed `TestShopPins` (raw coordinates
  round-trip for every shop) and `TestShopCoordinateConstraints` (migration 003 rejects out-of-range and NaN).
  Both run inside a rolled-back transaction and skip without `TEST_DATABASE_URL`
- `frontend/tests/i18n.test.mjs` (from `-h73xwl`): key parity, no empty strings, matching `{placeholders}` across
  zh-TW / en, `t()` / `pick()` cases. Run with `npm test` (Node's built-in runner); added to CI
- Not ported, by design: alternative pin helpers (`lib/map.ts`, `lib/mapPins.ts`) and `MapExplorer` (a map variant
  where clicking the list pans the map) — they duplicate master's `/map` implementation

New `.github/workflows/branch-cleanup.yml`:
- On every merged PR, deletes the head branch (skips if new commits were pushed after the merge, or the branch is
  the base of an open PR; never the default branch)
- Manual run (Actions → Branch cleanup): empty input deletes every branch fully merged into master; listed branches
  are deleted too, and any with commits not in master are first kept as tag `archive/<branch>`
  (restore with `git push origin archive/<branch>:refs/heads/<branch>`)

Scheduled runs now work on a branch, open a PR and merge it at the end of each session (see the routine prompt).

---

## Iteration 5 — Map page, bilingual home, smoke test (Stage 1 demo checklist complete)

**Completed** (three slices)

### Slice 1 (backend) — Lean `shopsForMap`
- New `store.ShopPins` query reads only `id, slug, name, city, lat, lng` (ordered by city, name) instead of every
  shop column; `AllShops` removed (it had no other callers)
- `toShopPin` exposes a coordinate pair only when both halves are present and in range, so the map never gets
  half a location; table-driven `TestToShopPin` (7 cases)
- Integration test now asserts the seller's shop appears in `shopsForMap` with its exact lat/lng

### Slice 2 (frontend) — `/map` page
- Leaflet 1.9.4 + OpenStreetMap tiles (no API key), loaded client-side inside `useEffect` (`components/map/ShopMap.tsx`)
- ☕ `divIcon` markers (no Leaflet image assets needed), fit-to-bounds, popups link to `/shops/[slug]`;
  popups use DOM nodes + `textContent` because shop names come from sellers (no HTML injection)
- Loading / failed overlay; scroll-wheel zoom off so the page still scrolls
- "Browse by city" text list under the map is the accessible / no-JS equivalent and shows shops without a location
- Header nav gains 地圖 / Map

### Slice 3 (frontend) — Bilingual home page
- Replaced the English-only placeholder: zh-TW / EN hero, CTAs to `/coffees` and `/map` (dead `/subscribe` link removed)
- 熱門咖啡豆 strip from `popularCoffees` (reuses `CoffeeCard`), 精選店家 from `shops` (reuses `ShopCard`), one `HOME` query
- If the API is down the hero and feature grid still render; data sections show a short bilingual notice
- ~40 new `t()` keys (`map.*`, `home.*`) in both locales

### Cross-cutting — `scripts/smoke.sh`
- Curls `/`, `/coffees`, `/shops`, `/map` (200), an unknown shop (404), `/health`, and a GraphQL query that must return
  seeded map pins + popular coffees; exits non-zero on any failure. Defaults to nginx on `http://localhost`;
  `BASE_URL` / `API_URL` override it

### Verification
- `go build ./...`, `go vet ./...`, `go test ./... -count=1` pass; integration test passes against PostgreSQL 16 with
  migrations 001–002 + seed applied
- `npm run build` passes (7 routes); `docker compose config --quiet` passes
- `next start` + backend: smoke test passes; Playwright: 4 markers rendered, popup shows shop name + city, no page errors,
  no horizontal scroll at 390px. OSM tile requests are blocked in the build sandbox (grey map background there), so
  tile rendering itself was not visually verified. Full `docker compose up` was not re-run this session

### Branch consolidation
Five other scheduled runs had built this same iteration on separate `claude/focused-mendel-*` branches from the
same master commit. This branch keeps its own map/home implementation and adds the useful parts of the others:
- **CI** (`.github/workflows/ci.yml`, from `-4ft3fu`): backend gofmt / build / vet / `go test -race` with Postgres 17
  + migrations + seed; frontend `npm ci` + `tsc --noEmit` + build; `docker compose config`
- **Next.js 15.3.9 → 15.5.29** (from `-h73xwl`): clears the critical `npm audit` advisory; wildcard
  `images.remotePatterns` removed (open image proxy, GHSA-9g9p-9gw9-jx7f; nothing uses `next/image` yet).
  `package-lock.json` re-synced; plain `npm ci` used to fail
- **Migration 003** (from `-8b57gy`): lat/lng range CHECKs on `shops`, NaN rejected
- Discarded as duplicates: the other map / home pages, smoke scripts and shop-pin queries
  (`-1xy7di`, `-6mkm6y` and the rest of `-4ft3fu`, `-8b57gy`, `-h73xwl`)
- Remaining `npm audit`: 7 moderate, 2 high (sharp/libvips, eslint tooling). None critical

### Decisions / deferred
- No CSP header yet; when one is added it must allow `img-src https://tile.openstreetmap.org`
- OSM's public tile server is fine for a demo but its usage policy disallows heavy production traffic — switch to
  a tile provider (or self-hosted tiles) before launch

---

## Iteration 4 — Coffee detail, shop pages, Docker demo ready

**Completed** (three slices, verified end to end with `docker compose up`)

### Slice 1 (frontend) — Coffee detail page `/coffees/[id]`
- Server component: image gallery (gradient + ☕ fallback), shop byline, facts grid (origin / variety / process / roast),
  flavor-note chips that link back to `/coffees?flavor=…`, description, variant table (grind, weight, NT$ price, stock / sold-out),
  "online checkout coming soon" notice (Stage 1 = no cart), "sold by" shop card
- Read-only `CommentList` (author display name + Taipei-local date); add-comment form waits for frontend auth
- `notFound()` + bilingual `not-found.tsx` → real HTTP 404 for bad / unknown / unpublished IDs (UUID checked client-side first)
- `react.cache` dedupes the fetch between `generateMetadata` and the page
- `CoffeeCard` is now a stretched link to the detail page (one tab stop, focus ring)

### Slice 2 (frontend) — Shops `/shops` and storefront `/shops/[slug]`
- Directory grid of `ShopCard`s (banner, logo, city, description) with pagination
- Storefront: banner + logo header, description, the shop's published coffees (reusing `CoffeeCard`), pagination, bilingual 404
- Header nav gains 店家 / Shops
- Shared components extracted: `Pagination` (base-path aware `pageHref`), `ErrorState`, `NotFoundState`
- ~40 new `t()` keys in both zh-TW and en (`coffee.*`, `grind.*`, `comments.*`, `shops.*`)

### Slice 3 (cross-cutting) — Docker demo readiness
- `docker-compose.yml`: every value overridable from `.env` with safe dev defaults; Postgres init via `scripts/initdb.sh`
  (applies `migrations/*.sql` in order, then `scripts/seed_dev.sql` unless `SEED_DEMO_DATA=false`); backend / frontend
  healthchecks; `depends_on: service_healthy` chain postgres+redis → backend → frontend → nginx; `restart: unless-stopped`
- `.env.example` listing every env var with safe defaults
- `backend/Dockerfile`: non-root user, `-trimpath`, healthcheck on `/health`; runtime stage needs no `apk` downloads
  (CA roots copied from the builder; `tz.Taipei` is a fixed zone so no tzdata)
- `frontend/Dockerfile`: fixed missing `public/` (build used to fail at `COPY /app/public`), `HOSTNAME=0.0.0.0`,
  non-root user, healthcheck, `NEXT_PUBLIC_GRAPHQL_URL` as a build arg; `.dockerignore` for both images
- Backend: `CORS_ORIGIN` is now a comma-separated list (`config.CORSOrigins()`, table-driven test); default allows
  `http://localhost` (nginx) and `http://localhost:3000` (`next dev`) — previously browser calls via nginx would be rejected
- Seed: 3 shops (台北 / 台中 / 台南, with lat/lng for the map), 6 coffees, 10 variants (one sold out), 1 comment; still idempotent
- **Security**: Next.js 15.3.1 → 15.3.9 (fixes critical RSC RCE CVE-2025-66478)
- `frontend/tsconfig.tsbuildinfo` untracked, `next-env.d.ts` git-ignored

### Verification
- `go build ./...`, `go vet ./...`, `go test ./... -count=1` pass; integration test passes against PostgreSQL 16
- `npm run build` passes (6 routes)
- `docker compose up --wait`: all 6 services healthy; via nginx on `http://localhost`: `/`, `/coffees`, `/coffees/<id>`,
  `/shops`, `/shops/<slug>`, `/health` → 200; unknown shop → 404; `/graphql` returns data with
  `Access-Control-Allow-Origin: http://localhost`; initdb logs show both migrations + seed applied
  (verified in the build sandbox with its proxy CA injected into a throwaway copy of the Dockerfiles — the committed
  Dockerfiles need no such step on a normal network)

### Decisions / deferred
- Not-found pages return HTTP 404 via `notFound()` rather than rendering inline
- `npm audit` still reports Next.js advisories whose fix is only in Next 16 (image optimizer, middleware, cache
  poisoning — mostly features we don't use yet). A Next 16 upgrade is its own task; `images.remotePatterns: "**"` should
  be tightened once uploads land (GHSA-9g9p-9gw9-jx7f)
- Home page (`/`) is still the English-only placeholder hero with a dead `/subscribe` link
- `/map` returns 404 — not built yet

---

## Iteration 3 — Data layer, resolvers, auth

**Completed**

### Database (`migrations/002_auth_and_constraints.sql`)
- `refresh_tokens` table — stores only the SHA-256 of each refresh token's JTI; supports rotation + revocation
- `shops.owner_id` UNIQUE (one shop per seller); slug format CHECKs on `shops` and `coffees`
- GIN index on `coffees.flavor_notes`, partial index for published-newest listing, `(coffee_id, created_at)` on comments
- `set_updated_at()` trigger on users / shops / coffees
- Verified: both migrations apply cleanly on PostgreSQL 16

### Store layer (`backend/internal/store/`)
- Hand-written pgx v5 data-access layer (chose this over sqlc to avoid a codegen toolchain dependency; all SQL lives in this package)
- Sentinel errors `ErrNotFound` / `ErrConflict` / `ErrInvalidReference`; `ConstraintError` + `ViolatedConstraint()` to tell conflicts apart
- `InTx` transaction helper; batch queries (`UsersByIDs`, `ShopsByIDs`, `VariantsByCoffeeIDs`, `CommentCountsByCoffeeIDs`) for dataloaders
- Coffee filter builder: origin / variety / process / roast / flavor note (case-insensitive) / price range (matches in-stock, available variants only)

### Auth (`backend/internal/auth/`)
- bcrypt password hashing (8–72 bytes), timing equalisation for unknown emails
- JWT: issuer + expiry required, HS256 pinned, separate access/refresh secrets, refresh tokens carry a random JTI
- Refresh-token **rotation**; reuse of a consumed token revokes every session for that user; `logout` revokes all sessions
- `config.Validate()` refuses to start in production with default / short / identical JWT secrets

### GraphQL (`backend/graph/`)
- Hand-written models (`graph/model/models.go`) bound via gqlgen `autobind`; relationships resolved by field resolvers
- Request-scoped dataloaders (`vikstrous/dataloadgen`) for Coffee.shop, Coffee.variants, Coffee.commentCount, Comment.user — no N+1
- Curated reference data (origins / varieties / processing methods) cached in memory (5-min TTL)
- **All resolvers implemented** — no `panic("not implemented")` left:
  - Auth: `register`, `login`, `refreshToken`, `logout`, `me`
  - Shops: `shop`, `shops` (city filter, paging), `shopsForMap`, `createShop` (promotes BUYER → SELLER), `updateShop` (URL + lat/lng validation)
  - Coffees: `coffee`, `coffees` (filter + paging), `popularCoffees` (by comment count), `createCoffee` (auto ASCII slug + random suffix, variants in one tx), `updateCoffee`, `publishCoffee` (requires ≥1 variant), `unpublishCoffee`
  - Comments: `addComment` (published coffees only, 1–500 chars), `deleteComment` (author or admin)
- Authorisation: drafts visible only to the owning seller / admins; shop & coffee mutations owner-only
- **Privacy**: `User.email` is now nullable and only returned to the user themself or admins (comment authors' emails never leak)
- Typed client errors via `extensions.code`: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `BAD_USER_INPUT`, `CONFLICT`; unknown errors are logged and masked as `INTERNAL_SERVER_ERROR`
- Input validation: email, slugs, text lengths (rune-counted for 中文), flavor notes (≤10, dedupe), variants (≤10, ranges, no duplicate grind+weight)

### Server (`backend/cmd/server`)
- Wires pgx pool → store → resolver; JSON `slog` logging; graceful shutdown on SIGINT/SIGTERM
- Query complexity limit (500), 1 MiB request cap, HTTP timeouts, introspection disabled in production
- `/health` now pings the database

### Tooling
- gqlgen is now a Go 1.24 `tool` dependency: run `go tool gqlgen generate` (old `tools.go` removed)

### Tests
- Unit: auth (token round-trip, kind separation, expiry, wrong secret, passwords), config validation, graph helpers (slugify, paging, validation)
- Integration (`graph/integration_test.go`, runs when `TEST_DATABASE_URL` is set): full register → login → refresh-rotation/reuse → shop → coffee → publish → filter → comment → delete → unpublish → logout flow over HTTP
- `go build ./...`, `go vet ./...`, `go test -race ./...` all pass against PostgreSQL 16

---

## Iteration 2 — Taiwan marketplace integration

**Completed**

### GraphQL schema rewrite (`backend/graph/schema.graphqls`)

Full Taiwan coffee marketplace schema:

| Type | Fields |
|------|--------|
| `User` | id, email, displayName, role (BUYER/SELLER/ADMIN), shop, createdAt |
| `Shop` | id, slug, name, description, logoUrl, bannerUrl, city, lat, lng, coffees |
| `ShopPin` | id, slug, name, city, lat, lng — lightweight type for the map page |
| `Coffee` | id, shop, name, slug, description, originCountry, variety, processingMethod, roastLevel, flavorNotes, imageUrls, variants, comments, commentCount, isPublished |
| `Variant` | id, grind, weightG, priceTwd (TWD scalar), stock, isAvailable |
| `OriginCountry` | id, nameEn, nameZh, region |
| `CoffeeVariety` | id, name, description |
| `ProcessingMethod` | id, nameEn, nameZh, description |
| `Comment` | id, user, body, createdAt — simple non-threaded (not Reddit-style) |

Queries: `me`, `shop`, `shops`, `shopsForMap`, `coffee`, `coffees`, `popularCoffees`,
`originCountries`, `coffeeVarieties`, `processingMethods`

Mutations: auth (register/login/refreshToken/logout), shop management, coffee listings
(create/update/publish/unpublish), comments (add/delete)

Enums: `UserRole`, `RoastLevel` (LIGHT/MEDIUM/MEDIUM_DARK/DARK),
`GrindOption` (WHOLE_BEAN/COARSE/MEDIUM/FINE/ESPRESSO)

Filters: `CoffeeFilter` — coffee-centric only (origin, variety, processing method, roast level,
flavor note, price range). **No location-based filter.**

Stage 2 mutations (cart, orders, ECPay) stubbed as a comment.

### Platform packages (`backend/internal/platform/`)

| Package | Purpose |
|---------|---------|
| `money` | `TWD int64` with `String()`, `Add()` (overflow-safe), `MarshalGQL` / `UnmarshalGQL` |
| `twfmt` | Taiwan validators: mobile (09xx), postal code (3/5/6-digit), CVS store ID, 統一編號 (tax ID mod-11) |
| `tz` | `Taipei = time.FixedZone("Asia/Taipei", 8*60*60)`, `ToTaipei()` helper |
| `config` | Unified `Config` struct loaded from env; defaults: PORT=4000, LOCALE=zh-TW, APP_ENV=development |

All packages have full unit test coverage — `go test ./...` passes (5 packages).

### ECPay payment stub (`backend/internal/payments/ecpay/`)

SHA256 `CheckMacValue` signing with .NET-compatible URL encoding. **Parked for Stage 3.**
Tests: round-trip and tamper-detection.

### Database migration (`migrations/001_initial.sql`)

Taiwan marketplace schema from scratch:

- Extensions: `pgcrypto` (UUID), `citext` (case-insensitive email)
- `users` — UUID PK, citext email unique, `user_role` enum
- `shops` — UUID PK, slug unique, lat/lng for map page
- `origin_countries` — 24 countries seeded (Africa / Americas / Asia-Pacific / Middle East)
- `coffee_varieties` — 23 varieties seeded (Geisha, Bourbon, SL28, SL34, Heirloom, Landrace, etc.)
- `processing_methods` — 12 methods seeded (Washed 水洗, Natural 日曬, Honey 蜜處理, Anaerobic 厭氧, etc.)
- `coffees` — UUID PK, `roast_level` enum, `flavor_notes TEXT[]`, `image_urls TEXT[]`
- `variants` — `price_twd INTEGER` (whole NT$), `grind_option` enum, stock
- `comments` — 1–500 char limit, non-threaded

Dropped: `producers` table, USD prices, Stripe references from previous scaffold.

### gqlgen codegen

- `gqlgen.yml` — `TWD` scalar mapped to `money.TWD`; `Time` scalar to `gqlgen/graphql.Time`
- `graph/generated/generated.go` and `graph/model/models_gen.go` regenerated from new schema
- `graph/schema.resolvers.go` — all resolvers stubbed (panic "not implemented") — implemented in Iteration 3

---

## Iteration 1 — Backend scaffold + GraphQL foundation

**Completed**

- Go 1.24 monorepo (`backend/`, `frontend/`, `migrations/`, `docker-compose.yml`)
- `cmd/server`: chi router, gqlgen GraphQL server, JWT auth middleware
- `cmd/worker`: River job queue skeleton (Stage 2)
- gqlgen v0.17.73 configured with custom `TWD` scalar
- JWT auth: HS256, 15-min access tokens, 7-day refresh tokens
- PostgreSQL (pgx v5), Redis, Docker Compose with healthchecks
- Nginx reverse proxy (frontend :3000, backend :4000)
- Next.js 15 App Router + React 19 + TypeScript strict + Tailwind CSS v4 frontend
- Home page with hero (stone-900 bg, amber accents) and feature grid

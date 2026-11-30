# Moni Cafe — Roadmap

Written 2026-11-10 after a full review of the code, the running site and the deployment files; brought up to
date 2026-11-30 (#596). It says **what to build next, in what order, and why**. The work itself lives in GitHub
Issues; this file only orders it. The current state is in [`PROJECT_BRIEF.md`](../PROJECT_BRIEF.md); the rules are in [`CLAUDE.md`](../CLAUDE.md).

Agents: pick work with the normal rules in `CLAUDE.md` (priority, then issue number). The order below matches the
priority labels, so you don't need this file to pick a slice. Read it when you need to know how the pieces fit, or
when you open follow-up slices. Update the tables when a milestone's issues close or a decision changes the plan.

## Where the project stands

**As of 2026-11-30 (after Session 84).** The 2026-11-10 review found a good local demo that couldn't go on the internet.
Since then M1 (security), M2 (UI / UX) and M3 (operations) are done except HTTPS hosting (#219); moderation, reports
and `/admin` (#224, #225) shipped; the Stage 2 groundwork (#237) and the cart (#21, #280, #291, #311) shipped too.
What is left is gated on the owner, not on code:

- **Hosting (#199)** → #219 (HTTPS, production compose, image publishing).
- **Email provider (#200)** → #223 (forgot password, email verification).
- **Legal basics (#201)** → #226 (terms, privacy, contact) and most of Stage 2.
- **Orders (#205)** and **commission (#12)** → every Stage 2 slice after the cart.

With nothing pickable, sessions audit the code and keep dependencies current; each confirmed finding becomes a slice.

## Milestones

Do them roughly in this order. M1 and M2 can run in parallel with M3; M4 needs the owner; M5 needs M1 + M4.

### M1 — Safe to expose (security) · label `stage-1` · **done**

| Order | Issue | What | Priority |
|---|---|---|---|
| 1 | #206 | Production refuses the secrets published in the repo; `APP_ENV` must be explicit | p1 |
| 2 | #207 | GraphQL cost limits: complexity × list size, depth, token limit, per-IP limit | p1 |
| 3 | #208 | Open redirect through `?next=` | p1 |
| 4 | #211 | Compose stops publishing Postgres / API / Next; `X-Forwarded-For` can't be spoofed | p1 |
| 5 | #213 | Seller-write limits, caps, login lockout, IPv6 keys, bcrypt cost | p2 |
| 6 | #214 | nginx: uploads folder sandboxed, request limits, timeouts | p2 |
| 7 | #215 | Auth cookie `Secure` from `SITE_URL`, Origin check, CSP reporting | p2 |
| 8 | #216 | CI: govulncheck, npm audit, Dependabot, SHA-pinned actions | p2 |
| 9 | #217 | Control characters in text, DB length checks, upload quota | p3 |

Checked and found sound (no issue needed): ownership checks on every mutation (no way for one seller to edit
another's shop, coffee, option, image or comment), parameterised SQL, JWT algorithm pinning, refresh rotation with
reuse detection, presigned uploads limited to three image types and the owner's key prefix, nonce'd CSP, httpOnly
refresh cookie, generic login errors.

### M2 — Clean and consistent (UI / UX) · label `stage-1` · **done** (follow-ups wait on #203 / #204 / #552)

| Order | Issue | What | Priority |
|---|---|---|---|
| 1 | #227 | Bug: flavour chips link to an unfiltered list | p1 |
| 2 | #228 | Bug: a network hiccup wipes the seller's form; unsaved-changes protection | p1 |
| 3 | #229 | Design system 1: tokens everywhere, one grey scale, flat cards, one page width | p2 |
| 4 | #230 | Design system 2: one Button / Input / Card / heading scale | p2 |
| 5 | #231 | Accessibility: contrast, tap targets, language tags | p2 |
| 6 | #232 | Forms: errors by the field, focus, one confirm pattern | p2 |
| 7 | #233 | Coffee page: price and sold-out under the name | p2 |
| 8 | #234 | Speed 1: unused fonts, scroll, no refresh call for signed-out visitors | p2 |
| 9 | #212 → #235 | Shrink photos at upload, then right-sized images + catalogue caching | p2 / p3 |
| 10 | #236 | Small UX fixes (map, error page, pagination, search) | p3 |

Do #229 before #230, and both before any visual proposal from #203, so later changes are one-file edits.
**Waiting on the owner (#203):** simpler coffee cards, two cards per row on phones, removing the "why Moni Cafe"
block, a new shop header, a real footer. Open one slice per approved proposal.
**Waiting on the owner (#204):** `/en/…` URLs and optional English fields for seller text.

### M3 — Can run in production (operations) · label `stage-1` · **done except #219** (waits on #199)

| Order | Issue | What | Needs |
|---|---|---|---|
| 1 | #209 | Migrations tracked and applied on every start | — |
| 2 | #210 | One frontend image for any host (no baked-in localhost) | — |
| 3 | #220 | Nightly backups + a restore drill in CI | — |
| 4 | #222 | Redis / Meilisearch only when used | — |
| 5 | #221 | Metrics, readiness check, error reporting hook, clean shutdown | — |
| 6 | #219 | HTTPS, `docker-compose.prod.yml`, image publishing, `docs/DEPLOY.md` | **#199** |

How the hard parts are meant to be set up (details in each issue):
- **Hosting (default in #199):** one small VPS running the same compose file CI tests, Caddy or nginx + Let's
  Encrypt in front, images in an external S3 service (Cloudflare R2 or similar), Postgres in a container with an
  encrypted nightly dump to a second bucket. Move Postgres to a managed service when orders make a day of data
  loss unacceptable.
- **Migrations:** plain SQL files stay; a version table records what ran; a one-shot compose service applies new
  files before the API starts. Never edit a merged migration.
- **Secrets:** only in the server's `.env` (never in the repo); production refuses to start with any value that
  appears in `.env.example`.
- **Scaling out later:** rate limits and the two background sweeps are per process. Before running a second API
  instance, move limits to Redis and guard sweeps with a Postgres advisory lock (#221 does the lock).

### M4 — Trustworthy accounts and content · label `stage-1` · #224, #225 **done**; #223, #226 wait on the owner

| Issue | What | Needs |
|---|---|---|
| #223 | Forgot-password + email verification | **#200** (email provider) |
| #224 | Suspend users / shops, admin unpublish, audit log, token versioning, admin CLI | #202 has safe defaults |
| #225 | Report a comment / shop, `/admin` screen, no contact details in text | #224 |
| #226 | Terms, privacy, about, contact pages; consent at registration | **#201** items 6–7 |

### M5 — Stage 2: buying · label `stage-2` · groundwork and cart **done**; orders wait on #205

The owner opened Stage 2 on #197 while the blocked stage-1 slices wait. M1, #209 and #220 are done, so the
recommended precondition (no payments without the security fixes and backups) holds.

| Order | Issue / slice to open | What | Needs |
|---|---|---|---|
| 1 | #237 | **Done.** Groundwork: atomic stock, soft deletes, strict money parsing, ECPay test vector, worker | #197 |
| 2 | #21 | **Done.** Cart tables and resolvers (Postgres, per #9) | #237 |
| 3 | #280, #291, #311 | **Done.** Cart UI: /cart, add to cart on the coffee page, header count, quantity limits | #21 |
| 4 | open after #205 + #201 | Orders: one order per shop per checkout, item snapshots, status machine | **#205, #201** |
| 5 | open after #12 + #201 | ECPay payment: create trade, server callback route (form-encoded, not GraphQL), idempotent on the trade number, amount check | **#12, #201** |
| 6 | open after #205 | ECPay logistics: 超商取貨 + 宅配, label printing from the dashboard | **#205** |
| 7 | open after #201 | 電子發票 | **#201** |
| 8 | open later | Seller order screen, buyer order history, order emails (needs #223's mail sender) | — |
| 9 | open after #12 | Commission ledger and payout report | **#12** |

Design rules for Stage 2, so each slice doesn't rediscover them:
- **Money:** integer NT$ everywhere; an order line stores its own copy of name, grind, weight and unit price.
  Totals are recomputed on the server and compared with ECPay's amount in the callback.
- **Stock:** decrement with `UPDATE … SET stock = stock - n WHERE stock >= n` inside the order transaction; never
  read-then-write.
- **Payments:** the callback handler verifies `CheckMacValue` in constant time, logs the raw payload, and is safe
  to receive twice. An order is paid only by the callback, never by the browser's return URL.
- **Deletes:** nothing an order points at is hard-deleted; account deletion for a buyer with orders anonymises.
- **Jobs:** emails, payment-timeout expiry and stock-hold release run in the River worker, not in request handlers.
- **Testing:** every payment path has an integration test against ECPay's documented sandbox values; no test
  talks to the real ECPay.

### M6 — Stage 3: growth · label `stage-3`

Unchanged from the brief: Meilisearch search (replace the `ILIKE` keyword search behind the same
`CoffeeFilter.search` field; add `pg_trgm` first if search gets slow before then), seller analytics, curated
collections, email notifications for followed shops.

## Decisions waiting for the owner

| Issue | Decision | Blocks | Default safe? |
|---|---|---|---|
| #199 | Hosting and domain | #219 | **no** |
| #200 | Email provider; who must verify | #223 | **no** |
| #201 | Company, money flow, invoices, returns, food rules, legal texts, contact | #226, most of M5 | **no** |
| #202 | Who may open a shop; reports; who is admin | shape of #224 / #225 | yes |
| #203 | UI proposals 1, 2, 4, 8, 9 | follow-up UI slices | yes (3, 5, 6, 7 proceed) |
| #204 | `/en` URLs; bilingual seller text | follow-up slices | yes (no change) |
| #205 | Multi-shop checkout, shipping, stock holds, guest checkout | M5 | **no** |
| #12 | Commission and payouts | M5 payments | **no** |
| #306 | Which ideas from the roaster UI/UX review, if any (#298's analysis) | UI slices from the review | yes (build none) |
| #292 | Small Stage 2 rules: exact stock shown to everyone | cart / product stock display | **no** (other items built on defaults) |
| #307 | Blends / several varieties per listing | blend listings | yes (one origin, "Mixed") |
| #552 | Unslop polish A–H | UI polish slices | yes (E only, built) |
| #93 | Seller closes shop / deletes account | self-service closing | yes (manual) |

### The roaster UI/UX review needs discussion first (owner, 2026-11-14)

The owner's review of nine roaster sites (`ui-ux-review.md`, branch `platform-feature-sumry`, analysed in #298, asked in #306) is
**input for a discussion, not a feature list**. Adding every idea in it would make Moni busier, which is the opposite
of the goal: Moni should stay clean like POMA / La Cabra / SEY, and several ideas also conflict with past decisions:
- cup meters (September) and "Flavour Mood" navigation bring back cross-shop taste comparison, removed in #166 / #189;
- conversion features (Monogram's banners and testimonials) don't fit the white + black look;
- per-coffee prices paid to farmers and green cost (Coffee Collective, Onyx) wait for Stage 2 decisions (#201 / #205).

Rules for sessions: never build an idea from the review directly. #298 wrote a short analysis and opened **one
`question` issue (#306)**. Only the ideas the owner explicitly picks there become slices, and an unanswered pick counts as
"no" (the default is not to build). Pick a few at a time, try them, and keep the rest for later.

## Things nobody has considered yet

Not issues yet, because each needs a decision or is premature. Open a `question` or `slice` when it becomes real.

- **Seller onboarding beyond the form:** how a roaster hears about the site, a "how selling works" page, the
  seller agreement, and proof they are a real business (ties to #201 item 5 and #202).
- **Blends as first-class coffees** (#176 point 2): the required single origin / variety / producer doesn't fit a
  blend. Still waiting for an owner ask.
- **Roast date and freshness:** specialty buyers care about the roast date; nothing stores it. Probably a
  per-option or per-batch field once orders exist (#205 item 6).
- **Subscriptions** (a bag every two or four weeks) are common for roasters. Not in any stage.
- **Reviews vs comments:** comments are open to anyone; after Stage 2, "verified buyer" marks or ratings may be
  wanted. Decide before building the order history screen.
- **Notifications:** no email or in-app notice when a seller replies to a comment or a followed shop lists a
  coffee (Stage 3 mentions email only).
- **Analytics and consent:** no page analytics today. Adding any tracker needs a consent decision and a CSP
  change; a cookieless, self-hosted tool avoids both.
- **Data requests:** buyers can delete their account and download their data (#270); sellers can't close a
  shop themselves (#93, default: manual).
- **Abuse at scale:** CAPTCHA or proof-of-work on registration isn't planned; the rate limits in #213 are the
  only brake. Revisit if spam accounts appear.
- **Image moderation:** uploaded photos are never reviewed. Reports (#225) cover it reactively.
- **Search quality in Chinese:** keyword search is substring matching plus a curated synonym table (zh-TW ↔ English,
  simplified → traditional, #269); words outside the table only match as written. Meilisearch (Stage 3) can do better.
- **Disaster basics:** who holds the domain, the server login, the ECPay account and the backup key, and what
  happens if that person is unavailable. Write it down once #199 is answered.
- **Reference shops (#169–#174, #299–#303):** done; nine roasters' lists load in dev and the gap report runs in CI.

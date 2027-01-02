// Moderation helpers (lib/moderation.ts, #225). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { API_ERROR_CODES } from "../lib/errors.ts";
import { t } from "../lib/i18n/dict.ts";
import {
  AUDIT_ACTIONS,
  CONTACT_INFO_CODE,
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  adminError,
  adminErrorKey,
  isStaleRefusal,
  appendRows,
  auditActionKey,
  auditReasonMessage,
  auditTargetKey,
  canReport,
  reportView,
  canSubmitReport,
  reportNoteTooLong,
  reportFailureShown,
  isAdminViewer,
  isContactInfoError,
  mergeAdminPage,
  nextReloadVersion,
  adminListKey,
  moderationReasonProblem,
  reportErrorKey,
  coffeePreviewHref,
  reportTargetHref,
  shopPageHref,
  withUpdatedRow,
  withoutRow,
  withoutTarget,
} from "../lib/moderation.ts";

const root = new URL("..", import.meta.url).pathname;

test("mergeAdminPage: appends a current load-more page, drops one from an older search", () => {
  const cur = { state: "ready", total: 2, nodes: [{ id: "a" }, { id: "b" }] };
  const page = { total: 9, nodes: [{ id: "b" }, { id: "c" }] };
  assert.deepEqual(mergeAdminPage(cur, page, 3, 3), { state: "ready", total: 9, nodes: [{ id: "a" }, { id: "b" }, { id: "c" }] });
  assert.equal(mergeAdminPage(cur, page, 2, 3), cur, "stale generation leaves the list alone");
  const loading = { state: "loading" };
  assert.equal(mergeAdminPage(loading, page, 3, 3), loading);
  const error = { state: "error" };
  assert.equal(mergeAdminPage(error, page, 3, 3), error);
});

test("the contact-info code is one the backend sends", () => {
  assert.ok(API_ERROR_CODES.includes(CONTACT_INFO_CODE));
  assert.equal(isContactInfoError("CONTACT_INFO_NOT_ALLOWED"), true);
  for (const c of ["BAD_USER_INPUT", "RATE_LIMITED", "", undefined]) assert.equal(isContactInfoError(c), false, String(c));
});

test("report reasons and audit actions match the GraphQL schema's enums", () => {
  let schema;
  try {
    schema = readFileSync(new URL("../../backend/graph/schema.graphqls", import.meta.url), "utf8");
  } catch {
    return; // frontend-only checkout
  }
  const enumValues = (name) =>
    schema
      .match(new RegExp(`enum ${name} \\{([^}]*)\\}`))[1]
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
  assert.deepEqual([...REPORT_REASONS], enumValues("ReportReason"));
  assert.deepEqual([...AUDIT_ACTIONS], enumValues("AuditAction"));
});

test("canSubmitReport needs a known reason and a note within the limit", () => {
  const cases = [
    ["no reason", null, "", false],
    ["unknown reason", "BORING", "", false],
    ["reason, no note", "SPAM", "", true],
    ["reason and note", "OTHER", "賣家留了 LINE", true],
    ["note at the limit", "OTHER", "字".repeat(REPORT_NOTE_MAX), true],
    ["note over the limit", "OTHER", "字".repeat(REPORT_NOTE_MAX + 1), false],
    ["surrounding spaces don't count", "OTHER", `  ${"a".repeat(REPORT_NOTE_MAX)}  `, true],
  ];
  for (const [name, reason, note, want] of cases) assert.equal(canSubmitReport(reason, note), want, name);
});

test("reportNoteTooLong counts the composed note, as the API does (#1083)", () => {
  const cases = [
    ["at the limit", "字".repeat(REPORT_NOTE_MAX), false],
    ["over the limit", "字".repeat(REPORT_NOTE_MAX + 1), true],
    ["decomposed: 2 code points each, 1 once composed", "e\u0301".repeat(REPORT_NOTE_MAX), false],
    ["decomposed, one over", "e\u0301".repeat(REPORT_NOTE_MAX + 1), true],
    ["surrounding spaces don't count", `\n ${"a".repeat(REPORT_NOTE_MAX)} `, false],
  ];
  for (const [name, note, want] of cases) assert.equal(reportNoteTooLong(note), want, name);
});

test("reportErrorKey", () => {
  const cases = [
    ["UNAUTHENTICATED", "report.error.signIn"],
    ["NOT_FOUND", "report.error.gone"],
    ["BAD_USER_INPUT", "report.error.generic"],
    ["UNAVAILABLE", "report.error.generic"],
  ];
  for (const [code, want] of cases) assert.equal(reportErrorKey(code), want, code);
});

test("canReport: signed in, and not your own comment or shop", () => {
  const me = { id: "u1", shopId: "s1" };
  const cases = [
    ["signed out", null, { authorId: "u2" }, false],
    ["someone else's comment", me, { authorId: "u2" }, true],
    ["own comment", me, { authorId: "u1" }, false],
    ["someone else's shop", me, { shopId: "s2" }, true],
    ["own shop", me, { shopId: "s1" }, false],
    ["a buyer without a shop", { id: "u3", shopId: null }, { shopId: "s1" }, true],
  ];
  for (const [name, viewer, target, want] of cases) assert.equal(canReport(viewer, target), want, name);
});

test("isAdminViewer", () => {
  assert.equal(isAdminViewer({ role: "ADMIN" }), true);
  assert.equal(isAdminViewer({ role: "SELLER" }), false);
  assert.equal(isAdminViewer(null), false);
  assert.equal(isAdminViewer(undefined), false);
});

test("moderationReasonProblem", () => {
  const cases = [
    ["blank, required", "   ", true, "required"],
    ["blank, optional", "", false, null],
    ["fine", "spam", true, null],
    ["at the limit", "字".repeat(500), true, null],
    ["too long", "字".repeat(501), true, "tooLong"],
    ["too long, optional", "a".repeat(501), false, "tooLong"],
  ];
  for (const [name, reason, required, want] of cases) assert.equal(moderationReasonProblem(reason, required), want, name);
});

test("adminErrorKey", () => {
  const cases = [
    ["FORBIDDEN", "admin.error.forbidden"],
    ["UNAUTHENTICATED", "admin.error.forbidden"],
    ["BAD_USER_INPUT", "admin.error.state"],
    ["NOT_FOUND", "admin.error.gone"],
    ["INTERNAL_SERVER_ERROR", "admin.error.generic"],
  ];
  for (const [code, want] of cases) assert.equal(adminErrorKey(code), want, code);
  // Suspending an account that is an admin is about the target, not the viewer (#804).
  assert.equal(adminErrorKey("FORBIDDEN", "role"), "admin.error.targetAdmin");
});

test("reportTargetHref links to the public page, the preview for a hidden coffee, or nowhere (#1070)", () => {
  const none = { comment: null, shop: null, coffee: null };
  const cases = [
    ["comment", { ...none, targetType: "COMMENT", comment: { coffee: { id: "c1", isPublished: true, shop: { suspended: false } } } }, "/coffees/c1"],
    ["comment on an unpublished coffee", { ...none, targetType: "COMMENT", comment: { coffee: { id: "c1", isPublished: false, shop: { suspended: false } } } }, "/dashboard/coffees/c1/preview"],
    ["comment in a suspended shop", { ...none, targetType: "COMMENT", comment: { coffee: { id: "c1", isPublished: true, shop: { suspended: true } } } }, "/dashboard/coffees/c1/preview"],
    ["comment on a coffee nobody may see", { ...none, targetType: "COMMENT", comment: { coffee: null } }, null],
    ["deleted comment", { ...none, targetType: "COMMENT" }, null],
    ["coffee", { ...none, targetType: "COFFEE", coffee: { id: "c 2", isPublished: true, shop: { suspended: false } } }, "/coffees/c%202"],
    ["unpublished coffee", { ...none, targetType: "COFFEE", coffee: { id: "c3", isPublished: false, shop: { suspended: false } } }, "/dashboard/coffees/c3/preview"],
    ["coffee in a suspended shop", { ...none, targetType: "COFFEE", coffee: { id: "c4", isPublished: true, shop: { suspended: true } } }, "/dashboard/coffees/c4/preview"],
    ["shop", { ...none, targetType: "SHOP", shop: { slug: "mountain-roast", suspended: false } }, "/shops/mountain-roast"],
    ["suspended shop", { ...none, targetType: "SHOP", shop: { slug: "mountain-roast", suspended: true } }, null],
    ["deleted shop", { ...none, targetType: "SHOP" }, null],
  ];
  for (const [name, r, want] of cases) assert.equal(reportTargetHref(r), want, name);
});

test("shopPageHref links a live shop only; coffeePreviewHref encodes the id (#1071)", () => {
  assert.equal(shopPageHref({ slug: "mountain-roast", suspended: false }), "/shops/mountain-roast");
  assert.equal(shopPageHref({ slug: "mountain-roast", suspended: true }), null);
  assert.equal(shopPageHref({ slug: "a b", suspended: false }), "/shops/a%20b");
  assert.equal(coffeePreviewHref("c 1"), "/dashboard/coffees/c%201/preview");
});

test("withoutTarget drops every open report on the resolved target", () => {
  const rows = [
    { id: "r1", targetType: "COMMENT", targetId: "x" },
    { id: "r2", targetType: "SHOP", targetId: "x" },
    { id: "r3", targetType: "COMMENT", targetId: "x" },
    { id: "r4", targetType: "COMMENT", targetId: "y" },
  ];
  const got = withoutTarget({ total: 10, nodes: rows }, { targetType: "COMMENT", targetId: "x" });
  assert.deepEqual(got.nodes.map((r) => r.id), ["r2", "r4"]);
  assert.equal(got.total, 8);
  assert.equal(withoutTarget({ total: 0, nodes: rows }, rows[0]).total, 0, "never below zero");
  // #336: the API also closed reports on pages not loaded yet.
  const cases = [
    ["closedCount includes unloaded reports", 4, 6],
    ["closedCount null: rows shown", null, 8],
    ["closedCount undefined: rows shown", undefined, 8],
    ["closedCount below rows shown (stale list): rows shown", 1, 8],
  ];
  for (const [name, closed, want] of cases) {
    assert.equal(withoutTarget({ total: 10, nodes: rows }, { targetType: "COMMENT", targetId: "x" }, closed).total, want, name);
  }
  assert.equal(withoutTarget({ total: 3, nodes: rows }, rows[0], 9).total, 0, "never below zero with closedCount");
});

test("appendRows skips ids already shown; withUpdatedRow replaces one row", () => {
  assert.deepEqual(appendRows([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]).map((r) => r.id), ["a", "b", "c"]);
  const page = { total: 2, nodes: [{ id: "a", suspended: false }, { id: "b", suspended: false }] };
  assert.deepEqual(withUpdatedRow(page, { id: "b", suspended: true }), {
    total: 2,
    nodes: [{ id: "a", suspended: false }, { id: "b", suspended: true }],
  });
});

test("audit and target labels exist in both languages; unknown values have none", () => {
  for (const a of AUDIT_ACTIONS) {
    const key = auditActionKey(a);
    for (const locale of ["zh-TW", "en"]) assert.notEqual(t(locale, key), key, `${locale} ${key}`);
  }
  assert.equal(auditActionKey("SOMETHING_NEW"), null);
  for (const type of ["USER", "SHOP", "COFFEE", "COMMENT"]) assert.equal(auditTargetKey(type), `admin.target.${type}`);
  assert.equal(auditTargetKey("ORDER"), null);
  for (const r of REPORT_REASONS) {
    for (const locale of ["zh-TW", "en"]) assert.notEqual(t(locale, `report.reason.${r}`), `report.reason.${r}`);
  }
});

test("the comment form and both description fields show the contact hint", () => {
  for (const f of [
    "components/coffees/CommentForm.tsx",
    "components/coffees/CommentBody.tsx",
    "components/dashboard/CreateShopForm.tsx",
    "components/dashboard/ShopProfileForm.tsx",
    "components/dashboard/NewCoffeeForm.tsx",
    "components/dashboard/CoffeeDetailsForm.tsx",
  ]) {
    const src = readFileSync(root + f, "utf8");
    assert.match(src, /hint=\{t\(locale, "contact\.hint"\)\}/, `${f} shows the hint`);
    assert.match(src, /isContactInfoError\(/, `${f} shows the contact error`);
  }
});

test("the report action is on comments, shop pages and published coffee pages", () => {
  assert.match(readFileSync(root + "components/coffees/CommentItem.tsx", "utf8"), /<ReportButton targetType="COMMENT"/);
  assert.match(readFileSync(root + "app/shops/[slug]/page.tsx", "utf8"), /<ReportButton targetType="SHOP"/);
  assert.match(readFileSync(root + "components/coffees/CoffeeDetailView.tsx", "utf8"), /isPublished && \([\s\S]*<ReportButton targetType="COFFEE"/);
});

test("/admin is noindex and disallowed for crawlers", () => {
  assert.match(readFileSync(root + "app/admin/page.tsx", "utf8"), /robots: \{ index: false/);
  assert.match(readFileSync(root + "app/robots.ts", "utf8"), /"\/admin"/);
});

test("nextReloadVersion: each moderation action yields a new version so the audit log reloads (#370)", () => {
  assert.equal(nextReloadVersion(0), 1);
  assert.notEqual(nextReloadVersion(4), 4);
  const src = readFileSync(new URL("../components/admin/AdminScreen.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/onModerated\(\);/g)?.length, 4, "reports, users, shops and taken-down coffees each report a successful action");
});

test("adminListKey: a re-submitted search or any moderation action reloads users / shops (#450)", () => {
  const cases = [
    { a: [0, 0], b: [1, 0], same: false, why: "search re-submitted" },
    { a: [0, 0], b: [0, 1], same: false, why: "moderation action elsewhere" },
    { a: [1, 0], b: [0, 1], same: false, why: "no collision between the two counters" },
    { a: [2, 3], b: [2, 3], same: true, why: "nothing changed" },
  ];
  for (const c of cases) {
    assert.equal(adminListKey(...c.a) === adminListKey(...c.b), c.same, c.why);
  }
  const src = readFileSync(new URL("../components/admin/AdminScreen.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/version=\{auditVersion\}/g)?.length, 5, "reports, users, shops, taken-down coffees and the audit log reload after an action");
});

test("withoutRow drops a restored coffee and counts it only if shown (#497)", () => {
  const page = { total: 25, nodes: [{ id: "a" }, { id: "b" }] };
  assert.deepEqual(withoutRow(page, "a"), { total: 24, nodes: [{ id: "b" }] });
  assert.deepEqual(withoutRow(page, "z"), page); // not on this page: nothing changes
  assert.deepEqual(withoutRow({ total: 0, nodes: [{ id: "a" }] }, "a"), { total: 0, nodes: [] });
});

test("reportErrorKey / adminErrorKey: text refused for invisible characters says so (#501)", () => {
  assert.equal(reportErrorKey("BAD_USER_INPUT", "note", "spam​ here"), "form.error.badChars");
  assert.equal(reportErrorKey("BAD_USER_INPUT", "note", "line one\r\nline two"), "report.error.generic");
  assert.equal(reportErrorKey("BAD_USER_INPUT", "reason", "x​"), "report.error.generic");
  assert.equal(reportErrorKey("NOT_FOUND", "note", "x​"), "report.error.gone");
  assert.equal(adminErrorKey("BAD_USER_INPUT", "reason", "spam‮"), "form.error.badChars");
  assert.equal(adminErrorKey("BAD_USER_INPUT", "reason", "spam"), "admin.error.state");
  assert.equal(adminErrorKey("BAD_USER_INPUT", "resolution", "spam​"), "admin.error.state");
});

test("adminError keeps the wait when the admin acted too often (#533)", () => {
  assert.deepEqual(adminError("RATE_LIMITED", undefined, "spam", 45), { key: "error.rateLimitedSec.other", vars: { n: 45 } });
  assert.deepEqual(adminError("RATE_LIMITED"), { key: "error.rateLimitedMin.one", vars: { n: 1 } });
  assert.deepEqual(adminError("NOT_FOUND"), { key: "admin.error.gone" });
  assert.deepEqual(adminError("BAD_USER_INPUT", "reason", "a\u200bb"), { key: "form.error.badChars" });
});

test("isStaleRefusal is true when another admin changed the row first (#636)", () => {
  const cases = [
    ["NOT_FOUND", undefined, true],
    ["BAD_USER_INPUT", undefined, true],
    ["BAD_USER_INPUT", "id", true],
    ["BAD_USER_INPUT", "reason", false],
    ["FORBIDDEN", undefined, false],
    ["FORBIDDEN", "role", true], // the account became an admin (#804)
    ["RATE_LIMITED", undefined, false],
    ["INTERNAL", undefined, false],
  ];
  for (const [code, field, want] of cases) assert.equal(isStaleRefusal(code, field), want, `${code} ${field}`);
});

test("SuspendRow sends the action its prompt was opened for, not the reloaded row's state (#652)", () => {
  const src = readFileSync(new URL("../components/admin/AdminScreen.tsx", import.meta.url), "utf8");
  // After a stale refusal the lists reload under the open prompt; reading `u.suspended` / `s.suspended` at Confirm
  // time would flip a retried suspend into an unsuspend (and the reverse).
  assert.doesNotMatch(src, /const r = [us]\.suspended\b/);
  assert.equal(src.match(/onConfirm=\{async \(reason, suspend\) =>/g)?.length, 2, "users and shops take the captured action");
  assert.match(src, /onClick=\{\(\) => \(setSuspend\(!suspended\), onAct\(\)\)\}/);
  assert.match(src, /return onConfirm\(reason, suspend\);/);
});

test("ReasonPrompt announces its errors: focus stays on Confirm, so describedby alone is silent (#653)", () => {
  const prompt = readFileSync(new URL("../components/admin/ReasonPrompt.tsx", import.meta.url), "utf8");
  assert.match(prompt, /\n\s*alertError\b/);
  const field = readFileSync(new URL("../components/ui/Field.tsx", import.meta.url), "utf8");
  assert.match(field, /role=\{alertError \? "alert" : undefined\}/);
});

test("admin user / shop search is cut like the public search, so the API never refuses it (#656)", async () => {
  const { parseSearchParam } = await import("../lib/coffeeQuery.ts");
  const src = readFileSync(new URL("../components/admin/AdminScreen.tsx", import.meta.url), "utf8");
  assert.match(src, /onSearch\(parseSearchParam\(q\) \?\? ""\)/);
  assert.doesNotMatch(src, /maxLength=\{100\}/);
  // The API refuses > 8 words and > 100 characters after NFKC (graph/helpers.go searchTerms).
  assert.equal(parseSearchParam("a b c d e f g h i"), "a b c d e f g h");
  assert.ok([..."㍻".repeat(60).normalize("NFKC")].length > 100);
  assert.ok([...parseSearchParam("㍻".repeat(60))].length <= 100);
  assert.equal(parseSearchParam("   ") ?? "", "");
});

test("reportFailureShown: a failure shows only in the opening it was sent from (#956)", () => {
  const cases = [
    { sentIn: 0, now: 0, want: true, why: "still open" },
    { sentIn: 0, now: 1, want: false, why: "closed before the answer" },
    { sentIn: 2, now: 3, want: false, why: "closed and reopened while pending" },
    { sentIn: 3, now: 3, want: true, why: "sent from the reopened drawer" },
  ];
  for (const c of cases) assert.equal(reportFailureShown(c.sentIn, c.now), c.want, c.why);
});

test("ReportButton: a late failure is dropped once the drawer closed (#956)", () => {
  const src = readFileSync(new URL("../components/ReportButton.tsx", import.meta.url), "utf8");
  assert.match(src, /const close = \(\) => \{\s*opening\.current \+= 1;/);
  assert.match(src, /const sentIn = opening\.current;/);
  assert.match(src, /if \(!reportFailureShown\(sentIn, opening\.current\)\) return;/);
});

test("reportView: an open drawer stays when the session ends (#1033)", () => {
  const me = { id: "u1", shopId: "s1" };
  const cases = [
    ["signed in", me, { authorId: "u2" }, false, "action"],
    ["signed in, drawer open", me, { authorId: "u2" }, true, "action"],
    ["own comment", me, { authorId: "u1" }, true, "hidden"],
    ["own shop", me, { shopId: "s1" }, false, "hidden"],
    ["signed out", null, { authorId: "u2" }, false, "hidden"],
    ["signed out while open", null, { authorId: "u2" }, true, "signIn"],
  ];
  for (const [name, viewer, target, open, want] of cases) assert.equal(reportView(viewer, target, open), want, name);
});

test("note and reason limits count the NFC-composed text (#1050)", () => {
  const text = "e\u0301".repeat(500);
  assert.equal(canSubmitReport("OTHER", text), true);
  assert.equal(moderationReasonProblem(text), null);
});

test("auditReasonMessage translates the reasons the server writes (#1101)", () => {
  const text = (locale, action, reason) => {
    const m = auditReasonMessage(action, reason);
    return m ? t(locale, m.key, m.vars) : reason;
  };
  assert.equal(text("en", "ADMIN_EDIT", "updateCoffee"), "Edited a coffee");
  assert.equal(text("zh-TW", "ADMIN_EDIT", "updateCoffee"), "編輯咖啡");
  assert.equal(text("en", "SUSPEND_SHOP", "owner suspended: spam {x} $&"), "Owner suspended: spam {x} $&");
  assert.equal(text("zh-TW", "SUSPEND_SHOP", "owner suspended: 詐騙\n第二行"), "店主遭停權：詐騙\n第二行");
  for (const [action, reason] of [
    ["ADMIN_EDIT", "somethingNew"],
    ["ADMIN_EDIT", ""],
    ["SUSPEND_SHOP", "spam"],
    ["SUSPEND_USER", "owner suspended: x"],
    ["DELETE_COMMENT", "updateCoffee"],
  ])
    assert.equal(auditReasonMessage(action, reason), null, `${action}/${reason}`);
});

test("every mutation that records an admin edit has a label in both languages (#1101)", () => {
  const read = (f) => readFileSync(new URL(`../../backend/${f}`, import.meta.url), "utf8");
  const names = read("graph/schema.resolvers.go")
    .split(/^func /m)
    .filter((fn) => fn.includes("r.shopWrite("))
    .map((fn) => fn.match(/^\(r \*mutationResolver\) (\w)(\w*)/))
    .map(([, first, rest]) => first.toLowerCase() + rest);
  assert.ok(names.length >= 12, names.join());
  for (const name of names) {
    const m = auditReasonMessage("ADMIN_EDIT", name);
    assert.ok(m, name);
    for (const locale of ["zh-TW", "en"]) assert.notEqual(t(locale, m.key), m.key, `${locale}/${name}`);
  }
  assert.ok(read("internal/store/moderation.go").includes('"owner suspended: "+reason'), "the prefix the helper strips");
});

// Per-field form errors (lib/formErrors.ts, #232). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  afterEdit,
  fieldDomId,
  firstInvalid,
  formFieldFor,
  hasErrors,
  noErrors,
  placeError,
  scrollBehavior,
  summaryRole,
} from "../lib/formErrors.ts";

const FIELDS = ["name", "price", "stock"];
const ALIASES = { priceTwd: "price" };

test("formFieldFor: own names, dotted paths, aliases, unknown", () => {
  const cases = [
    [undefined, undefined],
    ["", undefined],
    ["name", "name"],
    ["input.name", "name"],
    ["priceTwd", "price"],
    ["input.priceTwd", "price"],
    ["stock", "stock"],
    ["slug", undefined],
    ["input.slug", undefined],
  ];
  for (const [api, want] of cases) assert.equal(formFieldFor(api, FIELDS, ALIASES), want, String(api));
});

test("placeError: under the field when the form has it, else in the summary", () => {
  const m = { key: "cf.error.price" };
  assert.deepEqual(placeError("priceTwd", m, FIELDS, ALIASES), { fields: { price: m } });
  assert.deepEqual(placeError("name", m, FIELDS), { fields: { name: m } });
  assert.deepEqual(placeError(undefined, m, FIELDS), { fields: {}, form: m });
  assert.deepEqual(placeError("unknown", m, FIELDS), { fields: {}, form: m });
});

test("firstInvalid follows the form's order, not the errors' insertion order", () => {
  const m = { key: "x" };
  assert.equal(firstInvalid(FIELDS, { fields: { stock: m, name: m } }), "name");
  assert.equal(firstInvalid(FIELDS, { fields: { stock: m } }), "stock");
  assert.equal(firstInvalid(FIELDS, { fields: {}, form: m }), undefined);
  assert.equal(firstInvalid(FIELDS, { fields: { name: undefined, price: m } }), "price");
});

test("hasErrors / noErrors", () => {
  assert.equal(hasErrors(noErrors()), false);
  assert.equal(hasErrors({ fields: { name: undefined } }), false);
  assert.equal(hasErrors({ fields: { name: { key: "x" } } }), true);
  assert.equal(hasErrors({ fields: {}, form: { key: "x" } }), true);
});

test("fieldDomId and scrollBehavior", () => {
  assert.equal(fieldDomId("auth-login", "email"), "auth-login-email");
  assert.equal(scrollBehavior(true), "auto");
  assert.equal(scrollBehavior(false), "smooth");
});

test("summaryRole: announced once, by focus or by role (#711)", () => {
  // Only the form has a problem: the summary takes focus, so it is not also a live alert.
  assert.equal(summaryRole(undefined), undefined);
  // A field takes focus: the summary is announced as an alert.
  assert.equal(summaryRole("login-email"), "alert");
});

test("afterEdit drops the edited field's error and the form message only", () => {
  const m = { key: "auth.error.email" };
  const cases = [
    [{ fields: { email: m, password: m } }, "email", { fields: { email: undefined, password: m } }],
    [{ fields: {}, form: m }, "email", { fields: { email: undefined } }],
    [{ fields: { password: m }, form: m }, "email", { fields: { password: m, email: undefined } }],
  ];
  for (const [before, field, want] of cases) assert.deepEqual(afterEdit(before, field), want);
  const untouched = { fields: { password: m } };
  assert.equal(afterEdit(untouched, "email"), untouched);
});

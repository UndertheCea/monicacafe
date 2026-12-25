// Coffee editor state updates (lib/dashboard/editorState.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { afterReload, keepShopOnFailedReload, latestReload, mergeCoffeeFields, reloadGuard, withFlag, replaceVariant, withoutVariant } from "../lib/dashboard/editorState.ts";

const ready = (variants, extra = {}) => ({ state: "ready", coffee: { id: "c", name: "Kenya", variants, ...extra } });

test("two row saves finishing in turn keep both answers", () => {
  const start = ready([
    { id: "a", stock: 10 },
    { id: "b", stock: 5 },
  ]);
  const afterA = replaceVariant(start, { id: "a", stock: 8 });
  const afterB = replaceVariant(afterA, { id: "b", stock: 4 });
  assert.deepEqual(afterB.coffee.variants, [
    { id: "a", stock: 8 },
    { id: "b", stock: 4 },
  ]);
  assert.equal(start.coffee.variants[0].stock, 10, "input not mutated");
});

test("updates leave non-ready states alone", () => {
  for (const s of [{ state: "loading" }, { state: "missing" }, { state: "error" }]) {
    assert.equal(replaceVariant(s, { id: "a" }), s);
    assert.equal(mergeCoffeeFields(s, { name: "x" }), s);
  }
});

test("mergeCoffeeFields keeps the current options", () => {
  const cur = replaceVariant(ready([{ id: "a", stock: 10 }]), { id: "a", stock: 8 });
  const next = mergeCoffeeFields(cur, { name: "New" });
  assert.equal(next.coffee.name, "New");
  assert.equal(next.coffee.variants[0].stock, 8);
});

test("afterReload only lets the first load fail the page", () => {
  const cur = ready([]);
  assert.equal(afterReload(cur, { state: "error" }), cur);
  assert.deepEqual(afterReload({ state: "loading" }, { state: "error" }), { state: "error" });
  const fresh = ready([{ id: "a" }], { isPublished: false });
  assert.deepEqual(afterReload(cur, fresh), fresh);
  assert.equal(afterReload({ state: "loading" }, fresh), fresh);
  assert.deepEqual(afterReload(cur, { state: "missing" }), { state: "missing" });
});

test("a reload takes only the options and published flag once the editor shows (#682)", () => {
  // The gallery saved a new photo while the reload (sent before it) was in flight.
  const cur = ready([{ id: "a" }], { imageUrls: ["/media/1", "/media/2"], isPublished: false, producer: "New" });
  const reloaded = ready([{ id: "a" }, { id: "b" }], { imageUrls: ["/media/1"], isPublished: true, producer: "Old" });
  const got = afterReload(cur, reloaded);
  assert.deepEqual(got.coffee.variants, [{ id: "a" }, { id: "b" }]);
  assert.equal(got.coffee.isPublished, true);
  assert.deepEqual(got.coffee.imageUrls, ["/media/1", "/media/2"], "the newer photo list stays");
  assert.equal(got.coffee.producer, "New");
});

test("reloadGuard drops overtaken reloads and refetches after an option write (#682, #685)", () => {
  const r = reloadGuard();
  const first = r.start();
  const second = r.start();
  assert.equal(r.verdict(first), "drop", "a newer reload started");
  assert.equal(r.verdict(second), "use");
  const third = r.start();
  r.wrote(); // an option save settled while the reload was in flight
  assert.equal(r.verdict(third), "again");
  const fourth = r.start();
  assert.equal(r.verdict(fourth), "use", "a reload started after the write is current");
  assert.equal(reloadGuard().verdict(first), "drop", "each editor counts on its own");
});

test("withoutVariant drops only the deleted option and leaves other states alone", () => {
  const cur = ready([{ id: "a" }, { id: "b" }], { name: "Kenya" });
  const got = withoutVariant(cur, "a");
  assert.deepEqual(got.coffee.variants, [{ id: "b" }]);
  assert.equal(got.coffee.name, "Kenya");
  assert.deepEqual(withoutVariant(cur, "zzz").coffee.variants, [{ id: "a" }, { id: "b" }]);
  for (const state of ["loading", "missing", "error"]) assert.deepEqual(withoutVariant({ state }, "a"), { state });
});

test("a slower details answer can't put back the gallery's photos (#665)", async () => {
  const { pickFields, omitFields } = await import("../lib/dashboard/editorState.ts");
  const start = ready([], { imageUrls: [], description: "old" });
  // The gallery saved a photo first; the details save (sent before it) answers last with the old list.
  const afterGallery = mergeCoffeeFields(start, pickFields({ id: "c", name: "Kenya", imageUrls: ["p1"], description: "old" }, ["imageUrls"]));
  const afterDetails = mergeCoffeeFields(afterGallery, omitFields({ id: "c", name: "Kenya", imageUrls: [], description: "new" }, ["imageUrls"]));
  assert.deepEqual(afterDetails.coffee.imageUrls, ["p1"]);
  assert.equal(afterDetails.coffee.description, "new");
});

test("pickFields / omitFields copy, never mutate", async () => {
  const { pickFields, omitFields } = await import("../lib/dashboard/editorState.ts");
  const shop = { id: "s", name: "A", logoUrl: "l", bannerUrl: null };
  assert.deepEqual(pickFields(shop, ["logoUrl"]), { logoUrl: "l" });
  assert.deepEqual(pickFields(shop, ["bannerUrl"]), { bannerUrl: null }, "a cleared image is kept as null");
  assert.deepEqual(omitFields(shop, ["logoUrl", "bannerUrl"]), { id: "s", name: "A" });
  assert.deepEqual(shop, { id: "s", name: "A", logoUrl: "l", bannerUrl: null });
});

test("withFlag sets one slot's busy flag and keeps the object when nothing changes (#681)", () => {
  const none = {};
  assert.equal(withFlag(none, "logoUrl", false), none);
  const logo = withFlag(none, "logoUrl", true);
  assert.deepEqual(logo, { logoUrl: true });
  assert.equal(withFlag(logo, "logoUrl", true), logo);
  assert.deepEqual(withFlag(logo, "bannerUrl", true), { logoUrl: true, bannerUrl: true });
  assert.deepEqual(withFlag(logo, "logoUrl", false), { logoUrl: false });
  assert.deepEqual(none, {}, "input not mutated");
});

test("latestReload fetches again after a write and yields to a newer reload (#937)", async () => {
  const guard = reloadGuard();
  let calls = 0;
  const got = await latestReload(guard, async () => {
    if (++calls === 1) guard.wrote(); // a delete settled while the refetch was in flight
    return calls;
  });
  assert.equal(got, 2);
  let newer;
  const older = await latestReload(guard, async () => {
    newer = latestReload(guard, async () => "new");
    return "old";
  });
  assert.equal(older, null);
  assert.equal(await newer, "new");
});

test("a failed refetch keeps the shop already showing (#937)", () => {
  const cur = { state: "ready", shop: { id: "s" } };
  const failed = { state: "error" };
  assert.equal(keepShopOnFailedReload(cur, failed), cur);
  assert.equal(keepShopOnFailedReload({ state: "loading" }, failed), failed);
  assert.equal(keepShopOnFailedReload({ state: "ready", shop: null }, failed), failed, "no shop to keep");
  const fresh = { state: "ready", shop: { id: "t" } };
  assert.equal(keepShopOnFailedReload(cur, fresh), fresh);
});

test("the dashboard counts list writes and locks the arrows during a delete (#937)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/dashboard/Dashboard.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/listGuard\.wrote\(\)/g)?.length, 2, "publish / unpublish and delete");
  assert.equal(src.match(/aria-disabled=\{ordering \|\| deleting\.size > 0/g)?.length, 2);
  assert.match(src, /ordering \|\| deleting\.size > 0\) return/);
  assert.match(src, /onBusy=/);
});

test("a reload after signing in again keeps the editor when it fails (#938)", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../components/dashboard/${f}`, import.meta.url), "utf8");
  const vm = read("VariantManager.tsx");
  assert.match(vm, /status === "authenticated"\) void fetchCoffee\(\)/, "the guarded reload path");
  assert.doesNotMatch(vm, /loadCoffee\(\)\.then/);
  const shop = read("ShopProfileForm.tsx");
  assert.match(shop, /setLoad\(\(cur\) => keepShopOnFailedReload\(cur, l\)\)/);
  assert.match(shop, /cf\.reloadFailed/);
});

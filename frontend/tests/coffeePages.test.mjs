// Dashboard coffee paging helpers (lib/dashboard/coffeePages.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DASH_COFFEES_PAGE,
  appendCoffeePage,
  hasMoreCoffees,
  refetchNeedsPage,
  shownCoffees,
  restoreOrder,
  toggleId,
  updateCoffees,
  withPublished,
} from "../lib/dashboard/coffeePages.ts";
import { withoutCoffee } from "../lib/dashboard/deleteCoffee.ts";
import { emptiedWithMore, loadMoreOffset, mergeLoaded } from "../lib/loadMore.ts";
import { readFileSync } from "node:fs";

const ids = (xs) => xs.map((id) => ({ id }));

test("appendCoffeePage keeps order, drops repeats and takes the new total", () => {
  const cases = [
    ["next page", ["a", "b"], 4, ["c", "d"], 4, ["a", "b", "c", "d"]],
    ["shifted page", ["a", "b"], 4, ["b", "c"], 5, ["a", "b", "c"]],
    ["empty page", ["a"], 3, [], 1, ["a"]],
  ];
  for (const [name, shown, total, page, newTotal, want] of cases) {
    const got = appendCoffeePage({ total, nodes: ids(shown) }, { total: newTotal, nodes: ids(page) });
    assert.deepEqual(got.nodes.map((c) => c.id), want, name);
    assert.equal(got.total, newTotal, name);
  }
});

test("hasMoreCoffees", () => {
  const full = DASH_COFFEES_PAGE;
  const cases = [
    ["more to load", full, 120, full, true],
    ["all listed", 120, 120, 20, false],
    ["short page ends it even with a stale total", 70, 120, 20, false],
    ["nothing", 0, 0, 0, false],
  ];
  for (const [name, listed, total, last, want] of cases) assert.equal(hasMoreCoffees(listed, total, last), want, name);
});

test("withPublished flips only the given coffee", () => {
  const list = { total: 9, nodes: [{ id: "a", isPublished: false }, { id: "b", isPublished: true }] };
  assert.deepEqual(withPublished(list, "a", true), {
    total: 9,
    nodes: [{ id: "a", isPublished: true }, { id: "b", isPublished: true }],
  });
  assert.deepEqual(withPublished(list, "zzz", true), list);
});

test("moveItem moves one place up or down and ignores moves off either end", async () => {
  const { moveItem } = await import("../lib/dashboard/coffeePages.ts");
  const list = ["a", "b", "c", "d"];
  const cases = [
    [0, 1, ["b", "a", "c", "d"]],
    [3, -1, ["a", "b", "d", "c"]],
    [1, -1, ["b", "a", "c", "d"]],
    [2, 1, ["a", "b", "d", "c"]],
    [0, 3, ["b", "c", "d", "a"]],
    [0, -1, list],
    [3, 1, list],
    [5, -1, list],
    [-1, 1, list],
    [1, 0, list],
    [1.5, 1, list],
  ];
  for (const [i, d, want] of cases) assert.deepEqual(moveItem(list, i, d), want, `${i}${d >= 0 ? "+" : ""}${d}`);
  assert.equal(moveItem(list, 0, -1), list, "no-op returns the same array");
  assert.deepEqual(list, ["a", "b", "c", "d"], "input untouched");
  assert.deepEqual(moveItem([], 0, 1), []);
});

test("canReorder needs every coffee loaded and more than one", async () => {
  const { canReorder } = await import("../lib/dashboard/coffeePages.ts");
  const cases = [
    [0, 0, false],
    [1, 1, false],
    [2, 2, true],
    [50, 51, false],
    [51, 51, true],
  ];
  for (const [listed, total, want] of cases) assert.equal(canReorder(listed, total), want, `${listed}/${total}`);
});

const ready = (nodes, total = nodes.length) => ({
  state: "ready",
  shop: { id: "s", coffees: { total, nodes } },
  lastPage: nodes.length,
});
const rows = (state) => state.shop.coffees.nodes.map((c) => `${c.id}:${c.isPublished ? "pub" : "draft"}`);

test("two publish results both stick, in either order", () => {
  const start = ready([{ id: "a", isPublished: false }, { id: "b", isPublished: false }]);
  const pubA = (s) => updateCoffees(s, (c) => withPublished(c, "a", true));
  const pubB = (s) => updateCoffees(s, (c) => withPublished(c, "b", true));
  assert.deepEqual(rows(pubB(pubA(start))), ["a:pub", "b:pub"]);
  assert.deepEqual(rows(pubA(pubB(start))), ["a:pub", "b:pub"]);
});

test("updateCoffees is a no-op unless ready with a shop", () => {
  const f = () => assert.fail("must not run");
  for (const s of [{ state: "loading" }, { state: "error" }, { state: "ready", shop: null, lastPage: 0 }]) {
    assert.equal(updateCoffees(s, f), s);
  }
});

test("a delete during load-more stays deleted", () => {
  const deleted = new Set(["b"]);
  // Asked for after the delete, from one row earlier, so none is skipped (#932).
  assert.equal(loadMoreOffset(2, 0, 1), 1);
  // The page was fetched before the delete, so it still carries b.
  const page = { total: 4, nodes: [{ id: "b", isPublished: false }, { id: "c", isPublished: true }] };
  const cur = updateCoffees(ready([{ id: "a", isPublished: true }], 4), (c) => withoutCoffee(c, "b"));
  const next = updateCoffees(cur, (c) => mergeLoaded(c, page, deleted), page.nodes.length);
  assert.deepEqual(rows(next), ["a:pub", "c:pub"]);
  assert.equal(next.shop.coffees.total, 3);
  assert.equal(next.lastPage, 2);
});

test("a publish during load-more survives the appended page", () => {
  const cur = updateCoffees(ready([{ id: "a", isPublished: false }], 3), (c) => withPublished(c, "a", true));
  const page = { total: 3, nodes: [{ id: "b", isPublished: false }] };
  assert.deepEqual(rows(updateCoffees(cur, (c) => appendCoffeePage(c, page))), ["a:pub", "b:draft"]);
});

test("restoreOrder reverts a reorder on the current nodes", () => {
  const before = ["a", "b", "c"];
  const current = { total: 4, nodes: [{ id: "c" }, { id: "a" }, { id: "b" }, { id: "n" }] };
  assert.deepEqual(restoreOrder(current, before).nodes.map((c) => c.id), ["a", "b", "c", "n"]);
  // A row deleted meanwhile is ignored, and later edits to rows are kept.
  const edited = { total: 2, nodes: [{ id: "c", x: 1 }, { id: "a" }] };
  assert.deepEqual(restoreOrder(edited, before).nodes, [{ id: "a" }, { id: "c", x: 1 }]);
});

test("toggleId adds and removes without mutating", () => {
  const s = new Set(["a"]);
  assert.deepEqual([...toggleId(s, "b", true)], ["a", "b"]);
  assert.deepEqual([...toggleId(toggleId(s, "b", true), "a", false)], ["b"]);
  assert.deepEqual([...s], ["a"]);
});

test("refetchNeedsPage: a refetch is as long as the list it replaces (#902)", () => {
  const cases = [
    // [name, before, listed, total, lastPage, want]
    ["all 120 were loaded", { listed: 120, total: 120 }, 50, 120, 50, true],
    ["one added elsewhere is fetched too", { listed: 100, total: 100 }, 100, 101, 50, true],
    ["all of them are back", { listed: 120, total: 120 }, 120, 120, 20, false],
    ["only two pages were loaded", { listed: 100, total: 200 }, 50, 200, 50, true],
    ["as many as before", { listed: 100, total: 200 }, 100, 200, 50, false],
    ["one page was enough", { listed: 50, total: 80 }, 50, 80, 50, false],
    ["short page ends it", { listed: 120, total: 120 }, 70, 120, 20, false],
  ];
  for (const [name, before, listed, total, lastPage, want] of cases) {
    assert.equal(refetchNeedsPage(before, listed, total, lastPage), want, name);
  }
});

test("deleting every listed draft with more on the server refills, not empties (#932)", () => {
  const drafts = Array.from({ length: DASH_COFFEES_PAGE }, (_, i) => ({ id: `d${i}`, isPublished: false }));
  let state = ready(drafts, DASH_COFFEES_PAGE + 3);
  for (const d of drafts) state = updateCoffees(state, (c) => withoutCoffee(c, d.id));
  const { nodes, total } = state.shop.coffees;
  assert.equal(total, 3);
  assert.equal(emptiedWithMore(nodes.length, total, state.lastPage, DASH_COFFEES_PAGE), true);
});

test("the dashboard pages through useLoadMore and keeps the empty notice for an empty shop (#932)", () => {
  const src = readFileSync(new URL("../components/dashboard/Dashboard.tsx", import.meta.url), "utf8");
  assert.match(src, /useLoadMore\(fetchCoffees, DASH_COFFEES_PAGE\)/);
  assert.match(src, /pages\.removed\(id\)/);
  assert.match(src, /emptiedWithMore\(/);
  assert.match(src, /shop\.coffees\.total === 0 && \(/);
});

test("shownCoffees: a re-sign-in refetches as much as was listed (#951)", () => {
  const shop = (n, total) => ({ coffees: { total, nodes: Array.from({ length: n }, (_, i) => ({ id: `c${i}` })) } });
  const cases = [
    ["loading", { state: "loading" }, undefined],
    ["error", { state: "error" }, undefined],
    ["no shop yet", { state: "ready", shop: null, lastPage: 0 }, undefined],
    ["first page", { state: "ready", shop: shop(50, 120), lastPage: 50 }, { listed: 50, total: 120 }],
    ["after load more", { state: "ready", shop: shop(100, 120), lastPage: 50 }, { listed: 100, total: 120 }],
    ["all of them", { state: "ready", shop: shop(120, 120), lastPage: 20 }, { listed: 120, total: 120 }],
  ];
  for (const [name, load, want] of cases) {
    assert.deepEqual(shownCoffees(load), want, name);
  }
});

test("overlapping removals each see the one before, so the last one refills (#967)", async () => {
  const { removeRow } = await import("../lib/loadMore.ts");
  const start = { page: { total: 12, nodes: [{ id: "a" }, { id: "b" }] }, lastPage: 10, more: "idle" };
  // Both callbacks read the stale `start`: neither sees the list emptied (the old bug).
  assert.equal(removeRow(start, "a", 10).refill, false);
  assert.equal(removeRow(start, "b", 10).refill, false);
  // Chained through the latest state, the second removal empties it and refills.
  const first = removeRow(start, "a", 10);
  assert.deepEqual(first.page, { total: 11, nodes: [{ id: "b" }] });
  const second = removeRow({ ...start, page: first.page }, "b", 10);
  assert.deepEqual(second, { page: { total: 10, nodes: [] }, refill: true });
  // A load already in flight, or a short last page, doesn't start another.
  assert.equal(removeRow({ ...start, page: first.page, more: "loading" }, "b", 10).refill, false);
  assert.equal(removeRow({ ...start, page: first.page, lastPage: 4 }, "b", 10).refill, false);
  const src = readFileSync(new URL("../components/CommentFeed.tsx", import.meta.url), "utf8");
  assert.match(src, /const cur = latest\.current;[\s\S]*removeRow\(cur, cid, COMMENT_LIST_PAGE\)[\s\S]*latest\.current = \{/);
});

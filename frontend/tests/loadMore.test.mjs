// "Load more" with removals in flight (lib/loadMore.ts, #338). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LOAD_MORE_RETRIES,
  LOAD_MORE_SKIPS,
  emptiedWithMore,
  fetchNextPage,
  firstNewRow,
  loadMoreOffset,
  loadMoreStale,
  mergeLoaded,
  pageAddsNothing,
} from "../lib/loadMore.ts";

const n = (...ids) => ids.map((id) => ({ id }));

test("loadMoreOffset subtracts rows removed since the load started", () => {
  const cases = [
    { shown: 12, start: 0, now: 0, want: 12 },
    { shown: 12, start: 3, now: 3, want: 12 }, // removals before the load are already out of `shown`
    { shown: 12, start: 3, now: 5, want: 10 },
    { shown: 1, start: 0, now: 4, want: 0 }, // never negative
  ];
  for (const c of cases) assert.equal(loadMoreOffset(c.shown, c.start, c.now), c.want, JSON.stringify(c));
});

test("loadMoreStale retries only when a removal overtook the fetch, a bounded number of times", () => {
  assert.equal(loadMoreStale(2, 2, 0), false);
  assert.equal(loadMoreStale(2, 3, 0), true);
  assert.equal(loadMoreStale(2, 3, LOAD_MORE_RETRIES - 1), true);
  assert.equal(loadMoreStale(2, 3, LOAD_MORE_RETRIES), false);
});

test("mergeLoaded appends to the current list and keeps removed rows out", () => {
  const cases = [
    {
      name: "plain append",
      current: { total: 4, nodes: n("a", "b") },
      page: { total: 4, nodes: n("c", "d") },
      removed: [],
      want: { total: 4, nodes: n("a", "b", "c", "d") },
    },
    {
      name: "row removed while loading isn't brought back (current already lacks it)",
      current: { total: 3, nodes: n("a", "c") },
      page: { total: 3, nodes: n("d") },
      removed: ["b"],
      want: { total: 3, nodes: n("a", "c", "d") },
    },
    {
      name: "a page read before the removal still holds the removed row: dropped, total corrected",
      current: { total: 3, nodes: n("a") },
      page: { total: 4, nodes: n("b", "c") },
      removed: ["b"],
      want: { total: 3, nodes: n("a", "c") },
    },
    {
      name: "ids already shown are skipped",
      current: { total: 3, nodes: n("a", "b") },
      page: { total: 3, nodes: n("b", "c") },
      removed: [],
      want: { total: 3, nodes: n("a", "b", "c") },
    },
    {
      name: "total never below the rows shown",
      current: { total: 2, nodes: n("a", "b") },
      page: { total: 1, nodes: n("c") },
      removed: [],
      want: { total: 3, nodes: n("a", "b", "c") },
    },
  ];
  for (const c of cases) assert.deepEqual(mergeLoaded(c.current, c.page, new Set(c.removed)), c.want, c.name);
});

test("emptiedWithMore: an emptied page refills only while the server has more (#404)", () => {
  const cases = [
    // shown, total, lastPage, pageSize, want
    [0, 8, 12, 12, true], // 12 shown, all removed, 8 left behind
    [0, 0, 12, 12, false], // nothing left: empty state
    [0, 3, 5, 12, false], // the last page was short: that was the end
    [1, 8, 12, 12, false], // rows still on screen
    [0, 1, 10, 10, true],
  ];
  for (const [shown, total, last, size, want] of cases) assert.equal(emptiedWithMore(shown, total, last, size), want);
});

test("firstNewRow: the first row a load added, or null (#510)", () => {
  const cases = [
    [n("a", "b"), n("c", "d"), "c"],
    [n("a", "b"), n("b", "c"), "c"], // an id already shown is skipped
    [n("a"), n("a"), null],
    [n("a"), [], null],
    [[], n("x"), "x"],
  ];
  for (const [before, after, want] of cases) assert.equal(firstNewRow(before, after), want);
});

test("pageAddsNothing: only a full page of rows already shown or removed (#931)", () => {
  const cases = [
    // name, shown, page, removed, want
    ["all shown", ["a", "b"], ["a", "b"], [], true],
    ["shown or removed", ["a"], ["a", "x"], ["x"], true],
    ["one new row", ["a", "b"], ["b", "c"], [], false],
    ["short page is the end", ["a", "b"], ["a"], [], false],
    ["empty page", ["a"], [], [], false],
  ];
  for (const [name, shown, page, removed, want] of cases) {
    assert.equal(pageAddsNothing(n(...shown), n(...page), 2, new Set(removed)), want, name);
  }
});

// A server list read two rows at a time; `onFetch` may change the removal count mid-flight.
async function next(server, shown, onFetch = () => {}) {
  const offsets = [];
  let removals = 0;
  const page = await fetchNextPage({
    shown: n(...shown),
    pageSize: 2,
    fetch: async (offset) => {
      offsets.push(offset);
      onFetch(offsets.length, () => removals++);
      return server.slice(offset, offset + 2);
    },
    rows: (p) => n(...p),
    removals: () => removals,
    removed: new Set(),
  });
  return { offsets, page };
}

test("fetchNextPage skips past a page of rows already shown (#931)", async () => {
  // Two new rows landed on top of the two shown.
  assert.deepEqual(await next(["x", "y", "a", "b", "c", "d"], ["a", "b"]), { offsets: [2, 4], page: ["c", "d"] });
  // The usual load asks once.
  assert.deepEqual(await next(["a", "b", "c"], ["a", "b"]), { offsets: [2], page: ["c"] });
});

test("fetchNextPage gives up after a bounded number of extra fetches", async () => {
  const same = { slice: () => ["a", "b"] };
  const { offsets } = await next(same, ["a", "b"]);
  assert.equal(offsets.length, 1 + LOAD_MORE_SKIPS);
  assert.deepEqual(offsets, [2, 4, 6, 8]);
});

test("fetchNextPage keeps the skip when a removal overtakes a later fetch (#338)", async () => {
  const { offsets } = await next(["x", "y", "a", "b", "c", "d"], ["a", "b"], (call, remove) => call === 2 && remove());
  assert.deepEqual(offsets, [2, 4, 3]);
});

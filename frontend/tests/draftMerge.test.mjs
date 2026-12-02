// Saving must not drop typing done while the request was in flight (#617). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mergeSavedDraft } from "../lib/dashboard/draftMerge.ts";

const sent = { name: " Kenya ", notes: "plum", flavorNotes: ["plum"], altitudeMinM: 1500 };
const server = { name: "Kenya", notes: "plum", flavorNotes: ["plum"], altitudeMinM: 1500 };

test("untouched fields take the server value", () => {
  assert.deepEqual(mergeSavedDraft({ ...sent }, sent, server), server);
});

test("a field edited mid-save keeps the newer text", () => {
  const cur = { ...sent, name: " Kenya AA" };
  const out = mergeSavedDraft(cur, sent, server);
  assert.equal(out.name, " Kenya AA");
  assert.equal(out.notes, "plum");
});

test("arrays compare by value", () => {
  const same = { ...sent, flavorNotes: ["plum"] };
  assert.deepEqual(mergeSavedDraft(same, sent, { ...server, flavorNotes: ["plum", "x"] }).flavorNotes, ["plum", "x"]);
  const edited = { ...sent, flavorNotes: ["plum", "fig"] };
  assert.deepEqual(mergeSavedDraft(edited, sent, server).flavorNotes, ["plum", "fig"]);
});

test("the form merges instead of replacing the draft", () => {
  const src = readFileSync(new URL("../components/dashboard/CoffeeDetailsForm.tsx", import.meta.url), "utf8");
  assert.match(src, /mergeSavedDraft\(/);
});

test("Publish keeps focus: pending, not disabled, and refocuses the row toggle (#618)", () => {
  const src = readFileSync(new URL("../components/dashboard/Dashboard.tsx", import.meta.url), "utf8");
  const publish = src.slice(src.indexOf("data-row-toggle"));
  assert.doesNotMatch(publish.slice(0, 300), /disabled=/);
  assert.match(publish, /toggle\(c\.id, true\)\.then\(\(\) => focusRowToggle\(c\.id\)\)/);
  assert.match(src, /rowToggle/);
});

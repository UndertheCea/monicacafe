// #917: a closing search panel hands focus back to its icon, but never steals it. Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { returnToSearchIcon } from "../lib/searchPanel.ts";

test("returnToSearchIcon", () => {
  const cases = [
    // inPanel, lost, hadFocus, want
    [true, false, true, true], // still on the field or its button
    [false, true, true, true], // the field was remounted or hidden under the focus
    [false, true, false, false], // nothing in the panel had it
    [false, false, true, false], // it has moved elsewhere
    [false, false, false, false],
  ];
  for (const [inPanel, lost, hadFocus, want] of cases) {
    assert.equal(returnToSearchIcon({ inPanel, lost, hadFocus }), want, JSON.stringify({ inPanel, lost, hadFocus }));
  }
});

// Session 148's deferral: Back that changes only ?q= kept the panel open but remounted the field, dropping focus.
test("the header search field is updated in place, not remounted, when ?q= changes", () => {
  const src = readFileSync(new URL("../components/HeaderSearch.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /key=\{current\}/);
  assert.match(src, /useLayoutEffect\(\(\) => \{[\s\S]*?q\.value = current;[\s\S]*?\}, \[current\]\)/);
  assert.match(src, /<form ref=\{formRef\}/);
});

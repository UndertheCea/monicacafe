// ConfirmButton's blur rule (#774). No imports, so `npm test` can load it directly.

/**
 * Whether a blur inside the confirm group means focus left it. Safari and Firefox on macOS don't focus a button
 * on click, so blurring Cancel by pressing Yes has `relatedTarget = null`: a blur whose latest pointer press was
 * inside the group is not leaving it.
 */
export function blurLeavesGroup(relatedInside: boolean, pressedInside: boolean): boolean {
  return !relatedInside && !pressedInside;
}

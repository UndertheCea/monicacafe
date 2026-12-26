/**
 * Whether focus may go back to the comment box after a post (#406, #960): it
 * was lost, or still sits on the form's own submit button, which the emptied
 * box is about to disable. A visitor on any other control keeps their place.
 */
export function returnFocusAfterPost(
  active: { isConnected: boolean } | null,
  body: object | null,
  submit: object | null,
): boolean {
  return !active || active === body || active === submit || !active.isConnected;
}

// Focus around the inline sign-in (#919). Pure, no imports, so `npm test` can load it.

/** The sign-in's field to type in first: the password when the email is already filled in. */
export function signInFocusField(email: string): "email" | "password" {
  return email ? "password" : "email";
}

interface Control {
  isConnected: boolean;
  matches(selector: string): boolean;
}

/** After signing in again: the control focused before, else the first submit button that can take focus. */
export function signInReturnTarget<T extends Control>(before: T | null, submits: readonly T[]): T | null {
  return [before, ...submits].find((c): c is T => !!c && c.isConnected && !c.matches(":disabled")) ?? null;
}

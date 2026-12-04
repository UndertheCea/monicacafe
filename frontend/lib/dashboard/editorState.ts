// Pure state updates for the coffee editor (VariantManager). Every update takes the
// CURRENT state, never one captured in a render, so two saves that finish out of
// order can't put back what the other one changed (#387).
import type { DashboardVariant, EditableCoffee } from "./queries";

export type EditorLoad<C = EditableCoffee> =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "error" }
  | { state: "ready"; coffee: C };

type WithVariants = { variants: DashboardVariant[] };

/** Replace one saved option in the current state; any other state is left alone. */
export function replaceVariant<C extends WithVariants>(cur: EditorLoad<C>, v: DashboardVariant): EditorLoad<C> {
  if (cur.state !== "ready") return cur;
  return { state: "ready", coffee: { ...cur.coffee, variants: cur.coffee.variants.map((x) => (x.id === v.id ? v : x)) } };
}

/** Merge saved coffee fields (everything but the options) into the current state. */
export function mergeCoffeeFields<C extends WithVariants>(cur: EditorLoad<C>, fields: Partial<Omit<C, "variants">>): EditorLoad<C> {
  if (cur.state !== "ready") return cur;
  return { state: "ready", coffee: { ...cur.coffee, ...fields } };
}

/**
 * The state after a reload finishes. Only the first load may replace the page
 * with an error; once the editor is showing, a failed reload keeps it (and its
 * unsaved input) and the caller shows an inline error instead.
 */
export function afterReload<C>(cur: EditorLoad<C>, next: EditorLoad<C>): EditorLoad<C> {
  return next.state === "error" && cur.state === "ready" ? cur : next;
}

/** Drop one option from the current state (after a delete succeeded); any other state is left alone. */
export function withoutVariant<C extends WithVariants>(cur: EditorLoad<C>, id: string): EditorLoad<C> {
  if (cur.state !== "ready") return cur;
  return { state: "ready", coffee: { ...cur.coffee, variants: cur.coffee.variants.filter((x) => x.id !== id) } };
}

/**
 * Only the fields one form saved, from a mutation's whole answer (#665). The coffee details form and the gallery (and
 * the shop profile form and its logo / banner) save the same object independently; each answer carries every field as
 * the server saw it at that moment, so merging all of it lets a slower answer put back a photo list (or profile) the
 * other save already changed, and the next photo upload would then send the stale list and drop a photo on the server.
 */
export function pickFields<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out;
}

/** Everything but the given fields (the details form's answer without the gallery's `imageUrls`). */
export function omitFields<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Omit<T, K> {
  const out = { ...obj };
  for (const k of keys) delete out[k];
  return out;
}

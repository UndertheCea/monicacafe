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
 *
 * Reloads follow option changes (add, delete, STOCK_CHANGED), so once the editor is showing a reload takes only the
 * options and the published flag (#682). The details form and the gallery own the other fields: a photo saved while the
 * reload was in flight must not be replaced by the reload's older list, or the next upload would send that list and
 * drop the photo on the server (as #665 for saves).
 */
export function afterReload<C extends WithVariants & { isPublished: boolean }>(
  cur: EditorLoad<C>,
  next: EditorLoad<C>,
): EditorLoad<C> {
  if (cur.state !== "ready") return next;
  if (next.state === "error") return cur;
  if (next.state !== "ready") return next;
  return { state: "ready", coffee: { ...cur.coffee, variants: next.coffee.variants, isPublished: next.coffee.isPublished } };
}

/**
 * Orders the editor's reloads against each other and against option writes (#682, #685). Each reload takes a ticket;
 * its answer is dropped when a newer reload started ("drop"), and fetched again when an option save, add or delete
 * settled after the reload began ("again"): the answer may have been read before that write committed and would put
 * the old price / stock back. Otherwise it is applied ("use").
 */
export type ReloadVerdict = "use" | "drop" | "again";
export function reloadGuard() {
  let reloads = 0;
  let writes = 0;
  return {
    start: () => ({ reload: ++reloads, writes }),
    wrote: () => void ++writes,
    verdict: (ticket: { reload: number; writes: number }): ReloadVerdict =>
      ticket.reload !== reloads ? "drop" : ticket.writes !== writes ? "again" : "use",
  };
}

/**
 * Runs `load` until its answer is current by `guard`: fetched again when a write settled meanwhile (#685, #937);
 * null when a newer reload started, which will apply its own answer.
 */
export async function latestReload<T>(guard: ReturnType<typeof reloadGuard>, load: () => Promise<T>): Promise<T | null> {
  for (;;) {
    const ticket = guard.start();
    const next = await load();
    const verdict = guard.verdict(ticket);
    if (verdict === "use") return next;
    if (verdict === "drop") return null;
  }
}

/** A failed reload of the shop keeps the one already showing (#937); any other answer is taken. */
export function keepShopOnFailedReload<L extends { state: string; shop?: unknown }>(cur: L, next: L): L {
  return next.state === "error" && cur.state === "ready" && cur.shop ? cur : next;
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

/**
 * One slot's busy flag in a map of them, returning the same object when nothing changed so a repeated report doesn't
 * re-render (#681: the shop logo and banner each lock their Remove while their own upload runs).
 */
export function withFlag<K extends string>(cur: Partial<Record<K, boolean>>, key: K, on: boolean): Partial<Record<K, boolean>> {
  if (Boolean(cur[key]) === on) return cur;
  return { ...cur, [key]: on };
}

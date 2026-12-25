"use client";

import { pluralKey } from "@/lib/plural";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { toApiError } from "@/lib/graphql";
import { toggleErrorMessage } from "@/lib/errors";
import { useLoadMore } from "@/components/useLoadMore";
import { focusAfterRemoval, focusLoadedRow } from "@/components/focusAfterRemoval";
import { emptiedWithMore, firstNewRow } from "@/lib/loadMore";
import { MY_SAVED_COFFEES, UNSAVE_COFFEE, fromPrice, type CoffeeCardData } from "@/lib/api";
import { pick, t, type Locale } from "@/lib/i18n/core";
import { nextLoadKey } from "@/lib/retry";
import { SAVED_PAGE, hasMoreSaved, removalDone, withoutSaved } from "@/lib/saved";
import { formatTWD } from "@/lib/utils";
import { CoffeeTile } from "@/components/coffees/CoffeeTile";
import { Button, Card, Picture, SectionTitle } from "@/components/ui";
import { RetryButton } from "@/components/RetryButton";

type List = { total: number; nodes: CoffeeCardData[] };
type State =
  | { state: "loading" }
  | { state: "error" }
  | { state: "ready"; list: List; lastPage: number; more: "idle" | "loading" | "error" };

/** /account "我的收藏 / Saved coffees": the viewer's saved coffees, newest saved first, each removable. */
export function SavedCoffees({ locale }: { locale: Locale }) {
  const { request } = useAuth();
  const [s, setS] = useState<State>({ state: "loading" });
  const [attempt, setAttempt] = useState(0); // bumped by "Try again" (#437)
  const [removing, setRemoving] = useState<string | null>(null);
  // Why the last removal failed: a rate limit names its wait, like the toggle (#855).
  const [removeError, setRemoveError] = useState<ReturnType<typeof toggleErrorMessage> | null>(null);

  const fetchPage = useCallback(
    async (offset: number): Promise<List> => {
      const r = await request(MY_SAVED_COFFEES, { limit: SAVED_PAGE, offset });
      if (!r.me) throw new Error("signed out");
      return r.me.savedCoffees;
    },
    [request],
  );

  const more = useLoadMore(fetchPage, SAVED_PAGE);

  useEffect(() => {
    let live = true;
    fetchPage(0).then(
      (list) => live && setS({ state: "ready", list, lastPage: list.nodes.length, more: "idle" }),
      () => live && setS({ state: "error" }),
    );
    return () => {
      live = false;
    };
  }, [fetchPage, attempt]);

  /** `shownNow`: the rows left after a removal, when it is called before that render. */
  async function loadMore(shownNow?: List["nodes"]) {
    if (s.state !== "ready") return;
    const shown = shownNow ?? s.list.nodes;
    setS((cur) => (cur.state === "ready" ? { ...cur, more: "loading" } : cur));
    try {
      const next = await more.fetchMore(shown);
      // Merge into the list as it is now: rows removed meanwhile stay gone (#338).
      setS((cur) =>
        cur.state === "ready"
          ? { ...cur, list: more.merge(cur.list, next), lastPage: next.nodes.length, more: "idle" }
          : cur,
      );
      // The last page removes the button: focus goes to the first row it added (#510).
      focusLoadedRow(firstNewRow(s.list.nodes, next.nodes));
    } catch {
      setS((cur) => (cur.state === "ready" ? { ...cur, more: "error" } : cur));
    }
  }

  async function remove(id: string, row: Element | null) {
    setRemoving(id);
    setRemoveError(null);
    try {
      try {
        await request(UNSAVE_COFFEE, { id });
      } catch (err) {
        if (!removalDone(toApiError(err).code)) throw err; // already gone: still remove the row (#669)
      }
      focusAfterRemoval(row); // keep the visitor's place (#405)
      more.removed(id);
      setS((cur) => (cur.state === "ready" ? { ...cur, list: withoutSaved(cur.list, id) } : cur));
      if (s.state === "ready" && s.more === "idle") {
        const left = withoutSaved(s.list, id);
        if (emptiedWithMore(left.nodes.length, left.total, s.lastPage, SAVED_PAGE)) void loadMore(left.nodes);
      }
    } catch (err) {
      const e = toApiError(err);
      setRemoveError(toggleErrorMessage("save", e.code, e.retryAfter));
    } finally {
      setRemoving(null);
    }
  }

  // Removals emptied the rows on screen but more are left: the removal fetches
  // them (below "load more" shows its progress or error), so no empty state (#404).
  const refilling =
    s.state === "ready" && emptiedWithMore(s.list.nodes.length, s.list.total, s.lastPage, SAVED_PAGE);

  return (
    <section aria-labelledby="saved-coffees">
      <SectionTitle id="saved-coffees">
        {t(locale, "account.savedCoffees")}
        {s.state === "ready" && s.list.total > 0 && (
          <span className="ml-2 text-sm font-normal text-muted">
            {t(locale, pluralKey("coffees.count", s.list.total), { n: s.list.total })}
          </span>
        )}
      </SectionTitle>

      {s.state === "loading" && <p className="mt-4 text-sm text-muted">{t(locale, "dash.loading")}</p>}
      {s.state === "error" && (
        <div className="mt-4 space-y-3">
          <p role="alert" className="text-sm text-danger">
            {t(locale, "dash.error.generic")}
          </p>
          <RetryButton
            locale={locale}
            size="sm"
            onRetry={() => {
              setS({ state: "loading" });
              setAttempt(nextLoadKey);
            }}
          />
        </div>
      )}
      {s.state === "ready" && s.list.nodes.length === 0 && !refilling && (
        <Card as="p" className="mt-4 p-6 text-center text-muted">
          {t(locale, "account.noSaved")}{" "}
          <Link href="/coffees" className="font-semibold text-ink underline-offset-4 hover:underline">
            {t(locale, "account.browseCoffees")}
          </Link>
        </Card>
      )}
      {removeError && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {t(locale, removeError.key, "vars" in removeError ? removeError.vars : undefined)}
        </p>
      )}
      {s.state === "ready" && s.list.nodes.length > 0 && (
        <Card as="ul" className="mt-4 divide-y divide-line">
          {s.list.nodes.map((c) => {
            const price = fromPrice(c);
            const img = c.imageUrls[0];
            return (
              <li key={c.id} data-row={c.id} className="flex items-center gap-4 p-4">
                <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-box bg-white">
                  {img ? (
                    <Picture src={img} thumb width={56} height={56} alt="" />
                  ) : (
                    <CoffeeTile size="thumb" id={c.id} name={c.name} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <Link href={`/coffees/${encodeURIComponent(c.id)}`} className="font-semibold text-ink hover:text-ink hover:underline underline-offset-4">
                    {c.name}
                  </Link>
                  <p className="truncate text-sm text-muted">
                    {c.shop.name} · {pick(locale, c.originCountry.nameZh, c.originCountry.nameEn)}
                  </p>
                  <p className="text-sm text-ink">
                    {price === null ? t(locale, "coffees.soldOut") : t(locale, "coffees.from", { price: formatTWD(price) })}
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={(e) => remove(c.id, e.currentTarget.closest("[data-row]"))}
                  data-row-action
                  pending={removing === c.id}
                  disabled={removing !== null && removing !== c.id}
                  aria-label={t(locale, "account.unsaveNamed", { name: c.name })}
                  variant="secondary" size="sm" className="shrink-0"
                >
                  {removing === c.id ? t(locale, "account.removing") : t(locale, "account.unsave")}
                </Button>
              </li>
            );
          })}
        </Card>
      )}
      {s.state === "ready" && hasMoreSaved(s.list.nodes.length, s.list.total, s.lastPage) && (
        <div className="mt-4 text-center">
          <Button
            type="button"
            onClick={() => void loadMore()}
            pending={s.more === "loading"}
            variant="secondary"
          >
            {s.more === "loading" ? t(locale, "dash.loading") : t(locale, "account.moreSaved")}
          </Button>
          {s.more === "error" && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {t(locale, "dash.error.generic")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

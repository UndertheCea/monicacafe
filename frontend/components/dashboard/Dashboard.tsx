"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSellerSession } from "./useSellerSession";
import { fromPrice } from "@/lib/api";
import {
  DASH_COFFEES_PAGE,
  appendCoffeePage,
  canReorder,
  hasMoreCoffees,
  moveItem,
  refetchNeedsPage,
  shownCoffees,
  restoreOrder,
  toggleId,
  updateCoffees,
  withPublished,
} from "@/lib/dashboard/coffeePages";
import { keepShopOnFailedReload, latestReload, reloadGuard } from "@/lib/dashboard/editorState";
import { COMMENT_LIST_PAGE } from "@/lib/comments";
import {
  MY_SHOP,
  MY_SHOP_COFFEES,
  MY_SHOP_COMMENTS,
  PUBLISH_COFFEE,
  REORDER_SHOP_COFFEES,
  UNPUBLISH_COFFEE,
  type DashboardShop,
} from "@/lib/dashboard/queries";
import { toApiError } from "@/lib/graphql";
import { t, type Locale } from "@/lib/i18n/core";
import { nextLoadKey } from "@/lib/retry";
import { formatTWD } from "@/lib/utils";
import { focusIfLost, focusLoadedRow, focusRowToggle } from "@/components/focusAfterRemoval";
import { emptiedWithMore, firstNewRow } from "@/lib/loadMore";
import { useLoadMore } from "@/components/useLoadMore";
import { CoffeeTile } from "@/components/coffees/CoffeeTile";
import { withoutCoffee } from "@/lib/dashboard/deleteCoffee";
import { stockStatus } from "@/lib/dashboard/stockStatus";
import { canAddCoffee } from "@/lib/dashboard/takedown";
import { CommentFeed } from "@/components/CommentFeed";
import { CreateShopForm } from "./CreateShopForm";
import { DeleteCoffeeButton } from "./DeleteCoffeeButton";
import { DuplicateCoffeeButton } from "./DuplicateCoffeeButton";
import { coffeeMoveStatus, type MoveStatus } from "@/lib/dashboard/moveStatus";
import { publishToggleError, reorderError, type DashWriteError } from "@/lib/dashboard/writeError";
import { FormError, LoginNeeded, LoadFailed, Notice } from "./ui";
import { engagementParts, followerPart } from "@/lib/dashboard/engagement";
import { Badge, Button, Card, ConfirmButton, Picture, SectionTitle } from "@/components/ui";
import { ICON_BUTTON } from "@/lib/ui";
import { pluralKey } from "@/lib/plural";

// lastPage: size of the last coffee page fetched (a short one means the end).
type Load =
  | { state: "loading" }
  | { state: "error" }
  | { state: "ready"; shop: DashboardShop | null; lastPage: number };

export function Dashboard({ locale }: { locale: Locale }) {
  const { status, request, view, user } = useSellerSession();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [rowError, setRowError] = useState<({ id: string } & DashWriteError) | null>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");
  const [ordering, setOrdering] = useState(false);
  const [deleting, setDeleting] = useState<ReadonlySet<string>>(new Set());
  const [orderError, setOrderError] = useState<DashWriteError | null>(null);
  const [moved, setMoved] = useState<MoveStatus | null>(null); // screen-reader announcement of a reorder (#710)

  // "Load more" counts the drafts deleted meanwhile, so none is skipped or brought back (#932).
  const fetchCoffees = useCallback(
    async (offset: number) => {
      const r = await request(MY_SHOP_COFFEES, { offset });
      const page = r.me?.shop?.coffees;
      if (!page) throw new Error("shop gone");
      return page;
    },
    [request],
  );
  const pages = useLoadMore(fetchCoffees, DASH_COFFEES_PAGE);
  // The state as of the last delete or render, and whether a page is in flight: deletes overlap, so their
  // callbacks can't trust what they captured.
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  }, [load]);
  const loadingMore = useRef(false);

  const fetchComments = useCallback(
    async (offset: number) => {
      const r = await request(MY_SHOP_COMMENTS, { limit: COMMENT_LIST_PAGE, offset });
      const page = r.me?.shop?.recentComments;
      if (!page) throw new Error("shop gone");
      return page;
    },
    [request],
  );

  // `before`: how much of the list was shown, so a refetch loads that much again (#902).
  const loadShop = useCallback(async (before?: { listed: number; total: number }): Promise<Load> => {
    try {
      const r = await request(MY_SHOP);
      const shop = r.me?.shop ?? null;
      if (!shop) return { state: "ready", shop, lastPage: 0 };
      let coffees = shop.coffees;
      let lastPage = coffees.nodes.length;
      while (before && refetchNeedsPage(before, coffees.nodes.length, coffees.total, lastPage)) {
        // A later page that fails leaves what arrived, with "load more" for the rest.
        const next = await request(MY_SHOP_COFFEES, { offset: coffees.nodes.length }).catch(() => null);
        const page = next?.me?.shop?.coffees;
        if (!page) break;
        const merged = appendCoffeePage(coffees, page);
        if (merged.nodes.length === coffees.nodes.length) break;
        coffees = merged;
        lastPage = page.nodes.length;
      }
      return { state: "ready", shop: { ...shop, coffees }, lastPage };
    } catch {
      return { state: "error" };
    }
  }, [request]);
  // Counts the deletes and publishes that settle, so a refetch they overtook is fetched again (#937).
  const [listGuard] = useState(reloadGuard);
  // False when the reload failed; a shop already showing stays.
  const fetchShop = useCallback(
    async (before?: { listed: number; total: number }) => {
      const next = await latestReload(listGuard, () => loadShop(before));
      if (!next) return true;
      setLoad((cur) => keepShopOnFailedReload(cur, next));
      return next.state !== "error";
    },
    [listGuard, loadShop],
  );

  // Fetch on sign-in; setState happens in the promise callback, and a stale
  // response (status changed meanwhile) is dropped.
  const [attempt, setAttempt] = useState(0); // bumped by "Try again" (#452)
  useEffect(() => {
    if (status !== "authenticated") return;
    let live = true;
    // A re-sign-in keeps what was listed (#951); the first sign-in has nothing yet.
    void loadShop(shownCoffees(latest.current)).then((l) => {
      if (!live) return;
      setOrderError(l.state === "error" ? { key: "dash.error.listReload" } : null);
      setLoad((cur) => keepShopOnFailedReload(cur, l));
    });
    return () => {
      live = false;
    };
  }, [status, loadShop, attempt]);

  // Opening a shop replaces the form with the shop: focus goes to its name (#920).
  const shopHeading = useRef<HTMLHeadingElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current || load.state !== "ready" || !load.shop) return;
    opened.current = false;
    focusIfLost(shopHeading.current);
  }, [load]);

  if (status === "loading") return <Notice>{t(locale, "dash.loading")}</Notice>;
  // The open-a-shop form outlives a lost session, typed values and all, under an inline sign-in (#987).
  const formLocked = view === "locked" && load.state === "ready" && !load.shop;
  if (status === "anonymous" && !formLocked) return <LoginNeeded locale={locale} next="/dashboard" />;
  if (load.state === "loading") return <Notice>{t(locale, "dash.loading")}</Notice>;
  if (load.state === "error") {
    const retry = () => {
      setLoad({ state: "loading" });
      setAttempt(nextLoadKey);
    };
    return <LoadFailed locale={locale} onRetry={retry} />;
  }
  if (!load.shop) {
    const onCreated = () => {
      opened.current = true;
      void fetchShop();
    };
    return <CreateShopForm locale={locale} onCreated={onCreated} locked={formLocked} email={user?.email} />;
  }

  const shop = load.shop;
  const lastPage = load.lastPage;
  // Every update is functional on the CURRENT state, never on the `shop`
  // captured when an action started: actions overlap.
  const editCoffees = (f: (c: DashboardShop["coffees"]) => DashboardShop["coffees"], last?: number) =>
    setLoad((cur) => updateCoffees(cur, f, last));

  async function toggle(id: string, publish: boolean) {
    setPending((p) => toggleId(p, id, true));
    setRowError(null);
    try {
      // Update the row in place: a refetch would drop rows loaded with "load more".
      const isPublished = publish
        ? (await request(PUBLISH_COFFEE, { id })).publishCoffee.isPublished
        : (await request(UNPUBLISH_COFFEE, { id })).unpublishCoffee.isPublished;
      listGuard.wrote();
      editCoffees((c) => withPublished(c, id, isPublished));
    } catch (err) {
      const e = toApiError(err);
      setRowError({ id, ...publishToggleError(e.code, e.retryAfter, publish) });
    } finally {
      setPending((p) => toggleId(p, id, false));
    }
  }

  // Optimistic: the row moves at once; the whole lineup is saved and the old
  // order comes back if the request fails (#162).
  async function move(index: number, delta: number) {
    const before = shop.coffees;
    const nodes = moveItem(before.nodes, index, delta);
    // A delete in flight may commit first, and the server would refuse a list that still holds that draft (#937).
    if (nodes === before.nodes || ordering || deleting.size > 0) return;
    setOrdering(true);
    setOrderError(null);
    setMoved(coffeeMoveStatus(before.nodes[index].name, index, delta, nodes.length));
    setRowError(null); // a failed publish is stale once the seller moves on (#643)
    editCoffees((c) => restoreOrder(c, nodes.map((n) => n.id)));
    // A row moved to the top or bottom disables the arrow just pressed: focus its other arrow (#510).
    focusRowToggle(before.nodes[index].id, "[data-move]");
    try {
      await request(REORDER_SHOP_COFFEES, { shopId: shop.id, coffeeIds: nodes.map((c) => c.id) });
    } catch (err) {
      // Put the old order back on whatever the list is now (rows may have changed meanwhile).
      editCoffees((c) => restoreOrder(c, before.nodes.map((n) => n.id)));
      const e = toApiError(err);
      const failure = reorderError(e.code, e.retryAfter, e.field);
      // Every retry with the old list would be refused too (#883). Awaited, so the arrows wait for the new one.
      const reloaded =
        failure.key !== "dash.error.reorderStale" || (await fetchShop({ listed: before.nodes.length, total: before.total }));
      setOrderError(reloaded ? failure : { key: "dash.error.listReload" });
      setMoved(null); // the failure alert says what happened
    } finally {
      setOrdering(false);
    }
  }

  /** `shown`: the rows left after a delete, when it is called before that render. */
  async function loadMore(shown: DashboardShop["coffees"]["nodes"] = shop.coffees.nodes) {
    loadingMore.current = true;
    setMore("loading");
    setRowError(null);
    try {
      const page = await pages.fetchMore(shown);
      // Merge into the list as it is now: coffees deleted meanwhile stay gone.
      editCoffees((c) => pages.merge(c, page), page.nodes.length);
      setMore("idle");
      // The last page removes the button: focus goes to the first coffee it added (#510).
      focusLoadedRow(firstNewRow(shown, pages.merge({ total: 0, nodes: [] }, page).nodes));
    } catch {
      setMore("error");
    } finally {
      loadingMore.current = false;
    }
  }

  function deleted(id: string) {
    listGuard.wrote();
    pages.removed(id);
    setRowError(null);
    editCoffees((list) => withoutCoffee(list, id));
    const next = updateCoffees(latest.current, (list: DashboardShop["coffees"]) => withoutCoffee(list, id));
    latest.current = next;
    // Every listed draft is gone but the server has more: fetch them (#404).
    if (next.state !== "ready" || !next.shop || loadingMore.current) return;
    const { nodes, total } = next.shop.coffees;
    if (emptiedWithMore(nodes.length, total, next.lastPage, DASH_COFFEES_PAGE)) void loadMore(nodes);
  }

  const followers = followerPart(shop.followerCount);
  const reorderable = canReorder(shop.coffees.nodes.length, shop.coffees.total);
  const lastIndex = shop.coffees.nodes.length - 1;
  return (
    <div className="space-y-8">
      {shop.suspended && (
        <p role="status" className="rounded-box bg-white p-4 text-sm font-semibold text-ink ring-2 ring-ink">
          {t(locale, "dash.suspended")}
        </p>
      )}
      <Card as="section" className="flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="min-w-0">
          <SectionTitle ref={shopHeading} tabIndex={-1} className="truncate">
            {shop.name}
          </SectionTitle>
          <p className="text-sm text-muted">
            {shop.city} · <span className="font-mono">/shops/{shop.slug}</span> ·{" "}
            {t(locale, followers.key, { n: followers.n })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            href="/dashboard/shop"
          >
            {t(locale, "dash.editShop")}
          </Button>
          {/* A suspended shop's page is a 404 to everyone, its owner included (#1073). */}
          {!shop.suspended && (
            <Button
              href={`/shops/${shop.slug}`}
              variant="secondary"
            >
              {t(locale, "dash.viewShop")}
            </Button>
          )}
        </div>
      </Card>

      <section aria-labelledby="my-coffees">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <SectionTitle id="my-coffees">
            {t(locale, "dash.coffees")}{" "}
            <span className="text-sm font-normal text-muted">
              {t(locale, "dash.coffeesCount", { n: shop.coffees.total })}
            </span>
          </SectionTitle>
          {canAddCoffee(shop) && (
            <Button
              href="/dashboard/coffees/new"
            >
              {t(locale, "dash.newCoffee")}
            </Button>
          )}
        </div>

        {shop.coffees.total > 1 && (
          <p className="mt-2 text-sm text-muted">
            {t(locale, "dash.orderNote")}
            {!reorderable && ` ${t(locale, "dash.orderLoadAll")}`}
          </p>
        )}
        <p role="status" className="sr-only">
          {moved && t(locale, moved.key, moved.vars)}
        </p>
        {orderError && (
          <div className="mt-2" role="alert">
            <FormError>{t(locale, orderError.key, orderError.vars)}</FormError>
          </div>
        )}

        {shop.coffees.nodes.length === 0 ? (
          // With more on the server the next page is on its way (or "load more" below offers it).
          shop.coffees.total === 0 && (
            <div className="mt-4">
              <Notice>{t(locale, "dash.noCoffees")}</Notice>
            </div>
          )
        ) : (
          <Card as="ul" className="mt-4 divide-y divide-line">
            {shop.coffees.nodes.map((c, i) => {
              const price = fromPrice(c);
              return (
                <li key={c.id} data-row={c.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  {reorderable && (
                    <div className="flex shrink-0 gap-1 sm:flex-col">
                      <button
                        type="button"
                        className={ICON_BUTTON}
                        data-move
                        disabled={i === 0}
                        aria-disabled={ordering || deleting.size > 0 || undefined}
                        onClick={() => void move(i, -1)}
                        aria-label={t(locale, "dash.moveUp", { name: c.name })}
                        title={t(locale, "dash.moveUp", { name: c.name })}
                      >
                        <span aria-hidden="true">↑</span>
                      </button>
                      <button
                        type="button"
                        className={ICON_BUTTON}
                        data-move
                        disabled={i === lastIndex}
                        aria-disabled={ordering || deleting.size > 0 || undefined}
                        onClick={() => void move(i, 1)}
                        aria-label={t(locale, "dash.moveDown", { name: c.name })}
                        title={t(locale, "dash.moveDown", { name: c.name })}
                      >
                        <span aria-hidden="true">↓</span>
                      </button>
                    </div>
                  )}
                  <div className="hidden h-12 w-12 shrink-0 overflow-hidden rounded-box ring-1 ring-line sm:block">
                    {c.imageUrls[0] ? (
                      <Picture src={c.imageUrls[0]} thumb width={48} height={48} alt="" />
                    ) : (
                      <CoffeeTile size="thumb" id={c.id} name={c.name} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={c.isPublished ? "solid" : "soft"}>
                        {t(locale, c.isPublished ? "dash.published" : "dash.draft")}
                      </Badge>
                      {c.takenDown && <Badge tone="danger">{t(locale, "dash.takenDown")}</Badge>}
                      <StockBadge locale={locale} variants={c.variants} />
                      <span className="truncate font-semibold text-ink">{c.name}</span>
                    </div>
                    <p className="mt-1 text-sm text-muted">
                      {c.variants.length === 0
                        ? t(locale, "dash.noVariants")
                        : t(locale, pluralKey("dash.variantsCount", c.variants.length), { n: c.variants.length })}
                      {price !== null && ` · ${t(locale, "dash.from", { price: formatTWD(price) })}`}
                      {engagementParts(c)
                        .map((p) => ` · ${t(locale, p.key, { n: p.n })}`)
                        .join("")}
                    </p>
                    {rowError?.id === c.id && (
                      <div className="mt-2">
                        <FormError>{t(locale, rowError.key, rowError.vars)}</FormError>
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {c.isPublished && !shop.suspended && (
                      <Button href={`/coffees/${c.id}`} variant="quiet" size="sm">
                        {t(locale, "dash.view")}
                      </Button>
                    )}
                    <Button
                      href={`/dashboard/coffees/${c.id}/preview`}
                      variant="quiet" size="sm"
                    >
                      {t(locale, "dash.preview")}
                    </Button>
                    <Button
                      href={`/dashboard/coffees/${c.id}`}
                      variant="secondary" size="sm"
                      data-row-action
                    >
                      {t(locale, "dash.edit")}
                    </Button>
                    {c.isPublished ? (
                      <ConfirmButton
                        question={t(locale, "dash.unpublishConfirm")}
                        confirmLabel={t(locale, "dash.unpublish")}
                        cancelLabel={t(locale, "confirm.cancel")}
                        variant="secondary"
                        busy={pending.has(c.id)}
                        rowToggle
                        onConfirm={() => void toggle(c.id, false).then(() => focusRowToggle(c.id))}
                      >
                        {t(locale, "dash.unpublish")}
                      </ConfirmButton>
                    ) : (
                      <Button
                        data-row-toggle
                        pending={pending.has(c.id)}
                        onClick={() => void toggle(c.id, true).then(() => focusRowToggle(c.id))}
                        size="sm"
                      >
                        {t(locale, "dash.publish")}
                      </Button>
                    )}
                    <DuplicateCoffeeButton coffeeId={c.id} name={c.name} locale={locale} />
                    {!c.isPublished && (
                      <DeleteCoffeeButton
                        coffeeId={c.id}
                        locale={locale}
                        onDeleted={() => deleted(c.id)}
                        onBusy={(busy) => setDeleting((d) => toggleId(d, c.id, busy))}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </Card>
        )}

        {hasMoreCoffees(shop.coffees.nodes.length, shop.coffees.total, lastPage) && (
          <div className="mt-4 flex flex-col items-center gap-2">
            {more === "error" && <FormError>{t(locale, "dash.error.generic")}</FormError>}
            <Button
              type="button"
              pending={more === "loading"}
              onClick={() => void loadMore()}
              variant="secondary"
            >
              {t(locale, more === "loading" ? "dash.loading" : "dash.moreCoffees", {
                n: shop.coffees.total - shop.coffees.nodes.length,
              })}
            </Button>
          </div>
        )}
      </section>

      <CommentFeed
        locale={locale}
        id="recent-comments"
        title="dash.recentComments"
        empty="dash.noRecentComments"
        showAuthor
        fetchPage={fetchComments}
      />
    </div>
  );
}

/** "Sold out" / "Low stock (n)" next to a coffee that needs restocking. */
function StockBadge({ locale, variants }: { locale: Locale; variants: DashboardShop["coffees"]["nodes"][number]["variants"] }) {
  const s = stockStatus(variants);
  if (s.kind === "out") {
    return (
      <Badge tone="danger">{t(locale, "dash.stockOut")}</Badge>
    );
  }
  if (s.kind === "low") {
    return (
      <Badge tone="outline">{t(locale, "dash.stockLow", { n: s.units })}</Badge>
    );
  }
  return null;
}

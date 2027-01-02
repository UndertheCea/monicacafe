"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { focusAfterRemoval, focusIfLost, focusLoadedRow } from "@/components/focusAfterRemoval";
import { reloadChunks } from "@/lib/adminReload";
import { parseSearchParam } from "@/lib/coffeeQuery";
import { fetchNextPage, firstNewRow } from "@/lib/loadMore";
import { ReasonPrompt, ReloadOnStale, type ReasonError } from "@/components/admin/ReasonPrompt";
import { useAuth } from "@/components/auth/AuthProvider";
import { nextLoadKey, submitSearch } from "@/lib/retry";
import { FormError, Notice } from "@/components/dashboard/ui";
import { Badge, Button, Card, Input, Label, SectionTitle } from "@/components/ui";
import { t, type Locale, type MessageKey } from "@/lib/i18n/core";
import {
  appendRows,
  mergeAdminPage,
  nextReloadVersion,
  adminListKey,
  adminTargetName,
  auditActionKey,
  auditReasonMessage,
  auditTargetKey,
  isAdminViewer,
  coffeePreviewHref,
  reportTargetHref,
  shopPageHref,
  searchResultCount,
  staleRowGone,
  withUpdatedRow,
  withoutRow,
  withoutTarget,
  type ReportResolution,
} from "@/lib/moderation";
import {
  ADMIN_PAGE,
  ADMIN_REPORTS,
  ADMIN_SHOPS,
  ADMIN_TAKEN_DOWN_COFFEES,
  ADMIN_USERS,
  AUDIT_LOG,
  RESOLVE_REPORT,
  RESTORE_COFFEE,
  SUSPEND_SHOP,
  SUSPEND_USER,
  UNSUSPEND_SHOP,
  UNSUSPEND_USER,
  type AdminReport,
  type AdminShop,
  type AdminUser,
  type AuditRow,
  type TakenDownCoffee,
} from "@/lib/moderationQueries";
import { formatTaipeiDate } from "@/lib/utils";
import { RetryButton } from "@/components/RetryButton";

/**
 * The moderation screen (#225): open reports with their resolve actions,
 * account and shop search with suspend / reinstate (reason required), and the
 * audit log. Admins only; the API enforces it on every call, this only keeps
 * the screen from showing to anyone else. Seller and buyer text is rendered
 * as text only.
 */
export function AdminScreen({ locale }: { locale: Locale }) {
  const { status, user } = useAuth();
  if (status === "loading") return <Notice>{t(locale, "dash.loading")}</Notice>;
  if (status === "anonymous") {
    return (
      <Notice>
        {t(locale, "admin.forbidden")}{" "}
        <Link href="/login?next=%2Fadmin" className="font-semibold text-ink underline-offset-4 hover:underline">
          {t(locale, "nav.login")}
        </Link>
      </Notice>
    );
  }
  if (!isAdminViewer(user)) return <Notice>{t(locale, "admin.forbidden")}</Notice>;
  return <AdminSections locale={locale} />;
}

function AdminSections({ locale }: { locale: Locale }) {
  // Bumped after every successful moderation action so every list reloads its first page: the audit
  // log (#370), and reports / users / shops, since one action changes rows in the others too
  // (suspending a user suspends their shop; resolving a report suspends or takes down).
  const [auditVersion, setAuditVersion] = useState(0);
  const onModerated = useCallback(() => setAuditVersion(nextReloadVersion), []);
  return (
    <ReloadOnStale.Provider value={onModerated}>
    <div className="space-y-8">
      <ReportsSection locale={locale} onModerated={onModerated} version={auditVersion} />
      <UsersSection locale={locale} onModerated={onModerated} version={auditVersion} />
      <ShopsSection locale={locale} onModerated={onModerated} version={auditVersion} />
      <TakenDownSection locale={locale} onModerated={onModerated} version={auditVersion} />
      <AuditSection locale={locale} version={auditVersion} />
    </div>
    </ReloadOnStale.Provider>
  );
}

// ─── Shared pieces ─────────────────────────────────────────────────────────

type Page<T> = { total: number; nodes: T[] };
type ListState<T> = { state: "loading" } | { state: "error" } | ({ state: "ready" } & Page<T>);

/**
 * A paged admin list: loads the first page whenever fetchPage changes, then "load more". A reload after a
 * moderation action refetches every row shown, so none drops out from under the admin (#856).
 */
function useAdminList<T extends { id: string }>(fetchPage: (offset: number, limit: number) => Promise<Page<T>>, version: number | string = 0) {
  const [list, setList] = useState<ListState<T>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0); // bumped by "Try again" (#437)
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  // Bumped whenever the first page reloads (search, tab); a load-more from an older one is dropped (#366).
  const generation = useRef(0);

  // Rows on screen; 0 while loading (a new search or "Try again"), which reloads one page.
  const shown = useRef(0);
  useEffect(() => {
    shown.current = list.state === "ready" ? list.nodes.length : 0;
  }, [list]);

  useEffect(() => {
    let live = true;
    generation.current += 1;
    const chunks = reloadChunks(shown.current, ADMIN_PAGE).map((c) => fetchPage(c.offset, c.limit));
    const all = Promise.all(chunks).then((pages) => ({
      total: pages[pages.length - 1].total,
      nodes: pages.reduce<T[]>((rows, p) => appendRows(rows, p.nodes), []),
    }));
    all.then(
      (p) => live && (setMoreFailed(false), setList({ state: "ready", ...p })),
      () => live && setList({ state: "error" }),
    );
    return () => {
      live = false;
    };
  }, [fetchPage, version, attempt]);

  async function loadMore() {
    if (list.state !== "ready" || loadingMore) return;
    const gen = generation.current;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      // Skips on past a page of rows already shown, when that many landed at the top meanwhile (#931).
      const p = await fetchNextPage({
        shown: list.nodes,
        pageSize: ADMIN_PAGE,
        fetch: (offset) => fetchPage(offset, ADMIN_PAGE),
        rows: (page: Page<T>) => page.nodes,
        removals: () => 0,
        removed: new Set(),
      });
      setList((cur) => mergeAdminPage(cur, p, gen, generation.current));
      // The last page removes the button: focus goes to the first row it added (#510).
      if (gen === generation.current) focusLoadedRow(firstNewRow(list.nodes, p.nodes));
    } catch {
      // Keep what is shown; the button stays for another try.
      if (gen === generation.current) setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  const update = (fn: (p: Page<T>) => Page<T>) =>
    setList((cur) => (cur.state === "ready" ? { state: "ready", ...fn(cur) } : cur));
  const retry = () => {
    setList({ state: "loading" });
    setAttempt(nextLoadKey);
  };
  return { list, setList, loadMore, loadingMore, moreFailed, update, retry };
}

/** A stale refusal whose row has left the list: its section shows the message the prompt can no longer (#920). */
function useStaleNotice<T extends { id: string }>(list: ListState<T>) {
  const [refused, setRefused] = useState<{ id: string; message: ReasonError } | null>(null);
  const gone = refused !== null && list.state !== "loading" && staleRowGone(refused.id, list.state === "ready" ? list.nodes : null);
  return {
    notice: gone ? refused.message : null,
    refuse: (id: string, message: ReasonError) => setRefused({ id, message }),
    clear: () => setRefused(null),
  };
}

function Section({
  title,
  count,
  notice,
  found = null,
  locale,
  children,
}: {
  title: string;
  count?: number;
  notice?: ReasonError | null;
  /** Rows a submitted search found (`searchResultCount`), read out by a live region kept mounted (#1027). */
  found?: number | null;
  locale: Locale;
  children: ReactNode;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const noticed = notice != null;
  useEffect(() => {
    if (noticed) focusIfLost(heading.current); // the row and its prompt are gone
  }, [noticed]);
  return (
    <Card as="section" aria-labelledby={id} className="p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-baseline gap-3">
        <SectionTitle ref={heading} id={id} tabIndex={-1}>
          {title}
        </SectionTitle>
        {count !== undefined && <span className="text-sm text-muted">{t(locale, "admin.count", { n: count })}</span>}
      </div>
      <p aria-live="polite" className="sr-only">
        {found !== null ? t(locale, "admin.searchFound", { title, n: found }) : ""}
      </p>
      {notice && (
        <div role="alert" className="mb-3">
          <FormError>{t(locale, notice.key, notice.vars)}</FormError>
        </div>
      )}
      {children}
    </Card>
  );
}

function ListBody<T>({
  list,
  empty,
  locale,
  children,
  onMore,
  onRetry,
  loadingMore,
  moreFailed = false,
}: {
  list: ListState<T>;
  empty: MessageKey;
  locale: Locale;
  children: (nodes: T[]) => ReactNode;
  onMore: () => void;
  onRetry: () => void;
  loadingMore: boolean;
  moreFailed?: boolean;
}) {
  if (list.state === "loading") return <p className="text-sm text-muted">{t(locale, "dash.loading")}</p>;
  if (list.state === "error") {
    return (
      <div className="space-y-3">
        <FormError>{t(locale, "admin.loadError")}</FormError>
        <RetryButton locale={locale} size="sm" onRetry={onRetry} />
      </div>
    );
  }
  if (list.nodes.length === 0) return <p className="text-sm text-muted">{t(locale, empty)}</p>;
  return (
    <>
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">{children(list.nodes)}</div>
      {list.nodes.length < list.total && (
        <Button variant="secondary" size="sm" onClick={onMore} pending={loadingMore} className="mt-4">
          {t(locale, "admin.more")}
        </Button>
      )}
      {moreFailed && <FormError>{t(locale, "admin.loadError")}</FormError>}
    </>
  );
}

const thCls = "border-b border-line py-2 pr-4 text-left text-xs font-semibold text-muted";
const tdCls = "border-b border-line py-3 pr-4 align-top";

/**
 * Focus for a row's reason prompt (#405): call the returned function before the
 * prompt closes (cancel, or a confirm that keeps the row) and, once it has
 * closed, focus goes back to the button that opened it, if focus was lost.
 */
function useReturnFocus(open: boolean, trigger: RefObject<HTMLElement | null>) {
  const pending = useRef(false);
  useEffect(() => {
    if (open || !pending.current) return;
    pending.current = false;
    const a = document.activeElement;
    if (!a || a === document.body) trigger.current?.focus();
  }, [open, trigger]);
  return () => {
    pending.current = true;
  };
}

/**
 * Whether one of a list's row actions is in flight: its other row buttons are disabled meanwhile, so no second
 * prompt replaces the first and loses its result (#856). The buttons are enabled again before `run` returns,
 * so focus can move to one (#405).
 */
function useListBusy() {
  const [busy, setBusy] = useState(false);
  async function run<R>(send: () => Promise<R>): Promise<R> {
    setBusy(true);
    try {
      return await send();
    } finally {
      flushSync(() => setBusy(false));
    }
  }
  return { busy, run };
}

function SearchForm({ locale, placeholder, onSearch }: { locale: Locale; placeholder: MessageKey; onSearch: (q: string) => void }) {
  const id = useId();
  const [q, setQ] = useState("");
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        // Cut like the public search (NFKC, ≤ 8 words, ≤ 100 code points) so the API never refuses it (#656).
        onSearch(parseSearchParam(q) ?? "");
      }}
      className="mb-4 flex flex-wrap items-end gap-2"
    >
      <label htmlFor={id} className="sr-only">
        {t(locale, placeholder)}
      </label>
      <Input
        id={id}
        search
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t(locale, placeholder)}
        className="min-w-0 flex-1 basis-60"
      />
      <Button type="submit" variant="secondary">
        {t(locale, "admin.search")}
      </Button>
    </form>
  );
}

const date = (iso: string) => (
  <time dateTime={iso} className="whitespace-nowrap text-xs text-muted">
    {formatTaipeiDate(iso)}
  </time>
);

// ─── Reports ───────────────────────────────────────────────────────────────

function ReportsSection({ locale, onModerated, version }: { locale: Locale; onModerated: () => void; version: number }) {
  const { request } = useAuth();
  const fetchPage = useCallback(
    (offset: number, limit: number) => request(ADMIN_REPORTS, { status: "OPEN", limit, offset }).then((r) => r.reports),
    [request],
  );
  const { list, loadMore, loadingMore, moreFailed, update, retry } = useAdminList(fetchPage, version);
  const [acting, setActing] = useState<{ id: string; action: ReportResolution } | null>(null);
  const { busy, run } = useListBusy();
  const stale = useStaleNotice(list);

  return (
    <Section title={t(locale, "admin.reports")} count={list.state === "ready" ? list.total : undefined} notice={stale.notice} locale={locale}>
      <ListBody list={list} empty="admin.reportsEmpty" locale={locale} onMore={loadMore} onRetry={retry} loadingMore={loadingMore} moreFailed={moreFailed}>
        {(nodes) => (
          <table className="w-full min-w-[40rem] border-collapse text-sm">
            <thead>
              <tr>
                <th className={thCls}>{t(locale, "admin.col.target")}</th>
                <th className={thCls}>{t(locale, "admin.col.reason")}</th>
                <th className={thCls}>{t(locale, "admin.col.reporter")}</th>
                <th className={thCls}>{t(locale, "admin.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {nodes.map((r) => (
                <ReportRow
                  key={r.id}
                  report={r}
                  locale={locale}
                  busy={busy}
                  acting={acting?.id === r.id ? acting.action : null}
                  onAct={(action) => (stale.clear(), setActing({ id: r.id, action }))}
                  onCancel={() => (stale.clear(), setActing(null))}
                  onStale={(message) => stale.refuse(r.id, message)}
                  onResolve={async (action, reason, row) => {
                    const res = await run(() => request(RESOLVE_REPORT, { id: r.id, action, ...(reason ? { reason } : {}) }));
                    focusAfterRemoval(row); // the row goes: keep the admin's place (#405)
                    setActing((cur) => (cur?.id === r.id && cur.action === action ? null : cur));
                    update((p) => withoutTarget(p, r, res.resolveReport.closedCount));
                    onModerated();
                  }}
                />
              ))}
            </tbody>
          </table>
        )}
      </ListBody>
    </Section>
  );
}

/** A shop's name, linked to its public page unless it is suspended (that page is a 404, #1071). */
function ShopName({ shop, locale, className = "" }: { shop: { name: string; slug: string; suspended: boolean }; locale: Locale; className?: string }) {
  const href = shopPageHref(shop);
  if (!href) return <span className={`${className} text-ink`}>{shop.name}</span>;
  return (
    <Link href={href} target="_blank" className={`${className} text-ink underline-offset-4 hover:underline`}>
      {shop.name}
      <span className="sr-only">{t(locale, "common.newTab")}</span>
    </Link>
  );
}

function ReportTarget({ r, locale }: { r: AdminReport; locale: Locale }) {
  let what: ReactNode = <span className="text-muted">{t(locale, "admin.targetGone")}</span>;
  if (r.comment) {
    what = (
      <>
        <span className="line-clamp-3 whitespace-pre-line break-words text-ink">{r.comment.body}</span>
        <span className="block text-xs text-muted">
          {r.comment.user.displayName}
          {r.comment.coffee && <> · {t(locale, "admin.commentOn", { name: r.comment.coffee.name })}</>}
        </span>
      </>
    );
  } else if (r.shop) {
    what = <span className="text-ink">{r.shop.name}</span>;
  } else if (r.coffee) {
    what = (
      <span className="text-ink">
        {r.coffee.name} <span className="text-xs text-muted">· {r.coffee.shop.name}</span>
      </span>
    );
  }
  const href = reportTargetHref(r);
  return (
    <div className="space-y-1">
      <Label as="span" className="block">
        {t(locale, `admin.target.${r.targetType}`)}
      </Label>
      {what}
      {href && (
        <Link href={href} target="_blank" className="block text-xs font-semibold text-ink underline-offset-4 hover:underline">
          {t(locale, "admin.view")}
          <span className="sr-only">{t(locale, "common.newTab")}</span>
        </Link>
      )}
    </div>
  );
}

function ReportRow({
  report: r,
  locale,
  acting,
  busy,
  onAct,
  onCancel,
  onStale,
  onResolve,
}: {
  report: AdminReport;
  locale: Locale;
  acting: ReportResolution | null;
  busy: boolean;
  onAct: (a: ReportResolution) => void;
  onCancel: () => void;
  onStale: (message: ReasonError) => void;
  onResolve: (a: ReportResolution, reason: string, row: HTMLTableRowElement | null) => Promise<void>;
}) {
  const row = useRef<HTMLTableRowElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const back = useReturnFocus(acting !== null, trigger);
  const act = (a: ReportResolution, e: React.MouseEvent<HTMLButtonElement>) => {
    trigger.current = e.currentTarget;
    onAct(a);
  };
  // Every row has the same button text, so each name says which report it acts on (#1009).
  const name = adminTargetName(r);
  const label = (named: MessageKey, unnamed: MessageKey) => (name === null ? t(locale, unnamed) : t(locale, named, { name }));
  return (
    <>
      <tr ref={row} data-row={r.id}>
        <td className={`${tdCls} max-w-xs`}>
          <ReportTarget r={r} locale={locale} />
        </td>
        <td className={tdCls}>
          <span className="block text-ink">{t(locale, `report.reason.${r.reason}`)}</span>
          {r.note && <span className="block whitespace-pre-line break-words text-xs text-muted">{r.note}</span>}
        </td>
        <td className={tdCls}>
          <span className="block text-ink">{r.reporter?.displayName ?? "—"}</span>
          {date(r.createdAt)}
        </td>
        <td className={tdCls}>
          <div data-row-action className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              aria-label={label("admin.dismissNamed", "admin.dismissUnnamed")}
              onClick={(e) => act("DISMISS", e)}
            >
              {t(locale, "admin.dismiss")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              aria-label={label("admin.markActionedNamed", "admin.markActionedUnnamed")}
              onClick={(e) => act("ACTIONED", e)}
            >
              {t(locale, "admin.markActioned")}
            </Button>
            {(r.comment || r.shop || r.coffee) && (
              <Button
                size="sm"
                variant="danger"
                disabled={busy}
                aria-label={label("admin.removeNamed", "admin.removeUnnamed")}
                onClick={(e) => act("REMOVE", e)}
              >
                {t(locale, "admin.remove")}
              </Button>
            )}
          </div>
        </td>
      </tr>
      {acting && (
        <tr>
          <td colSpan={4} className={tdCls}>
            <ReasonPrompt
              key={acting}
              locale={locale}
              required={acting === "REMOVE"}
              onConfirm={(reason) => onResolve(acting, reason, row.current)}
              onCancel={() => (back(), onCancel())}
              onStale={onStale}
            />
          </td>
        </tr>
      )}
    </>
  );
}

// ─── Users and shops ───────────────────────────────────────────────────────

function UsersSection({ locale, onModerated, version }: { locale: Locale; onModerated: () => void; version: number }) {
  const { request } = useAuth();
  const [{ query: search, key: searchKey }, setSearchState] = useState({ query: "", key: 0 });
  const fetchPage = useCallback(
    (offset: number, limit: number) =>
      request(ADMIN_USERS, { ...(search ? { search } : {}), limit, offset }).then((r) => r.adminUsers),
    [request, search],
  );
  const { list, setList, loadMore, loadingMore, moreFailed, update, retry } = useAdminList(fetchPage, adminListKey(searchKey, version));
  const [acting, setActing] = useState<string | null>(null);
  const { busy, run } = useListBusy();
  const stale = useStaleNotice(list);

  return (
    <Section
      title={t(locale, "admin.users")}
      count={list.state === "ready" ? list.total : undefined}
      found={searchResultCount(searchKey, list.state === "ready" ? list.total : undefined)}
      notice={stale.notice}
      locale={locale}
    >
      <p className="mb-3 text-sm text-muted">{t(locale, "admin.suspendUserNote")}</p>
      <SearchForm
        locale={locale}
        placeholder="admin.searchUsers"
        onSearch={(q) => {
          stale.clear();
          setActing(null); // a prompt that came back with the results would take focus from the search (#954)
          setList({ state: "loading" });
          setSearchState((cur) => submitSearch(cur, q)); // the same query again refetches too (#437)
        }}
      />
      <ListBody list={list} empty="admin.noResults" locale={locale} onMore={loadMore} onRetry={retry} loadingMore={loadingMore} moreFailed={moreFailed}>
        {(nodes) => (
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead>
              <tr>
                <th className={thCls}>{t(locale, "admin.col.user")}</th>
                <th className={thCls}>{t(locale, "admin.col.role")}</th>
                <th className={thCls}>{t(locale, "admin.col.status")}</th>
                <th className={thCls}>{t(locale, "admin.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {nodes.map((u) => (
                <SuspendRow
                  key={u.id}
                  rowId={u.id}
                  name={u.displayName}
                  locale={locale}
                  suspended={u.suspended}
                  canAct={u.role !== "ADMIN"}
                  acting={acting === u.id}
                  busy={busy}
                  onAct={() => (stale.clear(), setActing(u.id))}
                  onCancel={() => (stale.clear(), setActing(null))}
                  onStale={(message) => stale.refuse(u.id, message)}
                  onConfirm={async (reason, suspend) => {
                    const r = await run(async () =>
                      !suspend
                        ? (await request(UNSUSPEND_USER, { id: u.id, reason })).unsuspendUser
                        : (await request(SUSPEND_USER, { id: u.id, reason })).suspendUser,
                    );
                    setActing((cur) => (cur === u.id ? null : cur));
                    update((p) => withUpdatedRow<AdminUser>(p, r));
                    onModerated();
                  }}
                  cells={
                    <>
                      <td className={tdCls}>
                        <span className="block text-ink">{u.displayName}</span>
                        <span className="block break-all text-xs text-muted">{u.email}</span>
                      </td>
                      <td className={tdCls}>{t(locale, `admin.role.${u.role}`)}</td>
                    </>
                  }
                />
              ))}
            </tbody>
          </table>
        )}
      </ListBody>
    </Section>
  );
}

function ShopsSection({ locale, onModerated, version }: { locale: Locale; onModerated: () => void; version: number }) {
  const { request } = useAuth();
  const [{ query: search, key: searchKey }, setSearchState] = useState({ query: "", key: 0 });
  const fetchPage = useCallback(
    (offset: number, limit: number) =>
      request(ADMIN_SHOPS, { ...(search ? { search } : {}), limit, offset }).then((r) => r.adminShops),
    [request, search],
  );
  const { list, setList, loadMore, loadingMore, moreFailed, update, retry } = useAdminList(fetchPage, adminListKey(searchKey, version));
  const [acting, setActing] = useState<string | null>(null);
  const { busy, run } = useListBusy();
  const stale = useStaleNotice(list);

  return (
    <Section
      title={t(locale, "admin.shops")}
      count={list.state === "ready" ? list.total : undefined}
      found={searchResultCount(searchKey, list.state === "ready" ? list.total : undefined)}
      notice={stale.notice}
      locale={locale}
    >
      <SearchForm
        locale={locale}
        placeholder="admin.searchShops"
        onSearch={(q) => {
          stale.clear();
          setActing(null); // a prompt that came back with the results would take focus from the search (#954)
          setList({ state: "loading" });
          setSearchState((cur) => submitSearch(cur, q)); // the same query again refetches too (#437)
        }}
      />
      <ListBody list={list} empty="admin.noResults" locale={locale} onMore={loadMore} onRetry={retry} loadingMore={loadingMore} moreFailed={moreFailed}>
        {(nodes) => (
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead>
              <tr>
                <th className={thCls}>{t(locale, "admin.col.shop")}</th>
                <th className={thCls}>{t(locale, "dash.city")}</th>
                <th className={thCls}>{t(locale, "admin.col.status")}</th>
                <th className={thCls}>{t(locale, "admin.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {nodes.map((s) => (
                <SuspendRow
                  key={s.id}
                  rowId={s.id}
                  name={s.name}
                  locale={locale}
                  suspended={s.suspended}
                  canAct
                  acting={acting === s.id}
                  busy={busy}
                  onAct={() => (stale.clear(), setActing(s.id))}
                  onCancel={() => (stale.clear(), setActing(null))}
                  onStale={(message) => stale.refuse(s.id, message)}
                  onConfirm={async (reason, suspend) => {
                    const r = await run(async () =>
                      !suspend
                        ? (await request(UNSUSPEND_SHOP, { id: s.id, reason })).unsuspendShop
                        : (await request(SUSPEND_SHOP, { id: s.id, reason })).suspendShop,
                    );
                    setActing((cur) => (cur === s.id ? null : cur));
                    update((p) => withUpdatedRow<AdminShop>(p, r));
                    onModerated();
                  }}
                  cells={
                    <>
                      <td className={tdCls}>
                        <ShopName shop={s} locale={locale} className="block" />
                        <span className="block font-mono text-xs text-muted">{s.slug}</span>
                      </td>
                      <td className={tdCls}>{s.city}</td>
                    </>
                  }
                />
              ))}
            </tbody>
          </table>
        )}
      </ListBody>
    </Section>
  );
}

/** A user or shop row: its own cells, then status and suspend / reinstate (reason required). */
function SuspendRow({
  rowId,
  name,
  locale,
  cells,
  suspended,
  canAct,
  acting,
  busy,
  onAct,
  onCancel,
  onStale,
  onConfirm,
}: {
  /** `data-row`, so "load more" can focus the first row it added (#510). */
  rowId: string;
  /** The user or shop, for the button's accessible name (#1009). */
  name: string;
  locale: Locale;
  cells: ReactNode;
  suspended: boolean;
  canAct: boolean;
  acting: boolean;
  /** An action in this list is in flight. */
  busy: boolean;
  onAct: () => void;
  onCancel: () => void;
  onStale: (message: ReasonError) => void;
  /** `suspend` is the action the prompt was opened for, not the row's state now: after a stale refusal reloads
   * the row (another admin acted), a second Confirm must not send the opposite action (#652). */
  onConfirm: (reason: string, suspend: boolean) => Promise<void>;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const back = useReturnFocus(acting, trigger);
  const [suspend, setSuspend] = useState(!suspended);
  return (
    <>
      <tr data-row={rowId}>
        {cells}
        <td className={tdCls}>
          <Badge tone={suspended ? "danger" : "soft"}>{t(locale, suspended ? "admin.suspended" : "admin.active")}</Badge>
        </td>
        <td className={tdCls}>
          {canAct && (
            <Button
              ref={trigger}
              size="sm"
              variant={suspended ? "secondary" : "danger"}
              disabled={busy}
              aria-label={t(locale, suspended ? "admin.unsuspendNamed" : "admin.suspendNamed", { name })}
              onClick={() => (setSuspend(!suspended), onAct())}
            >
              {t(locale, suspended ? "admin.unsuspend" : "admin.suspend")}
            </Button>
          )}
        </td>
      </tr>
      {acting && (
        <tr>
          <td colSpan={4} className={tdCls}>
            <ReasonPrompt
              locale={locale}
              required
              onConfirm={(reason) => {
                back(); // takes effect only once the prompt closes (a failure keeps it open)
                return onConfirm(reason, suspend);
              }}
              onCancel={() => (back(), onCancel())}
              onStale={onStale}
            />
          </td>
        </tr>
      )}
    </>
  );
}

// ─── Taken-down coffees ────────────────────────────────────────────────────

/** Coffees under a takedown, each with "Restore" (reason required) (#497). */
function TakenDownSection({ locale, onModerated, version }: { locale: Locale; onModerated: () => void; version: number }) {
  const { request } = useAuth();
  const fetchPage = useCallback(
    (offset: number, limit: number) => request(ADMIN_TAKEN_DOWN_COFFEES, { limit, offset }).then((r) => r.adminTakenDownCoffees),
    [request],
  );
  const { list, loadMore, loadingMore, moreFailed, update, retry } = useAdminList<TakenDownCoffee>(fetchPage, version);
  const [acting, setActing] = useState<string | null>(null);
  const { busy, run } = useListBusy();
  const stale = useStaleNotice(list);

  return (
    <Section title={t(locale, "admin.takenDown")} count={list.state === "ready" ? list.total : undefined} notice={stale.notice} locale={locale}>
      <p className="mb-4 text-sm text-muted">{t(locale, "admin.takenDownNote")}</p>
      <ListBody list={list} empty="admin.takenDownEmpty" locale={locale} onMore={loadMore} onRetry={retry} loadingMore={loadingMore} moreFailed={moreFailed}>
        {(nodes) => (
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead>
              <tr>
                <th className={thCls}>{t(locale, "admin.col.coffee")}</th>
                <th className={thCls}>{t(locale, "admin.col.shop")}</th>
                <th className={thCls}>{t(locale, "admin.col.date")}</th>
                <th className={thCls}>{t(locale, "admin.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {nodes.map((c) => (
                <TakenDownRow
                  key={c.id}
                  coffee={c}
                  locale={locale}
                  acting={acting === c.id}
                  busy={busy}
                  onAct={() => (stale.clear(), setActing(c.id))}
                  onCancel={() => (stale.clear(), setActing(null))}
                  onStale={(message) => stale.refuse(c.id, message)}
                  onConfirm={async (reason, row) => {
                    await run(() => request(RESTORE_COFFEE, { id: c.id, reason }));
                    focusAfterRemoval(row); // the row goes: keep the admin's place (#405)
                    setActing((cur) => (cur === c.id ? null : cur));
                    update((p) => withoutRow(p, c.id));
                    onModerated();
                  }}
                />
              ))}
            </tbody>
          </table>
        )}
      </ListBody>
    </Section>
  );
}

function TakenDownRow({
  coffee: c,
  locale,
  acting,
  busy,
  onAct,
  onCancel,
  onStale,
  onConfirm,
}: {
  coffee: TakenDownCoffee;
  locale: Locale;
  acting: boolean;
  busy: boolean;
  onAct: () => void;
  onCancel: () => void;
  onStale: (message: ReasonError) => void;
  onConfirm: (reason: string, row: HTMLTableRowElement | null) => Promise<void>;
}) {
  const row = useRef<HTMLTableRowElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const back = useReturnFocus(acting, trigger);
  return (
    <>
      <tr ref={row} data-row={c.id}>
        {/* A taken-down coffee is a draft with no public page: its name opens the preview, which admins may see. */}
        <td className={`${tdCls} max-w-xs break-words`}>
          <Link href={coffeePreviewHref(c.id)} target="_blank" className="text-ink underline-offset-4 hover:underline">
            {c.name}
            <span className="sr-only">{t(locale, "common.newTab")}</span>
          </Link>
        </td>
        <td className={tdCls}>
          <ShopName shop={c.shop} locale={locale} />
        </td>
        <td className={tdCls}>{c.takenDownAt ? date(c.takenDownAt) : "—"}</td>
        <td className={tdCls}>
          <div data-row-action>
            <Button
              ref={trigger}
              size="sm"
              variant="secondary"
              disabled={busy}
              aria-label={t(locale, "admin.restoreNamed", { name: c.name })}
              onClick={onAct}
            >
              {t(locale, "admin.restore")}
            </Button>
          </div>
        </td>
      </tr>
      {acting && (
        <tr>
          <td colSpan={4} className={tdCls}>
            <ReasonPrompt
              locale={locale}
              required
              onConfirm={(reason) => onConfirm(reason, row.current)}
              onCancel={() => (back(), onCancel())}
              onStale={onStale}
            />
          </td>
        </tr>
      )}
    </>
  );
}

// ─── Audit log ─────────────────────────────────────────────────────────────

function AuditSection({ locale, version }: { locale: Locale; version: number }) {
  const { request } = useAuth();
  const fetchPage = useCallback(
    (offset: number, limit: number) => request(AUDIT_LOG, { limit, offset }).then((r) => r.auditLog),
    [request],
  );
  const { list, loadMore, loadingMore, moreFailed, retry } = useAdminList<AuditRow>(fetchPage, version);

  return (
    <Section title={t(locale, "admin.audit")} count={list.state === "ready" ? list.total : undefined} locale={locale}>
      <ListBody list={list} empty="admin.auditEmpty" locale={locale} onMore={loadMore} onRetry={retry} loadingMore={loadingMore} moreFailed={moreFailed}>
        {(nodes) => (
          <table className="w-full min-w-[40rem] border-collapse text-sm">
            <thead>
              <tr>
                <th className={thCls}>{t(locale, "admin.col.date")}</th>
                <th className={thCls}>{t(locale, "admin.col.action")}</th>
                <th className={thCls}>{t(locale, "admin.col.target")}</th>
                <th className={thCls}>{t(locale, "admin.col.reason")}</th>
                <th className={thCls}>{t(locale, "admin.col.actor")}</th>
              </tr>
            </thead>
            <tbody>
              {nodes.map((e) => (
                <tr key={e.id}>
                  <td className={tdCls}>{date(e.createdAt)}</td>
                  <td className={`${tdCls} text-ink`}>{auditLabel(locale, e.action)}</td>
                  <td className={tdCls}>
                    <span className="block text-ink">{auditTarget(locale, e.targetType)}</span>
                    <span className="block font-mono text-xs text-muted">{e.targetId.slice(0, 8)}</span>
                  </td>
                  <td className={`${tdCls} max-w-xs whitespace-pre-line break-words text-ink`}>{auditReason(locale, e.action, e.reason) || "—"}</td>
                  <td className={tdCls}>{e.actor?.displayName ?? <span className="text-muted">{t(locale, "admin.cli")}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ListBody>
    </Section>
  );
}

/** The audit action's label; an action this build doesn't know shows as sent. */
function auditLabel(locale: Locale, action: string): string {
  const key = auditActionKey(action);
  return key ? t(locale, key) : action;
}

/** The stored reason, translated when the server wrote it (#1101). */
function auditReason(locale: Locale, action: string, reason: string | null): string | null {
  const m = reason ? auditReasonMessage(action, reason) : null;
  return m ? t(locale, m.key, m.vars) : reason;
}

function auditTarget(locale: Locale, type: string): string {
  const key = auditTargetKey(type);
  return key ? t(locale, key) : type;
}

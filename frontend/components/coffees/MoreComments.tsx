"use client";

import { useEffect, useState } from "react";
import { COFFEE_COMMENTS, type CommentData } from "@/lib/api";
import { COMMENTS_PAGE, appendComments, fetchedPageSize, firstPageShifted, hasMoreComments, lastPageSize, loadedComments, withLoadedComments } from "@/lib/comments";
import { query } from "@/lib/graphql";
import { t, type Locale } from "@/lib/i18n/dict";
import { CommentItem } from "./CommentItem";
import { Button } from "@/components/ui";
import { focusLoadedRow } from "@/components/focusAfterRemoval";
import { firstNewRow } from "@/lib/loadMore";

/**
 * Comments after the server-rendered first page. Fetches anonymously (comments
 * are public) and appends each page below the first.
 */
export function MoreComments({
  coffeeId,
  coffeePublished,
  first,
  total,
  locale,
}: {
  coffeeId: string;
  coffeePublished: boolean;
  first: CommentData[];
  total: number;
  locale: Locale;
}) {
  const [extra, setExtra] = useState<CommentData[]>([]);
  // null until a page is fetched here: the first page's size is read from props (#403).
  const [lastPage, setLastPage] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // A refresh after posting puts a new comment on top of the first page and
  // pushes its last row out, a row never fetched below it (#475): the loaded
  // pages are dropped and fetched again: every comment that was on screen, plus the new ones.
  const [prevFirst, setPrevFirst] = useState(first);
  const [reload, setReload] = useState({ gen: 0, want: 0 });
  if (prevFirst !== first) {
    setPrevFirst(first);
    if (firstPageShifted(prevFirst, first, extra)) {
      setReload((r) => ({ gen: r.gen + 1, want: appendComments(first, appendComments(prevFirst, extra)).length }));
      setExtra([]);
      setLastPage(null);
    }
  }

  // Drop rows the server-rendered page now shows itself (after a refresh).
  // The next offset is what's on screen: a deleted row leaves both the screen
  // and the server's ordering, so nothing is skipped.
  const shown = appendComments(first, extra);
  const more = shown.slice(first.length);

  // Back / forward remounts the page and drops this state, so the count on screen lives in history.state
  // (merged, so Next's own keys stay) and is fetched again on mount.
  useEffect(() => {
    const want = Math.max(loadedComments(window.history.state, coffeeId), reload.want);
    if (want <= first.length) return;
    let live = true;
    (async () => {
      try {
        let rows: CommentData[] = [];
        let last = COMMENTS_PAGE;
        while (live && first.length + rows.length < want && last >= COMMENTS_PAGE) {
          const offset = first.length + rows.length;
          const limit = Math.min(COMMENTS_PAGE, want - offset);
          const r = await query(COFFEE_COMMENTS, { id: coffeeId, limit, offset });
          const page = r.coffee?.comments ?? [];
          rows = appendComments(rows, page);
          last = fetchedPageSize(page.length, limit); // a smaller ask answered in full isn't the end (#668)
          if (page.length === 0) break;
        }
        if (live && rows.length > 0) {
          setExtra((prev) => appendComments(prev, rows));
          setLastPage(last);
        }
      } catch {
        /* the button still loads the rest */
      }
    })();
    return () => {
      live = false;
    };
    // A new first page that shifted is a `reload`; one that didn't needs nothing fetched.
  }, [coffeeId, first.length, reload]);

  async function loadMore() {
    setBusy(true);
    setFailed(false);
    try {
      const r = await query(COFFEE_COMMENTS, { id: coffeeId, limit: COMMENTS_PAGE, offset: shown.length });
      const page = r.coffee?.comments ?? [];
      setExtra((prev) => appendComments(prev, page));
      setLastPage(page.length);
      // The last page removes the button: focus goes to the first comment it added (#510).
      focusLoadedRow(firstNewRow(shown, page));
      try {
        window.history.replaceState(
          withLoadedComments(window.history.state, coffeeId, appendComments(shown, page).length),
          "",
        );
      } catch {
        /* history can be locked down: Back just starts from the first page */
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {more.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {more.map((c) => (
            <CommentItem
              key={c.id}
              comment={c}
              coffeePublished={coffeePublished}
              locale={locale}
              onDeleted={(id) => setExtra((prev) => prev.filter((x) => x.id !== id))}
            />
          ))}
        </ul>
      )}
      {hasMoreComments(shown.length, total, lastPageSize(lastPage, first.length)) && (
        <div className="border-t border-line p-3 text-center">
          <Button
            type="button"
            onClick={() => void loadMore()}
            pending={busy}
            variant="secondary"
          >
            {busy ? t(locale, "comments.loadingMore") : t(locale, "comments.more")}
          </Button>
          {failed && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {t(locale, "comments.moreError")}
            </p>
          )}
        </div>
      )}
    </>
  );
}

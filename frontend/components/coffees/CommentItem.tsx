import type { CommentData } from "@/lib/api";
import { commentAuthorName } from "@/lib/comments";
import { t, type Locale } from "@/lib/i18n/core";
import { formatTaipeiDate } from "@/lib/utils";
import { AuthorBadge } from "./AuthorBadge";
import { CommentBody } from "./CommentBody";
import { DeleteCommentButton } from "./CommentForm";
import { ReportButton } from "@/components/ReportButton";

/** One comment row; used by the server-rendered first page and by "load more". */
export function CommentItem({
  comment: c,
  coffeePublished,
  locale,
  onDeleted,
}: {
  comment: CommentData;
  /** Edits are allowed only while the coffee is published. */
  coffeePublished: boolean;
  locale: Locale;
  onDeleted?: (id: string) => void;
}) {
  return (
    <li data-row={c.id} className="p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span>
          <AuthorName user={c.user} locale={locale} />
          <AuthorBadge comment={c} locale={locale} />
        </span>
        <span data-row-action className="flex items-baseline gap-3">
          <ReportButton targetType="COMMENT" targetId={c.id} authorId={c.user.id} locale={locale} />
          <DeleteCommentButton commentId={c.id} authorId={c.user.id} locale={locale} onDeleted={onDeleted} />
          <time dateTime={c.createdAt} className="text-xs text-muted">
            {formatTaipeiDate(c.createdAt)}
          </time>
        </span>
      </div>
      <CommentBody comment={c} coffeePublished={coffeePublished} locale={locale} />
    </li>
  );
}

function AuthorName({ user, locale }: { user: { displayName: string }; locale: Locale }) {
  const n = commentAuthorName(user);
  if ("name" in n) return <span className="font-semibold text-ink">{n.name}</span>;
  return <span className="font-semibold text-muted">{t(locale, n.key)}</span>;
}

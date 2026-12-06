"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { nextLoadKey, ownStateAfterLoad, ownStateOnStatus, ownValueOnStatus, toggleEnabled, type OwnStateLoad } from "@/lib/retry";
import { useAuth } from "@/components/auth/AuthProvider";
import { FOLLOW_SHOP, SHOP_FOLLOWED, UNFOLLOW_SHOP } from "@/lib/api";
import { rateLimitMessage } from "@/lib/errors";
import { followControl, settleFollow, toggleFollow, type FollowState } from "@/lib/follows";
import { toApiError } from "@/lib/graphql";
import { t, type Locale, type MessageKey } from "@/lib/i18n/core";
import { loginHrefFrom } from "@/lib/navMenu";
import { Button } from "@/components/ui";
import { RetryButton } from "@/components/RetryButton";

/**
 * "追蹤 / Follow" toggle with the follower count. Like SaveButton, the page is
 * rendered anonymously, so the viewer's own state is fetched once signed in;
 * the toggle is optimistic and rolls back if the API refuses. The shop's owner
 * sees only the count.
 */
export function FollowButton({
  shopId,
  slug,
  followerCount,
  locale,
}: {
  shopId: string;
  slug: string;
  followerCount: number;
  locale: Locale;
}) {
  const { status, user, request } = useAuth();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<FollowState>({ following: false, count: followerCount });
  const [load, setLoad] = useState<OwnStateLoad>("loading");
  const [loadKey, setLoadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: MessageKey; vars?: Record<string, number> } | null>(null);
  const control = followControl(status, user?.shop?.id, shopId);

  useEffect(() => {
    if (status !== "authenticated") return;
    let live = true;
    request(SHOP_FOLLOWED, { slug })
      .then((r) => {
        if (live && r.shop) setState({ following: r.shop.isFollowed, count: r.shop.followerCount });
      })
      .then(
        () => live && setLoad(ownStateAfterLoad(true)),
        // Not knowing the viewer's state, the toggle would guess; offer "Try again" instead (#443).
        () => live && setLoad(ownStateAfterLoad(false)),
      );
    return () => {
      live = false;
    };
  }, [status, request, slug, loadKey]);
  // Signed out (in this tab or another): forget "ready" so a later sign-in waits for its own fetch (#470).
  const settled = ownStateOnStatus(load, status);
  if (settled !== load) setLoad(settled);
  // ...and drop the previous viewer's following flag and count (#640).
  const anon: FollowState = { following: false, count: followerCount };
  const own = ownValueOnStatus(state, anon, status);
  if (own.following !== state.following || own.count !== state.count) setState(own);

  const count = (
    <span className="text-xs font-normal text-muted">{t(locale, "follow.count", { n: state.count })}</span>
  );

  if (control !== "toggle") {
    return (
      <p className="mt-3 flex flex-wrap items-center gap-3">
        {control === "login" && (
          <Button href={loginHrefFrom(pathname, search)} variant="secondary">
            <span aria-hidden>＋</span> {t(locale, "follow.loginToFollow")}
          </Button>
        )}
        {count}
      </p>
    );
  }

  async function onToggle() {
    if (!toggleEnabled(load, busy)) return; // aria-disabled keeps focus on the button, so guard here (#423)
    const before = state;
    const guess = toggleFollow(state, !state.following);
    setState(guess);
    setBusy(true);
    setError(null);
    try {
      const result = guess.following
        ? (await request(FOLLOW_SHOP, { id: shopId })).followShop
        : (await request(UNFOLLOW_SHOP, { id: shopId })).unfollowShop;
      setState(settleFollow(guess, result));
    } catch (err) {
      setState(before);
      const e = toApiError(err);
      setError(e.code === "RATE_LIMITED" ? rateLimitMessage(e.retryAfter) : { key: "follow.error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      <p className="flex flex-wrap items-center gap-3">
        <Button
          ref={toggleRef}
          onClick={onToggle}
          aria-disabled={!toggleEnabled(load, busy)}
          className={toggleEnabled(load, busy) ? undefined : "opacity-50"}
          aria-pressed={state.following}
          variant={state.following ? "secondary" : "primary"}
        >
          <span aria-hidden>{state.following ? "✓" : "＋"}</span>
          {t(locale, state.following ? "follow.following" : "follow.follow")}
        </Button>
        {count}
      </p>
      {load === "failed" && (
        <p role="alert" className="mt-2 flex flex-wrap items-center gap-3 text-sm text-danger">
          {t(locale, "follow.loadError")}
          <RetryButton
            locale={locale}
            focusTo={toggleRef}
            onRetry={() => {
              setLoad("loading");
              setLoadKey(nextLoadKey);
            }}
          />
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {t(locale, error.key, error.vars)}
        </p>
      )}
    </div>
  );
}

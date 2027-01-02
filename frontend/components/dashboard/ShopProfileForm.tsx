"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { MY_SHOP_PROFILE, UPDATE_SHOP, type EditableShop } from "@/lib/dashboard/queries";
import { keepShopOnFailedReload, omitFields } from "@/lib/dashboard/editorState";
import { mergeSavedDraft } from "@/lib/dashboard/draftMerge";
import { followShop, shopBoxes } from "@/lib/dashboard/shopDraft";
import {
  LIMITS,
  inTaiwan,
  parseCoords,
  invalidCoord,
  shopProfileDirty,
  shopProfilePatch,
  shopProfileProblem,
  type ShopProfile,
  type ShopProfileProblem,
} from "@/lib/dashboard/validate";
import { mapControlLabels } from "@/lib/mapControls";
import { toApiError } from "@/lib/graphql";
import { dashWriteError } from "@/lib/dashboard/writeError";
import { t, type Locale, type MessageKey } from "@/lib/i18n/core";
import { nextLoadKey } from "@/lib/retry";
import { unchangedSinceSend } from "@/lib/savedStatus";
import { useLatest } from "./useLatest";
import { ShopImages } from "./ShopImages";
import { SignInAgain } from "./SignInAgain";
import { useSellerSession, useUnsavedChanges } from "./useSellerSession";
import { focusIfLost } from "@/components/focusAfterRemoval";
import { LoginNeeded, LoadFailed, Notice } from "./ui";
import { Button, Card, Field, Input, SectionTitle, Textarea, useFormErrors } from "@/components/ui";
import { FormSummary, fieldMessage } from "@/components/FormSummary";
import { placeError } from "@/lib/formErrors";
import { isContactInfoError } from "@/lib/moderation";
import { shopNameErrorKey, textInputErrorKey } from "@/lib/textInput";
import { FIELD_LABEL } from "@/lib/ui";
import { parseMapsLink } from "@/lib/directions";

// Leaflet touches `window`; load the picker on the client only.
const LocationPicker = dynamic(() => import("./LocationPicker").then((m) => m.LocationPicker), { ssr: false });

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; shop: EditableShop | null };

const PROBLEM_KEY: Record<ShopProfileProblem, MessageKey> = {
  required: "dash.error.required",
  name: "shop.error.name",
  description: "shop.error.description",
  city: "shop.error.city",
  coords: "shop.error.coords",
};

type ShopField = "name" | "city" | "description" | "lat" | "lng";
const ORDER: readonly ShopField[] = ["name", "city", "description", "lat", "lng"];
/** Where each client-side problem is shown. A half-filled pair can't happen (parseCoords calls it invalid). */
const PROBLEM_FIELD: Record<ShopProfileProblem, ShopField> = {
  required: "name",
  name: "name",
  description: "description",
  city: "city",
  coords: "lat",
};
/** The API's `field` for a refused updateShop → the message to show (the field itself is the form's own name). */
const API_KEY: Partial<Record<string, MessageKey>> = {
  name: "shop.error.name",
  city: "shop.error.city",
  description: "shop.error.description",
  lat: "shop.error.coords",
  lng: "shop.error.coords",
};

const profileOf = (s: EditableShop): ShopProfile => ({
  name: s.name,
  description: s.description,
  city: s.city,
  lat: s.lat,
  lng: s.lng,
});

export function ShopProfileForm({ locale }: { locale: Locale }) {
  const { status, view, user, request } = useSellerSession();
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const loadShop = useCallback(async (): Promise<Load> => {
    try {
      const r = await request(MY_SHOP_PROFILE);
      return { state: "ready", shop: r.me?.shop ?? null };
    } catch {
      return { state: "error" };
    }
  }, [request]);

  // Fetch on sign-in; setState happens in the promise callback, and a stale
  // response (status changed meanwhile) is dropped. It runs again after signing in
  // inline: a failure then keeps the editor and what was typed (#938).
  const [reloadFailed, setReloadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // bumped by "Try again" (#452)
  useEffect(() => {
    if (status !== "authenticated") return;
    let live = true;
    void loadShop().then((l) => {
      if (!live) return;
      setReloadFailed(l.state === "error");
      setLoad((cur) => keepShopOnFailedReload(cur, l));
    });
    return () => {
      live = false;
    };
  }, [status, loadShop, attempt]);

  // A successful retry removes the reload alert and its button: keep focus on the page (#920).
  const editor = useRef<HTMLDivElement>(null);
  const retriedReload = useRef(false);
  useEffect(() => {
    if (reloadFailed || !retriedReload.current) return;
    retriedReload.current = false;
    focusIfLost(editor.current);
  }, [reloadFailed]);

  if (view === "loading") return <Notice>{t(locale, "dash.loading")}</Notice>;
  if (view === "login") return <LoginNeeded locale={locale} next="/dashboard/shop" />;
  if (load.state === "loading") return <Notice>{t(locale, "dash.loading")}</Notice>;
  if (load.state === "error") {
    const retry = () => {
      setLoad({ state: "loading" });
      setAttempt(nextLoadKey);
    };
    return <LoadFailed locale={locale} onRetry={retry} />;
  }
  if (!load.shop) {
    return (
      <Notice>
        <Link href="/dashboard" className="font-semibold text-ink underline-offset-4 hover:underline">
          {t(locale, "dash.openTitle")}
        </Link>
      </Notice>
    );
  }
  // Each part merges only the fields it saved into the CURRENT shop (#665).
  const onSaved = (fields: Partial<EditableShop>) =>
    setLoad((cur) => (cur.state === "ready" && cur.shop ? { state: "ready", shop: { ...cur.shop, ...fields } } : cur));
  // Session ended with the page open (#228): keep the editor (and what was
  // typed) mounted but disabled under an inline sign-in.
  const locked = view === "locked";
  return (
    <div ref={editor} tabIndex={-1} className="space-y-6">
      <SignInAgain locked={locked} locale={locale} email={user?.email} />
      {reloadFailed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-danger">
          <span>{t(locale, "cf.reloadFailed")}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={locked}
            onClick={() => {
              retriedReload.current = true;
              setAttempt(nextLoadKey);
            }}
          >
            {t(locale, "cf.reloadRetry")}
          </Button>
        </div>
      )}
      <fieldset disabled={locked} className="m-0 min-w-0 space-y-6 border-0 p-0">
        <ShopImages shop={load.shop} locale={locale} onSaved={onSaved} />
        <ProfileEditor key={load.shop.id} shop={load.shop} locale={locale} onSaved={onSaved} />
      </fieldset>
    </div>
  );
}

function ProfileEditor({
  shop,
  locale,
  onSaved,
}: {
  shop: EditableShop;
  locale: Locale;
  onSaved: (s: Partial<EditableShop>) => void;
}) {
  const { request } = useAuth();
  const [name, setName] = useState(shop.name);
  const [description, setDescription] = useState(shop.description);
  const [city, setCity] = useState(shop.city);
  const [lat, setLat] = useState(() => shopBoxes(shop).lat);
  const [lng, setLng] = useState(() => shopBoxes(shop).lng);
  // The stored values the boxes were last synced with. When a reload brings new ones, untouched boxes follow
  // them and edited ones stay (#947), so Save can't undo a change made on another device.
  const [synced, setSynced] = useState(() => profileOf(shop));
  const stored = profileOf(shop);
  if ((Object.keys(stored) as (keyof ShopProfile)[]).some((k) => stored[k] !== synced[k])) {
    const next = followShop({ name, description, city, lat, lng }, synced, stored);
    setSynced(stored);
    setName(next.name);
    setDescription(next.description);
    setCity(next.city);
    setLat(next.lat);
    setLng(next.lng);
  }
  // A pasted Google Maps link fills lat / lng (#566); only the point is kept, the link itself is never sent.
  const [mapsLink, setMapsLink] = useState("");
  const [busy, setBusy] = useState(false);
  const fe = useFormErrors<ShopField>("shop-profile", ORDER);
  const [saved, setSaved] = useState(false);

  const latest = useLatest({ name, description, city, lat, lng });

  const coords = useMemo(() => parseCoords(lat, lng), [lat, lng]);
  const picked = typeof coords === "object" ? coords : null;
  const draft: ShopProfile = {
    name,
    description,
    city,
    lat: picked?.lat ?? null,
    lng: picked?.lng ?? null,
  };
  const patch = shopProfilePatch(stored, draft);
  const dirty = shopProfileDirty(stored, draft, lat, lng); // half-typed coordinates count (#1097)
  useUnsavedChanges(dirty && !busy, t(locale, "dash.unsavedConfirm"));
  const outsideTaiwan = picked !== null && !inTaiwan(picked);
  const fromLink = mapsLink.trim() ? parseMapsLink(mapsLink) : null;
  const linkStatus = !mapsLink.trim() ? null : fromLink === "short" ? "short" : fromLink ? "set" : "none";
  const onMapsLink = (v: string) => {
    setMapsLink(v);
    const c = v.trim() ? parseMapsLink(v) : null;
    if (c && c !== "short") {
      setLat(String(c.lat));
      setLng(String(c.lng));
      edited("lat");
      fe.clearField("lng");
    }
  };
  const edited = (f: ShopField) => {
    setSaved(false);
    fe.clearField(f);
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    const badCoord = invalidCoord(lat, lng);
    if (badCoord) return fe.failField(badCoord, { key: "shop.error.coords" });
    const problem = shopProfileProblem(draft);
    if (problem) {
      // "required" is the name or the city, whichever is blank.
      const field = problem === "required" && name.trim() ? "city" : PROBLEM_FIELD[problem];
      return fe.failField(field, { key: PROBLEM_KEY[problem] });
    }
    if (!dirty || busy) return; // aria-disabled, not disabled, keeps focus on the button after saving (#641)
    const sent = { name, description, city, lat, lng };
    setBusy(true);
    fe.clear();
    try {
      const r = await request(UPDATE_SHOP, { id: shop.id, input: patch });
      // Show the server's copy, except in boxes typed into while saving (#617).
      const server = profileOf(r.updateShop);
      const shown = mergeSavedDraft(latest.current, sent, shopBoxes(server));
      setSynced(server);
      setName(shown.name);
      setDescription(shown.description);
      setCity(shown.city);
      setLat(shown.lat);
      setLng(shown.lng);
      onSaved(omitFields(r.updateShop, ["logoUrl", "bannerUrl"])); // the image slots own those (#665)
      setSaved(unchangedSinceSend(latest.current, sent)); // not beside text typed while saving (#901)
    } catch (err) {
      const e2 = toApiError(err);
      let key = e2.code === "BAD_USER_INPUT" ? API_KEY[e2.field ?? ""] : undefined;
      // A text field the length can't explain holds invisible characters (#341).
      const text = { name, city, description }[e2.field as "name" | "city" | "description"];
      if (key && e2.field === "name") {
        key = shopNameErrorKey(name, LIMITS.shopName);
      } else if (key && text !== undefined) {
        key = textInputErrorKey(text, LIMITS[e2.field === "city" ? "city" : "shopDescription"], key);
      }
      const blocked = dashWriteError(e2.code, e2.retryAfter);
      fe.fail(
        blocked
          ? { fields: {}, form: blocked }
          : isContactInfoError(e2.code)
          ? placeError(e2.field ?? "description", { key: "contact.error" }, ORDER)
          : key
          ? placeError(e2.field, { key }, ORDER)
          : { fields: {}, form: { key: "dash.error.generic" } },
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <FormSummary formId="shop-profile" locale={locale} errors={fe.errors} order={ORDER} />
      <Card as="section" className="grid gap-4 p-6 sm:grid-cols-2">
        <Field id={fe.id("name")} label={`${t(locale, "dash.shopName")} *`} error={fieldMessage(locale, fe.errors, "name")}>
          {(p) => (
            <Input
              autoComplete="off"
              {...p}
              value={name}
              onChange={(e) => (setName(e.target.value), edited("name"))}
              required
            />
          )}
        </Field>
        <Field id={fe.id("city")} label={`${t(locale, "dash.city")} *`} error={fieldMessage(locale, fe.errors, "city")}>
          {(p) => (
            <Input
              autoComplete="off"
              {...p}
              value={city}
              onChange={(e) => (setCity(e.target.value), edited("city"))}
              required
              placeholder={t(locale, "dash.cityPlaceholder")}
            />
          )}
        </Field>
        <Field
          id={fe.id("description")}
          label={t(locale, "dash.description")}
          hint={t(locale, "contact.hint")}
          error={fieldMessage(locale, fe.errors, "description")}
          className="sm:col-span-2"
        >
          {(p) => (
            <Textarea
              {...p}
              value={description}
              onChange={(e) => (setDescription(e.target.value), edited("description"))}
              rows={5}
            />
          )}
        </Field>
        <p className="text-xs text-muted sm:col-span-2">
          {t(locale, "shop.slugFixed")}
          <span className="block font-mono">/shops/{shop.slug}</span>
        </p>
      </Card>

      <Card as="section" className="space-y-4 p-6">
        <div>
          <SectionTitle>{t(locale, "shop.location")}</SectionTitle>
          <p className="mt-1 text-sm text-muted">{t(locale, "shop.locationHint")}</p>
          <p className="mt-1 text-sm text-muted">{t(locale, "shop.locationPublic")}</p>
        </div>
        <label className={FIELD_LABEL}>
          {t(locale, "shop.mapsLink")}
          <Input
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            value={mapsLink}
            onChange={(e) => onMapsLink(e.target.value)}
            aria-describedby="shop-maps-link-hint shop-maps-link-status"
            className="mt-1"
          />
        </label>
        <p id="shop-maps-link-hint" className="-mt-2 text-xs text-muted">{t(locale, "shop.mapsLinkHint")}</p>
        <p
          id="shop-maps-link-status"
          role="status"
          className={`-mt-2 text-sm ${linkStatus === "set" ? "text-ink" : "text-danger"} ${linkStatus ? "" : "sr-only"}`}
        >
          {linkStatus === "set"
            ? t(locale, "shop.mapsLinkSet")
            : linkStatus === "short"
              ? t(locale, "shop.mapsLinkShort")
              : linkStatus === "none"
                ? t(locale, "shop.mapsLinkNone")
                : ""}
        </p>
        <LocationPicker
          value={picked}
          onPick={(c) => {
            setLat(String(c.lat));
            setLng(String(c.lng));
            setSaved(false);
            fe.clearField("lat");
            fe.clearField("lng");
          }}
          ariaLabel={t(locale, "shop.mapAria")}
          pinLabel={t(locale, "dash.pinLabel")}
          loadingLabel={t(locale, "map.loading")}
          failedLabel={t(locale, "shop.mapLoadFailed")}
          twoFingersLabel={t(locale, "map.twoFingers")}
          controlLabels={mapControlLabels(locale)}
        />
        <div className="grid grid-cols-2 gap-4">
          <label className={FIELD_LABEL}>
            {t(locale, "shop.lat")}
            <Input
              autoComplete="off"
              {...fe.control("lat")}
              inputMode="decimal"
              value={lat}
              onChange={(e) => (setLat(e.target.value), edited("lat"))}
              className="mt-1"
            />
          </label>
          <label className={FIELD_LABEL}>
            {t(locale, "shop.lng")}
            <Input
              autoComplete="off"
              {...fe.control("lng")}
              inputMode="decimal"
              value={lng}
              onChange={(e) => (setLng(e.target.value), edited("lng"))}
              className="mt-1"
            />
          </label>
        </div>
        {(fe.errors.fields.lat || fe.errors.fields.lng) ? (
          <p id={`${fe.id(fe.errors.fields.lat ? "lat" : "lng")}-error`} className="text-sm text-danger">
            {fieldMessage(locale, fe.errors, fe.errors.fields.lat ? "lat" : "lng")}
          </p>
        ) : (
          coords === "invalid" &&
          lat.trim() !== "" &&
          lng.trim() !== "" && <p className="text-sm text-danger">{t(locale, "shop.error.coords")}</p>
        )}
        {outsideTaiwan && (
          <Card as="p" role="status" className="px-3 py-2 text-sm text-ink">
            {t(locale, "shop.outsideTaiwan")}
          </Card>
        )}
        {shop.lat !== null && coords === "empty" && (
          <p className="text-xs text-muted">{t(locale, "shop.cantClear")}</p>
        )}
      </Card>

      <div className="flex flex-wrap items-center gap-4">
        <Button
          type="submit"
          pending={busy}
          aria-disabled={!dirty}
          className={dirty ? undefined : "opacity-50"}
        >
          {busy ? t(locale, "cf.saving") : t(locale, "cf.saveDetails")}
        </Button>
        <p role="status" className="text-sm text-ink">
          {saved ? t(locale, "cf.saved") : ""}
        </p>
      </div>
    </form>
  );
}

"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { SignInAgain } from "./SignInAgain";
import { useUnsavedChanges } from "./useSellerSession";
import { CREATE_SHOP } from "@/lib/dashboard/queries";
import { clearedByNameChange, createShopConflict, createShopDirty, shopSlugErrorKey } from "@/lib/dashboard/createShop";
import { LIMITS, normaliseShopSlug, runes, suggestSlug } from "@/lib/dashboard/validate";
import { toApiError } from "@/lib/graphql";
import { dashWriteError } from "@/lib/dashboard/writeError";
import { t, type Locale } from "@/lib/i18n/core";
import { Button, Card, Field, Input, SectionTitle, Textarea, useFormErrors } from "@/components/ui";
import { FormSummary, fieldMessage } from "@/components/FormSummary";
import { placeError } from "@/lib/formErrors";
import { isContactInfoError } from "@/lib/moderation";
import { shopNameErrorKey, textInputErrorKey } from "@/lib/textInput";

type ShopField = "name" | "city" | "slug" | "description";
const ORDER: readonly ShopField[] = ["name", "city", "slug", "description"];

type Props = {
  locale: Locale;
  onCreated: () => void;
  /** The session ended with the form open (#987): it stays mounted, disabled, under an inline sign-in. */
  locked?: boolean;
  email?: string | null;
};

export function CreateShopForm({ locale, onCreated, locked = false, email }: Props) {
  const { request, reload } = useAuth();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [cityText, setCityText] = useState("");
  const [descriptionText, setDescriptionText] = useState("");
  const fe = useFormErrors<ShopField>("create-shop", ORDER);
  const [busy, setBusy] = useState(false);
  // A hand-typed URL name counts; one suggested from the name adds nothing the name doesn't.
  const dirty = createShopDirty({
    name,
    city: cityText,
    slug: slugTouched ? slug : "",
    description: descriptionText,
  });
  useUnsavedChanges(dirty && !busy, t(locale, "dash.unsavedConfirm"));

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (locked) return; // Enter in a field can't submit a disabled form, but be sure
    const city = cityText.trim();
    const description = descriptionText.trim();
    const cleanSlug = normaliseShopSlug(slug);
    if (!name.trim()) return fe.failField("name", { key: "dash.error.required" });
    if (!city) return fe.failField("city", { key: "dash.error.required" });
    if (!cleanSlug) return fe.failField("slug", { key: "dash.error.slug" });
    // Lengths in characters like the API (native maxLength counts UTF-16 units, #395).
    if (runes(name.trim()) > LIMITS.shopName) return fe.failField("name", { key: "shop.error.name" });
    if (runes(city) > LIMITS.city) return fe.failField("city", { key: "shop.error.city" });
    if (runes(description) > LIMITS.shopDescription) return fe.failField("description", { key: "shop.error.description" });
    setBusy(true);
    fe.clear();
    try {
      await request(CREATE_SHOP, { input: { slug: cleanSlug, name: name.trim(), city, description } });
      await reload(); // new token (role SELLER) + user.shop for the header menu
      onCreated();
    } catch (err) {
      const e2 = toApiError(err);
      const conflict = createShopConflict(e2.code, e2.field);
      if (conflict === "hasShop") {
        // Already a seller (e.g. opened the shop in another tab): load it instead of blaming the URL name (#392).
        try {
          await reload();
          onCreated();
          return;
        } catch {
          // fall through to "couldn't save"
        }
      }
      const blocked = dashWriteError(e2.code, e2.retryAfter);
      fe.fail(
        blocked
          ? { fields: {}, form: blocked }
          : isContactInfoError(e2.code)
          ? placeError(e2.field ?? "description", { key: "contact.error" }, ORDER)
          : conflict === "slugTaken"
          ? placeError("slug", { key: "dash.error.slugTaken" }, ORDER)
          : e2.code === "BAD_USER_INPUT" && e2.field === "slug"
            ? placeError("slug", { key: shopSlugErrorKey(slug) }, ORDER)
            : e2.code === "BAD_USER_INPUT" && e2.field === "name"
            ? placeError("name", { key: shopNameErrorKey(name, LIMITS.shopName) }, ORDER)
            : e2.code === "BAD_USER_INPUT" && e2.field === "city"
            ? placeError("city", { key: textInputErrorKey(city, LIMITS.city, "shop.error.city") }, ORDER)
            : e2.code === "BAD_USER_INPUT" && e2.field === "description"
            ? placeError("description", { key: textInputErrorKey(description, LIMITS.shopDescription, "shop.error.description") }, ORDER)
            : { fields: {}, form: { key: "dash.error.generic" } },
      );
      setBusy(false);
    }
  }

  return (
    <Card as="section" className="space-y-5 p-6">
      <div>
        <SectionTitle>{t(locale, "dash.openTitle")}</SectionTitle>
        <p className="mt-1 text-sm text-muted">{t(locale, "dash.openSub")}</p>
      </div>
      <SignInAgain locked={locked} locale={locale} email={email} />
      <form onSubmit={onSubmit} noValidate>
        <fieldset disabled={locked} className="m-0 grid min-w-0 gap-4 border-0 p-0 sm:grid-cols-2">
        <div className="sm:col-span-2 empty:hidden">
          <FormSummary formId="create-shop" locale={locale} errors={fe.errors} order={ORDER} />
        </div>
        <Field id={fe.id("name")} label={`${t(locale, "dash.shopName")} *`} error={fieldMessage(locale, fe.errors, "name")}>
          {(p) => (
            <Input
              autoComplete="off"
              {...p}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                for (const f of clearedByNameChange(slugTouched)) fe.clearField(f);
                if (!slugTouched) setSlug(suggestSlug(e.target.value));
              }}
              required
            />
          )}
        </Field>
        <Field id={fe.id("city")} label={`${t(locale, "dash.city")} *`} error={fieldMessage(locale, fe.errors, "city")}>
          {(p) => (
            <Input
              autoComplete="off"
              {...p}
              name="city"
              value={cityText}
              onChange={(e) => {
                setCityText(e.target.value);
                fe.clearField("city");
              }}
              required
              placeholder={t(locale, "dash.cityPlaceholder")}
            />
          )}
        </Field>
        <Field
          id={fe.id("slug")}
          label={`${t(locale, "dash.shopSlug")} *`}
          hint={t(locale, "dash.shopSlugHint", { slug: normaliseShopSlug(slug) ?? "…" })}
          error={fieldMessage(locale, fe.errors, "slug")}
          className="sm:col-span-2"
        >
          {(p) => (
            <Input
              autoComplete="off"
              {...p}
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugTouched(true);
                fe.clearField("slug");
              }}
              required
              maxLength={48}
              autoCapitalize="none"
              spellCheck={false}
              className="font-mono"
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
              name="description"
              value={descriptionText}
              onChange={(e) => {
                setDescriptionText(e.target.value);
                fe.clearField("description");
              }}
              rows={4}
            />
          )}
        </Field>
        <div className="sm:col-span-2">
          <Button
            type="submit"
            pending={busy}
          >
            {busy ? t(locale, "auth.submitting") : t(locale, "dash.createShop")}
          </Button>
        </div>
        </fieldset>
      </form>
    </Card>
  );
}

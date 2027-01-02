"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { isUUID, type GrindOption } from "@/lib/api";
import {
  ADD_VARIANT,
  DELETE_VARIANT,
  EDIT_COFFEE,
  UPDATE_VARIANT,
  type DashboardVariant,
  type EditableCoffee,
} from "@/lib/dashboard/queries";
import { clearedByOptionChange } from "@/lib/dashboard/coffeeFields";
import { coffeeIsPublic } from "@/lib/comments";
import { canManageCoffee } from "@/lib/dashboard/preview";
import { LIMITS, parseWhole, variantProblems, type VariantDraft } from "@/lib/dashboard/validate";
import { afterReload, latestReload, mergeCoffeeFields, reloadGuard, replaceVariant, withoutVariant, type EditorLoad } from "@/lib/dashboard/editorState";
import { addVariantErrorKey, addedRowReset, followStored, rowPrice, variantErrorReloads, variantFieldError, variantRowDirty, variantSaveErrorKey, variantUpdateInput } from "@/lib/dashboard/variantSave";
import { toApiError } from "@/lib/graphql";
import { dashWriteError } from "@/lib/dashboard/writeError";
import { t, type Locale, type MessageKey } from "@/lib/i18n/core";
import { nextLoadKey } from "@/lib/retry";
import { focusAfterRemoval, focusIfLost } from "@/components/focusAfterRemoval";
import { CoffeeDetailsForm } from "./CoffeeDetailsForm";
import { CoffeeGallery } from "./CoffeeGallery";
import { DeleteCoffeeButton } from "./DeleteCoffeeButton";
import { GRINDS } from "./NewCoffeeForm";
import { SignInAgain } from "./SignInAgain";
import { savedAfterEdit, unchangedSinceSend } from "@/lib/savedStatus";
import { mergeSavedDraft } from "@/lib/dashboard/draftMerge";
import { useLatest } from "./useLatest";
import { useSellerSession, useUnsavedChanges } from "./useSellerSession";
import { LoginNeeded, LoadFailed, Notice } from "./ui";
import { VARIANT_PROBLEM_KEY } from "./variantProblemKey";
import { Badge, Button, Card, ConfirmButton, ErrorSummary, Input, SectionTitle, Select, useFormErrors } from "@/components/ui";
import { FormSummary, fieldMessage } from "@/components/FormSummary";
import { CARD } from "@/lib/ui";

type Load = EditorLoad<EditableCoffee>;

/** One problem's message under an option row, named by the control's `aria-describedby` (see useFormErrors.control). */
function RowProblem({ id, children }: { id: string; children?: string }) {
  return children ? (
    <p id={`${id}-error`} className="mt-2 text-xs text-danger">
      {children}
    </p>
  ) : null;
}

const ROW_ORDER = ["price", "stock"] as const;
const ADD_ORDER = ["weight", "price", "stock"] as const;


export function VariantManager({ coffeeId, locale }: { coffeeId: string; locale: Locale }) {
  const { status, view, user, request } = useSellerSession();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  // A delete that answers after the seller left the editor doesn't pull them back to the dashboard (#958).
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const loadCoffee = useCallback(async (): Promise<Load> => {
    if (!isUUID(coffeeId)) return { state: "missing" };
    try {
      const r = await request(EDIT_COFFEE, { id: coffeeId });
      return r.coffee ? { state: "ready", coffee: r.coffee } : { state: "missing" };
    } catch {
      return { state: "error" };
    }
  }, [coffeeId, request]);
  // Reloads after add / delete / STOCK_CHANGED: a failure keeps the editor (and unsaved input) and shows an inline retry (#387).
  const [reloadFailed, setReloadFailed] = useState(false);
  // Only the newest reload's answer is used (an older one would bring back a deleted option, #682), and one that an
  // option write overtook is fetched again (it may hold the price / stock from before that save, #685).
  const [reloads] = useState(reloadGuard);
  const fetchCoffee = useCallback(
    (): Promise<void> =>
      latestReload(reloads, loadCoffee).then((next) => {
        if (!next) return;
        setReloadFailed(next.state === "error");
        setLoad((cur) => afterReload(cur, next));
      }),
    [loadCoffee, reloads],
  );

  // Fetch on sign-in, the first time and after signing in again inline: the same guarded reload, so a failure then
  // keeps the editor and its unsaved input (#938).
  const [attempt, setAttempt] = useState(0); // bumped by "Try again" (#452)
  useEffect(() => {
    if (status === "authenticated") void fetchCoffee();
  }, [status, fetchCoffee, attempt]);

  // The 10th option swaps the add form for a note: focus follows it there (#920).
  const optionCount = load.state === "ready" ? load.coffee.variants.length : 0;
  const addedOption = useRef(false);
  const capNote = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!addedOption.current || optionCount < LIMITS.variants) return;
    addedOption.current = false;
    focusIfLost(capNote.current);
  }, [optionCount]);
  // A successful retry removes the reload alert and its button (#920). After the note above, which wins.
  const retriedReload = useRef(false);
  useEffect(() => {
    if (reloadFailed || !retriedReload.current) return;
    retriedReload.current = false;
    focusIfLost(document.getElementById("variants-heading"));
  }, [reloadFailed]);

  if (view === "loading") return <Notice>{t(locale, "dash.loading")}</Notice>;
  if (view === "login") return <LoginNeeded locale={locale} next={`/dashboard/coffees/${coffeeId}`} />;
  if (load.state === "loading") return <Notice>{t(locale, "dash.loading")}</Notice>;
  if (load.state === "error") {
    const retry = () => {
      setLoad({ state: "loading" });
      setAttempt(nextLoadKey);
    };
    return <LoadFailed locale={locale} onRetry={retry} />;
  }
  // Published coffees are visible to everyone, so also check ownership here
  // (the mutations re-check it server-side).
  if (load.state === "missing" || !canManageCoffee(load.coffee.shop.id, user)) {
    return <Notice>{t(locale, "cf.notYours")}</Notice>;
  }

  const coffee = load.coffee;
  // Functional updates: rows save independently, so never build from this render's coffee.
  const replace = (v: DashboardVariant) => {
    reloads.wrote();
    setLoad((cur) => replaceVariant(cur, v));
  };
  const merge = (c: Partial<Omit<EditableCoffee, "variants">>) => setLoad((cur) => mergeCoffeeFields(cur, c));

  return (
    <div className="space-y-6">
      <SignInAgain locked={view === "locked"} locale={locale} email={user?.email} />
      {/* Session ended with the page open (#228): everything stays mounted, disabled, until signed in again. */}
      <fieldset disabled={view === "locked"} className="m-0 min-w-0 space-y-6 border-0 p-0">
        <div className="flex flex-wrap items-center gap-3">
          <SectionTitle>{coffee.name}</SectionTitle>
          <Badge tone="soft">{t(locale, coffee.isPublished ? "dash.published" : "dash.draft")}</Badge>
          {coffeeIsPublic(coffee) && (
            <Link href={`/coffees/${coffee.id}`} className="text-sm text-ink underline-offset-4 hover:underline">
              {t(locale, "dash.view")}
            </Link>
          )}
          <Link href={`/dashboard/coffees/${coffee.id}/preview`} className="text-sm text-ink underline-offset-4 hover:underline">
            {t(locale, "dash.preview")}
          </Link>
          {!coffee.isPublished && (
            <span className="ml-auto">
              <DeleteCoffeeButton coffeeId={coffee.id} locale={locale} onDeleted={() => {
                if (mounted.current) router.push("/dashboard");
              }} />
            </span>
          )}
        </div>

        {reloadFailed && (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-danger">
            <span>{t(locale, "cf.reloadFailed")}</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => {
              retriedReload.current = true;
              void fetchCoffee();
            }}>
              {t(locale, "cf.reloadRetry")}
            </Button>
          </div>
        )}

        <CoffeeDetailsForm
          coffee={coffee}
          locale={locale}
          onSaved={merge}
        />

        <CoffeeGallery
          coffee={coffee}
          locale={locale}
          onSaved={merge}
        />

        <Card as="section" aria-labelledby="variants-heading" className="p-4 sm:p-6">
          <h3 id="variants-heading" tabIndex={-1} className="font-bold text-ink">{t(locale, "cf.variants")}</h3>
          <p className="mt-1 text-sm text-muted">{t(locale, "cf.variantsHint")}</p>
          {coffee.variants.length === 0 ? (
            <p className="mt-4 text-sm text-muted">{t(locale, "dash.noVariants")}</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {coffee.variants.map((v) => (
                <VariantRow
                  key={v.id}
                  variant={v}
                  locale={locale}
                  onSaved={replace}
                  onDeleted={() => {
                    // Drop the row now, so it goes even if the reload below fails.
                    reloads.wrote();
                    setLoad((cur) => withoutVariant(cur, v.id));
                    void fetchCoffee();
                  }}
                  onStale={() => void fetchCoffee()}
                  request={request}
                />
              ))}
            </ul>
          )}
        </Card>

        {coffee.variants.length < LIMITS.variants ? (
          <AddVariantForm
            coffeeId={coffee.id}
            existing={coffee.variants}
            locale={locale}
            request={request}
            onAdded={() => {
              addedOption.current = true;
              reloads.wrote();
              void fetchCoffee();
            }}
          />
        ) : (
          // At the limit the add form goes away; say why instead of leaving a gap (#196).
          <Card as="p" ref={capNote} tabIndex={-1} role="note" className="p-4 text-sm text-muted sm:p-6">
            {t(locale, "cf.error.tooManyVariants", { max: LIMITS.variants })}
          </Card>
        )}
      </fieldset>
    </div>
  );
}

type Request = ReturnType<typeof useSellerSession>["request"];

function VariantRow({
  variant: v,
  locale,
  onSaved,
  onDeleted,
  onStale,
  request,
}: {
  variant: DashboardVariant;
  locale: Locale;
  onSaved: (v: DashboardVariant) => void;
  onDeleted: () => void;
  /** Reload the coffee: the stored stock changed under this row (STOCK_CHANGED). */
  onStale: () => void;
  request: Request;
}) {
  const [price, setPrice] = useState(String(v.priceTwd));
  const [stock, setStock] = useState(String(v.stock));
  // The stored switch, not isAvailable (false whenever stock is 0, #318).
  const [onSale, setOnSale] = useState(v.onSale);
  // The stored values this row's boxes were last synced with. When a reload
  // brings new ones, untouched boxes follow them and edited ones stay (#616).
  const [synced, setSynced] = useState({ priceTwd: v.priceTwd, stock: v.stock, onSale: v.onSale });
  if (synced.priceTwd !== v.priceTwd || synced.stock !== v.stock || synced.onSale !== v.onSale) {
    setSynced({ priceTwd: v.priceTwd, stock: v.stock, onSale: v.onSale });
    setPrice(followStored(price, synced.priceTwd, v.priceTwd));
    setStock(followStored(stock, synced.stock, v.stock));
    if (onSale === synced.onSale) setOnSale(v.onSale);
  }
  const [busy, setBusy] = useState(false);
  const fe = useFormErrors<"price" | "stock">(`variant-${v.id}`, ROW_ORDER);
  const [saved, setSaved] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const latest = useLatest({ price, stock, onSale });

  const p = parseWhole(price, LIMITS.minPriceTwd, LIMITS.priceTwd);
  const s = parseWhole(stock, 0, LIMITS.stock);
  const dirty = variantRowDirty(v, { priceTwd: p, stock: s, onSale, priceText: price, stockText: stock });
  useUnsavedChanges(dirty && !busy, t(locale, "dash.unsavedConfirm"));

  async function save() {
    if (!dirty || busy) return; // aria-disabled, not disabled, keeps focus on the button after saving (#641)
    setSaved(false);
    // An untouched stored price is kept even when today's minimum refuses it
    // (an NT$0 option from before #358), so it can still be switched off (#481).
    const priceTwd = rowPrice(v.priceTwd, p, price);
    if (priceTwd === null) return fe.failField("price", { key: "cf.error.price" });
    if (s === null) return fe.failField("stock", { key: "cf.error.stock" });
    // Price only when changed; stock with the stock last loaded (#277); isAvailable only when toggled.
    const input = variantUpdateInput(v, { priceTwd, stock: s }, onSale !== v.onSale ? onSale : undefined);
    if (input === null) return;
    const sent = { price, stock, onSale };
    setBusy(true);
    fe.clear();
    try {
      const r = await request(UPDATE_VARIANT, { id: v.id, input });
      // Boxes left alone take the stored values; ones changed while saving keep theirs, even back to the old value, and
      // "Saved" doesn't claim them (#901).
      const { priceTwd: newPrice, stock: newStock, onSale: newOnSale } = r.updateVariant;
      const now = latest.current;
      const shown = mergeSavedDraft(now, sent, { price: String(newPrice), stock: String(newStock), onSale: newOnSale });
      setSynced({ priceTwd: newPrice, stock: newStock, onSale: newOnSale });
      setPrice(shown.price);
      setStock(shown.stock);
      setOnSale(shown.onSale);
      onSaved(r.updateVariant);
      setSaved(unchangedSinceSend(now, sent));
    } catch (err) {
      const { code, field, retryAfter } = toApiError(err);
      // An out-of-range value goes under its box (#801).
      const boxed = variantFieldError(code, field);
      if (boxed && boxed.box !== "weight") return fe.failField(boxed.box, { key: boxed.key });
      // The row keeps what the seller typed; the reload brings the new stored
      // stock, so the next save is checked against it, or drops an option
      // deleted in another tab (#801).
      if (variantErrorReloads(code)) onStale();
      fe.fail({ fields: {}, form: dashWriteError(code, retryAfter) ?? { key: variantSaveErrorKey(code) } });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setSaved(false);
    fe.clear();
    try {
      await request(DELETE_VARIANT, { id: v.id });
      focusAfterRemoval(row.current); // the row goes: keep the seller's place (#488)
      onDeleted();
    } catch (err) {
      const e = toApiError(err);
      // Already deleted in another tab: the reload drops the row (#801).
      if (e.code === "NOT_FOUND") {
        focusAfterRemoval(row.current);
        return onDeleted();
      }
      if (e.code === "FORBIDDEN") onStale();
      fe.fail({
        fields: {},
        form: dashWriteError(e.code, e.retryAfter) ?? {
          key: e.code === "BAD_USER_INPUT" ? "cf.error.lastVariant" : e.code === "FORBIDDEN" ? "cf.notYours" : "cf.error.generic",
        },
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <li ref={row} data-row={v.id} className="rounded-box bg-paper p-3 ring-1 ring-line">
      {/* One fieldset per option, so every repeated "Price", "Stock", "Save" and
          "Delete" is announced with the option it belongs to (#322). */}
      <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="sr-only">
        {t(locale, `grind.${v.grind}`)} · {v.weightG} g
      </legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.2fr_1fr_1fr_auto_auto] sm:items-end">
        <div aria-hidden="true" className="col-span-2 text-sm font-semibold text-ink sm:col-span-1 sm:pb-2">
          {t(locale, `grind.${v.grind}`)} · {v.weightG} g
        </div>
        <label className="block text-xs font-medium text-muted">
          {t(locale, "cf.priceTwd")}
          <Input
            autoComplete="off"
            {...fe.control("price")}
            inputMode="numeric"
            value={price}
            onChange={(e) => {
              setPrice(e.target.value);
              fe.clearField("price");
              setSaved(savedAfterEdit(saved, price, e.target.value));
            }}
            className="mt-1"
          />
        </label>
        <label className="block text-xs font-medium text-muted">
          {t(locale, "cf.stock")}
          <Input
            autoComplete="off"
            {...fe.control("stock")}
            inputMode="numeric"
            value={stock}
            onChange={(e) => {
              setStock(e.target.value);
              fe.clearField("stock");
              setSaved(savedAfterEdit(saved, stock, e.target.value));
            }}
            className="mt-1"
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-ink sm:pb-2">
          <input
            type="checkbox"
            checked={onSale}
            onChange={(e) => {
              setOnSale(e.target.checked);
              setSaved(savedAfterEdit(saved, onSale, e.target.checked));
            }}
            className="h-4 w-4 accent-ink"
          />
          {t(locale, "cf.available")}
        </label>
        <div className="flex gap-2 justify-self-end">
          <Button
            type="button"
            pending={busy}
            aria-disabled={!dirty}
            className={dirty ? undefined : "opacity-50"}
            onClick={() => void save()}
            size="sm"
          >
            {t(locale, "cf.saveRow")}
          </Button>
          <span data-row-action>
          <ConfirmButton
            question={t(locale, "cf.deleteConfirm")}
            confirmLabel={t(locale, "cf.deleteRow")}
            cancelLabel={t(locale, "confirm.cancel")}
            busy={busy}
            onConfirm={() => void remove()}
          >
            {t(locale, "cf.deleteRow")}
          </ConfirmButton>
          </span>
        </div>
      </div>
      </fieldset>
      <RowProblem id={fe.id(fe.first ?? "price")}>{fe.first && fieldMessage(locale, fe.errors, fe.first)}</RowProblem>
      {fe.errors.form && (
        <div className="mt-2">
          <ErrorSummary
            formId={`variant-${v.id}`}
            message={t(locale, fe.errors.form.key as MessageKey, fe.errors.form.vars as Record<string, number> | undefined)}
            firstFieldId={fe.first && fe.id(fe.first)}
          />
        </div>
      )}
      <p role="status" className="mt-2 text-xs text-ink empty:hidden">
        {saved ? t(locale, "cf.saved") : ""}
      </p>
    </li>
  );
}

function AddVariantForm({
  coffeeId,
  existing,
  locale,
  request,
  onAdded,
}: {
  coffeeId: string;
  existing: DashboardVariant[];
  locale: Locale;
  request: Request;
  onAdded: () => void;
}) {
  const [row, setRow] = useState<VariantDraft>({ grind: "WHOLE_BEAN", weightG: "", priceTwd: "", stock: "0" });
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false); // announced in the status region (#641)
  const fe = useFormErrors<"weight" | "price" | "stock">("variant-add", ADD_ORDER);
  useUnsavedChanges((row.weightG !== "" || row.priceTwd !== "" || row.stock !== "0") && !busy, t(locale, "dash.unsavedConfirm"));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setAdded(false);
    // Validate together with the existing rows so duplicates are caught locally.
    const all: VariantDraft[] = [
      ...existing.map((v) => ({ grind: v.grind, weightG: String(v.weightG), priceTwd: String(v.priceTwd), stock: String(v.stock) })),
      row,
    ];
    const problem = variantProblems(all).get(all.length - 1);
    if (problem) {
      // A duplicate grind + weight is shown under the weight.
      return fe.failField(problem === "price" || problem === "stock" ? problem : "weight", { key: VARIANT_PROBLEM_KEY[problem] });
    }
    setBusy(true);
    fe.clear();
    const sent = row;
    try {
      await request(ADD_VARIANT, {
        coffeeId,
        input: {
          grind: sent.grind as GrindOption,
          weightG: parseWhole(sent.weightG, 1, LIMITS.weightG)!,
          priceTwd: parseWhole(sent.priceTwd, LIMITS.minPriceTwd, LIMITS.priceTwd)!,
          stock: parseWhole(sent.stock, 0, LIMITS.stock)!,
        },
      });
      // Only the boxes the seller didn't change while the request was in flight reset (#870).
      setRow((cur) => addedRowReset(cur, sent));
      onAdded();
      setAdded(true);
    } catch (err) {
      const { code, field, retryAfter } = toApiError(err);
      const boxed = variantFieldError(code, field);
      if (code === "CONFLICT") fe.failField("weight", { key: "cf.error.duplicate" });
      else if (boxed) fe.failField(boxed.box, { key: boxed.key }); // out of range: under its box (#801)
      else {
        const key = addVariantErrorKey(code);
        fe.fail({ fields: {}, form: dashWriteError(code, retryAfter) ?? (key === "cf.error.tooManyVariants" ? { key, vars: { max: LIMITS.variants } } : { key }) });
        // Another tab filled the coffee up, or deleted / lost it: reload so the list (and the cap notice) shows it.
        if (code === "LIMIT_REACHED" || code === "NOT_FOUND" || code === "FORBIDDEN") onAdded();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={add} noValidate className={`${CARD} p-4 sm:p-6`}>
      <h3 className="font-bold text-ink">{t(locale, "cf.addVariant")}</h3>
      <div className="mt-3 empty:hidden">
        <FormSummary formId="variant-add" locale={locale} errors={fe.errors} order={ADD_ORDER} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto] sm:items-end">
        <label className="col-span-2 block text-xs font-medium text-muted sm:col-span-1">
          {t(locale, "cf.grind")}
          <Select
            value={row.grind}
            onChange={(e) => {
              setRow({ ...row, grind: e.target.value });
              clearedByOptionChange(fe.errors.fields, ["weight"]).forEach(fe.clearField);
            }}
            className="mt-1"
          >
            {GRINDS.map((g) => (
              <option key={g} value={g}>
                {t(locale, `grind.${g}`)}
              </option>
            ))}
          </Select>
        </label>
        <label className="block text-xs font-medium text-muted">
          {t(locale, "cf.weightG")}
          <Input
            autoComplete="off"
            {...fe.control("weight")}
            inputMode="numeric"
            value={row.weightG}
            onChange={(e) => {
              setRow({ ...row, weightG: e.target.value });
              fe.clearField("weight");
            }}
            className="mt-1"
          />
        </label>
        <label className="block text-xs font-medium text-muted">
          {t(locale, "cf.priceTwd")}
          <Input
            autoComplete="off"
            {...fe.control("price")}
            inputMode="numeric"
            value={row.priceTwd}
            onChange={(e) => {
              setRow({ ...row, priceTwd: e.target.value });
              fe.clearField("price");
            }}
            className="mt-1"
          />
        </label>
        <label className="block text-xs font-medium text-muted">
          {t(locale, "cf.stock")}
          <Input
            autoComplete="off"
            {...fe.control("stock")}
            inputMode="numeric"
            value={row.stock}
            onChange={(e) => {
              setRow({ ...row, stock: e.target.value });
              fe.clearField("stock");
            }}
            className="mt-1"
          />
        </label>
        <Button
          type="submit"
          pending={busy}
          className="col-span-2 sm:col-span-1"
        >
          {t(locale, "cf.addVariant")}
        </Button>
      </div>
      <RowProblem id={fe.id(fe.first ?? "weight")}>{fe.first && fieldMessage(locale, fe.errors, fe.first)}</RowProblem>
      <p role="status" className="mt-2 text-xs text-ink empty:hidden">
        {added ? t(locale, "cf.variantAdded") : ""}
      </p>
    </form>
  );
}

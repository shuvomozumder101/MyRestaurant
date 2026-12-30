"use client";

import { routes } from "@/lib/routes";
import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { formatBDT } from "@/lib/api";
import {
  CART_UPDATED_EVENT,
  cartKey as makeCartKey,
  clearCart,
  readCart,
  writeCart,
  type CartLine,
} from "@/lib/cart";
import {
  PAYMENT_METHODS,
  cleanPhone,
  createOrder,
  getCheckoutConfig,
  readCustomer,
  saveCustomer,
  saveOrderPhone,
  validateCoupon,
  type CheckoutConfig,
  type CheckoutPaymentEntry,
  type PaymentMethodId,
} from "@/lib/checkout";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const METHOD_GROUPS: { key: "cash" | "pos" | "mobile" | "card"; title: string }[] = [
  { key: "cash", title: "Pay at the table" },
  { key: "pos", title: "POS machine (at table)" },
  { key: "mobile", title: "Mobile banking" },
  { key: "card", title: "Card" },
];

const PAYMENT_META = new Map(PAYMENT_METHODS.map((m) => [m.id, m]));

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const table = Number(searchParams.get("table") || 0);
  const storageKey = makeCartKey(table);

  const [lines, setLines] = useState<CartLine[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);

  const [editOrderOpen, setEditOrderOpen] = useState(false);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethodId | null>(null);
  const [posBank, setPosBank] = useState<string>("");

  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [couponMsg, setCouponMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);

  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");

  const couponReqId = useRef(0);
  const hydratedTableRef = useRef<number | null>(null);

  const posBanks = useMemo(() => {
    const raw = config?.posBanks ?? [];
    const seen = new Set<string>();
    const cleanList: string[] = [];
    for (const b of raw) {
      const trimmed = b?.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        cleanList.push(trimmed);
      }
    }
    return cleanList;
  }, [config?.posBanks]);

  // Strict Admin Settings entries (no default fallback)
  const enabledEntries = useMemo<CheckoutPaymentEntry[]>(() => {
    if (!configLoaded || !config) return [];

    if (Array.isArray(config.paymentEntries) && config.paymentEntries.length > 0) {
      return config.paymentEntries;
    }

    if (Array.isArray(config.paymentMethods) && config.paymentMethods.length > 0) {
      return config.paymentMethods.map((type, idx) => {
        const meta = PAYMENT_META.get(type);
        return {
          id: `${type}-${idx + 1}`,
          type,
          label: meta?.label ?? type,
          mode: type === "Cash" || type === "PosCard" ? "AtTable" : "Merchant",
          accountInfo: null,
        };
      });
    }

    return [];
  }, [config, configLoaded]);

  // Hydrate cart + customer for current table, and sync across tabs / menu navigation
  useEffect(() => {
    const sync = () => setLines(readCart(table));

    hydratedTableRef.current = null;
    sync();
    const saved = readCustomer();
    if (saved) {
      setName(saved.name || "");
      setPhone(saved.phone || "");
    }
    hydratedTableRef.current = table;
    setLoaded(true);

    const onCustom = (e: Event) => {
      const detailTable = (e as CustomEvent<{ table?: number }>).detail?.table;
      if (detailTable === undefined || detailTable === table) sync();
    };
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === storageKey) sync();
    };

    window.addEventListener(CART_UPDATED_EVENT, onCustom);
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener(CART_UPDATED_EVENT, onCustom);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, [table, storageKey]);

  // Lock body scroll & close modal on Escape
  useEffect(() => {
    if (!editOrderOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEditOrderOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [editOrderOpen]);

  useEffect(() => {
    let active = true;
    getCheckoutConfig()
      .then((cfg) => {
        if (!active) return;
        setConfig(cfg);
        const banks = (cfg.posBanks ?? []).map((b) => b.trim()).filter(Boolean);
        if (banks.length === 0) {
          setPosBank("");
        } else {
          setPosBank((prev) => (prev && banks.includes(prev) ? prev : banks[0]));
        }
      })
      .catch(() => {
        if (active) {
          setConfig({
            taxPercent: 0,
            serviceChargePercent: 0,
            paymentMethods: [],
            paymentEntries: [],
            posBanks: [],
            estimatedMinutesMin: 10,
            estimatedMinutesMax: 30,
          });
          setPosBank("");
        }
      })
      .finally(() => {
        if (active) setConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Reset selected entry/method if Admin disabled or removed it
  useEffect(() => {
    if (!configLoaded) return;
    if (enabledEntries.length === 0) {
      setSelectedEntryId(null);
      setMethod(null);
      return;
    }

    const stillExists =
      (selectedEntryId && enabledEntries.some((e) => e.id === selectedEntryId)) ||
      (method && enabledEntries.some((e) => e.type === method));

    if (!stillExists) {
      setSelectedEntryId(null);
      setMethod(null);
    }
  }, [configLoaded, enabledEntries, selectedEntryId, method]);

  useEffect(() => {
    if (method !== "PosCard") return;
    if (posBanks.length === 0) {
      setPosBank("");
    } else if (!posBanks.includes(posBank)) {
      setPosBank(posBanks[0]);
    }
  }, [method, posBanks, posBank]);

  const subtotal = useMemo(
    () => round2(lines.reduce((n, l) => n + l.unitPrice * l.qty, 0)),
    [lines]
  );

  // Clear applied coupon if subtotal changes so discount cannot drift from cart edits
  useEffect(() => {
    if (!loaded || !coupon) return;
    setCoupon(null);
    setCouponMsg({
      ok: false,
      text: "Cart total changed — please re-apply your coupon.",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal]);

  const totals = useMemo(() => {
    const discount = Math.min(coupon?.discountAmount ?? 0, subtotal);
    const taxable = Math.max(0, subtotal - discount);
    const service = round2((taxable * (config?.serviceChargePercent ?? 0)) / 100);
    const tax = round2((taxable * (config?.taxPercent ?? 0)) / 100);
    return { discount, service, tax, total: round2(taxable + service + tax) };
  }, [subtotal, coupon, config]);

  const totalItemsCount = useMemo(
    () => lines.reduce((sum, l) => sum + l.qty, 0),
    [lines]
  );

  function changeQty(key: string, nextQty: number) {
    setLines((prev) => {
      const next =
        nextQty <= 0
          ? prev.filter((l) => l.key !== key)
          : prev.map((l) => (l.key === key ? { ...l, qty: nextQty } : l));
      if (hydratedTableRef.current === table) {
        writeCart(table, next);
      }
      return next;
    });
  }

  function handleClearAll() {
    setLines([]);
    clearCart(table);
  }

  async function applyCoupon() {
    const code = couponInput.trim();
    if (!code || couponBusy) return;
    const reqId = ++couponReqId.current;
    setCouponBusy(true);
    setCouponMsg(null);
    try {
      const result = await validateCoupon(code, subtotal);
      if (reqId !== couponReqId.current) return;
      if (result.valid) {
        setCoupon({
          code: result.code ?? code.toUpperCase(),
          discountAmount: result.discountAmount ?? 0,
        });
      } else {
        setCoupon(null);
      }
      setCouponMsg({ ok: result.valid, text: result.message });
    } catch (e) {
      if (reqId !== couponReqId.current) return;
      setCoupon(null);
      setCouponMsg({
        ok: false,
        text: e instanceof Error ? e.message : "Could not check the coupon",
      });
    } finally {
      if (reqId === couponReqId.current) setCouponBusy(false);
    }
  }

  function removeCoupon() {
    couponReqId.current += 1;
    setCoupon(null);
    setCouponMsg(null);
    setCouponInput("");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (placing) return;
    setError("");

    const cleanedPhone = cleanPhone(phone);
    if (table <= 0) return setError("No table found. Please scan the QR code on your table.");
    if (lines.length === 0) return setError("Your order is empty.");
    if (name.trim().length < 2) return setError("Please enter your name.");
    if (!/^\+?\d{10,15}$/.test(cleanedPhone)) return setError("Please enter a valid phone number.");
    if (enabledEntries.length === 0) {
      return setError("No payment methods are currently enabled. Please contact staff.");
    }
    if (!method) return setError("Please choose a payment method.");
    if (!enabledEntries.some((entry) => entry.type === method)) {
      return setError("Selected payment method is currently unavailable.");
    }
    if (method === "PosCard" && posBanks.length > 0 && !posBank.trim()) {
      return setError("Please select your bank for POS machine payment.");
    }

    setPlacing(true);
    try {
      const order = await createOrder({
        tableNumber: table,
        customerName: name.trim(),
        customerPhone: cleanedPhone,
        paymentMethod: method,
        posBank: method === "PosCard" ? posBank.trim() || null : null,
        couponCode: coupon?.code,
        items: lines.map((l) => ({
          foodItemId: l.itemId,
          quantity: l.qty,
          note: l.note || undefined,
          selections: l.options.map((o) => ({ group: o.group, labels: o.labels })),
        })),
      });

      saveCustomer(name.trim(), cleanedPhone);
      saveOrderPhone(order.orderNumber, cleanedPhone);
      clearCart(table);
      router.push(
        order.requiresPayment ? routes.pay(order.orderNumber) : routes.order(order.orderNumber)
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not place the order");
      setPlacing(false);
    }
  }

  const menuLink = routes.menu(table);
  const isCash = method === "Cash";
  const isPos = method === "PosCard";
  const isPayAtTable = isCash || isPos;
  const noPaymentMethods = configLoaded && enabledEntries.length === 0;

  if (!loaded) {
    return (
      <div className="fi-root mx-auto max-w-2xl px-3 pt-6">
        <div className="lg-card p-6 text-sm lg-muted">Loading checkout...</div>
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="fi-root mx-auto max-w-2xl px-3 pt-10">
        <section className="lg-card p-8 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-orange-100 text-3xl">
            🛒
          </div>
          <h1 className="mt-4 text-lg font-extrabold text-slate-900">Your order is empty</h1>
          <p className="lg-muted mt-1.5 text-sm">Add something tasty from the menu to get started.</p>
          <Link href={menuLink} className="lg-btn lg-btn-primary mt-6 inline-flex px-6">
            Browse menu
          </Link>
        </section>
      </div>
    );
  }

  return (
    <>
      <form
        onSubmit={handleSubmit}
        className="fi-root ck-root mx-auto max-w-2xl space-y-4 px-3 pb-32 pt-3 md:px-6 md:pt-6"
      >
        {/* Top Header */}
        <header className="lg-card flex items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <Link
              href={menuLink}
              className="lg-btn lg-btn-ghost fi-sm shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold"
              aria-label="Back to menu"
            >
              ← Menu
            </Link>
            <div>
              <h1 className="text-lg font-extrabold leading-tight text-slate-900">Checkout</h1>
              <p className="lg-muted text-xs">
                {totalItemsCount} {totalItemsCount === 1 ? "item" : "items"} · Almost done
              </p>
            </div>
          </div>
          {table > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/80 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900 shadow-sm">
              🪑 Table {table}
            </span>
          ) : (
            <span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700">
              No table
            </span>
          )}
        </header>

        {table <= 0 && (
          <div className="fi-toast fi-toast-error">
            <span>No table found. Please scan the QR code on your table to order.</span>
          </div>
        )}

        {/* 1. Order Summary */}
        <section className="lg-card p-4 md:p-5">
          <div className="mb-3 flex items-center justify-between border-b border-slate-900/10 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-extrabold text-white shadow-sm">
                1
              </span>
              <h2 className="text-base font-extrabold text-slate-900">Your order</h2>
            </div>
            <button
              type="button"
              onClick={() => setEditOrderOpen(true)}
              className="rounded-lg bg-slate-900/5 px-2.5 py-1 text-xs font-bold text-slate-700 transition hover:bg-slate-900/10"
            >
              Edit order
            </button>
          </div>

          <div className="divide-y divide-slate-900/5">
            {lines.map((l) => (
              <div key={l.key} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900">
                    <span className="mr-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-orange-100 px-1 text-[11px] font-extrabold text-orange-700">
                      {l.qty}×
                    </span>
                    {l.name}
                  </p>
                  {l.options.length > 0 && (
                    <p className="lg-muted mt-0.5 pl-6 text-xs">
                      {l.options.map((o) => o.labels.join(", ")).join(" · ")}
                    </p>
                  )}
                  {l.note && (
                    <p className="mt-0.5 pl-6 text-xs italic text-slate-500">“{l.note}”</p>
                  )}
                </div>
                <p className="shrink-0 text-sm font-extrabold text-slate-900 tabular-nums">
                  {formatBDT(l.unitPrice * l.qty)}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 2. Customer Details */}
        <section className="lg-card space-y-4 p-4 md:p-5">
          <div className="flex items-center gap-2.5 border-b border-slate-900/10 pb-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-extrabold text-white shadow-sm">
              2
            </span>
            <h2 className="text-base font-extrabold text-slate-900">Your details</h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="fi-label mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600" htmlFor="ck-name">
                Full Name
              </label>
              <input
                id="ck-name"
                className="lg-input w-full"
                autoComplete="name"
                placeholder="e.g. Shuvo"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <label className="fi-label mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600" htmlFor="ck-phone">
                Phone Number
              </label>
              <input
                id="ck-phone"
                className="lg-input w-full"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="01XXXXXXXXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <p className="lg-muted mt-1 text-[11px]">Used to track your order status.</p>
            </div>
          </div>
        </section>

        {/* 3. Coupon */}
        <section className="lg-card space-y-3 p-4 md:p-5">
          <div className="flex items-center justify-between border-b border-slate-900/10 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-extrabold text-white shadow-sm">
                3
              </span>
              <h2 className="text-base font-extrabold text-slate-900">
                Coupon <span className="lg-muted text-xs font-medium">(optional)</span>
              </h2>
            </div>
          </div>

          {coupon ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
              <span className="font-medium">
                🎟️ <strong className="font-extrabold">{coupon.code}</strong> applied — you save{" "}
                <strong className="font-extrabold">{formatBDT(coupon.discountAmount)}</strong>
              </span>
              <button
                type="button"
                onClick={removeCoupon}
                className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-red-600 shadow-sm hover:bg-red-50"
              >
                Remove
              </button>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  className="lg-input flex-1 uppercase"
                  placeholder="Enter coupon code"
                  autoCapitalize="characters"
                  autoComplete="off"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void applyCoupon();
                    }
                  }}
                />
                <button
                  type="button"
                  className="lg-btn lg-btn-ghost shrink-0 px-5 text-xs font-bold"
                  disabled={couponBusy || !couponInput.trim()}
                  onClick={() => void applyCoupon()}
                >
                  {couponBusy ? "Checking..." : "Apply"}
                </button>
              </div>
              {couponMsg && !couponMsg.ok && (
                <p className="text-xs font-semibold text-red-600">{couponMsg.text}</p>
              )}
            </>
          )}
        </section>

        {/* 4. Payment Method */}
        <section className="lg-card space-y-5 p-4 md:p-5">
          <div className="flex items-center gap-2.5 border-b border-slate-900/10 pb-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-extrabold text-white shadow-sm">
              4
            </span>
            <h2 className="text-base font-extrabold text-slate-900">Payment method</h2>
          </div>

          {!configLoaded ? (
            <p className="lg-muted text-xs">Loading payment options...</p>
          ) : enabledEntries.length === 0 ? (
            <div className="rounded-2xl border border-amber-300/80 bg-amber-50/85 p-4 text-xs text-amber-950">
              <p className="font-bold">No payment methods available right now</p>
              <p className="mt-1 text-amber-900/80">
                Please ask staff at your table to assist with your order.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {METHOD_GROUPS.map((group) => {
                const items = enabledEntries.filter(
                  (entry) => PAYMENT_META.get(entry.type)?.group === group.key
                );
                if (items.length === 0) return null;

                return (
                  <div key={group.key} className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {group.title}
                    </p>

                    <div
                      className={
                        group.key === "mobile"
                          ? "grid grid-cols-1 gap-2.5 sm:grid-cols-3"
                          : "grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                      }
                    >
                      {items.map((entry) => {
                        const meta = PAYMENT_META.get(entry.type);
                        const active = selectedEntryId === entry.id;
                        const subtitle = entry.accountInfo
                          ? `${entry.mode} · ${entry.accountInfo}`
                          : meta?.hint ?? entry.mode;

                        return (
                          <button
                            key={entry.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSelectedEntryId(entry.id);
                              setMethod(entry.type);
                              if (entry.type === "PosCard") {
                                setPosBank((prev) =>
                                  prev && posBanks.includes(prev) ? prev : (posBanks[0] ?? "")
                                );
                              }
                            }}
                            className={`group relative flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition-all ${
                              active
                                ? "border-orange-500 bg-orange-50/90 shadow-sm ring-2 ring-orange-500/20"
                                : "border-slate-900/10 bg-white/75 hover:border-orange-300 hover:bg-white"
                            }`}
                          >
                            <span
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold text-white shadow-sm"
                              style={{ background: meta?.color ?? "#475569" }}
                            >
                              {meta?.badge ?? entry.type.slice(0, 2).toUpperCase()}
                            </span>

                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-bold text-slate-900">
                                {entry.label}
                              </span>
                              <span className="block truncate text-xs text-slate-500">
                                {subtitle}
                              </span>
                            </span>

                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold transition-colors ${
                                active
                                  ? "border-orange-500 bg-orange-500 text-white"
                                  : "border-slate-300 bg-white/80 text-transparent group-hover:border-orange-300"
                              }`}
                            >
                              ✓
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {isPos && (
            <div className="space-y-2.5 rounded-2xl border border-amber-300/80 bg-amber-50/85 p-3.5 text-xs text-amber-950">
              <div>
                <p className="font-bold">Select your POS bank (no card details needed)</p>
                <p className="mt-0.5 text-amber-900/80">
                  The waiter will bring this bank&apos;s POS machine to Table {table || ""}.
                </p>
              </div>

              {posBanks.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {posBanks.map((bank) => {
                    const selected = posBank === bank;
                    return (
                      <button
                        key={bank}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setPosBank(bank)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                          selected
                            ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                            : "border-amber-300 bg-white text-slate-800 hover:border-slate-500"
                        }`}
                      >
                        {bank}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="font-medium text-amber-900">
                  No POS banks are configured yet. The waiter will bring an available POS machine.
                </p>
              )}
            </div>
          )}

          {method && !isPayAtTable && (
            <div className="rounded-xl border border-blue-200/70 bg-blue-50/70 px-3.5 py-2.5 text-xs font-medium text-blue-800">
              You will complete payment on the next screen. Your order goes to the kitchen right after payment is confirmed.
            </div>
          )}
          {isCash && (
            <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              Your order is sent to the kitchen now. Please pay cash to the staff at your table.
            </div>
          )}
        </section>

        {/* Bill Summary */}
        <section className="lg-card p-4 md:p-5">
          <div className="space-y-2.5 text-sm text-slate-700">
            <div className="flex items-center justify-between">
              <span>Subtotal</span>
              <span className="font-semibold text-slate-900 tabular-nums">{formatBDT(subtotal)}</span>
            </div>

            {totals.discount > 0 && (
              <div className="flex items-center justify-between font-medium text-emerald-700">
                <span>Discount {coupon ? `(${coupon.code})` : ""}</span>
                <span className="tabular-nums">− {formatBDT(totals.discount)}</span>
              </div>
            )}

            {totals.service > 0 && (
              <div className="flex items-center justify-between">
                <span>Service charge ({config?.serviceChargePercent}%)</span>
                <span className="font-semibold text-slate-900 tabular-nums">{formatBDT(totals.service)}</span>
              </div>
            )}

            {totals.tax > 0 && (
              <div className="flex items-center justify-between">
                <span>Tax ({config?.taxPercent}%)</span>
                <span className="font-semibold text-slate-900 tabular-nums">{formatBDT(totals.tax)}</span>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-slate-900/10 pt-3 text-base font-extrabold text-slate-900">
              <span>Total</span>
              <span className="tabular-nums">{formatBDT(totals.total)}</span>
            </div>
          </div>

          <p className="lg-muted mt-3 text-center text-[11px]">
            ⏱ Estimated preparation time: {config?.estimatedMinutesMin ?? 10}–
            {config?.estimatedMinutesMax ?? 30} minutes
          </p>
        </section>

        {/* Sticky Bottom Action Bar */}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-900/10 bg-white/90 px-3 py-3 backdrop-blur-md md:px-6">
          <div className="mx-auto max-w-2xl space-y-2">
            {error && (
              <div className="fi-toast fi-toast-error text-xs" role="alert">
                <span>{error}</span>
                <button type="button" onClick={() => setError("")} aria-label="Dismiss">
                  ✕
                </button>
              </div>
            )}

            <div className="flex items-center gap-3">
              <div className="hidden shrink-0 sm:block">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Total
                </p>
                <p className="text-lg font-extrabold leading-none text-slate-900 tabular-nums">
                  {formatBDT(totals.total)}
                </p>
              </div>

              <button
                type="submit"
                className="lg-btn lg-btn-primary w-full flex-1 shadow-md"
                style={{ minHeight: 52, fontSize: "0.95rem" }}
                disabled={placing || noPaymentMethods}
              >
                {placing
                  ? "Placing order..."
                  : noPaymentMethods
                    ? "No payment methods available"
                    : isPayAtTable || !method
                      ? `Place order · ${formatBDT(totals.total)}`
                      : `Continue to payment · ${formatBDT(totals.total)}`}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Edit Order Modal (Liquid Glass) */}
      {editOrderOpen &&
        createPortal(
          <div className="fi-root">
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/25 p-4 backdrop-blur-md"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setEditOrderOpen(false);
              }}
            >
              <div
                className="cm-pop-in relative flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-[30px] border border-white/65 text-slate-900 backdrop-blur-2xl"
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.36)",
                  backgroundImage:
                    "radial-gradient(circle at 18% 0%, rgba(255, 255, 255, 0.72), transparent 55%), linear-gradient(155deg, rgba(255, 247, 237, 0.42) 0%, rgba(255, 255, 255, 0.24) 55%, rgba(224, 242, 254, 0.36) 100%)",
                  boxShadow:
                    "0 30px 90px -22px rgba(15, 23, 42, 0.35), inset 0 1.5px 0 rgba(255, 255, 255, 0.92), inset 0 -1px 0 rgba(255, 255, 255, 0.35)",
                }}
                role="dialog"
                aria-modal="true"
                aria-label="Edit order"
              >
                {/* Header */}
                <div
                  className="flex items-center justify-between border-b border-white/50 px-5 py-3.5 backdrop-blur-md"
                  style={{ backgroundColor: "rgba(255, 255, 255, 0.28)" }}
                >
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900">
                      Edit order {table > 0 ? `· Table ${table}` : ""}
                    </h2>
                    <p className="text-[11px] font-semibold text-slate-600">
                      {totalItemsCount} {totalItemsCount === 1 ? "item" : "items"} · Update qty or add more from menu
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditOrderOpen(false)}
                    aria-label="Close"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/75 text-xs font-bold text-slate-700 transition hover:bg-white/75"
                    style={{
                      backgroundColor: "rgba(255, 255, 255, 0.45)",
                      boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.9)",
                    }}
                  >
                    ✕
                  </button>
                </div>

                {/* Items */}
                <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
                  {lines.map((l) => (
                    <div
                      key={l.key}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/70 p-3.5 backdrop-blur-xl"
                      style={{
                        backgroundColor: "rgba(255, 255, 255, 0.36)",
                        backgroundImage:
                          "linear-gradient(145deg, rgba(255, 255, 255, 0.56) 0%, rgba(255, 255, 255, 0.18) 100%)",
                        boxShadow:
                          "0 12px 28px -14px rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.9)",
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-extrabold text-slate-900">
                          {l.name}
                        </p>
                        {l.options.length > 0 && (
                          <p className="mt-1 text-[11px] font-medium leading-relaxed text-slate-600">
                            {l.options
                              .map((o) => `${o.group}: ${o.labels.join(", ")}`)
                              .join(" · ")}
                          </p>
                        )}
                        {l.note && (
                          <p className="mt-1 text-[11px] italic font-medium text-slate-600">
                            Note: {l.note}
                          </p>
                        )}
                        <p className="mt-1.5 text-xs font-extrabold text-[#c2410c] tabular-nums">
                          {formatBDT(l.unitPrice * l.qty)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <div className="cm-stepper">
                          <button
                            type="button"
                            onClick={() => changeQty(l.key, l.qty - 1)}
                            aria-label="Decrease"
                          >
                            −
                          </button>
                          <span className="tabular-nums">{l.qty}</span>
                          <button
                            type="button"
                            onClick={() => changeQty(l.key, l.qty + 1)}
                            aria-label="Increase"
                          >
                            ＋
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => changeQty(l.key, 0)}
                          aria-label={`Remove ${l.name}`}
                          className="rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 transition hover:bg-rose-50/80"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Footer */}
                <div
                  className="flex flex-wrap items-center justify-between gap-3 border-t border-white/50 px-5 py-3.5 backdrop-blur-md"
                  style={{ backgroundColor: "rgba(255, 255, 255, 0.28)" }}
                >
                  <div>
                    <p className="text-[11px] font-semibold text-slate-600">Subtotal</p>
                    <p className="text-base font-black text-slate-900 tabular-nums">
                      {formatBDT(subtotal)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        handleClearAll();
                        setEditOrderOpen(false);
                      }}
                      className="rounded-xl border border-white/75 px-3 py-2 text-xs font-bold text-rose-600 transition hover:bg-rose-50/80"
                      style={{
                        backgroundColor: "rgba(255, 255, 255, 0.45)",
                        boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.9)",
                      }}
                    >
                      Clear
                    </button>
                    <Link
                      href={menuLink}
                      onClick={() => setEditOrderOpen(false)}
                      className="rounded-xl border border-white/75 px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-white/75"
                      style={{
                        backgroundColor: "rgba(255, 255, 255, 0.55)",
                        boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.9)",
                      }}
                    >
                      ← Back to menu
                    </Link>
                    <button
                      type="button"
                      onClick={() => setEditOrderOpen(false)}
                      className="rounded-xl bg-[#ea580c] px-4 py-2 text-xs font-extrabold text-white shadow-[0_10px_22px_-8px_rgba(234,88,12,0.85),inset_0_1px_0_rgba(255,255,255,0.35)] transition hover:bg-orange-700"
                    >
                      Done
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="fi-root mx-auto max-w-2xl px-3 pt-6">
          <div className="lg-card p-6 text-sm lg-muted">Loading checkout...</div>
        </div>
      }
    >
      <CheckoutContent />
    </Suspense>
  );
}

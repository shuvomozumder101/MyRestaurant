"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { formatBDT } from "@/lib/api";
import { routes } from "@/lib/routes";
import { clearCart, readCart, type CartLine } from "@/lib/cart";
import {
  PAYMENT_METHODS,
  cleanPhone,
  createOrder,
  getCheckoutConfig,
  getOrder,
  getOrderPhone,
  getTableStatus,
  readCustomer,
  saveActiveTableOrder,
  saveCustomer,
  saveOrderPhone,
  validateCoupon,
  type CheckoutConfig,
  type CheckoutPaymentEntry,
  type OrderView,
  type PaymentMethodId,
} from "@/lib/checkout";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const PAYMENT_META = new Map(PAYMENT_METHODS.map((m) => [m.id, m]));

function OrderCheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tableNumber = Math.max(0, Number(searchParams.get("table") || 0));

  const [bag, setBag] = useState<CartLine[]>([]);
  const [bagLoaded, setBagLoaded] = useState(false);

  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);

  const [activeOrder, setActiveOrder] = useState<OrderView | null>(null);
  const [tableBooked, setTableBooked] = useState(false);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");

  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [couponMsg, setCouponMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);

  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId | null>(null);
  const [posBank, setPosBank] = useState("");
  const [walletNumber, setWalletNumber] = useState("");
  const [cardLast4, setCardLast4] = useState("");
  const [cardName, setCardName] = useState("");
  const [cardFlipped, setCardFlipped] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const couponReqId = useRef(0);

  const posBanks = useMemo(() => {
    const raw = config?.posBanks ?? [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const b of raw) {
      const clean = b?.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(clean);
      }
    }
    return list;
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

  const refreshTableStatus = useCallback(async () => {
    if (tableNumber <= 0) return;
    try {
      const status = await getTableStatus(tableNumber);
      setTableBooked(Boolean(status.isBooked));

      const ordNum = status.activeOrder?.orderNumber;
      if (!ordNum) {
        setActiveOrder(null);
        return;
      }

      const savedPhone = getOrderPhone(ordNum) || readCustomer()?.phone || customerPhone;
      if (savedPhone) {
        try {
          const full = await getOrder(ordNum, savedPhone);
          setActiveOrder(full);
          return;
        } catch {
          // Fall back to summary state below
        }
      }

      setActiveOrder((prev) =>
        prev && prev.orderNumber === ordNum
          ? {
              ...prev,
              status: status.activeOrder!.status,
              paymentStatus: status.activeOrder!.paymentStatus,
            }
          : null
      );
    } catch {
      // Ignore transient polling errors
    }
  }, [tableNumber, customerPhone]);

  useEffect(() => {
    setBag(readCart(tableNumber));
    const saved = readCustomer();
    if (saved) {
      setCustomerName(saved.name || "");
      setCustomerPhone(saved.phone || "");
    }
    setBagLoaded(true);
  }, [tableNumber]);

  useEffect(() => {
    let alive = true;
    getCheckoutConfig()
      .then((cfg) => {
        if (!alive) return;
        setConfig(cfg);
        const banks = (cfg.posBanks ?? []).map((b) => b.trim()).filter(Boolean);
        setPosBank((prev) => (prev && banks.includes(prev) ? prev : banks[0] ?? ""));
      })
      .catch(() => {
        if (!alive) return;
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
      })
      .finally(() => {
        if (alive) setConfigLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (tableNumber <= 0) return;
    void refreshTableStatus();
    const timer = window.setInterval(() => {
      void refreshTableStatus();
    }, 6000);
    return () => window.clearInterval(timer);
  }, [tableNumber, refreshTableStatus]);

  useEffect(() => {
    if (!configLoaded) return;
    if (enabledEntries.length === 0) {
      setSelectedEntryId(null);
      setPaymentMethod(null);
      return;
    }
    const stillExists =
      (selectedEntryId && enabledEntries.some((e) => e.id === selectedEntryId)) ||
      (paymentMethod && enabledEntries.some((e) => e.type === paymentMethod));
    if (!stillExists) {
      setSelectedEntryId(null);
      setPaymentMethod(null);
    }
  }, [configLoaded, enabledEntries, selectedEntryId, paymentMethod]);

  const subtotal = useMemo(
    () => round2(bag.reduce((sum, item) => sum + item.unitPrice * item.qty, 0)),
    [bag]
  );

  useEffect(() => {
    if (!bagLoaded || !coupon) return;
    setCoupon(null);
    setCouponMsg({
      type: "err",
      text: "Cart total changed — please re-apply your coupon.",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal]);

  const totals = useMemo(() => {
    const discount = Math.min(coupon?.discountAmount ?? 0, subtotal);
    const taxable = Math.max(0, subtotal - discount);
    const serviceCharge = round2((taxable * (config?.serviceChargePercent ?? 0)) / 100);
    const tax = round2((taxable * (config?.taxPercent ?? 0)) / 100);
    return {
      discount,
      tax,
      serviceCharge,
      total: round2(taxable + tax + serviceCharge),
    };
  }, [subtotal, coupon, config]);

  async function applyCouponCode() {
    const clean = couponInput.trim().toUpperCase();
    if (!clean || couponBusy) {
      if (!clean) setCouponMsg({ type: "err", text: "Paste or type a coupon code first." });
      return;
    }
    const reqId = ++couponReqId.current;
    setCouponBusy(true);
    setCouponMsg(null);
    try {
      const res = await validateCoupon(clean, subtotal);
      if (reqId !== couponReqId.current) return;
      if (res.valid) {
        setCoupon({
          code: res.code ?? clean,
          discountAmount: res.discountAmount ?? 0,
        });
        setCouponMsg({ type: "ok", text: res.message });
      } else {
        setCoupon(null);
        setCouponMsg({ type: "err", text: res.message });
      }
    } catch (e) {
      if (reqId !== couponReqId.current) return;
      setCoupon(null);
      setCouponMsg({
        type: "err",
        text: e instanceof Error ? e.message : "Could not validate coupon.",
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

  async function handlePlaceOrder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setError("");

    const cleanedPhone = cleanPhone(customerPhone);
    if (tableNumber <= 0) {
      return setError("No table found. Please scan the QR code on your table.");
    }
    if (bag.length === 0) {
      return setError("Your bag is empty. Add items from the menu first.");
    }
    if (customerName.trim().length < 2) {
      return setError("Please enter your name.");
    }
    if (!/^\+?\d{10,15}$/.test(cleanedPhone)) {
      return setError("Please enter a valid phone number.");
    }
    if (enabledEntries.length === 0) {
      return setError("No payment methods are currently enabled. Please ask staff.");
    }
    if (!paymentMethod) {
      return setError("Please choose a payment method.");
    }
    if (paymentMethod === "PosCard" && posBanks.length > 0 && !posBank.trim()) {
      return setError("Please select your bank for POS machine payment.");
    }

    setSubmitting(true);
    try {
      const created = await createOrder({
        tableNumber,
        customerName: customerName.trim(),
        customerPhone: cleanedPhone,
        paymentMethod,
        posBank: paymentMethod === "PosCard" ? posBank.trim() || null : null,
        couponCode: coupon?.code ?? null,
        items: bag.map((item) => ({
          foodItemId: item.itemId,
          quantity: item.qty,
          note: item.note || undefined,
          selections: item.options.map((o) => ({ group: o.group, labels: o.labels })),
        })),
      });

      saveCustomer(customerName.trim(), cleanedPhone);
      saveOrderPhone(created.orderNumber, cleanedPhone);
      saveActiveTableOrder(tableNumber, created.orderNumber);
      clearCart(tableNumber);
      setBag([]);
      setCoupon(null);
      setCouponInput("");
      setActiveOrder(created);
      setTableBooked(true);

      router.push(
        created.requiresPayment ? routes.pay(created.orderNumber) : routes.order(created.orderNumber)
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not place order.");
      setSubmitting(false);
    }
  }

  const selectedEntry = useMemo(
    () => enabledEntries.find((e) => e.id === selectedEntryId) ?? null,
    [enabledEntries, selectedEntryId]
  );

  const isMobileWallet =
    paymentMethod === "BKash" || paymentMethod === "Nagad" || paymentMethod === "Rocket";
  const isPos = paymentMethod === "PosCard";
  const isCard = paymentMethod === "Card";
  const isPayAtTable = paymentMethod === "Cash" || isPos;
  const noPaymentMethods = configLoaded && enabledEntries.length === 0;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <span className="rounded-full border border-amber-400/35 bg-amber-400/15 px-3 py-1 text-xs font-extrabold text-amber-200">
              Table #{tableNumber || "—"}
            </span>
            <h1 className="text-base font-black sm:text-lg">
              Checkout &amp; Kitchen Status
            </h1>
          </div>

          <Link
            href={routes.menu(tableNumber)}
            className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold hover:bg-white/10"
          >
            ← Back to Menu
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-6">
        {bagLoaded && bag.length > 0 && (
          <form
            onSubmit={handlePlaceOrder}
            className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]"
          >
            <div className="space-y-6">
              {error && (
                <div
                  role="alert"
                  className="rounded-2xl border border-rose-400/30 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-200"
                >
                  {error}
                </div>
              )}

              {/* 1. Guest Info */}
              <section className="space-y-4 rounded-3xl border border-white/10 bg-slate-900/85 p-5">
                <h2 className="text-lg font-black">1. Guest Info (Table #{tableNumber})</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="name" className="block text-xs text-slate-400">
                      Your Name
                    </label>
                    <input
                      id="name"
                      type="text"
                      required
                      placeholder="Your name"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-400"
                    />
                  </div>
                  <div>
                    <label htmlFor="phone" className="block text-xs text-slate-400">
                      Phone Number
                    </label>
                    <input
                      id="phone"
                      type="tel"
                      required
                      placeholder="017XXXXXXXX"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-400"
                    />
                  </div>
                </div>
              </section>

              {/* 2. Coupon Code */}
              <section className="space-y-3 rounded-3xl border border-white/10 bg-slate-900/85 p-5">
                <h2 className="text-lg font-black">2. Coupon Code</h2>
                {coupon ? (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-2.5 text-xs text-emerald-200">
                    <span>
                      🎟️ <strong>{coupon.code}</strong> applied ({formatBDT(coupon.discountAmount)} off)
                    </span>
                    <button
                      type="button"
                      onClick={removeCoupon}
                      className="rounded-lg bg-white/10 px-2.5 py-1 font-bold text-rose-200 hover:bg-white/20"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Paste coupon code"
                      value={couponInput}
                      onChange={(e) =>
                        setCouponInput(e.target.value.toUpperCase().replace(/\s/g, ""))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void applyCouponCode();
                        }
                      }}
                      className="flex-1 rounded-2xl border border-white/15 bg-white/5 px-4 py-3 font-mono text-sm font-bold tracking-wider text-white outline-none focus:border-orange-400"
                    />
                    <button
                      type="button"
                      disabled={couponBusy}
                      onClick={() => void applyCouponCode()}
                      className="rounded-2xl bg-white/15 px-5 py-3 text-xs font-black hover:bg-white/25 disabled:opacity-50"
                    >
                      {couponBusy ? "Checking..." : "Apply"}
                    </button>
                  </div>
                )}

                {couponMsg && (
                  <p
                    className={`text-xs font-semibold ${
                      couponMsg.type === "ok" ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {couponMsg.text}
                  </p>
                )}
              </section>

              {/* 3. Payment Method (Admin Settings Synced) */}
              <section className="space-y-4 rounded-3xl border border-white/10 bg-slate-900/85 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-black">3. Payment Method</h2>
                  {selectedEntry && (
                    <span className="rounded-full bg-orange-500/20 px-2.5 py-0.5 text-[11px] font-bold text-orange-200">
                      {selectedEntry.label}
                    </span>
                  )}
                </div>

                {!configLoaded ? (
                  <p className="text-xs text-slate-400">Loading payment options...</p>
                ) : enabledEntries.length === 0 ? (
                  <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-xs text-amber-200">
                    No payment methods are currently enabled in Settings. Please ask staff.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {enabledEntries.map((entry) => {
                      const meta = PAYMENT_META.get(entry.type);
                      const active = selectedEntryId === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => {
                            setSelectedEntryId(entry.id);
                            setPaymentMethod(entry.type);
                            if (entry.type === "PosCard") {
                              setPosBank((prev) =>
                                prev && posBanks.includes(prev) ? prev : posBanks[0] ?? ""
                              );
                            }
                            if (entry.type === "Card") {
                              setCardFlipped(true);
                              window.setTimeout(() => setCardFlipped(false), 900);
                            } else {
                              setCardFlipped(false);
                            }
                          }}
                          className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${
                            active
                              ? "border-orange-400 bg-orange-500/20 ring-2 ring-orange-400/30"
                              : "border-white/10 bg-white/5 hover:bg-white/10"
                          }`}
                        >
                          <span
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xs font-black text-white"
                            style={{ background: meta?.color ?? "#475569" }}
                          >
                            {meta?.badge ?? entry.type.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-black">{entry.label}</p>
                            <p className="truncate text-xs text-slate-400">
                              {entry.accountInfo
                                ? `${entry.mode} · ${entry.accountInfo}`
                                : meta?.hint ?? entry.mode}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {isPos && (
                  <div className="space-y-2.5 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs text-amber-100">
                    <p className="font-bold">Select POS Bank</p>
                    {posBanks.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {posBanks.map((bank) => (
                          <button
                            key={bank}
                            type="button"
                            onClick={() => setPosBank(bank)}
                            className={`rounded-xl border px-3 py-1.5 font-bold ${
                              posBank === bank
                                ? "border-amber-300 bg-amber-300 text-slate-950"
                                : "border-white/15 bg-white/5 text-slate-200"
                            }`}
                          >
                            {bank}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-amber-200/80">
                        No POS banks configured. Staff will bring an available machine.
                      </p>
                    )}
                  </div>
                )}

                {isMobileWallet && (
                  <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <input
                      type="tel"
                      placeholder={`${selectedEntry?.label ?? paymentMethod} reference/number (optional)`}
                      value={walletNumber}
                      onChange={(e) => setWalletNumber(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-400"
                    />
                  </div>
                )}

                {isCard && (
                  <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="mx-auto w-full max-w-[390px]" style={{ perspective: "1200px" }}>
                      <div
                        className="relative aspect-[1.586/1] w-full transition-transform duration-700 [transform-style:preserve-3d]"
                        style={{
                          transform: cardFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
                        }}
                      >
                        <div className="absolute inset-0 overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-br from-slate-700 via-slate-900 to-black p-5 shadow-2xl [backface-visibility:hidden]">
                          <div className="relative flex h-full flex-col justify-between">
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-black italic tracking-widest">
                                MY RESTAURANT
                              </span>
                              <span className="text-2xl" aria-hidden="true">💳</span>
                            </div>
                            <p className="font-mono text-base tracking-[0.16em] text-white">
                              •••• •••• •••• {cardLast4 || "••••"}
                            </p>
                            <div className="flex items-end justify-between">
                              <div>
                                <p className="text-[9px] uppercase tracking-widest text-slate-400">
                                  Card Holder
                                </p>
                                <p className="mt-1 text-xs font-bold uppercase tracking-wider">
                                  {cardName || "YOUR NAME"}
                                </p>
                              </div>
                              <span className="text-lg font-black italic text-orange-400">CARD</span>
                            </div>
                          </div>
                        </div>

                        <div
                          className="absolute inset-0 overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-br from-slate-800 to-black shadow-2xl [backface-visibility:hidden]"
                          style={{ transform: "rotateY(180deg)" }}
                        >
                          <div className="mt-7 h-11 w-full bg-black" />
                          <div className="px-5 pt-4">
                            <div className="flex h-9 items-center justify-end rounded-md bg-white px-3">
                              <span className="font-mono text-sm italic text-slate-900">
                                {cardLast4 || "••••"}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        placeholder="Cardholder name (preview)"
                        value={cardName}
                        onFocus={() => setCardFlipped(false)}
                        onChange={(e) => setCardName(e.target.value)}
                        className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-400 sm:col-span-2"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        placeholder="Last 4 digits (preview)"
                        value={cardLast4}
                        onFocus={() => setCardFlipped(true)}
                        onBlur={() => setCardFlipped(false)}
                        onChange={(e) =>
                          setCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))
                        }
                        className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 font-mono text-sm font-bold text-white outline-none focus:border-orange-400"
                      />
                      <div className="flex items-center justify-center rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-xs text-slate-400">
                        🔒 Visual preview only
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>

            {/* Bill Summary */}
            <aside className="rounded-3xl border border-white/10 bg-slate-900/90 p-5 shadow-xl lg:sticky lg:top-20">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                Table #{tableNumber}
              </p>
              <h2 className="text-lg font-black">Bill Summary</h2>

              <div className="mt-4 space-y-2 border-b border-white/10 pb-4 text-sm">
                {bag.map((item) => (
                  <div key={item.key} className="flex justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold">
                        {item.qty}× {item.name}
                      </p>
                      {item.options.length > 0 && (
                        <p className="truncate text-[11px] text-slate-400">
                          {item.options.map((o) => o.labels.join(", ")).join(" · ")}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 font-semibold">
                      {formatBDT(item.unitPrice * item.qty)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between text-slate-300">
                  <span>Subtotal</span>
                  <span>{formatBDT(subtotal)}</span>
                </div>
                {totals.discount > 0 && coupon && (
                  <div className="flex justify-between text-emerald-300">
                    <span>Coupon ({coupon.code})</span>
                    <span>−{formatBDT(totals.discount)}</span>
                  </div>
                )}
                {totals.serviceCharge > 0 && (
                  <div className="flex justify-between text-slate-400">
                    <span>Service charge ({config?.serviceChargePercent}%)</span>
                    <span>{formatBDT(totals.serviceCharge)}</span>
                  </div>
                )}
                {totals.tax > 0 && (
                  <div className="flex justify-between text-slate-400">
                    <span>Tax ({config?.taxPercent}%)</span>
                    <span>{formatBDT(totals.tax)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-white/10 pt-3 text-lg font-black">
                  <span>Total</span>
                  <span>{formatBDT(totals.total)}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || noPaymentMethods}
                className="mt-5 w-full rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 py-3.5 text-sm font-black text-slate-950 disabled:opacity-50"
              >
                {submitting
                  ? "Placing Order..."
                  : noPaymentMethods
                    ? "No Payment Methods"
                    : isPayAtTable || !paymentMethod
                      ? `Place Order · ${formatBDT(totals.total)}`
                      : `Continue to Payment · ${formatBDT(totals.total)}`}
              </button>

              <p className="mt-3 text-center text-[11px] text-slate-400">
                Est. prep time: {config?.estimatedMinutesMin ?? 10}–
                {config?.estimatedMinutesMax ?? 30} mins
              </p>
            </aside>
          </form>
        )}

        {/* Active Table Order Status */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-black">
                Table #{tableNumber} Active Order &amp; Prep Time
              </h2>
              <p className="text-xs text-slate-400">
                Synced live with kitchen &amp; billing settings.
              </p>
            </div>
            {bag.length === 0 && (
              <Link
                href={routes.menu(tableNumber)}
                className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-black text-slate-950"
              >
                + Add Items to Table #{tableNumber}
              </Link>
            )}
          </div>

          {!activeOrder ? (
            <div className="rounded-3xl border border-dashed border-white/15 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
              {tableBooked
                ? `Table #${tableNumber} has an active order. Enter your phone on the order page to view details.`
                : `No active orders placed for Table #${tableNumber} yet.`}
            </div>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-slate-900/90 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-black">
                      #{activeOrder.orderNumber}
                    </span>
                    <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-3 py-0.5 text-xs font-bold text-sky-200">
                      {activeOrder.status}
                    </span>
                    <span className="rounded-full border border-amber-400/30 bg-amber-400/15 px-3 py-0.5 text-xs font-bold text-amber-200">
                      {activeOrder.paymentStatus}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{activeOrder.paymentMethod}</p>
                </div>

                <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-2 text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-200/80">
                    Kitchen Prep Time
                  </p>
                  <p className="text-base font-black text-emerald-200">
                    ⏱️ {activeOrder.estimatedMinutesMin}–{activeOrder.estimatedMinutesMax} mins
                  </p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 text-sm font-black">
                <span>Total</span>
                <span>{formatBDT(activeOrder.total)}</span>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default function CustomerOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 p-6 text-slate-200">
          Loading checkout...
        </div>
      }
    >
      <OrderCheckoutContent />
    </Suspense>
  );
}

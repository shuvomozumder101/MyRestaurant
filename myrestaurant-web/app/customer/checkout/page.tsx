"use client";

import { routes } from "@/lib/routes";
import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { formatBDT } from "@/lib/api";
import { clearCart, readCart, type CartLine } from "@/lib/cart";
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
  type PaymentMethodId,
} from "@/lib/checkout";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const METHOD_GROUPS: { key: "cash" | "pos" | "mobile" | "card"; title: string }[] = [
  { key: "cash", title: "Pay at the table" },
  { key: "pos", title: "POS machine (at table)" },
  { key: "mobile", title: "Mobile banking" },
  { key: "card", title: "Card" },
];

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const table = Number(searchParams.get("table") || 0);

  const [lines, setLines] = useState<CartLine[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [config, setConfig] = useState<CheckoutConfig | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [method, setMethod] = useState<PaymentMethodId | null>(null);
  const [posBank, setPosBank] = useState<string>("");

  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [couponMsg, setCouponMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);

  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");

  const couponReqId = useRef(0);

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

  useEffect(() => {
    setLines(readCart(table));
    const saved = readCustomer();
    if (saved) {
      setName(saved.name || "");
      setPhone(saved.phone || "");
    }
    setLoaded(true);
  }, [table]);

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
            posBanks: [],
            estimatedMinutesMin: 10,
            estimatedMinutesMax: 30,
          });
          setPosBank("");
        }
      });
    return () => {
      active = false;
    };
  }, []);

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
    if (!method) return setError("Please choose a payment method.");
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

  if (!loaded) {
    return (
      <div className="fi-root mx-auto max-w-2xl px-3 pt-6">
        <div className="lg-card p-6 text-sm lg-muted">Loading...</div>
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="fi-root mx-auto max-w-2xl px-3 pt-6">
        <section className="lg-card p-8 text-center">
          <p className="text-4xl">🛒</p>
          <p className="mt-3 font-semibold">Your order is empty</p>
          <p className="lg-muted mt-1 text-sm">Add something tasty from the menu first.</p>
          <Link href={menuLink} className="lg-btn lg-btn-primary mt-5">
            Go to menu
          </Link>
        </section>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="fi-root ck-root mx-auto max-w-2xl space-y-4 px-3 pb-10 pt-3 md:px-6 md:pt-6"
    >
      <header className="lg-card flex items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <Link href={menuLink} className="lg-btn lg-btn-ghost fi-sm" aria-label="Back to menu">
            ← Menu
          </Link>
          <div>
            <h1 className="text-lg font-bold leading-tight">Checkout</h1>
            <p className="lg-muted text-xs">Almost done</p>
          </div>
        </div>
        {table > 0 ? (
          <span className="fi-pill fi-pill-table">🪑 Table {table}</span>
        ) : (
          <span className="fi-pill">No table</span>
        )}
      </header>

      {table <= 0 && (
        <div className="fi-toast fi-toast-error">
          <span>No table found. Please scan the QR code on your table to order.</span>
        </div>
      )}

      {/* 1. Order */}
      <section className="lg-card p-4 md:p-5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="ck-title">
            <span className="ck-num">1</span> Your order
          </h2>
          <Link href={menuLink} className="text-xs font-semibold underline">
            Edit order
          </Link>
        </div>
        <div>
          {lines.map((l) => (
            <div key={l.key} className="cm-line">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {l.qty} × {l.name}
                </p>
                {l.options.length > 0 && (
                  <p className="lg-muted text-xs">
                    {l.options.map((o) => o.labels.join(", ")).join(" · ")}
                  </p>
                )}
                {l.note && <p className="lg-muted text-xs italic">“{l.note}”</p>}
              </div>
              <p className="font-bold">{formatBDT(l.unitPrice * l.qty)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Details */}
      <section className="lg-card space-y-4 p-4 md:p-5">
        <h2 className="ck-title">
          <span className="ck-num">2</span> Your details
        </h2>
        <div>
          <label className="fi-label" htmlFor="ck-name">
            Name
          </label>
          <input
            id="ck-name"
            className="lg-input"
            autoComplete="name"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div>
          <label className="fi-label" htmlFor="ck-phone">
            Phone number
          </label>
          <input
            id="ck-phone"
            className="lg-input"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="01XXXXXXXXX"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <p className="lg-muted mt-1 text-[11px]">
            We use it to show you your order status.
          </p>
        </div>
      </section>

      {/* 3. Coupon */}
      <section className="lg-card space-y-3 p-4 md:p-5">
        <h2 className="ck-title">
          <span className="ck-num">3</span> Coupon{" "}
          <span className="lg-muted text-xs font-normal">(optional)</span>
        </h2>

        {coupon ? (
          <div className="fi-toast fi-toast-ok">
            <span>
              🎟️ <strong>{coupon.code}</strong> applied. You save {formatBDT(coupon.discountAmount)}.
            </span>
            <button type="button" onClick={removeCoupon}>
              Remove
            </button>
          </div>
        ) : (
          <>
            <div className="flex gap-2">
              <input
                className="lg-input uppercase"
                placeholder="Paste your coupon code"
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
                className="lg-btn lg-btn-ghost shrink-0"
                disabled={couponBusy || !couponInput.trim()}
                onClick={() => void applyCoupon()}
              >
                {couponBusy ? "Checking..." : "Apply"}
              </button>
            </div>
            {couponMsg && !couponMsg.ok && (
              <p className="text-sm font-medium" style={{ color: "var(--fi-red)" }}>
                {couponMsg.text}
              </p>
            )}
          </>
        )}
      </section>

      {/* 4. Payment */}
      <section className="lg-card space-y-5 p-4 md:p-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-extrabold text-white shadow-sm">
            4
          </span>
          <h2 className="text-base font-extrabold text-slate-900">
            Payment method
          </h2>
        </div>

        <div className="space-y-4">
          {METHOD_GROUPS.map((group) => {
            const items = PAYMENT_METHODS.filter((m) => m.group === group.key);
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
                  {items.map((m) => {
                    const active = method === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setMethod(m.id);
                          if (m.id === "PosCard") {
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
                          style={{ background: m.color }}
                        >
                          {m.badge}
                        </span>

                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-slate-900">
                            {m.label}
                          </span>
                          <span className="block truncate text-xs text-slate-500">
                            {m.hint}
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
                No POS banks are configured in Settings yet. The waiter will bring an available POS machine.
              </p>
            )}
          </div>
        )}

        {method && !isPayAtTable && (
          <div className="rounded-xl border border-blue-200/70 bg-blue-50/70 px-3.5 py-2.5 text-xs font-medium text-blue-800">
            You will complete payment on the next screen. Your order goes to the
            kitchen right after payment is confirmed.
          </div>
        )}
        {isCash && (
          <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            Your order is sent to the kitchen now. Please pay cash to the staff
            at your table.
          </div>
        )}
      </section>

      {/* Summary */}
      <section className="lg-card p-4 md:p-5">
        <div className="space-y-2.5 text-sm text-slate-700">
          <div className="flex items-center justify-between">
            <span>Subtotal</span>
            <span className="font-medium text-slate-900">{formatBDT(subtotal)}</span>
          </div>

          {totals.discount > 0 && (
            <div className="flex items-center justify-between font-medium text-emerald-700">
              <span>Discount {coupon ? `(${coupon.code})` : ""}</span>
              <span>− {formatBDT(totals.discount)}</span>
            </div>
          )}

          {totals.service > 0 && (
            <div className="flex items-center justify-between">
              <span>Service charge ({config?.serviceChargePercent}%)</span>
              <span className="font-medium text-slate-900">{formatBDT(totals.service)}</span>
            </div>
          )}

          {totals.tax > 0 && (
            <div className="flex items-center justify-between">
              <span>Tax ({config?.taxPercent}%)</span>
              <span className="font-medium text-slate-900">{formatBDT(totals.tax)}</span>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-slate-900/10 pt-3 text-base font-extrabold text-slate-900">
            <span>Total</span>
            <span>{formatBDT(totals.total)}</span>
          </div>
        </div>

        {error && (
          <div className="fi-toast fi-toast-error mt-4" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss">
              ✕
            </button>
          </div>
        )}

        <button
          type="submit"
          className="lg-btn lg-btn-primary mt-4 w-full"
          style={{ minHeight: 54, fontSize: "1rem" }}
          disabled={placing}
        >
          {placing
            ? "Placing order..."
            : isPayAtTable || !method
              ? `Place order · ${formatBDT(totals.total)}`
              : `Continue to payment · ${formatBDT(totals.total)}`}
        </button>

        <p className="lg-muted mt-3 text-center text-[11px]">
          Estimated preparation time: {config?.estimatedMinutesMin ?? 10}–
          {config?.estimatedMinutesMax ?? 30} minutes
        </p>
      </section>
    </form>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="fi-root mx-auto max-w-2xl px-3 pt-6">
          <div className="lg-card p-6 text-sm lg-muted">Loading...</div>
        </div>
      }
    >
      <CheckoutContent />
    </Suspense>
  );
}

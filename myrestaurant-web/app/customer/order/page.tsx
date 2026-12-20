"use client";

import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { CustomerBagItem } from "@/app/customer/menu/page";

type CouponType = "percentage" | "fixed";
type PaymentCategory = "Cash" | "Mobile Banking" | "Bank Card";
type MobileWallet = "bKash" | "Nagad" | "Rocket" | "Upay";

interface AppliedCoupon {
  code: string;
  type: CouponType;
  value: number;
  label: string;
}

interface PlacedTableOrder {
  id: number;
  orderNumber: string;
  tableNumber: string;
  customerName: string;
  customerPhone: string;
  items: CustomerBagItem[];
  subtotal: number;
  discount: number;
  tax: number;
  serviceCharge: number;
  total: number;
  paymentMethod: PaymentCategory;
  paymentStatus: "Pending" | "Paid";
  paymentDetail: string;
  couponCode?: string;
  status: "Confirmed" | "Preparing" | "Ready" | "Served" | "Completed" | "Cancelled";
  prepTimeMinutes: number | null;
  createdAt: string;
}

const BAG_PREFIX = "myrestaurant_bag_table_";
const ORDERS_KEY = "myrestaurant_table_orders_v1";

const COUPONS: Record<string, AppliedCoupon> = {
  WELCOME10: {
    code: "WELCOME10",
    type: "percentage",
    value: 10,
    label: "10% off",
  },
  FLAT100: {
    code: "FLAT100",
    type: "fixed",
    value: 100,
    label: "৳100 off",
  },
  FEAST20: {
    code: "FEAST20",
    type: "percentage",
    value: 20,
    label: "20% off",
  },
};

function formatBDT(amount: number): string {
  return `৳${Math.round(amount).toLocaleString("en-BD")}`;
}

function readBag(tableNo: string): CustomerBagItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${BAG_PREFIX}${tableNo}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function clearBag(tableNo: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${BAG_PREFIX}${tableNo}`);
  } catch {
    // Ignore storage errors
  }
}

function readOrders(): PlacedTableOrder[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOrders(list: PlacedTableOrder[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ORDERS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

function OrderCheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tableNumber = searchParams.get("table") || "4";

  const [bag, setBag] = useState<CustomerBagItem[]>([]);
  const [tableOrders, setTableOrders] = useState<PlacedTableOrder[]>([]);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");

  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  const [couponMsg, setCouponMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const [paymentMethod, setPaymentMethod] =
    useState<PaymentCategory>("Mobile Banking");
  const [wallet, setWallet] = useState<MobileWallet>("bKash");
  const [walletNumber, setWalletNumber] = useState("");
  const [cardLast4, setCardLast4] = useState("");
  const [cardName, setCardName] = useState("");
  const [cardFlipped, setCardFlipped] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const refreshTableOrders = useCallback(() => {
    const all = readOrders();
    setTableOrders(
      all.filter((o) => String(o.tableNumber) === String(tableNumber)),
    );
  }, [tableNumber]);

  useEffect(() => {
    setBag(readBag(tableNumber));
    refreshTableOrders();
    const timer = setInterval(refreshTableOrders, 4000);
    window.addEventListener("storage", refreshTableOrders);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", refreshTableOrders);
    };
  }, [tableNumber, refreshTableOrders]);

  const subtotal = useMemo(
    () => bag.reduce((s, item) => s + item.unitPrice * item.quantity, 0),
    [bag],
  );

  const discount = useMemo(() => {
    if (!coupon || subtotal <= 0) return 0;
    if (coupon.type === "percentage") {
      return Math.min(subtotal, (subtotal * coupon.value) / 100);
    }
    return Math.min(subtotal, coupon.value);
  }, [coupon, subtotal]);

  const afterDiscount = Math.max(0, subtotal - discount);
  const tax = Math.round(afterDiscount * 0.05);
  const serviceCharge = afterDiscount > 0 ? Math.round(afterDiscount * 0.05) : 0;
  const total = afterDiscount + tax + serviceCharge;

  function applyCouponCode() {
    const clean = couponInput.trim().toUpperCase();
    if (!clean) {
      setCouponMsg({ type: "err", text: "Paste or type a coupon code first." });
      return;
    }
    const match = COUPONS[clean];
    if (!match) {
      setCoupon(null);
      setCouponMsg({
        type: "err",
        text: `"${clean}" is not valid. Try WELCOME10, FLAT100, or FEAST20.`,
      });
      return;
    }
    setCoupon(match);
    setCouponMsg({ type: "ok", text: `Applied ${match.code} (${match.label})` });
  }

  function handlePlaceOrder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    if (bag.length === 0) {
      setError("Your bag is empty. Add items from the menu first.");
      return;
    }
    if (!customerName.trim() || !customerPhone.trim()) {
      setError("Please enter your name and phone number.");
      return;
    }
    if (paymentMethod === "Mobile Banking" && walletNumber.trim().length < 10) {
      setError(`Enter your ${wallet} account number.`);
      return;
    }
    if (paymentMethod === "Bank Card" && cardLast4.trim().length < 4) {
      setError("Enter the last 4 digits of your card.");
      return;
    }

    setSubmitting(true);

    const paymentDetail =
      paymentMethod === "Cash"
        ? "Pay Cash at Table / Counter"
        : paymentMethod === "Mobile Banking"
          ? `${wallet} (${walletNumber.trim()})`
          : `Card •••• ${cardLast4.trim()}${
              cardName.trim() ? ` (${cardName.trim()})` : ""
            }`;

    const created: PlacedTableOrder = {
      id: Date.now(),
      orderNumber: `ORD-${Math.floor(100000 + Math.random() * 900000)}`,
      tableNumber: String(tableNumber),
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      items: bag,
      subtotal,
      discount,
      tax,
      serviceCharge,
      total,
      paymentMethod,
      paymentStatus: paymentMethod === "Cash" ? "Pending" : "Paid",
      paymentDetail,
      couponCode: coupon?.code,
      status: "Confirmed",
      prepTimeMinutes: null,
      createdAt: new Date().toISOString(),
    };

    setTimeout(() => {
      const nextAll = [created, ...readOrders()];
      writeOrders(nextAll);
      clearBag(tableNumber);
      setBag([]);
      setCoupon(null);
      setCouponInput("");
      setSubmitting(false);
      refreshTableOrders();
    }, 300);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <span className="rounded-full border border-amber-400/35 bg-amber-400/15 px-3 py-1 text-xs font-extrabold text-amber-200">
              Table #{tableNumber}
            </span>
            <h1 className="text-base font-black sm:text-lg">
              Checkout &amp; Kitchen Status
            </h1>
          </div>

          <button
            type="button"
            onClick={() =>
              router.push(`/customer/menu?table=${encodeURIComponent(tableNumber)}`)
            }
            className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold hover:bg-white/10"
          >
            ← Back to Table #{tableNumber} Menu
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-6">
        {bag.length > 0 && (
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

              {/* Guest Info */}
              <section className="space-y-4 rounded-3xl border border-white/10 bg-slate-900/85 p-5">
                <h2 className="text-lg font-black">
                  1. Guest Info (Table #{tableNumber})
                </h2>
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
                      className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white"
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
                      className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white"
                    />
                  </div>
                </div>
              </section>

              {/* Coupon Code */}
              <section className="space-y-3 rounded-3xl border border-white/10 bg-slate-900/85 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-black">2. Coupon Code</h2>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.keys(COUPONS).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setCouponInput(code)}
                        className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-300"
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Paste coupon code"
                    value={couponInput}
                    onChange={(e) =>
                      setCouponInput(
                        e.target.value.toUpperCase().replace(/\s/g, ""),
                      )
                    }
                    className="flex-1 rounded-2xl border border-white/15 bg-white/5 px-4 py-3 font-mono text-sm font-bold tracking-wider text-white"
                  />
                  <button
                    type="button"
                    onClick={applyCouponCode}
                    className="rounded-2xl bg-white/15 px-5 py-3 text-xs font-black hover:bg-white/25"
                  >
                    Apply
                  </button>
                </div>

                {couponMsg && (
                  <p
                    className={`text-xs font-semibold ${
                      couponMsg.type === "ok"
                        ? "text-emerald-300"
                        : "text-rose-300"
                    }`}
                  >
                    {couponMsg.text}
                  </p>
                )}
              </section>

              {/* Payment Method */}
              <section className="space-y-4 rounded-3xl border border-white/10 bg-slate-900/85 p-5">
                <h2 className="text-lg font-black">3. Payment Method</h2>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(
                    [
                      { id: "Cash", label: "Cash", sub: "Pay at table", icon: "💵" },
                      {
                        id: "Mobile Banking",
                        label: "Mobile Banking",
                        sub: "bKash, Nagad, Rocket, Upay",
                        icon: "📱",
                      },
                      {
                        id: "Bank Card",
                        label: "Bank Card",
                        sub: "Debit / Credit Card",
                        icon: "💳",
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(opt.id);
                        if (opt.id === "Bank Card") {
                          // Briefly show the back of the card when Bank Card is selected.
                          setCardFlipped(true);
                          window.setTimeout(() => setCardFlipped(false), 900);
                        } else {
                          setCardFlipped(false);
                        }
                      }}
                      className={`rounded-2xl border p-4 text-left transition ${
                        paymentMethod === opt.id
                          ? "border-orange-400 bg-orange-500/20 ring-2 ring-orange-400/30"
                          : "border-white/10 bg-white/5 hover:bg-white/10"
                      }`}
                    >
                      <span className="text-2xl">{opt.icon}</span>
                      <p className="mt-2 text-sm font-black">{opt.label}</p>
                      <p className="text-xs text-slate-400">{opt.sub}</p>
                    </button>
                  ))}
                </div>

                {paymentMethod === "Mobile Banking" && (
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex flex-wrap gap-2">
                      {(["bKash", "Nagad", "Rocket", "Upay"] as const).map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setWallet(w)}
                          className={`rounded-xl border px-3.5 py-2 text-xs font-black ${
                            wallet === w
                              ? "border-pink-400 bg-pink-500/20 text-pink-200"
                              : "border-white/10 bg-white/5 text-slate-300"
                          }`}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                    <input
                      type="tel"
                      placeholder={`${wallet} number (e.g. 017XXXXXXXX)`}
                      value={walletNumber}
                      onChange={(e) => setWalletNumber(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white"
                    />
                  </div>
                )}

                {paymentMethod === "Bank Card" && (
                  <div className="space-y-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    {/* 3D bank card preview */}
                    <div
                      className="mx-auto w-full max-w-[390px]"
                      style={{ perspective: "1200px" }}
                    >
                      <div
                        className="relative aspect-[1.586/1] w-full transition-transform duration-700 [transform-style:preserve-3d]"
                        style={{
                          transform: cardFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
                        }}
                      >
                        {/* Front of card */}
                        <div
                          className="absolute inset-0 overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-br from-slate-700 via-slate-900 to-black p-5 shadow-2xl [backface-visibility:hidden]"
                        >
                          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-orange-500/20 blur-3xl" />
                          <div className="relative flex h-full flex-col justify-between">
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-black italic tracking-widest sm:text-base">
                                MY RESTAURANT
                              </span>
                              <span className="text-3xl" aria-hidden="true">💳</span>
                            </div>
                            <div>
                              <div className="mb-2 text-2xl" aria-hidden="true">▰▰▰▰</div>
                              <p className="font-mono text-base tracking-[0.16em] text-white sm:text-lg">
                                •••• •••• •••• {cardLast4 || "••••"}
                              </p>
                            </div>
                            <div className="flex items-end justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-[9px] uppercase tracking-widest text-slate-400">
                                  Card Holder
                                </p>
                                <p className="mt-1 truncate text-xs font-bold uppercase tracking-wider sm:text-sm">
                                  {cardName || "YOUR NAME"}
                                </p>
                              </div>
                              <span className="text-xl font-black italic text-orange-400">CARD</span>
                            </div>
                          </div>
                        </div>

                        {/* Back of card */}
                        <div
                          className="absolute inset-0 overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-br from-slate-800 to-black shadow-2xl [backface-visibility:hidden]"
                          style={{ transform: "rotateY(180deg)" }}
                        >
                          <div className="mt-7 h-12 w-full bg-black" />
                          <div className="px-5 pt-4">
                            <div className="flex h-10 items-center justify-end rounded-md bg-white px-3">
                              <span className="font-mono text-sm italic text-slate-900">
                                {cardLast4 || "••••"}
                              </span>
                            </div>
                            <p className="mt-5 text-right text-xs text-slate-400">CARD SECURITY</p>
                            <p className="mt-4 text-[10px] tracking-wider text-slate-500">
                              THANK YOU FOR YOUR PAYMENT
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Card preview inputs */}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        autoComplete="cc-name"
                        placeholder="Cardholder name"
                        value={cardName}
                        onFocus={() => setCardFlipped(false)}
                        onChange={(e) => setCardName(e.target.value)}
                        className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-3 text-sm text-white outline-none focus:border-orange-400 sm:col-span-2"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        autoComplete="off"
                        placeholder="Last 4 digits"
                        value={cardLast4}
                        onFocus={() => setCardFlipped(true)}
                        onBlur={() => setCardFlipped(false)}
                        onChange={(e) =>
                          setCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))
                        }
                        className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-3 font-mono text-sm font-bold text-white outline-none focus:border-orange-400"
                      />
                      <div className="flex items-center justify-center rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-xs text-slate-400">
                        <span>🔒 Demo card preview</span>
                      </div>
                    </div>
                    <p className="text-center text-xs text-slate-500">
                      This is a visual preview only. Do not enter full card details here.
                    </p>
                  </div>
                )}
              </section>
            </div>

            <aside className="rounded-3xl border border-white/10 bg-slate-900/90 p-5 shadow-xl lg:sticky lg:top-20">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                Table #{tableNumber}
              </p>
              <h2 className="text-lg font-black">Bill Summary</h2>

              <div className="mt-4 space-y-2 border-b border-white/10 pb-4 text-sm">
                {bag.map((item) => (
                  <div key={item.cartKey} className="flex justify-between gap-2">
                    <div>
                      <p className="font-bold">
                        {item.quantity}× {item.name}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {item.size} · {item.quality} · 🌶️ {item.spicy}
                      </p>
                    </div>
                    <span className="font-semibold">
                      {formatBDT(item.unitPrice * item.quantity)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between text-slate-300">
                  <span>Subtotal</span>
                  <span>{formatBDT(subtotal)}</span>
                </div>
                {discount > 0 && coupon && (
                  <div className="flex justify-between text-emerald-300">
                    <span>Coupon ({coupon.code})</span>
                    <span>−{formatBDT(discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-400">
                  <span>VAT &amp; Service (10%)</span>
                  <span>{formatBDT(tax + serviceCharge)}</span>
                </div>
                <div className="flex justify-between border-t border-white/10 pt-3 text-lg font-black">
                  <span>Total</span>
                  <span>{formatBDT(total)}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="mt-5 w-full rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 py-3.5 text-sm font-black text-slate-950 disabled:opacity-50"
              >
                {submitting
                  ? "Placing Order..."
                  : `Complete Order · ${formatBDT(total)}`}
              </button>
            </aside>
          </form>
        )}

        {/* Table Orders & Kitchen Prep Time View */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-black">
                Table #{tableNumber} Active Orders &amp; Prep Time
              </h2>
              <p className="text-xs text-slate-400">
                Kitchen sets estimated preparation time (e.g. 20–30 mins) for your table orders.
              </p>
            </div>
            {bag.length === 0 && (
              <button
                type="button"
                onClick={() =>
                  router.push(
                    `/customer/menu?table=${encodeURIComponent(tableNumber)}`,
                  )
                }
                className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-black text-slate-950"
              >
                + Add Items to Table #{tableNumber}
              </button>
            )}
          </div>

          {tableOrders.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-white/15 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
              No orders placed for Table #{tableNumber} yet.
            </div>
          ) : (
            <div className="space-y-4">
              {tableOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="rounded-3xl border border-white/10 bg-slate-900/90 p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-black">
                          #{ord.orderNumber}
                        </span>
                        <span className="rounded-full border border-amber-400/35 bg-amber-400/15 px-3 py-0.5 text-xs font-bold text-amber-200">
                          Table #{ord.tableNumber}
                        </span>
                        <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-3 py-0.5 text-xs font-bold text-sky-200">
                          {ord.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {ord.paymentMethod} · {ord.paymentDetail}
                      </p>
                    </div>

                    <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-2 text-right">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-200/80">
                        Kitchen Prep Time
                      </p>
                      <p className="text-base font-black text-emerald-200">
                        {ord.prepTimeMinutes
                          ? `⏱️ ${ord.prepTimeMinutes} mins`
                          : "⏳ Pending kitchen time"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 divide-y divide-white/10 border-t border-white/10 pt-2 text-sm">
                    {ord.items.map((it) => (
                      <div
                        key={it.cartKey}
                        className="flex justify-between gap-2 py-1.5"
                      >
                        <span>
                          {it.quantity}× {it.name}{" "}
                          <span className="text-xs text-slate-400">
                            ({it.size}, {it.quality}, 🌶️ {it.spicy})
                          </span>
                        </span>
                        <span className="font-semibold">
                          {formatBDT(it.unitPrice * it.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex justify-between border-t border-white/10 pt-2.5 text-sm font-black">
                    <span>Total Paid / Due</span>
                    <span>{formatBDT(ord.total)}</span>
                  </div>
                </div>
              ))}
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

"use client";

import { routes } from "@/lib/routes";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { formatBDT } from "@/lib/api";
import { clearActiveTableOrder, PAYMENT_METHODS } from "@/lib/checkout";
import { useOrder } from "@/lib/useOrder";

const STEPS = ["Received", "Preparing", "Ready", "Served"];

function stepIndex(status: string) {
  switch (status) {
    case "Confirmed":
      return 0;
    case "Preparing":
      return 1;
    case "Ready":
      return 2;
    case "Served":
    case "Completed":
      return 3;
    default:
      return -1;
  }
}

function OrderLoadingFallback() {
  return (
    <div className="fi-root mx-auto max-w-md px-3 pt-8">
      <div className="lg-card p-6 text-sm text-slate-600">Loading your order...</div>
    </div>
  );
}

function OrderContent() {
  const params = useParams<{ orderNumber: string }>();
  const rawParam = String(params?.orderNumber || "");
  const orderNumber =
    rawParam && rawParam !== "undefined" ? decodeURIComponent(rawParam) : "";

  // refresh every 8 seconds so the customer sees the kitchen progress
  const { order, error, loading, submitPhone } = useOrder(orderNumber, 8000);
  const [phoneInput, setPhoneInput] = useState("");

  useEffect(() => {
    if (!order) return;
    if (order.status === "Completed" || order.status === "Cancelled") {
      clearActiveTableOrder(order.tableNumber);
    }
  }, [order]);

  if (loading) {
    return <OrderLoadingFallback />;
  }

  if (!order) {
    return (
      <div className="fi-root mx-auto max-w-md px-3 pt-8">
        <form
          className="lg-card space-y-4 p-6"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            submitPhone(phoneInput);
          }}
        >
          <h1 className="text-lg font-bold text-slate-900">Find your order</h1>
          <p className="text-sm text-slate-600">
            {orderNumber
              ? `Enter the phone number you used for order ${orderNumber}.`
              : "No order number was found in the link. Return to the menu to place a new order."}
          </p>
          {error && (
            <div className="fi-toast fi-toast-error">
              <span>{error}</span>
            </div>
          )}
          {orderNumber ? (
            <>
              <input
                className="lg-input"
                type="tel"
                inputMode="tel"
                placeholder="01XXXXXXXXX"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
              />
              <button
                type="submit"
                className="lg-btn lg-btn-primary w-full"
                disabled={!phoneInput.trim()}
              >
                Show my order
              </button>
            </>
          ) : (
            <Link href={routes.menu(0)} className="lg-btn lg-btn-primary w-full">
              Go to menu
            </Link>
          )}
        </form>
      </div>
    );
  }

  const step = stepIndex(order.status);
  const cancelled = order.status === "Cancelled";
  const waitingPayment = order.status === "PendingPayment";
  const method = PAYMENT_METHODS.find((m) => m.id === order.paymentMethod);
  const methodLabel = method?.label ?? order.paymentMethod;
  const isCash = order.paymentMethod === "Cash";

  let heading = "Order placed!";
  let sub = `Thank you, ${order.customerName}. Your order is with the kitchen.`;
  let icon = "✓";
  let badgeBg = "linear-gradient(135deg,#22c55e,#16a34a)";
  if (cancelled) {
    heading = "Order cancelled";
    sub = "Please ask the staff if you need help.";
    icon = "✕";
    badgeBg = "linear-gradient(135deg,#f87171,#dc2626)";
  } else if (waitingPayment) {
    heading = "Waiting for payment";
    sub = "Your order will go to the kitchen after the payment is confirmed.";
    icon = "⏳";
    badgeBg = "linear-gradient(135deg,#fbbf24,#f59e0b)";
  } else if (step === 3) {
    heading = "Enjoy your meal!";
    sub = "Your order has been served.";
  } else if (step === 2) {
    heading = "Your order is ready";
    sub = "It will be at your table in a moment.";
  } else if (step === 1) {
    heading = "Being prepared";
    sub = "The kitchen is cooking your order.";
  }

  return (
    <div className="fi-root mx-auto max-w-md space-y-4 px-3 pb-10 pt-6">
      <section className="lg-card space-y-3 p-6 text-center">
        <div
          className="mx-auto flex h-14 w-14 items-center justify-center rounded-full text-2xl font-extrabold text-white shadow-md"
          style={{ background: badgeBg }}
        >
          {icon}
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
          {heading}
        </h1>
        <p className="text-sm text-slate-600">{sub}</p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <span className="rounded-full border border-slate-900/10 bg-white/80 px-3 py-1 font-mono text-xs font-bold text-slate-800">
            #{order.orderNumber}
          </span>
          <span className="rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
            🪑 Table {order.tableNumber}
          </span>
        </div>
      </section>

      {!cancelled && !waitingPayment && (
        <section className="lg-card space-y-4 p-5">
          <div className="grid grid-cols-4 gap-2">
            {STEPS.map((label, i) => {
              const done = i <= step;
              const current = i === step;
              return (
                <div key={label} className="flex flex-col items-center gap-1.5 text-center">
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      done
                        ? "bg-emerald-600 text-white"
                        : "border border-slate-300 bg-white text-slate-500"
                    } ${current ? "ring-4 ring-emerald-500/20" : ""}`}
                  >
                    {done ? "✓" : i + 1}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      current ? "text-slate-900" : "text-slate-500"
                    }`}
                  >
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
          {step < 2 && (
            <p className="text-center text-xs text-slate-500">
              Estimated time: {order.estimatedMinutesMin}–{order.estimatedMinutesMax} minutes
            </p>
          )}
        </section>
      )}

      {/* Payment info */}
      <section className="lg-card space-y-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white"
              style={{ background: method?.color ?? "#64748b" }}
            >
              {method?.badge ?? "৳"}
            </span>
            <div>
              <p className="font-bold leading-tight text-slate-900">{methodLabel}</p>
              <p className="text-xs leading-tight text-slate-500">
                {order.paymentStatus === "Paid"
                  ? "Payment received"
                  : isCash
                    ? "Pay at your table"
                    : order.paymentStatus === "Failed"
                      ? "Payment failed"
                      : "Payment pending"}
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-bold ${
              order.paymentStatus === "Paid"
                ? "bg-emerald-100 text-emerald-900"
                : order.paymentStatus === "Failed"
                  ? "bg-rose-100 text-rose-900"
                  : "bg-amber-100 text-amber-900"
            }`}
          >
            {order.paymentStatus === "Paid"
              ? "Paid"
              : order.paymentStatus === "Failed"
                ? "Failed"
                : "Pending"}
          </span>
        </div>

        {isCash && order.paymentStatus !== "Paid" && !cancelled && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
            Please give <strong>{formatBDT(order.total)}</strong> in cash to the staff at your
            table.
          </div>
        )}

        {order.requiresPayment && (
          <Link href={routes.pay(order.orderNumber)} className="lg-btn lg-btn-primary w-full">
            {order.paymentStatus === "Failed" ? "Try payment again" : "Complete payment"}
          </Link>
        )}
      </section>

      {/* Items and totals */}
      <section className="lg-card p-5">
        <h2 className="mb-2 text-base font-bold text-slate-900">Your items</h2>
        <div className="divide-y divide-slate-900/10">
          {order.items.map((it, i) => (
            <div key={i} className="flex items-start justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">
                  {it.quantity} × {it.name}
                </p>
                {it.options && <p className="text-xs text-slate-500">{it.options}</p>}
                {it.note && <p className="text-xs italic text-slate-500">“{it.note}”</p>}
              </div>
              <p className="font-bold tabular-nums text-slate-900">{formatBDT(it.lineTotal)}</p>
            </div>
          ))}
        </div>

        <div className="mt-3 space-y-2 border-t border-slate-900/10 pt-3 text-sm">
          <div className="flex items-center justify-between text-slate-700">
            <span>Subtotal</span>
            <span className="font-medium tabular-nums text-slate-900">
              {formatBDT(order.subtotal)}
            </span>
          </div>
          {order.discountAmount > 0 && (
            <div className="flex items-center justify-between font-medium text-emerald-700">
              <span>Discount {order.couponCode ? `(${order.couponCode})` : ""}</span>
              <span className="tabular-nums">− {formatBDT(order.discountAmount)}</span>
            </div>
          )}
          {order.serviceChargeAmount > 0 && (
            <div className="flex items-center justify-between text-slate-700">
              <span>Service charge</span>
              <span className="font-medium tabular-nums text-slate-900">
                {formatBDT(order.serviceChargeAmount)}
              </span>
            </div>
          )}
          {order.taxAmount > 0 && (
            <div className="flex items-center justify-between text-slate-700">
              <span>Tax</span>
              <span className="font-medium tabular-nums text-slate-900">
                {formatBDT(order.taxAmount)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-slate-900/10 pt-2.5 text-base font-extrabold text-slate-900">
            <span>Total</span>
            <span className="tabular-nums">{formatBDT(order.total)}</span>
          </div>
        </div>
      </section>

      <Link href={routes.menu(order.tableNumber)} className="lg-btn lg-btn-ghost w-full">
        ＋ Order more
      </Link>
    </div>
  );
}

export default function OrderPage() {
  return (
    <Suspense fallback={<OrderLoadingFallback />}>
      <OrderContent />
    </Suspense>
  );
}

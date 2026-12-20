"use client";

import { routes } from "@/lib/routes";
import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { formatBDT } from "@/lib/api";
import {
  demoPay,
  getOrderPhone,
  PAYMENT_METHODS,
  readCustomer,
} from "@/lib/checkout";
import { useOrder } from "@/lib/useOrder";
import { FlipCardPaymentForm } from "@/app/admin/components/FlipBankCard";

function PayLoadingFallback() {
  return (
    <div className="fi-root mx-auto max-w-md px-3 pt-8">
      <div className="lg-card p-6 text-sm text-slate-600">
        Loading payment screen...
      </div>
    </div>
  );
}

function PayContent() {
  const params = useParams<{ orderNumber: string }>();
  const router = useRouter();
  const rawParam = String(params?.orderNumber || "");
  const orderNumber =
    rawParam && rawParam !== "undefined" ? decodeURIComponent(rawParam) : "";

  const { order, error, loading, needsPhone, submitPhone, reload } = useOrder(
    orderNumber,
    0,
  );
  const [phoneInput, setPhoneInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  function resolvePhone() {
    return (
      getOrderPhone(orderNumber) ||
      readCustomer()?.phone ||
      phoneInput.trim()
    );
  }

  async function handlePay(success: boolean) {
    const phone = resolvePhone();
    if (!orderNumber || !phone) {
      setActionError("Missing order reference or phone number.");
      return;
    }

    setBusy(true);
    setActionError("");

    try {
      const updated = await demoPay(orderNumber, phone, success);
      await reload();
      if (success && !updated.requiresPayment) {
        router.push(routes.order(updated.orderNumber));
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not process payment.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <PayLoadingFallback />;
  }

  if (!order) {
    return (
      <div className="fi-root mx-auto max-w-md space-y-4 px-3 pt-8">
        <form
          className="lg-card space-y-4 p-6"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (orderNumber) submitPhone(phoneInput);
          }}
        >
          <h1 className="text-lg font-bold text-slate-900">
            {needsPhone ? "Verify your phone number" : "Order not found"}
          </h1>
          <p className="text-sm text-slate-600">
            {orderNumber
              ? error ||
                `Enter the phone number used for order ${orderNumber} to continue.`
              : "We could not find this order to complete payment. Open your order page to enter your phone number."}
          </p>
          {(error || actionError) && (
            <div className="fi-toast fi-toast-error" role="alert">
              <span>{actionError || error}</span>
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
                Continue to payment
              </button>
            </>
          ) : (
            <Link href={routes.menu(0)} className="lg-btn lg-btn-ghost w-full">
              Back to menu
            </Link>
          )}
        </form>
      </div>
    );
  }

  const method = PAYMENT_METHODS.find((m) => m.id === order.paymentMethod);
  const methodLabel = method?.label ?? order.paymentMethod;
  const isCard = order.paymentMethod === "Card";
  const isPaid = order.paymentStatus === "Paid";

  return (
    <div className="fi-root mx-auto max-w-md space-y-4 px-3 pb-10 pt-6">
      <section className="lg-card space-y-4 p-6">
        {!isCard && (
          <div className="text-center">
            <span
              className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl text-base font-extrabold text-white shadow-sm"
              style={{ background: method?.color ?? "#2563eb" }}
            >
              {method?.badge ?? "৳"}
            </span>
          </div>
        )}

        <div className="space-y-1 text-center">
          <p className="text-sm font-semibold text-slate-600">
            Pay with {methodLabel}
          </p>
          <p className="text-3xl font-black tracking-tight tabular-nums text-slate-900">
            {formatBDT(order.total)}
          </p>
          <p className="text-xs text-slate-500">
            Order {order.orderNumber} · Table {order.tableNumber}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-300/80 bg-amber-50/90 px-4 py-3 text-xs leading-relaxed text-amber-950">
          <strong>Test payment.</strong> This is a practice screen. No real money
          is taken. The real {methodLabel} payment will be connected later.
        </div>

        {(error || actionError) && (
          <div className="fi-toast fi-toast-error" role="alert">
            <span>{actionError || error}</span>
          </div>
        )}

        {isPaid ? (
          <div className="space-y-3 text-center">
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900">
              Payment confirmed!
            </div>
            <Link
              href={routes.order(order.orderNumber)}
              className="lg-btn lg-btn-primary w-full"
            >
              View order status
            </Link>
          </div>
        ) : isCard ? (
          <FlipCardPaymentForm
            holderName={order.customerName}
            amountLabel={formatBDT(order.total)}
            busy={busy}
            onSubmit={async () => {
              await handlePay(true);
            }}
          />
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePay(true)}
            className="lg-btn lg-btn-primary w-full"
            style={{ minHeight: 50 }}
          >
            {busy ? "Processing payment..." : `Pay ${formatBDT(order.total)}`}
          </button>
        )}

        {!isPaid && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePay(false)}
            className="lg-btn lg-btn-ghost w-full"
          >
            Test a failed payment
          </button>
        )}

        <p className="pt-1 text-center text-xs text-slate-600">
          Want to pay with cash instead?{" "}
          <Link
            href={routes.order(order.orderNumber)}
            className="font-bold text-slate-900 underline"
          >
            Ask the staff
          </Link>
        </p>
      </section>
    </div>
  );
}

export default function PayPage() {
  return (
    <Suspense fallback={<PayLoadingFallback />}>
      <PayContent />
    </Suspense>
  );
}

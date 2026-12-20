"use client";

import { useMemo, useState, type FormEvent } from "react";

type FlipCardPaymentFormProps = {
  holderName: string;
  amountLabel: string;
  busy?: boolean;
  onSubmit: (payload: {
    cardholderName: string;
    last4: string;
    expiry: string;
  }) => void | Promise<void>;
};

function formatCardNumber(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, 16);
  return digits.replace(/(.{4})/g, "$1 ").trim();
}

function formatExpiry(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function detectBrand(digits: string): "VISA" | "MASTERCARD" | "CARD" {
  if (digits.startsWith("4")) return "VISA";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "MASTERCARD";
  return "CARD";
}

export function FlipCardPaymentForm({
  holderName,
  amountLabel,
  busy = false,
  onSubmit,
}: FlipCardPaymentFormProps) {
  const [name, setName] = useState(holderName);
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");
  const [flipped, setFlipped] = useState(false);
  const [formError, setFormError] = useState("");

  const digits = useMemo(() => cardNumber.replace(/\D/g, ""), [cardNumber]);
  const brand = useMemo(() => detectBrand(digits), [digits]);
  const last4 = digits.slice(-4).padEnd(4, "•");

  const displayNumber = useMemo(() => {
    const padded = digits.padEnd(16, "•");
    return padded.replace(/(.{4})/g, "$1 ").trim();
  }, [digits]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError("");

    if (name.trim().length < 2) {
      return setFormError("Please enter the cardholder name.");
    }
    if (digits.length < 15) {
      return setFormError("Please enter a valid card number.");
    }
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
      return setFormError("Please enter expiry as MM/YY.");
    }
    if (!/^\d{3,4}$/.test(cvv)) {
      return setFormError("Please enter a 3- or 4-digit CVV.");
    }

    await onSubmit({
      cardholderName: name.trim(),
      last4: digits.slice(-4),
      expiry,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* 3D Flip Card */}
      <div className="mx-auto w-full max-w-sm" style={{ perspective: "1100px" }}>
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          aria-label="Flip card preview"
          aria-pressed={flipped}
          className="relative h-48 w-full cursor-pointer text-left focus:outline-none"
          style={{
            transformStyle: "preserve-3d",
            transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)",
            transition: "transform 650ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          {/* FRONT */}
          <div
            className="absolute inset-0 flex flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-blue-900 to-indigo-700 p-5 text-white shadow-xl"
            style={{ backfaceVisibility: "hidden" }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="h-8 w-11 rounded-md border border-amber-200/60 bg-gradient-to-br from-amber-200 to-amber-400/90 shadow-inner" />
                <span className="text-[11px] font-semibold uppercase tracking-widest text-white/75">
                  Contactless
                </span>
              </div>
              <span className="rounded-md bg-white/15 px-2.5 py-1 text-xs font-extrabold tracking-wider">
                {brand}
              </span>
            </div>

            <p className="font-mono text-lg tracking-[0.2em] text-white/95 tabular-nums sm:text-xl">
              {displayNumber}
            </p>

            <div className="flex items-end justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] uppercase tracking-wider text-white/60">
                  Card holder
                </p>
                <p className="truncate text-sm font-bold tracking-wide">
                  {(name || "YOUR NAME").toUpperCase()}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] uppercase tracking-wider text-white/60">
                  Expires
                </p>
                <p className="font-mono text-sm font-bold tabular-nums">
                  {expiry || "MM/YY"}
                </p>
              </div>
            </div>
          </div>

          {/* BACK */}
          <div
            className="absolute inset-0 flex flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-slate-800 via-slate-900 to-blue-950 py-5 text-white shadow-xl"
            style={{
              backfaceVisibility: "hidden",
              transform: "rotateY(180deg)",
            }}
          >
            <div className="h-10 w-full bg-black/80" />

            <div className="px-5">
              <div className="flex items-center justify-end">
                <span className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/70">
                  CVV / CVC
                </span>
              </div>
              <div className="flex h-9 items-center justify-end rounded-md bg-white px-3 font-mono text-sm font-bold tracking-widest text-slate-900 tabular-nums">
                {cvv || "•••"}
              </div>
            </div>

            <div className="flex items-center justify-between px-5 text-[11px] text-white/70">
              <span>Card ending in {last4}</span>
              <span className="font-semibold text-white/90">Tap to flip back</span>
            </div>
          </div>
        </button>
      </div>

      {/* Inputs */}
      <div className="space-y-3">
        <div>
          <label className="fi-label" htmlFor="card-holder">
            Cardholder name
          </label>
          <input
            id="card-holder"
            className="lg-input"
            autoComplete="cc-name"
            placeholder="Name on card"
            value={name}
            onFocus={() => setFlipped(false)}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div>
          <label className="fi-label" htmlFor="card-number">
            Card number
          </label>
          <input
            id="card-number"
            className="lg-input font-mono tabular-nums"
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="1234 5678 9012 3456"
            value={cardNumber}
            onFocus={() => setFlipped(false)}
            onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="fi-label" htmlFor="card-expiry">
              Expiry (MM/YY)
            </label>
            <input
              id="card-expiry"
              className="lg-input font-mono tabular-nums"
              inputMode="numeric"
              autoComplete="cc-exp"
              placeholder="12/29"
              value={expiry}
              onFocus={() => setFlipped(false)}
              onChange={(e) => setExpiry(formatExpiry(e.target.value))}
            />
          </div>

          <div>
            <label className="fi-label" htmlFor="card-cvv">
              CVV
            </label>
            <input
              id="card-cvv"
              className="lg-input font-mono tabular-nums"
              type="password"
              inputMode="numeric"
              autoComplete="cc-csc"
              maxLength={4}
              placeholder="123"
              value={cvv}
              onFocus={() => setFlipped(true)}
              onBlur={() => setFlipped(false)}
              onChange={(e) => setCvv(e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
          </div>
        </div>
      </div>

      {formError && (
        <div className="fi-toast fi-toast-error" role="alert">
          <span>{formError}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={busy}
        className="lg-btn lg-btn-primary w-full"
        style={{ minHeight: 50 }}
      >
        {busy ? "Processing payment..." : `Pay ${amountLabel}`}
      </button>
    </form>
  );
}

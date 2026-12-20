"use client";

import { useEffect, useState, type FormEvent } from "react";
import AdminShell from "@/app/admin/components/AdminShell";
import {
  deleteCoupon,
  formatBDT,
  getCoupons,
  saveCoupon,
  type Coupon,
} from "@/lib/api";
import { getToken } from "@/lib/auth";

type CouponType = "percentage" | "fixed";
type CouponStatus = "Active" | "Scheduled" | "Expired" | "Paused";

function toDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getDefaultDates() {
  const today = new Date();
  const end = new Date(today);
  end.setDate(end.getDate() + 30);

  return {
    today: toDateInputValue(today),
    start: toDateInputValue(today),
    end: toDateInputValue(end),
  };
}

function getCouponStatus(coupon: Coupon, today: string): CouponStatus {
  if (!coupon.active) return "Paused";
  if (!today) return "Active";

  if (coupon.endDate < today) return "Expired";
  if (coupon.startDate > today) return "Scheduled";
  return "Active";
}

function getStatusBadgeClasses(status: CouponStatus) {
  switch (status) {
    case "Active":
      return "border-emerald-300/30 bg-emerald-300/15 text-emerald-200";
    case "Scheduled":
      return "border-sky-300/30 bg-sky-300/15 text-sky-200";
    case "Expired":
      return "border-rose-300/30 bg-rose-300/15 text-rose-200";
    case "Paused":
      return "border-white/20 bg-white/10 text-white/65";
  }
}

function CouponCard({
  coupon,
  today,
  busy,
  onToggle,
  onDelete,
}: {
  coupon: Coupon;
  today: string;
  busy: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const status = getCouponStatus(coupon, today);
  const discount =
    coupon.type === "percentage"
      ? `${coupon.value}%`
      : formatBDT(coupon.value);

  return (
    <article className="group relative [perspective:1200px]">
      <div className="relative flex min-h-[228px] flex-col justify-between overflow-hidden rounded-[26px] border border-white/20 bg-gradient-to-br from-slate-950 via-slate-800 to-slate-950 p-5 text-white shadow-[0_18px_35px_-18px_rgba(15,23,42,0.8)] transition duration-300 ease-out [transform:rotateX(0deg)_rotateY(0deg)] group-hover:-translate-y-2 group-hover:shadow-[0_28px_48px_-18px_rgba(15,23,42,0.75)] group-hover:[transform:rotateX(3deg)_rotateY(-3deg)]">
        <div className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-cyan-300/15 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-20 -left-12 h-44 w-44 rounded-full bg-fuchsia-400/15 blur-2xl" />

        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-white/55">
              Discount voucher
            </p>
            <p className="mt-1 text-sm font-semibold text-white/90">
              {coupon.type === "percentage"
                ? "Percentage offer"
                : "Fixed discount"}
            </p>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${getStatusBadgeClasses(status)}`}
          >
            {status}
          </span>
        </div>

        <div className="relative mt-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-4xl font-black leading-none tracking-tight sm:text-5xl">
              {discount}
            </p>
            <p className="mt-2 text-xs font-medium text-white/65">
              OFF YOUR ORDER
            </p>
          </div>
       </div>

        <div className="relative my-4 flex items-center">
          <span className="-ml-8 h-5 w-5 rounded-full bg-[var(--background)]" />
          <div className="mx-2 flex-1 border-t border-dashed border-white/30" />
          <span className="-mr-8 h-5 w-5 rounded-full bg-[var(--background)]" />
        </div>

        <div className="relative flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/50">
              Coupon code
            </p>
            <p className="mt-1 truncate font-mono text-lg font-extrabold tracking-[0.14em]">
              {coupon.code}
            </p>
            <p className="mt-1 text-[10px] text-white/55">
              {coupon.startDate} — {coupon.endDate}
            </p>
          </div>

          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={onToggle}
              disabled={busy}
              className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "..." : coupon.active ? "Pause" : "Activate"}
            </button>
            <button
              type="button"
              onClick={onDelete}
              disabled={busy}
              className="rounded-xl border border-rose-300/25 bg-rose-400/10 px-3 py-2 text-xs font-bold text-rose-100 transition hover:bg-rose-400/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Delete
            </button>
          </div>
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-5 -bottom-2 -z-10 h-8 rounded-full bg-slate-950/20 blur-xl transition group-hover:inset-x-8" />
    </article>
  );
}

export default function AdminCouponsPage() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [todayStr, setTodayStr] = useState("");
  const [code, setCode] = useState("");
  const [type, setType] = useState<CouponType>("percentage");
  const [value, setValue] = useState("10");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const defaults = getDefaultDates();
    setTodayStr(defaults.today);
    setStartDate((prev) => prev || defaults.start);
    setEndDate((prev) => prev || defaults.end);
  }, []);

  async function load(showSpinner = false) {
    if (showSpinner) {
      setLoading(true);
    }

    const token = getToken();
    if (!token) {
      setError("Please log in again to manage coupons.");
      setLoading(false);
      return;
    }

    try {
      const result = await getCoupons(token);
      setCoupons(result);
      setError("");
    } catch {
      setError("Could not load coupons. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(true);
  }, []);

  const activeCount = coupons.filter(
    (coupon) => getCouponStatus(coupon, todayStr) === "Active",
  ).length;
  const scheduledCount = coupons.filter(
    (coupon) => getCouponStatus(coupon, todayStr) === "Scheduled",
  ).length;
  const pausedCount = coupons.filter((coupon) => !coupon.active).length;

  function handleStartDateChange(nextStart: string) {
    setStartDate(nextStart);
    if (nextStart && endDate && endDate < nextStart) {
      setEndDate(nextStart);
    }
  }

  function handleTypeChange(nextType: CouponType) {
    setType(nextType);
    setValue(nextType === "percentage" ? "10" : "100");
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = getToken();
    const cleanCode = code.trim().toUpperCase();
    const numericValue = Number(value);

    if (!token) {
      setError("Please log in again.");
      return;
    }
    if (!cleanCode) {
      setError("Enter a coupon code.");
      return;
    }
    if (!Number.isFinite(numericValue) || numericValue <= 0) {
      setError("Enter a discount value greater than zero.");
      return;
    }
    if (type === "percentage" && numericValue > 100) {
      setError("Percentage discount cannot be more than 100%.");
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setError("End date must be on or after the start date.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      await saveCoupon(token, {
        code: cleanCode,
        type,
        value: numericValue,
        startDate,
        endDate,
        active: true,
      });

      const freshDates = getDefaultDates();
      setTodayStr(freshDates.today);
      setCode("");
      setValue(type === "percentage" ? "10" : "100");
      setStartDate(freshDates.start);
      setEndDate(freshDates.end);
      setSuccess(`Coupon ${cleanCode} created successfully.`);
      await load(false);
    } catch {
      setError("Could not save this coupon. Check the code and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(coupon: Coupon) {
    const token = getToken();
    if (!token) {
      setError("Please log in again.");
      return;
    }

    const nextActive = !coupon.active;
    setBusyId(coupon.id);
    setError("");
    setSuccess("");

    try {
      await saveCoupon(token, { ...coupon, active: nextActive }, coupon.id);
      setSuccess(
        `Coupon ${coupon.code} ${nextActive ? "activated" : "paused"}.`,
      );
      await load(false);
    } catch {
      setError(`Could not update ${coupon.code}. Please try again.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(coupon: Coupon) {
    const token = getToken();
    if (!token) {
      setError("Please log in again.");
      return;
    }
    if (
      !window.confirm(`Delete coupon "${coupon.code}"? This cannot be undone.`)
    ) {
      return;
    }

    setBusyId(coupon.id);
    setError("");
    setSuccess("");

    try {
      await deleteCoupon(token, coupon.id);
      setCoupons((current) => current.filter((item) => item.id !== coupon.id));
      setSuccess(`Coupon ${coupon.code} deleted.`);
    } catch {
      setError(`Could not delete ${coupon.code}. Please try again.`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminShell
      title="Coupons & Discounts"
      subtitle="Create offers and manage your discount vouchers"
    >
      <div className="space-y-6">
        {(error || success) && (
          <div
            role={error ? "alert" : "status"}
            className={`rounded-2xl border px-4 py-3 text-sm ${
              error
                ? "border-rose-400/30 bg-rose-500/10 text-rose-700"
                : "border-emerald-400/30 bg-emerald-500/10 text-emerald-700 "
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span>{error || success}</span>
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setSuccess("");
                }}
                className="font-bold opacity-70 hover:opacity-100"
                aria-label="Dismiss message"
              >
                ×
              </button>
            </div>
          </div>
        )}

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { label: "Total coupons", value: coupons.length, icon: "🎟️" },
            { label: "Active now", value: activeCount, icon: "✨" },
            { label: "Scheduled", value: scheduledCount, icon: "🗓️" },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-2xl border border-white/15 bg-white/60 p-4 shadow-[0_10px_25px_-18px_rgba(15,23,42,0.45)] backdrop-blur-xl dark:bg-white/[0.04]"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm text-slate-500 ">
                  {item.label}
                </p>
                <span className="text-xl" aria-hidden="true">
                  {item.icon}
                </span>
              </div>
              <p className="mt-2 text-3xl font-black tracking-tight">
                {item.value}
              </p>
            </div>
          ))}
        </section>

        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
          <form
            onSubmit={handleCreate}
            className="lg-card h-fit space-y-5 rounded-3xl p-5 shadow-[0_18px_40px_-28px_rgba(15,23,42,0.55)]"
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">
                New promotion
              </p>
              <h2 className="mt-1 text-xl font-extrabold">Create coupon</h2>
              <p className="mt-1 text-sm text-slate-500 ">
                Set a code, discount and validity period.
              </p>
            </div>

            <div>
              <label htmlFor="coupon-code" className="lg-label">
                Coupon code
              </label>
              <input
                id="coupon-code"
                required
                maxLength={30}
                autoCapitalize="characters"
                placeholder="e.g. WELCOME10"
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.toUpperCase().replace(/\s/g, ""))
                }
                className="lg-input font-mono font-bold tracking-wider"
              />              
            </div>

            <div>
              <span className="lg-label block">Discount type</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleTypeChange("percentage")}
                  aria-pressed={type === "percentage"}
                  className={`rounded-xl border px-3 py-3 text-sm font-bold transition ${
                    type === "percentage"
                      ? "border-orange-400 bg-orange-500/10 text-orange-600 ring-2 ring-orange-400/20 "
                      : "border-slate-200 bg-white/50 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 "
                  }`}
                >
                  % Percentage
                </button>
                <button
                  type="button"
                  onClick={() => handleTypeChange("fixed")}
                  aria-pressed={type === "fixed"}
                  className={`rounded-xl border px-3 py-3 text-sm font-bold transition ${
                    type === "fixed"
                      ? "border-orange-400 bg-orange-500/10 text-orange-600 ring-2 ring-orange-400/20 "
                      : "border-slate-200 bg-white/50 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 "
                  }`}
                >
                  ৳ Fixed amount
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="coupon-value" className="lg-label">
                {type === "percentage"
                  ? "Discount percentage"
                  : "Discount amount (৳)"}
              </label>
              <div className="relative">
                <input
                  id="coupon-value"
                  type="number"
                  min="1"
                  max={type === "percentage" ? "100" : undefined}
                  step="0.01"
                  required
                  inputMode="decimal"
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  className="lg-input pr-14 text-lg font-bold"
                />
                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-500">
                  {type === "percentage" ? "%" : "৳"}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {(type === "percentage"
                  ? ["5", "10", "15", "20", "25"]
                  : ["50", "100", "150", "200"]
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setValue(preset)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      value === preset
                        ? "border-orange-400 bg-orange-500/10 text-orange-600 "
                        : "border-slate-200 text-slate-500 hover:border-orange-300 dark:border-white/10 "
                    }`}
                  >
                    {type === "percentage" ? `${preset}%` : `৳${preset}`}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="coupon-start" className="lg-label">
                  Start date
                </label>
                <input
                  id="coupon-start"
                  type="date"
                  required
                  value={startDate}
                  onChange={(event) => handleStartDateChange(event.target.value)}
                  className="lg-input"
                />
              </div>
              <div>
                <label htmlFor="coupon-end" className="lg-label">
                  End date
                </label>
                <input
                  id="coupon-end"
                  type="date"
                  min={startDate}
                  required
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                  className="lg-input"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="lg-btn w-full rounded-xl py-3 font-bold shadow-lg shadow-orange-500/20 transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? "Saving coupon..." : "＋ Create coupon"}
            </button>
          </form>

          <section className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-xl font-extrabold">Your coupon cards</h2>
                <p className="mt-1 text-sm text-slate-500 ">
                  Hover over a voucher for a subtle 3D lift.
                </p>
              </div>
              <span className="rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-500 dark:border-white/10 ">
                {coupons.length} {coupons.length === 1 ? "coupon" : "coupons"}
              </span>
            </div>

            {loading ? (
              <div className="grid gap-4 md:grid-cols-2">
                {[1, 2].map((item) => (
                  <div
                    key={item}
                    className="h-[228px] animate-pulse rounded-[26px] bg-slate-200/70 dark:bg-white/10"
                  />
                ))}
              </div>
            ) : coupons.length === 0 ? (
              <div className="lg-card rounded-3xl border border-dashed p-10 text-center">
                <div className="text-4xl" aria-hidden="true">
                  🎟️
                </div>
                <h3 className="mt-3 font-bold">No coupons yet</h3>
                <p className="mt-1 text-sm text-slate-500 ">
                  Create your first discount coupon using the form.
                </p>
              </div>
            ) : (
              <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
                {coupons.map((coupon) => (
                  <CouponCard
                    key={coupon.id}
                    coupon={coupon}
                    today={todayStr}
                    busy={busyId === coupon.id}
                    onToggle={() => void handleToggle(coupon)}
                    onDelete={() => void handleDelete(coupon)}
                  />
                ))}
              </div>
            )}

            {pausedCount > 0 && (
              <p className="text-xs text-slate-500 ">
                {pausedCount}{" "}
                {pausedCount === 1 ? "coupon is" : "coupons are"} currently
                paused.
              </p>
            )}
          </section>
        </div>
      </div>
    </AdminShell>
  );
}

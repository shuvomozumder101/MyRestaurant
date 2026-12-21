"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { routes } from "@/lib/routes";
import { computePrepTimer } from "@/lib/prepTimer";
import {
  clearActiveTableOrder,
  getTableStatus,
  type TableLiveStatus,
} from "@/lib/checkout";

type TableBookingBannerProps = {
  tableNumber: number;
  pollMs?: number;
  variant?: "banner" | "inline";
};

function kitchenLabel(status?: string) {
  switch (status) {
    case "PendingPayment":
      return "Waiting for payment";
    case "Confirmed":
      return "Order received by kitchen";
    case "Preparing":
      return "Kitchen is preparing food";
    case "Ready":
      return "Food is ready";
    case "Served":
      return "Served · Enjoy your meal";
    default:
      return "Active dining session";
  }
}

export function TableBookingBanner({
  tableNumber,
  pollMs = 8000,
  variant = "banner",
}: TableBookingBannerProps) {
  const [live, setLive] = useState<TableLiveStatus | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadStatus = useCallback(async () => {
    if (tableNumber <= 0) return;
    try {
      const data = await getTableStatus(tableNumber);
      setLive(data);
      setNowMs(Date.now());

      if (!data.isBooked) {
        clearActiveTableOrder(tableNumber);
      }
    } catch {
      // Keep last known state on transient network errors
    }
  }, [tableNumber]);

  useEffect(() => {
    if (tableNumber <= 0) return;
    void loadStatus();

    if (pollMs <= 0) return;
    const timer = setInterval(() => {
      void loadStatus();
    }, pollMs);

    return () => clearInterval(timer);
  }, [tableNumber, pollMs, loadStatus]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  if (tableNumber <= 0 || !live) return null;

  const activeOrder = live.activeOrder;
  const orderNumber = activeOrder?.orderNumber ?? null;
  const status = activeOrder?.status;

  const timer =
    status === "Preparing"
      ? computePrepTimer(
          activeOrder?.estimatedPrepMinutes,
          activeOrder?.prepStartedAt,
          nowMs,
          status,
        )
      : null;

  if (variant === "inline") {
    if (!live.isBooked) {
      return (
        <div
          role="status"
          className="inline-flex items-center gap-2 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 py-1 text-[11px] text-emerald-950"
        >
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
            Table available
          </span>
          <span className="truncate font-medium text-emerald-900">
            Ready for new order
          </span>
        </div>
      );
    }

    return (
      <div
        role="status"
        className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${
          timer?.isOverdue
            ? "border-rose-300 bg-rose-50/95 text-rose-950"
            : "border-amber-300 bg-amber-50/95 text-amber-950"
        }`}
      >
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
          <span className="h-1.5 w-1.5 rounded-full bg-white" />
          Booked
        </span>

        {orderNumber && (
          <span className="shrink-0 font-mono text-[10px] font-bold text-slate-900">
            #{orderNumber}
          </span>
        )}

        {timer && (
          <span
            className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${
              timer.isOverdue
                ? "bg-rose-600 text-white"
                : "bg-white/85 text-amber-900"
            }`}
          >
            {timer.formatted}
          </span>
        )}

        {orderNumber && (
          <Link
            href={routes.order(orderNumber)}
            className="shrink-0 rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-slate-800"
          >
            Track →
          </Link>
        )}
      </div>
    );
  }

  if (!live.isBooked) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-300 bg-emerald-50/95 px-4 py-2.5 text-xs text-emerald-950 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
            Table available
          </span>
          <span className="font-medium text-emerald-900">
            Ready for new order
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs shadow-sm ${
        timer?.isOverdue
          ? "border-rose-300 bg-rose-50/95 text-rose-950"
          : "border-amber-300 bg-amber-50/95 text-amber-950"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
          <span className="h-1.5 w-1.5 rounded-full bg-white" />
          Table booked
        </span>

        {orderNumber && (
          <span className="font-mono font-bold text-slate-900">
            #{orderNumber}
          </span>
        )}

        <span className="font-semibold">· {kitchenLabel(status)}</span>

        {timer && (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-extrabold ${
              timer.isOverdue
                ? "animate-pulse border-rose-400 bg-rose-600 text-white"
                : "border-amber-400/70 bg-white/85 text-amber-900"
            }`}
          >
            {timer.isOverdue
              ? `⚠️ Delayed · ${timer.shortLabel} (${timer.formatted})`
              : `⏱ ${timer.formatted} · ${timer.shortLabel}`}
          </span>
        )}
      </div>

      {orderNumber && (
        <Link
          href={routes.order(orderNumber)}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-slate-800"
        >
          Track live →
        </Link>
      )}
    </div>
  );
}

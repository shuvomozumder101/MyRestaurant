"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { routes } from "@/lib/routes";
import {
  clearActiveTableOrder,
  getActiveTableOrder,
  getTableStatus,
  type TableLiveStatus,
} from "@/lib/checkout";

type TableBookingBannerProps = {
  tableNumber: number;
  pollMs?: number;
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
}: TableBookingBannerProps) {
  const [live, setLive] = useState<TableLiveStatus | null>(null);
  const [cachedOrderNumber, setCachedOrderNumber] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    if (tableNumber <= 0) return;
    try {
      const data = await getTableStatus(tableNumber);
      setLive(data);

      if (!data.isBooked) {
        clearActiveTableOrder(tableNumber);
        setCachedOrderNumber(null);
      } else if (data.activeOrder?.orderNumber) {
        setCachedOrderNumber(data.activeOrder.orderNumber);
      }
    } catch {
      // Keep last known state on transient network errors
    }
  }, [tableNumber]);

  useEffect(() => {
    if (tableNumber <= 0) return;
    setCachedOrderNumber(getActiveTableOrder(tableNumber));
    void loadStatus();

    if (pollMs <= 0) return;
    const timer = setInterval(() => {
      void loadStatus();
    }, pollMs);

    return () => clearInterval(timer);
  }, [tableNumber, pollMs, loadStatus]);

  if (tableNumber <= 0 || !live) return null;

  const orderNumber = live.activeOrder?.orderNumber ?? cachedOrderNumber;
  const status = live.activeOrder?.status;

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
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/95 px-4 py-3 text-xs text-amber-950 shadow-sm"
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

        <span className="font-semibold text-amber-900">
          · {kitchenLabel(status)}
        </span>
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

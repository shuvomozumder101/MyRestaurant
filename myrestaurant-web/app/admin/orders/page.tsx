"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AdminShell from "@/app/admin/components/AdminShell";
import { computePrepTimer } from "@/lib/prepTimer";
import {
  formatBDT,
  getOrders,
  markCashPaid,
  updateOrderStatus,
  type Order,
  type OrderStatus,
} from "@/lib/api";
import { getToken } from "@/lib/auth";

const STATUSES: OrderStatus[] = [
  "Confirmed",
  "Preparing",
  "Ready",
  "Served",
  "Completed",
  "Cancelled",
];

const ACTIVE_FLOW: OrderStatus[] = [
  "Confirmed",
  "Preparing",
  "Ready",
  "Served",
  "Completed",
];

interface StatusStyle {
  badge: string;
  bar: string;
}

interface DayGroup {
  dayKey: string;
  label: string;
  orders: Order[];
  revenue: number;
}

function isPosPayment(method?: string): boolean {
  if (!method) return false;
  const upper = method.trim().toUpperCase();
  return upper === "POSCARD" || upper.startsWith("POS");
}

function isTablePaymentPending(
  order: Pick<Order, "paymentMethod" | "paymentStatus">,
): boolean {
  return (
    (order.paymentMethod === "Cash" || isPosPayment(order.paymentMethod)) &&
    order.paymentStatus === "Pending"
  );
}

function inferOrderSource(
  order: Pick<Order, "id" | "orderNumber">,
): "pos" | "customer" {
  return order.orderNumber.toUpperCase().startsWith("ORD-")
    ? "pos"
    : "customer";
}

function orderKey(order: Pick<Order, "id" | "orderNumber">): string {
  return `${inferOrderSource(order)}:${order.id}:${order.orderNumber}`;
}

function getNextStatus(current: OrderStatus): OrderStatus | null {
  const index = ACTIVE_FLOW.indexOf(current);
  if (index === -1 || index >= ACTIVE_FLOW.length - 1) return null;
  return ACTIVE_FLOW[index + 1];
}

function getStatusStyles(status: OrderStatus): StatusStyle {
  switch (status) {
    case "Confirmed":
      return {
        badge: "border-sky-400/30 bg-sky-500/15 text-sky-700",
        bar: "bg-sky-400",
      };
    case "Preparing":
      return {
        badge: "border-amber-400/30 bg-amber-500/15 text-amber-700",
        bar: "bg-amber-400",
      };
    case "Ready":
      return {
        badge: "border-emerald-400/30 bg-emerald-500/15 text-emerald-800",
        bar: "bg-emerald-400",
      };
    case "Served":
      return {
        badge: "border-indigo-400/30 bg-indigo-500/15 text-indigo-700",
        bar: "bg-indigo-400",
      };
    case "Cancelled":
      return {
        badge:
          "border-rose-400/30 bg-rose-500/15 text-rose-700 ",
        bar: "bg-rose-400",
      };
    case "Completed":
    default:
      return {
        badge: "border-slate-400/30 bg-slate-500/15 text-slate-700",
        bar: "bg-slate-400",
      };
  }
}

function getLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDayLabel(
  dayKey: string,
  date: Date,
  nowMs: number | null,
): string {
  const formatted = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  if (nowMs === null) return formatted;

  const now = new Date(nowMs);
  const todayKey = getLocalDayKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = getLocalDayKey(yesterday);

  if (dayKey === todayKey) return `Today (${formatted})`;
  if (dayKey === yesterdayKey) return `Yesterday (${formatted})`;
  return formatted;
}

function formatTimeAgo(isoDate: string, nowMs: number | null): string {
  if (!nowMs) return "";
  const createdMs = new Date(isoDate).getTime();
  if (Number.isNaN(createdMs)) return "";

  const diffMin = Math.max(0, Math.floor((nowMs - createdMs) / 60000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ${diffMin % 60}m ago`;
  return new Date(isoDate).toLocaleDateString();
}

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [query, setQuery] = useState("");
  const [tableFilter, setTableFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [dayFilter, setDayFilter] = useState<"all" | "today" | "yesterday">(
    "all",
  );
  const [collapsedDays, setCollapsedDays] = useState<Record<string, boolean>>(
    {},
  );
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const refresh = useCallback(async (showInitialLoader = false) => {
    const token = getToken();
    if (!token) {
      setError("Please log in again to view incoming orders.");
      setLoading(false);
      return;
    }

    if (showInitialLoader) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }

    try {
      const data = await getOrders(token);
      setOrders(data);
      setNowMs(Date.now());
      setError("");
    } catch {
      setError("Could not refresh orders. Retrying automatically...");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    setNowMs(Date.now());
    void refresh(true);

    const pollTimer = setInterval(() => {
      void refresh(false);
    }, 10000);

    const clockTimer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      clearInterval(pollTimer);
      clearInterval(clockTimer);
    };
  }, [refresh]);

  const availableTables = useMemo(() => {
    const unique = new Set(orders.map((o) => String(o.tableNumber)));
    return Array.from(unique).sort((a, b) => {
      const numA = Number(a);
      const numB = Number(b);
      if (!Number.isNaN(numA) && !Number.isNaN(numB)) {
        return numA - numB;
      }
      return a.localeCompare(b);
    });
  }, [orders]);

  const countsByStatus = useMemo(() => {
    const baseOrders =
      tableFilter === "all"
        ? orders
        : orders.filter((o) => String(o.tableNumber) === tableFilter);

    const counts: Record<string, number> = { all: baseOrders.length };
    for (const s of STATUSES) counts[s] = 0;
    for (const o of baseOrders) {
      counts[o.status] = (counts[o.status] ?? 0) + 1;
    }
    return counts;
  }, [orders, tableFilter]);

  const summary = useMemo(() => {
    let activeOrders = 0;
    let pendingTablePay = 0;
    let lateOrders = 0;
    let revenue = 0;

    for (const o of orders) {
      if (
        o.status === "Confirmed" ||
        o.status === "Preparing" ||
        o.status === "Ready"
      ) {
        activeOrders += 1;
      }
      if (isTablePaymentPending(o) && o.status !== "Cancelled") {
        pendingTablePay += 1;
      }
      if (o.status !== "Cancelled") {
        revenue += o.total;
      }
      if (nowMs !== null) {
        const timer = computePrepTimer(
          o.prepMinutes,
          o.prepStartedAt,
          nowMs,
          o.status,
        );
        if (timer?.isOverdue) {
          lateOrders += 1;
        }
      }
    }

    return {
      total: orders.length,
      activeOrders,
      pendingTablePay,
      lateOrders,
      revenue,
    };
  }, [orders, nowMs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const todayKey = nowMs !== null ? getLocalDayKey(new Date(nowMs)) : null;
    const yesterdayKey =
      nowMs !== null
        ? (() => {
            const d = new Date(nowMs);
            d.setDate(d.getDate() - 1);
            return getLocalDayKey(d);
          })()
        : null;

    return orders.filter((o) => {
      if (dayFilter !== "all" && nowMs !== null) {
        const dt = new Date(o.createdAt);
        const key = Number.isNaN(dt.getTime()) ? "" : getLocalDayKey(dt);
        if (dayFilter === "today" && key !== todayKey) return false;
        if (dayFilter === "yesterday" && key !== yesterdayKey) return false;
      }
      if (tableFilter !== "all" && String(o.tableNumber) !== tableFilter) {
        return false;
      }
      if (statusFilter !== "all" && o.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.paymentMethod.toLowerCase().includes(q) ||
        String(o.tableNumber) === q ||
        `table ${o.tableNumber}` === q ||
        `#${o.tableNumber}` === q
      );
    });
  }, [orders, dayFilter, tableFilter, statusFilter, query, nowMs]);

  const dayGroups = useMemo<DayGroup[]>(() => {
    const map = new Map<string, DayGroup>();

    for (const o of filtered) {
      const dt = new Date(o.createdAt);
      const valid = !Number.isNaN(dt.getTime());
      const dayKey = valid ? getLocalDayKey(dt) : "0000-00-00";

      if (!map.has(dayKey)) {
        map.set(dayKey, {
          dayKey,
          label: valid
            ? formatDayLabel(dayKey, dt, nowMs)
            : "Unknown date",
          orders: [],
          revenue: 0,
        });
      }

      const group = map.get(dayKey)!;
      group.orders.push(o);
      if (o.status !== "Cancelled") {
        group.revenue += o.total;
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      b.dayKey.localeCompare(a.dayKey),
    );
  }, [filtered, nowMs]);

  const hasActiveFilters =
    query.trim() !== "" ||
    tableFilter !== "all" ||
    statusFilter !== "all" ||
    dayFilter !== "all";

  function handleResetFilters() {
    setQuery("");
    setTableFilter("all");
    setStatusFilter("all");
    setDayFilter("all");
  }

  async function handleStatusChange(order: Order, nextStatus: OrderStatus) {
    const token = getToken();
    if (!token) {
      setError("Please log in again.");
      return;
    }

    const key = orderKey(order);
    setBusyKey(key);
    setError("");
    setSuccess("");

    try {
      await updateOrderStatus(token, order.id, nextStatus);
      setOrders((prev) =>
        prev.map((item) =>
          orderKey(item) === key ? { ...item, status: nextStatus } : item,
        ),
      );
      setSuccess(`Order #${order.orderNumber} updated to ${nextStatus}.`);
    } catch {
      setError(`Could not update order #${order.orderNumber}.`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleMarkTablePaid(order: Order) {
    const token = getToken();
    if (!token) {
      setError("Please log in again.");
      return;
    }

    const key = orderKey(order);
    setBusyKey(key);
    setError("");
    setSuccess("");

    try {
      await markCashPaid(token, order.id);
      setOrders((prev) =>
        prev.map((item) =>
          orderKey(item) === key ? { ...item, paymentStatus: "Paid" } : item,
        ),
      );
      setSuccess(
        `${isPosPayment(order.paymentMethod) ? "POS" : "Cash"} payment recorded for order #${order.orderNumber}.`,
      );
    } catch {
      setError(`Could not mark payment paid for #${order.orderNumber}.`);
    } finally {
      setBusyKey(null);
    }
  }

  function triggerTwoCopyPrint(order: Order) {
    setPrintOrder(order);
    setTimeout(() => window.print(), 100);
  }

  return (
    <AdminShell
      title="Orders & History"
      subtitle="Live customer orders, kitchen status & receipt printing"
    >
      <div className="space-y-6 print:hidden">
        {(error || success) && (
          <div
            role={error ? "alert" : "status"}
            className={`rounded-2xl border px-4 py-3 text-sm ${
              error
                ? "border-rose-400/30 bg-rose-500/10 text-rose-700 "
                : "border-emerald-400/30 bg-emerald-500/10"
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

        {/* Summary KPI Cards */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {[
            {
              label: "Total orders",
              value: summary.total,
              icon: "🧾",
              alert: false,
            },
            {
              label: "In kitchen / active",
              value: summary.activeOrders,
              icon: "🔥",
              alert: false,
            },
            {
              label: "Late orders",
              value: summary.lateOrders,
              icon: "🚨",
              alert: summary.lateOrders > 0,
            },
            {
              label: "Pending table pay",
              value: summary.pendingTablePay,
              icon: "💳",
              alert: false,
            },
            {
              label: "Gross sales",
              value: formatBDT(summary.revenue),
              icon: "💰",
              alert: false,
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className={`rounded-2xl border p-4 shadow-[0_10px_25px_-18px_rgba(15,23,42,0.45)] backdrop-blur-xl ${
                stat.alert
                  ? "border-rose-400/50 bg-rose-500/10 text-rose-900 dark:text-rose-100"
                  : "border-white/15 bg-white/60 dark:bg-white/[0.04]"
              }`}
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium  sm:text-sm">
                  {stat.label}
                </p>
                <span className="text-lg" aria-hidden="true">
                  {stat.icon}
                </span>
              </div>
              <p className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">
                {stat.value}
              </p>
            </div>
          ))}
        </section>

        {/* Search, Table Filter, Day Filter, Live Sync & Status Filter Bar */}
        <section className="lg-card space-y-4 rounded-3xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <input
                type="search"
                placeholder="Search order #, table #, customer, phone or POS bank..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="lg-input pr-10"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-700 hover:text-slate-900 dark:hover:text-white"
                >
                  ×
                </button>
              )}
            </div>

            <select
              aria-label="Filter orders by table"
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              className="lg-input w-40 font-bold"
            >
              <option value="all">All tables</option>
              {availableTables.map((tableNo) => (
                <option key={tableNo} value={tableNo}>
                  Table #{tableNo}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                Live · 10s
              </span>
              <button
                type="button"
                onClick={() => void refresh(false)}
                disabled={refreshing}
                className="lg-btn lg-btn-ghost rounded-xl px-3.5 py-2 text-xs font-bold disabled:opacity-50"
              >
                {refreshing ? "Syncing..." : "↻ Refresh"}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ["all", "All days"],
                  ["today", "Today"],
                  ["yesterday", "Yesterday"],
                ] as const
              ).map(([key, label]) => {
                const active = dayFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDayFilter(key)}
                    aria-pressed={active}
                    className={`rounded-full border px-3 py-1.5 text-xs font-extrabold transition ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white/70 text-slate-700 hover:border-slate-300"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}

              <span className="mx-1 hidden h-4 w-px bg-slate-300/80 sm:inline-block" />

              {(["all", ...STATUSES] as const).map((status) => {
                const active = statusFilter === status;
                const count = countsByStatus[status] ?? 0;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                      active
                        ? "border-orange-400 bg-orange-500/15 text-orange-600 ring-2 ring-orange-400/20"
                        : "border-slate-200 bg-white/50 text-slate-800 hover:border-orange-300 dark:border-white/10 dark:bg-white/5"
                    }`}
                  >
                    <span>{status === "all" ? "All orders" : status}</span>
                    <span className="rounded-full bg-black/10 px-1.5 py-0.5 text-[10px] dark:bg-white/10">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs font-bold text-orange-600 underline hover:text-orange-500"
              >
                Reset filters
              </button>
            )}
          </div>
        </section>

        {/* Orders List — Day-Wise */}
        {loading ? (
          <div className="grid gap-4 xl:grid-cols-2">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-52 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-white/10"
              />
            ))}
          </div>
        ) : dayGroups.length === 0 ? (
          <div className="lg-card rounded-3xl border border-dashed p-12 text-center">
            <div className="text-4xl" aria-hidden="true">
              🍽️
            </div>
            <h3 className="mt-3 text-lg font-bold">
              {orders.length === 0
                ? "No customer orders yet"
                : "No matching orders"}
            </h3>
            <p className="mt-1 text-sm ">
              {orders.length === 0
                ? "New orders placed by customers will appear here automatically."
                : "Try clearing your search or switching the day, table or status filter."}
            </p>
            {orders.length > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="lg-btn mt-4 rounded-xl px-4 py-2 text-xs font-bold"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-7">
            {dayGroups.map((group) => {
              const isCollapsed = Boolean(collapsedDays[group.dayKey]);
              const activeOrders = group.orders.filter(
                (o) => o.status !== "Completed" && o.status !== "Cancelled",
              );
              const historyOrders = group.orders.filter(
                (o) => o.status === "Completed" || o.status === "Cancelled",
              );

              return (
                <section key={group.dayKey} className="space-y-3.5">
                  <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/80 px-4 py-2.5 shadow-sm backdrop-blur-xl">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-sm font-black tracking-tight text-slate-900 sm:text-base">
                        {group.label}
                      </h2>
                      <span className="rounded-full bg-orange-500/15 px-2.5 py-0.5 text-[11px] font-bold text-orange-800">
                        {group.orders.length}{" "}
                        {group.orders.length === 1 ? "order" : "orders"}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="rounded-full bg-emerald-500/15 px-3 py-0.5 text-xs font-extrabold text-emerald-900">
                        {formatBDT(group.revenue)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedDays((prev) => ({
                            ...prev,
                            [group.dayKey]: !prev[group.dayKey],
                          }))
                        }
                        className="rounded-xl border border-slate-200/80 bg-white/90 px-3 py-1 text-xs font-bold text-slate-700 transition hover:bg-white"
                      >
                        {isCollapsed ? "Show ▸" : "Hide ▾"}
                      </button>
                    </div>
                  </div>

                  {!isCollapsed && (
                    <div className="space-y-4">
                      {/* Active / Live Orders — Full Size Cards */}
                      {activeOrders.length > 0 && (
                        <div className="grid gap-4 xl:grid-cols-2">
                          {activeOrders.map((o) => {
                            const statusStyle = getStatusStyles(o.status);
                            const nextStatus = getNextStatus(o.status);
                            const key = orderKey(o);
                            const isBusy = busyKey === key;
                            const isPayPending = isTablePaymentPending(o);
                            const posOrder = isPosPayment(o.paymentMethod);
                            const prepTimer =
                              nowMs !== null
                                ? computePrepTimer(
                                    o.prepMinutes,
                                    o.prepStartedAt,
                                    nowMs,
                                    o.status,
                                  )
                                : null;

                            return (
                              <article
                                key={key}
                                className={`lg-card relative flex flex-col justify-between overflow-hidden rounded-3xl p-5 shadow-[0_14px_30px_-22px_rgba(15,23,42,0.55)] transition hover:border-white/25 ${
                                  prepTimer?.isOverdue
                                    ? "ring-2 ring-rose-400/50"
                                    : ""
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`absolute inset-y-0 left-0 w-1.5 ${
                                    prepTimer?.isOverdue
                                      ? "bg-rose-500"
                                      : statusStyle.bar
                                  }`}
                                />

                                <div>
                                  <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div className="space-y-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono text-lg font-black tracking-tight">
                                          #{o.orderNumber}
                                        </span>
                                        <span className="rounded-full border border-amber-400/30 bg-amber-400/15 px-3 py-0.5 text-xs font-bold text-amber-700">
                                          Table #{o.tableNumber}
                                        </span>
                                        <span
                                          className={`rounded-full border px-3 py-0.5 text-xs font-bold ${statusStyle.badge}`}
                                        >
                                          {o.status}
                                        </span>
                                        {prepTimer && (
                                          <span
                                            className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold ${
                                              prepTimer.isOverdue
                                                ? "animate-pulse border-rose-400/60 bg-rose-500/15 text-rose-700 "
                                                : "border-sky-400/30 bg-sky-500/10 text-sky-700 dark:text-sky-200"
                                            }`}
                                          >
                                            {prepTimer.isOverdue
                                              ? `Late ${prepTimer.formatted}`
                                              : `⏱ ${prepTimer.formatted}`}
                                          </span>
                                        )}
                                        {nowMs && (
                                          <span className="text-xs ">
                                            · {formatTimeAgo(o.createdAt, nowMs)}
                                          </span>
                                        )}
                                      </div>

                                      <p className="text-xs text-slate-800">
                                        <span className="font-bold text-slate-700">
                                          {o.customerName}
                                        </span>{" "}
                                        <span className="font-bold text-slate-500">
                                          ({o.customerPhone})
                                        </span>
                                      </p>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                      <span
                                        className={`rounded-full border px-3 py-1 text-xs font-bold ${
                                          isPayPending
                                            ? "border-amber-400/30 bg-amber-500/10 text-amber-700"
                                            : "border-white/15 bg-white/10"
                                        }`}
                                      >
                                        {o.paymentMethod} · {o.paymentStatus}
                                      </span>

                                      {isPayPending &&
                                        o.status !== "Cancelled" && (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() =>
                                              void handleMarkTablePaid(o)
                                            }
                                            className="lg-btn rounded-xl px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                                          >
                                            {isBusy
                                              ? "Updating..."
                                              : posOrder
                                                ? "✓ Mark POS Paid"
                                                : "✓ Mark Cash Paid"}
                                          </button>
                                        )}

                                      <button
                                        type="button"
                                        onClick={() => triggerTwoCopyPrint(o)}
                                        className="lg-btn lg-btn-ghost rounded-xl px-3.5 py-1.5 text-xs font-bold"
                                      >
                                        🖨️ Print 2 Copies
                                      </button>
                                    </div>
                                  </div>

                                  <div className="my-4 divide-y divide-slate-200/60 rounded-2xl border border-slate-200/60 bg-slate-50/60 px-4 py-1.5 text-sm dark:divide-white/10 dark:border-white/10 dark:bg-white/[0.03]">
                                    {o.items.map((it, idx) => (
                                      <div
                                        key={`${key}-${it.id}-${idx}`}
                                        className="flex items-start justify-between gap-3 py-2"
                                      >
                                        <div className="min-w-0">
                                          <span className="font-bold text-orange-600">
                                            {it.quantity}×
                                          </span>{" "}
                                          <span className="font-medium">
                                            {it.name}
                                          </span>
                                          {it.chosenOptions.length > 0 && (
                                            <p className="mt-0.5 text-xs ">
                                              {it.chosenOptions.join(", ")}
                                            </p>
                                          )}
                                        </div>
                                        <span className="shrink-0 font-bold">
                                          {formatBDT(it.unitPrice * it.quantity)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                                  <div className="space-y-0.5">
                                    <p className="text-base font-black">
                                      Total: {formatBDT(o.total)}
                                    </p>
                                    <p className="text-xs ">
                                      Subtotal {formatBDT(o.subtotal)}
                                      {o.tax > 0
                                        ? ` · Tax ${formatBDT(o.tax)}`
                                        : ""}
                                      {o.serviceCharge > 0
                                        ? ` · Service ${formatBDT(o.serviceCharge)}`
                                        : ""}
                                      {o.discount > 0
                                        ? ` · Discount -${formatBDT(o.discount)}`
                                        : ""}
                                    </p>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2">
                                    {nextStatus && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handleStatusChange(o, nextStatus)
                                        }
                                        className="rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold transition hover:bg-emerald-500/25 disabled:opacity-50"
                                      >
                                        Move to {nextStatus} →
                                      </button>
                                    )}

                                    <select
                                      aria-label={`Status for order #${o.orderNumber}`}
                                      value={o.status}
                                      disabled={isBusy}
                                      onChange={(e) =>
                                        void handleStatusChange(
                                          o,
                                          e.target.value as OrderStatus,
                                        )
                                      }
                                      className="lg-input w-40 py-2 text-xs font-bold"
                                    >
                                      {STATUSES.map((s) => (
                                        <option key={s} value={s}>
                                          {s}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}

                      {/* Completed / Cancelled Orders — Compact Cards */}
                      {historyOrders.length > 0 && (
                      <div className="grid gap-3 md:grid-cols-2">
                        {historyOrders.map((o) => {
                          const statusStyle = getStatusStyles(o.status);
                          const key = orderKey(o);
                          const isBusy = busyKey === key;
                        
                          return (
                            <article
                              key={key}
                              className="lg-card relative flex flex-col justify-between gap-2.5 overflow-hidden rounded-2xl p-4 shadow-sm"
                            >
                              <span
                                aria-hidden="true"
                                className={`absolute inset-y-0 left-0 w-1 ${statusStyle.bar}`}
                              />

                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-sm font-black text-slate-900">
                                      #{o.orderNumber}
                                    </span>
                                    <span className="rounded-full border border-amber-400/30 bg-amber-400/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                                      Table #{o.tableNumber}
                                    </span>
                                    <span
                                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusStyle.badge}`}
                                    >
                                      {o.status}
                                    </span>
                                    {nowMs && (
                                      <span className="text-[11px] ">
                                        · {formatTimeAgo(o.createdAt, nowMs)}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[12px] text-slate-800">
                                    <span className="font-bold">{o.customerName}</span>{" "}
                                    <span className="font-bold">({o.customerPhone})</span>
                                  </p>
                                </div>
                                  
                                <span className="rounded-full border border-slate-200/80 bg-white/75 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                                  {o.paymentMethod} · {o.paymentStatus}
                                </span>
                              </div>
                                  
                              <div className="rounded-xl border border-slate-200/60 bg-slate-50/60 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/[0.03]">
                                {o.items.map((it, idx) => (
                                  <div
                                    key={`${key}-${it.id}-${idx}`}
                                    className="flex items-center justify-between gap-2 py-0.5"
                                  >
                                    <span className="truncate">
                                      <span className="font-bold text-orange-600">
                                        {it.quantity}×
                                      </span>{" "}
                                      <span className="font-medium">{it.name}</span>
                                      {it.chosenOptions.length > 0 && (
                                        <span className="ml-1 text-[11px] ">
                                          ({it.chosenOptions.join(", ")})
                                        </span>
                                      )}
                                    </span>
                                    <span className="shrink-0 text-[11px] font-bold">
                                      {formatBDT(it.unitPrice * it.quantity)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                              
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                <div className="text-xs">
                                  <span className="font-black text-slate-900">
                                    Total: {formatBDT(o.total)}
                                  </span>
                                  <span className="ml-2 text-[12px]">
                                    Sub {formatBDT(o.subtotal)}
                                  </span>
                                </div>
                              
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => triggerTwoCopyPrint(o)}
                                    className="lg-btn lg-btn-ghost rounded-xl px-3 py-1.5 text-[11px] font-bold"
                                  >
                                    🖨️ Print 2 Copies
                                  </button>
                              
                                  <select
                                    aria-label={`Status for order #${o.orderNumber}`}
                                    value={o.status}
                                    disabled={isBusy}
                                    onChange={(e) =>
                                      void handleStatusChange(o, e.target.value as OrderStatus)
                                    }
                                    className="lg-input w-32 rounded-xl py-1.5 text-[11px] font-bold"
                                  >
                                    {STATUSES.map((s) => (
                                      <option key={s} value={s}>
                                        {s}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Hidden 2-Copy Print Layout (Customer Copy + Cashier Copy — Section 5.7) */}
      {printOrder && (
        <div
          id="print-receipt-area"
          className="hidden space-y-8 font-mono text-xs text-black print:block"
        >
          {["CUSTOMER COPY", "CASHIER COPY"].map((copyLabel) => (
            <div
              key={copyLabel}
              className="border-b-2 border-dashed border-black pb-6"
            >
              <p className="text-center text-sm font-bold">
                MYRESTAURANT — {copyLabel}
              </p>
              <p>
                Order: #{printOrder.orderNumber} | Table: #
                {printOrder.tableNumber}
              </p>
              <p>
                Customer: {printOrder.customerName} ({printOrder.customerPhone})
              </p>
              <p>Date: {new Date(printOrder.createdAt).toLocaleString()}</p>
              <hr className="my-2 border-black" />
              {printOrder.items.map((it, idx) => (
                <div
                  key={`${printOrder.orderNumber}-${it.id}-${idx}`}
                  className="flex justify-between"
                >
                  <span>
                    {it.quantity}x {it.name}
                    {it.chosenOptions.length > 0
                      ? ` (${it.chosenOptions.join(", ")})`
                      : ""}
                  </span>
                  <span>{formatBDT(it.unitPrice * it.quantity)}</span>
                </div>
              ))}
              <hr className="my-2 border-black" />
              <p>Subtotal: {formatBDT(printOrder.subtotal)}</p>
              <p>
                Tax: {formatBDT(printOrder.tax)} | Service:{" "}
                {formatBDT(printOrder.serviceCharge)}
              </p>
              <p>Discount: -{formatBDT(printOrder.discount)}</p>
              <p className="text-sm font-bold">
                TOTAL ({printOrder.paymentMethod}): {formatBDT(printOrder.total)}
              </p>
            </div>
          ))}
        </div>
      )}
    </AdminShell>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AdminShell from "@/app/admin/components/AdminShell";
import {
  formatBDT,
  getOrders,
  getTables,
  type Order,
  type RestaurantTable,
} from "@/lib/api";
import { getToken } from "@/lib/auth";

function getLocalDateStr(d = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isSameLocalDate(isoDate: string | undefined, todayStr: string): boolean {
  if (!isoDate || !todayStr) return false;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate.startsWith(todayStr);
  }
  return getLocalDateStr(parsed) === todayStr;
}

function formatTimeShort(isoDate?: string): string {
  if (!isoDate) return "—";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "Completed":
    case "Served":
      return "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200";
    case "Ready":
      return "bg-sky-100 text-sky-700 ring-1 ring-sky-200";
    case "Preparing":
      return "bg-amber-100 text-amber-800 ring-1 ring-amber-200";
    case "Cancelled":
      return "bg-rose-100 text-rose-700 ring-1 ring-rose-200";
    default:
      return "bg-slate-100 text-slate-700 ring-1 ring-slate-200";
  }
}

export default function AdminDashboardPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [todayStr, setTodayStr] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");

  const loadDashboard = useCallback(async (isManual = false) => {
    setTodayStr(getLocalDateStr());
    const token = getToken();
    if (!token) {
      setError("Admin session not found. Please sign in again.");
      setLoading(false);
      return;
    }

    if (isManual) setRefreshing(true);
    setError("");

    try {
      const [ordersRes, tablesRes] = await Promise.allSettled([
        getOrders(token),
        getTables(token),
      ]);

      const failures: string[] = [];

      if (ordersRes.status === "fulfilled") {
        setOrders(ordersRes.value);
      } else {
        failures.push("orders");
      }

      if (tablesRes.status === "fulfilled") {
        setTables(tablesRes.value);
      } else {
        failures.push("tables");
      }

      if (failures.length === 2) {
        setError("Could not load dashboard data. Check your connection or token.");
      } else if (failures.length === 1) {
        setError(`Partial sync: failed to refresh ${failures[0]}.`);
      }

      setLastSyncedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(false);
    const interval = window.setInterval(() => {
      void loadDashboard(false);
    }, 15000);
    return () => window.clearInterval(interval);
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const filteredToday = todayStr
      ? orders.filter((o) => isSameLocalDate(o.createdAt, todayStr))
      : [];

    const revenue = filteredToday
      .filter((o) => o.paymentStatus === "Paid" || o.status === "Completed")
      .reduce((sum, o) => sum + (o.total || 0), 0);

    const pendingPaymentOrders = filteredToday.filter(
      (o) => o.paymentStatus !== "Paid" && o.status !== "Cancelled"
    );
    const pendingRevenue = pendingPaymentOrders.reduce(
      (sum, o) => sum + (o.total || 0),
      0
    );

    const occupiedTables = tables.filter((t) => t.status === "Booked");

    const pipeline = {
      pendingPayment: 0,
      confirmed: 0,
      preparing: 0,
      ready: 0,
      servedOrDone: 0,
      cancelled: 0,
    };

    const paymentBreakdown = new Map<string, number>();
    const itemCounts = new Map<string, number>();

    for (const order of filteredToday) {
      switch (order.status) {
        case "Pending payment":
          pipeline.pendingPayment += 1;
          break;
        case "Confirmed":
          pipeline.confirmed += 1;
          break;
        case "Preparing":
          pipeline.preparing += 1;
          break;
        case "Ready":
          pipeline.ready += 1;
          break;
        case "Served":
        case "Completed":
          pipeline.servedOrDone += 1;
          break;
        case "Cancelled":
          pipeline.cancelled += 1;
          break;
        default:
          break;
      }

      if (order.paymentStatus === "Paid" || order.status === "Completed") {
        const method = order.paymentMethod || "Other";
        paymentBreakdown.set(
          method,
          (paymentBreakdown.get(method) || 0) + (order.total || 0)
        );
      }
    }

    for (const order of orders) {
      if (order.status === "Cancelled") continue;
      for (const item of order.items || []) {
        itemCounts.set(
          item.name,
          (itemCounts.get(item.name) || 0) + (item.quantity || 0)
        );
      }
    }

    const topItems = [...itemCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const recentOrders = [...orders]
      .sort((a, b) => {
        const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
        const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
        return tb - ta;
      })
      .slice(0, 6);

    const sortedTables = [...tables].sort(
      (a, b) => (a.tableNumber || 0) - (b.tableNumber || 0)
    );

    const avgOrderValue =
      filteredToday.length > 0 ? revenue / filteredToday.length : 0;

    return {
      todaysOrders: filteredToday,
      todaysRevenue: revenue,
      pendingPaymentCount: pendingPaymentOrders.length,
      pendingRevenue,
      activeTablesCount: occupiedTables.length,
      sortedTables,
      pipeline,
      paymentBreakdown: [...paymentBreakdown.entries()].sort(
        (a, b) => b[1] - a[1]
      ),
      topItems,
      topItem: topItems[0]?.[0] || "—",
      maxQty: topItems[0]?.[1] || 0,
      recentOrders,
      avgOrderValue,
    };
  }, [orders, tables, todayStr]);

  const stats = [
    {
      label: "Today's orders",
      value: loading ? "…" : String(metrics.todaysOrders.length),
      icon: "🧾",
      hint:
        metrics.pipeline.preparing + metrics.pipeline.ready > 0
          ? `${metrics.pipeline.preparing} preparing · ${metrics.pipeline.ready} ready`
          : "Orders placed today",
      badgeBg: "bg-orange-100 text-orange-600 ring-1 ring-orange-200/80",
    },
    {
      label: "Today's revenue",
      value: loading ? "…" : formatBDT(metrics.todaysRevenue),
      icon: "💰",
      hint:
        metrics.pendingPaymentCount > 0
          ? `${formatBDT(metrics.pendingRevenue)} pending (${metrics.pendingPaymentCount})`
          : "All orders settled",
      badgeBg: "bg-emerald-100 text-emerald-600 ring-1 ring-emerald-200/80",
    },
    {
      label: "Active tables",
      value: loading ? "…" : `${metrics.activeTablesCount} / ${tables.length}`,
      icon: "🪑",
      hint: `${Math.max(0, tables.length - metrics.activeTablesCount)} tables free`,
      badgeBg: "bg-sky-100 text-sky-600 ring-1 ring-sky-200/80",
    },
    {
      label: "Top item",
      value: loading ? "…" : metrics.topItem,
      icon: "⭐",
      hint:
        metrics.maxQty > 0
          ? `${metrics.maxQty} sold · Avg ${formatBDT(metrics.avgOrderValue)}`
          : "No orders yet",
      badgeBg: "bg-amber-100 text-amber-600 ring-1 ring-amber-200/80",
    },
  ];

  const pipelineCards = [
    { label: "Pending Pay", value: metrics.pipeline.pendingPayment, tone: "bg-slate-100 text-slate-800" },
    { label: "Confirmed", value: metrics.pipeline.confirmed, tone: "bg-indigo-100 text-indigo-800" },
    { label: "Preparing", value: metrics.pipeline.preparing, tone: "bg-amber-100 text-amber-900" },
    { label: "Ready", value: metrics.pipeline.ready, tone: "bg-sky-100 text-sky-800" },
    { label: "Served / Done", value: metrics.pipeline.servedOrDone, tone: "bg-emerald-100 text-emerald-800" },
    { label: "Cancelled", value: metrics.pipeline.cancelled, tone: "bg-rose-100 text-rose-800" },
  ];

  const quickLinks = [
    {
      title: "Categories",
      desc: "Organize menu sections",
      href: "/admin/categories",
      icon: "🗂️",
      iconBg: "bg-amber-100/90",
    },
    {
      title: "Food Items",
      desc: "Set prices & options",
      href: "/admin/items",
      icon: "🍕",
      iconBg: "bg-orange-100/90",
    },
    {
      title: "Tables & QR",
      desc: "Generate table QRs",
      href: "/admin/tables",
      icon: "🔳",
      iconBg: "bg-indigo-100/90",
    },
    {
      title: "Kitchen Display",
      desc: "Live prep time & tickets",
      href: "/admin/kitchen",
      icon: "👨‍🍳",
      iconBg: "bg-emerald-100/90",
    },
  ];

  return (
    <AdminShell title="Dashboard">
      <div className="space-y-6">
        {/* Sync bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-2.5 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            <span className="font-semibold text-slate-800">Live sync (15s)</span>
            {lastSyncedAt && <span>· Updated {lastSyncedAt}</span>}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadDashboard(true)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              {refreshing ? "Refreshing..." : "↻ Refresh"}
            </button>
            <Link
              href="/admin/kitchen"
              className="rounded-xl bg-slate-900 px-3 py-1.5 font-bold text-white transition hover:bg-slate-800"
            >
              Open Kitchen
            </Link>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700"
          >
            {error}
          </div>
        )}

        {/* KPI Cards */}
        <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="lg-card lg-card-hover p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-600">{s.label}</p>
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-xl ${s.badgeBg}`}
                >
                  {s.icon}
                </span>
              </div>
              <p className="mt-3 truncate text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                {s.value}
              </p>
              <p className="mt-1 text-xs font-medium text-slate-500">{s.hint}</p>
            </div>
          ))}
        </section>

        {/* Today's Order Pipeline */}
        <section className="lg-card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-700">
              Today&apos;s Order Pipeline
            </h2>
            <Link
              href="/admin/orders"
              className="text-xs font-bold text-orange-600 hover:underline"
            >
              Manage orders →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {pipelineCards.map((p) => (
              <div
                key={p.label}
                className="rounded-2xl border border-slate-200/85 bg-white/35 p-3.5"
              >
                <span
                  className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${p.tone}`}
                >
                  {p.label}
                </span>
                <p className="mt-2 text-2xl font-black text-slate-900 tabular-nums">
                  {loading ? "…" : p.value}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Recent Orders + Table Floor Snapshot */}
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
                    <div className="lg-card p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Recent Orders
                </h2>
                <p className="text-xs font-medium text-slate-500">
                  Latest tickets across all tables
                </p>
              </div>
              <Link
                href="/admin/orders"
                className="rounded-xl border border-orange-200/80 bg-orange-50/75 px-3.5 py-1.5 text-xs font-extrabold text-orange-600 transition hover:bg-orange-100/80"
              >
                View All →
              </Link>
            </div>

            {loading ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Loading orders…
              </p>
            ) : metrics.recentOrders.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No orders yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-900/12 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="px-3 py-2.5 whitespace-nowrap">Order</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Table</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Payment</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Total</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/10">
                    {metrics.recentOrders.map((o) => (
                      <tr
                        key={o.id}
                        className="transition-colors hover:bg-white/35"
                      >
                        <td className="px-3 py-3 font-mono text-[12px] font-extrabold text-slate-900 whitespace-nowrap">
                          #{o.orderNumber}
                        </td>
                        <td className="px-3 py-3 font-bold text-slate-700 whitespace-nowrap">
                          T{o.tableNumber}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeClass(o.status)}`}
                          >
                            {o.status}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              o.paymentStatus === "Paid"
                                ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200"
                                : "bg-amber-100 text-amber-900 ring-1 ring-amber-200"
                            }`}
                          >
                            {o.paymentStatus}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatBDT(o.total || 0)}
                        </td>
                        <td className="px-3 py-3 text-right text-[11px] font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                          {formatTimeShort(o.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>


          <div className="space-y-6">
            {/* Table Floor Snapshot */}
            <div className="lg-card p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-extrabold text-slate-900">
                  Table Floor
                </h2>
                <Link
                  href="/admin/tables"
                  className="text-xs font-bold text-orange-600 hover:underline"
                >
                  Manage →
                </Link>
              </div>
              {metrics.sortedTables.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">
                  No tables configured.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {metrics.sortedTables.map((t) => {
                    const booked = t.status === "Booked";
                    return (
                      <div
                        key={t.id}
                        className={`rounded-xl border px-3 py-2 text-center text-xs font-bold ${
                          booked
                            ? "border-orange-200 bg-orange-50 text-orange-800"
                            : "border-emerald-200/80 bg-emerald-50/70 text-emerald-800"
                        }`}
                      >
                        <div>Table {t.tableNumber}</div>
                        <div className="mt-0.5 text-[10px] font-semibold opacity-80">
                          {booked ? "Booked" : "Free"}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Top Items & Payment Breakdown */}
            <div className="lg-card space-y-4 p-5">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Top Selling Items
                </h2>
                {metrics.topItems.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No sales data yet.</p>
                ) : (
                  <ul className="mt-2.5 space-y-2 text-xs">
                    {metrics.topItems.map(([name, qty], idx) => (
                      <li
                        key={name}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate font-semibold text-slate-800">
                          {idx + 1}. {name}
                        </span>
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-700 tabular-nums">
                          {qty} sold
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border-t border-slate-200/70 pt-3.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  Today&apos;s Revenue by Method
                </h3>
                {metrics.paymentBreakdown.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    No settled payments today.
                  </p>
                ) : (
                  <div className="mt-2 space-y-1.5 text-xs">
                    {metrics.paymentBreakdown.map(([method, amount]) => (
                      <div
                        key={method}
                        className="flex items-center justify-between"
                      >
                        <span className="font-semibold text-slate-700">
                          {method}
                        </span>
                        <span className="font-extrabold text-slate-900 tabular-nums">
                          {formatBDT(amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Quick Setup & Actions */}
        <section className="lg-card p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Quick Setup &amp; Actions
              </h2>
              <p className="text-sm font-medium text-slate-500">
                Jump straight into building your menu, tables, and live order flow.
              </p>
            </div>
            <Link
              href="/admin/orders"
              className="rounded-xl border border-orange-200 bg-orange-50 px-3.5 py-2 text-xs font-bold text-orange-600 transition hover:bg-orange-100"
            >
              View All Orders →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {quickLinks.map((q) => (
              <Link
                key={q.href}
                href={q.href}
                className="group lg-card-subtle lg-card-hover flex items-center justify-between gap-3 p-4 no-underline transition"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-2xl ${q.iconBg}`}
                  >
                    {q.icon}
                  </span>
                  <div className="min-w-0">
                    <p className="whitespace-nowrap text-sm font-bold text-slate-900">
                      {q.title}
                    </p>
                    <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
                      {q.desc}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-sm font-bold text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-orange-500">
                  →
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </AdminShell>
  );
}

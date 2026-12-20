"use client";

import { useEffect, useMemo, useState } from "react";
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

export default function AdminDashboardPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [todayStr, setTodayStr] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    setTodayStr(getLocalDateStr());

    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }

    Promise.all([
      getOrders(token).catch(() => [] as Order[]),
      getTables(token).catch(() => [] as RestaurantTable[]),
    ]).then(([ordersData, tablesData]) => {
      setOrders(ordersData);
      setTables(tablesData);
      setLoading(false);
    });
  }, []);

  const { todaysOrders, todaysRevenue, activeTables, topItem, maxQty } = useMemo(() => {
    const filteredToday = todayStr
      ? orders.filter((o) => isSameLocalDate(o.createdAt, todayStr))
      : [];

    const revenue = filteredToday
      .filter((o) => o.paymentStatus === "Paid" || o.status === "Completed")
      .reduce((sum, o) => sum + (o.total || 0), 0);

    const occupied = tables.filter((t) => t.status === "Occupied").length;

    const itemCounts = new Map<string, number>();
    for (const order of orders) {
      for (const item of order.items || []) {
        itemCounts.set(
          item.name,
          (itemCounts.get(item.name) || 0) + (item.quantity || 0),
        );
      }
    }

    let bestItem = "—";
    let bestQty = 0;
    for (const [name, qty] of itemCounts.entries()) {
      if (qty > bestQty) {
        bestQty = qty;
        bestItem = name;
      }
    }

    return {
      todaysOrders: filteredToday,
      todaysRevenue: revenue,
      activeTables: occupied,
      topItem: bestItem,
      maxQty: bestQty,
    };
  }, [orders, tables, todayStr]);

  const stats = [
    {
      label: "Today's orders",
      value: loading ? "…" : String(todaysOrders.length),
      icon: "🧾",
      hint: "Orders placed today",
      badgeBg: "bg-orange-100 text-orange-600 ring-1 ring-orange-200/80",
    },
    {
      label: "Today's revenue",
      value: loading ? "…" : formatBDT(todaysRevenue),
      icon: "💰",
      hint: "Paid & completed",
      badgeBg: "bg-emerald-100 text-emerald-600 ring-1 ring-emerald-200/80",
    },
    {
      label: "Active tables",
      value: loading ? "…" : `${activeTables} / ${tables.length}`,
      icon: "🪑",
      hint: "Currently occupied",
      badgeBg: "bg-sky-100 text-sky-600 ring-1 ring-sky-200/80",
    },
    {
      label: "Top item",
      value: loading ? "…" : topItem,
      icon: "⭐",
      hint: maxQty > 0 ? `${maxQty} sold` : "No orders yet",
      badgeBg: "bg-amber-100 text-amber-600 ring-1 ring-amber-200/80",
    },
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

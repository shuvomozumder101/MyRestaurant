"use client";

import { useCallback, useEffect, useState } from "react";
import AdminShell from "@/app/admin/components/AdminShell";
import { computePrepTimer } from "@/lib/prepTimer";
import {
  getOrders,
  setOrderPrepTime,
  updateOrderStatus,
  type Order,
  type OrderStatus,
} from "@/lib/api";
import { getToken } from "@/lib/auth";

interface KitchenItem {
  id: string | number;
  name: string;
  quantity: number;
  chosenOptions: string[];
  note?: string;
  isAddon?: boolean;
}

interface KitchenTicket {
  id: number;
  orderNumber: string;
  tableNumber: string;
  status: OrderStatus;
  createdAt: string;
  prepTimeMinutes: number | null;
  prepStartedAt?: string | null;
  items: KitchenItem[];
}

const PREP_PRESETS = [15, 20, 25, 30, 45];
const STORAGE_KEY = "myrestaurant_table_orders_v1";

interface LocalStoredOrder {
  id: number;
  orderNumber: string;
  tableNumber: string;
  status: OrderStatus;
  prepTimeMinutes?: number | null;
  prepStartedAt?: string | null;
  createdAt: string;
  items: Array<{
    cartKey?: string;
    name: string;
    quantity: number;
    size?: string;
    quality?: string;
    spicy?: string;
    note?: string;
  }>;
}

function inferSource(orderNumber: string): "pos" | "customer" {
  return orderNumber.toUpperCase().startsWith("ORD-") ? "pos" : "customer";
}

function readLocalOrders(): LocalStoredOrder[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalOrders(list: LocalStoredOrder[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

function formatElapsed(isoDate: string, nowMs: number | null): string {
  if (!nowMs) return "";
  const createdMs = new Date(isoDate).getTime();
  if (Number.isNaN(createdMs)) return "";
  const mins = Math.max(0, Math.floor((nowMs - createdMs) / 60000));
  if (mins < 1) return "Just arrived";
  return `${mins}m ago`;
}

function getSpiceBadgeStyle(label: string) {
  const pct = Math.max(
    0,
    Math.min(100, parseInt(label.replace(/\D/g, ""), 10) || 0)
  );
  const hue = Math.round(130 - pct * 1.15);
  return {
    backgroundColor: `hsla(${hue}, 82%, 46%, 0.16)`,
    borderColor: `hsla(${hue}, 82%, 40%, 0.45)`,
    color: `hsl(${hue}, 78%, 28%)`,
  };
}

function isSpiceOption(opt: string) {
  const lower = opt.toLowerCase();
  return /\d+\s*%/.test(opt) || lower.includes("spice") || lower.includes("spicy");
}

function KitchenOptionBadges({ options }: { options: string[] }) {
  if (!options || options.length === 0) return null;

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {options.map((raw, idx) => {
        const text = raw.trim();
        if (!text) return null;

        if (isSpiceOption(text)) {
          const pctMatch = text.match(/(\d+)\s*%/);
          const displayLabel = pctMatch
            ? `${pctMatch[1]}%`
            : text.replace(/^spice\s*(level)?\s*:?\s*/i, "");
          return (
            <span
              key={`${text}-${idx}`}
              style={getSpiceBadgeStyle(displayLabel)}
              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold"
            >
              <span>🌶️</span>
              <span>Spice: {displayLabel}</span>
            </span>
          );
        }

        return (
          <span
            key={`${text}-${idx}`}
            className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white/80 px-2.5 py-0.5 text-[11px] font-bold text-slate-700"
          >
            {text}
          </span>
        );
      })}
    </div>
  );
}

export default function KitchenDisplayPage() {
  const [tickets, setTickets] = useState<KitchenTicket[]>([]);
  const [prepMap, setPrepMap] = useState<Record<string, number>>({});
  const [prepStartedMap, setPrepStartedMap] = useState<Record<string, string>>({});
  const [prepDrafts, setPrepDrafts] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const localList = readLocalOrders();
    const token = getToken();
    let apiOrders: Order[] = [];

    if (token) {
      try {
        apiOrders = await getOrders(token);
      } catch {
        apiOrders = [];
      }
    }

    const mappedApi: KitchenTicket[] = apiOrders
      .filter((o) => o.status === "Confirmed" || o.status === "Preparing")
      .map((o) => {
        const key = `${inferSource(o.orderNumber)}:${o.id}`;
        return {
          id: o.id,
          orderNumber: o.orderNumber,
          tableNumber: String(o.tableNumber),
          status: o.status,
          createdAt: o.createdAt,
          prepTimeMinutes: prepMap[key] ?? o.prepMinutes ?? null,
          prepStartedAt: o.prepStartedAt ?? prepStartedMap[key] ?? null,
          items: o.items.map((item) => ({
            id: item.id,
            name: item.name,
            quantity: item.quantity,
            chosenOptions: item.chosenOptions ?? [],
            note: item.note,
            isAddon: item.isAddon,
          })),
        };
      });

    const seenOrderNumbers = new Set(mappedApi.map((t) => t.orderNumber));
    const merged: KitchenTicket[] = [...mappedApi];

    for (const loc of localList) {
      if (
        (loc.status === "Confirmed" || loc.status === "Preparing") &&
        !seenOrderNumbers.has(loc.orderNumber)
      ) {
        const key = `${inferSource(loc.orderNumber)}:${loc.id}`;
        merged.push({
          id: loc.id,
          orderNumber: loc.orderNumber,
          tableNumber: String(loc.tableNumber),
          status: loc.status,
          createdAt: loc.createdAt,
          prepTimeMinutes: prepMap[key] ?? loc.prepTimeMinutes ?? null,
          prepStartedAt: loc.prepStartedAt ?? prepStartedMap[key] ?? null,
          items: loc.items.map((item, idx) => ({
            id: item.cartKey ?? `${loc.id}-${idx}`,
            name: item.name,
            quantity: item.quantity,
            chosenOptions: [item.size, item.quality, item.spicy].filter(
              (v): v is string => Boolean(v)
            ),
            note: item.note,
          })),
        });
      }
    }

    setTickets(merged);
    setNowMs(Date.now());
  }, [prepMap, prepStartedMap]);

  useEffect(() => {
    setNowMs(Date.now());
    void refresh();

    const pollTimer = setInterval(() => {
      void refresh();
    }, 5000);

    const clockTimer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      clearInterval(pollTimer);
      clearInterval(clockTimer);
    };
  }, [refresh]);

  async function handleStatusChange(
    ticket: KitchenTicket,
    nextStatus: OrderStatus
  ) {
    const key = `${inferSource(ticket.orderNumber)}:${ticket.id}`;
    setBusyKey(key);
    setNotice("");
    setError("");

    const localList = readLocalOrders();
    writeLocalOrders(
      localList.map((item) =>
        item.id === ticket.id ? { ...item, status: nextStatus } : item
      )
    );

    const token = getToken();
    if (token) {
      try {
        await updateOrderStatus(token, ticket.id, nextStatus);
      } catch {
        // Keep local update active
      }
    }

    setNotice(
      `Table #${ticket.tableNumber} (#${ticket.orderNumber}) → ${nextStatus}.`
    );
    await refresh();
    setBusyKey(null);
  }

  async function handleSetPrepTime(ticket: KitchenTicket, minutes: number) {
    const cleanMins = Math.max(1, Math.min(240, Math.round(minutes)));
    const source = inferSource(ticket.orderNumber);
    const key = `${source}:${ticket.id}`;
    const startedIso = new Date().toISOString();

    setBusyKey(key);
    setNotice("");
    setError("");

    setPrepMap((prev) => ({ ...prev, [key]: cleanMins }));
    setPrepStartedMap((prev) => ({ ...prev, [key]: startedIso }));
    setPrepDrafts((prev) => ({ ...prev, [key]: String(cleanMins) }));

    const nextStatus: OrderStatus =
      ticket.status === "Confirmed" ? "Preparing" : ticket.status;

    const localList = readLocalOrders();
    writeLocalOrders(
      localList.map((item) =>
        item.id === ticket.id
          ? {
              ...item,
              prepTimeMinutes: cleanMins,
              prepStartedAt: startedIso,
              status: nextStatus,
            }
          : item
      )
    );

    const token = getToken();
    if (token) {
      try {
        await setOrderPrepTime(token, ticket.id, cleanMins, source);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Could not save prep time to server; kept locally."
        );
      }
    }

    setNotice(
      `Table #${ticket.tableNumber} (#${ticket.orderNumber}) prep time set to ${cleanMins} mins.`
    );
    await refresh();
    setBusyKey(null);
  }

  return (
    <AdminShell
      title="Kitchen Display"
      subtitle="Live table tickets — assign 20–30 min prep time and update status"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-xs font-bold">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              Live · 5s auto-sync
            </span>
            <span className="inline-flex rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-xs font-bold">
              {tickets.length} active {tickets.length === 1 ? "ticket" : "tickets"}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void refresh()}
            className="lg-btn lg-btn-ghost rounded-xl px-3.5 py-2 text-xs font-bold"
          >
            ↻ Refresh
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm font-medium"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm font-medium"
          >
            {notice}
          </div>
        )}

        {tickets.length === 0 ? (
          <div className="lg-card rounded-3xl p-10 text-center">
            <p className="text-3xl" aria-hidden="true">
              👨‍🍳
            </p>
            <p className="mt-2 text-lg font-semibold">No active kitchen tickets</p>
            <p className="lg-muted text-sm">
              New customer orders (e.g. Table #4) appear here automatically.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {tickets.map((order) => {
              const key = `${inferSource(order.orderNumber)}:${order.id}`;
              const isBusy = busyKey === key;
              const draftVal =
                prepDrafts[key] ??
                (order.prepTimeMinutes ? String(order.prepTimeMinutes) : "25");
              const timer = computePrepTimer(
                order.prepTimeMinutes,
                order.prepStartedAt,
                nowMs ?? Date.now(),
                order.status
              );

              return (
                <article
                  key={key}
                  className="lg-card flex flex-col justify-between rounded-3xl p-5 shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 border-b border-white/15 pb-3">
                      <div>
                        <span className="text-xl font-black">
                          Table #{order.tableNumber}
                        </span>
                        <p className="lg-muted text-xs">
                          Order #{order.orderNumber}
                          {nowMs
                            ? ` · ${formatElapsed(order.createdAt, nowMs)}`
                            : ""}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          order.status === "Preparing"
                            ? "bg-amber-400/20"
                            : "bg-sky-400/20 text-sky-700"
                        }`}
                      >
                        {order.status}
                      </span>
                    </div>

                    {order.prepTimeMinutes && timer && (
                      <div
                        className={`mt-3 rounded-xl border px-3 py-1.5 text-center font-mono text-xs font-extrabold ${
                          timer.isOverdue
                            ? "animate-pulse border-rose-400/50 bg-rose-500/15"
                            : "border-emerald-400/30 bg-emerald-500/15"
                        }`}
                      >
                        {timer.isOverdue
                          ? `🚨 LATE ${timer.formatted} · Prep was ${order.prepTimeMinutes}m`
                          : `⏱️ ${timer.formatted} left · Prep ${order.prepTimeMinutes}m`}
                      </div>
                    )}

                    <ul className="mt-4 space-y-2.5">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="rounded-xl border border-white/10 bg-white/10 p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold">
                              {item.quantity}× {item.name}
                            </span>
                            {item.isAddon && (
                              <span className="rounded-full bg-emerald-400/30 px-2 py-0.5 text-[10px] font-bold text-emerald-100">
                                NEW ADD-ON
                              </span>
                            )}
                          </div>

                          <KitchenOptionBadges options={item.chosenOptions} />

                          {item.note && (
                            <p className="mt-1.5 text-xs font-semibold text-amber-600 dark:text-amber-200">
                              Note: {item.note}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Prep Time Quick Picker */}
                  <div className="mt-4 space-y-2 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider">
                      Set Kitchen Time (mins)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {PREP_PRESETS.map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSetPrepTime(order, mins)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                            order.prepTimeMinutes === mins
                              ? "border-amber-400 bg-amber-400 text-slate-950"
                              : "border-white/15 bg-white/10 hover:bg-white/20"
                          }`}
                        >
                          {mins}m
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      <input
                        type="number"
                        min={1}
                        max={240}
                        value={draftVal}
                        onChange={(e) =>
                          setPrepDrafts((prev) => ({
                            ...prev,
                            [key]: e.target.value,
                          }))
                        }
                        className="lg-input w-20 py-1.5 text-xs font-bold"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleSetPrepTime(order, Number(draftVal) || 25)
                        }
                        className="lg-btn flex-1 rounded-xl py-1.5 text-xs font-bold"
                      >
                        Set Time &amp; Start
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 flex gap-2">
                    {order.status === "Confirmed" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleStatusChange(order, "Preparing")
                        }
                        className="lg-btn w-full rounded-xl py-2.5 text-sm font-bold disabled:opacity-50"
                      >
                        {isBusy ? "Updating..." : "Start Preparing"}
                      </button>
                    )}
                    {order.status === "Preparing" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusChange(order, "Ready")}
                        className="lg-btn w-full rounded-xl py-2.5 text-sm font-bold disabled:opacity-50"
                      >
                        {isBusy ? "Updating..." : "Mark Ready ✓"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AdminShell>
  );
}

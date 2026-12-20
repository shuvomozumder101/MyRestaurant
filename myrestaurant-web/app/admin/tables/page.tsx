"use client";

import { useCallback, useEffect, useState } from "react";
import AdminShell from "@/app/admin/components/AdminShell";
import {
  deleteTable,
  generateTables,
  getTables,
  type RestaurantTable,
} from "@/lib/api";
import { getToken } from "@/lib/auth";

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export default function AdminTablesPage() {
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [count, setCount] = useState("0");
  const [seats, setSeats] = useState("0");
  const [origin, setOrigin] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadTables = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);

    const token = getToken();
    if (!token) {
      setError("You are not logged in. Please log in again.");
      setLoading(false);
      return;
    }

    try {
      const list = await getTables(token);
      setTables(list);
      setError("");
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to load tables"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void loadTables(true);
  }, [loadTables]);

  async function handleGenerate() {
    setError("");
    setSuccess("");

    const token = getToken();
    if (!token) {
      setError("Auth token missing. Please log in again.");
      return;
    }

    const parsedCount = Math.max(1, Math.min(200, Number(count) || 1));
    const parsedSeats = Math.max(1, Math.min(20, Number(seats) || 4));

    setSaving(true);
    try {
      const list = await generateTables(token, parsedCount, parsedSeats);
      setTables(list);
      setCount(String(parsedCount));
      setSeats(String(parsedSeats));
      setSuccess(`Tables synced (${list.length} total tables).`);
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to create/generate tables"));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(id: number) {
    setError("");
    setSuccess("");

    const token = getToken();
    if (!token) {
      setError("Auth token missing.");
      return;
    }

    setRemovingId(id);
    try {
      await deleteTable(token, id);
      setTables((prev) => prev.filter((x) => x.id !== id));
      setSuccess("Table removed.");
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to remove table"));
    } finally {
      setRemovingId(null);
    }
  }

  async function handleCopyLink(tableId: number, link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(tableId);
      setTimeout(() => {
        setCopiedId((current) => (current === tableId ? null : current));
      }, 1800);
    } catch {
      setError("Could not copy link to clipboard.");
    }
  }

  const totalSeats = tables.reduce((sum, t) => sum + (t.seats || 0), 0);

  return (
    <AdminShell
      title="Tables & QR"
      subtitle="Generate table QR codes for customers to scan and order"
    >
      <div className="space-y-6">
        {(error || success) && (
          <div
            role={error ? "alert" : "status"}
            className={`rounded-2xl border p-4 text-sm font-medium ${
              error
                ? "border-red-400/60 bg-red-500/10 text-red-700 dark:text-red-200"
                : "border-emerald-400/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200"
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
                aria-label="Dismiss message"
                className="font-bold opacity-75 hover:opacity-100"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* Generator & Print Controls */}
        <div className="lg-card flex flex-wrap items-end justify-between gap-4 rounded-3xl p-5 print:hidden">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="table-count" className="lg-label">
                Number of tables
              </label>
              <input
                id="table-count"
                type="number"
                min={1}
                max={200}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                className="lg-input w-36"
              />
            </div>

            <div>
              <label htmlFor="table-seats" className="lg-label">
                Seats per table
              </label>
              <input
                id="table-seats"
                type="number"
                min={1}
                max={20}
                value={seats}
                onChange={(e) => setSeats(e.target.value)}
                className="lg-input w-32"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={saving}
              className="lg-btn lg-btn-ghost rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-50"
            >
              {saving ? "Saving..." : "Generate Tables & QRs"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full border lg-btn lg-btn-ghost rounded-xl px-4 py-2.5 py-1.5 text-xs font-bold text-slate-800 dark:border-white/15 dark:bg-white/10">
              {tables.length} tables · {totalSeats} total seats
            </span>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={tables.length === 0}
              className="lg-btn lg-btn-ghost rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-50"
            >
              🖨️ Print All QR Cards
            </button>
          </div>
        </div>

        {/* QR Cards Grid */}
        {loading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-72 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-white/10"
              />
            ))}
          </div>
        ) : tables.length === 0 ? (
          <div className="lg-card rounded-3xl border border-dashed p-10 text-center">
            <p className="text-4xl" aria-hidden="true">
              🪑
            </p>
            <h2 className="mt-3 text-lg font-bold">No tables configured yet</h2>
            <p className="mt-1 text-sm text-slate-500 ">
              Enter the number of tables and seats above, then click{" "}
              <strong>Generate Tables &amp; QRs</strong>.
            </p>
          </div>
        ) : (
          <div
            id="print-receipt-area"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
          >
            {tables.map((t) => {
              const link = `${origin}/customer/menu?table=${t.tableNumber}`;
              const qrImg = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(link)}`;
              const isRemoving = removingId === t.id;
              const isCopied = copiedId === t.id;

              return (
                <div
                  key={t.id}
                  className="lg-card flex flex-col items-center justify-between rounded-3xl p-4 text-center shadow-sm"
                >
                  <div className="w-full">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-orange-500/15 px-2.5 py-0.5 text-[11px] font-bold text-orange-600 ">
                        {t.status}
                      </span>
                      <span className="text-xs font-medium text-slate-500 ">
                        {t.seats} seats
                      </span>
                    </div>
                    <p className="mt-2 text-lg font-black">
                      Table #{t.tableNumber}
                    </p>
                  </div>

                  <img
                    src={qrImg}
                    alt={`QR code for Table ${t.tableNumber}`}
                    className="my-3 h-55 w-55 rounded-2xl border border-slate-200 bg-white p-2"
                  />

                  <div className="w-full space-y-2 print:hidden">
                    <div className="flex items-center justify-center gap-2">
                      <a
                        href={link || `/customer/menu?table=${t.tableNumber}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold underline hover:bg-white/20"
                      >
                        Open menu
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyLink(t.id, link)}
                        className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold hover:bg-white/20"
                      >
                        {isCopied ? "Copied ✓" : "Copy link"}
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={isRemoving}
                      onClick={() => void handleRemove(t.id)}
                      className="lg-muted w-full py-1 text-xs font-semibold transition hover:text-red-500 disabled:opacity-50"
                    >
                      {isRemoving ? "Removing..." : "Remove"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AdminShell>
  );
}

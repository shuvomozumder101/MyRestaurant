"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AdminShell from "@/app/admin/components/AdminShell";
import { getToken } from "@/lib/auth";
import {
  fetchAdminSettings,
  updateAdminSettings,
  type PaymentEntry,
  type PaymentEntryMode,
  type PaymentMethodType,
} from "@/lib/settings-api";

const BADGE_STYLE: Record<PaymentMethodType, { badge: string; cls: string }> = {
  Cash: { badge: "৳", cls: "bg-emerald-600" },
  PosCard: { badge: "POS", cls: "bg-amber-600" },
  BKash: { badge: "bK", cls: "bg-pink-600" },
  Nagad: { badge: "Na", cls: "bg-orange-600" },
  Rocket: { badge: "Ro", cls: "bg-purple-700" },
  Card: { badge: "💳", cls: "bg-blue-600" },
};

const parseCsv = (csv?: string) =>
  (csv || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

function createEntryId(type: PaymentMethodType): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${type.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${type.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function getRoleFromJwt(token: string | null): string | null {
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split(".")[1]));
    return (
      payload.role ||
      payload["http://schemas.microsoft.com/ws/2008/06/identity/claims/role"] ||
      null
    );
  } catch {
    return null;
  }
}

export default function SettingsPage() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);

  const [taxEnabled, setTaxEnabled] = useState(true);
  const [taxPercent, setTaxPercent] = useState(5);
  const [serviceChargeEnabled, setServiceChargeEnabled] = useState(false);
  const [serviceChargePercent, setServiceChargePercent] = useState(5);
  const [defaultPrepMinutes, setDefaultPrepMinutes] = useState(20);

  // POS Banks (no hardcoded defaults)
  const [banks, setBanks] = useState<string[]>([]);
  const [newBank, setNewBank] = useState("");

  // Payment Entries CRUD
  const [entries, setEntries] = useState<PaymentEntry[]>([]);
  const [newType, setNewType] = useState<PaymentMethodType>("BKash");
  const [newMode, setNewMode] = useState<PaymentEntryMode>("Merchant");
  const [newLabel, setNewLabel] = useState("");
  const [newInfo, setNewInfo] = useState("");

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<PaymentEntry | null>(null);

  // Webhook secret
  const [hasWebhookSecret, setHasWebhookSecret] = useState(false);
  const [webhookSecret, setWebhookSecret] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  // Step 1: Role & Auth Guard
  useEffect(() => {
    const token = getToken();
    if (!token) {
      router.replace("/admin/login");
      return;
    }

    const role = getRoleFromJwt(token);
    if (role?.toLowerCase() !== "admin") {
      router.replace("/admin");
      return;
    }

    setAuthorized(true);
  }, [router]);

  // Step 2: Load Settings only after Admin is verified
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchAdminSettings(getToken());
      setTaxEnabled(Boolean(data.taxEnabled));
      setTaxPercent(Number(data.taxPercent ?? 0));
      setServiceChargeEnabled(Boolean(data.serviceChargeEnabled));
      setServiceChargePercent(Number(data.serviceChargePercent ?? 0));
      setDefaultPrepMinutes(Number(data.defaultPrepMinutes ?? 20));
      setBanks(parseCsv(data.posBanksCsv));
      setEntries(Array.isArray(data.paymentEntries) ? data.paymentEntries : []);
      setHasWebhookSecret(Boolean(data.hasWebhookSecret));
      setDirty(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authorized) {
      void load();
    }
  }, [authorized, load]);

  function addBank() {
    const clean = newBank.trim();
    if (!clean) return;
    if (!banks.some((b) => b.toLowerCase() === clean.toLowerCase())) {
      setBanks((prev) => [...prev, clean]);
      setDirty(true);
      setMsg("");
    }
    setNewBank("");
  }

  function removeBank(name: string) {
    setBanks((prev) => prev.filter((x) => x !== name));
    setDirty(true);
    setMsg("");
  }

  function validateMobileInfo(type: PaymentMethodType, info: string) {
    if (!info) return null;
    if (type === "BKash" || type === "Nagad" || type === "Rocket") {
      const digits = info.replace(/\D/g, "");
      if (!/^01\d{9}$/.test(digits)) {
        return `${type} number must be 11 digits (01XXXXXXXXX).`;
      }
    }
    return null;
  }

  function addPaymentEntry() {
    const label = newLabel.trim() || newType;
    const info = newInfo.trim();
    const validationError = validateMobileInfo(newType, info);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError("");
    setMsg("");
    const entry: PaymentEntry = {
      id: createEntryId(newType),
      type: newType,
      label,
      mode: newMode,
      accountInfo: info || null,
      enabled: true,
    };
    setEntries((prev) => [...prev, entry]);
    setDirty(true);
    setNewLabel("");
    setNewInfo("");
  }

  function startEdit(entry: PaymentEntry) {
    setEditingId(entry.id);
    setEditDraft({ ...entry, accountInfo: entry.accountInfo ?? "" });
    setError("");
  }

  function saveEdit() {
    if (!editDraft) return;
    const info = (editDraft.accountInfo ?? "").trim();
    const validationError = validateMobileInfo(editDraft.type, info);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError("");
    setMsg("");
    setEntries((prev) =>
      prev.map((item) =>
        item.id === editDraft.id
          ? {
              ...editDraft,
              label: editDraft.label.trim() || editDraft.type,
              accountInfo: info || null,
            }
          : item
      )
    );
    setDirty(true);
    setEditingId(null);
    setEditDraft(null);
  }

  function toggleEntry(id: string) {
    setMsg("");
    setEntries((prev) =>
      prev.map((item) => (item.id === id ? { ...item, enabled: !item.enabled } : item))
    );
    setDirty(true);
  }

  function removeEntry(id: string) {
    setError("");
    setMsg("");
    setEntries((prev) => prev.filter((item) => item.id !== id));
    setDirty(true);
    if (editingId === id) {
      setEditingId(null);
      setEditDraft(null);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const token = getToken();
    if (!token) {
      setError("Token missing. Please log in again.");
      return;
    }

    setSaving(true);
    setMsg("");
    setError("");
    try {
      const updated = await updateAdminSettings(token, {
        taxEnabled,
        taxPercent: Math.max(0, Number(taxPercent) || 0),
        serviceChargeEnabled,
        serviceChargePercent: Math.max(0, Number(serviceChargePercent) || 0),
        defaultPrepMinutes: Math.max(1, Math.round(Number(defaultPrepMinutes) || 1)),
        posBanksCsv: banks.join(","),
        paymentEntries: entries,
        ...(webhookSecret.trim() ? { rotateWebhookSecret: webhookSecret.trim() } : {}),
      });

      setTaxEnabled(Boolean(updated.taxEnabled));
      setTaxPercent(Number(updated.taxPercent ?? 0));
      setServiceChargeEnabled(Boolean(updated.serviceChargeEnabled));
      setServiceChargePercent(Number(updated.serviceChargePercent ?? 0));
      setDefaultPrepMinutes(Number(updated.defaultPrepMinutes ?? 20));
      setBanks(parseCsv(updated.posBanksCsv));
      setEntries(Array.isArray(updated.paymentEntries) ? updated.paymentEntries : []);
      setHasWebhookSecret(Boolean(updated.hasWebhookSecret));
      setEditingId(null);
      setEditDraft(null);
      setWebhookSecret("");
      setDirty(false);
      setMsg("Settings saved and synced with checkout.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  if (!authorized) {
    return (
      <AdminShell title="Settings" subtitle="Checking access...">
        <div className="lg-card p-6 text-sm text-slate-600">
          Verifying admin permission...
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell title="Settings" subtitle="Billing defaults, POS banks, and payment methods">
      <div className="mx-auto max-w-6xl space-y-4">
        {error && (
          <div className="lg-card border border-red-400/60 bg-red-500/10 p-3.5 text-sm font-medium text-red-700">
            {error}
          </div>
        )}
        {msg && (
          <div className="lg-card border border-emerald-400/60 bg-emerald-500/10 p-3.5 text-sm font-medium text-emerald-700">
            {msg}
          </div>
        )}
        {dirty && !saving && (
          <div className="lg-card border border-amber-400/60 bg-amber-500/10 p-3 text-xs font-semibold text-amber-800">
            You have unsaved changes — click &quot;Save Settings&quot; to persist them.
          </div>
        )}

        {loading ? (
          <div className="lg-card p-6 text-sm text-slate-600">Loading settings...</div>
        ) : (
          <form onSubmit={handleSave} className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* LEFT: Billing & POS Banks */}
            <section className="lg-card space-y-4 p-5 lg:col-span-5">
              <h2 className="border-b border-slate-900/10 pb-2 text-base font-extrabold text-slate-900">
                Billing &amp; Kitchen Defaults
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <div className="lg-card-subtle space-y-2 p-3">
                  <label className="flex items-center justify-between text-xs font-bold text-slate-900">
                    <span>Tax / VAT</span>
                    <input
                      type="checkbox"
                      checked={taxEnabled}
                      onChange={(e) => {
                        setTaxEnabled(e.target.checked);
                        setDirty(true);
                        setMsg("");
                      }}
                      className="h-4 w-4 accent-orange-600"
                    />
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    disabled={!taxEnabled}
                    value={taxPercent}
                    onChange={(e) => {
                      setTaxPercent(Number(e.target.value));
                      setDirty(true);
                      setMsg("");
                    }}
                    className="lg-input w-full text-xs"
                  />
                </div>

                <div className="lg-card-subtle space-y-2 p-3">
                  <label className="flex items-center justify-between text-xs font-bold text-slate-900">
                    <span>Service %</span>
                    <input
                      type="checkbox"
                      checked={serviceChargeEnabled}
                      onChange={(e) => {
                        setServiceChargeEnabled(e.target.checked);
                        setDirty(true);
                        setMsg("");
                      }}
                      className="h-4 w-4 accent-orange-600"
                    />
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    disabled={!serviceChargeEnabled}
                    value={serviceChargePercent}
                    onChange={(e) => {
                      setServiceChargePercent(Number(e.target.value));
                      setDirty(true);
                      setMsg("");
                    }}
                    className="lg-input w-full text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="lg-muted mb-1 block text-xs font-semibold uppercase">
                  Default Prep Time (mins)
                </label>
                <input
                  type="number"
                  min="1"
                  value={defaultPrepMinutes}
                  onChange={(e) => {
                    setDefaultPrepMinutes(Number(e.target.value));
                    setDirty(true);
                    setMsg("");
                  }}
                  className="lg-input w-full"
                />
              </div>

              <div className="lg-card-subtle space-y-3 p-3.5">
                <div className="text-sm font-bold text-slate-900">POS Machine Banks</div>
                {banks.length === 0 && (
                  <p className="lg-muted text-xs italic">No banks added yet.</p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {banks.map((b) => (
                    <span
                      key={b}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-950"
                    >
                      {b}
                      <button type="button" onClick={() => removeBank(b)}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    value={newBank}
                    onChange={(e) => setNewBank(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addBank())}
                    placeholder="Add bank name"
                    className="lg-input flex-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={addBank}
                    className="lg-btn lg-btn-ghost px-3 text-xs font-bold"
                  >
                    + Add
                  </button>
                </div>
              </div>
            </section>

            {/* RIGHT: Payment Methods CRUD */}
            <section className="lg-card space-y-4 p-5 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-slate-900/10 pb-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Payment Methods (Checkout Sync)
                  </h2>
                  <p className="lg-muted text-xs">
                    Add, edit, toggle, or remove payment methods — then click Save Settings.
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="lg-btn lg-btn-primary px-5 py-2 text-xs font-bold"
                >
                  {saving ? "Saving..." : "Save Settings"}
                </button>
              </div>

              <div className="lg-card-subtle grid grid-cols-1 gap-2 p-3.5 sm:grid-cols-12">
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as PaymentMethodType)}
                  className="lg-input text-xs sm:col-span-3"
                >
                  <option value="Cash">Cash</option>
                  <option value="PosCard">POS Machine</option>
                  <option value="BKash">bKash</option>
                  <option value="Nagad">Nagad</option>
                  <option value="Rocket">Rocket</option>
                  <option value="Card">Bank Card</option>
                </select>

                <select
                  value={newMode}
                  onChange={(e) => setNewMode(e.target.value as PaymentEntryMode)}
                  className="lg-input text-xs sm:col-span-3"
                >
                  <option value="Merchant">Merchant</option>
                  <option value="Personal">Personal</option>
                  <option value="Agent">Agent</option>
                  <option value="Gateway">Gateway</option>
                  <option value="AtTable">At Table</option>
                </select>

                <input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Label (e.g. bKash Merchant)"
                  className="lg-input text-xs sm:col-span-6"
                />

                <input
                  value={newInfo}
                  onChange={(e) => setNewInfo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addPaymentEntry();
                    }
                  }}
                  placeholder="Account No. / Info (e.g. 017XXXXXXXX)"
                  className="lg-input text-xs sm:col-span-9"
                />

                <button
                  type="button"
                  onClick={addPaymentEntry}
                  className="lg-btn lg-btn-ghost text-xs font-bold sm:col-span-3"
                >
                  + Add Method
                </button>
              </div>

              <div className="space-y-2">
                {entries.length === 0 && (
                  <p className="lg-muted text-xs italic">No payment methods added yet.</p>
                )}

                {entries.map((item) => {
                  const st = BADGE_STYLE[item.type] ?? BADGE_STYLE.Card;
                  const isEditing = editingId === item.id && editDraft;

                  return (
                    <div
                      key={item.id}
                      className="lg-card-subtle space-y-3 overflow-hidden rounded-2xl p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white ${st.cls}`}
                          >
                            {st.badge}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-bold text-slate-900">
                                {item.label}
                              </span>
                              <span className="rounded-full bg-slate-900/5 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                {item.mode}
                              </span>
                            </div>
                            <div className="lg-muted truncate text-xs">
                              {item.accountInfo || "No account info provided"}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            className="whitespace-nowrap rounded-lg border border-slate-300 bg-white/80 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleEntry(item.id)}
                            className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-bold ${
                              item.enabled
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-200 text-slate-700"
                            }`}
                          >
                            {item.enabled ? "On" : "Off"}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeEntry(item.id)}
                            aria-label={`Remove ${item.label}`}
                            className="rounded-lg px-2 py-1 text-xs font-bold text-red-600 hover:bg-red-50"
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      {isEditing && (
                        <div className="space-y-2.5 border-t border-slate-900/10 pt-3">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                            <select
                              value={editDraft.type}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  type: e.target.value as PaymentMethodType,
                                })
                              }
                              className="lg-input min-w-0 text-xs"
                            >
                              <option value="Cash">Cash</option>
                              <option value="PosCard">POS Machine</option>
                              <option value="BKash">bKash</option>
                              <option value="Nagad">Nagad</option>
                              <option value="Rocket">Rocket</option>
                              <option value="Card">Bank Card</option>
                            </select>

                            <select
                              value={editDraft.mode}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  mode: e.target.value as PaymentEntryMode,
                                })
                              }
                              className="lg-input min-w-0 text-xs"
                            >
                              <option value="Merchant">Merchant</option>
                              <option value="Personal">Personal</option>
                              <option value="Agent">Agent</option>
                              <option value="Gateway">Gateway</option>
                              <option value="AtTable">At Table</option>
                            </select>

                            <input
                              value={editDraft.label}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, label: e.target.value })
                              }
                              placeholder="Label"
                              className="lg-input min-w-0 text-xs"
                            />

                            <input
                              value={editDraft.accountInfo ?? ""}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, accountInfo: e.target.value })
                              }
                              placeholder="Account No. / Info"
                              className="lg-input min-w-0 text-xs"
                            />
                          </div>

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditDraft(null);
                              }}
                              className="lg-btn lg-btn-ghost whitespace-nowrap shrink-0 px-3.5 py-1.5 text-xs font-bold"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={saveEdit}
                              className="lg-btn lg-btn-primary whitespace-nowrap shrink-0 px-4 py-1.5 text-xs font-bold"
                            >
                              Done
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="lg-card-subtle space-y-1.5 p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900">Webhook / Gateway Secret</span>
                  <span className="font-semibold text-emerald-700">
                    {hasWebhookSecret ? "Saved (Encrypted)" : "Not set"}
                  </span>
                </div>
                <input
                  type="password"
                  value={webhookSecret}
                  onChange={(e) => {
                    setWebhookSecret(e.target.value);
                    setDirty(true);
                    setMsg("");
                  }}
                  placeholder="Enter new secret only to rotate..."
                  className="lg-input w-full text-xs"
                />
              </div>
            </section>
          </form>
        )}
      </div>
    </AdminShell>
  );
}

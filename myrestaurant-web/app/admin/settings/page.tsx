"use client";

import { useCallback, useEffect, useState } from "react";
import AdminShell from "@/app/admin/components/AdminShell";
import { getSettings, saveSettings, type RestaurantSettings } from "@/lib/api";
import { getToken } from "@/lib/auth";

const DEFAULT_POS_BANKS = [
  "City Bank",
  "BRAC Bank",
  "Dutch-Bangla Bank",
  "EBL",
  "Islami Bank",
];

function parseBanks(csv?: string): string[] {
  if (!csv || !csv.trim()) return [];
  return csv
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);
}

export default function SettingsPage() {
  const [form, setForm] = useState<RestaurantSettings>({
    taxEnabled: true,
    taxPercent: 5,
    serviceChargeEnabled: false,
    serviceChargePercent: 5,
    defaultPrepMinutes: 20,
    posBanksCsv: DEFAULT_POS_BANKS.join(","),
  });
  const [posBanks, setPosBanks] = useState<string[]>([]);
  const [newBank, setNewBank] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getSettings(getToken());
      setForm(data);
      setPosBanks(parseBanks(data.posBanksCsv));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  function addBank() {
    const clean = newBank.trim();
    if (!clean) return;
    if (!posBanks.some((b) => b.toLowerCase() === clean.toLowerCase())) {
      setPosBanks((prev) => [...prev, clean]);
    }
    setNewBank("");
  }

  function removeBank(bankToRemove: string) {
    setPosBanks((prev) => prev.filter((b) => b !== bankToRemove));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const token = getToken();
    if (!token) {
      setError("Please log in again to save settings.");
      return;
    }

    setMsg("");
    setError("");
    setSaving(true);
    try {
      const normalizedCsv = posBanks.join(",");
      const payload: RestaurantSettings = {
        ...form,
        taxPercent: Math.max(0, Number(form.taxPercent) || 0),
        serviceChargePercent: Math.max(0, Number(form.serviceChargePercent) || 0),
        defaultPrepMinutes: Math.max(
          1,
          Math.round(Number(form.defaultPrepMinutes) || 1),
        ),
        posBanksCsv: normalizedCsv,
      };
      const updated = await saveSettings(token, payload);
      setForm(updated);
      setPosBanks(parseBanks(updated.posBanksCsv));
      setMsg("Settings saved.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminShell
      title="Settings"
      subtitle="Configure tax/VAT, service charges, prep time, and POS machine banks"
    >
      <div className="space-y-6">
        {error && (
          <div
            role="alert"
            className="lg-card flex max-w-2xl flex-wrap items-center justify-between gap-3 border border-red-400/60 bg-red-500/10 p-4 text-sm font-medium text-red-700"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadSettings()}
              className="lg-btn lg-btn-ghost min-h-8 px-3 py-1 text-xs"
            >
              Retry
            </button>
          </div>
        )}

        {msg && (
          <div
            role="status"
            className="lg-card max-w-2xl border border-emerald-400/60 bg-emerald-500/10 p-4 text-sm font-medium text-emerald-700"
          >
            {msg}
          </div>
        )}

        {loading ? (
          <div className="lg-card max-w-2xl p-6 text-sm font-medium text-slate-600">
            Loading restaurant settings...
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="lg-card max-w-2xl space-y-5 p-5 sm:p-6"
          >
            <div className="border-b border-slate-900/10 pb-3">
              <h2 className="text-base font-extrabold text-slate-900">
                Billing &amp; Kitchen Defaults
              </h2>
              <p className="lg-muted mt-0.5 text-xs">
                Applied to new customer orders and kitchen prep estimates.
              </p>
            </div>

            <div className="lg-card-subtle space-y-4 p-4">
              <label className="flex cursor-pointer items-center justify-between gap-4">
                <div>
                  <span className="block text-sm font-bold text-slate-900">
                    Enable Tax / VAT
                  </span>
                  <span className="lg-muted text-xs">
                    Include tax percentage on order totals
                  </span>
                </div>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-orange-600"
                  checked={form.taxEnabled}
                  onChange={(e) =>
                    setForm({ ...form, taxEnabled: e.target.checked })
                  }
                />
              </label>

              <div>
                <label
                  htmlFor="settings-tax-percent"
                  className="lg-muted mb-1.5 block text-xs font-semibold uppercase tracking-wider"
                >
                  Tax Percent (%)
                </label>
                <input
                  id="settings-tax-percent"
                  className="lg-input w-full"
                  type="number"
                  step="0.1"
                  min="0"
                  disabled={!form.taxEnabled}
                  value={form.taxPercent}
                  onChange={(e) =>
                    setForm({ ...form, taxPercent: Number(e.target.value) })
                  }
                />
              </div>
            </div>

            <div className="lg-card-subtle space-y-4 p-4">
              <label className="flex cursor-pointer items-center justify-between gap-4">
                <div>
                  <span className="block text-sm font-bold text-slate-900">
                    Enable Service Charge
                  </span>
                  <span className="lg-muted text-xs">
                    Add a service percentage for dine-in orders
                  </span>
                </div>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-orange-600"
                  checked={form.serviceChargeEnabled}
                  onChange={(e) =>
                    setForm({ ...form, serviceChargeEnabled: e.target.checked })
                  }
                />
              </label>

              <div>
                <label
                  htmlFor="settings-service-percent"
                  className="lg-muted mb-1.5 block text-xs font-semibold uppercase tracking-wider"
                >
                  Service Charge Percent (%)
                </label>
                <input
                  id="settings-service-percent"
                  className="lg-input w-full"
                  type="number"
                  step="0.1"
                  min="0"
                  disabled={!form.serviceChargeEnabled}
                  value={form.serviceChargePercent}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      serviceChargePercent: Number(e.target.value),
                    })
                  }
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="settings-prep-minutes"
                className="lg-muted mb-1.5 block text-xs font-semibold uppercase tracking-wider"
              >
                Default Preparation Time (minutes)
              </label>
              <input
                id="settings-prep-minutes"
                className="lg-input w-full"
                type="number"
                min="1"
                step="1"
                value={form.defaultPrepMinutes}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultPrepMinutes: Number(e.target.value),
                  })
                }
              />
            </div>

            {/* POS Machine Banks Section */}
            <div className="lg-card-subtle space-y-4 p-4">
              <div>
                <span className="block text-sm font-bold text-slate-900">
                  POS Machine Banks (Pay at Table)
                </span>
                <span className="lg-muted text-xs">
                  Customers can choose from these banks so waiters bring the right POS machine.
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {posBanks.map((bank) => (
                  <span
                    key={bank}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-950"
                  >
                    {bank}
                    <button
                      type="button"
                      onClick={() => removeBank(bank)}
                      aria-label={`Remove ${bank}`}
                      className="ml-0.5 rounded-full px-1 text-amber-700 transition hover:bg-amber-200 hover:text-amber-950"
                    >
                      ×
                    </button>
                  </span>
                ))}
                {posBanks.length === 0 && (
                  <span className="lg-muted text-xs italic">
                    No banks added yet.
                  </span>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Add bank name (e.g. Prime Bank)"
                  className="lg-input flex-1"
                  value={newBank}
                  onChange={(e) => setNewBank(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addBank();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={addBank}
                  disabled={!newBank.trim()}
                  className="lg-btn lg-btn-ghost shrink-0 px-4 text-xs font-bold"
                >
                  + Add
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end pt-1">
              <button
                type="submit"
                disabled={saving}
                className="lg-btn lg-btn-primary px-6"
              >
                {saving ? "Saving..." : "Save Settings"}
              </button>
            </div>
          </form>
        )}
      </div>
    </AdminShell>
  );
}

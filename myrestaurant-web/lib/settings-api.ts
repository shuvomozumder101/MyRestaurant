import { API_URL } from "@/lib/api";

export type PaymentMethodType =
  | "Cash"
  | "PosCard"
  | "BKash"
  | "Nagad"
  | "Rocket"
  | "Card";

export type PaymentEntryMode =
  | "AtTable"
  | "Merchant"
  | "Personal"
  | "Agent"
  | "Gateway";

export interface PaymentEntry {
  id: string;
  type: PaymentMethodType;
  label: string;
  mode: PaymentEntryMode;
  accountInfo?: string | null;
  enabled: boolean;
}

export interface SettingsResponse {
  id: number;
  taxEnabled: boolean;
  taxPercent: number;
  serviceChargeEnabled: boolean;
  serviceChargePercent: number;
  defaultPrepMinutes: number;
  posBanksCsv: string;
  paymentEntries: PaymentEntry[];
  hasWebhookSecret: boolean;
}

export interface UpdateSettingsPayload {
  taxEnabled: boolean;
  taxPercent: number;
  serviceChargeEnabled: boolean;
  serviceChargePercent: number;
  defaultPrepMinutes: number;
  posBanksCsv: string;
  paymentEntries: PaymentEntry[];
  rotateWebhookSecret?: string;
}

function buildUrl(path: string): string {
  const base = (API_URL || "").replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

async function parseError(res: Response, fallbackPrefix: string): Promise<never> {
  const raw = await res.text().catch(() => "");
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }

  const validationErrors =
    parsed && typeof parsed.errors === "object" && parsed.errors !== null
      ? JSON.stringify(parsed.errors)
      : "";

  const message =
    (typeof parsed?.message === "string" && parsed.message) ||
    (typeof parsed?.title === "string" && parsed.title) ||
    validationErrors ||
    raw ||
    `${fallbackPrefix} (${res.status})`;

  throw new Error(`${fallbackPrefix} (${res.status}): ${message}`);
}

export async function fetchAdminSettings(
  token?: string | null,
  signal?: AbortSignal
): Promise<SettingsResponse> {
  const res = await fetch(buildUrl("/api/settings"), {
    cache: "no-store",
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });

  if (!res.ok) {
    await parseError(res, "Failed to load settings");
  }

  return (await res.json()) as SettingsResponse;
}

export async function updateAdminSettings(
  token: string,
  payload: UpdateSettingsPayload,
  signal?: AbortSignal
): Promise<SettingsResponse> {
  if (!token?.trim()) {
    throw new Error("Missing auth token. Please log in again.");
  }

  const normalizedPayload: UpdateSettingsPayload = {
    ...payload,
    posBanksCsv: payload.posBanksCsv.trim(),
    paymentEntries: payload.paymentEntries.map((entry) => ({
      ...entry,
      id: entry.id.trim(),
      label: entry.label.trim(),
      accountInfo: entry.accountInfo?.trim() || null,
    })),
    ...(payload.rotateWebhookSecret?.trim()
      ? { rotateWebhookSecret: payload.rotateWebhookSecret.trim() }
      : {}),
  };

  const res = await fetch(buildUrl("/api/admin/settings"), {
    method: "PUT",
    cache: "no-store",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(normalizedPayload),
  });

  if (!res.ok) {
    await parseError(res, "Failed to save settings");
  }

  return (await res.json()) as SettingsResponse;
}

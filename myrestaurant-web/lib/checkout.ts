import { API_BASE } from "./media";

export type PaymentMethodId = "Cash" | "PosCard" | "BKash" | "Nagad" | "Rocket" | "Card";

export type PaymentEntryMode = "Merchant" | "Personal" | "Agent" | "Gateway" | "AtTable";

export type CheckoutPaymentEntry = {
  id: string;
  type: PaymentMethodId;
  label: string;
  mode: PaymentEntryMode | string;
  accountInfo: string | null;
};

export const PAYMENT_METHODS: {
  id: PaymentMethodId;
  label: string;
  hint: string;
  group: "cash" | "pos" | "mobile" | "card";
  badge: string;
  color: string;
}[] = [
  { id: "Cash", label: "Cash", hint: "Pay at your table", group: "cash", badge: "৳", color: "#16a34a" },
  { id: "PosCard", label: "POS Machine", hint: "Pay by card at your table", group: "pos", badge: "POS", color: "#d97706" },
  { id: "BKash", label: "bKash", hint: "Mobile banking", group: "mobile", badge: "bK", color: "#e2136e" },
  { id: "Nagad", label: "Nagad", hint: "Mobile banking", group: "mobile", badge: "Na", color: "#f26522" },
  { id: "Rocket", label: "Rocket", hint: "Mobile banking", group: "mobile", badge: "Ro", color: "#8c3494" },
  { id: "Card", label: "Bank card", hint: "Visa, Mastercard and more", group: "card", badge: "💳", color: "#2563eb" },
];

const PAYMENT_METHOD_ALIASES: Record<string, PaymentMethodId> = {
  cash: "Cash",
  poscard: "PosCard",
  pos_card: "PosCard",
  pos: "PosCard",
  bkash: "BKash",
  nagad: "Nagad",
  rocket: "Rocket",
  card: "Card",
  bankcard: "Card",
  bank_card: "Card",
};

export function normalizePaymentMethodId(value: unknown): PaymentMethodId | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return PAYMENT_METHOD_ALIASES[key] ?? null;
}

export type CheckoutPaymentAccount = {
  mode?: PaymentEntryMode | string;
  accountNumber?: string;
};

export type CheckoutConfig = {
  taxPercent: number;
  serviceChargePercent: number;
  paymentMethods: PaymentMethodId[];
  paymentEntries: CheckoutPaymentEntry[];
  paymentAccounts?: Partial<Record<PaymentMethodId, CheckoutPaymentAccount>>;
  posBanks: string[];
  defaultPrepMinutes?: number;
  estimatedMinutesMin: number;
  estimatedMinutesMax: number;
};

export type CouponCheck = {
  valid: boolean;
  code?: string;
  discountAmount?: number;
  message: string;
};

export type OrderItemView = {
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  options: string | null;
  note: string | null;
};

export type OrderView = {
  orderNumber: string;
  tableNumber: number;
  customerName: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: number;
  discountAmount: number;
  serviceChargeAmount: number;
  taxAmount: number;
  total: number;
  couponCode: string | null;
  createdAt: string;
  requiresPayment: boolean;
  estimatedMinutesMin: number;
  estimatedMinutesMax: number;
  items: OrderItemView[];
};

export type CreateOrderPayload = {
  tableNumber: number;
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethodId | string;
  posBank?: string | null;
  couponCode?: string | null;
  items: {
    foodItemId: number;
    quantity: number;
    note?: string | null;
    selections?: { group: string; labels: string[] }[];
  }[];
};

export type TableActiveOrder = {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  createdAt: string;
  estimatedPrepMinutes?: number | null;
  prepStartedAt?: string | null;
};

export type TableLiveStatus = {
  tableNumber: number;
  isBooked: boolean;
  status: "Booked" | "Available";
  activeOrder: TableActiveOrder | null;
};

export const cleanPhone = (phone: string) => phone.replace(/[\s\-()]/g, "");

async function request<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const base = API_BASE.replace(/\/+$/, "");
  const timeoutMs = init?.timeoutMs ?? 15000;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let res: Response;
  try {
    const { timeoutMs: _ignored, ...fetchInit } = init ?? {};
    res = await fetch(`${base}${path}`, {
      ...fetchInit,
      signal: controller.signal,
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...(fetchInit.headers || {}) },
    });
  } catch {
    throw new Error(
      timedOut
        ? "The server took too long to respond. Please try again."
        : "Cannot reach the server. Please check your internet and try again."
    );
  } finally {
    clearTimeout(timer);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      data?.message || data?.title || data?.error || `Something went wrong (${res.status})`;
    throw new Error(String(message));
  }
  return data as T;
}

export async function getCheckoutConfig(): Promise<CheckoutConfig> {
  const data = await request<Record<string, unknown>>("/api/checkout/config");

  const rawBanks: unknown[] = Array.isArray(data.posBanks)
    ? data.posBanks
    : typeof data.posBanksCsv === "string"
      ? data.posBanksCsv.split(",")
      : [];

  const posBanks = Array.from(
    new Set(rawBanks.map((b) => String(b).trim()).filter(Boolean))
  );

  const rawEntries: unknown[] = Array.isArray(data.paymentEntries)
    ? data.paymentEntries
    : [];

  const paymentEntries: CheckoutPaymentEntry[] = [];
  for (const raw of rawEntries) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    const type = normalizePaymentMethodId(obj.type);
    if (!type) continue;

    const id =
      typeof obj.id === "string" && obj.id.trim()
        ? obj.id.trim()
        : `${type}-${paymentEntries.length + 1}`;
    const label =
      typeof obj.label === "string" && obj.label.trim() ? obj.label.trim() : type;
    const mode =
      typeof obj.mode === "string" && obj.mode.trim() ? obj.mode.trim() : "Merchant";
    const accountInfo =
      typeof obj.accountInfo === "string" && obj.accountInfo.trim()
        ? obj.accountInfo.trim()
        : null;

    paymentEntries.push({ id, type, label, mode, accountInfo });
  }

  const rawMethods: unknown[] = Array.isArray(data.paymentMethods)
    ? data.paymentMethods
    : [];

  const paymentMethodsFromApi = rawMethods
    .map(normalizePaymentMethodId)
    .filter((id): id is PaymentMethodId => id !== null);

  const paymentMethods = Array.from(
    new Set(
      paymentEntries.length > 0
        ? paymentEntries.map((e) => e.type)
        : paymentMethodsFromApi
    )
  );

  const paymentAccounts: Partial<Record<PaymentMethodId, CheckoutPaymentAccount>> = {};
  for (const entry of paymentEntries) {
    if (!paymentAccounts[entry.type]) {
      paymentAccounts[entry.type] = {
        mode: entry.mode,
        accountNumber: entry.accountInfo ?? undefined,
      };
    }
  }

  if (data.paymentAccounts && typeof data.paymentAccounts === "object") {
    for (const [k, v] of Object.entries(data.paymentAccounts as Record<string, unknown>)) {
      const id = normalizePaymentMethodId(k);
      if (!id || !v || typeof v !== "object" || paymentAccounts[id]) continue;
      const acct = v as Record<string, unknown>;
      paymentAccounts[id] = {
        mode: typeof acct.mode === "string" ? acct.mode.trim() : undefined,
        accountNumber:
          typeof acct.accountNumber === "string" ? acct.accountNumber.trim() : undefined,
      };
    }
  }

  const defaultPrepMinutes = Number(data.defaultPrepMinutes ?? 20) || 20;

  return {
    taxPercent: Number(data.taxPercent ?? 0) || 0,
    serviceChargePercent: Number(data.serviceChargePercent ?? 0) || 0,
    paymentMethods,
    paymentEntries,
    paymentAccounts,
    posBanks,
    defaultPrepMinutes,
    estimatedMinutesMin: Number(data.estimatedMinutesMin ?? 10) || 10,
    estimatedMinutesMax: Number(data.estimatedMinutesMax ?? 30) || 30,
  };
}

export const validateCoupon = (code: string, subtotal: number) =>
  request<CouponCheck>("/api/coupons/validate", {
    method: "POST",
    body: JSON.stringify({ code, subtotal }),
  });

export const createOrder = (payload: CreateOrderPayload) =>
  request<OrderView>("/api/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const getOrder = (orderNumber: string, phone: string) =>
  request<OrderView>(
    `/api/orders/${encodeURIComponent(orderNumber)}?phone=${encodeURIComponent(cleanPhone(phone))}`
  );

export const demoPay = (orderNumber: string, phone: string, success: boolean) =>
  request<OrderView>(
    `/api/payments/demo/${encodeURIComponent(orderNumber)}?phone=${encodeURIComponent(cleanPhone(phone))}`,
    { method: "POST", body: JSON.stringify({ success }) }
  );

export const getTableStatus = (tableNumber: number) =>
  request<TableLiveStatus>(`/api/tables/${tableNumber}/status`);

export function saveOrderPhone(orderNumber: string, phone: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`mr_order_${orderNumber}`, cleanPhone(phone));
  } catch {
    /* storage can be blocked */
  }
}

export function getOrderPhone(orderNumber: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(`mr_order_${orderNumber}`);
  } catch {
    return null;
  }
}

export function saveCustomer(name: string, phone: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("mr_customer", JSON.stringify({ name, phone }));
  } catch {
    /* storage can be blocked */
  }
}

export function readCustomer(): { name: string; phone: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("mr_customer");
    return raw ? (JSON.parse(raw) as { name: string; phone: string }) : null;
  } catch {
    return null;
  }
}

export function saveActiveTableOrder(tableNumber: number, orderNumber: string) {
  if (typeof window === "undefined" || tableNumber <= 0) return;
  try {
    window.localStorage.setItem(`mr_table_order_${tableNumber}`, orderNumber);
  } catch {
    /* storage can be blocked */
  }
}

export function getActiveTableOrder(tableNumber: number): string | null {
  if (typeof window === "undefined" || tableNumber <= 0) return null;
  try {
    return window.localStorage.getItem(`mr_table_order_${tableNumber}`);
  } catch {
    return null;
  }
}

export function clearActiveTableOrder(tableNumber: number) {
  if (typeof window === "undefined" || tableNumber <= 0) return;
  try {
    window.localStorage.removeItem(`mr_table_order_${tableNumber}`);
  } catch {
    /* storage can be blocked */
  }
}

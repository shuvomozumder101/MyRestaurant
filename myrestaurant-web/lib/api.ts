"use client";

export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "https://localhost:7096"
).replace(/\/+$/, "");

export function formatBDT(amount: number): string {
  return `৳${amount.toLocaleString("en-BD", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export type Me = {
  id?: string | number;
  name: string;
  email: string;
  role: string;
};

export type LoginResponse = {
  token: string;
  name: string;
  role: string;
  expiresAt?: string;
  user?: Me;
};

export type Category = {
  id: number;
  name: string;
  image: string | null;
  order: number;
};

export type OptionValue = {
  id: number;
  label: string;
  extraPrice: number;
};

export type OptionGroup = {
  id: number;
  name: string;
  required: boolean;
  multiSelect: boolean;
  values: OptionValue[];
};

export type FoodItem = {
  id: number;
  categoryId: number;
  categoryName?: string;
  name: string;
  description: string;
  image: string | null;
  basePrice: number;
  isVeg: boolean;
  available: boolean;
  optionGroups: OptionGroup[];
  discountPrice?: number | null;
};

export type RestaurantTable = {
  id: number;
  tableNumber: number;
  seats: number;
  qrUrl: string;
  status: "Free" | "Booked";
};

export type OrderStatus =
  | "Pending payment"
  | "Confirmed"
  | "Preparing"
  | "Ready"
  | "Served"
  | "Completed"
  | "Cancelled";

export type PaymentMethod =
  | "Cash"
  | "Card"
  | "bKash"
  | "Nagad"
  | "Internet Banking";

export type PaymentStatus = "Pending" | "Paid" | "Failed" | "Refunded";

export type OrderItem = {
  id: number;
  foodItemId: number;
  name: string;
  quantity: number;
  chosenOptions: string[];
  note: string;
  unitPrice: number;
  isAddon?: boolean;
};

export type Order = {
  id: number;
  orderNumber: string;
  tableNumber: number;
  customerName: string;
  customerPhone: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  subtotal: number;
  tax: number;
  serviceCharge: number;
  discount: number;
  total: number;
  prepMinutes: number;
  createdAt: string;
  items: OrderItem[];
  prepStartedAt?: string | null;
};

export type Coupon = {
  id: number;
  code: string;
  type: "percentage" | "fixed";
  value: number;
  startDate: string;
  endDate: string;
  active: boolean;
};

export type PaymentMethodKey =
  | "Cash"
  | "PosCard"
  | "BKash"
  | "Nagad"
  | "Rocket"
  | "Card";

export type PaymentAccountMode = "Merchant" | "Personal" | "Agent" | "Gateway";

export type PaymentAccountInput = {
  enabled: boolean;
  mode?: PaymentAccountMode | string | null;
  accountNumber?: string | null;
};

export type PaymentAccountView = {
  enabled: boolean;
  mode?: PaymentAccountMode | string | null;
  maskedAccountNumber?: string | null;
  hasAccountNumber?: boolean;
};

export type RestaurantSettings = {
  id?: number;
  taxEnabled: boolean;
  taxPercent: number;
  serviceChargeEnabled: boolean;
  serviceChargePercent: number;
  defaultPrepMinutes: number;
  posBanksCsv?: string;
  paymentMethods?: string[];
  payments?: Partial<Record<PaymentMethodKey, PaymentAccountInput | PaymentAccountView>>;
  hasWebhookSecret?: boolean;
};

export type SaveSettingsPayload = {
  taxEnabled: boolean;
  taxPercent: number;
  serviceChargeEnabled: boolean;
  serviceChargePercent: number;
  defaultPrepMinutes: number;
  posBanksCsv?: string;
  payments?: Partial<Record<PaymentMethodKey, PaymentAccountInput>>;
  rotateWebhookSecret?: string;
};

async function req<T>(
  path: string,
  init?: RequestInit,
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string>),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const url = `${API_URL}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers,
      cache: "no-store",
    });
  } catch (err) {
    const method = init?.method ?? "GET";
    const detail = err instanceof Error ? err.message : "Network error";
    throw new Error(
      `${method} ${url} failed (${detail}). Check that the API is running, NEXT_PUBLIC_API_URL is right, HTTPS dev certs are trusted, and CORS allows this origin.`
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const rawText = await res.text();
  let parsed: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const message =
      (parsed && (parsed.message || parsed.title || parsed.error)) ||
      rawText ||
      `Request failed (${res.status})`;
    throw new Error(String(message));
  }

  return (parsed ?? (undefined as unknown)) as T;
}

// ===== Auth =====
export const login = (email: string, password: string) =>
  req<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: email.trim(), password }),
  });

export const getMe = (token: string) =>
  req<Me>("/api/auth/me", undefined, token);

// ===== Categories =====
export const getCategories = (token?: string | null) =>
  req<Category[]>("/api/categories", undefined, token);

export const createCategory = (token: string, body: Omit<Category, "id">) =>
  req<Category>(
    "/api/admin/categories",
    { method: "POST", body: JSON.stringify(body) },
    token
  );

export const updateCategory = (
  token: string,
  id: number,
  body: Omit<Category, "id">
) =>
  req<Category>(
    `/api/admin/categories/${id}`,
    { method: "PUT", body: JSON.stringify(body) },
    token
  );

export const deleteCategory = (token: string, id: number) =>
  req<void>(`/api/admin/categories/${id}`, { method: "DELETE" }, token);

// ===== Food Items =====
export const getFoodItems = (token?: string | null) =>
  req<FoodItem[]>("/api/items", undefined, token);

export const saveFoodItem = (
  token: string,
  body: Partial<FoodItem>,
  id?: number
) =>
  req<FoodItem>(
    id ? `/api/admin/items/${id}` : "/api/admin/items",
    {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(body),
    },
    token
  );

export const deleteFoodItem = (token: string, id: number) =>
  req<void>(`/api/admin/items/${id}`, { method: "DELETE" }, token);

// ===== Tables =====
export const getTables = (token: string) =>
  req<RestaurantTable[]>("/api/admin/tables", undefined, token);

export const generateTables = (token: string, count: number, seats: number) =>
  req<RestaurantTable[]>(
    "/api/admin/tables/generate",
    { method: "POST", body: JSON.stringify({ count, seats }) },
    token
  );

export const deleteTable = (token: string, id: number) =>
  req<void>(`/api/admin/tables/${id}`, { method: "DELETE" }, token);

// ===== Orders & Kitchen =====
export const getOrders = (token: string) =>
  req<Order[]>("/api/admin/orders", undefined, token);

export const getOrderById = (id: string | number) =>
  req<Order>(`/api/orders/${id}`);

export const placeOrder = (payload: unknown) =>
  req<{ order: Order; gatewayUrl?: string }>("/api/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const addItemsToOrder = (orderId: number, items: unknown[]) =>
  req<Order>(`/api/orders/${orderId}/items`, {
    method: "POST",
    body: JSON.stringify({ items }),
  });

export const updateOrderStatus = (
  token: string,
  id: number,
  status: OrderStatus
) =>
  req<Order>(
    `/api/admin/orders/${id}/status`,
    { method: "PATCH", body: JSON.stringify({ status }) },
    token
  );

export const markCashPaid = (token: string, id: number) =>
  req<Order>(`/api/admin/orders/${id}/mark-paid`, { method: "POST" }, token);

// ===== Coupons & Settings =====
export const getCoupons = (token: string) =>
  req<Coupon[]>("/api/admin/coupons", undefined, token);

export const saveCoupon = (
  token: string,
  body: Partial<Coupon>,
  id?: number
) =>
  req<Coupon>(
    id ? `/api/admin/coupons/${id}` : "/api/admin/coupons",
    {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(body),
    },
    token
  );

export const deleteCoupon = (token: string, id: number) =>
  req<void>(`/api/admin/coupons/${id}`, { method: "DELETE" }, token);

export const getSettings = (token?: string | null) =>
  req<RestaurantSettings>("/api/settings", undefined, token);

export const saveSettings = (token: string, body: SaveSettingsPayload) =>
  req<RestaurantSettings>(
    "/api/admin/settings",
    { method: "PUT", body: JSON.stringify(body) },
    token
  );

export const setOrderPrepTime = (
  token: string,
  id: number,
  minutes: number,
  source?: "customer" | "pos"
) => {
  const query = source ? `?source=${encodeURIComponent(source)}` : "";
  return req<{ id: number; estimatedPrepMinutes: number; status: OrderStatus }>(
    `/api/admin/orders/${id}/prep-time${query}`,
    { method: "PATCH", body: JSON.stringify({ minutes }) },
    token
  );
};

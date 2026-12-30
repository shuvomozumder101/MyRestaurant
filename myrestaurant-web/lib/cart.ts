export type CartLine = {
  key: string;
  itemId: number;
  name: string;
  isVeg: boolean;
  unitPrice: number;
  qty: number;
  options: { group: string; labels: string[] }[];
  note: string;
};

export const CART_UPDATED_EVENT = "mr:cart-updated";

// The cart lives on the customer's phone, one cart for each table
export const cartKey = (table: number) => `mr_cart_table_${table}`;

function emitCartUpdated(table: number) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(CART_UPDATED_EVENT, { detail: { table } }));
  } catch {
    /* ignore */
  }
}

export function readCart(table: number): CartLine[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(cartKey(table));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartLine[]) : [];
  } catch {
    return [];
  }
}

export function writeCart(table: number, lines: CartLine[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(cartKey(table), JSON.stringify(lines));
    emitCartUpdated(table);
  } catch {
    /* storage can be full or blocked */
  }
}

export function clearCart(table: number) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(cartKey(table));
    emitCartUpdated(table);
  } catch {
    /* storage can be blocked */
  }
}

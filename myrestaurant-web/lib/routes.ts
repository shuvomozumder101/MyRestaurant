// All customer page addresses are here.
// If you move the customer pages, change CUSTOMER_BASE (one place only).
const CUSTOMER_BASE = "/customer";

export const routes = {
  menu: (table?: number) =>
    table && table > 0 ? `${CUSTOMER_BASE}/menu?table=${table}` : `${CUSTOMER_BASE}/menu`,
  checkout: (table: number) => `${CUSTOMER_BASE}/checkout?table=${table}`,
  pay: (orderNumber: string) => `${CUSTOMER_BASE}/pay/${orderNumber}`,
  order: (orderNumber: string) => `${CUSTOMER_BASE}/order/${orderNumber}`,
};
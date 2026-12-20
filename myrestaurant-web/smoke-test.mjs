// MyRestaurant quick test: checks the whole order flow on the API.
//
// How to run (API must be running):
//   node smoke-test.mjs https://localhost:7096 admin@gmail.com YOUR_ADMIN_PASSWORD
//
// It creates one test coupon and a few test orders (table 7, name "Smoke Test").
// The coupon is removed at the end. The test orders stay in the database.

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // local https certificate

const [apiArg, emailArg, passwordArg] = process.argv.slice(2);
const API = (apiArg || process.env.API_URL || "https://localhost:7096").replace(/\/+$/, "");
const EMAIL = emailArg || process.env.ADMIN_EMAIL || "admin@myrestaurant.com";
const PASSWORD = passwordArg || process.env.ADMIN_PASSWORD || "Admin@123";

let passed = 0;
let failed = 0;

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const close = (a, b) => Math.abs(Number(a) - Number(b)) < 0.011;

function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  ✅ ${name}`);
  } else {
    failed++;
    console.log(`  ❌ ${name}${detail ? `\n       ${detail}` : ""}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

async function call(method, path, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

const msg = (r) => `status ${r.status}: ${JSON.stringify(r.data)}`;

async function main() {
  console.log(`MyRestaurant test  ·  API: ${API}`);

  // ---------- 1. API and admin ----------
  section("1. API and admin login");
  let r;
  try {
    r = await call("GET", "/api/checkout/config");
  } catch {
    console.log(`  ❌ Cannot reach ${API}. Is the API running (F5 in Visual Studio)?`);
    process.exit(1);
  }
  check("API is running and the checkout settings load", r.status === 200, msg(r));
  const taxPercent = Number(r.data?.taxPercent ?? 0);
  const servicePercent = Number(r.data?.serviceChargePercent ?? 0);
  console.log(`     tax ${taxPercent}%  ·  service charge ${servicePercent}%`);

  r = await call("POST", "/api/auth/login", { email: EMAIL, password: PASSWORD });
  check("Admin login works", r.status === 200 && Boolean(r.data?.token), msg(r));
  const token = r.data?.token;
  if (!token) {
    console.log("\n  Stopped: check the admin email and password you typed.");
    process.exit(1);
  }

  // ---------- 2. Menu ----------
  section("2. Menu");
  r = await call("GET", "/api/items");
  const items = Array.isArray(r.data) ? r.data : [];
  const available = items.filter((i) => i.available);
  check("The menu has at least one available item", available.length > 0,
    "Add a food item in Admin > Food items first.");
  if (available.length === 0) return;

  const item = available[0];
  console.log(`     using "${item.name}" (base ৳${item.basePrice})`);

  // choose the first value of every required group, so the price is easy to predict
  const selections = [];
  let unit = Number(item.basePrice);
  for (const g of item.optionGroups || []) {
    if (g.required && g.values?.length) {
      selections.push({ group: g.name, labels: [g.values[0].label] });
      unit += Number(g.values[0].extraPrice);
    }
  }
  const qty = 2;
  const subtotal = round2(unit * qty);
  const lineItems = [{ foodItemId: item.id, quantity: qty, note: "test", selections }];

  // ---------- 3. Coupon ----------
  section("3. Coupon");
  const code = `TEST${Math.floor(1000 + Math.random() * 9000)}`;
  r = await call("POST", "/api/admin/coupons", {
    code, type: "Percentage", value: 10, minOrderAmount: 0, maxUses: 5,
    startsAt: null, expiresAt: null, isActive: true,
  }, token);
  check("Admin can create a coupon", r.status === 200 && r.data?.code === code, msg(r));
  const couponId = r.data?.id;

  r = await call("POST", "/api/coupons/validate", { code, subtotal });
  check("A good coupon is accepted", r.data?.valid === true, msg(r));
  check("The discount is 10% of the subtotal",
    close(r.data?.discountAmount, round2(subtotal * 0.1)),
    `expected ${round2(subtotal * 0.1)}, got ${r.data?.discountAmount}`);

  r = await call("POST", "/api/coupons/validate", { code: "NOPE123", subtotal });
  check("A wrong coupon is refused", r.data?.valid === false, msg(r));

  // ---------- 4. Cash order ----------
  section("4. Cash order with coupon");
  const phone = `017${Math.floor(10000000 + Math.random() * 89999999)}`;
  const order = {
    tableNumber: 7, customerName: "Smoke Test", customerPhone: phone,
    paymentMethod: "Cash", couponCode: code, items: lineItems,
  };
  r = await call("POST", "/api/orders", order);
  check("The order is created", r.status === 200 && Boolean(r.data?.orderNumber), msg(r));
  const cash = r.data;
  if (cash?.orderNumber) {
    console.log(`     order number ${cash.orderNumber}`);
    const discount = round2(subtotal * 0.1);
    const taxable = subtotal - discount;
    const service = round2((taxable * servicePercent) / 100);
    const tax = round2((taxable * taxPercent) / 100);
    const total = round2(taxable + service + tax);

    check(`Subtotal is ৳${subtotal}`, close(cash.subtotal, subtotal), `got ${cash.subtotal}`);
    check(`Discount is ৳${discount}`, close(cash.discountAmount, discount), `got ${cash.discountAmount}`);
    check(`Service charge is ৳${service}`, close(cash.serviceChargeAmount, service), `got ${cash.serviceChargeAmount}`);
    check(`Tax is ৳${tax}`, close(cash.taxAmount, tax), `got ${cash.taxAmount}`);
    check(`Total is ৳${total}`, close(cash.total, total), `got ${cash.total}`);
    check("Cash order is confirmed at once", cash.status === "Confirmed", `status ${cash.status}`);
    check("Cash payment waits to be collected", cash.paymentStatus === "Pending" && cash.requiresPayment === false,
      `payment ${cash.paymentStatus}, requiresPayment ${cash.requiresPayment}`);

    r = await call("GET", `/api/orders/${cash.orderNumber}?phone=${phone}`);
    check("The customer can open the order with the phone number", r.status === 200, msg(r));
    check("The price of the item matches the menu",
      close(r.data?.items?.[0]?.unitPrice, unit), `expected ${unit}, got ${r.data?.items?.[0]?.unitPrice}`);

    r = await call("GET", `/api/orders/${cash.orderNumber}?phone=01999999999`);
    check("Another phone number cannot open the order", r.status === 404, msg(r));
  }

  // ---------- 5. Online payment ----------
  section("5. bKash order and test payment");
  r = await call("POST", "/api/orders", { ...order, paymentMethod: "BKash", couponCode: undefined });
  check("The bKash order is created", r.status === 200 && Boolean(r.data?.orderNumber), msg(r));
  const online = r.data;
  if (online?.orderNumber) {
    check("It waits for payment", online.status === "PendingPayment" && online.requiresPayment === true,
      `status ${online.status}, requiresPayment ${online.requiresPayment}`);

    r = await call("POST", `/api/payments/demo/${online.orderNumber}?phone=${phone}`, { success: false });
    if (r.status === 404) {
      check("Test payment is available", false,
        "The test payment works only when the API runs in Development (F5 in Visual Studio).");
    } else {
      check("A failed payment is saved as Failed", r.data?.paymentStatus === "Failed", msg(r));
      check("A failed payment keeps the order waiting", r.data?.status === "PendingPayment", msg(r));

      r = await call("POST", `/api/payments/demo/${online.orderNumber}?phone=${phone}`, { success: true });
      check("A good payment is saved as Paid", r.data?.paymentStatus === "Paid", msg(r));
      check("After payment the order is confirmed", r.data?.status === "Confirmed", msg(r));
      check("Nothing more to pay", r.data?.requiresPayment === false, msg(r));
    }
  }

  // ---------- 6. Wrong input ----------
  section("6. Wrong input is refused");
  const bad = async (name, patch) => {
    const res = await call("POST", "/api/orders", { ...order, couponCode: undefined, ...patch });
    check(name, res.status === 400, msg(res));
  };
  await bad("Empty order", { items: [] });
  await bad("Quantity 0", { items: [{ ...lineItems[0], quantity: 0 }] });
  await bad("Unknown payment method", { paymentMethod: "Bitcoin" });
  await bad("Missing table", { tableNumber: 0 });
  await bad("Bad phone number", { customerPhone: "123" });
  await bad("Missing name", { customerName: "" });
  await bad("Unknown food item", { items: [{ foodItemId: 999999, quantity: 1, selections: [] }] });
  await bad("Wrong coupon", { couponCode: "NOPE123" });

  // ---------- clean up ----------
  if (couponId) {
    r = await call("DELETE", `/api/admin/coupons/${couponId}`, undefined, token);
    console.log(`\n  (test coupon ${code} ${r.status === 204 ? "removed" : "could not be removed"})`);
  }
}

main()
  .catch((e) => {
    console.log(`\n  ❌ The test stopped: ${e.message}`);
    failed++;
  })
  .finally(() => {
    console.log(`\n${"─".repeat(40)}`);
    console.log(failed === 0 ? `ALL GOOD  ·  ${passed} checks passed` : `${failed} FAILED  ·  ${passed} passed`);
    process.exit(failed === 0 ? 0 : 1);
  });
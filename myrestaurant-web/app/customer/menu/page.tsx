"use client";

import { routes } from "@/lib/routes";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { formatBDT, getFoodItems, type FoodItem } from "@/lib/api";
import { resolveImageUrl } from "@/lib/media";
import { cartKey as makeCartKey, type CartLine } from "@/lib/cart";
import { TableBookingBanner } from "@/app/admin/components/TableBookingBanner";

type OptionGroup = NonNullable<FoodItem["optionGroups"]>[number];
type Selections = Record<number, string[]>;

function spiceColor(level: number) {
  return `hsl(${Math.round(130 - level * 1.3)}, 75%, 45%)`;
}

function isSpiceGroup(g: OptionGroup) {
  return (
    g.name.trim().toLowerCase() === "spice level" &&
    !g.multiSelect &&
    (g.values || []).length > 1
  );
}

function priceFor(item: FoodItem, sel: Selections) {
  let price = Number(item.basePrice) || 0;
  (item.optionGroups || []).forEach((g, gi) => {
    (sel[gi] || []).forEach((label) => {
      const v = (g.values || []).find((x) => x.label === label);
      if (v) price += Number(v.extraPrice) || 0;
    });
  });
  return price;
}

// "From" price: base + the cheapest choice of every required single group
function startPrice(item: FoodItem) {
  let price = Number(item.basePrice) || 0;
  let varies = false;
  (item.optionGroups || []).forEach((g) => {
    if (!g.required || g.multiSelect) return;
    const extras = (g.values || []).map((v) => Number(v.extraPrice) || 0);
    if (extras.length === 0) return;
    price += Math.min(...extras);
    if (Math.max(...extras) !== Math.min(...extras)) varies = true;
  });
  return { price, varies };
}

function ItemImage({
  src,
  alt,
  fallback,
}: {
  src?: string | null;
  alt: string;
  fallback: string;
}) {
  const resolved = resolveImageUrl(src);
  const [failedSrc, setFailedSrc] = useState("");

  if (!resolved || failedSrc === resolved) {
    return <div className="fi-media-empty">{fallback}</div>;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      onError={() => setFailedSrc(resolved)}
    />
  );
}

function Stepper({
  value,
  onChange,
}: {
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="cm-stepper">
      <button type="button" onClick={() => onChange(value - 1)} aria-label="Decrease">
        −
      </button>
      <span>{value}</span>
      <button type="button" onClick={() => onChange(value + 1)} aria-label="Increase">
        ＋
      </button>
    </div>
  );
}

function MenuContent() {
  const searchParams = useSearchParams();
  const table = Number(searchParams.get("table") || 0);
  const cartKey = makeCartKey(table);

  const [items, setItems] = useState<FoodItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [catFilter, setCatFilter] = useState(0);
  const [search, setSearch] = useState("");

  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const [activeItem, setActiveItem] = useState<FoodItem | null>(null);
  const [selections, setSelections] = useState<Selections>({});
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [flash, setFlash] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setItems(await getFoodItems(undefined));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Could not load the menu");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // keep the cart on this phone, separately for each table
  useEffect(() => {
    try {
      const saved = localStorage.getItem(cartKey);
      setCart(saved ? (JSON.parse(saved) as CartLine[]) : []);
    } catch {
      setCart([]);
    }
    setCartLoaded(true);
  }, [cartKey]);

  useEffect(() => {
    if (!cartLoaded) return;
    try {
      localStorage.setItem(cartKey, JSON.stringify(cart));
    } catch {
      /* storage can be full or blocked */
    }
  }, [cart, cartKey, cartLoaded]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(""), 1800);
    return () => clearTimeout(t);
  }, [flash]);

  // popups: lock page scroll and close with Esc
  const popupOpen = Boolean(activeItem) || cartOpen;
  useEffect(() => {
    if (!popupOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveItem(null);
        setCartOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [popupOpen]);

  const categories = useMemo(() => {
    const map = new Map<number, string>();
    items.forEach((i) => {
      if (!map.has(i.categoryId)) {
        map.set(i.categoryId, i.categoryName || `Category ${i.categoryId}`);
      }
    });
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.id - b.id);
  }, [items]);

  const sections = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories
      .filter((c) => catFilter === 0 || c.id === catFilter)
      .map((c) => ({
        ...c,
        items: items.filter(
          (i) =>
            i.categoryId === c.id &&
            (!q ||
              i.name.toLowerCase().includes(q) ||
              (i.description || "").toLowerCase().includes(q))
        ),
      }))
      .filter((s) => s.items.length > 0);
  }, [categories, items, catFilter, search]);

  const cartCount = cart.reduce((n, l) => n + l.qty, 0);
  const cartTotal = cart.reduce((n, l) => n + l.qty * l.unitPrice, 0);

  // ---------- cart actions ----------
  function addToCart(item: FoodItem, sel: Selections, amount: number, text: string) {
    const options = (item.optionGroups || [])
      .map((g, gi) => ({ group: g.name, labels: sel[gi] || [] }))
      .filter((o) => o.labels.length > 0);
    const cleanNote = text.trim();
    const key = [
      item.id,
      options.map((o) => `${o.group}:${[...o.labels].sort().join("+")}`).join("|"),
      cleanNote,
    ].join("#");
    const unitPrice = priceFor(item, sel);

    setCart((prev) =>
      prev.some((l) => l.key === key)
        ? prev.map((l) => (l.key === key ? { ...l, qty: l.qty + amount } : l))
        : [
            ...prev,
            {
              key,
              itemId: item.id,
              name: item.name,
              isVeg: Boolean(item.isVeg),
              unitPrice,
              qty: amount,
              options,
              note: cleanNote,
            },
          ]
    );
    setFlash(`${item.name} added to your order`);
  }

  function changeQty(key: string, next: number) {
    setCart((prev) =>
      next <= 0
        ? prev.filter((l) => l.key !== key)
        : prev.map((l) => (l.key === key ? { ...l, qty: next } : l))
    );
  }

  function openItem(item: FoodItem) {
    if (!item.available) return;
    const groups = item.optionGroups || [];
    if (groups.length === 0) {
      addToCart(item, {}, 1, "");
      return;
    }
    const initial: Selections = {};
    groups.forEach((g, gi) => {
      if (g.required && !g.multiSelect && (g.values || []).length > 0) {
        initial[gi] = [g.values![0].label];
      }
    });
    setSelections(initial);
    setQty(1);
    setNote("");
    setActiveItem(item);
  }

  function pick(gi: number, g: OptionGroup, label: string) {
    setSelections((prev) => {
      const current = prev[gi] || [];
      if (g.multiSelect) {
        return {
          ...prev,
          [gi]: current.includes(label)
            ? current.filter((l) => l !== label)
            : [...current, label],
        };
      }
      if (current.includes(label)) {
        return g.required ? prev : { ...prev, [gi]: [] };
      }
      return { ...prev, [gi]: [label] };
    });
  }

  const activeGroups = activeItem?.optionGroups || [];
  const missing = activeGroups
    .map((g, gi) => ({ g, gi }))
    .filter(({ g, gi }) => g.required && !(selections[gi] || []).length)
    .map(({ g }) => g.name);
  const activeUnit = activeItem ? priceFor(activeItem, selections) : 0;

  return (
    <div className="fi-root cm-root relative mx-auto max-w-5xl space-y-5 px-3 pb-32 pt-3 md:px-6 md:pt-6">
      {/* Top bar: isolated stacking context + opaque backdrop to prevent card bleed-through */}
      <header className="lg-card cm-topbar sticky top-3 z-30 isolate space-y-3 bg-white/95 p-4 backdrop-blur-md">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="lg-card flex h-11 w-11 shrink-0 items-center justify-center text-2xl">
              🍽️
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold leading-tight">MyRestaurant</h1>
              <p className="lg-muted text-xs">Order from your table</p>
            </div>
          </div>
          {table > 0 ? (
            <span className="fi-pill fi-pill-table">🪑 Table {table}</span>
          ) : (
            <span className="fi-pill">No table</span>
          )}
        </div>

        <div className="relative">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60">
            🔍
          </span>
          <input
            className="lg-input fi-search"
            placeholder="Search the menu"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {categories.length > 0 && (
          <div className="fi-chips">
            <button
              type="button"
              className={`fi-chip ${catFilter === 0 ? "fi-chip-active" : ""}`}
              onClick={() => setCatFilter(0)}
            >
              All
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`fi-chip ${catFilter === c.id ? "fi-chip-active" : ""}`}
                onClick={() => setCatFilter(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Live Table Booking & Kitchen Status Banner */}
      {table > 0 && <TableBookingBanner tableNumber={table} pollMs={8000} />}

      {table === 0 && (
        <div className="fi-toast fi-toast-error">
          <span>No table found. Please scan the QR code on your table to order.</span>
        </div>
      )}

      {error && (
        <div className="fi-toast fi-toast-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={load}>
            Try again
          </button>
        </div>
      )}

      {/* Menu */}
      {loading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="fi-skeleton" style={{ minHeight: 140 }} />
          ))}
        </div>
      ) : sections.length === 0 ? (
        <section className="lg-card p-8 text-center">
          <p className="text-4xl">🍕</p>
          <p className="mt-3 font-semibold">
            {items.length === 0 ? "The menu is empty right now" : "Nothing matches your search"}
          </p>
          <p className="lg-muted mt-1 text-sm">
            {items.length === 0
              ? "Please ask the staff for help."
              : "Try another category or search word."}
          </p>
        </section>
      ) : (
        <div className="relative z-10 space-y-6">
          {sections.map((section) => (
            <section key={section.id} className="scroll-mt-48 space-y-3">
              <h2 className="px-1 text-lg font-bold tracking-tight">{section.name}</h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {section.items.map((item) => {
                  const start = startPrice(item);
                  const inCart = cart
                    .filter((l) => l.itemId === item.id)
                    .reduce((n, l) => n + l.qty, 0);
                  return (
                    <article
                      key={item.id}
                      className={`lg-card cm-item relative z-0 ${item.available ? "" : "fi-soldout"}`}
                    >
                      <div className="fi-media cm-thumb">
                        <ItemImage
                          src={item.image}
                          alt={item.name}
                          fallback={item.isVeg ? "🥗" : "🍽️"}
                        />
                        <span
                          className={`fi-veg ${item.isVeg ? "fi-veg-yes" : "fi-veg-no"}`}
                          title={item.isVeg ? "Vegetarian" : "Non-vegetarian"}
                        />
                        {!item.available && <span className="fi-ribbon">Sold out</span>}
                      </div>

                      <div className="cm-item-body">
                        <h3 className="line-clamp-1 text-base font-bold">{item.name}</h3>
                        {item.description && (
                          <p className="lg-muted mt-1 line-clamp-2 text-xs leading-relaxed">
                            {item.description}
                          </p>
                        )}
                        <div className="cm-item-foot">
                          <div>
                            <span className="cm-price">
                              {start.varies ? "From " : ""}
                              {formatBDT(start.price)}
                            </span>
                            {inCart > 0 && (
                              <span className="fi-pill fi-pill-table ml-2">{inCart} in order</span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="lg-btn lg-btn-primary fi-sm"
                            disabled={!item.available}
                            onClick={() => openItem(item)}
                          >
                            {item.available ? "＋ Add" : "Sold out"}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Floating cart bar */}
      {cartCount > 0 && !popupOpen && (
        <div className="cm-cartbar z-40">
          <button
            type="button"
            className="lg-btn lg-btn-primary"
            onClick={() => setCartOpen(true)}
          >
            <span>
              🛒 View order · {cartCount} {cartCount === 1 ? "item" : "items"}
            </span>
            <span>{formatBDT(cartTotal)}</span>
          </button>
        </div>
      )}

      {flash && <div className="cm-flash z-50">✓ {flash}</div>}

      {/* Item options popup */}
      {activeItem &&
        createPortal(
          <div className="fi-root">
            <div
              className="fi-backdrop"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setActiveItem(null);
              }}
            >
              <div className="fi-modal lg-card" role="dialog" aria-modal="true" aria-label={activeItem.name}>
                <div className="fi-modal-head">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-bold tracking-tight">{activeItem.name}</h2>
                    <p className="lg-muted text-xs">Customize your order</p>
                  </div>
                  <button
                    type="button"
                    className="lg-btn lg-btn-ghost fi-sm"
                    onClick={() => setActiveItem(null)}
                    aria-label="Close"
                  >
                    ✕
                  </button>
                </div>

                <div className="fi-modal-body">
                  <div className="fi-media cm-hero">
                    <ItemImage
                      src={activeItem.image}
                      alt={activeItem.name}
                      fallback={activeItem.isVeg ? "🥗" : "🍽️"}
                    />
                  </div>
                  {activeItem.description && (
                    <p className="lg-muted text-sm leading-relaxed">{activeItem.description}</p>
                  )}

                  {activeGroups.map((g, gi) => {
                    const chosen = selections[gi] || [];
                    return (
                      <div key={g.id ?? gi} className="fi-section space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="fi-opt-title">
                            {isSpiceGroup(g) ? "🌶️ " : ""}
                            {g.name}
                          </p>
                          <span className="fi-pill">
                            {g.required ? "Required" : g.multiSelect ? "Pick any" : "Optional"}
                          </span>
                        </div>

                        {isSpiceGroup(g) ? (
                          <>
                            <div className="fi-bar" role="group" aria-label={g.name}>
                              <div className="fi-bar-track" />
                              {(g.values || []).map((v, vi, all) => {
                                const level = all.length > 1 ? (vi / (all.length - 1)) * 100 : 0;
                                const on = chosen.includes(v.label);
                                return (
                                  <button
                                    key={v.label}
                                    type="button"
                                    className="fi-stop"
                                    aria-pressed={on}
                                    onClick={() => pick(gi, g, v.label)}
                                  >
                                    <span
                                      className="fi-stop-dot"
                                      style={on ? { background: spiceColor(level) } : undefined}
                                    >
                                      {on ? "✓" : ""}
                                    </span>
                                    <span className="fi-stop-label">{v.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                            <div className="fi-bar-hint">
                              <span>Mild</span>
                              <span>Hot</span>
                            </div>
                          </>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {(g.values || []).map((v) => (
                              <button
                                key={v.label}
                                type="button"
                                className="fi-choice cm-choice"
                                aria-pressed={chosen.includes(v.label)}
                                onClick={() => pick(gi, g, v.label)}
                              >
                                <span>{v.label}</span>
                                {Number(v.extraPrice) > 0 && (
                                  <span className="cm-choice-price">+{formatBDT(Number(v.extraPrice))}</span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <div>
                    <label className="fi-label" htmlFor="cm-note">
                      Note for the kitchen (optional)
                    </label>
                    <input
                      id="cm-note"
                      className="lg-input"
                      placeholder="e.g. no onion"
                      value={note}
                      maxLength={120}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>
                </div>

                <div className="fi-modal-foot cm-foot">
                  <Stepper value={qty} onChange={(n) => setQty(Math.min(20, Math.max(1, n)))} />
                  <button
                    type="button"
                    className="lg-btn lg-btn-primary flex-1"
                    disabled={missing.length > 0}
                    onClick={() => {
                      addToCart(activeItem, selections, qty, note);
                      setActiveItem(null);
                    }}
                  >
                    {missing.length > 0
                      ? `Choose ${missing[0]}`
                      : `Add to order · ${formatBDT(activeUnit * qty)}`}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Cart popup */}
      {cartOpen &&
        createPortal(
          <div className="fi-root">
            <div
              className="fi-backdrop"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setCartOpen(false);
              }}
            >
              <div className="fi-modal lg-card" role="dialog" aria-modal="true" aria-label="Your order">
                <div className="fi-modal-head">
                  <div>
                    <h2 className="text-lg font-bold tracking-tight">Your order</h2>
                    <p className="lg-muted text-xs">
                      {table > 0 ? `Table ${table}` : "No table selected"} · {cartCount}{" "}
                      {cartCount === 1 ? "item" : "items"}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="lg-btn lg-btn-ghost fi-sm"
                    onClick={() => setCartOpen(false)}
                    aria-label="Close"
                  >
                    ✕
                  </button>
                </div>

                <div className="fi-modal-body">
                  {cart.length === 0 ? (
                    <div className="py-8 text-center">
                      <p className="text-4xl">🛒</p>
                      <p className="mt-3 font-semibold">Your order is empty</p>
                      <p className="lg-muted mt-1 text-sm">Add something tasty from the menu.</p>
                    </div>
                  ) : (
                    <div>
                      {cart.map((line) => (
                        <div key={line.key} className="cm-line">
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold">{line.name}</p>
                            {line.options.length > 0 && (
                              <p className="lg-muted text-xs">
                                {line.options.map((o) => o.labels.join(", ")).join(" · ")}
                              </p>
                            )}
                            {line.note && (
                              <p className="lg-muted text-xs italic">“{line.note}”</p>
                            )}
                            <p className="mt-1 text-sm font-bold">
                              {formatBDT(line.unitPrice * line.qty)}
                            </p>
                          </div>
                          <Stepper value={line.qty} onChange={(n) => changeQty(line.key, n)} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {cart.length > 0 && (
                  <div className="fi-modal-foot cm-foot-col">
                    <div className="flex w-full items-center justify-between">
                      <span className="font-semibold">Subtotal</span>
                      <span className="text-lg font-bold">{formatBDT(cartTotal)}</span>
                    </div>
                    <p className="lg-muted w-full text-xs">
                      Tax, service charge and discounts are added at checkout.
                    </p>
                    <div className="flex w-full gap-2">
                      <button
                        type="button"
                        className="lg-btn lg-btn-ghost fi-danger"
                        onClick={() => setCart([])}
                      >
                        Clear
                      </button>
                      <Link
                        href={routes.checkout(table)}
                        className="lg-btn lg-btn-primary flex-1"
                      >
                        Checkout · {formatBDT(cartTotal)}
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export default function MenuPage() {
  return (
    <Suspense
      fallback={
        <div className="fi-root mx-auto max-w-5xl px-3 pt-6">
          <div className="lg-card p-6 text-sm lg-muted">Loading menu...</div>
        </div>
      }
    >
      <MenuContent />
    </Suspense>
  );
}

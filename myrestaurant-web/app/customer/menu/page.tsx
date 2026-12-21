"use client";

import { routes } from "@/lib/routes";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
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

function isSizeGroup(g: OptionGroup) {
  const name = g.name.trim().toLowerCase();
  return name === "size" || name === "sizes";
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

function optionExtraFor(item: FoodItem, sel: Selections) {
  return priceFor(item, sel) - (Number(item.basePrice) || 0);
}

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

function cloneSelections(sel: Selections): Selections {
  const next: Selections = {};
  Object.entries(sel).forEach(([k, v]) => {
    next[Number(k)] = [...v];
  });
  return next;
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
    return <div className="fi-media-empty text-2xl">{fallback}</div>;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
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
      <button
        type="button"
        onClick={() => onChange(value - 1)}
        aria-label="Decrease"
        className="transition active:scale-90"
      >
        −
      </button>
      <span className="tabular-nums">{value}</span>
      <button
        type="button"
        onClick={() => onChange(value + 1)}
        aria-label="Increase"
        className="transition active:scale-90"
      >
        ＋
      </button>
    </div>
  );
}

function SoftGlassItemCard({
  item,
  inCart,
  onOpen,
}: {
  item: FoodItem;
  inCart: number;
  onOpen: (item: FoodItem) => void;
}) {
  const start = startPrice(item);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  function handleMove(e: MouseEvent<HTMLDivElement>) {
    if (!item.available) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -py * 4, ry: px * 5 });
  }

  function handleLeave() {
    setTilt({ rx: 0, ry: 0 });
  }

  return (
    <div className="cm-3d-wrap w-full shrink-0 sm:w-[360px] lg:w-[390px] sm:snap-start">
      <article
        onMouseMove={handleMove}
        onMouseLeave={handleLeave}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(0)`,
        }}
        className={`cm-3d-card dash-kpi-card group flex min-h-[136px] flex-col justify-between rounded-[24px] p-4 transition-[transform,box-shadow] duration-200 md:p-5 ${
          item.available ? "hover:-translate-y-0.5" : "fi-soldout opacity-65"
        }`}
      >
        <div className="flex items-start justify-between gap-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[15px] font-extrabold text-slate-900">
                {item.name}
              </h3>
              {inCart > 0 && (
                <span className="cm-pop-in shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-extrabold text-[#c2410c]">
                  {inCart} in order
                </span>
              )}
            </div>
            {item.description && (
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">
                {item.description}
              </p>
            )}
          </div>

          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-white/85 bg-[#fde8cf]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_18px_-10px_rgba(15,23,42,0.28)]">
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
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="text-lg font-black leading-none text-slate-900 tabular-nums">
            {start.varies ? (
              <span className="mr-1.5 text-xs font-semibold text-slate-500">From</span>
            ) : null}
            {formatBDT(start.price)}
          </p>

          <button
            type="button"
            disabled={!item.available}
            onClick={() => onOpen(item)}
            className="rounded-xl bg-[#ea580c] px-4 py-2 text-xs font-extrabold text-white shadow-[0_6px_14px_-6px_rgba(234,88,12,0.72)] transition hover:bg-orange-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {item.available ? "+ Add" : "Sold out"}
          </button>
        </div>
      </article>
    </div>
  );
}

function CategoryScrollSection({
  section,
  cart,
  onOpen,
}: {
  section: { id: number; name: string; items: FoodItem[] };
  cart: CartLine[];
  onOpen: (item: FoodItem) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);

  function scrollByCards(dir: -1 | 1) {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(320, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  }

  return (
    <section className="dash-shell scroll-mt-44 space-y-3.5 rounded-[24px] p-4 md:p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-extrabold tracking-tight text-slate-900">
            {section.name}
          </h2>
          <span className="rounded-full border border-white/80 bg-white/75 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 tabular-nums">
            {section.items.length} items
          </span>
        </div>

        {section.items.length > 1 && (
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => scrollByCards(-1)}
              aria-label={`Scroll ${section.name} left`}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/85 bg-white/80 text-xs font-extrabold text-slate-700 shadow-xs transition hover:bg-white active:scale-95"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => scrollByCards(1)}
              aria-label={`Scroll ${section.name} right`}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/85 bg-white/80 text-xs font-extrabold text-slate-700 shadow-xs transition hover:bg-white active:scale-95"
            >
              →
            </button>
          </div>
        )}
      </div>

      <div className="relative">
        <div
          ref={trackRef}
          className="cm-hscroll flex flex-col gap-3.5 sm:flex-row sm:overflow-x-auto sm:scroll-smooth sm:snap-x sm:snap-mandatory sm:pb-2"
        >
          {section.items.map((item) => {
            const inCart = cart
              .filter((l) => l.itemId === item.id)
              .reduce((n, l) => n + l.qty, 0);
            return (
              <SoftGlassItemCard
                key={item.id}
                item={item}
                inCart={inCart}
                onOpen={onOpen}
              />
            );
          })}
        </div>
      </div>
    </section>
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
  const [cartBump, setCartBump] = useState(false);

  const [activeItem, setActiveItem] = useState<FoodItem | null>(null);
  const [selections, setSelections] = useState<Selections>({});
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");

  const [unitSelections, setUnitSelections] = useState<Selections[]>([]);
  const [activeUnitIdx, setActiveUnitIdx] = useState(0);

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
    const t = setTimeout(() => setFlash(""), 1900);
    return () => clearTimeout(t);
  }, [flash]);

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

  function triggerCartBump() {
    setCartBump(true);
    window.setTimeout(() => setCartBump(false), 300);
  }

  function appendLineToCart(
    prev: CartLine[],
    item: FoodItem,
    sel: Selections,
    amount: number,
    text: string
  ) {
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

    if (prev.some((l) => l.key === key)) {
      return prev.map((l) => (l.key === key ? { ...l, qty: l.qty + amount } : l));
    }
    return [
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
    ];
  }

  function addToCart(item: FoodItem, sel: Selections, amount: number, text: string) {
    setCart((prev) => appendLineToCart(prev, item, sel, amount, text));
    setFlash(`${amount}x ${item.name} added to your order`);
    triggerCartBump();
  }

  function addSplitUnitsToCart(item: FoodItem, units: Selections[], text: string) {
    setCart((prev) => {
      let next = prev;
      units.forEach((sel) => {
        next = appendLineToCart(next, item, sel, 1, text);
      });
      return next;
    });
    setFlash(`${units.length} ${item.name} added separately by size`);
    triggerCartBump();
  }

  function changeQty(key: string, next: number) {
    setCart((prev) =>
      next <= 0
        ? prev.filter((l) => l.key !== key)
        : prev.map((l) => (l.key === key ? { ...l, qty: next } : l))
    );
    triggerCartBump();
  }

  function buildInitialSelections(item: FoodItem): Selections {
    const initial: Selections = {};
    (item.optionGroups || []).forEach((g, gi) => {
      if (!g.multiSelect && (g.values || []).length > 0 && (g.required || isSizeGroup(g))) {
        initial[gi] = [g.values![0].label];
      }
    });
    return initial;
  }

  function openItem(item: FoodItem) {
    if (!item.available) return;
    const groups = item.optionGroups || [];
    if (groups.length === 0) {
      addToCart(item, {}, 1, "");
      return;
    }
    const initial = buildInitialSelections(item);
    setSelections(initial);
    setQty(1);
    setNote("");
    setUnitSelections([cloneSelections(initial)]);
    setActiveUnitIdx(0);
    setActiveItem(item);
  }

  function handleModalQtyChange(nextQty: number) {
    const clamped = Math.min(20, Math.max(1, nextQty));
    setQty(clamped);
    setUnitSelections((prev) => {
      if (clamped === prev.length) return prev;
      if (clamped < prev.length) {
        const sliced = prev.slice(0, clamped);
        setActiveUnitIdx((idx) => Math.min(idx, clamped - 1));
        return sliced;
      }
      const next = [...prev];
      const base = activeItem ? buildInitialSelections(activeItem) : selections;
      for (let i = prev.length; i < clamped; i++) {
        const copy = cloneSelections(base);
        if (activeItem) {
          (activeItem.optionGroups || []).forEach((g, gi) => {
            if (!g.multiSelect && isSizeGroup(g) && (g.values || []).length > 1) {
              copy[gi] = [g.values![i % g.values!.length].label];
            }
          });
        }
        next.push(copy);
      }
      return next;
    });
  }

  function applySameSizeToAll() {
    const source = unitSelections[activeUnitIdx] || selections;
    setSelections(cloneSelections(source));
    setUnitSelections(Array.from({ length: qty }, () => cloneSelections(source)));
  }

  function pickForTarget(
    target: Selections,
    gi: number,
    g: OptionGroup,
    label: string
  ): Selections {
    const current = target[gi] || [];
    if (g.multiSelect) {
      return {
        ...target,
        [gi]: current.includes(label)
          ? current.filter((l) => l !== label)
          : [...current, label],
      };
    }
    if (current.includes(label) && !g.required && !isSizeGroup(g)) {
      return { ...target, [gi]: [] };
    }
    return { ...target, [gi]: [label] };
  }

  function pick(gi: number, g: OptionGroup, label: string) {
    if (qty > 1) {
      setUnitSelections((prev) =>
        prev.map((unitSel, idx) =>
          idx === activeUnitIdx ? pickForTarget(unitSel, gi, g, label) : unitSel
        )
      );
      return;
    }
    setSelections((prev) => pickForTarget(prev, gi, g, label));
  }

  const activeGroups = activeItem?.optionGroups || [];
  const sizeGroupIdx = activeGroups.findIndex((g) => !g.multiSelect && isSizeGroup(g));
  const isMultiUnit = qty > 1;
  const currentSel = isMultiUnit
    ? unitSelections[activeUnitIdx] || selections
    : selections;

  const missing = useMemo(() => {
    if (!activeItem) return [];
    const targets = isMultiUnit ? unitSelections : [selections];
    const errs: string[] = [];
    targets.forEach((sel, uIdx) => {
      activeGroups.forEach((g, gi) => {
        if (g.required && !(sel[gi] || []).length) {
          errs.push(isMultiUnit ? `#${uIdx + 1} ${g.name}` : g.name);
        }
      });
    });
    return errs;
  }, [activeItem, activeGroups, selections, isMultiUnit, unitSelections]);

  const unitPrices = useMemo(() => {
    if (!activeItem) return [];
    if (isMultiUnit) {
      return unitSelections.map((sel) => priceFor(activeItem, sel));
    }
    return [priceFor(activeItem, selections)];
  }, [activeItem, selections, isMultiUnit, unitSelections]);

  const totalModalPrice = useMemo(() => {
    if (!activeItem) return 0;
    if (isMultiUnit) {
      return unitPrices.reduce((sum, p) => sum + p, 0);
    }
    return (unitPrices[0] || 0) * qty;
  }, [activeItem, unitPrices, isMultiUnit, qty]);

  const activeBgUrl = activeItem ? resolveImageUrl(activeItem.image) : "";
  const hasFilter = catFilter !== 0 || search.trim().length > 0;

  return (
    <div className="fi-root cm-root relative mx-auto max-w-6xl space-y-4 px-3 pb-16 pt-3 md:px-6 md:pt-5">
      <style>{`
        @keyframes cmPopIn {
          0% { opacity: 0; transform: translateY(8px) scale(0.97); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes cmBump {
          0%, 100% { transform: scale(1); }
          45% { transform: scale(1.04); }
        }
        .cm-pop-in { animation: cmPopIn 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
        .cm-bump { animation: cmBump 280ms cubic-bezier(0.22, 1, 0.36, 1); }

        .cm-3d-wrap { perspective: 1100px; }
        .cm-3d-card { transform-style: preserve-3d; will-change: transform; }

        .cm-hscroll {
          scrollbar-width: thin;
          scrollbar-color: rgba(234, 88, 12, 0.35) transparent;
        }
        .cm-hscroll::-webkit-scrollbar { height: 6px; }
        .cm-hscroll::-webkit-scrollbar-thumb {
          background: rgba(234, 88, 12, 0.32);
          border-radius: 999px;
        }
        .cm-hscroll::-webkit-scrollbar-track { background: transparent; }

        .dash-shell {
          background: linear-gradient(135deg, rgba(255,248,236,0.74), rgba(238,246,252,0.64));
          backdrop-filter: blur(22px) saturate(150%);
          -webkit-backdrop-filter: blur(22px) saturate(150%);
          border: 1px solid rgba(255,255,255,0.88);
          box-shadow:
            inset 0 1px 0 rgba(255,255,255,0.95),
            0 16px 36px -22px rgba(15, 23, 42, 0.22);
        }
        .dash-kpi-card {
          background: linear-gradient(140deg, rgba(248,231,203,0.78), rgba(246,241,234,0.66));
          backdrop-filter: blur(18px) saturate(145%);
          -webkit-backdrop-filter: blur(18px) saturate(145%);
          border: 1px solid rgba(255,255,255,0.92);
          box-shadow:
            inset 0 1.5px 0 rgba(255,255,255,0.96),
            0 14px 30px -20px rgba(15, 23, 42, 0.22);
        }
        .dash-kpi-card:hover {
          box-shadow:
            inset 0 1.5px 0 rgba(255,255,255,1),
            0 20px 38px -20px rgba(15, 23, 42, 0.28);
        }
        .dash-modal {
          width: min(560px, 100%);
          max-height: min(88vh, 780px);
          background: linear-gradient(145deg, rgba(249,235,212,0.92), rgba(243,247,250,0.86));
          backdrop-filter: blur(26px) saturate(160%);
          -webkit-backdrop-filter: blur(26px) saturate(160%);
          border: 1px solid rgba(255,255,255,0.95);
          box-shadow:
            inset 0 1.5px 0 rgba(255,255,255,1),
            0 28px 64px -22px rgba(15, 23, 42, 0.36);
        }
        .dash-chip-active {
          background: #ea580c;
          color: #ffffff;
          border: 1px solid #ea580c;
          box-shadow: 0 6px 14px -8px rgba(234, 88, 12, 0.72);
        }
      `}</style>

      {/* Top header */}
      <header className="dash-shell cm-topbar sticky top-3 z-30 isolate space-y-2.5 rounded-[22px] p-3.5 md:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#fde8cf] text-lg shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
              🍽️
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-extrabold tracking-tight text-slate-900">
                MyRestaurant
              </h1>
              <p className="text-[11px] font-medium text-slate-500">Order from your table</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {table > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/85 bg-white/80 px-3 py-1 text-xs font-bold text-slate-800">
                🪑 Table {table}
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center rounded-full border border-white/85 bg-white/80 px-3 py-1 text-xs font-bold text-slate-600">
                No table
              </span>
            )}

            {cartCount > 0 && (
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className={`cm-pop-in inline-flex shrink-0 items-center gap-2 rounded-full bg-[#ea580c] px-3.5 py-1 text-xs font-extrabold text-white shadow-[0_6px_16px_-6px_rgba(234,88,12,0.75)] transition hover:bg-orange-700 active:scale-95 ${
                  cartBump ? "cm-bump" : ""
                }`}
              >
                <span>View order</span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-black text-[#c2410c] tabular-nums">
                  {cartCount} · {formatBDT(cartTotal)}
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs opacity-60">
              🔍
            </span>
            <input
              className="w-full rounded-2xl border border-white/85 bg-white/75 py-2 pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-orange-300 focus:bg-white focus:outline-none"
              placeholder="Search dishes, ingredients..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-200/70"
              >
                ✕
              </button>
            )}
          </div>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setCatFilter(0);
                setSearch("");
              }}
              className="shrink-0 rounded-2xl border border-white/85 bg-white/75 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-white"
            >
              Reset
            </button>
          )}
        </div>

        {categories.length > 0 && (
          <div className="fi-chips">
            <button
              type="button"
              className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                catFilter === 0
                  ? "dash-chip-active"
                  : "border border-white/85 bg-white/75 text-slate-700 hover:bg-white"
              }`}
              onClick={() => setCatFilter(0)}
            >
              All
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  catFilter === c.id
                    ? "dash-chip-active"
                    : "border border-white/85 bg-white/75 text-slate-700 hover:bg-white"
                }`}
                onClick={() => setCatFilter(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </header>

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

      {/* Category-wise sections */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="fi-skeleton rounded-[24px]" style={{ minHeight: 132 }} />
          ))}
        </div>
      ) : sections.length === 0 ? (
        <section className="dash-shell cm-pop-in rounded-[24px] p-7 text-center">
          <p className="text-3xl">🍕</p>
          <p className="mt-2 font-bold text-slate-900">
            {items.length === 0 ? "The menu is empty right now" : "Nothing matches your search"}
          </p>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setCatFilter(0);
                setSearch("");
              }}
              className="dash-chip-active mt-3 rounded-full px-4 py-1.5 text-xs font-extrabold"
            >
              Show full menu
            </button>
          )}
        </section>
      ) : (
        <div className="relative z-10 space-y-5">
          {sections.map((section) => (
            <CategoryScrollSection
              key={section.id}
              section={section}
              cart={cart}
              onOpen={openItem}
            />
          ))}
        </div>
      )}

      {flash && <div className="cm-flash cm-pop-in z-50">✓ {flash}</div>}

      {/* Item Options Modal */}
      {activeItem &&
        createPortal(
          <div className="fi-root">
            <div
              className="fi-backdrop bg-slate-950/25 backdrop-blur-sm"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setActiveItem(null);
              }}
            >
              <div
                className="dash-modal cm-pop-in relative flex flex-col overflow-hidden rounded-[26px]"
                role="dialog"
                aria-modal="true"
                aria-label={activeItem.name}
              >
                {activeBgUrl && (
                  <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={activeBgUrl}
                      alt=""
                      aria-hidden="true"
                      className="h-full w-full scale-110 object-cover opacity-35 blur-md saturate-125"
                    />
                    <div
                      className="absolute inset-0"
                      style={{
                        background:
                          "linear-gradient(180deg, rgba(255,249,240,0.78) 0%, rgba(248,242,234,0.86) 55%, rgba(244,247,250,0.92) 100%)",
                      }}
                    />
                  </div>
                )}

                <div className="relative z-10 flex items-center justify-between gap-2.5 border-b border-white/75 bg-white/50 px-4 py-3 backdrop-blur-md">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-2xl border border-white/90 bg-[#fde8cf]/85 shadow-xs">
                      <ItemImage
                        src={activeItem.image}
                        alt={activeItem.name}
                        fallback={activeItem.isVeg ? "🥗" : "🍽️"}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h2 className="truncate text-sm font-extrabold text-slate-900">
                          {activeItem.name}
                        </h2>
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            activeItem.isVeg ? "bg-emerald-500" : "bg-rose-500"
                          }`}
                        />
                      </div>
                      <p className="text-[11px] text-slate-600">
                        Base {formatBDT(Number(activeItem.basePrice) || 0)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/85 bg-white/80 text-xs font-bold text-slate-700 hover:bg-white"
                    onClick={() => setActiveItem(null)}
                    aria-label="Close"
                  >
                    ✕
                  </button>
                </div>

                <div className="relative z-10 flex-1 space-y-3 overflow-y-auto p-4">
                  {/* Clear per-unit breakdown when ordering 2+ items */}
                  {isMultiUnit && (
                    <div className="space-y-2 rounded-[20px] border border-white/85 bg-white/75 p-3.5 backdrop-blur-md">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-extrabold text-slate-900">
                            Pick size for each {activeItem.name}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Tap #1, #2, #3 below to set different sizes
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={applySameSizeToAll}
                          className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 text-[10px] font-bold text-[#c2410c] hover:bg-orange-100"
                        >
                          Make all same
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                        {unitSelections.map((uSel, idx) => {
                          const sizeLabel =
                            sizeGroupIdx >= 0
                              ? (uSel[sizeGroupIdx] || [])[0] || "Pick size"
                              : "Standard";
                          const extra = optionExtraFor(activeItem, uSel);
                          const uPrice = priceFor(activeItem, uSel);
                          const isCurrent = idx === activeUnitIdx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setActiveUnitIdx(idx)}
                              className={`rounded-2xl px-3 py-2 text-left transition ${
                                isCurrent
                                  ? "dash-chip-active"
                                  : "border border-white/85 bg-white/85 text-slate-800 hover:bg-white"
                              }`}
                            >
                              <div className="flex items-center justify-between text-[11px] font-extrabold">
                                <span>#{idx + 1} · {sizeLabel}</span>
                                <span className="tabular-nums">{formatBDT(uPrice)}</span>
                              </div>
                              <p
                                className={`mt-0.5 text-[9px] tabular-nums ${
                                  isCurrent ? "text-white/85" : "text-slate-500"
                                }`}
                              >
                                {formatBDT(Number(activeItem.basePrice) || 0)}
                                {extra > 0 ? ` + ${formatBDT(extra)}` : ""}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {activeGroups.map((g, gi) => {
                    const chosen = currentSel[gi] || [];
                    return (
                      <div
                        key={g.id ?? gi}
                        className="space-y-2.5 rounded-[20px] border border-white/85 bg-white/65 p-3.5 backdrop-blur-md"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-extrabold text-slate-900">
                            {isSpiceGroup(g) ? "🌶️ " : ""}
                            {g.name}
                            {isMultiUnit ? ` (for #${activeUnitIdx + 1})` : ""}
                          </p>
                          <span className="rounded-full border border-white/80 bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {g.multiSelect ? "Pick any" : "One only"}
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
                          <div className="grid grid-cols-2 gap-2">
                            {(g.values || []).map((v) => {
                              const on = chosen.includes(v.label);
                              const extra = Number(v.extraPrice) || 0;
                              return (
                                <button
                                  key={v.label}
                                  type="button"
                                  aria-pressed={on}
                                  onClick={() => pick(gi, g, v.label)}
                                  className={`flex items-center justify-between gap-1.5 rounded-2xl px-3 py-2 text-left text-xs font-bold transition active:scale-95 ${
                                    on
                                      ? "dash-chip-active"
                                      : "border border-white/85 bg-white/80 text-slate-800 hover:bg-white"
                                  }`}
                                >
                                  <span className="truncate">
                                    {on ? "✓ " : ""}
                                    {v.label}
                                  </span>
                                  {extra > 0 && (
                                    <span
                                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold tabular-nums ${
                                        on ? "bg-white/25 text-white" : "bg-[#fde8cf] text-slate-800"
                                      }`}
                                    >
                                      +{formatBDT(extra)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <div className="rounded-[20px] border border-white/85 bg-white/65 p-3.5 backdrop-blur-md">
                    <label
                      className="mb-1 block text-xs font-bold text-slate-700"
                      htmlFor="cm-note"
                    >
                      Note for the kitchen (optional)
                    </label>
                    <input
                      id="cm-note"
                      className="w-full rounded-xl border border-white/85 bg-white/85 px-3 py-2 text-xs text-slate-900 focus:border-orange-300 focus:bg-white focus:outline-none"
                      placeholder="e.g. no onion, less spicy"
                      value={note}
                      maxLength={120}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>
                </div>

                <div className="relative z-10 border-t border-white/75 bg-white/60 px-4 py-3 backdrop-blur-md">
                  {isMultiUnit && unitPrices.length > 0 && (
                    <p className="mb-2 text-center text-[11px] font-semibold text-slate-700 tabular-nums">
                      {unitPrices.map((p) => formatBDT(p)).join(" + ")} ={" "}
                      <span className="font-black text-slate-900">
                        {formatBDT(totalModalPrice)}
                      </span>
                    </p>
                  )}

                  <div className="flex items-center gap-2.5">
                    <div className="rounded-xl border border-white/85 bg-white/90 p-0.5">
                      <Stepper value={qty} onChange={handleModalQtyChange} />
                    </div>
                    <button
                      type="button"
                      disabled={missing.length > 0}
                      onClick={() => {
                        if (isMultiUnit) {
                          addSplitUnitsToCart(activeItem, unitSelections, note);
                        } else {
                          addToCart(activeItem, selections, qty, note);
                        }
                        setActiveItem(null);
                      }}
                      className="flex-1 rounded-xl bg-[#ea580c] px-4 py-2.5 text-xs font-extrabold text-white shadow-[0_6px_16px_-6px_rgba(234,88,12,0.7)] transition hover:bg-orange-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 tabular-nums"
                    >
                      {missing.length > 0
                        ? `Choose ${missing[0]}`
                        : `Add ${qty} ${qty === 1 ? "item" : "items"} · ${formatBDT(totalModalPrice)}`}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Cart Modal */}
      {cartOpen &&
        createPortal(
          <div className="fi-root">
            <div
              className="fi-backdrop bg-slate-950/20 backdrop-blur-sm"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setCartOpen(false);
              }}
            >
              <div
                className="dash-modal cm-pop-in flex flex-col overflow-hidden rounded-[26px]"
                role="dialog"
                aria-modal="true"
                aria-label="Your order"
              >
                <div className="flex items-center justify-between gap-2 border-b border-white/75 bg-white/55 px-4 py-3 backdrop-blur-md">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Your order</h2>
                    <p className="text-[11px] text-slate-500">
                      {table > 0 ? `Table ${table}` : "No table selected"} · {cartCount}{" "}
                      {cartCount === 1 ? "item" : "items"}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/85 bg-white/80 text-xs font-bold text-slate-700 hover:bg-white"
                    onClick={() => setCartOpen(false)}
                    aria-label="Close"
                  >
                    ✕
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4">
                  {cart.length === 0 ? (
                    <div className="py-7 text-center">
                      <p className="text-3xl">🛒</p>
                      <p className="mt-2 text-sm font-bold text-slate-900">Your order is empty</p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {cart.map((line) => (
                        <div
                          key={line.key}
                          className="dash-kpi-card flex items-center justify-between gap-3 rounded-[20px] p-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-extrabold text-slate-900">
                              {line.name}
                            </p>
                            {line.options.length > 0 && (
                              <p className="text-[10px] text-slate-500">
                                {line.options.map((o) => o.labels.join(", ")).join(" · ")}
                              </p>
                            )}
                            {line.note && (
                              <p className="text-[10px] italic text-slate-500">“{line.note}”</p>
                            )}
                            <p className="mt-0.5 text-xs font-black text-slate-900 tabular-nums">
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
                  <div className="space-y-2.5 border-t border-white/75 bg-white/60 px-4 py-3 backdrop-blur-md">
                    <div className="flex w-full items-center justify-between text-xs">
                      <span className="font-semibold text-slate-600">Subtotal</span>
                      <span className="text-sm font-black text-slate-900 tabular-nums">
                        {formatBDT(cartTotal)}
                      </span>
                    </div>
                    <div className="flex w-full gap-2">
                      <button
                        type="button"
                        className="dash-kpi-card fi-danger rounded-xl px-3.5 py-2 text-xs font-bold hover:bg-white"
                        onClick={() => setCart([])}
                      >
                        Clear
                      </button>
                      <Link
                        href={routes.checkout(table)}
                        className="flex flex-1 items-center justify-center rounded-xl bg-[#ea580c] px-4 py-2 text-xs font-extrabold text-white shadow-[0_6px_16px_-6px_rgba(234,88,12,0.7)] transition hover:bg-orange-700"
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
        <div className="fi-root mx-auto max-w-6xl px-3 pt-6">
          <div className="lg-card p-6 text-sm lg-muted">Loading menu...</div>
        </div>
      }
    >
      <MenuContent />
    </Suspense>
  );
}

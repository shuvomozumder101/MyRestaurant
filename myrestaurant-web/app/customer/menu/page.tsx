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
import {
  CART_UPDATED_EVENT,
  cartKey as makeCartKey,
  clearCart,
  readCart,
  writeCart,
  type CartLine,
} from "@/lib/cart";
import {
  clearActiveTableOrder,
  getActiveTableOrder,
  getOrder,
  getOrderPhone,
  getTableStatus,
  readCustomer,
  type OrderView,
  type TableLiveStatus,
} from "@/lib/checkout";
import { TableBookingBanner } from "@/app/admin/components/TableBookingBanner";

type OptionGroup = NonNullable<FoodItem["optionGroups"]>[number];
type OptionValue = OptionGroup["values"][number];
type Selections = Record<number, string[]>;

const TRACK_STEPS = ["Confirmed", "Preparing", "Ready", "Served"] as const;

function trackStepIndex(status: string) {
  switch (status) {
    case "Confirmed":
    case "PendingPayment":
      return 0;
    case "Preparing":
      return 1;
    case "Ready":
      return 2;
    case "Served":
    case "Completed":
      return 3;
    default:
      return -1;
  }
}

function formatCountdown(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function spiceColor(level: number) {
  return `hsl(${Math.round(130 - level * 1.15)}, 78%, 45%)`;
}

function isSpiceGroup(g: OptionGroup) {
  return (
    g.name.trim().toLowerCase() === "spice level" &&
    !g.multiSelect &&
    (g.values || []).length > 0
  );
}

function isSizeGroup(g: OptionGroup) {
  const name = g.name.trim().toLowerCase();
  return name === "size" || name === "sizes" || name === "cup size";
}

function sortSizeValues(values: OptionValue[]) {
  return [...values].sort(
    (a, b) => (Number(a.extraPrice) || 0) - (Number(b.extraPrice) || 0)
  );
}

function sortSpiceValues(values: OptionValue[]) {
  return [...values].sort((a, b) => {
    const numA = parseInt(a.label.replace(/\D/g, ""), 10) || 0;
    const numB = parseInt(b.label.replace(/\D/g, ""), 10) || 0;
    return numA - numB;
  });
}

function getEffectivePrice(item: FoodItem) {
  const base = Number(item.basePrice) || 0;
  const discount = Number(item.discountPrice) || 0;
  const hasOffer = discount > 0 && discount < base;
  const percentOff = hasOffer
    ? Math.round(((base - discount) / base) * 100)
    : 0;
  return {
    base,
    price: hasOffer ? discount : base,
    hasOffer,
    percentOff,
  };
}

function priceFor(item: FoodItem, sel: Selections) {
  let price = getEffectivePrice(item).price;
  (item.optionGroups || []).forEach((g, gi) => {
    if (isSpiceGroup(g)) return;
    (sel[gi] || []).forEach((label) => {
      const v = (g.values || []).find((x) => x.label === label);
      if (v) price += Number(v.extraPrice) || 0;
    });
  });
  return price;
}

function startPrice(item: FoodItem) {
  const offer = getEffectivePrice(item);
  let extraMin = 0;
  let varies = false;
  (item.optionGroups || []).forEach((g) => {
    if (!g.required || g.multiSelect || isSpiceGroup(g)) return;
    const extras = (g.values || []).map((v) => Number(v.extraPrice) || 0);
    if (extras.length === 0) return;
    extraMin += Math.min(...extras);
    if (Math.max(...extras) !== Math.min(...extras)) varies = true;
  });
  return {
    price: offer.price + extraMin,
    originalPrice: offer.base + extraMin,
    hasOffer: offer.hasOffer,
    percentOff: offer.percentOff,
    varies,
  };
}

function cloneSelections(sel: Selections): Selections {
  const next: Selections = {};
  Object.entries(sel).forEach(([k, v]) => {
    next[Number(k)] = [...v];
  });
  return next;
}

function LiveOrderTrackerBanner({
  table,
  statusData,
  orderDetail,
}: {
  table: number;
  statusData: TableLiveStatus | null;
  orderDetail: OrderView | null;
}) {
  const active = statusData?.activeOrder;
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  const currentStatus = orderDetail?.status || active?.status || "";
  const paymentStatus =
    orderDetail?.paymentStatus || active?.paymentStatus || "Pending";
  const isDoneStage = currentStatus === "Ready" || currentStatus === "Served";

  const remainingSeconds = useMemo(() => {
    if (!active || isDoneStage) return 0;

    const detailWithPrep = orderDetail as
      | (OrderView & { prepStartedAt?: string | null; estimatedPrepMinutes?: number | null })
      | null;

    const startedRaw = detailWithPrep?.prepStartedAt || active.prepStartedAt;
    const prepMinutes =
      typeof active.estimatedPrepMinutes === "number"
        ? active.estimatedPrepMinutes
        : typeof detailWithPrep?.estimatedPrepMinutes === "number"
          ? detailWithPrep.estimatedPrepMinutes
          : orderDetail?.estimatedMinutesMin;

    if (startedRaw && typeof prepMinutes === "number" && prepMinutes > 0) {
      const startedMs = Date.parse(startedRaw);
      if (!Number.isNaN(startedMs)) {
        return Math.round((startedMs + prepMinutes * 60_000 - nowMs) / 1000);
      }
    }

    if (typeof prepMinutes === "number" && prepMinutes > 0) {
      return prepMinutes * 60;
    }

    return null;
  }, [active, isDoneStage, orderDetail, nowMs]);

  if (table <= 0 || !active) return null;
  if (currentStatus === "Completed" || currentStatus === "Cancelled") return null;

  const stepIdx = trackStepIndex(currentStatus);
  const progressPct =
    stepIdx <= 0
      ? 12
      : stepIdx >= TRACK_STEPS.length - 1
        ? 100
        : (stepIdx / (TRACK_STEPS.length - 1)) * 100;

  const isUrgent =
    !isDoneStage &&
    typeof remainingSeconds === "number" &&
    remainingSeconds > 0 &&
    remainingSeconds <= 60;

  const timerLabel = isDoneStage
    ? currentStatus === "Served"
      ? "Served"
      : "Ready now"
    : typeof remainingSeconds === "number"
      ? remainingSeconds > 0
        ? `${formatCountdown(remainingSeconds)} left`
        : "Finishing up"
      : orderDetail
        ? `Est. ${orderDetail.estimatedMinutesMin}–${orderDetail.estimatedMinutesMax}m`
        : "Kitchen synced";

  const statusHeadline =
    currentStatus === "Ready"
      ? "Ready to serve"
      : currentStatus === "Served"
        ? "Served at your table"
        : currentStatus === "Preparing"
          ? "Kitchen is preparing"
          : currentStatus === "PendingPayment"
            ? "Payment pending"
            : "Order received";

  const itemCount = orderDetail?.items?.reduce(
    (sum, it) => sum + it.quantity,
    0
  );

  return (
    <section className="dash-shell cm-pop-in rounded-[22px] p-3.5 md:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={`inline-flex h-2.5 w-2.5 rounded-full ring-4 ${
              isDoneStage || !isUrgent
                ? "bg-emerald-500 ring-emerald-500/20"
                : "bg-amber-500 ring-amber-500/25"
            }`}
          />
          <p className="text-xs font-extrabold text-slate-900 sm:text-sm">
            {statusHeadline}
          </p>
          <span className="rounded-full border border-white/85 bg-white/85 px-2.5 py-0.5 font-mono text-[11px] font-bold text-slate-800">
            #{active.orderNumber}
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
              paymentStatus === "Paid"
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-900"
            }`}
          >
            {paymentStatus}
          </span>
          {typeof itemCount === "number" && orderDetail && (
            <span className="inline-flex items-center rounded-full border border-white/80 bg-white/75 px-2.5 py-0.5 text-[11px] font-extrabold text-slate-700 tabular-nums">
              {itemCount} item{itemCount === 1 ? "" : "s"} ·{" "}
              {formatBDT(orderDetail.total)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-extrabold tabular-nums ${
              isDoneStage
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : isUrgent
                  ? "border-amber-300 bg-amber-100 text-amber-900"
                  : "border-white/80 bg-white/80 text-slate-800"
            }`}
            title="Live kitchen preparation timer"
          >
            <span aria-hidden="true">{isDoneStage ? "✅" : "⏱️"}</span>
            {timerLabel}
          </span>
          <Link
            href={routes.order(active.orderNumber)}
            className="rounded-xl bg-[#ea580c] px-3 py-1.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-orange-700"
          >
            Track order →
          </Link>
        </div>
      </div>

      <div className="mt-3 space-y-1.5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/80">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              isDoneStage ? "bg-emerald-600" : "bg-[#ea580c]"
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="grid grid-cols-4 gap-1 text-[10px] font-bold">
          {TRACK_STEPS.map((label, idx) => {
            const done = idx <= stepIdx;
            const current = idx === stepIdx;
            return (
              <span
                key={label}
                className={
                  current
                    ? "text-slate-900"
                    : done
                      ? "text-emerald-700"
                      : "text-slate-500"
                }
              >
                {done ? "✓ " : ""}
                {label}
              </span>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function SpiceLevelBar({
  values,
  selectedLabel,
  onSelect,
}: {
  values: OptionValue[];
  selectedLabel: string;
  onSelect: (label: string) => void;
}) {
  if (!values.length) return null;

  const sortedValues = sortSpiceValues(values);
  const activeLabel = selectedLabel || sortedValues[0]?.label || "";

  return (
    <div className="space-y-2.5 rounded-2xl border border-white/85 bg-white/75 p-3.5 backdrop-blur-md">
      <div className="flex items-center justify-between text-xs font-bold text-slate-800">
        <span>🌶️ Spice level</span>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold">
          One only
        </span>
      </div>

      <div className="relative flex items-center justify-between px-1 pb-1 pt-2">
        <div
          className="pointer-events-none absolute left-3 right-3 top-1/2 h-2 -translate-y-1/2 rounded-full opacity-85"
          style={{
            background:
              "linear-gradient(90deg, #22c55e 0%, #eab308 50%, #ef4444 100%)",
          }}
        />
        {sortedValues.map((v, idx) => {
          const isSelected = v.label === activeLabel;
          const level =
            sortedValues.length > 1
              ? (idx / (sortedValues.length - 1)) * 100
              : 0;
          const color = spiceColor(level);
          return (
            <button
              key={v.id ?? `${v.label}-${idx}`}
              type="button"
              onClick={() => onSelect(v.label)}
              aria-pressed={isSelected}
              className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-[10px] font-black transition-all ${
                isSelected
                  ? "scale-125 border-white text-white shadow-lg ring-2 ring-slate-900/20"
                  : "border-white bg-white/95 text-slate-700 shadow-sm hover:scale-105"
              }`}
              style={isSelected ? { background: color } : undefined}
            >
              {v.label.replace("%", "")}
            </button>
          );
        })}
      </div>

      <div className="flex justify-between px-0.5 text-[11px] font-bold">
        {sortedValues.map((v, idx) => (
          <span
            key={v.id ?? `${v.label}-${idx}`}
            className={v.label === activeLabel ? "font-bold text-slate-900" : ""}
          >
            {v.label}
          </span>
        ))}
      </div>

      <div className="flex items-center justify-between pt-0.5 text-[11px] font-bold">
        <span>Mild</span>
        <span>Hot</span>
      </div>
    </div>
  );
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
      key={resolved}
      src={resolved}
      alt={alt}
      decoding="async"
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
  const [flipping, setFlipping] = useState(false);
  const flipTimerRef = useRef<number | null>(null);
  const bgUrl = item.available ? resolveImageUrl(item.image) : "";

  useEffect(() => {
    return () => {
      if (flipTimerRef.current) window.clearTimeout(flipTimerRef.current);
    };
  }, []);

  function handleAddClick() {
    if (!item.available || flipping) return;
    const groups = item.optionGroups || [];

    if (groups.length === 0) {
      onOpen(item);
      return;
    }

    setTilt({ rx: 0, ry: 0 });
    setFlipping(true);
    flipTimerRef.current = window.setTimeout(() => {
      onOpen(item);
      setFlipping(false);
    }, 460);
  }

  const groupNames = (item.optionGroups || []).map((g) => g.name);

  return (
    <div className="cm-flip-scene w-full shrink-0 sm:w-[310px] sm:snap-start lg:w-[330px]">
      <style>{`
        .cm-flip-scene {
          perspective: 1200px;
        }
        .cm-flip-inner {
          position: relative;
          height: 228px;
          transform-style: preserve-3d;
          transform-origin: center center;
          transition: transform 460ms cubic-bezier(0.22, 1, 0.36, 1);
          will-change: transform;
        }
        .cm-flip-inner.is-flipped {
          transform: rotateY(-180deg) scale(0.98);
        }
        .cm-flip-face {
          position: absolute;
          inset: 0;
          height: 100%;
          width: 100%;
          backface-visibility: hidden;
          -webkit-backface-visibility: hidden;
        }
        .cm-flip-back {
          transform: rotateY(-180deg);
        }
      `}</style>

      <div
        onMouseMove={(e) => {
          if (!item.available || flipping) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const px = (e.clientX - rect.left) / rect.width - 0.5;
          const py = (e.clientY - rect.top) / rect.height - 0.5;
          setTilt({ rx: -py * 4, ry: px * 5 });
        }}
        onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
        style={
          flipping
            ? undefined
            : {
                transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(0)`,
              }
        }
        className={`cm-flip-inner ${flipping ? "is-flipped" : ""}`}
      >
        {/* Front Face */}
        <article
          className={`cm-flip-face dash-kpi-card group relative flex flex-col justify-between overflow-hidden rounded-[24px] p-4 md:p-5 ${
            item.available ? "hover:-translate-y-0.5" : "fi-soldout opacity-65"
          }`}
        >
          {bgUrl && (
            <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={bgUrl}
                alt=""
                aria-hidden="true"
                loading="lazy"
                className="h-full w-full scale-125 object-cover opacity-45 blur-lg saturate-150"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    "linear-gradient(180deg, rgba(255,249,240,0.52) 0%, rgba(255,255,255,0.42) 55%, rgba(248,236,220,0.82) 100%)",
                }}
              />
            </div>
          )}

          <div className="relative z-10 flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-1.5">
                <h3 className="line-clamp-2 text-[14.5px] font-extrabold leading-snug text-slate-900">
                  {item.name}
                </h3>
                {inCart > 0 && (
                  <span className="cm-pop-in shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-extrabold text-[#c2410c]">
                    {inCart} in order
                  </span>
                )}
              </div>
              {item.description && (
                <p className="mt-1.5 line-clamp-3 text-xs font-bold leading-relaxed text-slate-800/90">
                  {item.description}
                </p>
              )}
            </div>

            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-white/85 bg-[#fde8cf]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_18px_-10px_rgba(15,23,42,0.28)]">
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

          <div className="relative z-10 mt-3 flex items-end justify-between gap-3">
            <div className="min-w-0 rounded-xl bg-white/65 px-2.5 py-1.5 backdrop-blur-sm">
              {start.hasOffer && (
                <div className="mb-0.5 flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-500 line-through tabular-nums">
                    {formatBDT(start.originalPrice)}
                  </span>
                  <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-extrabold text-rose-600">
                    -{start.percentOff}% OFF
                  </span>
                </div>
              )}
              <p className="text-lg font-black leading-none text-slate-900 tabular-nums">
                {start.varies ? (
                  <span className="mr-1.5 text-xs font-bold">From</span>
                ) : null}
                {formatBDT(start.price)}
              </p>
            </div>

            <button
              type="button"
              disabled={!item.available || flipping}
              onClick={handleAddClick}
              className="w-auto shrink-0 rounded-xl bg-[#ea580c] px-4 py-2.5 text-xs font-extrabold text-white shadow-[0_6px_14px_-6px_rgba(234,88,12,0.72)] transition hover:bg-orange-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {item.available ? "+ Add" : "Sold out"}
            </button>
          </div>
        </article>

        {/* Back Face (shown during flip) */}
        <article className="cm-flip-face cm-flip-back dash-kpi-card relative flex flex-col justify-between overflow-hidden rounded-[24px] p-4 md:p-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[10px] font-extrabold text-[#c2410c]">
                Customizing
              </span>
              <span className="text-xs font-black text-slate-900 tabular-nums">
                {formatBDT(start.price)}
              </span>
            </div>

            <h3 className="line-clamp-1 text-sm font-extrabold text-slate-900">
              {item.name}
            </h3>

            {groupNames.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {groupNames.map((name) => (
                  <span
                    key={name}
                    className="rounded-full border border-white/85 bg-white/80 px-2.5 py-0.5 text-[10px] font-bold text-slate-700"
                  >
                    {name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs font-semibold text-slate-600">
                Ready to add directly to your order.
              </p>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-white/70 pt-2.5 text-[11px] font-bold text-slate-700">
            <span>{item.isVeg ? "Vegetarian" : "Non-vegetarian"}</span>
            <span className="text-[#c2410c]">Opening options…</span>
          </div>
        </article>
      </div>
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
  const rafRef = useRef<number | null>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [canScroll, setCanScroll] = useState(false);
  const [thumbWidthPct, setThumbWidthPct] = useState(28);

  const update3DTrack = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;

    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const scrollable = maxScroll > 4;
    setCanScroll(scrollable);
    setScrollProgress(maxScroll > 0 ? el.scrollLeft / maxScroll : 0);

    if (el.scrollWidth > 0) {
      const ratio = (el.clientWidth / el.scrollWidth) * 100;
      setThumbWidthPct(Math.max(18, Math.min(85, Math.round(ratio))));
    }

    const cards = Array.from(el.querySelectorAll<HTMLElement>("[data-3d-item]"));

    // Mobile: reset 3D transforms so vertical stack stays clean
    if (window.innerWidth < 640) {
      cards.forEach((card) => {
        card.style.transform = "";
        card.style.opacity = "";
      });
      return;
    }

    const center = el.scrollLeft + el.clientWidth / 2;

    cards.forEach((card) => {
      const cardCenter = card.offsetLeft + card.offsetWidth / 2;
      const norm = Math.max(
        -1,
        Math.min(1, (cardCenter - center) / Math.max(240, el.clientWidth * 0.45))
      );
      const abs = Math.abs(norm);

      const rotateY = -norm * 14;
      const scale = 1 - abs * 0.065;
      const translateZ = -abs * 48;
      const opacity = 1 - abs * 0.16;

      card.style.transform = `perspective(1200px) translate3d(0, 0, ${translateZ.toFixed(1)}px) rotateY(${rotateY.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
      card.style.opacity = opacity.toFixed(3);
    });
  }, []);

  useEffect(() => {
    update3DTrack();
    const el = trackRef.current;
    const onResize = () => update3DTrack();
    window.addEventListener("resize", onResize);

    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => update3DTrack());
      observer.observe(el);
    }

    return () => {
      window.removeEventListener("resize", onResize);
      observer?.disconnect();
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, [update3DTrack, section.items.length]);

  function handleTrackScroll() {
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      update3DTrack();
    });
  }

  function scrollByCards(dir: -1 | 1) {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(320, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  }

  function handleRailClick(e: MouseEvent<HTMLDivElement>) {
    const el = trackRef.current;
    if (!el) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    el.scrollTo({ left: ratio * maxScroll, behavior: "smooth" });
  }

  // Convert rail progress into exact thumb travel percentage inside the track
  const thumbTravelMultiplier = thumbWidthPct > 0 ? 100 / thumbWidthPct - 1 : 0;
  const thumbTranslatePct = scrollProgress * thumbTravelMultiplier * 100;

  return (
    <section className="dash-shell scroll-mt-44 space-y-3.5 rounded-[24px] p-4 md:p-5">
      <style>{`
        .cm-3d-stage {
          transform-style: preserve-3d;
          overflow-y: hidden;
          scrollbar-width: none;
          -ms-overflow-style: none;
          mask-image: linear-gradient(
            90deg,
            transparent 0%,
            #000 3%,
            #000 97%,
            transparent 100%
          );
          -webkit-mask-image: linear-gradient(
            90deg,
            transparent 0%,
            #000 3%,
            #000 97%,
            transparent 100%
          );
        }
        .cm-3d-stage::-webkit-scrollbar {
          display: none;
        }
        @media (max-width: 639px) {
          .cm-3d-stage {
            mask-image: none;
            -webkit-mask-image: none;
          }
        }
        .cm-3d-scroll-item {
          transform-style: preserve-3d;
          transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
          will-change: transform, opacity;
        }
        .cm-3d-rail {
          height: 10px;
          border-radius: 9999px;
          background: linear-gradient(180deg, rgba(15, 23, 42, 0.08), rgba(255, 255, 255, 0.72));
          box-shadow: inset 0 2px 4px rgba(15, 23, 42, 0.14), 0 1px 0 rgba(255, 255, 255, 0.9);
          padding: 2px;
          cursor: pointer;
        }
        .cm-3d-thumb {
          height: 100%;
          border-radius: 9999px;
          background: linear-gradient(135deg, #f59e0b, #ea580c);
          box-shadow:
            0 3px 10px -2px rgba(234, 88, 12, 0.65),
            inset 0 1px 0 rgba(255, 255, 255, 0.75);
          transition: width 150ms ease, transform 120ms ease;
        }
      `}</style>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-extrabold tracking-tight text-slate-900">
            {section.name}
          </h2>
          <span className="rounded-full border border-white/80 bg-white/75 px-2.5 py-0.5 text-[11px] font-bold tabular-nums">
            {section.items.length} items
          </span>
        </div>

        {section.items.length > 1 && (
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => scrollByCards(-1)}
              aria-label={`Scroll ${section.name} left`}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/85 bg-white/80 text-xs font-extrabold text-slate-700 shadow-[0_6px_14px_-6px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.95)] transition hover:-translate-y-0.5 hover:bg-white active:scale-95"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => scrollByCards(1)}
              aria-label={`Scroll ${section.name} right`}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/85 bg-white/80 text-xs font-extrabold text-slate-700 shadow-[0_6px_14px_-6px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.95)] transition hover:-translate-y-0.5 hover:bg-white active:scale-95"
            >
              →
            </button>
          </div>
        )}
      </div>

      <div className="relative">
        <div
          ref={trackRef}
          onScroll={handleTrackScroll}
          className="cm-hscroll cm-3d-stage flex flex-col gap-3.5 sm:flex-row sm:overflow-x-auto sm:scroll-smooth sm:snap-x sm:snap-mandatory sm:px-3 sm:py-2"
        >
          {section.items.map((item) => {
            const inCart = cart
              .filter((l) => l.itemId === item.id)
              .reduce((n, l) => n + l.qty, 0);
            return (
              <div
                key={item.id}
                data-3d-item
                className="cm-3d-scroll-item shrink-0 sm:snap-center"
              >
                <SoftGlassItemCard item={item} inCart={inCart} onOpen={onOpen} />
              </div>
            );
          })}
        </div>
      </div>

      {canScroll && (
        <div
          onClick={handleRailClick}
          role="scrollbar"
          aria-label={`${section.name} horizontal scroll`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(scrollProgress * 100)}
          className="cm-3d-rail relative hidden overflow-hidden sm:block"
        >
          <div
            className="cm-3d-thumb"
            style={{
              width: `${thumbWidthPct}%`,
              transform: `translateX(${thumbTranslatePct.toFixed(1)}%)`,
            }}
          />
        </div>
      )}
    </section>
  );
}


function MenuContent() {
  const searchParams = useSearchParams();
  const table = Number(searchParams.get("table") || 0);
  const storageKey = makeCartKey(table);

  const [items, setItems] = useState<FoodItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [catFilter, setCatFilter] = useState(0);
  const [search, setSearch] = useState("");

  const [tableStatus, setTableStatus] = useState<TableLiveStatus | null>(null);
  const [activeOrderDetail, setActiveOrderDetail] = useState<OrderView | null>(
    null
  );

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
      setError(
        e instanceof Error && e.message ? e.message : "Could not load the menu"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const clearCartForTable = useCallback(() => {
    clearCart(table);
    setCart([]);
  }, [table]);

  const syncLiveOrder = useCallback(async () => {
  if (table <= 0) {
    setTableStatus(null);
    setActiveOrderDetail(null);
    return;
  }

  try {
    const status = await getTableStatus(table);
    setTableStatus(status);

    const active = status.activeOrder;
    const orderNumber = active?.orderNumber || getActiveTableOrder(table) || "";
    const currentStatus = active?.status || "";

    if (
      !active ||
      currentStatus === "Completed" ||
      currentStatus === "Cancelled"
    ) {
      clearActiveTableOrder(table);
      setActiveOrderDetail(null);
      return; 
    }

    const phone = getOrderPhone(orderNumber) || readCustomer()?.phone || "";
    if (orderNumber && phone) {
      try {
        const detail = await getOrder(orderNumber, phone);
        setActiveOrderDetail(detail);
      } catch {
        // Keep status banner even if phone lookup isn't available
      }
    }
  } catch {
    // Ignore transient polling errors
  }
}, [table]);


  useEffect(() => {
    void syncLiveOrder();
    if (table <= 0) return;
    const timer = window.setInterval(() => {
      void syncLiveOrder();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [table, syncLiveOrder]);

  // Hydrate & sync cart across tabs / checkout navigation
  useEffect(() => {
    const syncCart = () => setCart(readCart(table));
    syncCart();
    setCartLoaded(true);

    const onCustom = (e: Event) => {
      const detailTable = (e as CustomEvent<{ table?: number }>).detail?.table;
      if (detailTable === undefined || detailTable === table) syncCart();
    };
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === storageKey) syncCart();
    };

    window.addEventListener(CART_UPDATED_EVENT, onCustom);
    window.addEventListener("focus", syncCart);
    window.addEventListener("pageshow", syncCart);
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener(CART_UPDATED_EVENT, onCustom);
      window.removeEventListener("focus", syncCart);
      window.removeEventListener("pageshow", syncCart);
      window.removeEventListener("storage", onStorage);
    };
  }, [table, storageKey]);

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

  function commitCart(next: CartLine[]) {
    setCart(next);
    if (cartLoaded) writeCart(table, next);
    triggerCartBump();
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
      options
        .map((o) => `${o.group}:${[...o.labels].sort().join("+")}`)
        .join("|"),
      cleanNote,
    ].join("#");
    const unitPrice = priceFor(item, sel);

    if (prev.some((l) => l.key === key)) {
      return prev.map((l) =>
        l.key === key ? { ...l, qty: l.qty + amount } : l
      );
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

  function addToCart(
    item: FoodItem,
    sel: Selections,
    amount: number,
    text: string
  ) {
    commitCart(appendLineToCart(cart, item, sel, amount, text));
    setFlash(`${amount}x ${item.name} added to your order`);
  }

  function addSplitUnitsToCart(
    item: FoodItem,
    units: Selections[],
    text: string
  ) {
    let next = cart;
    units.forEach((sel) => {
      next = appendLineToCart(next, item, sel, 1, text);
    });
    commitCart(next);
    setFlash(`${units.length} ${item.name} added separately by size`);
  }

  function changeQty(key: string, next: number) {
    const updated =
      next <= 0
        ? cart.filter((l) => l.key !== key)
        : cart.map((l) => (l.key === key ? { ...l, qty: next } : l));
    commitCart(updated);
  }

  function buildInitialSelections(item: FoodItem): Selections {
    const initial: Selections = {};
    (item.optionGroups || []).forEach((g, gi) => {
      const ordered = isSizeGroup(g)
        ? sortSizeValues(g.values || [])
        : isSpiceGroup(g)
          ? sortSpiceValues(g.values || [])
          : g.values || [];
      if (
        !g.multiSelect &&
        ordered.length > 0 &&
        (g.required || isSizeGroup(g) || isSpiceGroup(g))
      ) {
        initial[gi] = [ordered[0].label];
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
            if (!g.multiSelect && isSizeGroup(g)) {
              const sortedSizes = sortSizeValues(g.values || []);
              if (sortedSizes.length > 1) {
                copy[gi] = [sortedSizes[i % sortedSizes.length].label];
              }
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
    if (
      current.includes(label) &&
      !g.required &&
      !isSizeGroup(g) &&
      !isSpiceGroup(g)
    ) {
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
  const sizeGroupIdx = activeGroups.findIndex(
    (g) => !g.multiSelect && isSizeGroup(g)
  );
  const spiceGroupIdx = activeGroups.findIndex((g) => isSpiceGroup(g));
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

  const checkoutBase =
    typeof routes.checkout === "function"
      ? routes.checkout(table)
      : routes.checkout || "/checkout";
  const checkoutHref =
    table > 0
      ? `${checkoutBase}${checkoutBase.includes("?") ? "&" : "?"}table=${table}`
      : checkoutBase;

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
              <p className="text-[11px] font-bold">Order from your table</p>
            </div>
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            {table > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/85 bg-white/80 px-3 py-1 text-xs font-bold text-slate-800">
                🪑 Table {table}
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center rounded-full border border-white/85 bg-white/80 px-3 py-1 text-xs font-bold">
                No table
              </span>
            )}

            {table > 0 && (
              <div className="hidden md:flex [&_a]:hidden">
                <TableBookingBanner
                  tableNumber={table}
                  pollMs={8000}
                  variant="inline"
                />
              </div>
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
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-1.5 py-0.5 text-[11px] font-bold hover:bg-slate-200/70"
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

      {/* Live Order Tracker strip after returning to Menu */}
      <LiveOrderTrackerBanner
        table={table}
        statusData={tableStatus}
        orderDetail={activeOrderDetail}
      />

      {table === 0 && (
        <div className="fi-toast fi-toast-error">
          <span>
            No table found. Please scan the QR code on your table to order.
          </span>
        </div>
      )}

      {error && (
        <div className="fi-toast fi-toast-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      {/* Category-wise sections */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((n) => (
            <div
              key={n}
              className="fi-skeleton rounded-[24px]"
              style={{ minHeight: 132 }}
            />
          ))}
        </div>
      ) : sections.length === 0 ? (
        <section className="dash-shell cm-pop-in rounded-[24px] p-7 text-center">
          <p className="text-3xl">🍕</p>
          <p className="mt-2 font-bold text-slate-900">
            {items.length === 0
              ? "The menu is empty right now"
              : "Nothing matches your search"}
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
                      <p className="text-[12px] font-bold">
                        {(() => {
                          const offer = getEffectivePrice(activeItem);
                          return offer.hasOffer ? (
                            <>
                              Offer {formatBDT(offer.price)}{" "}
                              <span className="line-through">
                                {formatBDT(offer.base)}
                              </span>
                            </>
                          ) : (
                            <>Base {formatBDT(offer.base)}</>
                          );
                        })()}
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
                  {isMultiUnit && (
                    <div className="space-y-2 rounded-[20px] border border-white/85 bg-white/75 p-3.5 backdrop-blur-md">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-extrabold text-slate-800">
                            Pick size for each {activeItem.name}
                          </span>
                          <p className="text-[10px] font-bold">
                            Tap #1, #2, #3 below to set different sizes
                          </p>
                        </div>
                        {sizeGroupIdx >= 0 && (
                          <button
                            type="button"
                            onClick={applySameSizeToAll}
                            className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 text-[10px] font-bold text-[#c2410c] hover:bg-orange-100"
                          >
                            Make all same
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {unitSelections.map((sel, idx) => {
                          const sizeLabel =
                            sizeGroupIdx >= 0
                              ? sel[sizeGroupIdx]?.[0] || "Standard"
                              : `Item ${idx + 1}`;
                          const spiceLabel =
                            spiceGroupIdx >= 0 ? sel[spiceGroupIdx]?.[0] : "";
                          const isCurrent = idx === activeUnitIdx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setActiveUnitIdx(idx)}
                              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
                                isCurrent
                                  ? "dash-chip-active"
                                  : "border border-white/85 bg-white/80 text-slate-700 hover:bg-white"
                              }`}
                            >
                              #{idx + 1} · {sizeLabel}
                              {spiceLabel ? ` · 🌶️${spiceLabel}` : ""} ·{" "}
                              {formatBDT(unitPrices[idx] || 0)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {activeGroups.map((g, gi) => {
                    const selected = currentSel[gi] || [];

                    if (isSpiceGroup(g)) {
                      return (
                        <SpiceLevelBar
                          key={g.id ?? gi}
                          values={g.values || []}
                          selectedLabel={selected[0] || ""}
                          onSelect={(label) => pick(gi, g, label)}
                        />
                      );
                    }

                    const valuesToRender = isSizeGroup(g)
                      ? sortSizeValues(g.values || [])
                      : g.values || [];

                    return (
                      <div
                        key={g.id ?? gi}
                        className="space-y-2 rounded-[20px] border border-white/85 bg-white/75 p-3.5 backdrop-blur-md"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-slate-800">
                            {g.name}
                            {isMultiUnit ? ` (for #${activeUnitIdx + 1})` : ""}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold">
                            {g.required
                              ? "Required"
                              : g.multiSelect
                                ? "Pick any"
                                : "One only"}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {valuesToRender.map((v, vi) => {
                            const active = selected.includes(v.label);
                            const extra = Number(v.extraPrice) || 0;
                            return (
                              <button
                                key={v.id ?? `${v.label}-${vi}`}
                                type="button"
                                aria-pressed={active}
                                onClick={() => pick(gi, g, v.label)}
                                className={`flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                                  active
                                    ? "dash-chip-active"
                                    : "border border-white/85 bg-white/85 text-slate-700 hover:bg-white"
                                }`}
                              >
                                <span>
                                  {active ? "✓ " : ""}
                                  {v.label}
                                </span>
                                {extra > 0 && (
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                      active
                                        ? "bg-white/20 text-white"
                                        : "bg-orange-100 text-[#c2410c]"
                                    }`}
                                  >
                                    +{formatBDT(extra)}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  <div className="rounded-[20px] border border-white/85 bg-white/75 p-3.5 backdrop-blur-md">
                    <label
                      htmlFor="cm-note"
                      className="block text-xs font-extrabold text-slate-800"
                    >
                      Note for the kitchen (optional)
                    </label>
                    <input
                      id="cm-note"
                      className="mt-1.5 w-full rounded-xl border border-slate-200/80 bg-white/90 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-orange-300 focus:outline-none"
                      placeholder="e.g. no onion, less spicy"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>

                  {missing.length > 0 && (
                    <p className="rounded-xl bg-rose-50/90 px-3 py-2 text-xs font-bold text-rose-700">
                      Please select: {missing.join(", ")}
                    </p>
                  )}
                </div>

                <div className="relative z-10 border-t border-white/75 bg-white/75 px-4 py-3 backdrop-blur-md">
                  {isMultiUnit && unitPrices.length > 1 && (
                    <p className="mb-2.5 text-center text-xs font-bold tabular-nums">
                      {unitPrices.map((p) => formatBDT(p)).join(" + ")} ={" "}
                      <span className="font-black text-slate-900">
                        {formatBDT(totalModalPrice)}
                      </span>
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-3">
                    <Stepper value={qty} onChange={handleModalQtyChange} />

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
                      className="flex-1 rounded-2xl bg-[#ea580c] px-4 py-3 text-xs font-extrabold text-white shadow-[0_8px_18px_-6px_rgba(234,88,12,0.8)] transition hover:bg-orange-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isMultiUnit
                        ? `Add ${qty} items · ${formatBDT(totalModalPrice)}`
                        : `Add · ${formatBDT(totalModalPrice)}`}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Order / Cart Modal (True Liquid Glass) */}
      {cartOpen &&
        createPortal(
          <div className="fi-root">
            <div
              className="fi-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/25 p-4 backdrop-blur-md"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setCartOpen(false);
              }}
            >
              <div
                className="cm-pop-in relative flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-[30px] border border-white/65 text-slate-900 backdrop-blur-2xl"
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.34)",
                  backgroundImage:
                    "radial-gradient(circle at 18% 0%, rgba(255, 255, 255, 0.72), transparent 55%), linear-gradient(155deg, rgba(255, 247, 237, 0.38) 0%, rgba(255, 255, 255, 0.22) 55%, rgba(224, 242, 254, 0.34) 100%)",
                  boxShadow:
                    "0 30px 90px -22px rgba(15, 23, 42, 0.35), inset 0 1.5px 0 rgba(255, 255, 255, 0.92), inset 0 -1px 0 rgba(255, 255, 255, 0.35)",
                }}
                role="dialog"
                aria-modal="true"
                aria-label="Your order"
              >
                {/* Header */}
                <div
                  className="relative z-10 flex items-center justify-between border-b border-white/50 px-5 py-3.5 backdrop-blur-md"
                  style={{ backgroundColor: "rgba(255, 255, 255, 0.26)" }}
                >
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900">
                      Your order {table > 0 ? `· Table ${table}` : ""}
                    </h2>
                    <p className="text-[11px] font-semibold text-slate-600">
                      {cartCount} item{cartCount === 1 ? "" : "s"}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/75 text-xs font-bold text-slate-700 transition hover:bg-white/75"
                    style={{
                      backgroundColor: "rgba(255, 255, 255, 0.45)",
                      boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.9)",
                    }}
                    onClick={() => setCartOpen(false)}
                    aria-label="Close"
                  >
                    ✕
                  </button>
                </div>

                {/* Items */}
                <div className="relative z-10 flex-1 space-y-2.5 overflow-y-auto p-4">
                  {cart.length === 0 ? (
                    <p className="py-8 text-center text-xs font-semibold text-slate-600">
                      No items in your order yet.
                    </p>
                  ) : (
                    cart.map((line) => (
                      <div
                        key={line.key}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-white/70 p-3.5 backdrop-blur-xl"
                        style={{
                          backgroundColor: "rgba(235, 219, 219, 0.69)",
                          backgroundImage:
                            "linear-gradient(145deg, rgba(243, 238, 238, 0.9) 0%, rgba(233, 215, 215, 0.9) 100%)",
                          boxShadow:
                            "0 12px 28px -14px rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.9)",
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-extrabold text-slate-900">
                            {line.name}
                          </p>
                          {line.options.length > 0 && (
                            <p className="mt-1 text-[11px] font-medium leading-relaxed text-slate-600">
                              {line.options
                                .map((o) => `${o.group}: ${o.labels.join(", ")}`)
                                .join(" · ")}
                            </p>
                          )}
                          {line.note && (
                            <p className="mt-1 text-[11px] italic font-medium text-slate-600">
                              Note: {line.note}
                            </p>
                          )}
                          <p className="mt-1.5 text-xs font-extrabold text-[#c2410c] tabular-nums">
                            {formatBDT(line.qty * line.unitPrice)}
                          </p>
                        </div>
                        <div className="shrink-0">
                          <Stepper
                            value={line.qty}
                            onChange={(next) => changeQty(line.key, next)}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Footer */}
                <div
                  className="relative z-10 flex items-center justify-between gap-3 border-t border-white/50 px-5 py-3.5 backdrop-blur-md"
                  style={{ backgroundColor: "rgba(255, 255, 255, 0.26)" }}
                >
                  <div>
                    <p className="text-[11px] font-semibold text-slate-600">Total</p>
                    <p className="text-base font-black text-slate-900 tabular-nums">
                      {formatBDT(cartTotal)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {cart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => clearCartForTable()}
                        className="rounded-xl border border-white/75 px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-white/75"
                        style={{
                          backgroundColor: "rgba(255, 255, 255, 0.45)",
                          boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.9)",
                        }}
                      >
                        Clear
                      </button>
                    )}
                    <Link
                      href={checkoutHref}
                      onClick={() => setCartOpen(false)}
                      className={`rounded-xl bg-[#ea580c] px-4 py-2 text-xs font-extrabold text-white shadow-[0_10px_22px_-8px_rgba(234,88,12,0.85),inset_0_1px_0_rgba(255,255,255,0.35)] transition hover:bg-orange-700 ${
                        cart.length === 0 ? "pointer-events-none opacity-50" : ""
                      }`}
                    >
                      Proceed to order
                    </Link>
                  </div>
                </div>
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
    <Suspense fallback={<div className="p-6 text-sm">Loading menu...</div>}>
      <MenuContent />
    </Suspense>
  );
}

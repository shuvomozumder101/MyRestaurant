"use client";

import { useState, type MouseEvent } from "react";
import Link from "next/link";

interface TiltState {
  rotateX: number;
  rotateY: number;
  mx: number;
  my: number;
}

const DEFAULT_TILT: TiltState = {
  rotateX: 0,
  rotateY: 0,
  mx: 50,
  my: 50,
};

export default function Home() {
  const [tilts, setTilts] = useState<Record<string, TiltState>>({});

  const portals = [
    {
      title: "Customer Menu",
      desc: "Browse dishes, customize size/spice, apply coupons & order by table.",
      href: "/customer/menu?table=1",
      icon: "🍽️",
      badge: "Guest QR View",
      meta: "Table 01 Ready",
      accent: "from-orange-500 to-amber-400",
      topBar: "from-orange-500 via-amber-400 to-orange-300",
      glow: "rgba(249, 115, 22, 0.28)",
      ctaClass: "text-orange-600",
      points: ["QR Table Sync", "Live mm:ss Timer"],
      floatDelay: "0s",
    },
    {
      title: "Kitchen Display",
      desc: "Live incoming table tickets, 20–30 min prep timer & order status.",
      href: "/admin/kitchen",
      icon: "👨‍🍳",
      badge: "Kitchen Staff",
      meta: "Live Tickets",
      accent: "from-emerald-500 to-teal-400",
      topBar: "from-emerald-500 via-teal-400 to-emerald-300",
      glow: "rgba(16, 185, 129, 0.28)",
      ctaClass: "text-emerald-700",
      points: ["Instant Alerts", "Prep Queue"],
      floatDelay: "0.45s",
    },
    {
      title: "Admin Workspace",
      desc: "Manage categories, food items, tables & QR codes, coupons & billing.",
      href: "/admin/dashboard",
      icon: "📊",
      badge: "Management",
      meta: "Full Control",
      accent: "from-indigo-500 to-sky-400",
      topBar: "from-indigo-500 via-sky-400 to-indigo-300",
      glow: "rgba(79, 70, 229, 0.25)",
      ctaClass: "text-indigo-700",
      points: ["Menu & Uploads", "BDT Analytics"],
      floatDelay: "0.9s",
    },
  ];

  function handleMouseMove(key: string, e: MouseEvent<HTMLAnchorElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;

    setTilts((prev) => ({
      ...prev,
      [key]: {
        rotateX: (0.5 - y) * 16,
        rotateY: (x - 0.5) * 18,
        mx: x * 100,
        my: y * 100,
      },
    }));
  }

  function handleMouseLeave(key: string) {
    setTilts((prev) => ({
      ...prev,
      [key]: DEFAULT_TILT,
    }));
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-5 py-12 text-slate-900">
      <style>{`
        @keyframes mrBgShift {
          0% { transform: translate3d(0%, 0%, 0) scale(1.06) rotate(0deg); }
          50% { transform: translate3d(-3%, -2%, 0) scale(1.12) rotate(1.5deg); }
          100% { transform: translate3d(0%, 0%, 0) scale(1.06) rotate(0deg); }
        }
        @keyframes mrOrbOne {
          0%, 100% { transform: translate3d(0px, 0px, 0) scale(1); }
          50% { transform: translate3d(130px, 85px, 0) scale(1.2); }
        }
        @keyframes mrOrbTwo {
          0%, 100% { transform: translate3d(0px, 0px, 0) scale(1); }
          50% { transform: translate3d(-140px, -100px, 0) scale(1.18); }
        }
        @keyframes mrFloorMove {
          0% { background-position: 0px 0px; }
          100% { background-position: 0px 64px; }
        }
        @keyframes mrCubeFloatA {
          0%, 100% { transform: translate3d(0, 0, 0) rotateX(18deg) rotateY(-20deg) rotateZ(8deg); }
          50% { transform: translate3d(0, -18px, 0) rotateX(28deg) rotateY(-6deg) rotateZ(18deg); }
        }
        @keyframes mrCubeFloatB {
          0%, 100% { transform: translate3d(0, 0, 0) rotateX(-16deg) rotateY(22deg) rotateZ(-10deg); }
          50% { transform: translate3d(0, 16px, 0) rotateX(-6deg) rotateY(36deg) rotateZ(-2deg); }
        }
        @keyframes mrIconBob {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-5px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .mr-anim { animation: none !important; }
        }
      `}</style>

      {/* Layer 1: Animated aurora backdrop */}
      <div
        aria-hidden="true"
        className="mr-anim pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            "linear-gradient(125deg, #fef3c7 0%, #ffedd5 30%, #fce7f3 58%, #e0f2fe 86%, #fef9c3 100%)",
          animation: "mrBgShift 15s ease-in-out infinite",
        }}
      />

      {/* Layer 2: Soft glowing orbs */}
      <div
        aria-hidden="true"
        className="mr-anim pointer-events-none fixed -left-24 -top-24 z-0 h-[28rem] w-[28rem] rounded-full opacity-75 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(249,115,22,0.5) 0%, rgba(251,191,36,0.16) 60%, transparent 76%)",
          animation: "mrOrbOne 12s ease-in-out infinite",
        }}
      />
      <div
        aria-hidden="true"
        className="mr-anim pointer-events-none fixed -bottom-28 -right-24 z-0 h-[30rem] w-[30rem] rounded-full opacity-75 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(14,165,233,0.46) 0%, rgba(167,243,208,0.2) 60%, transparent 76%)",
          animation: "mrOrbTwo 14s ease-in-out infinite",
        }}
      />

      {/* Layer 3: 3D Perspective floor grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-0 h-[55vh] overflow-hidden opacity-45"
        style={{
          perspective: "650px",
          maskImage: "linear-gradient(to top, black 25%, transparent 95%)",
          WebkitMaskImage: "linear-gradient(to top, black 25%, transparent 95%)",
        }}
      >
        <div
          className="mr-anim h-[200%] w-full origin-bottom"
          style={{
            transform: "rotateX(68deg) translateY(-10%)",
            backgroundImage:
              "linear-gradient(to right, rgba(15,23,42,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,23,42,0.14) 1px, transparent 1px)",
            backgroundSize: "64px 64px",
            animation: "mrFloorMove 4.5s linear infinite",
          }}
        />
      </div>

      {/* Layer 4: Subtle floating 3D glass tiles */}
      <div
        aria-hidden="true"
        className="mr-anim pointer-events-none fixed left-[7%] top-[18%] z-0 hidden h-20 w-20 rounded-3xl border border-white/80 bg-white/35 shadow-xl backdrop-blur-md lg:block"
        style={{ animation: "mrCubeFloatA 7s ease-in-out infinite" }}
      />
      <div
        aria-hidden="true"
        className="mr-anim pointer-events-none fixed right-[8%] top-[22%] z-0 hidden h-16 w-16 rounded-2xl border border-white/80 bg-white/35 shadow-xl backdrop-blur-md lg:block"
        style={{ animation: "mrCubeFloatB 8.5s ease-in-out infinite" }}
      />
      <div
        aria-hidden="true"
        className="mr-anim pointer-events-none fixed bottom-[16%] left-[12%] z-0 hidden h-14 w-14 rounded-2xl border border-white/75 bg-orange-200/35 shadow-lg backdrop-blur-md lg:block"
        style={{ animation: "mrCubeFloatB 9s ease-in-out infinite" }}
      />
      <div
        aria-hidden="true"
        className="mr-anim pointer-events-none fixed bottom-[14%] right-[11%] z-0 hidden h-20 w-20 rounded-full border border-white/80 bg-sky-200/35 shadow-lg backdrop-blur-md lg:block"
        style={{ animation: "mrCubeFloatA 8s ease-in-out infinite" }}
      />

      {/* Open Content (No big outer box) */}
      <main className="relative z-10 w-full max-w-6xl space-y-10">
        {/* Hero */}
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/80 bg-white/75 px-4 py-1.5 text-xs font-extrabold uppercase tracking-widest text-orange-600 shadow-sm backdrop-blur-md">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            MyRestaurant Platform
          </div>

          <h1 className="mt-5 bg-gradient-to-br from-slate-900 via-slate-800 to-orange-950 bg-clip-text text-4xl font-black tracking-tight text-transparent sm:text-6xl">
            Smart QR Dining &amp; Kitchen Hub
          </h1>

          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
            Jump directly into the customer table ordering menu, live kitchen
            display, or full admin workspace with real-time sync.
          </p>
        </div>

        {/* 3D Portal Cards */}
        <div
          className="grid grid-cols-1 gap-6 md:grid-cols-3"
          style={{ perspective: "1300px" }}
        >
          {portals.map((portal) => {
            const tilt = tilts[portal.title] ?? DEFAULT_TILT;
            const isHovered = tilt.rotateX !== 0 || tilt.rotateY !== 0;

            return (
              <Link
                key={portal.title}
                href={portal.href}
                onMouseMove={(e) => handleMouseMove(portal.title, e)}
                onMouseLeave={() => handleMouseLeave(portal.title)}
                style={{
                  transform: `rotateX(${tilt.rotateX.toFixed(2)}deg) rotateY(${tilt.rotateY.toFixed(2)}deg) translateY(${isHovered ? "-8px" : "0px"})`,
                  transformStyle: "preserve-3d",
                  boxShadow: isHovered
                    ? `0 34px 68px -24px ${portal.glow}, 0 14px 28px -16px rgba(15,23,42,0.22)`
                    : "0 20px 46px -24px rgba(15,23,42,0.18)",
                }}
                className="group relative flex flex-col justify-between overflow-hidden rounded-3xl border border-white/85 bg-white/75 p-6 backdrop-blur-xl transition-[box-shadow,background-color] duration-200 hover:bg-white/92"
              >
                {/* Top colored accent bar */}
                <div
                  className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r ${portal.topBar}`}
                />

                {/* Cursor spotlight */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                  style={{
                    background: `radial-gradient(320px circle at ${tilt.mx}% ${tilt.my}%, ${portal.glow}, transparent 65%)`,
                  }}
                />

                <div
                  className="relative z-10"
                  style={{ transform: "translateZ(28px)" }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      style={{
                        animation: `mrIconBob 4.2s ease-in-out ${portal.floatDelay} infinite`,
                      }}
                      className={`mr-anim grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br ${portal.accent} text-3xl shadow-lg ring-4 ring-white/80 transition-transform duration-300 group-hover:scale-110`}
                    >
                      {portal.icon}
                    </span>

                    <span className="rounded-full border border-slate-900/10 bg-white/85 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                      {portal.badge}
                    </span>
                  </div>

                  <h2 className="mt-6 text-xl font-black tracking-tight text-slate-900">
                    {portal.title}
                  </h2>

                  <p className="mt-2 text-xs leading-relaxed text-slate-600 sm:text-sm">
                    {portal.desc}
                  </p>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {portal.points.map((pt) => (
                      <span
                        key={pt}
                        className="rounded-lg border border-slate-900/8 bg-white/70 px-2.5 py-1 text-[11px] font-bold text-slate-600"
                      >
                        {pt}
                      </span>
                    ))}
                  </div>
                </div>

                <div
                  className="relative z-10 mt-7 flex items-center justify-between border-t border-slate-900/10 pt-4"
                  style={{ transform: "translateZ(20px)" }}
                >
                  <span className="text-[11px] font-semibold text-slate-500">
                    {portal.meta}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-sm font-extrabold ${portal.ctaClass} transition-transform duration-200 group-hover:translate-x-1`}
                  >
                    Open workspace <span>→</span>
                  </span>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Bottom quick strip */}
        <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-bold text-slate-600">
          <span className="rounded-full border border-white/80 bg-white/65 px-4 py-1.5 backdrop-blur-md">
            QR Table Ordering
          </span>
          <span className="rounded-full border border-white/80 bg-white/65 px-4 py-1.5 backdrop-blur-md">
            Real-Time Prep Countdown
          </span>
          <span className="rounded-full border border-white/80 bg-white/65 px-4 py-1.5 backdrop-blur-md">
            BDT Billing &amp; Coupons
          </span>
        </div>
      </main>
    </div>
  );
}

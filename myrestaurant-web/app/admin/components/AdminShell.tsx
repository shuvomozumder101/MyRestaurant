"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getMe, type Me } from "@/lib/api";
import { clearToken, getToken } from "@/lib/auth";

type NavItem = {
  label: string;
  shortLabel: string;
  icon: string;
  href: string;
};

const NAV: NavItem[] = [
  { label: "Dashboard", shortLabel: "Home", icon: "🏠", href: "/admin/dashboard" },
  { label: "Categories", shortLabel: "Category", icon: "🗂️", href: "/admin/categories" },
  { label: "Food items", shortLabel: "Menu", icon: "🍕", href: "/admin/items" },
  { label: "Tables & QR", shortLabel: "Tables", icon: "🔳", href: "/admin/tables" },
  { label: "Orders", shortLabel: "Orders", icon: "🧾", href: "/admin/orders" },
  { label: "Kitchen", shortLabel: "Kitchen", icon: "👨‍🍳", href: "/admin/kitchen" },
  { label: "Coupons", shortLabel: "Coupons", icon: "🏷️", href: "/admin/coupons" },
  { label: "Settings", shortLabel: "Settings", icon: "⚙️", href: "/admin/settings" },
];

function SidebarNav({
  pathname,
  onNavigate,
  onLogout,
  compactOnTablet = false,
}: {
  pathname: string;
  onNavigate?: () => void;
  onLogout: () => void;
  compactOnTablet?: boolean;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col justify-between">
      <div className="flex min-h-0 flex-1 flex-col">
        <div
          className={`mb-4 flex shrink-0 items-center border-b border-white/60 pb-4 ${
            compactOnTablet
              ? "justify-center lg:justify-start"
              : "justify-between"
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-400 text-xl text-white shadow-md shadow-orange-500/25">
              🍽️
            </div>
            <div
              className={
                compactOnTablet ? "hidden min-w-0 lg:block" : "min-w-0"
              }
            >
              <p className="truncate text-sm font-extrabold leading-tight text-slate-900">
                MyRestaurant
              </p>
              <p className="truncate text-[11px] font-medium text-slate-500">
                Admin workspace
              </p>
            </div>
          </div>

          {!compactOnTablet && onNavigate && (
            <button
              type="button"
              onClick={onNavigate}
              aria-label="Close left menu"
              className="rounded-xl border border-white/80 bg-white/75 px-2.5 py-1 text-xs font-bold text-slate-700"
            >
              ✕
            </button>
          )}
        </div>

        <nav
          className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-0.5"
          aria-label="Admin sections"
        >
          {NAV.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                title={item.label}
                aria-current={active ? "page" : undefined}
                className={`lg-nav shrink-0 ${
                  compactOnTablet
                    ? "justify-center lg:justify-start"
                    : "justify-start"
                } ${active ? "lg-nav-active" : ""}`}
              >
                <span className="shrink-0 text-base leading-none">
                  {item.icon}
                </span>
                <span
                  className={`${
                    compactOnTablet ? "hidden lg:inline" : "inline"
                  } truncate text-sm font-semibold`}
                >
                  {item.label}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>

      <button
        type="button"
        onClick={onLogout}
        className={`lg-btn lg-btn-ghost mt-3 w-full shrink-0 rounded-2xl px-3 py-2 text-sm font-semibold transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 ${
          compactOnTablet ? "justify-center lg:justify-start" : "justify-start"
        }`}
        title="Log out"
      >
        <span className="shrink-0">🚪</span>
        <span className={compactOnTablet ? "hidden lg:inline" : "inline"}>
          Log out
        </span>
      </button>
    </div>
  );
}

export default function AdminShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      router.replace("/admin/login");
      return;
    }

    getMe(token)
      .then(setMe)
      .catch(() => {
        clearToken();
        router.replace("/admin/login");
      });
  }, [router]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  function handleLogout() {
    clearToken();
    router.replace("/admin/login");
  }

  if (!me) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4">
        <div className="lg-card flex items-center gap-3 px-7 py-5">
          <span className="text-xl">🍽️</span>
          <p className="text-sm font-medium text-slate-600">
            Loading workspace...
          </p>
        </div>
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh w-full items-start">
      {/* Full-Height Left Side Menu (Fixed Top-to-Bottom on Tablet/Desktop) */}
      <aside className="hidden w-20 shrink-0 md:block lg:w-64">
        <div className="lg-left-rail fixed inset-y-0 left-0 z-30 flex w-20 flex-col p-3 lg:w-64 lg:p-5">
          <SidebarNav
            pathname={pathname}
            onLogout={handleLogout}
            compactOnTablet
          />
        </div>
      </aside>

      {/* Mobile Full-Height Left Slide-Out Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Left navigation menu"
        >
          <button
            type="button"
            aria-label="Close navigation backdrop"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
          />
          <aside className="lg-left-rail relative z-10 flex h-dvh w-72 max-w-[82vw] flex-col p-4 shadow-2xl">
            <SidebarNav
              pathname={pathname}
              onNavigate={() => setDrawerOpen(false)}
              onLogout={handleLogout}
            />
          </aside>
        </div>
      )}

      {/* Main Page Content */}
      <main className="min-w-0 flex-1 px-3 pb-24 pt-4 sm:px-5 md:px-6 md:py-5 lg:px-8 lg:py-6">
        <div className="mx-auto max-w-6xl space-y-5 md:space-y-6">
          <header className="lg-card flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open left menu"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-slate-200/80 bg-white/80 text-lg font-bold text-slate-800 shadow-xs transition hover:bg-white md:hidden"
              >
                ☰
              </button>

              <div className="min-w-0 flex-1">
                <h1 className="truncate text-lg font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                  {title}
                </h1>
                <p className="truncate text-xs font-medium text-slate-500 sm:text-sm">
                  {subtitle || `Welcome back, ${me.name}`}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <div className="hidden items-center gap-3 rounded-2xl border border-white/75 bg-white/65 px-3.5 py-2 sm:flex">
                <div className="max-w-[180px] text-right leading-tight lg:max-w-[220px]">
                  <p className="truncate text-sm font-bold text-slate-800">
                    {me.email}
                  </p>
                  <span className="lg-pill lg-pill-amber mt-0.5">{me.role}</span>
                </div>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-400 text-sm font-black text-white shadow-sm">
                  {(me.name || me.email || "A").charAt(0).toUpperCase()}
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="lg-btn lg-btn-ghost h-9 px-3 text-xs font-bold md:hidden"
              >
                Log out
              </button>
            </div>
          </header>

          <div className="min-w-0">{children}</div>
        </div>
      </main>

      {/* Mobile Floating Glass Dock */}
      <nav className="lg-bottom-nav md:hidden" aria-label="Mobile navigation">
        {NAV.map((item) => {
          const active =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`lg-bottom-item min-w-0 ${
                active ? "lg-bottom-item-active" : ""
              }`}
            >
              <span className="text-base leading-none">{item.icon}</span>
              <span className="w-full truncate text-[10px] font-semibold leading-tight">
                {item.shortLabel}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

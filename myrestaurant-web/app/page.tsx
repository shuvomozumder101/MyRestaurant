import Link from "next/link";

export default function Home() {
  const portals = [
    {
      title: "Customer Menu",
      desc: "Browse dishes, customize size/spice, apply coupons & order by table.",
      href: "/customer/menu?table=1",
      icon: "🍽️",
      badge: "Guest QR View",
      accent: "from-orange-500 to-amber-400",
    },
    {
      title: "Kitchen Display",
      desc: "Live incoming table tickets, 20–30 min prep timer & order status.",
      href: "/admin/kitchen",
      icon: "👨‍🍳",
      badge: "Kitchen Staff",
      accent: "from-emerald-500 to-teal-400",
    },
    {
      title: "Admin Workspace",
      desc: "Manage categories, food items, tables & QR codes, coupons & billing.",
      href: "/admin/dashboard",
      icon: "📊",
      badge: "Management",
      accent: "from-indigo-500 to-sky-400",
    },
  ];

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-amber-50 via-orange-50/60 to-sky-100 p-6 text-slate-900">
      <div className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-orange-300/35 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-sky-300/35 blur-3xl" />

      <main className="relative w-full max-w-4xl space-y-8">
        <div className="text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-orange-300/60 bg-white/70 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-orange-600 shadow-sm backdrop-blur-md">
            ✦ MyRestaurant Platform
          </span>
          <h1 className="mt-4 text-4xl font-black tracking-tight text-slate-900 sm:text-5xl">
            Smart QR Dining &amp; Kitchen Hub
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-slate-600 sm:text-base">
            Jump directly into the customer table ordering menu, live kitchen display, or full admin workspace.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          {portals.map((portal) => (
            <Link
              key={portal.title}
              href={portal.href}
              className="group flex flex-col justify-between rounded-3xl border border-white/70 bg-white/75 p-6 shadow-[0_20px_45px_-20px_rgba(15,23,42,0.18)] backdrop-blur-xl transition duration-300 hover:-translate-y-1.5 hover:bg-white/95 hover:shadow-[0_28px_55px_-20px_rgba(15,23,42,0.24)]"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span
                    className={`grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br ${portal.accent} text-2xl shadow-md`}
                  >
                    {portal.icon}
                  </span>
                  <span className="rounded-full bg-slate-900/5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    {portal.badge}
                  </span>
                </div>
                <h2 className="mt-5 text-xl font-extrabold text-slate-900">
                  {portal.title}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  {portal.desc}
                </p>
              </div>

              <div className="mt-6 flex items-center gap-1.5 text-sm font-bold text-orange-600 transition group-hover:translate-x-1">
                Open workspace <span>→</span>
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}

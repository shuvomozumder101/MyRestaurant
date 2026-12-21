"use client";

export type SpiceOption = {
  id: number;
  label: string;
  extraPrice?: number;
};

function getSpiceColor(index: number, total: number) {
  const level = total > 1 ? (index / (total - 1)) * 100 : 0;
  return `hsl(${Math.round(130 - level * 1.15)}, 78%, 45%)`;
}

export function SpiceLevelBar({
  options,
  selectedId,
  onSelect,
}: {
  options: SpiceOption[];
  selectedId: number | null;
  onSelect: (option: SpiceOption) => void;
}) {
  if (!options.length) return null;

  const activeIdx = options.findIndex((o) => o.id === selectedId);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between text-xs font-semibold">
        <span>🌶️ Spice level</span>
        <span className="text-slate-600">
          {activeIdx >= 0 ? options[activeIdx].label : "Select spice %"}
        </span>
      </div>

      <div className="relative flex items-center justify-between px-1 py-1">
        <div
          className="pointer-events-none absolute left-3 right-3 top-1/2 h-2 -translate-y-1/2 rounded-full opacity-85"
          style={{
            background:
              "linear-gradient(90deg, #22c55e 0%, #eab308 50%, #ef4444 100%)",
          }}
        />
        {options.map((opt, idx) => {
          const isSelected = opt.id === selectedId;
          const color = getSpiceColor(idx, options.length);
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSelect(opt)}
              aria-pressed={isSelected}
              className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-[10px] font-black transition-all ${
                isSelected
                  ? "scale-125 border-white text-white shadow-lg ring-2 ring-slate-900/20"
                  : "border-white bg-white/95 text-slate-700 shadow-sm hover:scale-105"
              }`}
              style={isSelected ? { background: color } : undefined}
            >
              {opt.label.replace("%", "")}
            </button>
          );
        })}
      </div>

      <div className="flex justify-between px-0.5 text-[10px] font-semibold text-slate-500">
        {options.map((opt) => (
          <span
            key={opt.id}
            className={opt.id === selectedId ? "font-bold text-slate-900" : ""}
          >
            {opt.label}
          </span>
        ))}
      </div>
    </div>
  );
}

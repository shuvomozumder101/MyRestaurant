"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import AdminShell from "@/app/admin/components/AdminShell";
import {
  deleteFoodItem,
  formatBDT,
  getCategories,
  getFoodItems,
  saveFoodItem,
  type Category,
  type FoodItem,
  type OptionGroup,
} from "@/lib/api";
import { getToken } from "@/lib/auth";

type DraftOptionValue = { label: string; extraPrice: string };
type DraftOptionGroup = {
  name: string;
  required: boolean;
  multiSelect: boolean;
  values: DraftOptionValue[];
};
type StatusFilter = "all" | "available" | "soldout";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "https://localhost:7096"
).replace(/\/+$/, "");
const MAX_IMAGE_MB = 5;

const FOOD_PRESETS: { label: string; group: DraftOptionGroup }[] = [
  {
    label: "Size & price",
    group: {
      name: "Size",
      required: true,
      multiSelect: false,
      values: [
        { label: "Small", extraPrice: "0" },
        { label: "Medium", extraPrice: "0" },
        { label: "Large", extraPrice: "0" },
        { label: "Extra Large", extraPrice: "0" },
      ],
    },
  },
  {
    label: "Spice level",
    group: {
      name: "Spice level",
      required: false,
      multiSelect: false,
      values: [
        { label: "Mild", extraPrice: "0" },
        { label: "Medium", extraPrice: "0" },
        { label: "Hot", extraPrice: "0" },
        { label: "Extra Hot", extraPrice: "0" },
      ],
    },
  },
  {
    label: "Add-ons",
    group: {
      name: "Add-ons",
      required: false,
      multiSelect: true,
      values: [
        { label: "Extra cheese", extraPrice: "0" },
        { label: "Extra sauce", extraPrice: "0" },
        { label: "Mushrooms", extraPrice: "0" },
      ],
    },
  },
];

const JUICE_PRESETS: { label: string; group: DraftOptionGroup }[] = [
  {
    label: "Cup size & price",
    group: {
      name: "Cup size",
      required: true,
      multiSelect: false,
      values: [
        { label: "Small", extraPrice: "0" },
        { label: "Medium", extraPrice: "0" },
        { label: "Large", extraPrice: "0" },
        { label: "Jumbo", extraPrice: "0" },
      ],
    },
  },
  {
    label: "Sugar level",
    group: {
      name: "Sugar level",
      required: false,
      multiSelect: false,
      values: [
        { label: "No sugar", extraPrice: "0" },
        { label: "Less sugar", extraPrice: "0" },
        { label: "Regular sugar", extraPrice: "0" },
      ],
    },
  },
  {
    label: "Ice level",
    group: {
      name: "Ice level",
      required: false,
      multiSelect: false,
      values: [
        { label: "No ice", extraPrice: "0" },
        { label: "Less ice", extraPrice: "0" },
        { label: "Regular ice", extraPrice: "0" },
      ],
    },
  },
  {
    label: "Add-ons",
    group: {
      name: "Add-ons",
      required: false,
      multiSelect: true,
      values: [
        { label: "Extra fruit", extraPrice: "0" },
        { label: "Yogurt", extraPrice: "0" },
        { label: "Ice cream", extraPrice: "0" },
      ],
    },
  },
];

function errMsg(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

function isSizeName(name: string) {
  const n = name.trim().toLowerCase();
  return n === "size" || n === "cup size";
}

function priceRange(item: FoodItem) {
  let min = Number(item.basePrice) || 0;
  let max = min;
  (item.optionGroups || []).forEach((g) => {
    if (!g.required || g.multiSelect) return;
    const extras = (g.values || []).map((v) => Number(v.extraPrice) || 0);
    if (extras.length === 0) return;
    min += Math.min(...extras);
    max += Math.max(...extras);
  });
  return { min, max };
}

function resolveImageUrl(img?: string | null): string {
  const trimmed = (img || "").trim();
  if (!trimmed) return "";
  if (/^(https?:|data:)/i.test(trimmed)) return trimmed;
  return `${API_BASE}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

async function uploadImageFile(token: string, file: File): Promise<string> {
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_BASE}/api/admin/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || `Image upload failed (${res.status})`);
  }

  const data = await res.json();
  if (!data?.url) throw new Error("Upload did not return an image link");
  return data.url as string;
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

function FoodItemsContent() {
  const searchParams = useSearchParams();
  const urlCategoryId = Number(searchParams.get("categoryId") || 0);

  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<FoodItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterCategoryId, setFilterCategoryId] = useState<number>(urlCategoryId);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [categoryId, setCategoryId] = useState<number>(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [image, setImage] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [isVeg, setIsVeg] = useState(false);
  const [available, setAvailable] = useState(true);
  const [optionGroups, setOptionGroups] = useState<DraftOptionGroup[]>([]);
  const [itemType, setItemType] = useState<"food" | "juice">("food");
  const [sizeStep, setSizeStep] = useState("50");

  const activePresets = itemType === "juice" ? JUICE_PRESETS : FOOD_PRESETS;
  const hasSizeGroup = optionGroups.some((g) => isSizeName(g.name));
  const completionFields = [
    Boolean(categoryId),
    Boolean(name.trim()),
    basePrice.trim() !== "" && Number(basePrice) >= 0,
    Boolean(description.trim()),
  ];
  const completionPercent = Math.round(
    (completionFields.filter(Boolean).length / completionFields.length) * 100
  );

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadAll = useCallback(async () => {
    try {
      const token = getToken() || undefined;
      const [cats, foods] = await Promise.all([
        getCategories(token),
        getFoodItems(token),
      ]);
      setCategories(cats);
      setItems(foods);
      setFilterCategoryId((prev) =>
        prev === 0 || cats.some((c) => c.id === prev) ? prev : 0
      );
    } catch (e) {
      setError(errMsg(e, "Failed to load menu items"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!success) return;
    const t = setTimeout(() => setSuccess(""), 3500);
    return () => clearTimeout(t);
  }, [success]);

  useEffect(() => {
    if (confirmDeleteId === null) return;
    const t = setTimeout(() => setConfirmDeleteId(null), 3000);
    return () => clearTimeout(t);
  }, [confirmDeleteId]);

  useEffect(() => {
    if (!formOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) setFormOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [formOpen, saving]);

  const catNameById = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const stats = useMemo(
    () => ({
      total: items.length,
      available: items.filter((i) => i.available).length,
      soldOut: items.filter((i) => !i.available).length,
      categories: categories.length,
    }),
    [items, categories]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((i) => filterCategoryId === 0 || i.categoryId === filterCategoryId)
      .filter(
        (i) =>
          statusFilter === "all" ||
          (statusFilter === "available" ? i.available : !i.available)
      )
      .filter((i) => {
        if (!q) return true;
        const cat = i.categoryName || catNameById.get(i.categoryId) || "";
        return (
          i.name.toLowerCase().includes(q) ||
          (i.description || "").toLowerCase().includes(q) ||
          cat.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.id - a.id);
  }, [items, filterCategoryId, statusFilter, search, catNameById]);

  function resetForm() {
    setEditId(null);
    setName("");
    setDescription("");
    setImage("");
    setBasePrice("");
    setIsVeg(false);
    setAvailable(true);
    setOptionGroups([]);
    setItemType("food");
  }

  function openAdd() {
    resetForm();
    setCategoryId(filterCategoryId || categories[0]?.id || 0);
    setError("");
    setFormOpen(true);
  }

  function openEdit(item: FoodItem) {
    setEditId(item.id);
    const existingGroups = item.optionGroups || [];
    const juiceLike =
      existingGroups.some((g) => /sugar|ice level|cup size/i.test(g.name)) ||
      /juice|drink|beverage/i.test(item.categoryName || "");
    setItemType(juiceLike ? "juice" : "food");
    setCategoryId(item.categoryId);
    setName(item.name);
    setDescription(item.description || "");
    setImage(item.image || "");
    setBasePrice(String(item.basePrice));
    setIsVeg(Boolean(item.isVeg));
    setAvailable(Boolean(item.available));
    setOptionGroups(
      existingGroups.map((g) => ({
        name: g.name,
        required: Boolean(g.required),
        multiSelect: Boolean(g.multiSelect),
        values: (g.values || []).map((v) => ({
          label: v.label,
          extraPrice: String(v.extraPrice ?? 0),
        })),
      }))
    );
    setError("");
    setFormOpen(true);
  }

  function addPreset(p: { label: string; group: DraftOptionGroup }) {
    setOptionGroups((prev) => {
      if (
        prev.some(
          (group) =>
            group.name.trim().toLowerCase() === p.group.name.toLowerCase()
        )
      ) {
        return prev;
      }
      return [
        ...prev,
        { ...p.group, values: p.group.values.map((v) => ({ ...v })) },
      ];
    });
  }

  function updateGroup(gi: number, patch: Partial<DraftOptionGroup>) {
    setOptionGroups((prev) =>
      prev.map((g, i) => (i === gi ? { ...g, ...patch } : g))
    );
  }

  function removeGroup(gi: number) {
    setOptionGroups((prev) => prev.filter((_, i) => i !== gi));
  }

  function addValue(gi: number) {
    setOptionGroups((prev) =>
      prev.map((g, i) =>
        i === gi
          ? { ...g, values: [...g.values, { label: "", extraPrice: "0" }] }
          : g
      )
    );
  }

  function updateValue(gi: number, vi: number, patch: Partial<DraftOptionValue>) {
    setOptionGroups((prev) =>
      prev.map((g, i) =>
        i === gi
          ? {
              ...g,
              values: g.values.map((v, j) => (j === vi ? { ...v, ...patch } : v)),
            }
          : g
      )
    );
  }

  function removeValue(gi: number, vi: number) {
    setOptionGroups((prev) =>
      prev.map((g, i) =>
        i === gi ? { ...g, values: g.values.filter((_, j) => j !== vi) } : g
      )
    );
  }

  function applySizeStep(gi: number) {
    const step = Math.max(0, Number(sizeStep) || 0);
    setOptionGroups((prev) =>
      prev.map((g, i) =>
        i === gi
          ? {
              ...g,
              values: g.values.map((v, vi) => ({
                ...v,
                extraPrice: String(step * vi),
              })),
            }
          : g
      )
    );
  }

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;

    const token = getToken();
    if (!token) {
      setError("Please log in again to upload photos.");
    } else if (!file.type.startsWith("image/")) {
      setError("Please choose an image file (JPG, PNG or WEBP).");
    } else if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
      setError(`Image must be ${MAX_IMAGE_MB} MB or smaller.`);
    } else {
      setError("");
      setUploading(true);
      try {
        setImage(await uploadImageFile(token, file));
      } catch (err) {
        setError(errMsg(err, "Failed to upload image"));
      } finally {
        setUploading(false);
      }
    }
    input.value = "";
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const token = getToken();
    if (!token) return setError("Please log in again.");
    if (!categoryId) return setError("Please select a category.");
    if (!name.trim()) return setError("Food item name is required.");
    if (basePrice.trim() === "" || Number(basePrice) < 0)
      return setError("Enter a valid base price.");

    const namedGroups = optionGroups.filter((g) => g.name.trim());
    for (const g of namedGroups) {
      if (!g.values.some((v) => v.label.trim())) {
        return setError(`Add at least one choice to "${g.name.trim()}".`);
      }
      if (isSizeName(g.name)) {
        const labels = g.values
          .filter((v) => v.label.trim())
          .map((v) => v.label.trim().toLowerCase());
        if (new Set(labels).size !== labels.length) {
          return setError("Each size needs a different name.");
        }
      }
    }

    const formattedGroups: OptionGroup[] = namedGroups.map((g, gi) => {
      const sizeGroup = isSizeName(g.name);
      return {
        id: gi + 1,
        name: g.name.trim(),
        required: g.required,
        multiSelect: g.multiSelect,
        values: g.values
          .filter((v) => v.label.trim())
          .map((v, vi) => ({
            id: vi + 1,
            label: v.label.trim(),
            extraPrice:
              sizeGroup && vi === 0 ? 0 : Math.max(0, Number(v.extraPrice) || 0),
          })),
      };
    });

    setError("");
    setSaving(true);
    try {
      await saveFoodItem(
        token,
        {
          categoryId: Number(categoryId),
          name: name.trim(),
          description: description.trim(),
          image: image.trim() || null,
          basePrice: Math.max(0, Number(basePrice) || 0),
          isVeg,
          available,
          optionGroups: formattedGroups,
        },
        editId ?? undefined
      );
      setSuccess(editId ? "Food item updated." : "Food item added.");
      setFormOpen(false);
      resetForm();
      await loadAll();
    } catch (err) {
      setError(errMsg(err, "Failed to save food item"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleAvailability(item: FoodItem) {
    const token = getToken();
    if (!token) return setError("Please log in again.");

    const next = !item.available;
    setBusyId(item.id);
    setError("");
    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, available: next } : i))
    );
    try {
      await saveFoodItem(
        token,
        {
          categoryId: item.categoryId,
          name: item.name,
          description: item.description || "",
          image: item.image || null,
          basePrice: item.basePrice,
          isVeg: Boolean(item.isVeg),
          available: next,
          optionGroups: (item.optionGroups || []).map((g, gi) => ({
            id: g.id ?? gi + 1,
            name: g.name,
            required: Boolean(g.required),
            multiSelect: Boolean(g.multiSelect),
            values: (g.values || []).map((v, vi) => ({
              id: v.id ?? vi + 1,
              label: v.label,
              extraPrice: v.extraPrice || 0,
            })),
          })),
        },
        item.id
      );
    } catch (err) {
      setItems((prev) =>
        prev.map((i) =>
          i.id === item.id ? { ...i, available: item.available } : i
        )
      );
      setError(errMsg(err, "Failed to update availability"));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: number) {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    const token = getToken();
    if (!token) return setError("Please log in again.");

    setConfirmDeleteId(null);
    setBusyId(id);
    setError("");
    try {
      await deleteFoodItem(token, id);
      setItems((prev) => prev.filter((i) => i.id !== id));
      setSuccess("Food item deleted.");
    } catch (err) {
      setError(
        errMsg(
          err,
          "Failed to delete. If this food was already ordered, mark it as Sold out instead."
        )
      );
    } finally {
      setBusyId(null);
    }
  }

  const statCards = [
    { label: "Total items", value: stats.total, icon: "🍽️" },
    { label: "Available", value: stats.available, icon: "✅" },
    { label: "Sold out", value: stats.soldOut, icon: "⛔" },
    { label: "Categories", value: stats.categories, icon: "🗂️" },
  ];

  const baseNumber = Math.max(0, Number(basePrice) || 0);

  return (
    <AdminShell
      title="Food items"
      subtitle="Manage your menu: photos, prices, sizes, add-ons and availability"
    >
      <div className="fi-root space-y-4">
        {error && !formOpen && (
          <div className="fi-toast fi-toast-error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError("")}
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        )}
        {success && (
          <div className="fi-toast fi-toast-ok" role="status">
            <span>{success}</span>
            <button
              type="button"
              onClick={() => setSuccess("")}
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        )}

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {statCards.map((s) => (
            <div key={s.label} className="lg-card px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="lg-muted text-xs font-medium">{s.label}</p>
                <span className="text-base">{s.icon}</span>
              </div>
              <p className="mt-1.5 text-xl font-bold">{s.value}</p>
            </div>
          ))}
        </section>

        <section className="lg-card space-y-3 p-3.5 sm:p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60">
                🔍
              </span>
              <input
                className="lg-input fi-search"
                placeholder="Search by name, description or category"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="fi-seg" role="group" aria-label="Availability filter">
              {(
                [
                  ["all", "All"],
                  ["available", "Available"],
                  ["soldout", "Sold out"],
                ] as [StatusFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={statusFilter === key}
                  onClick={() => setStatusFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="lg-btn lg-btn-primary"
              onClick={openAdd}
            >
              ＋ Add item
            </button>
          </div>

          <div className="fi-chips">
            <button
              type="button"
              className={`fi-chip ${
                filterCategoryId === 0 ? "fi-chip-active" : ""
              }`}
              onClick={() => setFilterCategoryId(0)}
            >
              All ({items.length})
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`fi-chip ${
                  filterCategoryId === c.id ? "fi-chip-active" : ""
                }`}
                onClick={() => setFilterCategoryId(c.id)}
              >
                {c.name} ({items.filter((i) => i.categoryId === c.id).length})
              </button>
            ))}
          </div>
        </section>

        {/* Medium-sized, scrollable items grid */}
        <section className="max-h-[68dvh] overflow-y-auto rounded-[24px] pr-1">
          {loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="fi-skeleton min-h-[250px]" />
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="lg-card p-8 text-center">
              <p className="text-4xl">🍕</p>
              <p className="mt-3 font-semibold">
                {items.length === 0
                  ? "No food items yet"
                  : "No items match your filters"}
              </p>
              <p className="lg-muted mt-1 text-sm">
                {items.length === 0
                  ? categories.length === 0
                    ? "Create a category first, then add your first food item."
                    : "Add your first food item to start building the menu."
                  : "Try another category, status or search word."}
              </p>
              {items.length === 0 && categories.length > 0 && (
                <button
                  type="button"
                  className="lg-btn lg-btn-primary mt-5"
                  onClick={openAdd}
                >
                  ＋ Add item
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {filteredItems.map((item) => {
                const groups = item.optionGroups || [];
                const range = priceRange(item);
                const cat =
                  item.categoryName ||
                  catNameById.get(item.categoryId) ||
                  "Uncategorized";
                return (
                  <article
                    key={item.id}
                    className={`lg-card lg-card-hover fi-card flex flex-col gap-2.5 p-3 ${
                      item.available ? "" : "fi-soldout"
                    }`}
                  >
                    <div className="fi-media !aspect-[16/10] !rounded-2xl">
                      <ItemImage
                        src={item.image}
                        alt={item.name}
                        fallback={item.isVeg ? "🥗" : "🍽️"}
                      />
                      <span
                        className={`fi-veg ${
                          item.isVeg ? "fi-veg-yes" : "fi-veg-no"
                        }`}
                        title={item.isVeg ? "Vegetarian" : "Non-vegetarian"}
                      />
                      <span className="fi-price !text-xs !px-2.5 !py-1">
                        {range.max > range.min
                          ? `${formatBDT(range.min)} – ${formatBDT(range.max)}`
                          : formatBDT(range.min)}
                      </span>
                      {!item.available && (
                        <span className="fi-ribbon">Sold out</span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3
                        className="truncate text-sm font-bold"
                        title={item.name}
                      >
                        {item.name}
                      </h3>
                      <p className="lg-muted truncate text-[11px] font-medium">
                        {cat}
                      </p>
                      {item.description && (
                        <p className="lg-muted mt-1.5 line-clamp-2 text-[11px] leading-snug">
                          {item.description}
                        </p>
                      )}
                      {groups.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {groups.slice(0, 2).map((g, gi) => (
                            <span
                              key={gi}
                              className="fi-pill !text-[10px] !px-2 !py-0.5"
                            >
                              {g.name}
                              {g.required ? " *" : ""}
                            </span>
                          ))}
                          {groups.length > 2 && (
                            <span className="fi-pill !text-[10px] !px-2 !py-0.5">
                              +{groups.length - 2}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="fi-card-foot !pt-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.available}
                          aria-label="Available"
                          className="fi-switch"
                          disabled={busyId === item.id}
                          onClick={() => toggleAvailability(item)}
                        />
                        <span className="text-[11px] font-semibold">
                          {item.available ? "Available" : "Sold out"}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          className="lg-btn lg-btn-ghost fi-sm !min-h-8 !px-2.5 !text-xs"
                          onClick={() => openEdit(item)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          className={`lg-btn lg-btn-ghost fi-sm !min-h-8 !px-2.5 !text-xs ${
                            confirmDeleteId === item.id
                              ? "fi-danger-armed"
                              : "fi-danger"
                          }`}
                          onClick={() => handleDelete(item.id)}
                        >
                          {confirmDeleteId === item.id ? "Sure?" : "Del"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Add / edit modal */}
        {formOpen &&
          createPortal(
            <div className="fi-root">
              <div
                className="fi-backdrop"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget && !saving) setFormOpen(false);
                }}
              >
                <form
                  onSubmit={handleSubmit}
                  className="fi-modal lg-card"
                  role="dialog"
                  aria-modal="true"
                  aria-label={editId ? "Edit food item" : "Add food item"}
                >
                  <div className="fi-modal-head">
                    <div>
                      <h2 className="text-lg font-bold tracking-tight">
                        {editId ? "Edit food item" : "Add food item"}
                      </h2>
                      <p className="lg-muted text-xs">
                        Details, photo and optional choices like size or extras
                      </p>
                      <div className="mt-3 max-w-xs">
                        <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-500">
                          <span>Form completion</span>
                          <span>{completionPercent}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all"
                            style={{ width: `${completionPercent}%` }}
                          />
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="lg-btn lg-btn-ghost fi-sm"
                      onClick={() => setFormOpen(false)}
                      disabled={saving}
                      aria-label="Close"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="fi-modal-body">
                    {error && (
                      <div className="fi-toast fi-toast-error" role="alert">
                        <span>{error}</span>
                        <button
                          type="button"
                          onClick={() => setError("")}
                          aria-label="Dismiss"
                        >
                          ✕
                        </button>
                      </div>
                    )}

                    <div className="fi-section space-y-4">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label className="fi-label" htmlFor="fi-category">
                            Category
                          </label>
                          <select
                            id="fi-category"
                            className="lg-input"
                            value={categoryId}
                            onChange={(e) =>
                              setCategoryId(Number(e.target.value))
                            }
                          >
                            <option value={0}>Select a category</option>
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="fi-label" htmlFor="fi-price">
                            Base price (৳)
                          </label>
                          <input
                            id="fi-price"
                            className="lg-input"
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            placeholder="e.g. 150"
                            value={basePrice}
                            onChange={(e) => setBasePrice(e.target.value)}
                          />
                          {hasSizeGroup && (
                            <p className="lg-muted mt-1 text-[11px]">
                              Smallest size uses {formatBDT(baseNumber)}.
                            </p>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="fi-label" htmlFor="fi-name">
                          Item name
                        </label>
                        <input
                          id="fi-name"
                          className="lg-input"
                          placeholder={
                            itemType === "juice"
                              ? "e.g. Mango Juice"
                              : "e.g. Chicken Pizza"
                          }
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="fi-label" htmlFor="fi-desc">
                          Description
                        </label>
                        <textarea
                          id="fi-desc"
                          className="lg-input"
                          placeholder="Short description for customers..."
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label className="fi-label" htmlFor="fi-upload">
                            Photo upload
                          </label>
                          <input
                            id="fi-upload"
                            type="file"
                            accept="image/*"
                            className="lg-input py-1.5 text-xs"
                            disabled={uploading}
                            onChange={handleFile}
                          />
                          {uploading && (
                            <p className="lg-muted mt-1 text-xs">
                              Uploading photo...
                            </p>
                          )}
                        </div>

                        <div>
                          <label className="fi-label" htmlFor="fi-image-url">
                            Photo URL
                          </label>
                          <input
                            id="fi-image-url"
                            className="lg-input"
                            placeholder="/uploads/... or https://..."
                            value={image}
                            onChange={(e) => setImage(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="fi-choice"
                            aria-pressed={itemType === "food"}
                            onClick={() => setItemType("food")}
                          >
                            🍕 Food presets
                          </button>
                          <button
                            type="button"
                            className="fi-choice"
                            aria-pressed={itemType === "juice"}
                            onClick={() => setItemType("juice")}
                          >
                            🥤 Drink presets
                          </button>
                        </div>

                        <div className="flex items-center gap-4">
                          <label className="flex items-center gap-2 text-xs font-semibold">
                            <input
                              type="checkbox"
                              checked={isVeg}
                              onChange={(e) => setIsVeg(e.target.checked)}
                            />
                            Vegetarian
                          </label>
                          <label className="flex items-center gap-2 text-xs font-semibold">
                            <input
                              type="checkbox"
                              checked={available}
                              onChange={(e) => setAvailable(e.target.checked)}
                            />
                            Available
                          </label>
                        </div>
                      </div>
                    </div>

                    <div className="fi-section space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="fi-opt-title">
                          Option groups (sizes, spice, add-ons)
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {activePresets.map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              className="fi-choice"
                              onClick={() => addPreset(p)}
                            >
                              ＋ {p.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {optionGroups.map((g, gi) => (
                        <div key={gi} className="fi-group space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <input
                              className="lg-input fi-input-sm max-w-[220px]"
                              placeholder="Group name"
                              value={g.name}
                              onChange={(e) =>
                                updateGroup(gi, { name: e.target.value })
                              }
                            />
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                              <label className="flex items-center gap-1">
                                <input
                                  type="checkbox"
                                  checked={g.required}
                                  onChange={(e) =>
                                    updateGroup(gi, {
                                      required: e.target.checked,
                                    })
                                  }
                                />
                                Required
                              </label>
                              <label className="flex items-center gap-1">
                                <input
                                  type="checkbox"
                                  checked={g.multiSelect}
                                  onChange={(e) =>
                                    updateGroup(gi, {
                                      multiSelect: e.target.checked,
                                    })
                                  }
                                />
                                Multi-select
                              </label>
                              {isSizeName(g.name) && (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    className="lg-input fi-input-sm !w-20"
                                    value={sizeStep}
                                    onChange={(e) =>
                                      setSizeStep(e.target.value)
                                    }
                                  />
                                  <button
                                    type="button"
                                    className="lg-btn lg-btn-ghost fi-sm"
                                    onClick={() => applySizeStep(gi)}
                                  >
                                    Auto-step
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                className="lg-btn lg-btn-ghost fi-sm fi-danger"
                                onClick={() => removeGroup(gi)}
                              >
                                Remove
                              </button>
                            </div>
                          </div>

                          <div className="space-y-2">
                            {g.values.map((v, vi) => (
                              <div key={vi} className="fi-row">
                                <input
                                  className="lg-input fi-input-sm flex-1"
                                  placeholder="Option label"
                                  value={v.label}
                                  onChange={(e) =>
                                    updateValue(gi, vi, {
                                      label: e.target.value,
                                    })
                                  }
                                />
                                <div className="fi-money fi-money-plus w-32">
                                  <span>+৳</span>
                                  <input
                                    type="number"
                                    className="lg-input fi-input-sm"
                                    value={v.extraPrice}
                                    disabled={isSizeName(g.name) && vi === 0}
                                    onChange={(e) =>
                                      updateValue(gi, vi, {
                                        extraPrice: e.target.value,
                                      })
                                    }
                                  />
                                </div>
                                <button
                                  type="button"
                                  className="lg-btn lg-btn-ghost fi-sm"
                                  onClick={() => removeValue(gi, vi)}
                                >
                                  ✕
                                </button>
                              </div>
                            ))}
                          </div>

                          <button
                            type="button"
                            className="lg-btn lg-btn-ghost fi-sm"
                            onClick={() => addValue(gi)}
                          >
                            ＋ Add option
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="fi-modal-foot">
                    <button
                      type="button"
                      className="lg-btn lg-btn-ghost"
                      onClick={() => setFormOpen(false)}
                      disabled={saving}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="lg-btn lg-btn-primary"
                      disabled={saving || uploading}
                    >
                      {saving ? "Saving..." : editId ? "Save changes" : "Create item"}
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body
          )}
      </div>
    </AdminShell>
  );
}

export default function FoodItemsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm">Loading food items...</div>}>
      <FoodItemsContent />
    </Suspense>
  );
}

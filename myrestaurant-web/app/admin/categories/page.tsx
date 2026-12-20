"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AdminShell from "@/app/admin/components/AdminShell";
import {
  createCategory,
  deleteCategory,
  getCategories,
  getFoodItems,
  updateCategory,
  type Category,
  type FoodItem,
} from "@/lib/api";
import { getToken } from "@/lib/auth";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");

function resolveImageUrl(img?: string | null): string {
  if (!img) return "";
  const trimmed = img.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }
  return API_BASE
    ? `${API_BASE}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`
    : trimmed;
}

async function uploadImageFile(token: string, file: File): Promise<string> {
  if (!API_BASE) {
    throw new Error("NEXT_PUBLIC_API_URL is not configured in .env.local");
  }

  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_BASE}/api/admin/uploads`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || "Image upload failed");
  }

  const data = await res.json();
  return data.url as string;
}

function CategoryThumb({
  src,
  alt,
  className = "h-16 w-16",
  fallback = "🍽️",
}: {
  src?: string | null;
  alt: string;
  className?: string;
  fallback?: string;
}) {
  const [broken, setBroken] = useState(false);
  const resolved = resolveImageUrl(src);

  useEffect(() => {
    setBroken(false);
  }, [resolved]);

  if (!resolved || broken) {
    return (
      <div
        className={`lg-card-subtle flex shrink-0 items-center justify-center rounded-2xl text-2xl ${className}`}
      >
        {fallback}
      </div>
    );
  }

  return (
    <div className={`lg-media-frame shrink-0 ${className}`}>
      <img
        src={resolved}
        alt={alt}
        onError={() => setBroken(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
}

export default function CategoriesPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<FoodItem[]>([]);
  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  const [order, setOrder] = useState(1);
  const [editId, setEditId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadData = useCallback(async () => {
    setError("");
    try {
      const token = getToken() || undefined;
      const [cats, foods] = await Promise.all([
        getCategories(token),
        getFoodItems(token),
      ]);
      setCategories(cats);
      setItems(foods);
    } catch (e: any) {
      setError(e?.message || "Failed to load categories");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const countByCategory = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of items) {
      map.set(item.categoryId, (map.get(item.categoryId) || 0) + 1);
    }
    return map;
  }, [items]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    const token = getToken();
    if (!token) {
      setError("Please log in first to upload images.");
      inputEl.value = "";
      return;
    }

    setError("");
    setUploading(true);
    try {
      const uploadedUrl = await uploadImageFile(token, file);
      setImage(uploadedUrl);
      setSuccess("Category image uploaded.");
    } catch (err: any) {
      setError(err?.message || "Could not upload image");
    } finally {
      setUploading(false);
      inputEl.value = "";
    }
  }

  function resetForm() {
    setEditId(null);
    setName("");
    setImage("");
    setOrder(categories.length + 1);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const token = getToken();
    if (!token) {
      setError("Please log in again.");
      return;
    }
    if (!name.trim()) {
      setError("Category name is required.");
      return;
    }

    setError("");
    setSuccess("");
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        image: image.trim() || null,
        order: Number(order) || 0,
      };

      if (editId) {
        await updateCategory(token, editId, payload);
        setSuccess("Category updated.");
      } else {
        await createCategory(token, payload);
        setSuccess("Category created.");
      }

      resetForm();
      await loadData();
    } catch (err: any) {
      setError(err?.message || "Failed to save category");
    } finally {
      setSaving(false);
    }
  }

  function startEdit(cat: Category) {
    setEditId(cat.id);
    setName(cat.name);
    setImage(cat.image || "");
    setOrder(cat.order);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleDelete(id: number) {
    const token = getToken();
    if (!token || !confirm("Delete this category?")) return;
    setError("");
    setSuccess("");
    try {
      await deleteCategory(token, id);
      setSuccess("Category deleted.");
      await loadData();
    } catch (err: any) {
      setError(err?.message || "Failed to delete category");
    }
  }

  return (
    <AdminShell
      title="Categories"
      subtitle="Create menu categories with photos (e.g., Pizza, Juice, Burgers)"
    >
      <div className="space-y-6">
        {error && (
          <div className="lg-card flex items-center justify-between gap-2 border border-red-400/60 bg-red-500/10 p-4 text-sm font-medium text-red-700">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError("")}
              className="text-xs font-bold opacity-75 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        )}

        {success && (
          <div className="lg-card flex items-center justify-between gap-2 border border-emerald-400/60 bg-emerald-500/10 p-4 text-sm font-medium text-emerald-700">
            <span>{success}</span>
            <button
              type="button"
              onClick={() => setSuccess("")}
              className="text-xs font-bold opacity-75 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="lg-card space-y-5 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/10 pb-3.5">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {editId ? "Edit Category" : "Add New Category"}
              </h2>
              <p className="lg-muted text-xs">
                Organize your menu sections and display order for customers
              </p>
            </div>
            <Link href="/admin/items" className="lg-btn lg-btn-ghost h-9 px-3.5 text-xs">
              Go to Food Items →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Category Name
              </label>
              <input
                className="lg-input"
                placeholder="e.g. Pizza or Juice"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Upload Photo
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="lg-input py-1.5 text-xs file:mr-3 file:rounded-xl file:border-0 file:bg-amber-500/20 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-amber-900"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-1">
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Sort Order
              </label>
              <input
                className="lg-input"
                type="number"
                value={order}
                onChange={(e) => setOrder(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="flex flex-col gap-4 border-t border-slate-900/10 pt-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
              <CategoryThumb src={image} alt="Preview" className="h-14 w-14" fallback="🗂️" />
              <div className="min-w-0 flex-1">
                <input
                  className="lg-input h-10 w-full sm:max-w-md"
                  placeholder="Or paste image URL (/uploads/... or https://...)"
                  value={image}
                  onChange={(e) => setImage(e.target.value)}
                />
                {uploading && (
                  <p className="lg-muted mt-1 text-xs">Uploading image...</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={saving || uploading}
                className="lg-btn lg-btn-primary w-full sm:w-auto"
              >
                {saving ? "Saving..." : editId ? "Update Category" : "Create Category"}
              </button>
              {editId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="lg-btn lg-btn-ghost w-full sm:w-auto"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        </form>

        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="lg-card h-36 animate-pulse p-5" />
            ))}
          </div>
        ) : categories.length === 0 ? (
          <div className="lg-card p-8 text-center">
            <p className="text-sm font-semibold text-slate-800">No categories found</p>
            <p className="lg-muted mt-1 text-xs">
              Add a category above to start organizing your restaurant menu.
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((cat) => {
              const itemCount = countByCategory.get(cat.id) || 0;
              return (
                <div
                  key={cat.id}
                  className="lg-card lg-card-hover flex flex-col justify-between gap-4 p-4 sm:p-5"
                >
                  <div className="flex items-center gap-3.5">
                    <CategoryThumb src={cat.image} alt={cat.name} />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-base font-bold text-slate-900">
                          {cat.name}
                        </h3>
                        <span className="lg-pill lg-pill-amber shrink-0">
                          #{cat.order}
                        </span>
                      </div>
                      <p className="lg-muted mt-1 text-xs font-medium">
                        {itemCount} {itemCount === 1 ? "item" : "items"} in section
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/10 pt-3">
                    <Link
                      href={`/admin/items?categoryId=${cat.id}`}
                      className="lg-btn lg-btn-ghost h-8 px-3 text-xs"
                    >
                      Manage Items ({itemCount})
                    </Link>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEdit(cat)}
                        className="lg-btn lg-btn-ghost h-8 px-3 text-xs"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(cat.id)}
                        className="lg-btn lg-btn-ghost h-8 px-3 text-xs text-red-600"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </div>
    </AdminShell>
  );
}

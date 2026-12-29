"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB

function resolveImageUrl(img?: string | null): string {
  if (!img) return "";
  const trimmed = img.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }
  return API_BASE
    ? `${API_BASE}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`
    : trimmed;
}

function extractUploadedUrl(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const d = data as Record<string, unknown>;
  const nested =
    d.data && typeof d.data === "object"
      ? (d.data as Record<string, unknown>)
      : null;

  const candidate =
    d.url ??
    d.imageUrl ??
    d.path ??
    nested?.url ??
    nested?.imageUrl ??
    nested?.path ??
    "";

  return typeof candidate === "string" ? candidate.trim() : "";
}

async function uploadImageFile(token: string, file: File): Promise<string> {
  const endpoints = API_BASE
    ? [`${API_BASE}/api/admin/uploads`, "/api/admin/uploads"]
    : ["/api/admin/uploads"];

  let lastError = "Image upload failed";

  for (const endpoint of endpoints) {
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      if (res.status === 404 && endpoints.length > 1) {
        continue;
      }

      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        if (res.status === 401 || res.status === 403) {
          throw new Error("Session expired. Please log in again.");
        }
        throw new Error(
          errBody?.message ||
            errBody?.error ||
            `Upload failed (HTTP ${res.status})`
        );
      }

      const data = await res.json().catch(() => null);
      const url = extractUploadedUrl(data);
      if (!url) {
        throw new Error("Server returned an empty image URL.");
      }
      return url;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Image upload failed";
    }
  }

  throw new Error(lastError);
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
    <div className={`lg-media-frame overflow-hidden rounded-2xl shrink-0 ${className}`}>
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
  const [search, setSearch] = useState("");

  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  const [localPreview, setLocalPreview] = useState("");
  const [order, setOrder] = useState(1);
  const [editId, setEditId] = useState<number | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);

  const revokeLocalPreview = useCallback((url: string) => {
    if (url.startsWith("blob:")) {
      URL.revokeObjectURL(url);
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeLocalPreview(localPreview);
    };
  }, [localPreview, revokeLocalPreview]);

  const loadData = useCallback(async () => {
    setError("");
    try {
      const token = getToken() || undefined;
      const [cats, foods] = await Promise.all([
        getCategories(token),
        getFoodItems(token),
      ]);
      const sorted = [...cats].sort((a, b) => (a.order || 0) - (b.order || 0));
      setCategories(sorted);
      setItems(foods);
      setEditId((currentEditId) => {
        if (currentEditId === null) {
          setOrder(sorted.length + 1);
        }
        return currentEditId;
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load categories");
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

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, search]);

  async function processSelectedFile(file: File) {
    if (!file.type.startsWith("image/")) {
      setError("Please select a valid image file (PNG, JPG, WEBP).");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("Image size must be 5MB or smaller.");
      return;
    }

    const token = getToken();
    if (!token) {
      setError("Please log in first to upload images.");
      return;
    }

    revokeLocalPreview(localPreview);
    const objectUrl = URL.createObjectURL(file);
    setLocalPreview(objectUrl);

    setError("");
    setSuccess("");
    setUploading(true);
    try {
      const uploadedUrl = await uploadImageFile(token, file);
      setImage(uploadedUrl);
      revokeLocalPreview(objectUrl);
      setLocalPreview("");
      setSuccess("Category image uploaded.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not upload image");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await processSelectedFile(file);
  }

  function clearImage() {
    revokeLocalPreview(localPreview);
    setLocalPreview("");
    setImage("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function resetForm() {
    setEditId(null);
    setName("");
    clearImage();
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
    if (uploading) {
      setError("Please wait for the image upload to finish.");
      return;
    }

    setError("");
    setSuccess("");
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        image: image.trim() || null,
        order: Number.isFinite(Number(order)) ? Number(order) : 0,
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
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save category");
    } finally {
      setSaving(false);
    }
  }

  function startEdit(cat: Category) {
    revokeLocalPreview(localPreview);
    setLocalPreview("");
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
      if (editId === id) {
        resetForm();
      }
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete category");
    }
  }

  const previewSrc = localPreview || image;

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
            <Link
              href="/admin/items"
              className="lg-btn lg-btn-ghost h-9 px-3.5 text-xs"
            >
              Go to Food Items →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label
                htmlFor="cat-name"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600"
              >
                Category Name
              </label>
              <input
                id="cat-name"
                className="lg-input"
                placeholder="e.g. Pizza or Juice"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div>
              <label
                htmlFor="cat-order"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600"
              >
                Sort Order
              </label>
              <input
                id="cat-order"
                className="lg-input"
                type="number"
                min={0}
                value={order}
                onChange={(e) => setOrder(Number(e.target.value))}
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-1">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Category Photo
              </span>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void processSelectedFile(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-dashed px-3.5 py-2.5 text-xs transition ${
                  dragActive
                    ? "border-amber-500 bg-amber-500/15 text-amber-950"
                    : "border-slate-300 bg-white/70 text-slate-700 hover:border-amber-400 hover:bg-amber-50/50"
                }`}
              >
                <span className="truncate font-semibold">
                  {uploading
                    ? "Uploading photo..."
                    : "📁 Drop image or click to browse"}
                </span>
                <span className="shrink-0 rounded-lg bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                  Max 5MB
                </span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>

          <div className="flex flex-col gap-4 border-t border-slate-900/10 pt-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
              <CategoryThumb
                src={previewSrc}
                alt="Preview"
                className="h-14 w-14"
                fallback="🗂️"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    className="lg-input h-10 w-full sm:max-w-md"
                    placeholder="Or paste image URL (/uploads/... or https://...)"
                    value={image}
                    onChange={(e) => {
                      revokeLocalPreview(localPreview);
                      setLocalPreview("");
                      setImage(e.target.value);
                    }}
                  />
                  {previewSrc && (
                    <button
                      type="button"
                      onClick={clearImage}
                      className="lg-btn lg-btn-ghost h-10 shrink-0 px-3 text-xs text-red-600"
                    >
                      Remove
                    </button>
                  )}
                </div>
                {uploading && (
                  <p className="text-xs font-semibold text-amber-700">
                    Uploading image to server...
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={saving || uploading}
                className="lg-btn lg-btn-primary w-full sm:w-auto"
              >
                {saving
                  ? "Saving..."
                  : editId
                    ? "Update Category"
                    : "Create Category"}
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

        {/* Search & Count bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-slate-600">
            Showing {filteredCategories.length} of {categories.length} categories
          </p>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search categories..."
            className="lg-input h-9 w-full text-xs sm:w-64"
          />
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="lg-card h-36 animate-pulse p-5" />
            ))}
          </div>
        ) : filteredCategories.length === 0 ? (
          <div className="lg-card p-8 text-center">
            <p className="text-sm font-semibold text-slate-800">
              {categories.length === 0
                ? "No categories found"
                : "No categories match your search"}
            </p>
            <p className="lg-muted mt-1 text-xs">
              {categories.length === 0
                ? "Add a category above to start organizing your restaurant menu."
                : "Try clearing your search filter."}
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredCategories.map((cat) => {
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
                        {itemCount} {itemCount === 1 ? "item" : "items"} in
                        section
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
                        onClick={() => void handleDelete(cat.id)}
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

export const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "https://localhost:7096"
).replace(/\/+$/, "");

// "/uploads/abc.jpg" -> "https://localhost:7096/uploads/abc.jpg"
export function resolveImageUrl(img?: string | null): string {
  const trimmed = (img || "").trim();
  if (!trimmed) return "";
  if (/^(https?:|data:)/i.test(trimmed)) return trimmed;
  return `${API_BASE}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}
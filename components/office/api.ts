/** Small fetch helpers for the Office page. */
import { msg } from "@/lib/msg";

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const r = await fetch(url, {
    cache: "no-store",
    ...rest,
    ...(json !== undefined ? { method: rest.method ?? "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) } : {}),
  });
  const text = await r.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!r.ok) {
    const why = (data as { error?: string } | null)?.error ?? (text && text.length < 300 ? text : msg("Something went wrong. Please try again."));
    throw new Error(why);
  }
  return data as T;
}

/** Upload a photo (JPG, PNG, WebP up to 8 MB); returns its "/api/images?id=…" address. */
export async function uploadPhoto(file: File) {
  const r = await fetch("/api/images", { method: "POST", headers: { "Content-Type": file.type }, body: file });
  if (!r.ok) throw new Error(await r.text());
  return ((await r.json()) as { url: string }).url;
}

export type ProjectRow = { id: string; name: string; updated: string; status: string; customerId: string; due: string };

export const STATUS_LABEL: Record<string, string> = {
  quote: msg("Quote"),
  approved: msg("Approved"),
  cutting: msg("Cutting"),
  finishing: msg("Finishing"),
  ready: msg("Ready"),
  installed: msg("Installed"),
  paid: msg("Paid"),
  cancelled: msg("Cancelled"),
};

/** Open a project in the studio (it reopens the last project on start). */
export function openInStudio(id: string) {
  try {
    localStorage.setItem("jeo-studio-last-project", id);
  } catch {
    // Storage blocked: the studio opens its usual start project.
  }
  window.location.href = "/studio";
}

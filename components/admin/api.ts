/** Shared by the admin screens: types, requests and formatting. */
import type { PublicAccount } from "@/lib/accounts";

export type Recent = { at: string; action: string; ip: string; device?: string; detail?: string; earlier?: boolean };
export type Customer = PublicAccount & { createdAt: string; resetAsked?: string; recent?: Recent[] };
export type AdminLog = { at: string; action: string; by: string; ip: string; target?: string; detail?: string };
export type AdminInfo = {
  signedIn: boolean;
  email?: string;
  twoStep?: boolean;
  recoveryLeft?: number;
  sessionHours?: number;
  idleMinutes?: number;
  sessions?: { id: string; name: string; createdAt: string; lastSeen: string; current: boolean }[];
};

/** Fired when the session has ended, so the page goes back to the sign-in. */
export const SIGNED_OUT = "jeo-admin-signed-out";

/** The JSON answer, or an Error with the server's message. */
export async function readAnswer<T>(r: Response): Promise<T> {
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (r.status === 401 || r.status === 428) window.dispatchEvent(new Event(SIGNED_OUT));
  if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status}).`);
  return data;
}
export const getJson = async <T>(path: string) => readAnswer<T>(await fetch("/api/admin/" + path, { cache: "no-store" }));
export const postJson = async <T>(path: string, data: unknown) =>
  readAnswer<T>(await fetch("/api/admin/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }));

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const PLAN_LABEL: Record<string, string> = { trial: "Trial", monthly: "Monthly", yearly: "Yearly" };
export const isWarning = (action: string) => /wrong|blocked|refused/i.test(action);

/**
 * Access to the admin page and its API.
 *
 * The admin has its own sign-in (app/api/admin/session) and its own cookie.
 * Only the owner account (see ownerStatus) can use it, and that account
 * cannot sign in on the customer site: the two never share a session.
 *
 * A session needs password + two-step code, ends after ADMIN_SESSION_HOURS,
 * or after ADMIN_IDLE_MINUTES without use. Otherwise the answer says what is
 * missing: 401 sign in · 428 { need: "setup" } turn on two-step login first.
 */
import { browserName, getAccount, hmac, listAccounts, ownerStatus, readCookie, saveAccount, secure, updateAccount, type Account, type WebSession } from "@/lib/accounts";
import { err, safeEqual } from "@/lib/http";
import { checkTotp, findRecoveryCode } from "@/lib/totp";

export const ADMIN_SESSION_HOURS = 12;
export const ADMIN_IDLE_MINUTES = 60;
const MAX_ADMIN_BROWSERS = 5;

export type AdminSession = { account: Account; session: WebSession; sessionId: string };

// "__Host-": the browser refuses this cookie from any other (sub)domain.
const cookieName = (req: Request) => (secure(req) ? "__Host-jeo_admin" : "jeo_admin");
const cookie = (req: Request, value: string, maxAge: number) =>
  `${cookieName(req)}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure(req) ? "; Secure" : ""}`;
export const clearAdminCookie = (req: Request) => cookie(req, "", 0);
/** "admin|" keeps these signatures apart from customer cookies and email links. */
const sign = (body: string) => hmac("admin|" + body);

const age = (iso: string) => Date.now() - new Date(iso).getTime();
const alive = (s: WebSession) => !!s.admin && age(s.createdAt) < ADMIN_SESSION_HOURS * 3600e3 && age(s.lastSeen) < ADMIN_IDLE_MINUTES * 60e3;
export const mfaFresh = (s: WebSession) => !!s.mfaAt && age(s.mfaAt) < ADMIN_SESSION_HOURS * 3600e3;

/** Adds an admin session for this browser and returns its cookie. Call under the account lock, with the newest copy. */
export async function addAdminSession(req: Request, a: Account, mfaAt?: string) {
  const now = new Date().toISOString();
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join("");
  // The oldest browser gives up its place, so the owner is never locked out.
  const others = (a.sessions ?? []).filter(alive).sort((x, y) => x.lastSeen.localeCompare(y.lastSeen)).slice(-(MAX_ADMIN_BROWSERS - 1));
  a.sessions = [...others, { id, name: browserName(req.headers.get("user-agent")), createdAt: now, lastSeen: now, admin: true, ...(mfaAt ? { mfaAt } : {}) }];
  await saveAccount(a);
  const body = `${a.id}.${id}.${Math.floor(Date.now() / 1000) + ADMIN_SESSION_HOURS * 3600}`;
  return cookie(req, `${body}.${await sign(body)}`, ADMIN_SESSION_HOURS * 3600);
}

/** This browser's admin session, or null. Does not check two-step login (see adminAccess). */
export async function adminSession(req: Request): Promise<AdminSession | null> {
  const parts = (readCookie(req, cookieName(req)) ?? "").split(".");
  if (parts.length !== 4) return null;
  const [id, sessionId, exp, sig] = parts;
  if (!(Number(exp) > Date.now() / 1000) || !safeEqual(sig, await sign(`${id}.${sessionId}.${exp}`))) return null;
  const mine = (a: Account | null) => a?.sessions?.find((x) => x.id === sessionId && alive(x));
  let a = await getAccount(id);
  let session = mine(a);
  if (!a || !session || (await ownerStatus(a)) !== "owner") return null;
  if (age(session.lastSeen) > 60e3) {
    a = await updateAccount(id, (x) => {
      const here = mine(x);
      if (!here) return false;
      here.lastSeen = new Date().toISOString();
    });
    session = mine(a);
    if (!a || !session) return null;
  }
  return { account: a, session, sessionId };
}

/** The owner's session, before the two-step check (for setting two-step login up). */
export async function ownerSession(req: Request): Promise<AdminSession | Response> {
  return (await adminSession(req)) ?? err(401, "Sign in first.");
}

/** Full admin access (owner + two-step code), or a response saying what is missing. */
export async function adminAccess(req: Request): Promise<AdminSession | Response> {
  const o = await ownerSession(req);
  if (o instanceof Response) return o;
  if (!o.account.totp) return Response.json({ error: "Set up two-step login to open the admin page.", need: "setup" }, { status: 428, headers: { "Cache-Control": "no-store" } });
  if (!mfaFresh(o.session)) return err(401, "Sign in again with a code.");
  return o;
}

/** Uses up a two-step or recovery code (changes `a`; the caller saves it). null: wrong code. */
export async function takeCode(a: Account, code: string): Promise<"code" | "recovery code" | null> {
  if (!a.totp) return null;
  const step = checkTotp(a.totp.secret, code, a.totp.lastStep);
  if (step !== null) {
    a.totp.lastStep = step;
    return "code";
  }
  const i = await findRecoveryCode(a.totp.recovery, code);
  if (i < 0) return null;
  a.totp.recovery.splice(i, 1); // each recovery code works once
  return "recovery code";
}

/** Every account except the owner's. */
export async function listCustomers(): Promise<Account[]> {
  const all = await listAccounts();
  const status = await Promise.all(all.map(ownerStatus));
  return all.filter((_, i) => status[i] !== "owner");
}

import { checkPassword, clientIp, fail, findByEmail, forgive, getAccount, limited, ownerStatus, passwordMatches, passwordProblem, sameOriginJson, saveAccount, setPassword, withAccountLock } from "@/lib/accounts";
import { ADMIN_IDLE_MINUTES, ADMIN_SESSION_HOURS, addAdminSession, adminAccess, adminSession, clearAdminCookie, takeCode } from "@/lib/admin";
import { audit } from "@/lib/audit";
import { body, err, ok } from "@/lib/http";
import { isDesktop } from "@/lib/studio-access";

/**
 * Sign-in for the admin page, separate from customer accounts: its own
 * cookie, only for the owner account, which cannot sign in anywhere else.
 * GET                                          → { signedIn, email, sessions, … }
 * POST { action: "login", email, password, code? }
 *        right password but no code yet        → 428 { need: "code" }
 * POST { action: "logout" }
 * POST { action: "password", current, next }   → signs out every other browser
 * POST { action: "end", sessionId }            → signs out one other browser
 */
export async function GET(req: Request) {
  const s = isDesktop() ? null : await adminSession(req);
  if (!s) return ok({ signedIn: false });
  const a = s.account;
  return ok({
    signedIn: true,
    email: a.email,
    twoStep: !!a.totp,
    recoveryLeft: a.totp?.recovery.length ?? 0,
    sessionHours: ADMIN_SESSION_HOURS,
    idleMinutes: ADMIN_IDLE_MINUTES,
    sessions: (a.sessions ?? []).filter((x) => x.admin).map(({ id, name, createdAt, lastSeen }) => ({ id, name, createdAt, lastSeen, current: id === s.sessionId })),
  });
}

export async function POST(req: Request) {
  if (isDesktop()) return err(404, "Not found.");
  if (!sameOriginJson(req)) return err(400, "Bad request.");
  const b = await body<{ action: string; email: string; password: string; code: string; current: string; next: string; sessionId: string }>(req);
  if (b.action === "login") return login(req, b);

  if (b.action === "logout") {
    const s = await adminSession(req);
    if (s) {
      await withAccountLock(s.account.id, async () => {
        const a = await getAccount(s.account.id);
        if (!a) return;
        a.sessions = (a.sessions ?? []).filter((x) => x.id !== s.sessionId);
        await saveAccount(a);
      });
      await audit(req, s.account.email, "Admin signed out");
    }
    return ok({ signedIn: false }, { "Set-Cookie": clearAdminCookie(req) });
  }

  const me = await adminAccess(req);
  if (me instanceof Response) return me;

  if (b.action === "end") {
    let name = "";
    await withAccountLock(me.account.id, async () => {
      const a = await getAccount(me.account.id);
      if (!a) return;
      name = a.sessions?.find((x) => x.id === b.sessionId)?.name ?? "";
      a.sessions = (a.sessions ?? []).filter((x) => x.id !== b.sessionId);
      await saveAccount(a);
    });
    if (name) await audit(req, me.account.email, "Signed out another admin browser", undefined, name);
    return ok({ ended: !!name });
  }

  if (b.action === "password") {
    const key = "admin-password:" + me.account.id;
    if (limited(key, 5)) return err(429, "Too many attempts. Wait 15 minutes and try again.");
    const next = String(b.next ?? "");
    return withAccountLock(me.account.id, async () => {
      const a = await getAccount(me.account.id);
      if (!a) return err(401, "Sign in first.");
      if (!(await checkPassword(a, String(b.current ?? "")))) {
        fail(key);
        await audit(req, a.email, "Wrong current password", undefined, "changing the admin password");
        return err(400, "Your current password is wrong.");
      }
      const problem = passwordProblem(next);
      if (problem) return err(400, problem);
      forgive(key);
      await setPassword(a, next); // signs out every browser…
      const cookie = await addAdminSession(req, a, me.session.mfaAt); // …and this one in again
      await audit(req, a.email, "Admin password changed", undefined, "other browsers signed out");
      return ok({ changed: true }, { "Set-Cookie": cookie });
    });
  }
  return err(400, "Unknown action.");
}

async function login(req: Request, b: { email?: string; password?: string; code?: string }) {
  const email = String(b.email ?? "").trim().toLowerCase();
  const ipKey = "admin-login-ip:" + clientIp(req);
  const found = email ? await findByEmail(email) : null;
  const owner = found && (await ownerStatus(found)) === "owner" ? found : null;
  // Counted apart from the customer site, so nobody can lock the owner out from there.
  const allKey = "admin-login:" + (owner?.id ?? "unknown");
  if (limited(ipKey, 8) || (owner && limited(allKey, 40))) return err(429, "Too many attempts. Wait 15 minutes and try again.");

  if (!(await passwordMatches(owner, String(b.password ?? "")))) {
    fail(ipKey);
    if (owner) {
      fail(allKey);
      await audit(req, email, "Wrong admin password");
    }
    await new Promise((r) => setTimeout(r, 400));
    return err(401, "Wrong email or password.");
  }

  // Codes are used up under the lock, so one code can never open two sessions.
  return withAccountLock(owner!.id, async () => {
    const a = await getAccount(owner!.id);
    if (!a) return err(401, "Wrong email or password.");
    let how: "code" | "recovery code" | null = null;
    if (a.totp) {
      const code = String(b.code ?? "").trim();
      if (!code) return Response.json({ need: "code" }, { status: 428, headers: { "Cache-Control": "no-store" } });
      const key = "admin-2fa:" + a.id;
      if (limited(key, 5)) return err(429, "Too many wrong codes. Wait 15 minutes and try again.");
      how = await takeCode(a, code);
      if (!how) {
        fail(key);
        await audit(req, a.email, "Wrong two-step code");
        return err(400, "That code is not right. Use the newest code from your authenticator app.");
      }
      forgive(key);
    }
    forgive(ipKey);
    forgive(allKey);
    const cookie = await addAdminSession(req, a, how ? new Date().toISOString() : undefined);
    await audit(req, a.email, how === "recovery code" ? "Admin signed in with a recovery code" : "Admin signed in", undefined, how === "recovery code" ? `${a.totp!.recovery.length} recovery codes left` : undefined);
    return ok({ signedIn: true, setup: !a.totp }, { "Set-Cookie": cookie });
  });
}

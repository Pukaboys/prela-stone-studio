import { fail, forgive, getAccount, limited, sameOriginJson, saveAccount, withAccountLock } from "@/lib/accounts";
import { mfaFresh, ownerSession } from "@/lib/admin";
import { audit } from "@/lib/audit";
import { body, err, ok } from "@/lib/http";
import { checkTotp, newRecoveryCodes, newSecret, otpauthUri } from "@/lib/totp";

/**
 * Setting up two-step login (codes are entered when signing in, see admin/session).
 * POST { action: "start" }             → new key { secret, uri } (first setup, or a new phone)
 * POST { action: "confirm", code }     → turns it on; returns 10 recovery codes (shown once)
 */
export async function POST(req: Request) {
  if (!sameOriginJson(req)) return err(400, "Bad request.");
  const o = await ownerSession(req);
  if (o instanceof Response) return o;
  const b = await body<{ action: string; code: string }>(req);
  return withAccountLock(o.account.id, async () => {
    const a = await getAccount(o.account.id);
    const session = a?.sessions?.find((x) => x.id === o.sessionId);
    if (!a || !session) return err(401, "Sign in first.");
    // Replacing a working setup needs a session opened with a code.
    if (a.totp && !mfaFresh(session)) return err(401, "Sign in again with a code.");
    const key = "admin-2fa:" + a.id;

    if (b.action === "start") {
      const secret = newSecret();
      a.totpPending = { secret, at: new Date().toISOString() };
      await saveAccount(a);
      return ok({ secret, uri: otpauthUri(a.email, secret) });
    }

    if (b.action === "confirm") {
      if (limited(key, 5)) return err(429, "Too many wrong codes. Wait 15 minutes and try again.");
      const p = a.totpPending;
      if (!p || Date.now() - new Date(p.at).getTime() > 30 * 60e3) return err(400, "Start the setup again.");
      const step = checkTotp(p.secret, String(b.code ?? ""));
      if (step === null) {
        fail(key);
        return err(400, "That code is not right. Check the time on your phone and try the newest code.");
      }
      forgive(key);
      const { codes, hashes } = await newRecoveryCodes();
      a.totp = { secret: p.secret, enabledAt: new Date().toISOString(), lastStep: step, recovery: hashes };
      delete a.totpPending;
      session.mfaAt = new Date().toISOString();
      a.sessions = [session]; // a new phone often means a lost one: sign the others out
      await saveAccount(a);
      await audit(req, a.email, "Two-step login set up", undefined, "other browsers signed out");
      return ok({ recovery: codes });
    }
    return err(400, "Unknown action.");
  });
}

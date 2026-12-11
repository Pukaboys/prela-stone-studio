import { msg } from "@/lib/msg";
import { logActivity } from "@/lib/activity";
import { AccountError, clientIp, fail, limited, passwordProblem, publicAccount, readLinkToken, saveAccount, sameOriginJson, setPassword, startSession } from "@/lib/accounts";
import { body, err, ok } from "@/lib/http";

/** Set a new password from a reset link (emailed, or passed on by the admin); signs out every browser and signs this one in. */
export async function POST(req: Request) {
  if (!sameOriginJson(req)) return err(400, "Bad request.");
  const ip = "reset:" + clientIp(req);
  if (limited(ip, 10)) return err(429, msg("Too many attempts. Wait 15 minutes and try again."));
  const b = await body<{ token: string; password: string }>(req);
  const emailed = await readLinkToken("reset", String(b.token ?? ""));
  const a = emailed ?? (await readLinkToken("handover", String(b.token ?? "")));
  if (!a) {
    fail(ip);
    return err(400, msg("This reset link is no longer valid. Ask for a new one."));
  }
  const problem = passwordProblem(String(b.password ?? ""));
  if (problem) return err(400, problem);
  await setPassword(a, String(b.password));
  await logActivity(req, a, emailed ? "Password reset from email link" : "Password reset from admin link", { detail: "every browser signed out" });
  // Getting the link by email proves the address works.
  if (emailed && a.emailVerified !== true) {
    a.emailVerified = true;
    await saveAccount(a);
  }
  try {
    return ok({ account: publicAccount(a) }, { "Set-Cookie": await startSession(req, a) });
  } catch (e) {
    if (e instanceof AccountError) return err(409, e.message);
    throw e;
  }
}

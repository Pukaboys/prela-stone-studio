import { msg } from "@/lib/msg";
import { logActivity } from "@/lib/activity";
import { AccountError, clientIp, createAccount, fail, limited, makeLinkToken, passwordProblem, publicAccount, sameOriginJson, startSession, validEmail } from "@/lib/accounts";
import { ownerNewAccountEmail, siteUrl, verifyEmail } from "@/lib/emails";
import { sendMail } from "@/lib/mail";
import { getSetting } from "@/lib/storage";
import { body, err, ok } from "@/lib/http";
import { isDesktop } from "@/lib/studio-access";
import { LEGAL_VERSION } from "@/lib/legal";

/** Create an account (starts the free trial) and sign in. */
export async function POST(req: Request) {
  if (isDesktop()) return err(404, "Create your account on the website.");
  if (!sameOriginJson(req)) return err(400, "Bad request.");
  const ip = "signup:" + clientIp(req);
  if (limited(ip, 5)) return err(429, "Too many new accounts from this connection. Try again later.");
  const b = await body<{ email: string; password: string; name: string; acceptTerms: boolean }>(req);
  const email = String(b.email ?? ""), password = String(b.password ?? "");
  if (!validEmail(email.trim())) return err(400, msg("Enter a valid email address."));
  const problem = passwordProblem(password);
  if (problem) return err(400, problem);
  if (b.acceptTerms !== true) return err(400, msg("Accept the Terms of Service to create an account."));
  try {
    const a = await createAccount(email, password, typeof b.name === "string" ? b.name : undefined, LEGAL_VERSION);
    fail(ip); // count successful sign-ups too (max 5 per 15 minutes per address)
    const cookie = await startSession(req, a);
    await logActivity(req, a, "Account created", { detail: `free trial started · accepted Terms ${LEGAL_VERSION}` });
    const site = await siteUrl();
    if (a.emailVerified === false)
      void sendMail(verifyEmail(a, `${site}/verify?token=${encodeURIComponent(await makeLinkToken("verify", a, 72))}`));
    const owner = (await getSetting("ADMIN_EMAIL"))?.trim().toLowerCase();
    if (owner && owner !== a.email) void sendMail(ownerNewAccountEmail(owner, a, `${site}/admin`));
    return ok({ account: publicAccount(a) }, { "Set-Cookie": cookie });
  } catch (e) {
    if (e instanceof AccountError) return err(409, e.message);
    console.error(e);
    return err(503, "Could not create the account. Please try again.");
  }
}

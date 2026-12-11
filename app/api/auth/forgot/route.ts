import { msg } from "@/lib/msg";
import { logActivity } from "@/lib/activity";
import { clientIp, fail, findCustomer, limited, makeLinkToken, sameOriginJson, updateAccount } from "@/lib/accounts";
import { resetEmail, siteUrl } from "@/lib/emails";
import { body, err, ok } from "@/lib/http";
import { mailEnabled, sendMail } from "@/lib/mail";
import { isDesktop } from "@/lib/studio-access";

/**
 * "Forgot password": email a one-time reset link, or, while email is not set
 * up, show the request on the admin page (the owner then sends a link). Always
 * answers the same
 * way, so it cannot be used to find out which emails have accounts.
 */
export async function POST(req: Request) {
  if (isDesktop()) return err(404, "Reset your password on the website.");
  if (!sameOriginJson(req)) return err(400, "Bad request.");
  const mail = await mailEnabled();
  const ip = "forgot:" + clientIp(req);
  if (limited(ip, 5)) return err(429, msg("Too many requests. Wait 15 minutes and try again."));
  fail(ip);
  const email = String((await body<{ email: string }>(req)).email ?? "").trim().toLowerCase();
  // At most 3 reset emails to one address per 15 minutes, whoever asks.
  const to = "forgot-to:" + email;
  const a = email && !limited(to, 3) ? await findCustomer(email) : null;
  if (a) {
    fail(to);
    if (!mail) {
      await updateAccount(a.id, (x) => {
        x.resetAsked = new Date().toISOString();
        return true;
      });
      await logActivity(req, a, "Asked for a new password");
      return ok({ sent: false });
    }
    await logActivity(req, a, "Password reset email requested");
    const url = `${await siteUrl()}/reset?token=${encodeURIComponent(await makeLinkToken("reset", a, 1))}`;
    void sendMail(resetEmail(a, url));
  }
  return ok({ sent: mail });
}

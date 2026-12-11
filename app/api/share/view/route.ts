/**
 * Public side of a customer approval link (no account needed; the random
 * token in the link is the only key).
 *
 *   GET  ?t=<token>                          the shared project
 *   POST { t, seen, status, name, comment }  approve, or ask for changes;
 *        `seen` is the updatedAt of the version on the customer's screen
 *        (409 when a newer one was shared meanwhile)
 */
import { msg } from "@/lib/msg";
import { clientIp, fail, getAccount, limited, sameOriginJson } from "@/lib/accounts";
import { logActivity } from "@/lib/activity";
import { shareAnswerEmail, siteUrl } from "@/lib/emails";
import { body as readBody, err, ok } from "@/lib/http";
import { sendMail } from "@/lib/mail";
import { answer, getShare, publicShare, saveShare, TOKEN, withShareLock } from "@/lib/shares";

const robots = { "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get("t") ?? "";
  const ip = "share-view:" + clientIp(req);
  if (limited(ip, 60)) return err(429, "Too many tries. Wait a few minutes and open the link again.");
  try {
    const s = TOKEN.test(t) ? await getShare(t) : null;
    if (!s) {
      fail(ip);
      return err(404, msg("This link is not valid any more. Ask your fabricator for a new one."));
    }
    return ok(publicShare(s), robots);
  } catch (e) {
    console.error(e);
    return err(503, msg("The project could not be loaded. Please try again."));
  }
}

export async function POST(req: Request) {
  if (!sameOriginJson(req)) return err(403, "Forbidden.");
  const ip = "share-answer:" + clientIp(req);
  if (limited(ip, 20)) return err(429, "Too many answers. Wait a few minutes and try again.");
  fail(ip);
  const b = await readBody<{ t: string; seen: string; status: string; name: string; comment: string }>(req);
  const t = String(b.t ?? "");
  try {
    const next = await withShareLock(t, async () => {
      const s = TOKEN.test(t) ? await getShare(t) : null;
      if (!s) return err(404, msg("This link is not valid any more. Ask your fabricator for a new one."));
      // The answer counts only for the version the customer was looking at.
      if (b.seen !== s.updatedAt) return err(409, "Your fabricator has updated this project. Reload the page, check the new version and answer again.");
      const r = answer(s, b.status, b.name, b.comment);
      if (typeof r === "string") return err(400, r);
      await saveShare(r);
      return r;
    });
    if (next instanceof Response) return next;
    const a = next.answers.at(-1)!;
    const account = next.accountId ? await getAccount(next.accountId) : null;
    if (account) {
      const label = a.status === "approved" ? "Customer approved a project" : "Customer asked for changes";
      await logActivity(req, account, label, { detail: `${next.project.name} · ${a.name}${a.comment ? ": " + a.comment : ""}`.slice(0, 300) });
      const url = `${(await siteUrl()) || new URL(req.url).origin}/share?t=${next.token}`;
      await sendMail(shareAnswerEmail(account, next.project.name, a.status, a.name, a.comment, url));
    }
    return ok(publicShare(next), robots);
  } catch (e) {
    console.error(e);
    return err(503, msg("Your answer could not be saved. Please try again."));
  }
}

/**
 * Card payment with POK (see lib/pok.ts).
 * GET                              → { enabled } (is card payment set up?)
 * POST { plan }                    → { url } POK's payment page for this plan
 * POST { action: "check", ref }    → { state, account? } after POK sends the customer back
 */
import { msg } from "@/lib/msg";
import { logActivity } from "@/lib/activity";
import { clientIp, currentSession, fail, limited, publicAccount, sameOriginJson } from "@/lib/accounts";
import { siteUrl } from "@/lib/emails";
import { body, err, ok } from "@/lib/http";
import { planById } from "@/lib/plans";
import { PokError, pokEnabledFor, settle, startPayment } from "@/lib/pok";
import { isDesktop } from "@/lib/studio-access";

export async function GET(req: Request) {
  if (isDesktop()) return ok({ enabled: false });
  const s = await currentSession(req);
  return ok({ enabled: (await pokEnabledFor(s?.account ?? null)) && !!(await siteUrl()) });
}

export async function POST(req: Request) {
  if (isDesktop()) return err(404, "Not available.");
  if (!sameOriginJson(req)) return err(400, "Bad request.");
  const s = await currentSession(req);
  if (!s) return err(401, "Sign in first.");
  const b = await body<{ action: string; plan: string; ref: string }>(req);
  const key = "pay:" + s.account.id + ":" + clientIp(req);
  if (limited(key, 20)) return err(429, msg("Too many requests. Wait 15 minutes and try again."));
  fail(key);
  try {
    if (b.action === "check") {
      const r = await settle(String(b.ref ?? ""), s.account.id);
      if (r.state === "paid" && r.account) {
        const plan = planById(r.account.payments.at(-1)?.plan);
        await logActivity(req, s.account, "Paid by card (POK)", { detail: plan ? `${plan.id} · €${plan.price}` : undefined });
      }
      return ok({ state: r.state, account: r.account ? publicAccount(r.account, s.sessionId) : undefined });
    }
    const site = await siteUrl();
    if (!site) return err(503, msg("Card payment is not available yet."));
    const { url } = await startPayment(s.account, b.plan, site);
    return ok({ url });
  } catch (e) {
    console.error("[pok]", e instanceof Error ? e.message : e);
    if (e instanceof PokError && /Unknown plan/.test(e.message)) return err(400, msg("Choose a plan."));
    if (e instanceof PokError && /not available yet/.test(e.message)) return err(503, msg("Card payment is not available yet."));
    return err(502, msg("The card payment could not be started. Try again in a minute, or pay by bank transfer."));
  }
}

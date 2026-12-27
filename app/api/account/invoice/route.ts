/**
 * GET ?order=<payment id>  → the fiscal invoice PDF of one of your card payments
 * (fetched from fature.al, see lib/fature.ts). An invoice that could not be
 * issued at payment time is tried again here, within RETRY_HOURS of the payment.
 */
import { msg } from "@/lib/msg";
import { currentSession } from "@/lib/accounts";
import { err } from "@/lib/http";
import { invoicePdf, invoiceQuietly, RETRY_HOURS } from "@/lib/fature";

export async function GET(req: Request) {
  const s = await currentSession(req);
  if (!s) return err(401, "Sign in first.");
  const order = new URL(req.url).searchParams.get("order") ?? "";
  const p = s.account.payments.find((x) => x.orderId === order);
  if (!p) return err(404, "Not found.");
  let inv = p.invoice;
  if ((!inv?.id || !inv.fic) && Date.now() - Date.parse(p.at) < RETRY_HOURS * 3600e3) inv = (await invoiceQuietly(s.account.id, order)) ?? inv;
  const pdf = inv?.id ? await invoicePdf(inv) : null;
  return pdf ?? err(503, msg("The invoice is not ready yet. Try again in a few minutes."));
}

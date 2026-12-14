/**
 * POK calls this when an order changes. POK webhooks are not signed, so the
 * body is ignored: we look the order up at POK ourselves (lib/pok.ts settle).
 */
import { clientIp, fail, limited } from "@/lib/accounts";
import { ok } from "@/lib/http";
import { settle } from "@/lib/pok";

async function handle(req: Request) {
  const ip = "pok-hook:" + clientIp(req);
  if (limited(ip, 60)) return ok({ received: true });
  fail(ip);
  const ref = new URL(req.url).searchParams.get("ref") ?? "";
  try {
    await settle(ref);
  } catch (e) {
    console.error("[pok webhook]", e instanceof Error ? e.message : e);
  }
  return ok({ received: true });
}
export const POST = handle;
export const GET = handle;

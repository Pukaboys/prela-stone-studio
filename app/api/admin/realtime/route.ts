import { adminAccess } from "@/lib/admin";
import { realtime } from "@/lib/ga-realtime";
import { err, ok } from "@/lib/http";

/**
 * Owner only: website visitors right now, from Google Analytics.
 * GET → { configured: false } while GA_SERVICE_ACCOUNT is unset, else the live numbers.
 */
export async function GET(req: Request) {
  const me = await adminAccess(req);
  if (me instanceof Response) return me;
  try {
    return ok((await realtime()) ?? { configured: false });
  } catch (e) {
    return err(502, e instanceof Error ? e.message : String(e));
  }
}

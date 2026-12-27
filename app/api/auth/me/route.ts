import { currentSession, ownerStatus, publicAccount } from "@/lib/accounts";
import { siteUrl } from "@/lib/emails";
import { invoicesSoon } from "@/lib/fature";
import { ok } from "@/lib/http";
import { mailEnabled } from "@/lib/mail";
import { remindersSoon } from "@/lib/reminders";
import { isDesktop } from "@/lib/studio-access";
import { teamInfo } from "@/lib/teams";

/** The signed-in account (or null), whether this is the desktop app, and whether email works. */
export async function GET(req: Request) {
  if (isDesktop()) return ok({ desktop: true, account: null });
  // Site traffic keeps the reminder emails going (at most one run per hour).
  remindersSoon(await siteUrl());
  // …and retries fiscal invoices fature.al could not issue at payment time (every 15 minutes at most).
  invoicesSoon();
  const s = await currentSession(req);
  return ok({
    desktop: false,
    account: s ? publicAccount(s.account, s.sessionId) : null,
    // Team members work under the team holder's licence.
    team: s ? await teamInfo(s.account) : null,
    // ADMIN_EMAIL matches but is not proven yet (confirm it to open the admin page).
    ownerPending: s ? (await ownerStatus(s.account)) === "pending" : false,
    mail: await mailEnabled(),
  });
}

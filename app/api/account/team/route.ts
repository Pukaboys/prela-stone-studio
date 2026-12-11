/**
 * Team (My account → Team).
 *   GET                                  team info
 *   POST { action: "add" | "remove", email }   holder: invite / remove people
 *   POST { action: "accept" | "decline", team }   answer an invitation
 *   POST { action: "leave" }             member: leave the team
 */
import { currentAccount, sameOriginJson } from "@/lib/accounts";
import { logActivity } from "@/lib/activity";
import { body as readBody, err, ok } from "@/lib/http";
import { acceptInvite, addMember, declineInvite, removeMember, TeamError, teamInfo, teamLeader } from "@/lib/teams";

export async function GET(req: Request) {
  const a = await currentAccount(req);
  if (!a) return err(401, "Sign in first.");
  return ok(await teamInfo(a));
}

export async function POST(req: Request) {
  if (!sameOriginJson(req)) return err(403, "Forbidden.");
  const a = await currentAccount(req);
  if (!a) return err(401, "Sign in first.");
  const b = await readBody<{ action: string; email: string; team: string }>(req);
  try {
    if (b.action === "add") {
      await addMember(a.id, String(b.email ?? ""));
      await logActivity(req, a, "Team invitation sent", { detail: String(b.email ?? "").slice(0, 120) });
    } else if (b.action === "remove") {
      await removeMember(a.id, String(b.email ?? ""));
      await logActivity(req, a, "Team member removed", { detail: String(b.email ?? "").slice(0, 120) });
    } else if (b.action === "accept") {
      const leader = await acceptInvite(a, String(b.team ?? ""));
      await logActivity(req, leader, "Team member joined", { detail: a.email });
    } else if (b.action === "decline") {
      const leader = await declineInvite(a, String(b.team ?? ""));
      await logActivity(req, leader, "Team invitation declined", { detail: a.email });
    } else if (b.action === "leave") {
      const leader = await teamLeader(a);
      if (!leader) return err(400, "You are not in a team.");
      await removeMember(leader.id, a.email);
      await logActivity(req, leader, "Team member left", { detail: a.email });
    } else return err(400, "Unknown action.");
    return ok(await teamInfo((await currentAccount(req)) ?? a));
  } catch (e) {
    if (e instanceof TeamError) return err(400, e.message);
    console.error(e);
    return err(503, "Could not change the team. Please try again.");
  }
}

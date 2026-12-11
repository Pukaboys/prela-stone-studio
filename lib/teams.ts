/**
 * Teams: an account holder lets other people (their own accounts, by email)
 * work in the same studio. Members see and change the holder's projects,
 * photos, customers and stock, under the holder's licence.
 *
 *   accounts/<id>.json              holder: team.members [{ email, addedAt }]
 *   team-members/<sha256(email)>.json   { leaderId }: which team an email belongs to
 *   team-invites/<sha256(email)>.json   { leaderIds }: teams that invited an email
 *
 * Adding someone only invites them (pending: true, the seat is kept free for
 * them). They join when they accept on their own account page; until then
 * nothing changes for them.
 *
 * Membership counts only while the holder's list still has the email, so
 * removing someone takes effect at their next request. Seats (holder
 * included) come from the plan; members use the website studio (the desktop
 * app activates with the holder's account).
 */
import { msg } from "@/lib/msg";
import { getAccount, licenceStatus, normaliseEmail, updateAccount, withAccountLock, validEmail, type Account } from "@/lib/accounts";
import { planById, TRIAL_SEATS } from "@/lib/plans";
import { getStore } from "@/lib/storage";

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const emailHash = async (email: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(normaliseEmail(email))));
const memberKey = async (email: string) => `team-members/${await emailHash(email)}.json`;
const inviteKey = async (email: string) => `team-invites/${await emailHash(email)}.json`;
/** Oldest invitations drop off, so nobody can pile them up on one person. */
const MAX_INVITES = 20;

export const seatsOf = (a: Account) => (a.licence.plan === "trial" ? TRIAL_SEATS : (planById(a.licence.plan)?.seats ?? 1));
/** Everyone holding a seat: people who joined and open invitations. */
export const membersOf = (a: Account) => a.team?.members ?? [];
const joined = (a: Account, email: string) => membersOf(a).some((m) => m.email === email && !m.pending);

async function leaderIdFor(email: string): Promise<string | null> {
  const o = await (await getStore()).get(await memberKey(email));
  if (!o) return null;
  try {
    return (JSON.parse(await new Response(o.body as BodyInit).text()) as { leaderId?: string }).leaderId ?? null;
  } catch {
    return null;
  }
}

/** The account whose studio this account works in, when it is a team member. */
export async function teamLeader(a: Account): Promise<Account | null> {
  const id = await leaderIdFor(a.email);
  if (!id || id === a.id) return null;
  const leader = await getAccount(id);
  const email = normaliseEmail(a.email);
  return leader && joined(leader, email) ? leader : null;
}

async function inviteIds(email: string): Promise<string[]> {
  const o = await (await getStore()).get(await inviteKey(email));
  if (!o) return [];
  try {
    const v = (JSON.parse(await new Response(o.body as BodyInit).text()) as { leaderIds?: unknown }).leaderIds;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
const changeInvites = (email: string, change: (ids: string[]) => string[]) =>
  withAccountLock("team-invites:" + email, async () => {
    const before = await inviteIds(email);
    const after = change(before);
    const store = await getStore();
    if (after.length) await store.put(await inviteKey(email), JSON.stringify({ leaderIds: after.slice(-MAX_INVITES) }), "application/json");
    else if (before.length) await store.remove(await inviteKey(email));
  });

/** Teams that invited this person and are waiting for an answer. */
async function invitesFor(a: Account): Promise<Account[]> {
  const email = normaliseEmail(a.email);
  const leaders = await Promise.all((await inviteIds(email)).map((id) => getAccount(id)));
  return leaders.filter((l): l is Account => !!l && l.id !== a.id && membersOf(l).some((m) => m.email === email && m.pending));
}

export class TeamError extends Error {}

/** Invite someone; they join with acceptInvite. */
export async function addMember(leaderId: string, rawEmail: string) {
  const email = normaliseEmail(rawEmail);
  if (!validEmail(email)) throw new TeamError(msg("Enter a valid email address."));
  const leader = await getAccount(leaderId);
  if (!leader) throw new TeamError("Account not found.");
  if (await teamLeader(leader)) throw new TeamError(msg("You are a member of another team. Leave it before adding your own members."));
  if (email === normaliseEmail(leader.email)) throw new TeamError(msg("That is your own email."));
  const other = await leaderIdFor(email);
  if (other && other !== leaderId) {
    const otherLeader = await getAccount(other);
    if (otherLeader && joined(otherLeader, email)) throw new TeamError(msg("This person is already in another team."));
  }
  let error = "";
  const updated = await updateAccount(leaderId, (a) => {
    const members = membersOf(a);
    if (members.some((m) => m.email === email)) {
      error = msg("Already in your team or invited.");
      return false;
    }
    if (members.length + 1 >= seatsOf(a)) {
      error = `Your plan includes ${seatsOf(a)} people (you included). Contact us for more seats.`;
      return false;
    }
    a.team = { members: [...members, { email, addedAt: new Date().toISOString(), pending: true }] };
  });
  if (error) throw new TeamError(error);
  await changeInvites(email, (ids) => [...ids.filter((id) => id !== leaderId), leaderId]);
  return updated!;
}

/** The invited person joins the team: from now on they work in that studio. */
export async function acceptInvite(a: Account, leaderId: string): Promise<Account> {
  const email = normaliseEmail(a.email);
  if (a.emailVerified === false) throw new TeamError(msg("Confirm your email address first: open the link we sent you."));
  return withAccountLock("team-join:" + email, async () => {
    if (await teamLeader(a)) throw new TeamError(msg("You are already in a team. Leave it first."));
    if (membersOf(a).length) throw new TeamError(msg("You have your own team. Remove your members and invitations first."));
    const leader = (await invitesFor(a)).find((l) => l.id === leaderId);
    if (!leader) throw new TeamError(msg("This invitation is no longer open."));
    await (await getStore()).put(await memberKey(email), JSON.stringify({ leaderId }), "application/json");
    let found = false;
    const updated = await updateAccount(leaderId, (l) => {
      const m = membersOf(l).find((x) => x.email === email);
      if (!m) return false;
      found = true;
      delete m.pending;
      m.addedAt = new Date().toISOString();
    });
    if (!updated || !found) throw new TeamError(msg("This invitation is no longer open."));
    await changeInvites(email, (ids) => ids.filter((id) => id !== leaderId));
    return updated;
  });
}

export async function declineInvite(a: Account, leaderId: string): Promise<Account> {
  const leader = (await invitesFor(a)).find((l) => l.id === leaderId);
  if (!leader) throw new TeamError(msg("This invitation is no longer open."));
  await removeMember(leaderId, a.email);
  return leader;
}

export async function removeMember(leaderId: string, rawEmail: string) {
  const email = normaliseEmail(rawEmail);
  const updated = await updateAccount(leaderId, (a) => {
    const members = membersOf(a);
    if (!members.some((m) => m.email === email)) return false;
    a.team = { members: members.filter((m) => m.email !== email) };
  });
  if ((await leaderIdFor(email)) === leaderId) await (await getStore()).remove(await memberKey(email));
  await changeInvites(email, (ids) => ids.filter((id) => id !== leaderId));
  return updated;
}

/** What the account page and the studio gate show about the team. */
export async function teamInfo(a: Account) {
  const leader = await teamLeader(a);
  if (leader) return { role: "member" as const, leaderEmail: leader.email, leaderName: leader.name ?? "", licence: licenceStatus(leader), members: [], invites: [], seats: seatsOf(leader) };
  const invites = (await invitesFor(a)).map((l) => ({ id: l.id, email: l.email, name: l.name ?? "" }));
  return { role: "holder" as const, leaderEmail: a.email, leaderName: a.name ?? "", licence: licenceStatus(a), members: membersOf(a), invites, seats: seatsOf(a) };
}
export type TeamInfo = Awaited<ReturnType<typeof teamInfo>>;

"use client";
/** My account → Team: add people who work in your studio, or leave a team. */
import { useEffect, useState } from "react";
import type { TeamInfo } from "@/lib/teams";
import Rich from "@/components/site/rich";
import { locale, msg, useLang, useT } from "@/lib/i18n";

async function call(body?: object) {
  const r = await fetch("/api/account/team", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const json = (await r.json().catch(() => ({}))) as TeamInfo & { error?: string };
  if (!r.ok) throw new Error(json.error ?? msg("Something went wrong. Please try again."));
  return json;
}

export default function TeamCard({ onError, onDone }: { onError: (text: string) => void; onDone: (text: string) => void }) {
  const t = useT();
  const lang = useLang();
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(locale(lang), { day: "numeric", month: "long", year: "numeric" });
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call()
      .then(setTeam)
      .catch(() => setTeam(null));
  }, []);
  if (!team) return null;

  const run = async (body: object, done: string) => {
    setBusy(true);
    try {
      setTeam(await call(body));
      onDone(done);
      return true;
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (team.role === "member")
    return (
      <section className="account-card" id="team">
        <h2>{t("Team")}</h2>
        <p>
          <Rich
            text={t("You work in the studio of <b>{name}</b> ({email}). You see and change their projects, customers and stock, under their licence.", {
              name: team.leaderName || team.leaderEmail,
              email: team.leaderEmail,
            })}
          />{" "}
          {team.licence.active ? t("Licence days left: {n}.", { n: team.licence.daysLeft }) : t("The licence has ended.")}
        </p>
        <div>
          <button
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => confirm(t("Leave this team? You will work in your own studio again.")) && run({ action: "leave" }, t("You left the team."))}
          >
            {t("Leave team")}
          </button>
        </div>
      </section>
    );

  const invites = team.invites.map((i) => (
    <div className="team-invite" key={i.id}>
      <p>
        <Rich
          text={t(
            "<b>{name}</b> ({email}) invites you to work in their studio. If you accept, you see and change <b>their</b> projects, and everything you save goes to their studio. Your own projects are kept and come back when you leave the team. Accept only if you know this person.",
            { name: i.name || i.email, email: i.email },
          )}
        />
      </p>
      <div>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run({ action: "accept", team: i.id }, t("You joined the team of {name}.", { name: i.name || i.email }))}>
          {t("Accept")}
        </button>{" "}
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run({ action: "decline", team: i.id }, t("Invitation declined."))}>
          {t("Decline")}
        </button>
      </div>
    </div>
  ));
  const free = team.seats - 1 - team.members.length;
  return (
    <section className="account-card" id="team">
      <h2>
        {t("Team ({n} of {max} people)", { n: team.members.length + 1, max: team.seats })}
      </h2>
      {invites}
      <p className="muted">
        {t("People you invite work in your studio with their own sign-in: they see and change your projects, customers and stock. They need a free account with the same email, and accept your invitation under My account → Team.")}
      </p>
      {team.members.length > 0 && (
        <ul className="device-list">
          {team.members.map((m) => (
            <li key={m.email}>
              <span>
                <b>{m.email}</b>
                <small>{m.pending ? t("Invited, waiting for their answer") : t("Joined {date}", { date: fmtDate(m.addedAt) })}</small>
              </span>
              <button
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => confirm(m.pending ? t("Cancel the invitation of {email}?", { email: m.email }) : t("Remove {email} from your team?", { email: m.email })) && run({ action: "remove", email: m.email }, t("{email} was removed.", { email: m.email }))}
              >
                {t("Remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {free > 0 ? (
        <form
          className="team-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run({ action: "add", email }, t("{email} is invited. Ask them to sign in and accept under My account → Team.", { email }))) setEmail("");
          }}
        >
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@example.com" aria-label={t("Email of the person to invite")} />
          <button className="btn btn-primary btn-sm" disabled={busy}>
            {t("Invite")}
          </button>
        </form>
      ) : (
        <p className="muted">{t("All seats are used. Contact us for a plan with more people.")}</p>
      )}
    </section>
  );
}

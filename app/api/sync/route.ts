/**
 * Desktop <-> website sync (desktop app only).
 *
 * The desktop app's local server talks to the website on the user's behalf,
 * using this computer's signed licence ("Authorization: Licence <token>"), so
 * no password is needed and it does not take one of the account's browser
 * places. Projects travel with their slab photos; the project ID is kept, so
 * uploading again updates the same copy. When the other side has changes
 * that were not synced, the answer is 409 { conflict } until `force` is sent.
 *
 * Disabled unless JEO_DESKTOP=1 (set by the desktop app), so the public
 * website cannot be used to make requests to other servers.
 */
import { verifyLicence } from "@/lib/licence-token";
import { desktopForbidden, desktopRequestOk, localLicence } from "@/lib/studio-access";
import { body as readBody } from "@/lib/http";
import { SyncConflict, link, pullProject, pushProject, remote, syncAvailable as available } from "@/lib/desktop-sync";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  if (!available()) return json({ available: false });
  if (!desktopRequestOk(req)) return desktopForbidden();
  const s = await link();
  const email = s ? ((await verifyLicence(s.token))?.email ?? null) : null;
  return json({ available: true, connected: !!s, url: s?.url ?? null, email });
}

export async function POST(req: Request) {
  if (!available()) return json({ error: "Sync is only available in the desktop app." }, 404);
  if (!desktopRequestOk(req)) return desktopForbidden();
  try {
    const body = await readBody<{ action: string; id: string; force: boolean }>(req);
    const s = await link();
    if (!s) return json({ error: "Sign in to the app with your account first." }, 400);
    if (!(await localLicence()).ok) return json({ error: "Limited mode: renew your licence or connect to the internet to sync." }, 402);

    if (body.action === "list") return json(await (await remote(s, "/api/projects")).json());

    const id = String(body.id ?? "");
    if (!/^[a-zA-Z0-9-]+$/.test(id)) return json({ error: "Invalid project." }, 400);

    if (body.action === "push") return json({ ok: true, ...(await pushProject(s, id, body.force === true)) });
    if (body.action === "pull") return json({ ok: true, ...(await pullProject(s, id, body.force === true)) });
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    if (e instanceof SyncConflict) return json({ conflict: true, error: e.message }, 409);
    return json({ error: e instanceof Error ? e.message : String(e) }, 502);
  }
}

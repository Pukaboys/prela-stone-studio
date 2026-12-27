/**
 * The studio's side of customer approval links (see lib/shares.ts).
 *
 *   GET    ?projectId=  the project's link and the customer's answers (or null)
 *   POST   { projectId, showPrice, showPieces, firm, message }  share the saved project (again)
 *   DELETE ?projectId=  stop sharing
 *
 * Links live on the website. In the desktop app the local server first
 * uploads the project (Website sync), then asks the website, using this
 * computer's licence.
 */
import { msg } from "@/lib/msg";
import { logActivity } from "@/lib/activity";
import { siteUrl } from "@/lib/emails";
import { body as readBody, err, ok } from "@/lib/http";
import { validProject, type Project } from "@/lib/model";
import { link, pushProject, remote } from "@/lib/desktop-sync";
import { removeShare, shareOf, shareProject, shareSummary, type Share, type ShareOptions } from "@/lib/shares";
import { getStore } from "@/lib/storage";
import { desktopForbidden, desktopRequestOk, isDesktop, localLicence, requireStudio } from "@/lib/studio-access";

const ID = /^[a-zA-Z0-9-]+$/;
type Body = ShareOptions & { projectId: string };

async function linkUrl(req: Request, s: Share) {
  const base = (await siteUrl()) || new URL(req.url).origin;
  return `${base}/share?t=${s.token}`;
}

/** Desktop app: the same calls, forwarded to the website account. */
async function desktop(req: Request): Promise<Response> {
  if (!desktopRequestOk(req)) return desktopForbidden();
  try {
    const s = await link();
    if (!s) return err(400, "Sign in to the app with your account to share projects with customers.");
    const b = req.method === "POST" ? await readBody<Body>(req) : null;
    const projectId = b ? String(b.projectId ?? "") : (new URL(req.url).searchParams.get("projectId") ?? "");
    if (!ID.test(projectId)) return err(400, "Save the project first.");
    if (req.method !== "GET" && !(await localLicence()).ok) return err(402, "Limited mode: renew your licence or connect to the internet to share.");
    if (b) {
      await pushProject(s, projectId);
      const res = await remote(s, "/api/share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
      return ok(await res.json());
    }
    const res = await remote(s, "/api/share?projectId=" + projectId, { method: req.method });
    return ok(await res.json());
  } catch (e) {
    return err(502, e instanceof Error ? e.message : String(e));
  }
}

export async function GET(req: Request) {
  if (isDesktop()) return desktop(req);
  const access = await requireStudio(req);
  if (access instanceof Response) return access;
  const projectId = new URL(req.url).searchParams.get("projectId") ?? "";
  if (!ID.test(projectId)) return err(400, "Invalid project.");
  try {
    const s = await shareOf(access.prefix, projectId);
    return ok({ share: s ? shareSummary(s, await linkUrl(req, s)) : null });
  } catch (e) {
    console.error(e);
    return err(503, "Could not load the customer link. Please try again.");
  }
}

export async function POST(req: Request) {
  if (isDesktop()) return desktop(req);
  const access = await requireStudio(req);
  if (access instanceof Response) return access;
  const b = await readBody<Body>(req);
  const projectId = String(b.projectId ?? "");
  if (!ID.test(projectId)) return err(400, "Save the project first.");
  try {
    const obj = await (await getStore()).get(`${access.prefix}projects/${projectId}.json`);
    if (!obj) return err(404, "Save the project first.");
    const project = JSON.parse(await new Response(obj.body as BodyInit).text()) as Project;
    if (!validProject(project)) return err(400, "The saved project could not be read.");
    if (!project.pieces.length) return err(400, "Add pieces before sharing the project.");
    if (project.pieces.some((p) => !project.slabs.some((s) => s.id === p.slab))) return err(400, msg("Add a slab and place every piece on it before sharing the project."));
    project.id = projectId;
    const s = await shareProject(access.prefix, access.account?.id ?? null, project, {
      ...b,
      showPrice: typeof b.showPrice === "boolean" ? b.showPrice : undefined,
      showPieces: typeof b.showPieces === "boolean" ? b.showPieces : undefined,
    });
    if (access.account) await logActivity(req, access.account, "Customer approval link shared", { detail: project.name.slice(0, 100) });
    return ok({ share: shareSummary(s, await linkUrl(req, s)) });
  } catch (e) {
    console.error(e);
    return err(503, "Could not create the customer link. Please try again.");
  }
}

export async function DELETE(req: Request) {
  if (isDesktop()) return desktop(req);
  const access = await requireStudio(req);
  if (access instanceof Response) return access;
  const projectId = new URL(req.url).searchParams.get("projectId") ?? "";
  if (!ID.test(projectId)) return err(400, "Invalid project.");
  try {
    await removeShare(access.prefix, projectId);
    return ok({ share: null });
  } catch (e) {
    console.error(e);
    return err(503, "Could not stop sharing. Please try again.");
  }
}

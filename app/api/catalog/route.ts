/** Material price catalog and default labour prices (Office → Catalog). */
import { body as readBody, err, ok } from "@/lib/http";
import { cleanCatalog, getCatalog, putCatalog } from "@/lib/office";
import { requireStudio } from "@/lib/studio-access";

export async function GET(req: Request) {
  const access = await requireStudio(req);
  if (access instanceof Response) return access;
  try {
    return ok(await getCatalog(access.prefix));
  } catch (e) {
    console.error(e);
    return err(503, "Could not load the catalog. Please try again.");
  }
}

export async function POST(req: Request) {
  const access = await requireStudio(req);
  if (access instanceof Response) return access;
  try {
    const c = cleanCatalog(await readBody(req));
    await putCatalog(access.prefix, c);
    return ok(c);
  } catch (e) {
    console.error(e);
    return err(503, "Could not save the catalog. Please try again.");
  }
}

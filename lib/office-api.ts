/**
 * Shared handlers for the office record APIs (/api/customers, /api/stock):
 *   GET            all records (newest change first)
 *   POST {…}       create, or update when the body has the id of an existing record
 *   DELETE ?id=    remove
 * Same access as projects (signed-in account with a licence, or the desktop app).
 */
import { body as readBody, err, ok } from "@/lib/http";
import { countRecords, getRecord, LIMITS, listRecords, putRecord, removeRecord, type Kind } from "@/lib/office";
import { requireStudio } from "@/lib/studio-access";

type Clean<T> = (raw: unknown, old: T | null) => T | string;

export function officeRoutes<T extends { id: string; updatedAt: string }>(kind: Kind, clean: Clean<T>) {
  const max = kind === "customers" ? LIMITS.customers : LIMITS.stock;
  return {
    async GET(req: Request) {
      const access = await requireStudio(req);
      if (access instanceof Response) return access;
      try {
        const all = await listRecords<T>(access.prefix, kind);
        return ok(all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      } catch (e) {
        console.error(e);
        return err(503, "Could not load. Please try again.");
      }
    },
    async POST(req: Request) {
      const access = await requireStudio(req);
      if (access instanceof Response) return access;
      try {
        const raw = await readBody<Record<string, unknown>>(req);
        const id = typeof raw.id === "string" ? raw.id : "";
        const old = id ? await getRecord<T>(access.prefix, kind, id) : null;
        if (id && !old) return err(404, "This record no longer exists. Reload the page.");
        if (!old && (await countRecords(access.prefix, kind)) >= max) return err(507, `You have reached ${max} records. Delete old ones first.`);
        const rec = clean(raw, old);
        if (typeof rec === "string") return err(400, rec);
        await putRecord(access.prefix, kind, rec);
        return ok(rec);
      } catch (e) {
        console.error(e);
        return err(503, "Could not save. Please try again.");
      }
    },
    async DELETE(req: Request) {
      const access = await requireStudio(req);
      if (access instanceof Response) return access;
      try {
        await removeRecord(access.prefix, kind, new URL(req.url).searchParams.get("id") ?? "");
        return ok({ ok: true });
      } catch (e) {
        console.error(e);
        return err(503, "Could not delete. Please try again.");
      }
    },
  };
}

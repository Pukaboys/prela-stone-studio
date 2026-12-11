import { msg } from "@/lib/msg";
import { logActivity } from "@/lib/activity";
import { JOB_STATUSES, SAFE_ID, validProject, type Project } from "@/lib/model";
import { TooLarge, readText } from "@/lib/http";
import { quotaFull, requireStudio } from "@/lib/studio-access";
import { getStore } from "@/lib/storage";

const ID = /^[a-zA-Z0-9-]+$/;
/** Website sync from the desktop app (signs requests with the computer's licence). */
const fromDesktop = (req: Request) => (req.headers.get("authorization") ?? "").startsWith("Licence ");
const MAX_CHARS = 500_000;

/** Listed without opening each project (Office → Orders). */
const meta = (p: Project) => ({ name: p.name, status: p.status ?? "quote", customerId: p.customerId ?? "", due: p.due ?? "" });

export async function GET(req: Request) {
  try {
    const access = await requireStudio(req);
    if (access instanceof Response) return access;
    const { prefix } = access;
    const store = await getStore();
    const query = new URL(req.url).searchParams, id = query.get("id");
    if (id) {
      if (!ID.test(id)) return new Response("Invalid project", { status: 400 });
      const obj = await store.get(prefix + "projects/" + id + ".json");
      if (!obj) return new Response("Project not found", { status: 404 });
      // check=1: the app only compares versions.
      if (fromDesktop(req) && access.account && !query.has("check")) await logActivity(req, access.account, "Project downloaded to the desktop app", { device: "Desktop app", detail: id });
      return new Response(obj.body as BodyInit, {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    const list = await store.list(prefix + "projects/");
    return Response.json(
      list
        .filter((o) => o.key.endsWith(".json"))
        .map((o) => ({
          id: o.key.slice((prefix + "projects/").length, -".json".length),
          name: o.meta.name || "Untitled",
          updated: o.uploaded,
          status: o.meta.status || "quote",
          customerId: o.meta.customerId || "",
          due: o.meta.due || "",
        }))
        .sort((a, b) => b.updated.getTime() - a.updated.getTime()),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error(e);
    return new Response(msg("Could not load projects. Please try again."), { status: 503 });
  }
}

export async function POST(req: Request) {
  try {
    const access = await requireStudio(req);
    if (access instanceof Response) return access;
    const { prefix } = access;
    // Read at most 4 bytes per allowed character (UTF-8), then check characters.
    const raw = await readText(req, MAX_CHARS * 4);
    if (raw.length > MAX_CHARS) return new Response("Project too large", { status: 413 });
    const p = JSON.parse(raw);
    if (!validProject(p)) return new Response("Invalid project data", { status: 400 });
    const id = p.id || crypto.randomUUID();
    if (!ID.test(id)) return new Response("Invalid project ID", { status: 400 });
    const store = await getStore();
    const existing = await store.get(prefix + "projects/" + id + ".json");
    if (!existing) {
      const full = await quotaFull(access, "projects");
      if (full) return full;
    } else {
      // Order details belong to the Office (PATCH): a studio save from an
      // older copy must not undo a status or customer changed meanwhile.
      try {
        const old = JSON.parse(await new Response(existing.body as BodyInit).text()) as Project;
        for (const k of ["customerId", "status", "due", "notes"] as const) {
          const rec = p as Record<string, unknown>;
          if (old[k] === undefined) delete rec[k];
          else rec[k] = old[k];
        }
      } catch {
        // Unreadable old copy: keep what was sent.
      }
    }
    p.id = id;
    await store.put(prefix + "projects/" + id + ".json", JSON.stringify(p), "application/json", meta(p));
    if (fromDesktop(req) && access.account)
      await logActivity(req, access.account, "Project uploaded from the desktop app", { device: "Desktop app", detail: String(p.name || "Untitled").slice(0, 100) });
    return Response.json({ id });
  } catch (e) {
    if (e instanceof TooLarge) return new Response("Project too large", { status: 413 });
    if (e instanceof SyntaxError) return new Response("Invalid project data", { status: 400 });
    console.error(e);
    return new Response(msg("Could not save. Your work is still open; please try again."), {
      status: 503,
    });
  }
}

/** Office: change a job's order details (status, customer, due date, notes) without opening it. */
export async function PATCH(req: Request) {
  try {
    const access = await requireStudio(req);
    if (access instanceof Response) return access;
    const b = JSON.parse(await readText(req, 16_000)) as Record<string, unknown>;
    const id = String(b.id ?? "");
    if (!ID.test(id)) return new Response("Invalid project", { status: 400 });
    const store = await getStore();
    const key = access.prefix + "projects/" + id + ".json";
    const obj = await store.get(key);
    if (!obj) return new Response("Project not found", { status: 404 });
    const p = JSON.parse(await new Response(obj.body as BodyInit).text()) as Project;
    if ("status" in b) {
      if (!JOB_STATUSES.includes(b.status as Project["status"] & string)) return new Response("Invalid status", { status: 400 });
      p.status = b.status as Project["status"];
    }
    if ("customerId" in b) {
      if (b.customerId === "" || b.customerId === null) delete p.customerId;
      else if (typeof b.customerId === "string" && SAFE_ID.test(b.customerId)) p.customerId = b.customerId;
      else return new Response("Invalid customer", { status: 400 });
    }
    if ("due" in b) {
      if (!b.due) delete p.due;
      else p.due = String(b.due);
    }
    if ("notes" in b) p.notes = String(b.notes ?? "").slice(0, 4000);
    if (!validProject(p)) return new Response("Invalid project data", { status: 400 });
    await store.put(key, JSON.stringify(p), "application/json", meta(p));
    return Response.json({ id, status: p.status ?? "quote", customerId: p.customerId ?? "", due: p.due ?? "", notes: p.notes ?? "" });
  } catch (e) {
    if (e instanceof TooLarge) return new Response("Too large", { status: 413 });
    if (e instanceof SyntaxError) return new Response("Invalid data", { status: 400 });
    console.error(e);
    return new Response(msg("Could not save. Please try again."), { status: 503 });
  }
}

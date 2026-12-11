import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "jeo-office-test-"));
process.env.ADMIN_EMAIL = "owner@example.com";

const signup = await import("@/app/api/auth/signup/route");
const me = await import("@/app/api/auth/me/route");
const projects = await import("@/app/api/projects/route");
const customers = await import("@/app/api/customers/route");
const stock = await import("@/app/api/stock/route");
const catalog = await import("@/app/api/catalog/route");
const team = await import("@/app/api/account/team/route");
const accounts = await import("@/lib/accounts");
const { defaultProject } = await import("@/lib/model");

let n = 1;
function req(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `192.0.2.${n++ % 250}`, host: "studio.example" };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.cookie) headers.cookie = init.cookie;
  return new Request("https://studio.example/api/" + path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];
async function user(email: string) {
  const r = await signup.POST(req("auth/signup", { body: { acceptTerms: true, email, password: "slab-planner-2026" } }));
  expect(r.status).toBe(200);
  return cookieOf(r);
}
const json = async <T,>(r: Response | Promise<Response>) => (await (await r).json()) as T;

describe("orders", () => {
  it("lists projects with status, customer and due date, and keeps them when the studio saves", async () => {
    const cookie = await user("orders@example.com");
    const c = await json<{ id: string }>(customers.POST(req("customers", { cookie, body: { name: "Ana Smith", phone: "+355 69 000" } })));
    const p = defaultProject();
    const { id } = await json<{ id: string }>(projects.POST(req("projects", { cookie, body: p })));
    let list = await json<{ id: string; status: string }[]>(projects.GET(req("projects", { cookie })));
    expect(list[0]).toMatchObject({ id, status: "quote" });

    const r = await projects.PATCH(req("projects", { cookie, method: "PATCH", body: { id, status: "cutting", customerId: c.id, due: "2027-01-15" } }));
    expect(r.status).toBe(200);
    // The studio saves an older copy: the office's changes stay.
    await projects.POST(req("projects", { cookie, body: { ...p, id, name: "Kitchen" } }));
    list = await json(projects.GET(req("projects", { cookie })));
    expect(list[0]).toMatchObject({ id, name: "Kitchen", status: "cutting", customerId: c.id, due: "2027-01-15" });

    expect((await projects.PATCH(req("projects", { cookie, method: "PATCH", body: { id, status: "lost" } }))).status).toBe(400);
    expect((await projects.PATCH(req("projects", { cookie, method: "PATCH", body: { id, due: "soon" } }))).status).toBe(400);
  });
});

describe("customers and stock", () => {
  it("creates, updates and deletes; each account sees only its own", async () => {
    const a = await user("stock-a@example.com");
    const b = await user("stock-b@example.com");
    expect((await customers.POST(req("customers", { cookie: a, body: { phone: "1" } }))).status).toBe(400);
    const s = await json<{ id: string; status: string; thickness: number }>(
      stock.POST(req("stock", { cookie: a, body: { material: "Calacatta", w: 3200, h: 1600, thickness: 9999, image: "https://evil.example/x.jpg" } })),
    );
    expect(s.status).toBe("available");
    expect(s.thickness).toBe(200);
    const updated = await json<{ id: string; status: string; image: string }>(stock.POST(req("stock", { cookie: a, body: { ...s, status: "reserved" } })));
    expect(updated).toMatchObject({ id: s.id, status: "reserved", image: "" });
    expect(await json<unknown[]>(stock.GET(req("stock", { cookie: b })))).toHaveLength(0);
    expect((await stock.POST(req("stock", { cookie: b, body: { ...s, material: "Taken" } }))).status).toBe(404);
    await stock.DELETE(req("stock?id=" + s.id, { cookie: a, method: "DELETE" }));
    expect(await json<unknown[]>(stock.GET(req("stock", { cookie: a })))).toHaveLength(0);
    expect((await stock.GET(req("stock"))).status).toBe(401);
  });

  it("keeps a clean catalog", async () => {
    const cookie = await user("catalog@example.com");
    const c = await json<{ currency: string; materials: { name: string; pricePerM2: number }[]; labour: { cutPerM: number } }>(
      catalog.POST(req("catalog", { cookie, body: { currency: "ALL", materials: [{ name: "Nero Marquina", pricePerM2: 120 }, { name: "" }], labour: { cutPerM: 8 } } })),
    );
    expect(c.currency).toBe("ALL");
    expect(c.materials).toHaveLength(1);
    expect(c.labour.cutPerM).toBe(8);
    expect((await json<{ materials: unknown[] }>(catalog.GET(req("catalog", { cookie })))).materials).toHaveLength(1);
  });
});

describe("teams", () => {
  it("lets a member work in the holder's studio until removed", async () => {
    const holder = await user("holder@example.com");
    const member = await user("member@example.com");
    await stock.POST(req("stock", { cookie: holder, body: { material: "Shared slab", w: 3000, h: 1500 } }));

    const added = await team.POST(req("account/team", { cookie: holder, body: { action: "add", email: "Member@Example.com" } }));
    expect(added.status).toBe(200);
    expect((await json<{ members: unknown[] }>(added)).members).toHaveLength(1);
    expect((await team.POST(req("account/team", { cookie: holder, body: { action: "add", email: "holder@example.com" } }))).status).toBe(400);

    // Invited only: nothing changes for them until they accept.
    const own = () => json<{ material: string }[]>(stock.GET(req("stock", { cookie: member })));
    expect(await own()).toEqual([]);
    const { invites } = await json<{ invites: { id: string; email: string }[] }>(team.GET(req("account/team", { cookie: member })));
    expect(invites.map((i) => i.email)).toEqual(["holder@example.com"]);
    expect((await team.POST(req("account/team", { cookie: member, body: { action: "accept", team: "someone-else" } }))).status).toBe(400);
    expect((await team.POST(req("account/team", { cookie: member, body: { action: "accept", team: invites[0].id } }))).status).toBe(200);

    const seen = await own();
    expect(seen.map((s) => s.material)).toEqual(["Shared slab"]);
    expect((await json<{ team: { role: string } }>(me.GET(req("auth/me", { cookie: member })))).team.role).toBe("member");

    // The member's own trial ends: they still work under the holder's licence.
    const m = (await accounts.findByEmail("member@example.com"))!;
    await accounts.updateAccount(m.id, (a) => {
      a.licence.expiresAt = new Date(Date.now() - 864e5).toISOString();
    });
    expect((await stock.GET(req("stock", { cookie: member }))).status).toBe(200);

    await team.POST(req("account/team", { cookie: holder, body: { action: "remove", email: "member@example.com" } }));
    expect((await stock.GET(req("stock", { cookie: member }))).status).toBe(402); // own trial has ended
  });

  it("only lets the invited person accept, and declining or cancelling ends the invitation", async () => {
    const holder = await user("inviter@example.com");
    const guest = await user("guest@example.com");
    const stranger = await user("stranger@example.com");
    const act = (cookie: string, body: object) => team.POST(req("account/team", { cookie, body }));
    const info = (cookie: string) => json<{ role: string; invites: { id: string }[]; members: unknown[] }>(team.GET(req("account/team", { cookie })));
    await act(holder, { action: "add", email: "guest@example.com" });
    const id = (await info(guest)).invites[0].id;
    expect((await act(stranger, { action: "accept", team: id })).status).toBe(400);
    expect((await info(stranger)).role).toBe("holder");

    expect((await act(guest, { action: "decline", team: id })).status).toBe(200);
    expect((await info(holder)).members).toEqual([]);
    expect((await act(guest, { action: "accept", team: id })).status).toBe(400);

    await act(holder, { action: "add", email: "guest@example.com" });
    await act(holder, { action: "remove", email: "guest@example.com" });
    expect((await info(guest)).invites).toEqual([]);
    expect((await act(guest, { action: "accept", team: id })).status).toBe(400);
    expect((await info(guest)).role).toBe("holder");
  });

  it("limits seats by plan", async () => {
    const holder = await user("seats@example.com");
    // Trial: 2 people, the holder included.
    expect((await team.POST(req("account/team", { cookie: holder, body: { action: "add", email: "one@example.com" } }))).status).toBe(200);
    const r = await team.POST(req("account/team", { cookie: holder, body: { action: "add", email: "two@example.com" } }));
    expect(r.status).toBe(400);
    expect((await json<{ error: string }>(r)).error).toMatch(/2 people/);
  });
});

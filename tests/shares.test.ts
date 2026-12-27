import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "jeo-shares-test-"));
process.env.ADMIN_EMAIL = "owner@example.com";

const signup = await import("@/app/api/auth/signup/route");
const projects = await import("@/app/api/projects/route");
const images = await import("@/app/api/images/route");
const share = await import("@/app/api/share/route");
const view = await import("@/app/api/share/view/route");
const shareImage = await import("@/app/api/share/image/route");
const { defaultProject } = await import("@/lib/model");
const { answer, snapshot } = await import("@/lib/shares");

let n = 1;
function req(path: string, init: { method?: string; body?: unknown; cookie?: string; origin?: string; raw?: BodyInit; type?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `198.51.100.${n++ % 250}`, host: "studio.example" };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.type) headers["content-type"] = init.type;
  if (init.cookie) headers.cookie = init.cookie;
  if (init.origin) headers.origin = init.origin;
  return new Request("https://studio.example/" + path, {
    method: init.method ?? (init.body !== undefined || init.raw ? "POST" : "GET"),
    headers,
    body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
}
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];

async function user(email: string) {
  const r = await signup.POST(req("api/auth/signup", { body: { acceptTerms: true, email, password: "slab-planner-2026" } }));
  expect(r.status).toBe(200);
  return cookieOf(r);
}

/** A saved project with one uploaded slab photo; returns its id and photo id. */
async function savedProject(cookie: string) {
  const up = await images.POST(req("api/images", { cookie, raw: new Uint8Array([255, 216, 255, 1, 2, 3]), type: "image/jpeg" }));
  const { url } = (await up.json()) as { url: string };
  const p = defaultProject();
  p.name = "Kitchen · Smith";
  p.slabs[0].image = url;
  p.pricing = { currency: "€", stonePerM2: 300, waste: 10, cutPerM: 0, mitrePerM: 0, finishPerM: {}, openingRect: 0, openingRound: 0, vat: 20 };
  const r = await projects.POST(req("api/projects", { cookie, body: p }));
  const { id } = (await r.json()) as { id: string };
  return { id, photo: url.split("=")[1] };
}

type Summary = { url: string; status: string; answers: { status: string; name: string }[]; showPieces?: boolean };
const tokenOf = (s: Summary) => new URL(s.url).searchParams.get("t")!;

describe("customer approval links", () => {
  it("shares a saved project and opens it without an account", async () => {
    const cookie = await user("fab1@example.com");
    const { id, photo } = await savedProject(cookie);
    const r = await share.POST(req("api/share", { cookie, body: { projectId: id, firm: "Prela Marble", message: "Hello", showPrice: true } }));
    expect(r.status).toBe(200);
    const { share: s } = (await r.json()) as { share: Summary };
    expect(s.url).toMatch(/^https:\/\/studio\.example\/share\?t=[A-Za-z0-9_-]{32}$/);
    expect(s.status).toBe("pending");

    const pub = await view.GET(req("api/share/view?t=" + tokenOf(s)));
    expect(pub.status).toBe(200);
    expect(pub.headers.get("x-robots-tag")).toContain("noindex");
    const body = (await pub.json()) as { firm: string; project: { name: string; slabs: { image: string }[] }; quote: { total: number } | null };
    expect(body.firm).toBe("Prela Marble");
    expect(body.project.name).toBe("Kitchen · Smith");
    expect(body.project.slabs[0].image).toBe(`/api/share/image?t=${tokenOf(s)}&id=${photo}`);
    expect(body.quote?.total).toBeGreaterThan(0);

    // The photo opens through the link, and only photos of this project do.
    const img = await shareImage.GET(req(`api/share/image?t=${tokenOf(s)}&id=${photo}`));
    expect(img.status).toBe(200);
    expect(new Uint8Array(await img.arrayBuffer())[0]).toBe(255);
    const other = await savedProject(cookie);
    expect((await shareImage.GET(req(`api/share/image?t=${tokenOf(s)}&id=${other.photo}`))).status).toBe(404);
  });

  it("needs a signed-in studio account to share, and only shares your own projects", async () => {
    const a = await user("fab2@example.com");
    const b = await user("fab3@example.com");
    const { id } = await savedProject(a);
    expect((await share.POST(req("api/share", { body: { projectId: id } }))).status).toBe(401);
    expect((await share.POST(req("api/share", { cookie: b, body: { projectId: id } }))).status).toBe(404);
    expect((await share.GET(req("api/share?projectId=" + id, { cookie: b }))).status).toBe(200);
    expect(((await (await share.GET(req("api/share?projectId=" + id, { cookie: b }))).json()) as { share: unknown }).share).toBeNull();
  });

  it("hides prices when asked, and refuses unknown links", async () => {
    const cookie = await user("fab4@example.com");
    const { id } = await savedProject(cookie);
    const { share: s } = (await (await share.POST(req("api/share", { cookie, body: { projectId: id, showPrice: false } }))).json()) as { share: Summary };
    const body = (await (await view.GET(req("api/share/view?t=" + tokenOf(s)))).json()) as { quote: unknown; project: { pricing?: unknown } };
    expect(body.quote).toBeNull();
    expect(body.project.pricing).toBeUndefined();
    expect((await view.GET(req("api/share/view?t=" + "x".repeat(32)))).status).toBe(404);
    expect((await view.GET(req("api/share/view?t=../../accounts"))).status).toBe(404);
  });

  it("shows the piece list unless asked not to, and remembers the choice", async () => {
    const cookie = await user("fab4b@example.com");
    const { id } = await savedProject(cookie);
    const first = (await (await share.POST(req("api/share", { cookie, body: { projectId: id } }))).json()) as { share: Summary };
    expect(first.share.showPieces).toBe(true);
    const { share: s } = (await (await share.POST(req("api/share", { cookie, body: { projectId: id, showPieces: false } }))).json()) as { share: Summary };
    expect(s.showPieces).toBe(false);
    const body = (await (await view.GET(req("api/share/view?t=" + tokenOf(s)))).json()) as { showPieces: boolean };
    expect(body.showPieces).toBe(false);
    const again = (await (await share.POST(req("api/share", { cookie, body: { projectId: id } }))).json()) as { share: Summary };
    expect(again.share.showPieces).toBe(false);
  });

  it("records the customer's answer; sharing again asks again on the same link; approval is final", async () => {
    const cookie = await user("fab5@example.com");
    const { id } = await savedProject(cookie);
    const { share: s } = (await (await share.POST(req("api/share", { cookie, body: { projectId: id } }))).json()) as { share: Summary };
    const t = tokenOf(s);
    const seen = async () => ((await (await view.GET(req("api/share/view?t=" + t))).json()) as { updatedAt: string }).updatedAt;
    const post = async (body: object, origin?: string) => view.POST(req("api/share/view", { body: { t, seen: await seen(), ...body }, origin }));

    expect((await post({ status: "changes", name: "Ann" })).status).toBe(400); // changes need a note
    expect((await post({ status: "approved", name: "Ann" }, "https://evil.example")).status).toBe(403);
    expect((await post({ status: "changes", name: "Ann", comment: "Wider sink" })).status).toBe(200);
    let summary = ((await (await share.GET(req("api/share?projectId=" + id, { cookie }))).json()) as { share: Summary }).share;
    expect(summary.status).toBe("changes");

    const again = ((await (await share.POST(req("api/share", { cookie, body: { projectId: id } }))).json()) as { share: Summary }).share;
    expect(tokenOf(again)).toBe(t);
    expect(again.status).toBe("pending");
    expect(again.answers).toHaveLength(1);

    expect((await post({ status: "approved", name: "Ann" })).status).toBe(200);
    expect((await post({ status: "changes", name: "Ann", comment: "Oops" })).status).toBe(400);
    summary = ((await (await share.GET(req("api/share?projectId=" + id, { cookie }))).json()) as { share: Summary }).share;
    expect(summary.status).toBe("approved");
    expect(summary.answers.map((a) => a.status)).toEqual(["changes", "approved"]);
  });

  it("does not accept an answer to an older version", async () => {
    const cookie = await user("fab7@example.com");
    const { id } = await savedProject(cookie);
    const again = async () => ((await (await share.POST(req("api/share", { cookie, body: { projectId: id } }))).json()) as { share: Summary }).share;
    const t = tokenOf(await again());
    type Page = { updatedAt: string; quote: { total: number } };
    const open = async () => (await (await view.GET(req("api/share/view?t=" + t))).json()) as Page;
    const oldPage = await open();
    await new Promise((r) => setTimeout(r, 5));
    const p = JSON.parse(await (await projects.GET(req("api/projects?id=" + id, { cookie }))).text());
    p.pricing.stonePerM2 = 900;
    await projects.POST(req("api/projects", { cookie, body: p }));
    await again();

    const send = (seen?: string) => view.POST(req("api/share/view", { body: { t, seen, status: "approved", name: "Ann" } }));
    expect((await send(oldPage.updatedAt)).status).toBe(409);
    expect((await send()).status).toBe(409);
    const newPage = await open();
    expect(newPage.quote.total).toBeGreaterThan(oldPage.quote.total);
    expect((await share.GET(req("api/share?projectId=" + id, { cookie })).then((r) => r.json()) as { share: Summary }).share.status).toBe("pending");
    expect((await send(newPage.updatedAt)).status).toBe(200);
  });

  it("sends the customer nothing internal", async () => {
    const cookie = await user("fab8@example.com");
    const { id } = await savedProject(cookie);
    await projects.PATCH(req("api/projects", { cookie, method: "PATCH", body: { id, notes: "SECRET-NOTE", due: "2031-02-03", status: "quote", customerId: "cust-77" } }));
    const { share: s } = (await (await share.POST(req("api/share", { cookie, body: { projectId: id } }))).json()) as { share: Summary };
    const text = await (await view.GET(req("api/share/view?t=" + tokenOf(s)))).text();
    for (const hidden of ["SECRET-NOTE", "2031-02-03", "cust-77", id, "stonePerM2", "pricing", "stockId", '"price"']) expect(text).not.toContain(hidden);
    expect(Object.keys(JSON.parse(text).project).sort()).toEqual(["defects", "id", "kerf", "margin", "name", "pieces", "slabs"]);
  });

  it("stops sharing", async () => {
    const cookie = await user("fab6@example.com");
    const { id } = await savedProject(cookie);
    const { share: s } = (await (await share.POST(req("api/share", { cookie, body: { projectId: id } }))).json()) as { share: Summary };
    expect((await share.DELETE(req("api/share?projectId=" + id, { cookie, method: "DELETE" }))).status).toBe(200);
    expect((await view.GET(req("api/share/view?t=" + tokenOf(s)))).status).toBe(404);
  });
});

describe("share helpers", () => {
  it("leaves photos that are not stored uploads alone and drops editing data", () => {
    const p = defaultProject();
    p.slabs[0].image = "data:image/png;base64,AAAA";
    p.slabs[0].edit = { source: "/api/images?id=abc", straighten: 0, vertical: 0, horizontal: 0, crop: { x: 0, y: 0, w: 1, h: 1 } };
    const { project, images } = snapshot(p, "T".repeat(32), true);
    expect(project.slabs[0].image).toBe("data:image/png;base64,AAAA");
    expect(project.slabs[0].edit).toBeUndefined();
    expect(images).toEqual([]);
  });
  it("caps names and comments", () => {
    const base = { status: "pending", answers: [] } as unknown as Parameters<typeof answer>[0];
    const r = answer(base, "approved", "A".repeat(500), "B".repeat(5000));
    expect(typeof r).not.toBe("string");
    const a = (r as Exclude<typeof r, string>).answers[0];
    expect(a.name).toHaveLength(80);
    expect(a.comment).toHaveLength(1000);
    expect(answer(base, "maybe", "Ann", "")).toBe("Choose approve or request changes.");
  });
});

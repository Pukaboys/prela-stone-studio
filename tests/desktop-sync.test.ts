import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JEO_DESKTOP = "1";
process.env.JEO_DESKTOP_KEY = "k".repeat(64);
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "jeo-sync-test-"));
process.env.JEO_LICENSE_SERVER = "http://website.test";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
process.env.LICENSE_PRIVATE_KEY = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
process.env.LICENSE_PUBLIC_KEY_TEST = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");

const { deviceId, saveLocalToken } = await import("@/lib/studio-access");
const { signLicence } = await import("@/lib/licence-token");
const { getStore } = await import("@/lib/storage");
const { putRecord, listRecords } = await import("@/lib/office");
const { demo } = await import("@/lib/model");
const sync = await import("@/app/api/sync/route");

/** A small stand-in for the website: projects, photos and customers in memory. */
const site = { projects: new Map<string, Record<string, unknown>>(), images: new Map<string, ArrayBuffer>(), customers: [] as Record<string, unknown>[], uploads: 0 };
vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
  const u = new URL(url), method = init.method ?? "GET", id = u.searchParams.get("id") ?? "";
  const gone = () => new Response("not found", { status: 404 });
  if (u.pathname === "/api/images") {
    if (method === "GET") return site.images.has(id) ? new Response(site.images.get(id)) : gone();
    const key = "web" + ++site.uploads;
    site.images.set(key, init.body as ArrayBuffer);
    return Response.json({ url: "/api/images?id=" + key });
  }
  const b = init.body ? JSON.parse(String(init.body)) : {};
  if (u.pathname === "/api/customers") {
    if (method === "GET") return Response.json(site.customers);
    const rec = { ...b, id: "cw" + site.customers.length, updatedAt: "now" };
    site.customers.push(rec);
    return Response.json(rec);
  }
  if (method === "GET") return site.projects.has(id) ? Response.json(site.projects.get(id)) : gone();
  const old = site.projects.get(b.id);
  // Like the website: saving keeps the order details, PATCH changes them.
  if (method === "POST") site.projects.set(b.id, old ? { ...b, status: old.status, notes: old.notes, due: old.due, customerId: old.customerId } : b);
  else site.projects.set(b.id, { ...old, ...b });
  return Response.json({ id: b.id });
});

const call = async (body: object) => {
  const r = await sync.POST(new Request("http://127.0.0.1:47821/api/sync", { method: "POST", headers: { host: "127.0.0.1:47821", "x-jeo-desktop": "k".repeat(64) }, body: JSON.stringify(body) }));
  return { status: r.status, ...((await r.json()) as { conflict?: boolean; photos?: number; error?: string }) };
};
const store = await getStore();
const local = async () => JSON.parse(await new Response((await store.get("projects/p1.json"))!.body as BodyInit).text());
const save = (v: object = {}) => {
  const p = demo();
  return store.put("projects/p1.json", JSON.stringify({ ...p, id: "p1", slabs: [{ ...p.slabs[0], image: "/api/images?id=here1" }], ...v }), "application/json", { name: p.name });
};

describe("desktop ↔ website sync", () => {
  beforeEach(async () => {
    await saveLocalToken(await signLicence({ acc: "acc", email: "shop@example.com", plan: "yearly", exp: Date.now() + 864e7, dev: await deviceId() }));
  });
  it("uploads the project, and the photo only once", async () => {
    await store.put("images/here1", new Uint8Array([1, 2, 3]).buffer as ArrayBuffer, "image/jpeg");
    await save();
    expect(await call({ action: "push", id: "p1" })).toMatchObject({ status: 200, photos: 1 });
    await save({ name: "Changed here" });
    expect(await call({ action: "push", id: "p1" })).toMatchObject({ status: 200, photos: 1 });
    expect(site.uploads).toBe(1);
    expect(site.projects.get("p1")).toMatchObject({ name: "Changed here", slabs: [{ image: "/api/images?id=web1" }] });
  });
  it("sends changed order details and the customer", async () => {
    await putRecord("", "customers", { id: "c-here", name: "Anna", updatedAt: "now" } as never);
    await save({ status: "cutting", notes: "Call first", due: "2026-12-24", customerId: "c-here" });
    expect((await call({ action: "push", id: "p1" })).status).toBe(200);
    expect(site.customers).toHaveLength(1);
    expect(site.projects.get("p1")).toMatchObject({ status: "cutting", notes: "Call first", due: "2026-12-24", customerId: "cw0" });
    await call({ action: "push", id: "p1" });
    expect(site.customers).toHaveLength(1); // not added twice
  });
  it("asks before replacing changes made on the website", async () => {
    site.projects.set("p1", { ...site.projects.get("p1"), name: "Changed on the website" });
    expect(await call({ action: "push", id: "p1" })).toMatchObject({ status: 409, conflict: true });
    expect(site.projects.get("p1")!.name).toBe("Changed on the website");
  });
  it("downloads without storing known photos or customers again", async () => {
    expect((await call({ action: "pull", id: "p1" })).status).toBe(200);
    expect(await local()).toMatchObject({ name: "Changed on the website", customerId: "c-here", slabs: [{ image: "/api/images?id=here1" }] });
    expect(await listRecords("", "customers")).toHaveLength(1);
    expect((await call({ action: "push", id: "p1" })).status).toBe(200); // both sides are equal again
  });
  it("asks before replacing changes made on this computer", async () => {
    await save({ name: "Work not uploaded yet" });
    expect(await call({ action: "pull", id: "p1" })).toMatchObject({ status: 409, conflict: true });
    expect((await local()).name).toBe("Work not uploaded yet");
    expect((await call({ action: "pull", id: "p1", force: true })).status).toBe(200);
    expect((await local()).name).toBe("Changed on the website");
  });
  it("uploads a photo again when the website no longer has it", async () => {
    site.images.clear();
    expect((await call({ action: "push", id: "p1" })).status).toBe(200);
    expect(site.uploads).toBe(2);
  });
});

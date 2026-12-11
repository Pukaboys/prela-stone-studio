import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "jeo-2fa-test-"));
process.env.ADMIN_EMAIL = "boss@example.com";

const { base32Decode, base32Encode, checkTotp, hotp, stepAt } = await import("@/lib/totp");
const signup = await import("@/app/api/auth/signup/route");
const login = await import("@/app/api/auth/login/route");
const admin = await import("@/app/api/admin/accounts/route");
const session = await import("@/app/api/admin/session/route");
const accounts = await import("@/lib/accounts");
const { adminSignIn, sessionAction, twoStepAction } = await import("./admin-helper");

let n = 1;
function req(path: string, o: { body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = { host: "studio.example", "x-forwarded-for": `198.18.0.${n++}` };
  if (o.body !== undefined) headers["content-type"] = "application/json";
  if (o.cookie) headers.cookie = o.cookie;
  return new Request("https://studio.example/api/" + path, { method: o.body !== undefined ? "POST" : "GET", headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
}
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];

afterEach(() => vi.useRealTimers());

describe("authenticator codes (RFC 6238)", () => {
  // RFC 6238 appendix B key "12345678901234567890" (SHA-1).
  const secret = base32Encode(new TextEncoder().encode("12345678901234567890"));
  it("matches the RFC test vectors", () => {
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret)).toEqual(new TextEncoder().encode("12345678901234567890"));
    expect(hotp(secret, stepAt(59_000))).toBe("287082");
    expect(hotp(secret, stepAt(1_111_111_109_000))).toBe("081804");
    expect(hotp(secret, stepAt(2_000_000_000_000))).toBe("279037");
  });
  it("allows one step of clock drift, never a used or wrong code", () => {
    const now = 1_700_000_000_000;
    const step = stepAt(now);
    expect(checkTotp(secret, hotp(secret, step), -1, now)).toBe(step);
    expect(checkTotp(secret, hotp(secret, step - 1), -1, now)).toBe(step - 1);
    expect(checkTotp(secret, hotp(secret, step + 1), -1, now)).toBe(step + 1);
    expect(checkTotp(secret, hotp(secret, step - 2), -1, now)).toBeNull();
    expect(checkTotp(secret, hotp(secret, step), step, now)).toBeNull(); // replay
    expect(checkTotp(secret, "12345", -1, now)).toBeNull();
  });
});

describe("admin page protection", () => {
  const EMAIL = "real-boss@example.com";
  const PASS = "the-real-boss-2";
  const open = async (cookie: string) => (await admin.GET(req("admin/accounts", { cookie }))).status;
  const signIn = (code?: string, password = PASS) => sessionAction({ action: "login", email: EMAIL, password, code });
  const owner = async () => (await accounts.findByEmail(EMAIL))!;
  let boss = "";
  let secret = "";
  let recovery: string[] = [];

  it("registering the owner's email first does not give the admin", async () => {
    const squatter = cookieOf(await signup.POST(req("auth/signup", { body: { acceptTerms: true, email: "boss@example.com", password: "i-am-not-boss-1" } })));
    expect(await open(squatter)).toBe(401);
    expect((await sessionAction({ action: "login", email: "boss@example.com", password: "i-am-not-boss-1" })).status).toBe(401);
    // The real owner is named by account id instead (or proves the email by its link).
    await signup.POST(req("auth/signup", { body: { acceptTerms: true, email: EMAIL, password: PASS } }));
    process.env.ADMIN_ACCOUNT_ID = (await owner()).id;
    expect((await sessionAction({ action: "login", email: "boss@example.com", password: "i-am-not-boss-1" })).status).toBe(401);
    boss = await adminSignIn(EMAIL, PASS);
    expect(await open(boss)).toBe(428); // two-step login has to be set up first
  });
  it("turns on two-step login and gives recovery codes once", async () => {
    secret = ((await (await twoStepAction({ action: "start" }, boss)).json()) as { secret: string }).secret;
    expect((await twoStepAction({ action: "confirm", code: "000000" }, boss)).status).toBe(400);
    expect(await open(boss)).toBe(428);
    const r = await twoStepAction({ action: "confirm", code: hotp(secret, stepAt(Date.now())) }, boss);
    recovery = ((await r.json()) as { recovery: string[] }).recovery;
    expect(recovery).toHaveLength(10);
    expect(await open(boss)).toBe(200);
    const stored = JSON.stringify(await owner());
    expect(stored).not.toContain(recovery[0]); // only hashes are kept
  });
  it("the password alone opens nothing", async () => {
    const r = await signIn();
    expect(r.status).toBe(428);
    expect(((await r.json()) as { need: string }).need).toBe("code");
    expect(r.headers.get("set-cookie")).toBeNull();
    expect((await signIn(recovery[9], "wrong-pass-123")).status).toBe(401);
  });
  it("the cookie is admin-only and locked down", async () => {
    const r = await signIn(recovery.pop());
    expect(r.headers.get("set-cookie")).toMatch(/^__Host-jeo_admin=.*; Path=\/; Max-Age=43200; HttpOnly; SameSite=Strict; Secure$/);
    expect((await session.POST(new Request("https://studio.example/api/admin/session", { method: "POST", headers: { host: "studio.example", origin: "https://evil.example", "content-type": "application/json" }, body: "{}" }))).status).toBe(400);
  });
  it("wrong codes are blocked after 5 tries and logged", async () => {
    for (let i = 0; i < 5; i++) expect((await signIn("111111")).status).toBe(400);
    expect((await signIn(recovery[0])).status).toBe(429); // even a right code waits
    accounts.forgive("admin-2fa:" + (await owner()).id);
    boss = cookieOf(await signIn(recovery[0]));
    expect((await signIn(recovery[0])).status).toBe(400); // recovery codes work once
    const log = ((await (await admin.GET(req("admin/accounts", { cookie: boss }))).json()) as { activity: { action: string; ip: string }[] }).activity;
    expect(log.filter((e) => e.action === "Wrong two-step code").length).toBe(6);
    expect(log[0].action).toBe("Wrong two-step code"); // the reused recovery code
    expect(log[1].action).toBe("Admin signed in with a recovery code");
    expect(log.some((e) => e.action === "Wrong admin password")).toBe(true);
  });
  it("a code opens one session only, even when sent twice at once", async () => {
    const code = recovery[1];
    const got = (await Promise.all([signIn(code), signIn(code)])).map((r) => r.status).sort();
    expect(got).toEqual([200, 400]);
  });
  it("wrong passwords are limited per address, without locking the owner out from the customer site", async () => {
    for (let i = 0; i < 25; i++) await login.POST(req("auth/login", { body: { email: EMAIL, password: "guess-guess-1" } }));
    expect((await signIn()).status).toBe(428); // still lets the owner go on to the code
    const bad = () =>
      session.POST(new Request("https://studio.example/api/admin/session", { method: "POST", headers: { host: "studio.example", "content-type": "application/json", "x-forwarded-for": "203.0.113.66" }, body: JSON.stringify({ action: "login", email: EMAIL, password: "guess-guess-1" }) }));
    for (let i = 0; i < 8; i++) expect((await bad()).status).toBe(401);
    expect((await bad()).status).toBe(429);
  }, 60_000);
  it("changes the password and signs out the other browsers", async () => {
    const other = await adminSignIn(EMAIL, PASS, recovery[2]);
    expect((await sessionAction({ action: "password", current: "nope-nope-1", next: "new-boss-pass-3" }, boss)).status).toBe(400);
    expect((await sessionAction({ action: "password", current: PASS, next: "short" }, boss)).status).toBe(400);
    const r = await sessionAction({ action: "password", current: PASS, next: "new-boss-pass-3" }, boss);
    expect(r.status).toBe(200);
    expect(await open(other)).toBe(401);
    expect(await open(boss)).toBe(401); // the old cookie…
    boss = cookieOf(r);
    expect(await open(boss)).toBe(200); // …is replaced by a new one
    expect((await signIn(recovery[3])).status).toBe(401); // old password
  });
  it("signs out one browser, or this one", async () => {
    const other = await adminSignIn(EMAIL, "new-boss-pass-3", recovery[3]);
    const list = ((await (await session.GET(req("admin/session", { cookie: boss }))).json()) as { sessions: { id: string; current: boolean }[] }).sessions;
    expect(list).toHaveLength(2);
    await sessionAction({ action: "end", sessionId: list.find((s) => !s.current)!.id }, boss);
    expect(await open(other)).toBe(401);
    expect(await open(boss)).toBe(200);
    await sessionAction({ action: "logout" }, boss);
    expect(await open(boss)).toBe(401);
  });
  it("ends after an hour without use, and after 12 hours in any case", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = Date.now();
    boss = await adminSignIn(EMAIL, "new-boss-pass-3", recovery[4]);
    for (let m = 50; m < 12 * 60; m += 50) {
      vi.setSystemTime(start + m * 60e3);
      expect(await open(boss)).toBe(200);
    }
    vi.setSystemTime(start + 12 * 3600e3 + 1000);
    expect(await open(boss)).toBe(401);
    boss = await adminSignIn(EMAIL, "new-boss-pass-3", recovery[5]);
    vi.setSystemTime(Date.now() + 61 * 60e3);
    expect(await open(boss)).toBe(401);
  });
});

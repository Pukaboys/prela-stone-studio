import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Throwaway data folder and a test licence key pair (set before the modules load).
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "jeo-accounts-test-"));
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
process.env.LICENSE_PRIVATE_KEY = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
process.env.LICENSE_PUBLIC_KEY_TEST = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
process.env.ADMIN_EMAIL = "owner@example.com";

const signup = await import("@/app/api/auth/signup/route");
const login = await import("@/app/api/auth/login/route");
const me = await import("@/app/api/auth/me/route");
const password = await import("@/app/api/auth/password/route");
const devices = await import("@/app/api/account/devices/route");
const activate = await import("@/app/api/licence/activate/route");
const refresh = await import("@/app/api/licence/refresh/route");
const release = await import("@/app/api/licence/release/route");
const projects = await import("@/app/api/projects/route");
const logout = await import("@/app/api/auth/logout/route");
const browsers = await import("@/app/api/account/browsers/route");
const admin = await import("@/app/api/admin/accounts/route");
const { adminSignIn, openAdmin } = await import("./admin-helper");
let ownerRecovery: string[] = [];
const accounts = await import("@/lib/accounts");
const { checkLicence, verifyLicence } = await import("@/lib/licence-token");
const { defaultProject } = await import("@/lib/model");

let ipCounter = 1;
const ip = () => `198.51.100.${ipCounter++}`;
function req(path: string, init: { method?: string; body?: unknown; cookie?: string; ip?: string; origin?: string; ua?: string; auth?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": init.ip ?? "203.0.113.9", host: "studio.example" };
  if (init.ua) headers["user-agent"] = init.ua;
  if (init.auth) headers.authorization = init.auth;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.cookie) headers.cookie = init.cookie;
  if (init.origin) headers.origin = init.origin;
  return new Request("https://studio.example/api/" + path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];
const DEVICE_A = "11111111-1111-4111-8111-111111111111";
const DEVICE_B = "22222222-2222-4222-8222-222222222222";

async function newUser(email: string, pw = "slab-planner-2026") {
  const r = await signup.POST(req("auth/signup", { body: { acceptTerms: true, email, password: pw, name: "Test Fabricator" }, ip: ip() }));
  expect(r.status).toBe(200);
  return cookieOf(r);
}

describe("sign up and sign in", () => {
  it("creates an account with a 14-day trial and a secure session cookie", async () => {
    const r = await signup.POST(req("auth/signup", { body: { acceptTerms: true, email: "Anna@Example.com", password: "marble-2026-ok" }, ip: ip() }));
    expect(r.status).toBe(200);
    const set = r.headers.get("set-cookie")!;
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Lax/);
    expect(set).toMatch(/Secure/);
    const body = (await r.json()) as { account: { email: string; licence: { plan: string; active: boolean; daysLeft: number } } };
    expect(body.account.email).toBe("anna@example.com");
    expect(body.account.licence).toMatchObject({ plan: "trial", active: true, daysLeft: 14 });
  });
  it("records which Terms were accepted, and refuses sign-up without accepting them", async () => {
    const a = (await accounts.findByEmail("anna@example.com"))!;
    expect(a.terms?.version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(a.terms!.acceptedAt)).toBeGreaterThan(0);
    const r = await signup.POST(req("auth/signup", { body: { email: "no-terms@example.com", password: "marble-2026-ok" }, ip: ip() }));
    expect(r.status).toBe(400);
    expect(await accounts.findByEmail("no-terms@example.com")).toBeFalsy();
  });
  it("never stores the password", async () => {
    const a = (await accounts.findByEmail("anna@example.com"))!;
    expect(JSON.stringify(a)).not.toContain("marble-2026-ok");
    expect(a.hash).toHaveLength(128);
  });
  it("rejects weak passwords, bad emails and duplicates", async () => {
    expect((await signup.POST(req("auth/signup", { body: { acceptTerms: true, email: "b@example.com", password: "short1" }, ip: ip() }))).status).toBe(400);
    expect((await signup.POST(req("auth/signup", { body: { acceptTerms: true, email: "b@example.com", password: "onlyletterslong" }, ip: ip() }))).status).toBe(400);
    expect((await signup.POST(req("auth/signup", { body: { acceptTerms: true, email: "not-an-email", password: "marble-2026-ok" }, ip: ip() }))).status).toBe(400);
    expect((await signup.POST(req("auth/signup", { body: { acceptTerms: true, email: "ANNA@example.com", password: "marble-2026-ok" }, ip: ip() }))).status).toBe(409);
  });
  it("signs in with the right password only", async () => {
    expect((await login.POST(req("auth/login", { body: { email: "anna@example.com", password: "wrong-password-1" }, ip: ip() }))).status).toBe(401);
    const ok = await login.POST(req("auth/login", { body: { email: "anna@example.com", password: "marble-2026-ok" }, ip: ip() }));
    expect(ok.status).toBe(200);
    const who = (await (await me.GET(req("auth/me", { cookie: cookieOf(ok) }))).json()) as { account: { email: string } };
    expect(who.account.email).toBe("anna@example.com");
  });
  it("rejects tampered sessions and cross-site requests", async () => {
    const cookie = await newUser("carl@example.com");
    const forged = cookie.slice(0, -4) + "0000";
    expect(((await (await me.GET(req("auth/me", { cookie: forged }))).json()) as { account: unknown }).account).toBeNull();
    const cross = await login.POST(req("auth/login", { body: { email: "carl@example.com", password: "slab-planner-2026" }, origin: "https://evil.example" }));
    expect(cross.status).toBe(400);
  });
  it("changing the password ends other sessions", async () => {
    const old = await newUser("dina@example.com");
    const r = await password.POST(req("auth/password", { body: { current: "slab-planner-2026", next: "new-password-2027" }, cookie: old }));
    expect(r.status).toBe(200);
    expect(((await (await me.GET(req("auth/me", { cookie: old }))).json()) as { account: unknown }).account).toBeNull();
    expect(((await (await me.GET(req("auth/me", { cookie: cookieOf(r) }))).json()) as { account: unknown }).account).not.toBeNull();
  });
  it("blocks password guessing", async () => {
    await newUser("eve@example.com");
    const from = ip();
    for (let i = 0; i < 10; i++)
      expect((await login.POST(req("auth/login", { body: { email: "eve@example.com", password: "guess-" + i }, ip: from }))).status).toBe(401);
    expect((await login.POST(req("auth/login", { body: { email: "eve@example.com", password: "slab-planner-2026" }, ip: from }))).status).toBe(429);
  }, 30000);
});

describe("desktop licence", () => {
  const act = (email: string, deviceId: string, pw = "slab-planner-2026") =>
    activate.POST(req("licence/activate", { body: { email, password: pw, deviceId, deviceName: "Workshop PC" }, ip: ip() }));

  it("activates one computer on a trial and refuses a second", async () => {
    await newUser("fred@example.com");
    const r = await act("fred@example.com", DEVICE_A);
    expect(r.status).toBe(200);
    const { token } = (await r.json()) as { token: string };
    const check = await checkLicence(token, DEVICE_A);
    expect(check.ok).toBe(true);
    expect((await act("fred@example.com", DEVICE_B)).status).toBe(403);
  });
  it("tokens cannot be forged, moved or extended", async () => {
    const { token } = (await (await act("fred@example.com", DEVICE_A)).json()) as { token: string };
    expect((await checkLicence(token, DEVICE_B)).ok).toBe(false); // another computer
    const [body, sig] = token.split(".");
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    const longer = Buffer.from(JSON.stringify({ ...payload, exp: payload.exp + 1e12 })).toString("base64url");
    expect(await verifyLicence(`${longer}.${sig}`)).toBeNull(); // edited expiry
    expect((await checkLicence(token, DEVICE_A, payload.exp + 1)).ok).toBe(false); // after expiry
    expect((await checkLicence(token, DEVICE_A, payload.iat + 31 * 864e5)).ok).toBe(false); // offline > 30 days
  });
  it("refresh follows removed computers, and release frees the seat", async () => {
    const cookie = cookieOf(await login.POST(req("auth/login", { body: { email: "fred@example.com", password: "slab-planner-2026" }, ip: ip() })));
    const { token } = (await (await act("fred@example.com", DEVICE_A)).json()) as { token: string };
    expect((await refresh.POST(req("licence/refresh", { body: { token } }))).status).toBe(200);
    await devices.POST(req("account/devices", { body: { deviceId: DEVICE_A }, cookie }));
    expect((await refresh.POST(req("licence/refresh", { body: { token } }))).status).toBe(403);
    const again = (await (await act("fred@example.com", DEVICE_A)).json()) as { token: string };
    expect((await release.POST(req("licence/release", { body: { token: again.token } }))).status).toBe(200);
    expect((await act("fred@example.com", DEVICE_B)).status).toBe(200); // seat was freed
  });
  it("an ended licence cannot activate new computers", async () => {
    await newUser("gina@example.com");
    const a = (await accounts.findByEmail("gina@example.com"))!;
    a.licence.expiresAt = new Date(Date.now() - 1000).toISOString();
    await accounts.saveAccount(a);
    expect((await act("gina@example.com", DEVICE_A)).status).toBe(402);
  });
});

describe("online studio data", () => {
  it("each account sees only its own projects; ended licences are locked out", async () => {
    const a = await newUser("hana@example.com");
    const b = await newUser("ivan@example.com");
    const p = { ...defaultProject(), name: "Hana's kitchen" };
    const saved = await projects.POST(new Request("https://studio.example/api/projects", { method: "POST", headers: { cookie: a, "content-type": "application/json" }, body: JSON.stringify(p) }));
    expect(saved.status).toBe(200);
    const listA = (await (await projects.GET(req("projects", { cookie: a }))).json()) as { name: string }[];
    const listB = (await (await projects.GET(req("projects", { cookie: b }))).json()) as { name: string }[];
    expect(listA.map((x) => x.name)).toContain("Hana's kitchen");
    expect(listB).toEqual([]);
    expect((await projects.GET(req("projects"))).status).toBe(401);
    const acc = (await accounts.findByEmail("ivan@example.com"))!;
    acc.licence.expiresAt = new Date(Date.now() - 1000).toISOString();
    await accounts.saveAccount(acc);
    expect((await projects.GET(req("projects", { cookie: b }))).status).toBe(402);
  });
});

describe("owner switches on paid plans", () => {
  type Row = { id: string; email: string; licence: { plan: string; daysLeft: number; active: boolean }; payments: { note?: string }[] };
  const grant = (cookie: string, accountId: string, extra: object = {}) =>
    admin.POST(req("admin/accounts", { body: { accountId, action: "grant", plan: "yearly", amount: "199", note: "Bank ref 42", ...extra }, cookie }));

  it("only the owner can list customers or add plans", async () => {
    const customer = await newUser("mia@example.com");
    const mia = (await accounts.findByEmail("mia@example.com"))!;
    expect((await admin.GET(req("admin/accounts"))).status).toBe(401);
    expect((await admin.GET(req("admin/accounts", { cookie: customer }))).status).toBe(401);
    expect((await grant(customer, mia.id)).status).toBe(401);
    await expect(adminSignIn("mia@example.com", "slab-planner-2026")).rejects.toThrow("401");
    expect((await accounts.findByEmail("mia@example.com"))!.licence.plan).toBe("trial");
  });
  it("adding a yearly plan turns the trial into a year; adding again extends it", async () => {
    const signedUp = await newUser("owner@example.com");
    // Signing up with ADMIN_EMAIL is not enough: the address must be proven (or ADMIN_ACCOUNT_ID set).
    expect((await admin.GET(req("admin/accounts", { cookie: signedUp }))).status).toBe(401);
    await expect(adminSignIn("owner@example.com", "slab-planner-2026")).rejects.toThrow("401");
    process.env.ADMIN_ACCOUNT_ID = (await accounts.findByEmail("owner@example.com"))!.id;
    // Owner, but two-step login is required first.
    const half = await adminSignIn("owner@example.com", "slab-planner-2026");
    const need = await admin.GET(req("admin/accounts", { cookie: half }));
    expect(need.status).toBe(428);
    expect(((await need.json()) as { need: string }).need).toBe("setup");
    const opened = await openAdmin("owner@example.com", "slab-planner-2026");
    const owner = opened.cookie;
    ownerRecovery = opened.recovery;
    expect(ownerRecovery).toHaveLength(10);
    const list = ((await (await admin.GET(req("admin/accounts", { cookie: owner }))).json()) as { accounts: Row[] }).accounts;
    expect(list.some((r) => r.email === "owner@example.com")).toBe(false); // the admin is not a customer
    expect((await grant(owner, process.env.ADMIN_ACCOUNT_ID!)).status).toBe(404);
    const mia = list.find((r) => r.email === "mia@example.com")!;
    expect(list.length).toBeGreaterThan(5);
    const r = await grant(owner, mia.id);
    expect(r.status).toBe(200);
    const row = ((await r.json()) as { account: Row }).account;
    expect(row.licence).toMatchObject({ plan: "yearly", daysLeft: 365, active: true });
    expect(row.payments[0].note).toBe("Bank ref 42");
    const again = ((await (await grant(owner, mia.id, { plan: "monthly", amount: "19" })).json()) as { account: Row }).account;
    expect(again.licence.daysLeft).toBe(365 + 31);
    // Both payments are in the activity log, newest first.
    const log = ((await (await admin.GET(req("admin/accounts", { cookie: owner }))).json()) as { activity: { action: string; target?: string; detail?: string }[] }).activity;
    expect(log[0]).toMatchObject({ action: "Added Monthly plan", target: "mia@example.com" });
    expect(log[1]).toMatchObject({ action: "Added Yearly plan", target: "mia@example.com" });
    expect(log[1].detail).toMatch(/€199\.00 .*Bank ref 42/);
    expect(log.some((e) => e.action === "Two-step login set up")).toBe(true);
  });
  it("can end a licence, and rejects bad input", async () => {
    // A new browser needs a code as well as the password.
    await expect(adminSignIn("owner@example.com", "slab-planner-2026")).rejects.toThrow("428");
    const owner = await adminSignIn("owner@example.com", "slab-planner-2026", ownerRecovery.shift());
    const mia = (await accounts.findByEmail("mia@example.com"))!;
    expect((await grant(owner, mia.id, { plan: "lifetime-free" })).status).toBe(400);
    expect((await grant(owner, mia.id, { amount: "-5" })).status).toBe(400);
    expect((await grant(owner, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    const ended = await admin.POST(req("admin/accounts", { body: { accountId: mia.id, action: "end" }, cookie: owner }));
    expect(((await ended.json()) as { account: Row }).account.licence.active).toBe(false);
    const miaCookie = cookieOf(await login.POST(req("auth/login", { body: { email: "mia@example.com", password: "slab-planner-2026" }, ip: ip() })));
    expect((await projects.GET(req("projects", { cookie: miaCookie }))).status).toBe(402);
  });
  it("the owner account cannot be used on the customer site", async () => {
    const creds = { email: "owner@example.com", password: "slab-planner-2026" };
    expect((await login.POST(req("auth/login", { body: creds, ip: ip() }))).status).toBe(401);
    expect((await activate.POST(req("licence/activate", { body: { ...creds, deviceId: DEVICE_A, deviceName: "PC" }, ip: ip() }))).status).toBe(401);
    // The admin cookie opens nothing here, and a customer-site cookie from before is dead.
    const oc = await adminSignIn(creds.email, creds.password, ownerRecovery.shift());
    const signedIn = async (cookie: string) => !!((await (await me.GET(req("auth/me", { cookie }))).json()) as { account: unknown }).account;
    expect(await signedIn(oc)).toBe(false);
    expect(await signedIn(oc.replace("__Host-jeo_admin", "jeo_account"))).toBe(false);
    expect((await projects.GET(req("projects", { cookie: oc }))).status).toBe(401);
    const id = process.env.ADMIN_ACCOUNT_ID;
    delete process.env.ADMIN_ACCOUNT_ID; // an ordinary account…
    const old = cookieOf(await login.POST(req("auth/login", { body: creds, ip: ip() })));
    expect(await signedIn(old)).toBe(true);
    process.env.ADMIN_ACCOUNT_ID = id; // …that becomes the admin
    expect(await signedIn(old)).toBe(false);
    expect((await admin.GET(req("admin/accounts", { cookie: old }))).status).toBe(401);
    expect((await admin.GET(req("admin/accounts", { cookie: old.replace("jeo_account", "__Host-jeo_admin") }))).status).toBe(401);
  });
});

describe("browser limit (online studio)", () => {
  const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
  const SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const signIn = (email: string, ua?: string, cookie?: string) =>
    login.POST(req("auth/login", { body: { email, password: "slab-planner-2026" }, ip: ip(), ua, cookie }));
  const who = async (cookie: string) => ((await (await me.GET(req("auth/me", { cookie }))).json()) as { account: { browsers: { id: string; name: string; current: boolean }[] } | null }).account;

  it("names browsers", () => {
    expect(accounts.browserName(CHROME_WIN)).toBe("Chrome on Windows");
    expect(accounts.browserName(SAFARI_IPHONE)).toBe("Safari on iPhone");
  });
  it("allows two browsers and refuses a third", async () => {
    await accounts.createAccount("nora@example.com", "slab-planner-2026");
    const a = await signIn("nora@example.com", CHROME_WIN);
    const b = await signIn("nora@example.com", SAFARI_IPHONE);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const third = await signIn("nora@example.com");
    expect(third.status).toBe(409);
    expect(((await third.json()) as { error: string }).error).toMatch(/Chrome on Windows.*Safari on iPhone/);
    expect(third.headers.get("set-cookie")).toBeNull();
    const list = (await who(cookieOf(a)))!.browsers;
    expect(list.map((x) => [x.name, x.current])).toEqual([["Chrome on Windows", true], ["Safari on iPhone", false]]);
  });
  it("signing in again in the same browser does not take another place", async () => {
    const acc = (await accounts.findByEmail("nora@example.com"))!;
    const chrome = acc.sessions![0];
    const cookie = `jeo_account=${acc.id}.${chrome.id}.0.x`; // not valid: a stale cookie is just ignored
    expect((await signIn("nora@example.com", CHROME_WIN, cookie)).status).toBe(409);
  });
  it("signing out frees the place; a signed-out browser loses access", async () => {
    const a = (await accounts.findByEmail("nora@example.com"))!;
    a.sessions = [];
    await accounts.saveAccount(a);
    const one = cookieOf(await signIn("nora@example.com", CHROME_WIN));
    const two = cookieOf(await signIn("nora@example.com", SAFARI_IPHONE));
    expect((await signIn("nora@example.com", CHROME_WIN, one)).status).toBe(200); // same browser again: replaces its own place
    const again = (await accounts.findByEmail("nora@example.com"))!;
    expect(again.sessions).toHaveLength(2);
    await logout.POST(req("auth/logout", { method: "POST", cookie: two }));
    expect(await who(two)).toBeNull();
    const three = await signIn("nora@example.com");
    expect(three.status).toBe(200);
    // Sign "three" out from the Chrome browser: it is locked out at once.
    const threeId = (await accounts.findByEmail("nora@example.com"))!.sessions!.at(-1)!.id;
    const chrome = (await accounts.findByEmail("nora@example.com"))!.sessions![0];
    expect(chrome.name).toBe("Chrome on Windows");
    const r = await browsers.POST(req("account/browsers", { body: { sessionId: threeId }, cookie: cookieOf(three) }));
    expect(r.status).toBe(200);
    expect(await who(cookieOf(three))).toBeNull();
    expect((await projects.GET(req("projects", { cookie: cookieOf(three) }))).status).toBe(401);
  });
  it("a browser unused for 7 days gives its place to a new sign-in", async () => {
    const a = (await accounts.findByEmail("nora@example.com"))!;
    a.sessions = [
      { id: "a".repeat(32), name: "Old laptop", createdAt: new Date(Date.now() - 20 * 864e5).toISOString(), lastSeen: new Date(Date.now() - 8 * 864e5).toISOString() },
      { id: "b".repeat(32), name: "Office", createdAt: new Date().toISOString(), lastSeen: new Date().toISOString() },
    ];
    await accounts.saveAccount(a);
    expect((await signIn("nora@example.com")).status).toBe(200);
    expect((await accounts.findByEmail("nora@example.com"))!.sessions!.map((x) => x.name)).not.toContain("Old laptop");
  });
  it("the owner can sign a customer out of every browser", async () => {
    const oc = await adminSignIn("owner@example.com", "slab-planner-2026", ownerRecovery.shift());
    const nora = (await accounts.findByEmail("nora@example.com"))!;
    await admin.POST(req("admin/accounts", { body: { accountId: nora.id, action: "signout" }, cookie: oc }));
    expect((await accounts.findByEmail("nora@example.com"))!.sessions).toEqual([]);
  });
  it("the owner can make a one-time password reset link for a customer", async () => {
    const reset = await import("@/app/api/auth/reset/route");
    const nora = (await accounts.findByEmail("nora@example.com"))!;
    nora.emailVerified = false;
    await accounts.saveAccount(nora);
    const ask = (cookie?: string) => admin.POST(req("admin/accounts", { body: { accountId: nora.id, action: "reset" }, cookie }));
    expect((await ask()).status).toBe(401);
    const oc = await adminSignIn("owner@example.com", "slab-planner-2026", ownerRecovery.shift());
    const site = process.env.SITE_URL;
    delete process.env.SITE_URL;
    expect((await ask(oc)).status).toBe(503);
    process.env.SITE_URL = "https://studio.example";
    const { url } = (await (await ask(oc)).json()) as { url: string };
    if (site === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = site;
    expect(url).toMatch(/^https:\/\/studio\.example\/reset\?token=/);
    const token = new URL(url).searchParams.get("token")!;
    const use = (password: string) => reset.POST(req("auth/reset", { body: { token, password }, ip: ip() }));
    expect((await use("nora-new-pass-2026")).status).toBe(200);
    expect((await use("nora-other-pass-2026")).status).toBe(400); // works once
    expect((await accounts.findByEmail("nora@example.com"))!.emailVerified).toBe(false); // the link does not prove the email
    const now = (await accounts.findByEmail("nora@example.com"))!;
    expect(await accounts.readLinkToken("handover", await accounts.makeLinkToken("handover", now, -1))).toBeNull(); // expired
    expect(await accounts.readLinkToken("reset", await accounts.makeLinkToken("handover", now, 1))).toBeNull();
  });
  it("the owner can confirm a customer's email by hand when the link cannot arrive", async () => {
    const nora = (await accounts.findByEmail("nora@example.com"))!;
    nora.emailVerified = false;
    await accounts.saveAccount(nora);
    const ask = (cookie?: string) => admin.POST(req("admin/accounts", { body: { accountId: nora.id, action: "confirm" }, cookie }));
    expect((await ask()).status).toBe(401);
    expect((await accounts.findByEmail("nora@example.com"))!.emailVerified).toBe(false);
    const oc = await adminSignIn("owner@example.com", "slab-planner-2026", ownerRecovery.shift());
    const r = await ask(oc);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { account: { emailVerified: boolean } }).account.emailVerified).toBe(true);
    expect((await accounts.findByEmail("nora@example.com"))!.emailVerified).toBe(true);
  });
  it("without email, a forgotten password is shown to the owner until it is solved", async () => {
    const forgot = await import("@/app/api/auth/forgot/route");
    const ask = async (email: string) => (await forgot.POST(req("auth/forgot", { body: { email }, ip: ip() }))).json();
    // The same answer for a customer, the owner and nobody.
    for (const email of ["nora@example.com", "owner@example.com", "nobody@example.com"]) expect(await ask(email)).toEqual({ sent: false });
    const oc = await adminSignIn("owner@example.com", "slab-planner-2026", ownerRecovery.shift());
    const asked = async () => {
      const { accounts: list } = (await (await admin.GET(req("admin/accounts", { cookie: oc }))).json()) as { accounts: { email: string; resetAsked?: string }[] };
      return list.filter((c) => c.resetAsked).map((c) => c.email);
    };
    expect(await asked()).toEqual(["nora@example.com"]);
    expect((await login.POST(req("auth/login", { body: { email: "nora@example.com", password: "nora-new-pass-2026" }, ip: ip() }))).status).toBe(200);
    expect(await asked()).toEqual([]);
  });
  it("desktop sync uses the computer licence, not a browser place", async () => {
    await accounts.createAccount("omar@example.com", "slab-planner-2026");
    const r = await activate.POST(req("licence/activate", { body: { email: "omar@example.com", password: "slab-planner-2026", deviceId: DEVICE_A, deviceName: "PC" }, ip: ip() }));
    const { token } = (await r.json()) as { token: string };
    expect((await projects.GET(req("projects", { auth: `Licence ${token}` }))).status).toBe(200);
    expect((await accounts.findByEmail("omar@example.com"))!.sessions ?? []).toEqual([]);
    expect((await projects.GET(req("projects", { auth: "Licence forged.token" }))).status).toBe(401);
    const omar = (await accounts.findByEmail("omar@example.com"))!;
    omar.licence.devices = [];
    await accounts.saveAccount(omar);
    expect((await projects.GET(req("projects", { auth: `Licence ${token}` }))).status).toBe(401); // computer removed
  });
});

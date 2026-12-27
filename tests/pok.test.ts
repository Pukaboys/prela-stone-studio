import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "jeo-pok-test-"));
process.env.SITE_URL = "https://studio.example";

const signup = await import("@/app/api/auth/signup/route");
const pay = await import("@/app/api/pay/pok/route");
const hook = await import("@/app/api/pay/pok/webhook/route");
const accounts = await import("@/lib/accounts");
const { isPaidMatch } = await import("@/lib/pok");

let n = 1;
function req(path: string, o: { json?: unknown; cookie?: string; method?: string } = {}) {
  const headers: Record<string, string> = { host: "studio.example", "x-forwarded-for": `198.18.0.${n++}` };
  if (o.cookie) headers.cookie = o.cookie;
  if (o.json !== undefined) Object.assign(headers, { "content-type": "application/json", origin: "https://studio.example" });
  return new Request("https://studio.example/api/" + path, { method: o.method ?? (o.json !== undefined ? "POST" : "GET"), headers, body: o.json !== undefined ? JSON.stringify(o.json) : undefined });
}
const state = async (r: Response) => ((await r.json()) as { state: string }).state;
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];

/** A fake POK API. `order` is what GET returns for the created order. */
function fakePok(order: Record<string, unknown>) {
  const calls: { method: string; url: string; body?: Record<string, unknown>; auth?: string | null }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init.method ?? "GET", url, body, auth: new Headers(init.headers).get("authorization") });
    if (url.endsWith("/auth/sdk/login")) return Response.json({ data: { accessToken: "tok", expiresAt: new Date(Date.now() + 3600e3).toISOString() } });
    if (init.method === "POST" && url.endsWith("/sdk-orders"))
      return Response.json({ data: { sdkOrder: { id: "ord-1", amount: body.amount, currencyCode: body.currencyCode, _self: { confirmUrl: "https://pay.pokpay.io/x" } } } });
    if (url.includes("/sdk-orders/ord-1")) return Response.json({ data: { sdkOrder: { id: "ord-1", ...order } } });
    return new Response("{}", { status: 404 });
  });
  return calls;
}

async function customer(email: string) {
  const r = await signup.POST(req("auth/signup", { json: { acceptTerms: true, email, password: "marble-2026-ok" } }));
  return cookieOf(r);
}
const setKeys = (on: boolean) => {
  for (const [k, v] of Object.entries({ POK_KEY_ID: "kid", POK_KEY_SECRET: "secret", POK_MERCHANT_ID: "m-1", POK_TEST_EMAILS: "buyer@example.com, plan@example.com" })) {
    if (on) process.env[k] = v;
    else delete process.env[k];
  }
};

afterEach(() => {
  vi.unstubAllGlobals();
  setKeys(false);
});

describe("POK card payments", () => {
  it("stays off until the POK keys are set", async () => {
    const cookie = await customer("off@example.com");
    expect(await (await pay.GET(req("pay/pok", { cookie }))).json()).toEqual({ enabled: false });
    const r = await pay.POST(req("pay/pok", { json: { plan: "yearly" }, cookie }));
    expect(r.status).toBe(503);
  });

  it("starts a payment, and extends the licence once POK says it is paid", async () => {
    setKeys(true);
    const cookie = await customer("buyer@example.com");
    expect(await (await pay.GET(req("pay/pok", { cookie }))).json()).toEqual({ enabled: true });
    const calls = fakePok({ amount: 199, currencyCode: "EUR", isCompleted: false });

    const start = await pay.POST(req("pay/pok", { json: { plan: "yearly" }, cookie }));
    expect(await start.json()).toEqual({ url: "https://pay.pokpay.io/x" });
    const create = calls.find((c) => c.method === "POST" && c.url.endsWith("/sdk-orders"))!;
    expect(create.url).toBe("https://api-staging.pokpay.io/merchants/m-1/sdk-orders");
    expect(create.auth).toBe("Bearer tok");
    expect(create.body).toMatchObject({ amount: 199, currencyCode: "EUR", autoCapture: true });
    const ref = String(create.body!.merchantCustomReference);
    expect(create.body!.redirectUrl).toBe(`https://studio.example/account?payment=${ref}`);
    expect(create.body!.webhookUrl).toBe(`https://studio.example/api/pay/pok/webhook?ref=${ref}`);

    // Not paid yet: nothing changes.
    expect(await state(await pay.POST(req("pay/pok", { json: { action: "check", ref }, cookie })))).toBe("pending");
    expect((await accounts.findByEmail("buyer@example.com"))!.licence.plan).toBe("trial");

    // POK confirms; the webhook body is ignored and POK is asked directly.
    fakePok({ amount: 199, currencyCode: "EUR", isCompleted: true, merchantCustomReference: ref });
    await hook.POST(new Request(`https://studio.example/api/pay/pok/webhook?ref=${ref}`, { method: "POST", body: "{}" }));
    let a = (await accounts.findByEmail("buyer@example.com"))!;
    expect(a.licence.plan).toBe("yearly");
    expect(a.payments).toHaveLength(1);
    expect(a.payments[0]).toMatchObject({ orderId: "POK-ord-1", amount: "199.00", note: "Card payment (POK test)" });

    // Coming back to the account page, or a repeated webhook, does not pay twice.
    expect(await state(await pay.POST(req("pay/pok", { json: { action: "check", ref }, cookie })))).toBe("paid");
    await hook.POST(new Request(`https://studio.example/api/pay/pok/webhook?ref=${ref}`, { method: "POST" }));
    a = (await accounts.findByEmail("buyer@example.com"))!;
    expect(a.payments).toHaveLength(1);

    // Another customer cannot use this payment.
    const other = await customer("other@example.com");
    expect(await state(await pay.POST(req("pay/pok", { json: { action: "check", ref }, cookie: other })))).toBe("unknown");
  });

  it("on POK's test system, only the listed test accounts can pay by card", async () => {
    setKeys(true);
    const cookie = await customer("stranger@example.com");
    expect(await (await pay.GET(req("pay/pok", { cookie }))).json()).toEqual({ enabled: false });
    expect(await (await pay.GET(req("pay/pok"))).json()).toEqual({ enabled: false }); // signed out
    expect((await pay.POST(req("pay/pok", { json: { plan: "yearly" }, cookie }))).status).toBe(503);
    process.env.POK_ENV = "production";
    expect(await (await pay.GET(req("pay/pok", { cookie }))).json()).toEqual({ enabled: true });
    delete process.env.POK_ENV;
  });

  it("refuses a 'paid' order with the wrong amount, currency or reference, or that was cancelled", () => {
    const rec = { ref: "r1", amount: 199, currency: "EUR" };
    expect(isPaidMatch({ isCompleted: true, amount: 199, currencyCode: "EUR" }, rec)).toBe(true);
    expect(isPaidMatch({ status: "completed", amount: "199.00", currencyCode: "eur" }, rec)).toBe(true);
    expect(isPaidMatch({ isCompleted: true, amount: 19, currencyCode: "EUR" }, rec)).toBe(false);
    expect(isPaidMatch({ isCompleted: true, amount: 199, currencyCode: "ALL" }, rec)).toBe(false);
    expect(isPaidMatch({ isCompleted: true, amount: 199, currencyCode: "EUR", merchantCustomReference: "x" }, rec)).toBe(false);
    expect(isPaidMatch({ isCompleted: true, isCanceled: true, amount: 199, currencyCode: "EUR" }, rec)).toBe(false);
    expect(isPaidMatch({ isCompleted: false, amount: 199, currencyCode: "EUR" }, rec)).toBe(false);
  });

  it("rejects an unknown plan and a webhook for an unknown payment", async () => {
    setKeys(true);
    fakePok({});
    const cookie = await customer("plan@example.com");
    expect((await pay.POST(req("pay/pok", { json: { plan: "lifetime" }, cookie }))).status).toBe(400);
    expect((await hook.POST(new Request("https://studio.example/api/pay/pok/webhook?ref=nope", { method: "POST" }))).status).toBe(200);
  });
});

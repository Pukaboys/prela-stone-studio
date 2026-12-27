import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "jeo-fature-test-"));
process.env.SITE_URL = "https://studio.example";

const signup = await import("@/app/api/auth/signup/route");
const pay = await import("@/app/api/pay/pok/route");
const invoiceRoute = await import("@/app/api/account/invoice/route");
const accounts = await import("@/lib/accounts");
const f = await import("@/lib/fature");
import type { Payment } from "@/lib/accounts";

let n = 1;
function req(path: string, o: { json?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = { host: "studio.example", "x-forwarded-for": `198.19.0.${n++}` };
  if (o.cookie) headers.cookie = o.cookie;
  if (o.json !== undefined) Object.assign(headers, { "content-type": "application/json", origin: "https://studio.example" });
  return new Request("https://studio.example/api/" + path, { method: o.json !== undefined ? "POST" : "GET", headers, body: o.json !== undefined ? JSON.stringify(o.json) : undefined });
}
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];

const SETTINGS = {
  POK_KEY_ID: "kid",
  POK_KEY_SECRET: "secret",
  POK_MERCHANT_ID: "m-1",
  POK_TEST_EMAILS: "buyer@example.com, retry@example.com, testcard@example.com",
  FATURE_API_TOKEN: "7|fature-token",
  FATURE_CLIENT_ID: "ft_id_test",
  FATURE_CLIENT_SECRET: "ft_sk_test",
};
const set = (on: boolean) => {
  for (const [k, v] of Object.entries(SETTINGS)) {
    if (on) process.env[k] = v;
    else delete process.env[k];
  }
};
afterEach(() => {
  vi.unstubAllGlobals();
  set(false);
});

type Call = { method: string; url: string; body?: Record<string, unknown>; headers: Headers };
/** Fake POK (order paid) and fake fature.al; `fature` answers each invoice call. */
function fakeApis(fature: (c: Call) => Response) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const c: Call = { method: init.method ?? "GET", url, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) };
    calls.push(c);
    if (url.endsWith("/auth/sdk/login")) return Response.json({ data: { accessToken: "tok", expiresAt: new Date(Date.now() + 3600e3).toISOString() } });
    if (c.method === "POST" && url.endsWith("/sdk-orders"))
      return Response.json({ data: { sdkOrder: { id: "ord-" + n, amount: c.body!.amount, currencyCode: "EUR", _self: { confirmUrl: "https://pay.pokpay.io/x" } } } });
    if (url.includes("/sdk-orders/")) return Response.json({ data: { sdkOrder: { id: url.split("/").pop(), amount: 199, currencyCode: "EUR", isCompleted: true } } });
    if (url.includes("/exchange-rates")) return Response.json({ status: true, data: { rates: { ALL: 1, EUR: 98.5 } } });
    if (url.includes("fature.al")) return fature(c);
    return new Response("{}", { status: 404 });
  });
  return calls;
}

async function buyYearly(email: string) {
  const cookie = cookieOf(await signup.POST(req("auth/signup", { json: { acceptTerms: true, email, password: "marble-2026-ok" } })));
  const start = await pay.POST(req("pay/pok", { json: { plan: "yearly" }, cookie }));
  expect(start.status).toBe(200);
  const account = (await accounts.currentSession(req("auth/me", { cookie })))!.account;
  // The first payment of this test file: its record is the only one so far.
  const ref = (await (await import("node:fs/promises")).readdir(join(process.env.DATA_DIR!, "pok-orders")))[0].replace(/\.json$/, "");
  return { cookie, account, ref };
}

describe("the invoice for a licence payment", () => {
  const payment = (o: Partial<Payment> = {}): Payment => ({ orderId: "POK-ord-9", plan: "yearly", amount: "199.00", currency: "EUR", at: new Date().toISOString(), ...o });

  it("is a card sale with the VAT taken out of the price paid", () => {
    const b = f.invoiceBody(payment(), { vat: 20, vatExempt: "" }, 98.5);
    expect(b).toMatchObject({ internalId: "JEO-POK-ord-9", payment_method: "CARD", currency: "EUR", exchange_rate: 98.5 });
    expect(b.lines).toEqual([
      { product_name: "Jeo Stone Studio - abonim vjetor (12 muaj)", product_code: "JEO-YEARLY", unit: "copë", unit_code: "C62", quantity: 1, price: 165.83, total: 165.83, vat: 20 },
    ]);
    const monthly = f.invoiceBody(payment({ plan: "monthly", amount: "19.00" }), { vat: 0, vatExempt: "TYPE_1" }, 98.5);
    expect((monthly.lines as Record<string, unknown>[])[0]).toMatchObject({ price: 19, vat: 0, vat_exempt_type: "TYPE_1", product_code: "JEO-MONTHLY" });
    expect(() => f.invoiceBody(payment(), { vat: 20, vatExempt: "" })).toThrow(/exchange rate/);
  });

  it("finds recent card payments still missing their invoice", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    const list = [
      { id: "a", payments: [payment({ orderId: "POK-1", at: "2026-12-15T10:00:00Z" }), payment({ orderId: "POK-2", at: "2026-12-01T10:00:00Z" }), payment({ orderId: "BANK-3", at: "2026-12-15T10:00:00Z" })] },
      { id: "b", payments: [payment({ orderId: "POK-4", at: "2026-12-15T10:00:00Z", invoice: { internalId: "x", env: "sandbox", id: 1, issuedAt: "" } })] },
    ];
    expect(f.missingInvoices(list, now)).toEqual([
      { accountId: "a", orderId: "POK-1" },
      { accountId: "b", orderId: "POK-4" }, // issued, but no NIVF yet
    ]);
  });

  it("is issued when POK confirms the payment, and the customer can open it", async () => {
    set(true);
    const calls = fakeApis((c) => {
      if (c.url.includes("/invoice/print/")) return new Response("%PDF-1.4", { headers: { "Content-Type": "application/pdf" } });
      return Response.json({ status: true, data: { invoice: { id: 154, number: "154/2026/ab123cd456", iic: "A".repeat(32), fic: "1b2c-fic", verifyURL: "https://efiskalizimi-app.tatime.gov.al/invoice-check/#/verify?iic=x" } } });
    });
    const { cookie, account, ref } = await buyYearly("buyer@example.com");
    const check = await pay.POST(req("pay/pok", { json: { action: "check", ref }, cookie }));
    const body = (await check.json()) as { state: string; account: { payments: Payment[] } };
    expect(body.state).toBe("paid");
    expect(body.account.payments[0].invoice).toMatchObject({ number: "154/2026/ab123cd456", fic: "1b2c-fic", env: "sandbox", id: 154 });

    const issue = calls.find((c) => c.url === "https://demo.fature.al/api/v1/invoice/cash")!;
    expect(issue.headers.get("authorization")).toBe("Bearer 7|fature-token");
    expect(issue.headers.get("x-client-id")).toBe("ft_id_test");
    expect(issue.headers.get("x-client-secret")).toBe("ft_sk_test");
    expect(issue.body).toMatchObject({ payment_method: "CARD", currency: "EUR", exchange_rate: 98.5 });
    // Default: small business without VAT, so the line is the full price at 0% and no exemption type.
    expect((issue.body!.lines as Record<string, unknown>[])[0]).toEqual(expect.objectContaining({ price: 199, total: 199, vat: 0 }));
    expect((issue.body!.lines as Record<string, unknown>[])[0]).not.toHaveProperty("vat_exempt_type");

    const orderId = body.account.payments[0].orderId;
    const pdf = await invoiceRoute.GET(req("account/invoice?order=" + encodeURIComponent(orderId), { cookie }));
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(await pdf.text()).toBe("%PDF-1.4");
    // Someone else's payment: not found.
    const other = cookieOf(await signup.POST(req("auth/signup", { json: { acceptTerms: true, email: "other@example.com", password: "marble-2026-ok" } })));
    expect((await invoiceRoute.GET(req("account/invoice?order=" + encodeURIComponent(orderId), { cookie: other }))).status).toBe(404);
    expect((await accounts.getAccount(account.id))!.payments[0].invoice?.number).toBe("154/2026/ab123cd456");
  });

  it("never blocks the payment, and is retried with the same internalId", async () => {
    set(true);
    let up = false;
    const calls = fakeApis(() => (up ? Response.json({ status: true, data: { invoice: { id: 155, number: "155/2026/x", fic: null } } }) : new Response("{}", { status: 503 })));
    const before = (await import("node:fs/promises")).readdir(join(process.env.DATA_DIR!, "pok-orders"));
    const known = new Set(await before);
    const cookie = cookieOf(await signup.POST(req("auth/signup", { json: { acceptTerms: true, email: "retry@example.com", password: "marble-2026-ok" } })));
    await pay.POST(req("pay/pok", { json: { plan: "yearly" }, cookie }));
    const ref = (await (await import("node:fs/promises")).readdir(join(process.env.DATA_DIR!, "pok-orders"))).find((x) => !known.has(x))!.replace(/\.json$/, "");
    const r = (await (await pay.POST(req("pay/pok", { json: { action: "check", ref }, cookie }))).json()) as { state: string; account: { id: string; payments: Payment[] } };
    expect(r.state).toBe("paid"); // the licence is extended even though fature.al is down
    expect(r.account.payments[0].invoice).toBeUndefined();

    up = true;
    expect(await f.retryMissingInvoices()).toBe(1);
    const p = (await accounts.getAccount(r.account.id))!.payments[0];
    expect(p.invoice).toMatchObject({ id: 155, number: "155/2026/x" });
    expect(p.invoice?.fic).toBeUndefined();
    const sent = calls.filter((c) => c.url.endsWith("/invoice/cash")).map((c) => c.body!.internalId);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toBe(sent[1]);

    // NIVF arrives later: read, not issued again.
    const details = fakeApis(() => Response.json({ status: true, data: { id: 155, number: "155/2026/x", fic: "9f-fic" } }));
    await f.retryMissingInvoices();
    expect(details.some((c) => c.url.includes("/invoice/details/" + p.invoice!.internalId))).toBe(true);
    expect(details.some((c) => c.url.endsWith("/invoice/cash"))).toBe(false);
    expect((await accounts.getAccount(r.account.id))!.payments[0].invoice?.fic).toBe("9f-fic");
  });

  it("is never a real invoice for a test-card payment (POK staging, fature.al live)", async () => {
    set(true);
    process.env.FATURE_ENV = "live";
    try {
      const calls = fakeApis(() => Response.json({ status: true, data: { invoice: { id: 1, number: "1/2026/x", fic: "f" } } }));
      const known = new Set(await (await import("node:fs/promises")).readdir(join(process.env.DATA_DIR!, "pok-orders")));
      const cookie = cookieOf(await signup.POST(req("auth/signup", { json: { acceptTerms: true, email: "testcard@example.com", password: "marble-2026-ok" } })));
      await pay.POST(req("pay/pok", { json: { plan: "yearly" }, cookie }));
      const ref = (await (await import("node:fs/promises")).readdir(join(process.env.DATA_DIR!, "pok-orders"))).find((x) => !known.has(x))!.replace(/\.json$/, "");
      const r = (await (await pay.POST(req("pay/pok", { json: { action: "check", ref }, cookie }))).json()) as { state: string; account: { payments: Payment[] } };
      expect(r.state).toBe("paid");
      expect(r.account.payments[0].note).toBe("Card payment (POK test)");
      expect(r.account.payments[0].invoice).toBeUndefined();
      await f.retryMissingInvoices();
      expect(calls.some((c) => c.url.includes("fature.al"))).toBe(false);
    } finally {
      delete process.env.FATURE_ENV;
    }
  });

  it("stays off without a fature.al token", async () => {
    expect(await f.fatureConfig()).toBeNull();
    expect(await f.ensureInvoice("00000000-0000-0000-0000-000000000000", "POK-x")).toBeNull();
  });
});

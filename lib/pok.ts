/**
 * Card payments through POK (pokpay.io), the hosted checkout.
 *
 * Off until these settings exist (server environment file):
 *   POK_KEY_ID, POK_KEY_SECRET  API key from the POK merchant dashboard
 *   POK_MERCHANT_ID             your merchant id
 *   POK_ENV                     "production" for real payments; anything else uses staging
 *   POK_TEST_EMAILS             staging only: comma-separated account emails that see card
 *                               payment (staging accepts test cards, so it must never be
 *                               open to everyone: a test card would buy a real licence)
 *
 * Flow: the customer picks a plan → we create a POK order and keep a record
 * of it (pok-orders/<ref>.json) → the customer pays on POK's page → POK
 * calls our webhook and sends the customer back to /account. Either way we
 * fetch the order from POK ourselves (POK webhooks are not signed) and only
 * extend the licence when POK says it is paid and the amount, currency and
 * reference match our record. Applying a payment is idempotent.
 */
import { applyPayment, getAccount, withAccountLock, type Account } from "@/lib/accounts";
import { invoiceQuietly } from "@/lib/fature";
import { planById, type PlanId } from "@/lib/plans";
import { getSetting, getStore } from "@/lib/storage";

export const POK_CURRENCY = "EUR";
const KEY = (ref: string) => `pok-orders/${ref}.json`;

export type PokRecord = {
  ref: string;
  accountId: string;
  plan: PlanId;
  amount: number;
  currency: string;
  sdkOrderId: string;
  createdAt: string;
  paidAt?: string;
};

type Config = { keyId: string; keySecret: string; merchantId: string; base: string; live: boolean; testEmails: string[] };

export async function pokConfig(): Promise<Config | null> {
  const [keyId, keySecret, merchantId, env, test] = await Promise.all(["POK_KEY_ID", "POK_KEY_SECRET", "POK_MERCHANT_ID", "POK_ENV", "POK_TEST_EMAILS"].map((n) => getSetting(n)));
  if (!keyId?.trim() || !keySecret?.trim() || !merchantId?.trim()) return null;
  const live = env?.trim().toLowerCase() === "production";
  const base = live ? "https://api.pokpay.io" : "https://api-staging.pokpay.io";
  const testEmails = (test ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return { keyId: keyId.trim(), keySecret: keySecret.trim(), merchantId: merchantId.trim(), base, live, testEmails };
}
/** May this account pay by card? Live: everyone. Staging (test cards): only POK_TEST_EMAILS. */
export async function pokEnabledFor(a: Pick<Account, "email"> | null) {
  const c = await pokConfig();
  if (!c || !a) return false;
  return c.live || c.testEmails.includes(a.email.toLowerCase());
}

export class PokError extends Error {}
/** Note on payments made with POK's staging (test cards): these never get a real fiscal invoice. */
export const POK_TEST_NOTE = "Card payment (POK test)";

// ------------------------------------------------------------------ API
let token: { value: string; until: number; key: string } | null = null;

async function call(c: Config, method: "GET" | "POST", path: string, data?: unknown, auth = true): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (data !== undefined) headers["Content-Type"] = "application/json";
  if (auth) headers.Authorization = "Bearer " + (await login(c));
  const res = await fetch(c.base + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(20000) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 && auth) token = null; // try a fresh login next time
  if (!res.ok) throw new PokError(`POK ${method} ${path.replace(/[a-f0-9-]{20,}/gi, "…")} failed (${res.status}): ${String(json.message ?? "")}`.trim());
  return json;
}

async function login(c: Config) {
  const key = c.base + "|" + c.keyId;
  if (token && token.key === key && token.until > Date.now() + 30e3) return token.value;
  const r = await call(c, "POST", "/auth/sdk/login", { keyId: c.keyId, keySecret: c.keySecret }, false);
  const d = (r.data ?? {}) as { accessToken?: string; expiresAt?: string };
  if (!d.accessToken) throw new PokError("POK login returned no access token.");
  const at = d.expiresAt ? Date.parse(d.expiresAt) : NaN;
  token = { value: d.accessToken, until: Number.isFinite(at) ? at : Date.now() + 10 * 60e3, key };
  return token.value;
}

type SdkOrder = {
  id?: string;
  amount?: number | string;
  currencyCode?: string;
  merchantCustomReference?: string;
  isCompleted?: boolean;
  isCanceled?: boolean;
  isRefunded?: boolean;
  status?: string;
  _self?: { confirmUrl?: string };
  self?: { confirmUrl?: string };
};

/** The order inside a POK response (data.sdkOrder, sdkOrder, data or the body itself). */
export function extractOrder(body: unknown): SdkOrder | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const data = (b.data ?? {}) as Record<string, unknown>;
  for (const o of [data.sdkOrder, b.sdkOrder, data, b]) if (o && typeof o === "object" && typeof (o as SdkOrder).id === "string") return o as SdkOrder;
  return null;
}

/** Paid, and exactly what we asked for. */
export function isPaidMatch(o: SdkOrder, rec: Pick<PokRecord, "ref" | "amount" | "currency">) {
  if (o.isCanceled || o.isRefunded) return false;
  const status = String(o.status ?? "").toUpperCase();
  const done = o.isCompleted === true || ["COMPLETED", "CAPTURED", "PAID"].includes(status);
  return (
    done &&
    String(o.currencyCode ?? "").toUpperCase() === rec.currency &&
    Math.abs(Number(o.amount) - rec.amount) < 0.01 &&
    (o.merchantCustomReference === undefined || o.merchantCustomReference === rec.ref)
  );
}

// ------------------------------------------------------------------ records
async function readRecord(ref: string): Promise<PokRecord | null> {
  if (!/^[a-f0-9-]{36}$/.test(ref)) return null;
  const obj = await (await getStore()).get(KEY(ref));
  if (!obj) return null;
  try {
    return JSON.parse(await new Response(obj.body as BodyInit).text()) as PokRecord;
  } catch {
    return null;
  }
}
const writeRecord = async (r: PokRecord) => (await getStore()).put(KEY(r.ref), JSON.stringify(r, null, 2), "application/json");

/** Start a payment: returns POK's payment page for the customer. */
export async function startPayment(a: Account, planId: unknown, site: string): Promise<{ ref: string; url: string }> {
  const c = await pokConfig();
  if (!c || !(await pokEnabledFor(a))) throw new PokError("Card payment is not available yet.");
  const plan = planById(planId);
  if (!plan) throw new PokError("Unknown plan.");
  const ref = crypto.randomUUID();
  const r = await call(c, "POST", `/merchants/${encodeURIComponent(c.merchantId)}/sdk-orders`, {
    amount: plan.price,
    currencyCode: POK_CURRENCY,
    autoCapture: true,
    products: [{ name: `Jeo Stone Studio ${plan.id === "yearly" ? "yearly" : "monthly"} plan`, quantity: 1, price: plan.price }],
    description: `Jeo Stone Studio, ${plan.id} plan, ${a.email}`,
    merchantCustomReference: ref,
    redirectUrl: `${site}/account?payment=${ref}`,
    failRedirectUrl: `${site}/account?payment=failed`,
    webhookUrl: `${site}/api/pay/pok/webhook?ref=${ref}`,
    expiresAfterMinutes: 60,
  });
  const o = extractOrder(r);
  const url = o?._self?.confirmUrl ?? o?.self?.confirmUrl;
  if (!o?.id || !url) throw new PokError("POK did not return a payment page.");
  await writeRecord({ ref, accountId: a.id, plan: plan.id, amount: plan.price, currency: POK_CURRENCY, sdkOrderId: o.id, createdAt: new Date().toISOString() });
  return { ref, url };
}

/**
 * Ask POK whether this payment went through; if so, extend the licence once.
 * Returns "paid" (now or before), "pending", or "unknown" (no such payment).
 */
export async function settle(ref: string, accountId?: string): Promise<{ state: "paid" | "pending" | "unknown"; account?: Account }> {
  const rec = await readRecord(ref);
  if (!rec || (accountId && rec.accountId !== accountId)) return { state: "unknown" };
  return withAccountLock("pok:" + ref, async () => {
    const fresh = (await readRecord(ref))!;
    if (fresh.paidAt) return { state: "paid" as const };
    const c = await pokConfig();
    if (!c) return { state: "pending" as const };
    const o = extractOrder(await call(c, "GET", `/merchants/${encodeURIComponent(c.merchantId)}/sdk-orders/${encodeURIComponent(fresh.sdkOrderId)}`));
    if (!o || o.id !== fresh.sdkOrderId || !isPaidMatch(o, fresh)) return { state: "pending" as const };
    const account = await withAccountLock(fresh.accountId, async () => {
      const a = await getAccount(fresh.accountId);
      return a ? applyPayment(a, `POK-${fresh.sdkOrderId}`, fresh.plan, fresh.amount.toFixed(2), c.live ? "Card payment (POK)" : POK_TEST_NOTE) : null;
    });
    if (!account) return { state: "unknown" as const };
    await writeRecord({ ...fresh, paidAt: new Date().toISOString() });
    // Fiscal invoice for the sale (lib/fature.ts). A failure is retried later and never undoes the payment.
    if (await invoiceQuietly(account.id, `POK-${fresh.sdkOrderId}`)) return { state: "paid" as const, account: (await getAccount(account.id)) ?? account };
    return { state: "paid" as const, account };
  });
}

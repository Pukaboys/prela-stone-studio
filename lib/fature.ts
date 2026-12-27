/**
 * Fiscal invoices for licence sales, through fature.al
 * (https://fature.al/docs/api), from Jeo Stone Studio's own fature.al account.
 *
 * When POK confirms a card payment, the payment gets a fiscal invoice: a cash
 * sale paid by CARD (the usual type for a card payment), one line for the plan,
 * the price the customer paid (VAT included when the business charges VAT). The invoice number, fiscal codes
 * and tax-office link are kept on the payment, and the customer can open the
 * PDF from My account.
 *
 * Off until these settings exist (server environment file):
 *   FATURE_API_TOKEN       API token of a fature.al user with a cash register (TCR)
 *                          (fature.al → Konfigurime → API Tokens)
 *   FATURE_ENV             "live" for real fiscal invoices; anything else uses demo.fature.al
 *   FATURE_CLIENT_ID, FATURE_CLIENT_SECRET   the app keys fature.al issued (sent when set)
 *   FATURE_VAT             VAT % included in the plan prices: 0 (default: small business,
 *                          not registered for VAT), or 20, 10, 6 once registered
 *   FATURE_VAT_EXEMPT      only for a VAT-registered business selling VAT-exempt: fature.al's
 *                          exemption type (e.g. TYPE_1); leave unset for a small business
 *
 * Every invoice is sent with internalId JEO-<payment id>. fature.al answers a
 * known internalId with the invoice it already has, so a retry after a
 * timeout or crash never makes a second invoice.
 */
import { getAccount, listAccounts, withAccountLock, saveAccount, type Account, type Payment } from "@/lib/accounts";
import { planById } from "@/lib/plans";
import { getSetting } from "@/lib/storage";

export type FatureEnv = "live" | "sandbox";
export const FATURE_BASE: Record<FatureEnv, string> = { live: "https://fature.al/api/v1", sandbox: "https://demo.fature.al/api/v1" };
const USER_AGENT = "JeoStoneStudio/1.0";

/** Kept on the payment once fature.al has issued it. */
export type PaymentInvoice = {
  internalId: string;
  env: FatureEnv;
  id?: number;
  number?: string;
  /** NSLF. */
  iic?: string;
  /** NIVF; missing while the tax office has not answered yet (fature.al retries). */
  fic?: string;
  verifyUrl?: string;
  issuedAt: string;
};

export class FatureError extends Error {
  constructor(
    message: string,
    /** Safe to try again later with the same internalId. */
    readonly retry = false,
  ) {
    super(message);
  }
}

type Config = { env: FatureEnv; token: string; clientId: string; clientSecret: string; vat: number; vatExempt: string };

export async function fatureConfig(): Promise<Config | null> {
  const [token, env, id, secret, vat, exempt] = await Promise.all(
    ["FATURE_API_TOKEN", "FATURE_ENV", "FATURE_CLIENT_ID", "FATURE_CLIENT_SECRET", "FATURE_VAT", "FATURE_VAT_EXEMPT"].map((n) => getSetting(n)),
  );
  if (!token?.trim()) return null;
  const rate = vat?.trim() ? Number(vat) : 0;
  return {
    env: env?.trim().toLowerCase() === "live" ? "live" : "sandbox",
    token: token.trim().replace(/^Bearer\s+/i, ""),
    clientId: id?.trim() ?? "",
    clientSecret: secret?.trim() ?? "",
    vat: [0, 6, 10, 20].includes(rate) ? rate : 0,
    vatExempt: exempt?.trim() ?? "",
  };
}

// ------------------------------------------------------------------ API
type Json = Record<string, unknown>;

/** fature.al's message plus the first few reasons it gives (errors: list or field map). */
export function fatureMessage(json: Json): string {
  const errors = json.errors;
  const list = Array.isArray(errors)
    ? errors.map(String)
    : errors && typeof errors === "object"
      ? Object.values(errors as Record<string, unknown>).flatMap((v) => (Array.isArray(v) ? v.map(String) : [String(v)]))
      : [];
  const text = [String(json.message ?? "").trim(), ...list.slice(0, 3)].filter(Boolean);
  return [...new Set(text)].join(" · ").slice(0, 500);
}

const headers = (c: Config, accept = "application/json") => {
  const h: Record<string, string> = { Accept: accept, Authorization: `Bearer ${c.token}`, "User-Agent": USER_AGENT };
  if (c.clientId && c.clientSecret) {
    h["X-Client-Id"] = c.clientId;
    h["X-Client-Secret"] = c.clientSecret;
  }
  return h;
};

/**
 * One call to fature.al. Returns `data` on success; throws FatureError with
 * fature.al's reason otherwise. HTTP 200 with status false is a refusal.
 */
async function call(c: Config, method: "GET" | "POST", path: string, body?: unknown): Promise<Json> {
  const h = headers(c);
  if (body !== undefined) h["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(FATURE_BASE[c.env] + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  } catch {
    throw new FatureError(`fature.al ${method} ${path} did not answer`, true);
  }
  const json = (await res.json().catch(() => ({}))) as Json;
  if (res.ok && json.status !== false && json.success !== false) return (json.data ?? json) as Json;
  // 400/409/429/5xx: not saved or still in progress; the same internalId may be sent again.
  const retry = !res.ok && [400, 409, 429, 500, 502, 503, 504].includes(res.status);
  throw new FatureError(`fature.al ${method} ${path} refused (${res.status}): ${fatureMessage(json) || "no reason given"}`, retry);
}

// ------------------------------------------------------------------ the invoice
const round2 = (n: number) => Math.round(n * 100) / 100;
export const invoiceIdFor = (p: Pick<Payment, "orderId">) => `JEO-${p.orderId}`.replace(/[^\w.-]/g, "-").slice(0, 60);

/** The fature.al request for a licence payment (pure, so it can be tested). */
export function invoiceBody(p: Payment, c: Pick<Config, "vat" | "vatExempt">, exchangeRate?: number): Json {
  const plan = planById(p.plan);
  const gross = round2(Number(p.amount));
  if (!plan || !(gross > 0)) throw new FatureError(`Payment ${p.orderId} has no plan or amount`);
  // The customer paid the plan price with VAT included.
  const price = round2(gross / (1 + c.vat / 100));
  const body: Json = {
    internalId: invoiceIdFor(p),
    payment_method: "CARD",
    lines: [
      {
        product_name: plan.id === "yearly" ? "Jeo Stone Studio - abonim vjetor (12 muaj)" : "Jeo Stone Studio - abonim mujor (1 muaj)",
        product_code: plan.id === "yearly" ? "JEO-YEARLY" : "JEO-MONTHLY",
        unit: "copë",
        unit_code: "C62",
        quantity: 1,
        price,
        total: price,
        vat: c.vat,
        ...(c.vat === 0 && c.vatExempt ? { vat_exempt_type: c.vatExempt } : {}),
      },
    ],
    notes: `Pagesë me kartë (POK) ${p.orderId}`,
  };
  const currency = (p.currency || "EUR").toUpperCase();
  if (currency !== "ALL") {
    if (!exchangeRate) throw new FatureError(`No exchange rate for ${currency}`, true);
    body.currency = currency;
    body.exchange_rate = exchangeRate;
  }
  return body;
}

async function exchangeRate(c: Config, currency: string) {
  const data = await call(c, "GET", "/exchange-rates?source=BOA");
  const rates = ((data.rates as Json | undefined) ?? data) as Json;
  const r = Number(rates[currency]);
  return Number.isFinite(r) && r > 0 ? r : undefined;
}

function fromFature(c: Config, internalId: string, data: Json, old?: PaymentInvoice): PaymentInvoice {
  const inv = ((data.invoice as Json | undefined) ?? data) as Json;
  const s = (k: string) => (typeof inv[k] === "string" && inv[k] ? (inv[k] as string) : undefined);
  return {
    internalId,
    env: c.env,
    id: typeof inv.id === "number" ? inv.id : old?.id,
    number: s("number") ?? old?.number,
    iic: s("iic") ?? old?.iic,
    fic: s("fic") ?? old?.fic,
    verifyUrl: s("verifyURL") ?? s("verifyUrl") ?? old?.verifyUrl,
    issuedAt: old?.issuedAt ?? new Date().toISOString(),
  };
}

/** Card payments that get a fiscal invoice. */
/** Same text as POK_TEST_NOTE in lib/pok.ts (not imported: lib/pok.ts imports this file). */
const TEST_NOTE = "Card payment (POK test)";
export const invoiced = (p: Payment) => p.orderId.startsWith("POK-");
/** Payments older than this are left alone by the automatic retries (an invoice belongs to the day of the sale). */
export const RETRY_HOURS = 48;

/**
 * Make sure this payment has its fiscal invoice (issue it, or read the fiscal
 * code fature.al was still waiting for). Returns the payment's invoice, or
 * null when fature.al is not set up or the payment is not a card payment.
 */
export async function ensureInvoice(accountId: string, orderId: string): Promise<PaymentInvoice | null> {
  const c = await fatureConfig();
  if (!c) return null;
  return withAccountLock("fature:" + accountId, async () => {
    const a = await getAccount(accountId);
    const p = a?.payments.find((x) => x.orderId === orderId);
    if (!a || !p || !invoiced(p)) return null;
    if (c.env === "live" && p.note === TEST_NOTE) return null; // a test-card payment is no sale
    if (p.invoice?.id && (p.invoice.fic || p.invoice.env !== c.env)) return p.invoice;
    const internalId = p.invoice?.internalId ?? invoiceIdFor(p);
    let data: Json;
    if (p.invoice?.id) {
      data = await call(c, "GET", `/invoice/details/${encodeURIComponent(internalId)}`);
    } else {
      const currency = (p.currency || "EUR").toUpperCase();
      const rate = currency === "ALL" ? undefined : await exchangeRate(c, currency);
      data = await call(c, "POST", "/invoice/cash", invoiceBody(p, c, rate));
    }
    const invoice = fromFature(c, internalId, data, p.invoice);
    // Saved under the account's own lock: a payment or sign-in may have changed it meanwhile.
    await withAccountLock(accountId, async () => {
      const fresh = await getAccount(accountId);
      const fp = fresh?.payments.find((x) => x.orderId === orderId);
      if (!fresh || !fp) return;
      fp.invoice = invoice;
      await saveAccount(fresh);
    });
    return invoice;
  });
}

/** ensureInvoice that only logs: a payment must never fail because invoicing did. */
export async function invoiceQuietly(accountId: string, orderId: string) {
  try {
    return await ensureInvoice(accountId, orderId);
  } catch (e) {
    console.error("[fature]", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Card payments of the last RETRY_HOURS without a fiscal invoice or its fiscal code. */
export function missingInvoices(accounts: Pick<Account, "id" | "payments">[], now = Date.now()) {
  return accounts.flatMap((a) =>
    a.payments
      .filter((p) => invoiced(p) && (!p.invoice?.id || !p.invoice.fic) && now - Date.parse(p.at) < RETRY_HOURS * 3600e3)
      .map((p) => ({ accountId: a.id, orderId: p.orderId })),
  );
}

/** Try again every recent card payment whose invoice is missing or unfinished. */
export async function retryMissingInvoices(now = Date.now()) {
  if (!(await fatureConfig())) return 0;
  let done = 0;
  for (const m of missingInvoices(await listAccounts(), now)) if ((await invoiceQuietly(m.accountId, m.orderId))?.id) done++;
  return done;
}

let lastRun = 0;
let running = false;
/** Start a retry run if the last one was more than 15 minutes ago (never blocks the caller). */
export function invoicesSoon() {
  if (running || Date.now() - lastRun < 15 * 60e3) return;
  lastRun = Date.now();
  running = true;
  retryMissingInvoices()
    .catch((e) => console.error("[fature]", e))
    .finally(() => (running = false));
}

/** The invoice PDF from fature.al. */
export async function invoicePdf(inv: PaymentInvoice): Promise<Response | null> {
  const c = await fatureConfig();
  if (!c || !inv.id || inv.env !== c.env) return null;
  const res = await fetch(`${FATURE_BASE[c.env]}/invoice/print/${inv.id}?format=a4`, { headers: headers(c, "application/pdf"), signal: AbortSignal.timeout(30000) }).catch(() => null);
  if (!res?.ok || !(res.headers.get("content-type") ?? "").includes("pdf")) return null;
  return new Response(res.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="fatura-${(inv.number ?? inv.internalId).replace(/[^\w.-]+/g, "-")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

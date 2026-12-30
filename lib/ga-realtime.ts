/**
 * Live website visitors for the admin page, from the Google Analytics Data API
 * (runRealtimeReport: the last 30 minutes). Server only.
 *
 * Settings (see START-HERE.md):
 *   GA_SERVICE_ACCOUNT  the JSON key file (or base64 of it) of a Google Cloud service account that has
 *                       Viewer access to the property. Off while unset.
 *   GA_PROPERTY_ID      optional; the jeostonestudio.com property by default.
 */
import { getSetting } from "@/lib/storage";

const DEFAULT_PROPERTY = "571963250";
const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";

export type Realtime = {
  configured: true;
  /** Users active in the last 30 minutes. */
  active: number;
  /** Active users per minute, oldest first: index 0 is 29 minutes ago, the last is now. */
  perMinute: number[];
  pages: { name: string; users: number }[];
  countries: { name: string; users: number }[];
  devices: { name: string; users: number }[];
  at: string;
};

type Key = { client_email: string; private_key: string; token_uri?: string };

/** The key file as JSON, or base64 of it (one line, safe in a systemd EnvironmentFile). */
function readKey(raw: string): Key {
  let k: Partial<Key>;
  try {
    const text = raw.trim().startsWith("{") ? raw : new TextDecoder().decode(Uint8Array.from(atob(raw.trim()), (c) => c.charCodeAt(0)));
    k = JSON.parse(text);
  } catch {
    throw new Error("GA_SERVICE_ACCOUNT is not valid: use the whole key file, as JSON or base64.");
  }
  if (!k.client_email || !k.private_key) throw new Error("GA_SERVICE_ACCOUNT needs client_email and private_key.");
  return k as Key;
}

const b64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const b64urlText = (text: string) => b64url(new TextEncoder().encode(text));

async function signJwt(key: Key, now: number): Promise<string> {
  const header = b64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64urlText(
    JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: key.token_uri || "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }),
  );
  const pem = key.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const cryptoKey = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", cryptoKey, new TextEncoder().encode(`${header}.${claims}`));
  return `${header}.${claims}.${b64url(new Uint8Array(sig))}`;
}

let token: { value: string; until: number; email: string } | null = null;
async function accessToken(key: Key): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (token && token.email === key.client_email && token.until > now + 60) return token.value;
  const r = await fetch(key.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: await signJwt(key, now) }),
  });
  const data = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!r.ok || !data.access_token) throw new Error("Google refused the service account key: " + (data.error_description ?? r.status));
  token = { value: data.access_token, until: now + (data.expires_in ?? 3600), email: key.client_email };
  return token.value;
}

type Row = { dimensionValues?: { value: string }[]; metricValues: { value: string }[] };
async function report(property: string, bearer: string, dimension?: string, limit = 6): Promise<Row[]> {
  const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${property}:runRealtimeReport`, {
    method: "POST",
    headers: { Authorization: "Bearer " + bearer, "Content-Type": "application/json" },
    body: JSON.stringify({
      metrics: [{ name: "activeUsers" }],
      ...(dimension ? { dimensions: [{ name: dimension }], limit, orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }] } : {}),
    }),
  });
  const data = (await r.json().catch(() => ({}))) as { rows?: Row[]; error?: { message?: string } };
  if (!r.ok) {
    const why = data.error?.message ?? `status ${r.status}`;
    throw new Error(r.status === 403 ? `The service account has no access to property ${property}: add it as Viewer in Analytics. (${why})` : why);
  }
  return data.rows ?? [];
}

const list = (rows: Row[]) =>
  rows.map((r) => ({ name: r.dimensionValues?.[0]?.value || "(not set)", users: Number(r.metricValues[0]?.value) || 0 }));

let cache: { data: Realtime; until: number } | null = null;

/** null while GA_SERVICE_ACCOUNT is unset. Cached for 20 seconds, so several open admin tabs cost one set of calls. */
export async function realtime(): Promise<Realtime | null> {
  const raw = await getSetting("GA_SERVICE_ACCOUNT");
  if (!raw) return null;
  if (cache && cache.until > Date.now()) return cache.data;
  const key = readKey(raw);
  const property = ((await getSetting("GA_PROPERTY_ID")) || DEFAULT_PROPERTY).replace(/^properties\//, "");
  const bearer = await accessToken(key);
  const [total, minutes, pages, countries, devices] = await Promise.all([
    report(property, bearer),
    report(property, bearer, "minutesAgo", 30),
    report(property, bearer, "unifiedScreenName", 8),
    report(property, bearer, "country", 8),
    report(property, bearer, "deviceCategory", 4),
  ]);
  const perMinute = Array<number>(30).fill(0);
  for (const r of minutes) {
    const ago = Number(r.dimensionValues?.[0]?.value);
    if (ago >= 0 && ago < 30) perMinute[29 - ago] = Number(r.metricValues[0]?.value) || 0;
  }
  const data: Realtime = {
    configured: true,
    active: Number(total[0]?.metricValues[0]?.value) || 0,
    perMinute,
    pages: list(pages),
    countries: list(countries),
    devices: list(devices),
    at: new Date().toISOString(),
  };
  cache = { data, until: Date.now() + 20_000 };
  return data;
}

/** Test helper: the admin page's own sign-in, and turning on two-step login. */
import { hotp, stepAt } from "@/lib/totp";

let n = 1;
function post(path: string, json: unknown, cookie?: string) {
  return new Request("https://studio.example/api/admin/" + path, {
    method: "POST",
    headers: { host: "studio.example", origin: "https://studio.example", "content-type": "application/json", "x-forwarded-for": `198.20.0.${n++ % 250}`, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(json),
  });
}
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];

export async function sessionAction(json: unknown, cookie?: string) {
  return (await import("@/app/api/admin/session/route")).POST(post("session", json, cookie));
}
export async function twoStepAction(json: unknown, cookie: string) {
  return (await import("@/app/api/admin/2fa/route")).POST(post("2fa", json, cookie));
}

/** Sign in on the admin page; `code` is a two-step or recovery code. Returns the cookie. */
export async function adminSignIn(email: string, password: string, code?: string) {
  const r = await sessionAction({ action: "login", email, password, code });
  if (r.status !== 200) throw new Error(`admin sign-in failed (${r.status}): ` + (await r.text()));
  return cookieOf(r);
}

/** First sign-in of the owner: password, then two-step setup. */
export async function openAdmin(email: string, password: string) {
  const cookie = await adminSignIn(email, password);
  const { secret } = (await (await twoStepAction({ action: "start" }, cookie)).json()) as { secret: string };
  const r = await twoStepAction({ action: "confirm", code: hotp(secret, stepAt(Date.now())) }, cookie);
  if (r.status !== 200) throw new Error("two-step setup failed: " + (await r.text()));
  const { recovery } = (await r.json()) as { recovery: string[] };
  return { cookie, secret, recovery };
}

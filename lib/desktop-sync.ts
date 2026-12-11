/**
 * The desktop app's link to the website account (desktop app only): requests
 * signed with this computer's licence ("Authorization: Licence <token>"), and
 * uploading a local project with its slab photos.
 */
import { msg } from "@/lib/msg";
import { validProject, type Project } from "@/lib/model";
import { verifyLicence } from "@/lib/licence-token";
import { getRecord, putRecord, type Customer } from "@/lib/office";
import { getStore, type ObjectStore } from "@/lib/storage";
import { localToken } from "@/lib/studio-access";

export const STORED = /^\/api\/images\?id=([a-zA-Z0-9-]+)$/;
export type Link = { url: string; token: string };

export const syncAvailable = () => typeof process !== "undefined" && process.env.JEO_DESKTOP === "1";
const server = () => String(process.env.JEO_LICENSE_SERVER ?? "").replace(/\/+$/, "");

export async function readJson<T>(store: ObjectStore, key: string): Promise<T | null> {
  const obj = await store.get(key);
  if (!obj) return null;
  return JSON.parse(await new Response(obj.body as BodyInit).text()) as T;
}

/** The website and this computer's licence, or null when not activated. */
export async function link(): Promise<Link | null> {
  const token = await localToken();
  return server() && token ? { url: server(), token } : null;
}

/** The website does not have this project, photo or record. */
export class NotOnWebsite extends Error {}
/** Both copies may hold work: ask before one replaces the other. */
export class SyncConflict extends Error {}

export async function remote(s: Link, path: string, init: RequestInit = {}) {
  const res = await fetch(s.url + path, { ...init, headers: { ...(init.headers as object), Authorization: `Licence ${s.token}` }, redirect: "manual" });
  if (res.status === 401) throw Error(msg("The website did not accept this computer. Sign out of the app and sign in again."));
  if (res.status === 402) throw Error("Your licence has ended. Renew it on your account page on the website.");
  if (!res.ok) {
    const text = await res.text();
    let message = text;
    try {
      message = (JSON.parse(text) as { error?: string }).error ?? text;
    } catch {}
    if (res.status === 404) throw new NotOnWebsite(message.slice(0, 200));
    throw Error(`Website replied ${res.status}: ${message.slice(0, 200)}`);
  }
  return res;
}

/** Every stored photo a project links to. */
export const photos = (p: Project) =>
  [...new Set(p.slabs.flatMap((s) => [s.image, s.edit?.source]).filter((u): u is string => !!u && STORED.test(u)))];

export function relink(p: Project, map: Map<string, string>): Project {
  const r = (u: string) => map.get(u) ?? u;
  return { ...p, slabs: p.slabs.map((s) => ({ ...s, image: r(s.image), ...(s.edit ? { edit: { ...s.edit, source: r(s.edit.source) } } : {}) })) };
}

// ---------------------------------------------------------------- what was synced before
/**
 * Remembered per website account, in settings/sync.json: which photo and
 * customer is which on the website (so nothing is uploaded twice), and what
 * both copies of a project looked like after the last sync (so a change on
 * the other side is noticed).
 */
type Memory = { account: string; photos: Record<string, string>; customers: Record<string, string>; projects: Record<string, { local: string; remote: string }> };
const MEMORY = "settings/sync.json";

async function readMemory(store: ObjectStore, s: Link): Promise<Memory> {
  const account = (await verifyLicence(s.token))?.acc ?? "";
  const saved = await readJson<Memory>(store, MEMORY).catch(() => null);
  return saved && saved.account === account ? saved : { account, photos: {}, customers: {}, projects: {} };
}
const writeMemory = (store: ObjectStore, m: Memory) => store.put(MEMORY, JSON.stringify(m), "application/json");
async function hash(text: string) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function localText(store: ObjectStore, id: string) {
  const obj = await store.get(`projects/${id}.json`);
  return obj ? new Response(obj.body as BodyInit).text() : null;
}
/** `check`: only compared, not a download the account's activity should list. */
async function websiteText(s: Link, id: string, check = true) {
  try {
    return await (await remote(s, `/api/projects?id=${id}${check ? "&check=1" : ""}`)).text();
  } catch (e) {
    if (e instanceof NotOnWebsite) return null;
    throw e;
  }
}
const otherWay = (map: Record<string, string>, value: string) => Object.keys(map).find((k) => map[k] === value);

/** The website's id for a local customer; the customer is added there when new. */
async function pushCustomer(s: Link, store: ObjectStore, m: Memory, id: string): Promise<string | undefined> {
  const there = (await (await remote(s, "/api/customers")).json()) as Customer[];
  const known = m.customers[id] ?? id;
  if (there.some((c) => c.id === known)) return known;
  const mine = await getRecord<Customer>("", "customers", id);
  if (!mine) return undefined;
  const { id: _, ...data } = mine;
  void _;
  const added = (await (await remote(s, "/api/customers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })).json()) as Customer;
  m.customers[id] = added.id;
  return added.id;
}
/** The local id for a website customer; the customer is added here when new. */
async function pullCustomer(s: Link, m: Memory, id: string): Promise<string | undefined> {
  const known = otherWay(m.customers, id) ?? id;
  if (await getRecord<Customer>("", "customers", known)) return known;
  const there = ((await (await remote(s, "/api/customers")).json()) as Customer[]).find((c) => c.id === id);
  if (!there) return undefined;
  await putRecord("", "customers", there);
  return there.id;
}

/**
 * Upload a saved local project and its photos; the website keeps the same
 * project id. Throws SyncConflict when the website has changes this computer
 * has not seen, unless `force`.
 */
export async function pushProject(s: Link, id: string, force = false) {
  const store = await getStore();
  const text = await localText(store, id);
  const local = text ? (JSON.parse(text) as Project) : null;
  if (!text || !local || !validProject(local)) throw Error("Save the project before uploading it.");
  const m = await readMemory(store, s);
  const before = await websiteText(s, id);
  if (before !== null && !force && m.projects[id]?.remote !== (await hash(before)))
    throw new SyncConflict("The website has a different version of this project. Upload or download it under Projects → Website sync first.");

  const map = new Map<string, string>();
  for (const url of photos(local)) {
    const known = m.photos[url];
    if (known) {
      // Uploaded before: use it again while the website still has it.
      try {
        await (await remote(s, known)).body?.cancel();
        map.set(url, known);
        continue;
      } catch (e) {
        if (!(e instanceof NotOnWebsite)) throw e;
      }
    }
    const obj = await store.get("images/" + STORED.exec(url)![1]);
    if (!obj) continue;
    const bytes = await new Response(obj.body as BodyInit).arrayBuffer();
    const up = await remote(s, "/api/images", { method: "POST", headers: { "Content-Type": obj.contentType || "image/jpeg" }, body: bytes });
    const there = ((await up.json()) as { url: string }).url;
    map.set(url, there);
    m.photos[url] = there;
    await writeMemory(store, m);
  }
  const customerId = local.customerId ? await pushCustomer(s, store, m, local.customerId) : undefined;
  const send = relink(local, map);
  if (customerId) send.customerId = customerId;
  else delete send.customerId;
  const json = { "Content-Type": "application/json" };
  await remote(s, "/api/projects", { method: "POST", headers: json, body: JSON.stringify(send) });
  // Saving an existing project keeps its order details there: send them too.
  if (before !== null)
    await remote(s, "/api/projects", {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ id, status: local.status ?? "quote", due: local.due ?? "", notes: local.notes ?? "", customerId: customerId ?? "" }),
    });
  const after = await websiteText(s, id);
  if (after !== null) m.projects[id] = { local: await hash(text), remote: await hash(after) };
  await writeMemory(store, m);
  return { id, photos: map.size };
}

/**
 * Download a website project with its photos. Throws SyncConflict when the
 * copy on this computer has changes the website has not, unless `force`.
 */
export async function pullProject(s: Link, id: string, force = false) {
  const store = await getStore();
  const m = await readMemory(store, s);
  const text = await websiteText(s, id, false);
  if (text === null) throw Error(msg("This project is no longer on the website."));
  const project = JSON.parse(text) as Project;
  if (!validProject(project)) throw Error("The website project could not be read.");
  const mine = await localText(store, id);
  if (mine !== null && !force && m.projects[id]?.local !== (await hash(mine)))
    throw new SyncConflict("This computer has a different version of this project.");

  const map = new Map<string, string>();
  for (const url of photos(project)) {
    const known = otherWay(m.photos, url);
    if (known && (await store.get("images/" + STORED.exec(known)![1]))) {
      map.set(url, known);
      continue;
    }
    const res = await remote(s, url);
    const here = crypto.randomUUID();
    await store.put("images/" + here, await res.arrayBuffer(), res.headers.get("content-type") || "image/jpeg");
    map.set(url, "/api/images?id=" + here);
    m.photos["/api/images?id=" + here] = url;
  }
  const local = relink(project, map);
  const customerId = project.customerId ? await pullCustomer(s, m, project.customerId) : undefined;
  if (customerId) local.customerId = customerId;
  else delete local.customerId;
  const save = JSON.stringify(local);
  await store.put(`projects/${id}.json`, save, "application/json", { name: local.name, status: local.status ?? "quote", customerId: local.customerId ?? "", due: local.due ?? "" });
  m.projects[id] = { local: await hash(save), remote: await hash(text) };
  await writeMemory(store, m);
  return { id, photos: map.size };
}

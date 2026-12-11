/**
 * Office records kept with an account's projects: customers, slab and
 * remnant stock, and the material price catalog.
 *
 *   <prefix>customers/<id>.json
 *   <prefix>stock/<id>.json
 *   <prefix>settings/catalog.json
 *
 * Every record from the browser goes through a clean* function, which keeps
 * only known fields with sane lengths and ranges.
 */
import { msg } from "@/lib/msg";
import { SAFE_ID } from "@/lib/model";
import { DEFAULT_PRICING, validPricing, type Pricing } from "@/lib/pricing";
import { getStore } from "@/lib/storage";

// ------------------------------------------------------------------ types
export type Customer = {
  id: string;
  name: string;
  company: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

import { STOCK_KINDS, STOCK_STATUSES } from "@/lib/stock-statuses";
export { STOCK_KINDS, STOCK_STATUSES };
export type StockItem = {
  id: string;
  kind: (typeof STOCK_KINDS)[number];
  material: string;
  /** Finish (polished, honed, leathered…). */
  finish: string;
  thickness: number;
  w: number;
  h: number;
  /** Photo uploaded with /api/images ("/api/images?id=…"), or "". */
  image: string;
  /** Where it stands in the yard (rack, row…). */
  location: string;
  /** Supplier's slab / block number. */
  ref: string;
  status: (typeof STOCK_STATUSES)[number];
  /** Project it is reserved for or was used in. */
  projectId: string;
  /** Slab a remnant was cut from. */
  fromId: string;
  /** Purchase price of the whole slab (for the remnant value), in the catalog currency. */
  cost: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

export type Material = { id: string; name: string; thickness: number; pricePerM2: number; supplier: string };
export type Catalog = { currency: string; materials: Material[]; /** Labour prices new quotes start with. */ labour: Pricing };

export const LIMITS = { text: 120, long: 2000, customers: 5000, stock: 5000, materials: 500 };

// ------------------------------------------------------------------ cleaning
const str = (v: unknown, max = LIMITS.text) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const n = (v: unknown, lo: number, hi: number, d = 0) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const pick = <T extends readonly string[]>(v: unknown, options: T, d: T[number]): T[number] => (options.includes(v as string) ? (v as T[number]) : d);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const STORED_IMAGE = /^\/api\/images\?id=[a-zA-Z0-9-]+$/;

export function cleanCustomer(raw: unknown, old: Customer | null, now = new Date()): Customer | string {
  const r = obj(raw);
  const c: Customer = {
    id: old?.id ?? crypto.randomUUID(),
    name: str(r.name),
    company: str(r.company),
    phone: str(r.phone, 40),
    email: str(r.email),
    address: str(r.address, 300),
    notes: str(r.notes, LIMITS.long),
    createdAt: old?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
  };
  if (!c.name && !c.company) return msg("Enter the customer's name.");
  return c;
}

export function cleanStock(raw: unknown, old: StockItem | null, now = new Date()): StockItem | string {
  const r = obj(raw);
  const image = str(r.image, 200);
  const id = (v: unknown) => {
    const s = str(v, 64);
    return SAFE_ID.test(s) ? s : "";
  };
  const item: StockItem = {
    id: old?.id ?? crypto.randomUUID(),
    kind: pick(r.kind, STOCK_KINDS, "slab"),
    material: str(r.material),
    finish: str(r.finish, 60),
    thickness: n(r.thickness, 1, 200, 20),
    w: n(r.w, 0, 20000),
    h: n(r.h, 0, 20000),
    image: STORED_IMAGE.test(image) ? image : "",
    location: str(r.location, 80),
    ref: str(r.ref, 80),
    status: pick(r.status, STOCK_STATUSES, "available"),
    projectId: id(r.projectId),
    fromId: id(r.fromId),
    cost: n(r.cost, 0, 1e7),
    notes: str(r.notes, LIMITS.long),
    createdAt: old?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
  };
  if (!item.material) return msg("Enter the material.");
  if (item.w < 10 || item.h < 10) return msg("Enter the size in millimetres.");
  return item;
}

export function cleanCatalog(raw: unknown): Catalog {
  const r = obj(raw);
  const currency = str(r.currency, 8) || DEFAULT_PRICING.currency;
  const materials = (Array.isArray(r.materials) ? r.materials : []).slice(0, LIMITS.materials).flatMap((m): Material[] => {
    const o = obj(m);
    const name = str(o.name);
    if (!name) return [];
    const id = str(o.id, 64);
    return [{ id: SAFE_ID.test(id) ? id : crypto.randomUUID(), name, thickness: n(o.thickness, 1, 200, 20), pricePerM2: n(o.pricePerM2, 0, 1e6), supplier: str(o.supplier, 80) }];
  });
  const labour = { ...DEFAULT_PRICING, ...obj(r.labour), currency };
  return { currency, materials, labour: validPricing(labour) ? (labour as Pricing) : { ...DEFAULT_PRICING, currency } };
}

// ------------------------------------------------------------------ storage
export type Kind = "customers" | "stock";
const key = (prefix: string, kind: Kind, id: string) => `${prefix}${kind}/${id}.json`;

async function readJson<T>(k: string): Promise<T | null> {
  const o = await (await getStore()).get(k);
  if (!o) return null;
  try {
    return JSON.parse(await new Response(o.body as BodyInit).text()) as T;
  } catch {
    return null;
  }
}

export async function getRecord<T>(prefix: string, kind: Kind, id: string): Promise<T | null> {
  return SAFE_ID.test(id) ? readJson<T>(key(prefix, kind, id)) : null;
}
export async function listRecords<T>(prefix: string, kind: Kind): Promise<T[]> {
  const store = await getStore();
  const listed = (await store.list(`${prefix}${kind}/`)).filter((o) => o.key.endsWith(".json"));
  const all: (T | null)[] = await Promise.all(listed.map((o) => readJson<T>(o.key)));
  return all.filter((x): x is T => !!x);
}
export async function putRecord(prefix: string, kind: Kind, rec: { id: string }) {
  await (await getStore()).put(key(prefix, kind, rec.id), JSON.stringify(rec), "application/json");
}
export async function removeRecord(prefix: string, kind: Kind, id: string) {
  if (SAFE_ID.test(id)) await (await getStore()).remove(key(prefix, kind, id));
}
export async function countRecords(prefix: string, kind: Kind) {
  return (await (await getStore()).list(`${prefix}${kind}/`)).length;
}

const catalogKey = (prefix: string) => `${prefix}settings/catalog.json`;
export async function getCatalog(prefix: string): Promise<Catalog> {
  return cleanCatalog(await readJson(catalogKey(prefix)));
}
export async function putCatalog(prefix: string, c: Catalog) {
  await (await getStore()).put(catalogKey(prefix), JSON.stringify(c), "application/json");
}

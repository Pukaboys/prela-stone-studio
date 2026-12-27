/**
 * Customer approval links.
 *
 * The fabricator shares a project; the customer opens a public link (no
 * account), sees the pieces in 3D on the real slab photo and, if the
 * fabricator chooses, the price, then approves it or asks for changes.
 *
 * A share holds a snapshot of the project taken when it was shared, so later
 * edits in the studio do not change what the customer is approving. Sharing
 * the same project again refreshes the snapshot on the same link and asks
 * the customer again.
 *
 * Stored on the website only:
 *   share-links/<token>.json             the share (looked up by the public link)
 *   <prefix>project-shares/<project>.json  { token } so the studio finds its link
 */
import { msg } from "@/lib/msg";
import type { Project } from "@/lib/model";
import { withAccountLock } from "@/lib/accounts";
import { DEFAULT_PRICING, quote, type QuoteLine } from "@/lib/production";
import { getStore } from "@/lib/storage";
import { isLang, type Lang } from "@/lib/i18n";

export type ShareStatus = "pending" | "approved" | "changes";
export type ShareContact = { phone: string; email: string; address: string };
export type ShareAnswer = { status: Exclude<ShareStatus, "pending">; name: string; comment: string; at: string };

export type Share = {
  token: string;
  /** Account that shared it (null: data from before accounts, kept by the owner). */
  accountId: string | null;
  /** Where the account's projects and photos live. */
  prefix: string;
  projectId: string;
  createdAt: string;
  updatedAt: string;
  /** The project as shared; photo links point at /api/share/image. */
  project: Project;
  /** Photo ids (in <prefix>images/) the public link may show. */
  images: string[];
  showPrice: boolean;
  /** Show the piece list (missing on links from before: shown). */
  showPieces?: boolean;
  /** Fabricator name shown to the customer. */
  firm: string;
  /** Note to the customer. */
  message: string;
  /** Fabricator contact shown to the customer, and logo (small data URL). */
  contact: ShareContact;
  logo: string;
  /** Language the customer page opens in. */
  lang: Lang;
  status: ShareStatus;
  /** Customer answers, oldest first (the last one is the current status). */
  answers: ShareAnswer[];
};

/** The quote as the customer sees it: line totals, not the fabricator's rates. */
export type PublicQuote = { lines: Pick<QuoteLine, "code" | "finish" | "label" | "total">[]; subtotal: number; vat: number; total: number };

/** What the public page receives. */
export type PublicShare = {
  /** Only what the page draws: no notes, order details, prices or stock links. */
  project: Project;
  firm: string;
  message: string;
  contact: ShareContact;
  logo: string;
  lang: Lang;
  status: ShareStatus;
  answer: ShareAnswer | null;
  /** When this version was shared; the customer's answer must name it. */
  updatedAt: string;
  quote: PublicQuote | null;
  /** Show the piece list under the 3D view. */
  showPieces: boolean;
  currency: string;
  /** Offcuts %, named in the stone line of the quote. */
  waste: number;
};

export const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const PROJECT_ID = /^[a-zA-Z0-9-]+$/;
const STORED = /^\/api\/images\?id=([a-zA-Z0-9-]+)$/;
export const LIMITS = { name: 80, comment: 1000, firm: 80, message: 600, answers: 50, phone: 40, email: 120, address: 200, logo: 300_000 };
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

const linkKey = (token: string) => `share-links/${token}.json`;
const indexKey = (prefix: string, projectId: string) => `${prefix}project-shares/${projectId}.json`;

export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
}

async function readJson<T>(key: string): Promise<T | null> {
  const obj = await (await getStore()).get(key);
  if (!obj) return null;
  try {
    return JSON.parse(await new Response(obj.body as BodyInit).text()) as T;
  } catch {
    return null;
  }
}
const writeJson = async (key: string, v: unknown) => (await getStore()).put(key, JSON.stringify(v), "application/json");

export async function getShare(token: string): Promise<Share | null> {
  return TOKEN.test(token) ? readJson<Share>(linkKey(token)) : null;
}
export const saveShare = (s: Share) => writeJson(linkKey(s.token), s);

/** The share of one of the account's projects, if it has one. */
export async function shareOf(prefix: string, projectId: string): Promise<Share | null> {
  if (!PROJECT_ID.test(projectId)) return null;
  const index = await readJson<{ token: string }>(indexKey(prefix, projectId));
  const s = index ? await getShare(index.token) : null;
  return s && s.prefix === prefix && s.projectId === projectId ? s : null;
}

/**
 * Copy of the project with its stored photos re-pointed at the public image
 * route for this link, and the list of photo ids that route may serve.
 */
export function snapshot(p: Project, token: string, showPrice: boolean): { project: Project; images: string[] } {
  const images = new Set<string>();
  const map = (u: string) => {
    const m = STORED.exec(u);
    if (!m) return u;
    images.add(m[1]);
    return `/api/share/image?t=${token}&id=${m[1]}`;
  };
  const project: Project = structuredClone(p);
  project.slabs = project.slabs.map((s) => {
    const slab = { ...s, image: map(s.image) };
    // The original photo is only needed for editing; the customer sees the finished slab.
    if (slab.edit) delete slab.edit;
    return slab;
  });
  if (!showPrice) delete project.pricing;
  return { project, images: [...images] };
}

export type ShareOptions = { showPrice?: boolean; showPieces?: boolean; firm?: string; message?: string; lang?: string; phone?: string; email?: string; address?: string; logo?: string };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

/** One change at a time per link, so an answer and a new version never mix. */
export const withShareLock = <T>(token: string, fn: () => Promise<T>) => withAccountLock("share:" + token, fn);

/** Share (or share again) one of the account's saved projects. */
export async function shareProject(prefix: string, accountId: string | null, project: Project, o: ShareOptions): Promise<Share> {
  const token = (await shareOf(prefix, project.id))?.token ?? newToken();
  return withShareLock(token, () => writeShare(token, prefix, accountId, project, o));
}

async function writeShare(token: string, prefix: string, accountId: string | null, project: Project, o: ShareOptions): Promise<Share> {
  const old = await shareOf(prefix, project.id);
  const showPrice = o.showPrice ?? old?.showPrice ?? true;
  const { project: copy, images } = snapshot(project, token, showPrice);
  const now = new Date().toISOString();
  const share: Share = {
    token,
    accountId,
    prefix,
    projectId: project.id,
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
    project: copy,
    images,
    showPrice,
    showPieces: o.showPieces ?? old?.showPieces ?? true,
    firm: String(o.firm ?? old?.firm ?? "").trim().slice(0, LIMITS.firm),
    message: String(o.message ?? old?.message ?? "").trim().slice(0, LIMITS.message),
    contact: {
      phone: str(o.phone, LIMITS.phone) ?? old?.contact?.phone ?? "",
      email: str(o.email, LIMITS.email) ?? old?.contact?.email ?? "",
      address: str(o.address, LIMITS.address) ?? old?.contact?.address ?? "",
    },
    logo: typeof o.logo === "string" ? (o.logo.length <= LIMITS.logo && LOGO.test(o.logo) ? o.logo : "") : (old?.logo ?? ""),
    lang: isLang(o.lang) ? o.lang : (old?.lang ?? "en"),
    status: "pending",
    answers: old?.answers ?? [],
  };
  await saveShare(share);
  if (!old) await writeJson(indexKey(prefix, project.id), { token });
  return share;
}

/** Stop sharing: the link no longer opens. */
export async function removeShare(prefix: string, projectId: string) {
  const s = await shareOf(prefix, projectId);
  const store = await getStore();
  if (s) await store.remove(linkKey(s.token));
  if (PROJECT_ID.test(projectId)) await store.remove(indexKey(prefix, projectId));
  return !!s;
}

/** The customer's answer. Refused (null) once the project is approved. */
export function answer(s: Share, status: unknown, name: unknown, comment: unknown, now = new Date()): Share | string {
  if (status !== "approved" && status !== "changes") return "Choose approve or request changes.";
  if (s.status === "approved") return "This project is already approved. Contact your fabricator for changes.";
  const who = String(name ?? "").trim().slice(0, LIMITS.name);
  const note = String(comment ?? "").trim().slice(0, LIMITS.comment);
  if (!who) return msg("Enter your name.");
  if (status === "changes" && !note) return msg("Describe the changes you would like.");
  const a: ShareAnswer = { status, name: who, comment: note, at: now.toISOString() };
  return { ...s, status, answers: [...s.answers, a].slice(-LIMITS.answers) };
}

/** The parts of a shared project the public page needs (3D view, piece list). */
function publicProject(p: Project): Project {
  return {
    id: "shared",
    name: p.name,
    kerf: p.kerf,
    margin: p.margin,
    defects: [],
    slabs: p.slabs.map(({ id, name, w, h, thickness, image, photoWidth, photoHeight, crop, calibration, adjustments, mirror }) => ({
      id, name, w, h, thickness, image, photoWidth, photoHeight, crop, calibration, adjustments, mirror,
    })),
    pieces: p.pieces,
  };
}

export function publicShare(s: Share): PublicShare {
  const pricing = { ...DEFAULT_PRICING, ...s.project.pricing };
  const q = s.showPrice && s.project.pieces.length ? quote(s.project, pricing) : null;
  // No prices entered: nothing worth showing.
  const priced = q && q.total > 0 ? q : null;
  return {
    project: publicProject(s.project),
    firm: s.firm,
    message: s.message,
    contact: s.contact ?? { phone: "", email: "", address: "" },
    logo: s.logo ?? "",
    lang: s.lang ?? "en",
    status: s.status,
    answer: s.status === "pending" ? null : (s.answers.at(-1) ?? null),
    updatedAt: s.updatedAt,
    quote: priced && {
      lines: priced.lines.filter((l) => l.total > 0).map(({ code, finish, label, total }) => ({ code, finish, label, total })),
      subtotal: priced.subtotal,
      vat: priced.vat,
      total: priced.total,
    },
    showPieces: s.showPieces ?? true,
    currency: priced ? pricing.currency : "",
    waste: priced ? pricing.waste : 0,
  };
}

/** What the studio shows about a project's link. */
export const shareSummary = (s: Share, url: string) => ({
  url,
  status: s.status,
  showPrice: s.showPrice,
  showPieces: s.showPieces ?? true,
  firm: s.firm,
  message: s.message,
  lang: s.lang ?? "en",
  updatedAt: s.updatedAt,
  answers: s.answers,
});
export type ShareSummary = ReturnType<typeof shareSummary>;

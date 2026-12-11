/**
 * The fabricator's own details for customer documents (quote letterhead,
 * approval links). Saved on this computer / browser, not in projects.
 */
export type Company = {
  name: string;
  address: string;
  phone: string;
  email: string;
  /** VAT / tax number, shown on quotes. */
  taxId: string;
  /** Logo as a small PNG/JPEG data URL (resized on upload). */
  logo: string;
  /** Days a quote stays valid (0 = not shown). */
  validDays: number;
  /** Closing note on quotes (payment terms, lead time…). */
  note: string;
};

export const EMPTY_COMPANY: Company = { name: "", address: "", phone: "", email: "", taxId: "", logo: "", validDays: 30, note: "" };
export const COMPANY_LIMITS = { name: 80, address: 200, phone: 40, email: 120, taxId: 40, note: 600, logo: 300_000 };

const KEY = "jeo-company";
/** Before the company details existed, the approval link remembered only the name. */
const OLD_FIRM_KEY = "jeo-share-firm";

export function cleanCompany(raw: unknown): Company {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s = (k: keyof typeof COMPANY_LIMITS) => (typeof r[k] === "string" ? (r[k] as string).slice(0, COMPANY_LIMITS[k]) : "");
  const logo = s("logo");
  const days = typeof r.validDays === "number" && Number.isFinite(r.validDays) ? Math.max(0, Math.min(365, Math.round(r.validDays))) : EMPTY_COMPANY.validDays;
  return {
    name: s("name"),
    address: s("address"),
    phone: s("phone"),
    email: s("email"),
    taxId: s("taxId"),
    logo: /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) ? logo : "",
    validDays: days,
    note: s("note"),
  };
}

export function loadCompany(): Company {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return cleanCompany(JSON.parse(saved));
    return { ...EMPTY_COMPANY, name: (localStorage.getItem(OLD_FIRM_KEY) ?? "").slice(0, COMPANY_LIMITS.name) };
  } catch {
    return { ...EMPTY_COMPANY };
  }
}

export function saveCompany(c: Company) {
  try {
    localStorage.setItem(KEY, JSON.stringify(cleanCompany(c)));
  } catch {
    // Storage full or blocked: the details still apply until the page closes.
  }
}

/** Shrink an uploaded logo to at most `max` px on its longest side (PNG keeps transparency). */
export async function logoDataUrl(file: File, max = 360): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(Error("This image could not be read."));
      i.src = url;
    });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const png = c.toDataURL("image/png");
    return png.length <= COMPANY_LIMITS.logo ? png : c.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

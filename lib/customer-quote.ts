/**
 * Customer quote (A4 portrait) as a standalone HTML document, printed to PDF
 * like the cut list (printHtml). Letterhead with the company's logo and
 * details, the pieces with their sizes and finishes, the price, and the link
 * to approve online when the project is shared. In the chosen language.
 */
import { FINISH_LABEL, edgeFinishesOf, SIDES } from "@/lib/edges";
import { locale, translator, type Lang } from "@/lib/i18n";
import type { Company } from "@/lib/company";
import type { Project } from "@/lib/model";
import { cutList, quote, type Pricing } from "@/lib/production";
import { quantity, quoteLineLabel } from "@/lib/quote-labels";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type CustomerQuoteOptions = { lang: Lang; company: Company; pricing: Pricing; shareUrl?: string; now?: Date };

/** Short reference printed on the quote: date + start of the project id. */
export const quoteNumber = (pr: Project, now: Date) =>
  `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${(pr.id || "new").slice(0, 4).toUpperCase()}`;

export function customerQuoteHtml(pr: Project, o: CustomerQuoteOptions) {
  const t = translator(o.lang);
  const now = o.now ?? new Date();
  const loc = locale(o.lang);
  const date = (d: Date) => d.toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" });
  const money = (n: number) => `${esc(o.pricing.currency)} ${n.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const c = o.company;
  const q = quote(pr, o.pricing);
  const pieces = cutList(pr).flatMap((s) => s.pieces.map((p) => ({ ...p, slab: s.slab })));
  const valid = c.validDays > 0 ? new Date(now.getTime() + c.validDays * 864e5) : null;

  const finishes = (p: (typeof pieces)[number]["piece"]) => {
    const f = edgeFinishesOf(p);
    const shown = [...new Set(SIDES.map((s) => f[s]).filter((x) => x !== "raw"))];
    return shown.length ? shown.map((x) => esc(t(FINISH_LABEL[x]))).join(", ") : "—";
  };
  const contact = [c.address, c.phone, c.email].filter(Boolean).map(esc).join("<br>");

  return `<!doctype html><html lang="${o.lang}"><head><meta charset="utf-8"><title>${esc(t("Quote"))} ${esc(pr.name)}</title>
<style>
  @page { size: A4 portrait; margin: 16mm 14mm; }
  body { font: 11px/1.5 Inter, system-ui, -apple-system, "Segoe UI", Arial, sans-serif; color: #15191b; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; padding-bottom: 14px; border-bottom: 2px solid #15191b; }
  .firm { display: flex; gap: 14px; align-items: flex-start; }
  .firm img { max-width: 150px; max-height: 70px; object-fit: contain; }
  .firm b { font-size: 15px; display: block; margin-bottom: 3px; }
  .firm span { color: #4b5559; }
  .doc { text-align: right; }
  .doc h1 { font-size: 24px; margin: 0 0 4px; letter-spacing: .02em; }
  .doc span { color: #4b5559; display: block; }
  h2 { font-size: 13px; margin: 20px 0 8px; }
  .project { font-size: 14px; margin: 16px 0 0; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 6px 8px; border-bottom: 1px solid #d6dbdd; text-align: left; vertical-align: top; }
  th { background: #f1f3f4; font-weight: 600; font-size: 10.5px; }
  .n { text-align: right; white-space: nowrap; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  tfoot td { font-weight: 600; border-bottom: 0; }
  tfoot tr.total td { font-size: 14px; border-top: 2px solid #15191b; }
  .prices { max-width: 125mm; margin-left: auto; }
  .note { margin-top: 18px; padding: 10px 12px; background: #f6f7f7; border-left: 3px solid #15191b; white-space: pre-line; }
  .approve { margin-top: 16px; padding: 10px 12px; border: 1px solid #9bbf5c; border-radius: 6px; }
  .approve a { color: #2f5d12; word-break: break-all; }
  .foot { margin-top: 24px; color: #6b7579; font-size: 9.5px; border-top: 1px solid #d6dbdd; padding-top: 8px; }
</style></head><body>
<div class="head">
  <div class="firm">
    ${c.logo ? `<img src="${esc(c.logo)}" alt="">` : ""}
    <div><b>${esc(c.name || t("Your company"))}</b><span>${contact}</span>${c.taxId ? `<span><br>${esc(t("Tax / VAT number"))}: ${esc(c.taxId)}</span>` : ""}</div>
  </div>
  <div class="doc">
    <h1>${esc(t("Quote"))}</h1>
    <span>${esc(t("No."))} ${esc(quoteNumber(pr, now))}</span>
    <span>${esc(t("Date"))}: ${esc(date(now))}</span>
    ${valid ? `<span>${esc(t("Valid until"))}: ${esc(date(valid))}</span>` : ""}
  </div>
</div>
<p class="project"><b>${esc(t("Project"))}:</b> ${esc(pr.name)}</p>

<h2>${esc(t("Pieces"))}</h2>
<table>
  <thead><tr><th>#</th><th>${esc(t("Piece"))}</th><th>${esc(t("Stone"))}</th><th>${esc(t("Size (mm)"))}</th><th>${esc(t("Edges"))}</th><th>${esc(t("Openings"))}</th><th class="n">${esc(t("Area"))}</th></tr></thead>
  <tbody>${pieces
    .map(
      (p) => `<tr><td>${p.number}</td><td>${esc(p.piece.name)}</td><td>${esc(p.slab.name)}, ${p.slab.thickness} mm</td><td>${esc(p.size)}</td><td>${finishes(p.piece)}</td><td>${p.openings.length || "—"}</td><td class="n">${p.areaM2.toFixed(2)} m²</td></tr>`,
    )
    .join("")}</tbody>
</table>

<h2>${esc(t("Price"))}</h2>
<table class="prices">
  <thead><tr><th>${esc(t("Item"))}</th><th class="n">${esc(t("Quantity"))}</th><th class="n">${esc(t("Total"))}</th></tr></thead>
  <tbody>${q.lines
    .filter((l) => l.total > 0)
    .map((l) => `<tr><td>${esc(quoteLineLabel(t, l, o.pricing.waste))}</td><td class="n">${esc(quantity(t, l))}</td><td class="n">${money(l.total)}</td></tr>`)
    .join("")}</tbody>
  <tfoot>
    <tr><td colspan="2">${esc(t("Subtotal"))}</td><td class="n">${money(q.subtotal)}</td></tr>
    ${o.pricing.vat > 0 ? `<tr><td colspan="2">${esc(t("VAT {rate}%", { rate: o.pricing.vat }))}</td><td class="n">${money(q.vat)}</td></tr>` : ""}
    <tr class="total"><td colspan="2">${esc(t("Total"))}</td><td class="n">${money(q.total)}</td></tr>
  </tfoot>
</table>
${c.note ? `<div class="note">${esc(c.note)}</div>` : ""}
${o.shareUrl ? `<div class="approve"><b>${esc(t("See your project in 3D and approve it online:"))}</b><br><a href="${esc(o.shareUrl)}">${esc(o.shareUrl)}</a></div>` : ""}
<p class="foot">${esc(t("Sizes are finished dimensions in millimetres. Final measurements are confirmed on site before cutting. Natural stone varies in colour and veining."))}</p>
</body></html>`;
}

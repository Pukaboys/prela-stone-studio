"use client";
/** Quote: editable prices (saved with the project) and a live price breakdown. */
import { FileText, Link2, Printer } from "lucide-react";
import Num from "@/components/num-field";
import { FINISHES, FINISH_LABEL } from "@/lib/edges";
import type { Project } from "@/lib/model";
import { DEFAULT_PRICING, quote, type Pricing } from "@/lib/production";
import { useT } from "@/lib/i18n";
import { quantity, quoteLineLabel } from "@/lib/quote-labels";

const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function QuotePanel({
  project,
  onPricing,
  onPrint,
  onCustomerPdf,
  onSend,
}: {
  project: Project;
  onPricing: (p: Pricing) => void;
  onPrint: () => void;
  /** Customer quote with the company letterhead. */
  onCustomerPdf: () => void;
  /** Open the customer approval link. */
  onSend: () => void;
}) {
  const t = useT();
  const pricing = { ...DEFAULT_PRICING, ...project.pricing };
  const set = (values: Partial<Pricing>) => onPricing({ ...pricing, ...values });
  const q = quote(project, pricing);
  const cur = pricing.currency;
  return (
    <div className="quote-panel">
      <div className="quote-prices">
        <label className="field">
          <span>{t("Currency")}</span>
          <input value={cur} maxLength={8} onChange={(e) => set({ currency: e.target.value })} />
        </label>
        <Num label={t("Stone per m²")} unit={cur} value={pricing.stonePerM2} max={1e6} onChange={(stonePerM2) => set({ stonePerM2 })} />
        <Num label={t("Offcuts")} unit="%" value={pricing.waste} max={300} onChange={(waste) => set({ waste })} />
        <Num label={t("Sawing per m")} unit={cur} value={pricing.cutPerM} max={1e6} onChange={(cutPerM) => set({ cutPerM })} />
        <Num label={t("45° mitre per m")} unit={cur} value={pricing.mitrePerM} max={1e6} onChange={(mitrePerM) => set({ mitrePerM })} />
        {FINISHES.filter((f) => f !== "raw").map((f) => (
          <Num
            key={f}
            label={t("{finish} per m", { finish: t(FINISH_LABEL[f]) })}
            unit={cur}
            value={pricing.finishPerM[f] ?? 0}
            max={1e6}
            onChange={(n) => set({ finishPerM: { ...pricing.finishPerM, [f]: n } })}
          />
        ))}
        <Num label={t("Sink / hob cut-out")} unit={cur} value={pricing.openingRect} max={1e6} onChange={(openingRect) => set({ openingRect })} />
        <Num label={t("Round hole")} unit={cur} value={pricing.openingRound} max={1e6} onChange={(openingRound) => set({ openingRound })} />
        <Num label={t("VAT")} unit="%" value={pricing.vat} max={100} onChange={(vat) => set({ vat })} />
      </div>
      <table className="quote-table">
        <thead>
          <tr>
            <th>{t("Item")}</th>
            <th className="n">{t("Quantity")}</th>
            <th className="n">{t("Price")}</th>
            <th className="n">{t("Total")}</th>
          </tr>
        </thead>
        <tbody>
          {q.lines.length ? (
            q.lines.map((l) => (
              <tr key={l.label}>
                <td>{quoteLineLabel(t, l, pricing.waste)}</td>
                <td className="n">{quantity(t, l)}</td>
                <td className="n">{fmt(l.price)}</td>
                <td className="n">{fmt(l.total)}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={4} className="muted">
                {t("Add pieces to see the quote.")}
              </td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>{t("Subtotal")}</td>
            <td className="n">
              {cur} {fmt(q.subtotal)}
            </td>
          </tr>
          <tr>
            <td colSpan={3}>{t("VAT {rate}%", { rate: pricing.vat })}</td>
            <td className="n">
              {cur} {fmt(q.vat)}
            </td>
          </tr>
          <tr className="total">
            <td colSpan={3}>{t("Total")}</td>
            <td className="n">
              {cur} {fmt(q.total)}
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="hint">
        {t("Finished area {area} m² · sawing {saw} m · mitres {mitre} m · cut-outs: {cutouts} · round holes: {holes}. Prices are saved with the project.", {
          area: q.totals.finishedM2.toFixed(2),
          saw: q.totals.cutM.toFixed(2),
          mitre: q.totals.mitreM.toFixed(2),
          cutouts: q.totals.rectHoles,
          holes: q.totals.roundHoles,
        })}
      </p>
      <div className="dialog-actions quote-actions">
        <button onClick={onPrint}>
          <Printer size={16} /> {t("Print quote with cut list")}
        </button>
        <button onClick={onCustomerPdf} disabled={!project.pieces.length}>
          <FileText size={16} /> {t("Customer quote (PDF)")}
        </button>
        <button className="primary" onClick={onSend} disabled={!project.pieces.length}>
          <Link2 size={16} /> {t("Send to customer…")}
        </button>
      </div>
    </div>
  );
}

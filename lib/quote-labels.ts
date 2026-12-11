/** Quote line names and units in the reader's language. */
import { FINISH_LABEL } from "@/lib/edges";
import type { T } from "@/lib/i18n";
import type { QuoteLine } from "@/lib/production";

export function quoteLineLabel(t: T, l: Pick<QuoteLine, "code" | "finish" | "label">, waste: number) {
  switch (l.code) {
    case "stone":
      return t("Stone (finished area + {waste}% offcuts)", { waste });
    case "saw":
      return t("Sawing");
    case "mitre":
      return t("45° mitre");
    case "finish":
      return t("Edge: {finish}", { finish: t(l.finish ? FINISH_LABEL[l.finish] : "Polished") });
    case "cutout":
      return t("Cut-out (sink / hob)");
    case "hole":
      return t("Round hole (tap / drain)");
    default:
      return l.label;
  }
}
export const unitLabel = (t: T, unit: string) => (unit === "pcs" ? t("pcs") : unit);
export const quantity = (t: T, l: QuoteLine) => `${l.qty.toFixed(l.unit === "pcs" ? 0 : 2)} ${unitLabel(t, l.unit)}`;

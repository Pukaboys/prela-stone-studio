"use client";
/** Simple dialog bodies of the studio: help, placement checks, defect list. */
import { Check, Plus, Trash2, TriangleAlert } from "lucide-react";
import Num from "@/components/num-field";
import type { Issue, Project, Slab } from "@/lib/model";

import { useT } from "@/lib/i18n";
export function HelpContent() {
  const t = useT();
  return (
<>
            <ol className="help">
              <li>
                <b>{t("Upload a real slab.")}</b> {t("Straighten it and frame its edges, then enter width, height and thickness in millimetres.")}
              </li>
              <li>
                <b>{t("Create your pieces.")}</b> {t("Set their size, shape, edges and openings.")}
              </li>
              <li>
                <b>{t("Match the veins.")}</b> {t("Move pieces on the slab. Watch the texture change in the assembly preview.")}
              </li>
              <li>
                <b>{t("Arrange and review.")}</b> {t("Arrange pieces in the 2D or 3D assembly. Check gaps and edges, then save or export.")}
              </li>
            </ol>
          
            <dl className="shortcuts">
              <dt><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd></dt>
              <dd>{t("Move focused piece 5 mm (Shift: 50 mm)")}</dd>
              <dt><kbd>{t("Ctrl")}</kbd><kbd>Z</kbd></dt>
              <dd>{t("Undo")}</dd>
              <dt><kbd>{t("Ctrl")}</kbd><kbd>{t("Shift")}</kbd><kbd>Z</kbd></dt>
              <dd>{t("Redo")}</dd>
              <dt><kbd>{t("Ctrl")}</kbd><kbd>S</kbd></dt>
              <dd>{t("Save project")}</dd>
              <dt><kbd>{t("Ctrl")}</kbd><kbd>D</kbd></dt>
              <dd>{t("Duplicate selected piece")}</dd>
              <dt><kbd>{t("Scroll")}</kbd></dt>
              <dd>{t("Rotate the piece under the pointer on the slab (Shift 1°, Ctrl 15°)")}</dd>
              <dt><kbd>{t("Del")}</kbd></dt>
              <dd>{t("Delete selected piece")}</dd>
            </dl>
          
</>
  );
}

export function ChecksContent({ warnings }: { warnings: Issue[] }) {
  const t = useT();
  return (
            <>
              {warnings.length ? (
                <ul className="warnings">
                  {warnings.map((w, i) => (
                    <li key={w.id + i}>
                      <TriangleAlert size={17} />
                      {w.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="success">
                  <Check /> {t("All pieces clear the slab edge, blade gap, and marked defects.")}
                </p>
              )}
              <p className="hint">
                {t("Utilization uses the sum of rectangular piece areas before openings. Overlapping pieces inflate that figure. Checks do not validate cutting sequence, internal corner radii, or stone strength.")}
              </p>
            </>
          
  );
}

export function DefectsContent({
  project: pr,
  slab,
  change,
}: {
  project: Project;
  slab: Slab;
  change: (fn: (p: Project) => Project, record?: boolean) => void;
}) {
  const t = useT();
  return (
            <>
              <button
                onClick={() =>
                  change((p) => ({
                    ...p,
                    defects: [
                      ...p.defects,
                      {
                        id: crypto.randomUUID(),
                        slab: slab.id,
                        x: 100,
                        y: 100,
                        w: 100,
                        h: 100,
                      },
                    ],
                  }))
                }
              >
                <Plus /> {t("Add exclusion")}
              </button>
              <div className="defectlist">
                {pr.defects
                  .filter((d) => d.slab === slab.id)
                  .map((d, i) => (
                    <div key={d.id}>
                      <b>{t("Defect {n}", { n: i + 1 })}</b>
                      <div className="twocol">
                        {(["x", "y", "w", "h"] as const).map((k) => (
                          <Num
                            key={k}
                            label={k.toUpperCase()}
                            value={d[k]}
                            onChange={(n) =>
                              change((p) => ({
                                ...p,
                                defects: p.defects.map((a) =>
                                  a.id === d.id ? { ...a, [k]: n } : a,
                                ),
                              }))
                            }
                          />
                        ))}
                      </div>
                      <button
                        onClick={() =>
                          change((p) => ({
                            ...p,
                            defects: p.defects.filter((a) => a.id !== d.id),
                          }))
                        }
                      >
                        <Trash2 size={14} /> {t("Remove")}
                      </button>
                    </div>
                  ))}
              </div>
            </>
          
  );
}

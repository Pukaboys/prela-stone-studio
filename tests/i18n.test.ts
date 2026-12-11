import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LANGS, loadLang, locale, translate, type Lang } from "@/lib/i18n";

/** Every literal passed to t("…") or msg("…") in the app's code. */
function usedTexts() {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        if (name !== "i18n") walk(p);
      } else if (/\.tsx?$/.test(name)) files.push(p);
    }
  };
  ["app", "components", "lib"].forEach(walk);
  const found = new Set<string>();
  const re = /\b(?:t|msg)\(\s*"((?:[^"\\]|\\.)*)"/g;
  for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(re)) found.add(JSON.parse(`"${m[1]}"`));
  return found;
}

const codes = Object.keys(LANGS).filter((l) => l !== "en") as Exclude<Lang, "en">[];
const load = async (lang: string) => ((await import(`../lib/i18n/${lang}.ts`)) as { default: Record<string, string> }).default;

describe("translations", () => {
  const used = usedTexts();
  it("finds the texts", () => expect(used.size).toBeGreaterThan(100));
  for (const lang of codes) {
    it(`${LANGS[lang]} has every text`, async () => {
      const dict = await load(lang);
      expect([...used].filter((s) => !dict[s])).toEqual([]);
    });
    it(`${LANGS[lang]} has no leftover texts and keeps the placeholders`, async () => {
      const dict = await load(lang);
      expect(Object.keys(dict).filter((k) => !used.has(k))).toEqual([]);
      const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(Object.entries(dict).filter(([k, v]) => holes(k) !== holes(v)).map(([k]) => k)).toEqual([]);
    });
  }
  it("keeps bold marks in pairs", async () => {
    for (const lang of codes)
      for (const [k, v] of Object.entries(await load(lang))) expect([lang, k, v.split("<b>").length, v.split("</b>").length]).toEqual([lang, k, k.split("<b>").length, k.split("</b>").length]);
  });
  it("loads a language before showing it", async () => {
    expect(translate("de", "Pieces")).toBe("Pieces");
    expect(await loadLang("de")).toBe(true);
    expect(translate("de", "Pieces")).toBe("Teile");
    expect(new Date("2026-03-01").toLocaleDateString(locale("de"), { month: "long" })).toBe("März");
  });
  it("fills placeholders and falls back to English", () => {
    expect(translate("en", "Shared {date}", { date: "today" })).toBe("Shared today");
    expect(translate("sq", "No such text here")).toBe("No such text here");
  });
});

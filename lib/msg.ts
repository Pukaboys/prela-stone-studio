/**
 * Marks text kept in data (labels, titles) for translation; it is translated
 * with t() where it is shown. No imports, so any module can use it.
 */
export const msg = (text: string) => text;

export type Vars = Record<string, string | number>;
export type T = (text: string, vars?: Vars) => string;
/** Fills the {placeholders}. On its own it is the English "translator", the default for functions that take a `t`. */
export const fill: T = (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text);

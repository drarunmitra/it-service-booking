import en from "./en.json";
import te from "./te.json";

export const LOCALES = ["te", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const isLocale = (v: string): v is Locale => (LOCALES as readonly string[]).includes(v);

const dict = { en, te } as const;

/** Dot-path lookup, e.g. t("te", "status.paid"). Falls back to English, then the key. */
export function t(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const walk = (root: unknown): string | undefined => {
    let cur: unknown = root;
    for (const part of key.split(".")) {
      if (cur && typeof cur === "object" && part in cur) cur = (cur as Record<string, unknown>)[part];
      else return undefined;
    }
    return typeof cur === "string" ? cur : undefined;
  };
  const raw = walk(dict[locale]) ?? walk(dict.en) ?? key;
  return vars ? raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : raw;
}

export const otherLocale = (l: Locale): Locale => (l === "te" ? "en" : "te");
export const dateLocale = (l: Locale): string => (l === "te" ? "te-IN" : "en-IN");

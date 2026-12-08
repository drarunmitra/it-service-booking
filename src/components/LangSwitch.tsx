"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { otherLocale, type Locale } from "@/i18n";

export function LangSwitch({ locale, label }: { locale: Locale; label: string }) {
  const path = usePathname() ?? `/${locale}`;
  const target = path.replace(/^\/(te|en)(?=\/|$)/, `/${otherLocale(locale)}`);
  return <Link href={target} hrefLang={otherLocale(locale)}>{label}</Link>;
}

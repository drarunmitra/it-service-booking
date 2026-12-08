import Link from "next/link";
import { isDemo } from "@/lib/supabase/env";
import { signOutAction } from "@/app/[locale]/actions";
import { t, type Locale } from "@/i18n";
import { LangSwitch } from "./LangSwitch";

export function Header({ locale, name }: { locale: Locale; name?: string }) {
  return (
    <>
      {isDemo() && <div className="demo">{t(locale, "app.demo")}</div>}
      <header className="top">
        <div className="wrap">
          <span className="brand">{t(locale, "app.title")}</span>
          {name && (
            <nav style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Link href={`/${locale}/admin`}>{t(locale, "nav.bookings")}</Link>
              <Link href={`/${locale}/admin/new`}>{t(locale, "nav.new")}</Link>
              <Link href={`/${locale}/admin/dispatch`}>{t(locale, "nav.dispatch")}</Link>
              <Link href={`/${locale}/admin/reconcile`}>{t(locale, "nav.reconcile")}</Link>
              <Link href={`/${locale}/admin/cash`}>{t(locale, "nav.cash")}</Link>
              <LangSwitch locale={locale} label={t(locale, "nav.language")} />
              {!isDemo() && (
                <form action={signOutAction.bind(null, locale)}><button type="submit">{t(locale, "nav.signOut")}</button></form>
              )}
            </nav>
          )}
          {!name && <nav><LangSwitch locale={locale} label={t(locale, "nav.language")} /></nav>}
        </div>
      </header>
    </>
  );
}

import { redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { isDemo } from "@/lib/supabase/env";
import { signInAction } from "../actions";
import { isLocale, t, type Locale } from "@/i18n";

export default async function Login({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ err?: string }> }) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : "te";
  if (isDemo()) redirect(`/${locale}/admin`);
  const { err } = await searchParams;
  return (
    <>
      <Header locale={locale} />
      <main className="wrap">
        <h1>{t(locale, "login.title")}</h1>
        {err && <p className="banner" role="alert">{t(locale, "login.error")}</p>}
        <form className="stack" action={signInAction.bind(null, locale)}>
          <label>{t(locale, "login.email")}<input name="email" type="email" autoComplete="username" required /></label>
          <label>{t(locale, "login.password")}<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="btn primary" type="submit">{t(locale, "login.submit")}</button>
        </form>
      </main>
    </>
  );
}

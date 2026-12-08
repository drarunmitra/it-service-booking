import { redirect } from "next/navigation";
import { getRepo } from "@/data";
import { Header } from "@/components/Header";
import { isLocale, t, type Locale } from "@/i18n";

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : "te";
  const me = await (await getRepo()).me();
  if (!me) redirect(`/${locale}/login`);
  return (
    <>
      <Header locale={locale} name={me.name} />
      <main className="wrap">
        {me.role === "admin" ? children : <p className="banner" role="alert">{t(locale, "login.notAdmin")}</p>}
      </main>
    </>
  );
}

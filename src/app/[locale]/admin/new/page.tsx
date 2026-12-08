import { getRepo } from "@/data";
import { NewBookingForm } from "@/components/NewBookingForm";
import { isLocale, t, type Locale } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function NewBooking({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : "te";
  const catalog = await (await getRepo()).catalog();
  return (
    <>
      <h1>{t(locale, "new.title")}</h1>
      <NewBookingForm locale={locale} services={catalog.services} zones={catalog.zones} />
    </>
  );
}

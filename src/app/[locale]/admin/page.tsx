import Link from "next/link";
import { getRepo } from "@/data";
import { GROUP_ORDER, groupOf } from "@/domain/groups";
import { formatRupees } from "@/domain/pricing";
import { StatusChip } from "@/components/StatusChip";
import { dateLocale, isLocale, t, type Locale } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function Bookings({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : "te";
  const rows = await (await getRepo()).listBookings();
  return (
    <>
      <h1>{t(locale, "nav.bookings")}</h1>
      {GROUP_ORDER.map((g) => {
        const list = rows.filter((r) => groupOf(r.status) === g);
        return (
          <section key={g} aria-labelledby={`g-${g}`}>
            <h2 id={`g-${g}`}>{t(locale, `group.${g}`)} ({list.length})</h2>
            {list.length === 0 && <p className="muted">{t(locale, "list.empty")}</p>}
            {list.map((r) => (
              <Link key={r.id} className="card" href={`/${locale}/admin/bookings/${r.id}`}>
                <div className="row"><strong>{r.customerName}</strong><StatusChip status={r.status} locale={locale} /></div>
                <div>{locale === "te" ? r.serviceNameTe : r.serviceNameEn}</div>
                <div className="muted">
                  {r.village ? `${r.village}, ${r.zoneName}` : t(locale, "list.remote")} ·{" "}
                  {r.scheduledFor ? new Date(r.scheduledFor).toLocaleString(dateLocale(locale), { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : t(locale, "list.when")}
                  {r.technicianName ? ` · ${r.technicianName}` : ""}
                </div>
                <div className="row muted"><span>{r.customerPhone}</span><span>{formatRupees(r.totalPaise)}</span></div>
              </Link>
            ))}
          </section>
        );
      })}
    </>
  );
}

import { notFound } from "next/navigation";
import { getRepo } from "@/data";
import { allowedNext } from "@/domain/booking";
import { formatRupees } from "@/domain/pricing";
import { StatusChip } from "@/components/StatusChip";
import { assignAction, transitionAction } from "../../../actions";
import { dateLocale, isLocale, t, type Locale } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function BookingDetail({ params, searchParams }: {
  params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ err?: string }>;
}) {
  const { locale: raw, id } = await params;
  const { err } = await searchParams;
  const locale: Locale = isLocale(raw) ? raw : "te";
  const repo = await getRepo();
  const [b, cat] = await Promise.all([repo.getBooking(id), repo.catalog()]);
  if (!b) notFound();

  // "paid" is reached by recording payments (slice 3), so it is not offered as a manual button.
  const next = allowedNext(b.status, "admin").filter((s) => s !== "assigned" && s !== "paid");
  const verified = cat.technicians.filter((x) => x.active && x.kycVerified);
  const fmt = (iso: string) => new Date(iso).toLocaleString(dateLocale(locale), { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  const parts = b.items.reduce((s, i) => s + i.quantity * i.unitPricePaise, 0);

  return (
    <>
      <h1>{b.customerName} <StatusChip status={b.status} locale={locale} /></h1>
      {err && <p className="banner" role="alert">{err}</p>}
      <dl>
        <dt>{t(locale, "detail.customer")}</dt><dd>{b.customerName} · <a href={`tel:+91${b.customerPhone}`}>{t(locale, "detail.call")} {b.customerPhone}</a></dd>
        <dt>{t(locale, "detail.service")}</dt><dd>{locale === "te" ? b.serviceNameTe : b.serviceNameEn}</dd>
        <dt>{t(locale, "detail.address")}</dt><dd>{b.address ? [b.address.village, b.address.mandal, b.address.landmark].filter(Boolean).join(", ") : t(locale, "list.remote")}</dd>
        <dt>{t(locale, "detail.technician")}</dt><dd>{b.technicianName ?? t(locale, "detail.unassigned")}</dd>
        <dt>{t(locale, "detail.price")}</dt><dd>{formatRupees(b.pricePaise)}</dd>
        <dt>{t(locale, "detail.travel")}</dt><dd>{formatRupees(b.travelFeePaise)}</dd>
        {parts > 0 && <><dt>{t(locale, "detail.parts")}</dt><dd>{formatRupees(parts)}</dd></>}
        <dt>{t(locale, "detail.total")}</dt><dd><strong>{formatRupees(b.totalPaise)}</strong></dd>
        <dt>{t(locale, "detail.paid")}</dt><dd>{formatRupees(b.paidPaise)}</dd>
        <dt>{t(locale, "detail.balance")}</dt><dd>{formatRupees(Math.max(0, b.totalPaise - b.paidPaise))}</dd>
      </dl>

      <div className="actions">
        {next.map((to) => (
          <form key={to} action={transitionAction}>
            <input type="hidden" name="id" value={b.id} /><input type="hidden" name="locale" value={locale} /><input type="hidden" name="to" value={to} />
            <button className={`btn ${to === "cancelled" ? "danger" : "primary"}`} type="submit">
              {t(locale, b.status === "assigned" && to === "confirmed" ? "action.unassign" : `action.${to}`)}
            </button>
          </form>
        ))}
      </div>

      {b.status === "confirmed" && (
        verified.length === 0 ? <p className="banner">{t(locale, "detail.noTech")}</p> : (
          <form className="stack" action={assignAction}>
            <input type="hidden" name="id" value={b.id} /><input type="hidden" name="locale" value={locale} />
            <label>{t(locale, "detail.assign")}
              <select name="technicianId" required defaultValue="">
                <option value="" disabled>{t(locale, "detail.chooseTech")}</option>
                {verified.map((x) => <option key={x.id} value={x.id}>{x.fullName}</option>)}
              </select></label>
            <button className="btn primary" type="submit">{t(locale, "action.assign")}</button>
          </form>
        )
      )}

      <h2>{t(locale, "detail.timeline")}</h2>
      <ol className="timeline">
        {b.events.map((ev, i) => (
          <li key={i}><StatusChip status={ev.toStatus} locale={locale} /> <span className="muted">{fmt(ev.createdAt)}{ev.note && ev.note !== "created" ? ` · ${ev.note}` : ""}</span></li>
        ))}
      </ol>
    </>
  );
}

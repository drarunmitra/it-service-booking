import Link from "next/link";
import { getRepo } from "@/data";
import { buildDispatchPlan } from "@/domain/dispatch";
import { StatusChip } from "@/components/StatusChip";
import { dateLocale, isLocale, t, type Locale } from "@/i18n";
import type { BookingRow } from "@/data/types";
import type { ZoneGroup } from "@/domain/dispatch";

export const dynamic = "force-dynamic";

function Zone({ g, locale, showTime }: { g: ZoneGroup; locale: Locale; showTime: boolean }) {
  const time = (r: BookingRow) => r.scheduledFor
    ? new Date(r.scheduledFor).toLocaleTimeString(dateLocale(locale), { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <section className="card" style={{ display: "block" }}>
      <div className="row"><strong>{g.zone}</strong>{g.batchCandidate && <span className="chip confirmed">{t(locale, "dispatch.batch", { n: g.jobs.length, zone: g.zone })}</span>}</div>
      {g.jobs.map((r) => (
        <Link key={r.id} href={`/${locale}/admin/bookings/${r.id}`} style={{ display: "block", padding: "6px 0", borderTop: "1px solid var(--line)", color: "inherit", textDecoration: "none" }}>
          <div className="row"><span>{showTime && time(r) ? `${time(r)} · ` : ""}{r.customerName} — {r.village ?? t(locale, "list.remote")}</span><StatusChip status={r.status} locale={locale} /></div>
          <div className="muted">{locale === "te" ? r.serviceNameTe : r.serviceNameEn}{r.technicianName ? ` · ${r.technicianName}` : ""}</div>
        </Link>
      ))}
    </section>
  );
}

export default async function Dispatch({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : "te";
  const plan = buildDispatchPlan(await (await getRepo()).listBookings());
  const fmtDay = (key: string) => new Date(`${key}T12:00:00+05:30`).toLocaleDateString(dateLocale(locale), { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" });
  return (
    <>
      <h1>{t(locale, "dispatch.title")}</h1>
      {plan.days.length === 0 && plan.unscheduled.length === 0 && <p className="muted">{t(locale, "dispatch.empty")}</p>}
      {plan.days.map((d) => (
        <section key={d.dateKey} aria-label={d.dateKey}>
          <h2>{fmtDay(d.dateKey)}</h2>
          {d.load.length > 0 && (
            <p className="muted">
              {d.load.map((l) => (
                <span key={l.technician} style={{ marginRight: 12, color: l.overloaded ? "var(--bad)" : undefined, fontWeight: l.overloaded ? 700 : 400 }}>
                  {t(locale, "dispatch.load", { name: l.technician, n: l.count })}{l.overloaded ? ` — ${t(locale, "dispatch.overload")}` : ""}
                </span>
              ))}
            </p>
          )}
          {d.zones.map((g) => <Zone key={g.zone} g={g} locale={locale} showTime />)}
        </section>
      ))}
      {plan.unscheduled.length > 0 && (
        <section aria-label="unscheduled">
          <h2>{t(locale, "dispatch.unscheduled")}</h2>
          {plan.unscheduled.map((g) => <Zone key={g.zone} g={g} locale={locale} showTime={false} />)}
        </section>
      )}
    </>
  );
}

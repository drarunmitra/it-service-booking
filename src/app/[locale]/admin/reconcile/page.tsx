import Link from "next/link";
import { getRepo } from "@/data";
import { paymentFlags } from "@/domain/alerts";
import { formatRupees } from "@/domain/pricing";
import { reconcileAction } from "../../actions";
import { dateLocale, isLocale, t, type Locale } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function Reconcile({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ err?: string }> }) {
  const { locale: raw } = await params;
  const { err } = await searchParams;
  const locale: Locale = isLocale(raw) ? raw : "te";
  const all = (await (await getRepo()).listPayments()).filter((p) => p.method !== "cash");
  const pending = all.filter((p) => !p.reconciledAt);
  const now = Date.now();
  const fmt = (iso: string) => new Date(iso).toLocaleString(dateLocale(locale), { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  return (
    <>
      <h1>{t(locale, "reconcile.title")} ({pending.length})</h1>
      <p className="muted">{t(locale, "reconcile.hint")}</p>
      {err && <p className="banner" role="alert">{err}</p>}
      {pending.length === 0 && <p>{t(locale, "reconcile.empty")}</p>}
      {pending.map((p) => {
        const flags = paymentFlags(p, all, now);
        return (
          <div key={p.id} className="card">
            <div className="row"><strong>{p.customerName}</strong><strong>{formatRupees(p.amountPaise)}</strong></div>
            <div className="muted">{t(locale, "reconcile.utr")}: <code>{p.utr}</code> · {fmt(p.createdAt)} · {t(locale, "reconcile.by")}: {p.recordedByName ?? "—"}</div>
            <div className="actions">
              {flags.includes("old") && <span className="chip cancelled" style={{ color: "var(--bad)" }}>{t(locale, "reconcile.old")}</span>}
              {flags.includes("duplicateUtr") && <span className="chip cancelled" style={{ color: "var(--bad)" }}>{t(locale, "reconcile.dupe")}</span>}
              <Link href={`/${locale}/admin/bookings/${p.bookingId}`}>→</Link>
              <form action={reconcileAction}>
                <input type="hidden" name="id" value={p.id} /><input type="hidden" name="locale" value={locale} />
                <button className="btn primary" type="submit">{t(locale, "reconcile.matched")}</button>
              </form>
            </div>
          </div>
        );
      })}
    </>
  );
}

import { getRepo } from "@/data";
import { holding } from "@/domain/alerts";
import { formatRupees } from "@/domain/pricing";
import { handoverAction } from "../../actions";
import { isLocale, t, type Locale } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function Cash({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ err?: string }> }) {
  const { locale: raw } = await params;
  const { err } = await searchParams;
  const locale: Locale = isLocale(raw) ? raw : "te";
  const { balances, holdLimitPaise } = await (await getRepo()).cashBalances();
  return (
    <>
      <h1>{t(locale, "cash.title")}</h1>
      <p className="muted">{t(locale, "cash.limit", { limit: formatRupees(holdLimitPaise) })}</p>
      {err && <p className="banner" role="alert">{err}</p>}
      {balances.length === 0 && <p>{t(locale, "cash.none")}</p>}
      {balances.map((b) => {
        const held = holding(b);
        const over = held > holdLimitPaise;
        return (
          <div key={b.technicianId} className="card">
            <div className="row">
              <strong>{b.fullName}</strong>
              {over && <span className="chip cancelled" style={{ color: "var(--bad)" }}>{t(locale, "cash.over")}</span>}
            </div>
            <div className="muted">{t(locale, "cash.collected")} {formatRupees(b.collectedPaise)} · {t(locale, "cash.handed")} {formatRupees(b.handedOverPaise)}</div>
            <div style={{ fontSize: "1.2rem", fontWeight: 700, color: over ? "var(--bad)" : undefined }}>{t(locale, "cash.holding")}: {formatRupees(held)}</div>
            {held > 0 && (
              <form className="actions" action={handoverAction}>
                <input type="hidden" name="technicianId" value={b.technicianId} /><input type="hidden" name="locale" value={locale} />
                <input name="amount" inputMode="decimal" aria-label={t(locale, "cash.amount")} placeholder={t(locale, "cash.amount")} defaultValue={String(held / 100)} required />
                <button className="btn primary" type="submit">{t(locale, "cash.save")}</button>
              </form>
            )}
          </div>
        );
      })}
    </>
  );
}

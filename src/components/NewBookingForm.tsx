"use client";
import { startTransition, useActionState, useState } from "react";
import { createBookingAction, type FormState } from "@/app/[locale]/actions";
import { formatRupees } from "@/domain/pricing";
import { t, type Locale } from "@/i18n";
import type { Catalog } from "@/data/types";

const initial: FormState = { errors: {} };

export function NewBookingForm({ locale, services, zones }: { locale: Locale; services: Catalog["services"]; zones: Catalog["zones"] }) {
  const [state, action, pending] = useActionState(createBookingAction, initial);
  const [serviceId, setServiceId] = useState(state.values?.serviceId ?? "");
  const remote = services.find((s) => s.id === serviceId)?.category === "remote";
  const v = state.values ?? {};
  const e = state.errors;
  const err = (k: string) => e[k] && <span className="err" role="alert">{t(locale, `error.${e[k]}`)}</span>;

  return (
    // Submit through a transition, not <form action>: React 19 resets the form after an action,
    // which blanked the service and zone dropdowns whenever validation failed.
    <form className="stack" noValidate onSubmit={(ev) => {
      ev.preventDefault();
      const data = new FormData(ev.currentTarget);
      startTransition(() => action(data));
    }}>
      <input type="hidden" name="locale" value={locale} />
      {e.form && <p className="banner" role="alert">{t(locale, `error.${e.form}`)}</p>}
      <label>{t(locale, "new.customerName")}
        <input name="customerName" defaultValue={v.customerName} autoComplete="off" required aria-invalid={!!e.customerName} />{err("customerName")}</label>
      <label>{t(locale, "new.phone")}
        <input name="phone" type="tel" inputMode="numeric" defaultValue={v.phone} autoComplete="off" required aria-invalid={!!e.phone} />{err("phone")}</label>
      <label>{t(locale, "new.language")}
        <select name="language" defaultValue={v.language ?? locale}><option value="te">తెలుగు</option><option value="en">English</option></select></label>
      <label>{t(locale, "new.service")}
        <select name="serviceId" value={serviceId} onChange={(ev) => setServiceId(ev.target.value)} required aria-invalid={!!e.serviceId}>
          <option value="">—</option>
          {services.map((s) => <option key={s.id} value={s.id}>{(locale === "te" ? s.nameTe : s.nameEn)} · {formatRupees(s.basePricePaise)}</option>)}
        </select>{err("serviceId")}</label>
      {remote ? <p className="muted">{t(locale, "new.remoteNote")}</p> : (
        <>
          <label>{t(locale, "new.zone")}
            <select name="zoneId" defaultValue={v.zoneId ?? ""} aria-invalid={!!e.zoneId}>
              <option value="">—</option>
              {zones.map((z) => <option key={z.id} value={z.id}>{z.name}{z.travelFeePaise ? ` (+${formatRupees(z.travelFeePaise)})` : ""}</option>)}
            </select>{err("zoneId")}</label>
          <label>{t(locale, "new.village")}<input name="village" defaultValue={v.village} aria-invalid={!!e.village} />{err("village")}</label>
          <label>{t(locale, "new.landmark")}<input name="landmark" defaultValue={v.landmark} /></label>
          <p className="muted">{t(locale, "new.travelNote")}</p>
        </>
      )}
      <label>{t(locale, "new.when")}<input name="when" type="datetime-local" defaultValue={v.when} /></label>
      <label className="check"><input type="checkbox" name="consent" aria-invalid={!!e.consent} /><span>{t(locale, "new.consent")}{err("consent")}</span></label>
      <button className="btn primary" type="submit" disabled={pending}>{t(locale, "new.submit")}</button>
    </form>
  );
}

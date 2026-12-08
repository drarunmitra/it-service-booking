"use server";
import { redirect } from "next/navigation";
import { getRepo } from "@/data";
import { serverClient } from "@/lib/supabase/server";
import { isLocale, type Locale } from "@/i18n";
import { newBookingSchema, istToIso } from "@/domain/booking-input";
import type { Status } from "@/domain/booking";
import { rupeesToPaise } from "@/domain/alerts";
import type { PayMethod } from "@/data/types";

const asLocale = (v: string): Locale => (isLocale(v) ? v : "te");

export async function signInAction(locale: Locale, formData: FormData) {
  const sb = await serverClient();
  const { error } = await sb.auth.signInWithPassword({
    email: String(formData.get("email") ?? ""), password: String(formData.get("password") ?? ""),
  });
  redirect(error ? `/${locale}/login?err=1` : `/${locale}/admin`);
}

export async function signOutAction(locale: Locale) {
  const sb = await serverClient();
  await sb.auth.signOut();
  redirect(`/${locale}/login`);
}

export interface FormState { errors: Record<string, string>; values?: Record<string, string> }

export async function createBookingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = asLocale(String(formData.get("locale")));
  const FIELDS = ["customerName", "phone", "language", "serviceId", "zoneId", "village", "landmark", "when"];
  const values = Object.fromEntries(FIELDS.map((k) => [k, String(formData.get(k) ?? "")]));
  const parsed = newBookingSchema.safeParse({
    customerName: values.customerName ?? "", phone: values.phone ?? "", language: values.language,
    consent: formData.get("consent") === "on", serviceId: values.serviceId,
    zoneId: values.zoneId, village: values.village, landmark: values.landmark, when: values.when,
  });
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "form");
      errors[field] ??= ["phone", "consent", "service", "zone"].includes(issue.message) ? issue.message : "required";
    }
    return { errors, values };
  }
  const d = parsed.data;
  let id: string;
  try {
    const repo = await getRepo();
    ({ id } = await repo.createBooking({
      customerName: d.customerName, phone: d.phone, language: d.language, serviceId: d.serviceId,
      zoneId: d.zoneId, village: d.village, landmark: d.landmark, scheduledForIso: d.when ? istToIso(d.when) : undefined,
    }));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    const errors: Record<string, string> = msg.includes("zone") ? { zoneId: "zone" } : msg.includes("village") ? { village: "required" } : { form: "generic" };
    return { errors, values };
  }
  redirect(`/${locale}/admin/bookings/${id}`);
}

export async function transitionAction(formData: FormData) {
  const locale = asLocale(String(formData.get("locale")));
  const id = String(formData.get("id"));
  let err = "";
  try { await (await getRepo()).transition(id, String(formData.get("to")) as Status); }
  catch (e) { err = e instanceof Error ? e.message : "error"; }
  redirect(`/${locale}/admin/bookings/${id}${err ? `?err=${encodeURIComponent(err)}` : ""}`);
}

export async function assignAction(formData: FormData) {
  const locale = asLocale(String(formData.get("locale")));
  const id = String(formData.get("id"));
  let err = "";
  try { await (await getRepo()).assign(id, String(formData.get("technicianId"))); }
  catch (e) { err = e instanceof Error ? e.message : "error"; }
  redirect(`/${locale}/admin/bookings/${id}${err ? `?err=${encodeURIComponent(err)}` : ""}`);
}

/** Runs a repo call and returns to `back`, carrying any database message in ?err= for display. */
async function run(back: string, fn: () => Promise<void>): Promise<never> {
  let err = "";
  try { await fn(); } catch (e) { err = e instanceof Error ? e.message : "error"; }
  redirect(err ? `${back}${back.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}` : back);
}

export async function rescheduleAction(formData: FormData) {
  const locale = asLocale(String(formData.get("locale")));
  const id = String(formData.get("id"));
  const when = String(formData.get("when") ?? "");
  const back = `/${locale}/admin/bookings/${id}`;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when)) return run(back, async () => { throw new Error("time"); });
  return run(back, () => getRepo().then((r) => r.reschedule(id, istToIso(when))));
}

export async function recordPaymentAction(formData: FormData) {
  const locale = asLocale(String(formData.get("locale")));
  const id = String(formData.get("id"));
  const back = `/${locale}/admin/bookings/${id}`;
  const method = String(formData.get("method")) as PayMethod;
  const paise = rupeesToPaise(String(formData.get("amount") ?? ""));
  const utr = String(formData.get("utr") ?? "").trim();
  if (method !== "cash" && method !== "upi_qr") return run(back, async () => { throw new Error("method"); });
  if (paise === null) return run(back, async () => { throw new Error("Enter an amount in rupees"); });
  if (method === "upi_qr" && utr.length < 6) return run(back, async () => { throw new Error("Enter the UPI reference (at least 6 characters)"); });
  return run(back, () => getRepo().then((r) => r.recordPayment(id, method, paise, method === "upi_qr" ? utr : undefined)));
}

export async function reconcileAction(formData: FormData) {
  const locale = asLocale(String(formData.get("locale")));
  return run(`/${locale}/admin/reconcile`, () => getRepo().then((r) => r.reconcilePayment(String(formData.get("id")))));
}

export async function handoverAction(formData: FormData) {
  const locale = asLocale(String(formData.get("locale")));
  const paise = rupeesToPaise(String(formData.get("amount") ?? ""));
  const back = `/${locale}/admin/cash`;
  if (paise === null) return run(back, async () => { throw new Error("Enter an amount in rupees"); });
  return run(back, () => getRepo().then((r) => r.recordHandover(String(formData.get("technicianId")), paise)));
}

"use server";
import { redirect } from "next/navigation";
import { getRepo } from "@/data";
import { serverClient } from "@/lib/supabase/server";
import { isLocale, type Locale } from "@/i18n";
import { newBookingSchema, istToIso } from "@/domain/booking-input";
import type { Status } from "@/domain/booking";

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

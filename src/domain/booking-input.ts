import { z } from "zod";

/** "+91 90000 00021", "09000000021" -> "9000000021". Returns null if not a valid Indian mobile. */
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

const blankToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const newBookingSchema = z.object({
  customerName: z.string().trim().min(1, "required"),
  phone: z.string().transform((v, ctx) => {
    const n = normalizePhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "phone" });
    return n ?? "";
  }),
  language: z.enum(["te", "en"]),
  consent: z.literal(true, { error: "consent" }),
  serviceId: z.uuid({ error: "service" }),
  zoneId: z.preprocess(blankToUndef, z.uuid({ error: "zone" }).optional()),
  village: z.preprocess(blankToUndef, z.string().trim().optional()),
  landmark: z.preprocess(blankToUndef, z.string().trim().optional()),
  /** Local IST wall-clock from <input type="datetime-local">, e.g. 2026-12-10T10:30 */
  when: z.preprocess(blankToUndef, z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional()),
});
export type NewBookingInput = z.infer<typeof newBookingSchema>;

/** datetime-local has no zone; this business works in India Standard Time. */
export const istToIso = (local: string): string => new Date(`${local}:00+05:30`).toISOString();

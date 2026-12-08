import { describe, expect, it } from "vitest";
import { istToIso, newBookingSchema, normalizePhone } from "./booking-input";

const uuid = "60000000-0000-4000-8000-000000000001";
const ok = { customerName: " Ravi ", phone: "+91 90000 00021", language: "te", consent: true, serviceId: uuid, zoneId: "", village: "", when: "" };

describe("normalizePhone", () => {
  it.each([["9000000021", "9000000021"], ["+91 90000 00021", "9000000021"], ["09000000021", "9000000021"], ["919000000021", "9000000021"]])(
    "accepts %s", (raw, want) => expect(normalizePhone(raw)).toBe(want));
  it.each(["12345", "5000000021", "90000000211", ""])("rejects %s", (raw) => expect(normalizePhone(raw)).toBeNull());
});

describe("newBookingSchema", () => {
  it("accepts a valid remote booking and cleans it", () => {
    const r = newBookingSchema.safeParse(ok);
    expect(r.success).toBe(true);
    if (r.success) { expect(r.data.customerName).toBe("Ravi"); expect(r.data.phone).toBe("9000000021"); expect(r.data.zoneId).toBeUndefined(); }
  });
  it("requires consent", () => {
    const r = newBookingSchema.safeParse({ ...ok, consent: false });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.some((i) => i.message === "consent")).toBe(true);
  });
  it("flags a bad phone and a missing service with codes the UI can translate", () => {
    const r = newBookingSchema.safeParse({ ...ok, phone: "123", serviceId: "" });
    expect(r.success).toBe(false);
    if (!r.success) { const m = r.error.issues.map((i) => i.message); expect(m).toContain("phone"); expect(m).toContain("service"); }
  });
});

describe("istToIso", () => {
  it("treats the wall-clock time as India Standard Time", () => {
    expect(istToIso("2026-12-10T10:30")).toBe("2026-12-10T05:00:00.000Z");
  });
});

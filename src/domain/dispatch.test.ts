import { describe, expect, it } from "vitest";
import { buildDispatchPlan, istDateKey } from "./dispatch";
import { computeAlerts, holding, paymentFlags, rupeesToPaise } from "./alerts";
import type { BookingRow, PaymentRow } from "../data/types";

const job = (o: Partial<BookingRow> & { id: string }): BookingRow => ({
  status: "confirmed", customerName: "C", customerPhone: "9000000000", village: "V", zoneName: "Alair",
  serviceNameEn: "S", serviceNameTe: "S", scheduledFor: null, createdAt: "2026-12-01T00:00:00Z",
  technicianName: null, totalPaise: 1000, paidPaise: 0, completedAt: null, ...o,
});

describe("istDateKey", () => {
  it("uses India time, not UTC, for the day", () => {
    expect(istDateKey("2026-12-10T20:00:00Z")).toBe("2026-12-11"); // 01:30 IST next day
    expect(istDateKey("2026-12-10T05:00:00Z")).toBe("2026-12-10");
  });
});

describe("buildDispatchPlan", () => {
  it("ignores work that is already under way or finished", () => {
    const p = buildDispatchPlan([job({ id: "1", status: "in_progress", scheduledFor: "2026-12-10T05:00:00Z" }), job({ id: "2", status: "paid" })]);
    expect(p.days).toEqual([]); expect(p.unscheduled).toEqual([]);
  });
  it("puts unscheduled jobs aside, grouped by zone, batch candidates first", () => {
    const p = buildDispatchPlan([job({ id: "1", zoneName: "Warangal" }), job({ id: "2", zoneName: "Alair" }), job({ id: "3", zoneName: "Alair" })]);
    expect(p.unscheduled.map((z) => [z.zone, z.jobs.length, z.batchCandidate])).toEqual([["Alair", 2, true], ["Warangal", 1, false]]);
  });
  it("groups scheduled jobs by IST day in date order, then by zone", () => {
    const p = buildDispatchPlan([
      job({ id: "1", scheduledFor: "2026-12-11T05:00:00Z" }),
      job({ id: "2", scheduledFor: "2026-12-10T04:00:00Z", zoneName: "Alair" }),
      job({ id: "3", scheduledFor: "2026-12-10T06:00:00Z", zoneName: "Alair" }),
    ]);
    expect(p.days.map((d) => d.dateKey)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(p.days[0]!.zones[0]).toMatchObject({ zone: "Alair", batchCandidate: true });
    expect(p.days[0]!.zones[0]!.jobs.map((j) => j.id)).toEqual(["2", "3"]); // by time
  });
  it("never suggests batching remote jobs (no travel to save)", () => {
    const p = buildDispatchPlan([job({ id: "1", zoneName: null, village: null }), job({ id: "2", zoneName: null, village: null })]);
    expect(p.unscheduled[0]).toMatchObject({ zone: "Remote", batchCandidate: false });
  });
  it("flags a technician with too many jobs in a day", () => {
    const jobs = Array.from({ length: 5 }, (_, i) => job({ id: String(i), status: "assigned", technicianName: "Tech One", scheduledFor: "2026-12-10T05:00:00Z" }));
    const d = buildDispatchPlan(jobs).days[0]!;
    expect(d.load).toEqual([{ technician: "Tech One", count: 5, overloaded: true }]);
    expect(buildDispatchPlan(jobs.slice(0, 4)).days[0]!.load[0]!.overloaded).toBe(false);
  });
});

const pay = (o: Partial<PaymentRow> & { id: string }): PaymentRow => ({
  bookingId: "b", customerName: "C", method: "upi_qr", amountPaise: 1000, utr: "UTR1", recordedByName: "T",
  createdAt: "2026-12-01T00:00:00Z", reconciledAt: null, ...o,
});
const NOW = new Date("2026-12-03T00:00:00Z").getTime(); // 48h after the default createdAt

describe("alerts", () => {
  it("counts old unreconciled non-cash payments only", () => {
    const a = computeAlerts({
      payments: [pay({ id: "1" }), pay({ id: "2", method: "cash", utr: null }), pay({ id: "3", reconciledAt: "2026-12-02T00:00:00Z" }), pay({ id: "4", createdAt: "2026-12-02T20:00:00Z" })],
      balances: [], holdLimitPaise: 500000, bookings: [], nowMs: NOW,
    });
    expect(a.unreconciledOld).toBe(1);
  });
  it("flags only technicians strictly over the cash limit", () => {
    const bal = (id: string, c: number, h: number) => ({ technicianId: id, fullName: id, collectedPaise: c, handedOverPaise: h });
    const a = computeAlerts({ payments: [], balances: [bal("a", 600000, 0), bal("b", 500000, 0), bal("c", 900000, 500000)], holdLimitPaise: 500000, bookings: [], nowMs: NOW });
    expect(a.overCashLimit).toBe(1);
    expect(holding(bal("c", 900000, 500000))).toBe(400000);
  });
  it("counts work done but unpaid for over 48h", () => {
    const a = computeAlerts({ payments: [], balances: [], holdLimitPaise: 1, nowMs: NOW, bookings: [
      job({ id: "1", status: "completed", completedAt: "2026-11-30T23:00:00Z" }), // 49h ago: stale
      job({ id: "2", status: "completed", completedAt: "2026-12-02T12:00:00Z" }), // 12h ago
      job({ id: "4", status: "completed", completedAt: "2026-12-01T00:00:00Z" }), // exactly 48h: not yet
      job({ id: "3", status: "paid", completedAt: "2026-11-01T00:00:00Z" }),
    ] });
    expect(a.unpaidStale).toBe(1);
  });
});

describe("paymentFlags", () => {
  it("flags a UTR seen twice, ignoring case and spaces", () => {
    const all = [pay({ id: "1", utr: "abc123" }), pay({ id: "2", utr: " ABC123 " })];
    expect(paymentFlags(all[0]!, all, NOW - 48 * 3600_000 + 3600_000)).toContain("duplicateUtr");
  });
  it("flags old unreconciled payments", () => {
    const p = pay({ id: "1" });
    expect(paymentFlags(p, [p], NOW)).toEqual(["old"]);
  });
});

describe("rupeesToPaise", () => {
  it.each([["350", 35000], ["₹1,250", 125000], ["99.5", 9950], ["0.05", 5]])("%s -> %d paise", (raw, want) => expect(rupeesToPaise(raw)).toBe(want));
  it.each(["", "0", "-5", "12.345", "abc", "1e3"])("rejects %s", (raw) => expect(rupeesToPaise(raw)).toBeNull());
});

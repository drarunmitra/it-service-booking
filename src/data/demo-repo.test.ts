import { beforeEach, describe, expect, it } from "vitest";
import { demoRepo, resetDemo } from "./demo-repo";

const repo = demoRepo();
const LAPTOP = "60000000-0000-4000-8000-000000000001";
const REMOTE = "60000000-0000-4000-8000-000000000003";
const ALAIR = "40000000-0000-4000-8000-000000000002";
const TECH1 = "20000000-0000-4000-8000-000000000001";
const TECH3 = "20000000-0000-4000-8000-000000000003"; // KYC pending

beforeEach(resetDemo);

describe("demo repo mirrors the database rules", () => {
  it("prices a booking from the catalogue and zone, not from input", async () => {
    const { id } = await repo.createBooking({ customerName: "T", phone: "9000000050", language: "te", serviceId: LAPTOP, zoneId: ALAIR, village: "V" });
    const b = (await repo.getBooking(id))!;
    expect([b.pricePaise, b.travelFeePaise, b.totalPaise]).toEqual([35000, 15000, 50000]);
    expect(b.status).toBe("requested");
  });
  it("remote bookings need no address and carry no travel fee", async () => {
    const { id } = await repo.createBooking({ customerName: "T", phone: "9000000051", language: "en", serviceId: REMOTE });
    const b = (await repo.getBooking(id))!;
    expect(b.address).toBeNull();
    expect(b.travelFeePaise).toBe(0);
  });
  it("on-site needs zone and village", async () => {
    await expect(repo.createBooking({ customerName: "T", phone: "9000000052", language: "te", serviceId: LAPTOP })).rejects.toThrow(/zone/);
    await expect(repo.createBooking({ customerName: "T", phone: "9000000052", language: "te", serviceId: LAPTOP, zoneId: ALAIR })).rejects.toThrow(/village/);
  });
  it("walks requested -> confirmed -> assigned and logs every move", async () => {
    const { id } = await repo.createBooking({ customerName: "T", phone: "9000000053", language: "te", serviceId: LAPTOP, zoneId: ALAIR, village: "V" });
    await expect(repo.assign(id, TECH1)).rejects.toThrow(/not allowed/);
    await repo.transition(id, "confirmed");
    await expect(repo.assign(id, TECH3)).rejects.toThrow(/KYC/);
    await repo.assign(id, TECH1);
    const b = (await repo.getBooking(id))!;
    expect(b.status).toBe("assigned");
    expect(b.technicianName).toBe("Tech One");
    expect(b.events.map((e) => e.toStatus)).toEqual(["requested", "confirmed", "assigned"]);
  });
  it("unassigning clears the technician", async () => {
    const { id } = await repo.createBooking({ customerName: "T", phone: "9000000054", language: "te", serviceId: REMOTE });
    await repo.transition(id, "confirmed"); await repo.assign(id, TECH1);
    await repo.transition(id, "confirmed");
    expect((await repo.getBooking(id))!.technicianId).toBeNull();
  });
  it("refuses 'assigned' via transition and 'paid' while short", async () => {
    const rows = await repo.listBookings();
    const completed = rows.find((r) => r.status === "completed")!;
    await expect(repo.transition(completed.id, "paid")).rejects.toThrow(/payment incomplete/);
    const confirmed = rows.find((r) => r.status === "confirmed")!;
    await expect(repo.transition(confirmed.id, "assigned")).rejects.toThrow(/assign_booking/);
  });
  it("paid and cancelled are terminal", async () => {
    const paid = (await repo.listBookings()).find((r) => r.status === "paid")!;
    await expect(repo.transition(paid.id, "cancelled")).rejects.toThrow(/not allowed/);
  });
});

describe("demo repo: money rules mirror the database", () => {
  const completed = async () => (await repo.listBookings()).find((r) => r.status === "completed")!; // total 50000

  it("only takes payment after completion", async () => {
    const requested = (await repo.listBookings()).find((r) => r.status === "requested")!;
    await expect(repo.recordPayment(requested.id, "cash", 100)).rejects.toThrow(/after completion/);
  });
  it("refuses more than the balance and a missing UTR", async () => {
    const b = await completed();
    await expect(repo.recordPayment(b.id, "cash", 50001)).rejects.toThrow(/exceeds balance/);
    await expect(repo.recordPayment(b.id, "upi_qr", 100)).rejects.toThrow(/payment_check/);
  });
  it("accepts a UTR once only, ignoring case and spaces, and settles to paid", async () => {
    const b = await completed();
    await repo.recordPayment(b.id, "upi_qr", 20000, "  utr777777 ");
    await expect(repo.recordPayment(b.id, "upi_qr", 100, "UTR777777")).rejects.toThrow(/already recorded/);
    await repo.recordPayment(b.id, "cash", 30000);
    expect((await repo.getBooking(b.id))!.status).toBe("paid");
  });
  it("reconciles a payment once and keeps the first timestamp", async () => {
    const p = (await repo.listPayments())[0]!;
    await repo.reconcilePayment(p.id);
    const first = (await repo.listPayments()).find((x) => x.id === p.id)!.reconciledAt;
    expect(first).not.toBeNull();
    await repo.reconcilePayment(p.id);
    expect((await repo.listPayments()).find((x) => x.id === p.id)!.reconciledAt).toBe(first);
  });
  it("handover cannot exceed cash held", async () => {
    const { balances } = await repo.cashBalances();
    const t1 = balances.find((x) => x.fullName === "Tech One")!;
    await expect(repo.recordHandover(t1.technicianId, 999999)).rejects.toThrow(/exceeds cash held/);
    await repo.recordHandover(t1.technicianId, 520000);
    expect((await repo.cashBalances()).balances.find((x) => x.fullName === "Tech One")!.handedOverPaise).toBe(620000);
  });
  it("reschedules open bookings only", async () => {
    const rows = await repo.listBookings();
    await repo.reschedule(rows.find((r) => r.status === "confirmed")!.id, "2026-12-20T04:30:00.000Z");
    await expect(repo.reschedule(rows.find((r) => r.status === "paid")!.id, "2026-12-20T04:30:00.000Z")).rejects.toThrow(/cannot reschedule/);
  });
});

import type { BookingRow, CashBalance, PaymentRow } from "../data/types";

export const RECONCILE_WARN_HOURS = 24;
export const UNPAID_WARN_HOURS = 48;

export interface Alerts {
  unreconciledOld: number;  // non-cash payments waiting longer than 24h to be checked
  overCashLimit: number;    // technicians holding more cash than the agreed cap
  unpaidStale: number;      // work done but not paid for more than 48h
}

const hoursSince = (iso: string, nowMs: number) => (nowMs - new Date(iso).getTime()) / 3_600_000;

export const holding = (b: CashBalance) => b.collectedPaise - b.handedOverPaise;

export function computeAlerts(input: {
  payments: PaymentRow[]; balances: CashBalance[]; holdLimitPaise: number; bookings: BookingRow[]; nowMs: number;
}): Alerts {
  const { payments, balances, holdLimitPaise, bookings, nowMs } = input;
  return {
    unreconciledOld: payments.filter((p) => p.method !== "cash" && !p.reconciledAt && hoursSince(p.createdAt, nowMs) > RECONCILE_WARN_HOURS).length,
    overCashLimit: balances.filter((b) => holding(b) > holdLimitPaise).length,
    unpaidStale: bookings.filter((b) => b.status === "completed" && b.completedAt && hoursSince(b.completedAt, nowMs) > UNPAID_WARN_HOURS).length,
  };
}

/** Marks payments that look wrong so a human checks them first. */
export function paymentFlags(p: PaymentRow, all: PaymentRow[], nowMs: number): ("old" | "duplicateUtr")[] {
  const flags: ("old" | "duplicateUtr")[] = [];
  if (!p.reconciledAt && hoursSince(p.createdAt, nowMs) > RECONCILE_WARN_HOURS) flags.push("old");
  const key = p.utr?.trim().toLowerCase();
  if (key && all.some((q) => q.id !== p.id && q.utr?.trim().toLowerCase() === key)) flags.push("duplicateUtr");
  return flags;
}

/** "₹350" / "350.50" typed by an admin -> paise, or null if not a positive amount with at most 2 decimals. */
export function rupeesToPaise(raw: string): number | null {
  const m = raw.replace(/[₹,\s]/g, "").match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0);
  return paise > 0 ? paise : null;
}

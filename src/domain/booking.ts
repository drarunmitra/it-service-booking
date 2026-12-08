/** Booking lifecycle rules. Mirrors the booking_transition table in
 *  supabase/migrations/0001_core_schema.sql; booking.parity.test.ts keeps them in sync.
 *  The database is authoritative. This copy drives UI buttons and offline validation. */

export type Role = "admin" | "technician" | "customer";
export type Status =
  | "requested" | "confirmed" | "assigned" | "en_route"
  | "in_progress" | "completed" | "paid" | "cancelled";

export const TRANSITIONS: ReadonlyArray<readonly [Status, Status, Role]> = [
  ["requested", "confirmed", "admin"],
  ["requested", "cancelled", "admin"],
  ["requested", "cancelled", "customer"],
  ["confirmed", "assigned", "admin"],
  ["confirmed", "cancelled", "admin"],
  ["confirmed", "cancelled", "customer"],
  ["assigned", "confirmed", "admin"],
  ["assigned", "en_route", "technician"],
  ["assigned", "cancelled", "admin"],
  ["assigned", "cancelled", "customer"],
  ["en_route", "in_progress", "technician"],
  ["en_route", "cancelled", "admin"],
  ["in_progress", "completed", "technician"],
  ["completed", "paid", "admin"],
  ["completed", "paid", "technician"],
];

/** Statuses the given role may move a booking to from `from`. */
export function allowedNext(from: Status, role: Role): Status[] {
  return TRANSITIONS.filter(([f, , r]) => f === from && r === role).map(([, t]) => t);
}

export const canTransition = (from: Status, to: Status, role: Role): boolean =>
  allowedNext(from, role).includes(to);

export const isTerminal = (s: Status): boolean => s === "paid" || s === "cancelled";

import type { BookingRow } from "../data/types";

export const MAX_JOBS_PER_TECH_PER_DAY = 4;
export const REMOTE_ZONE = "Remote";

export interface ZoneGroup {
  zone: string;
  jobs: BookingRow[];
  /** Two or more on-site jobs in one zone: do them on one trip. */
  batchCandidate: boolean;
}
export interface DayPlan {
  dateKey: string; // YYYY-MM-DD in India Standard Time
  zones: ZoneGroup[];
  load: { technician: string; count: number; overloaded: boolean }[];
}
export interface DispatchPlan { days: DayPlan[]; unscheduled: ZoneGroup[] }

export const istDateKey = (iso: string): string =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const OPEN = new Set(["requested", "confirmed", "assigned"]);

function groupByZone(rows: BookingRow[]): ZoneGroup[] {
  const m = new Map<string, BookingRow[]>();
  for (const r of rows) {
    const z = r.zoneName ?? REMOTE_ZONE;
    m.set(z, [...(m.get(z) ?? []), r]);
  }
  return [...m.entries()]
    .map(([zone, jobs]) => ({ zone, jobs, batchCandidate: zone !== REMOTE_ZONE && jobs.length >= 2 }))
    .sort((a, b) => Number(b.batchCandidate) - Number(a.batchCandidate) || a.zone.localeCompare(b.zone));
}

/** Open work (requested/confirmed/assigned), by day then zone, so travel can be batched. */
export function buildDispatchPlan(rows: BookingRow[], maxPerTech = MAX_JOBS_PER_TECH_PER_DAY): DispatchPlan {
  const open = rows.filter((r) => OPEN.has(r.status));
  const byDay = new Map<string, BookingRow[]>();
  const unscheduled: BookingRow[] = [];
  for (const r of open) {
    if (!r.scheduledFor) { unscheduled.push(r); continue; }
    const k = istDateKey(r.scheduledFor);
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }
  const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dateKey, jobs]) => {
    const counts = new Map<string, number>();
    for (const j of jobs) if (j.technicianName) counts.set(j.technicianName, (counts.get(j.technicianName) ?? 0) + 1);
    return {
      dateKey,
      zones: groupByZone(jobs.sort((a, b) => a.scheduledFor!.localeCompare(b.scheduledFor!))),
      load: [...counts.entries()].map(([technician, count]) => ({ technician, count, overloaded: count > maxPerTech }))
        .sort((a, b) => b.count - a.count || a.technician.localeCompare(b.technician)),
    };
  });
  return { days, unscheduled: groupByZone(unscheduled) };
}

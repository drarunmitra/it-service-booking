/** In-memory stand-in for local UI work and screenshots. It mirrors the database rules
 *  closely enough to click through the flow, but the DATABASE is authoritative: every rule
 *  here exists in SQL and is tested there. Never used when DEMO_MODE is off. */
import { canTransition, type Status } from "../domain/booking";
import type { BookingDetail, Catalog, Me, NewBooking, Repo } from "./types";

const ids = {
  svcLaptop: "60000000-0000-4000-8000-000000000001", svcPrinter: "60000000-0000-4000-8000-000000000002",
  svcRemote: "60000000-0000-4000-8000-000000000003", svcWifi: "60000000-0000-4000-8000-000000000004",
  zBhu: "40000000-0000-4000-8000-000000000001", zAla: "40000000-0000-4000-8000-000000000002", zWar: "40000000-0000-4000-8000-000000000003",
  t1: "20000000-0000-4000-8000-000000000001", t2: "20000000-0000-4000-8000-000000000002", t3: "20000000-0000-4000-8000-000000000003",
};

const catalog: Catalog = {
  services: [
    { id: ids.svcLaptop, nameEn: "Laptop repair (visit)", nameTe: "ల్యాప్‌టాప్ మరమ్మత్తు", category: "onsite", basePricePaise: 35000 },
    { id: ids.svcPrinter, nameEn: "Printer repair (visit)", nameTe: "ప్రింటర్ మరమ్మత్తు", category: "onsite", basePricePaise: 30000 },
    { id: ids.svcRemote, nameEn: "Remote support (30 min)", nameTe: "రిమోట్ సపోర్ట్", category: "remote", basePricePaise: 20000 },
    { id: ids.svcWifi, nameEn: "Wi-Fi setup", nameTe: "వైఫై ఇన్‌స్టాలేషన్", category: "install", basePricePaise: 80000 },
  ],
  zones: [
    { id: ids.zBhu, name: "Bhuvanagiri", travelFeePaise: 0 },
    { id: ids.zAla, name: "Alair", travelFeePaise: 15000 },
    { id: ids.zWar, name: "Warangal", travelFeePaise: 40000 },
  ],
  technicians: [
    { id: ids.t1, fullName: "Tech One", active: true, kycVerified: true },
    { id: ids.t2, fullName: "Tech Two", active: true, kycVerified: true },
    { id: ids.t3, fullName: "Tech Three (KYC pending)", active: true, kycVerified: false },
  ],
};

interface Rec extends BookingDetail { serviceId: string }
interface Store { rows: Rec[]; seq: number }

function seed(): Store {
  const svc = (id: string) => catalog.services.find((s) => s.id === id)!;
  const mk = (n: number, status: Status, name: string, phone: string, village: string | null, zone: string | null,
              svcId: string, tech: string | null, travel: number, hoursAgo: number, paid = 0): Rec => {
    const s = svc(svcId);
    const created = new Date(Date.now() - hoursAgo * 3600_000).toISOString();
    const t = tech ? catalog.technicians.find((x) => x.id === tech)! : null;
    return {
      id: `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`, serviceId: svcId, status,
      customerName: name, customerPhone: phone, village, zoneName: zone, serviceNameEn: s.nameEn, serviceNameTe: s.nameTe,
      scheduledFor: null, createdAt: created, technicianName: t?.fullName ?? null, technicianId: t?.id ?? null,
      totalPaise: s.basePricePaise + travel, paidPaise: paid, pricePaise: s.basePricePaise, travelFeePaise: travel,
      address: village ? { village, mandal: zone, landmark: null } : null, items: [],
      events: [{ fromStatus: null, toStatus: status, note: "created", actorRole: "admin", createdAt: created }],
    };
  };
  return { seq: 10, rows: [
    mk(1, "requested", "Sample Customer A", "9000000021", "Sample Village 1", "Bhuvanagiri", ids.svcLaptop, null, 0, 2),
    mk(2, "confirmed", "Sample Customer B", "9000000022", "Sample Village 2", "Alair", ids.svcPrinter, null, 15000, 20),
    mk(3, "in_progress", "Sample Customer C", "9000000023", "Sample Village 3", "Warangal", ids.svcWifi, ids.t1, 40000, 30),
    mk(4, "completed", "Sample Customer D", "9000000024", "Sample Village 4", "Alair", ids.svcLaptop, ids.t2, 15000, 50),
    mk(5, "paid", "Sample Customer E", "9000000025", null, null, ids.svcRemote, null, 0, 90, 20000),
  ] };
}

const g = globalThis as unknown as { __demoStore?: Store };
const store = (): Store => (g.__demoStore ??= seed());

export function resetDemo(): void { g.__demoStore = seed(); }

export function demoRepo(): Repo {
  const find = (id: string) => {
    const r = store().rows.find((x) => x.id === id);
    if (!r) throw new Error("booking not found");
    return r;
  };
  const move = (r: Rec, to: Status, note?: string) => {
    r.events.push({ fromStatus: r.status, toStatus: to, note: note ?? null, actorRole: "admin", createdAt: new Date().toISOString() });
    r.status = to;
  };
  return {
    async me(): Promise<Me> { return { name: "Demo Admin", role: "admin" }; },
    async listBookings() { return [...store().rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); },
    async getBooking(id) { return store().rows.find((r) => r.id === id) ?? null; },
    async catalog() { return catalog; },
    async createBooking(i: NewBooking) {
      const s = catalog.services.find((x) => x.id === i.serviceId);
      if (!s) throw new Error("service not found");
      const onsite = s.category !== "remote";
      const z = catalog.zones.find((x) => x.id === i.zoneId);
      if (onsite && !z) throw new Error("zone is required for on-site services");
      if (onsite && !i.village?.trim()) throw new Error("village is required for on-site services");
      const st = store();
      const id = `b0000000-0000-4000-8000-${String(++st.seq).padStart(12, "0")}`;
      const now = new Date().toISOString();
      st.rows.push({
        id, serviceId: s.id, status: "requested", customerName: i.customerName, customerPhone: i.phone,
        village: onsite ? i.village!.trim() : null, zoneName: onsite ? z!.name : null,
        serviceNameEn: s.nameEn, serviceNameTe: s.nameTe, scheduledFor: i.scheduledForIso ?? null, createdAt: now,
        technicianName: null, technicianId: null, pricePaise: s.basePricePaise, travelFeePaise: onsite ? z!.travelFeePaise : 0,
        totalPaise: s.basePricePaise + (onsite ? z!.travelFeePaise : 0), paidPaise: 0,
        address: onsite ? { village: i.village!.trim(), mandal: z!.name, landmark: i.landmark ?? null } : null, items: [],
        events: [{ fromStatus: null, toStatus: "requested", note: "created", actorRole: "admin", createdAt: now }],
      });
      return { id };
    },
    async transition(id, to, note) {
      const r = find(id);
      if (to === "assigned") throw new Error("use assign_booking to assign a technician");
      if (!canTransition(r.status, to, "admin")) throw new Error(`transition ${r.status} -> ${to} not allowed for admin`);
      if (to === "paid" && r.paidPaise < r.totalPaise) throw new Error(`payment incomplete: ${r.paidPaise} of ${r.totalPaise} paise`);
      if (to === "confirmed") { r.technicianId = null; r.technicianName = null; }
      move(r, to, note);
    },
    async assign(id, technicianId) {
      const r = find(id);
      const t = catalog.technicians.find((x) => x.id === technicianId);
      if (!t || !t.active || !t.kycVerified) throw new Error("technician not active and KYC verified");
      if (!canTransition(r.status, "assigned", "admin")) throw new Error(`transition ${r.status} -> assigned not allowed for admin`);
      move(r, "assigned", `assigned to ${t.fullName}`);
      r.technicianId = t.id; r.technicianName = t.fullName;
    },
  };
}

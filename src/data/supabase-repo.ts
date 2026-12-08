import type { SupabaseClient } from "@supabase/supabase-js";
import type { Status } from "../domain/booking";
import type { BookingDetail, BookingRow, CashBalance, Catalog, Me, NewBooking, PayMethod, PaymentRow, Repo } from "./types";

type Rel<T> = T | T[] | null; // PostgREST returns objects for to-one joins; be tolerant
const one = <T,>(r: Rel<T>): T | null => (Array.isArray(r) ? (r[0] ?? null) : r);

const selectBooking = (addressCols: string, extra = "") => `id, status, scheduled_for, created_at, price_paise, travel_fee_paise,
  customer:customer_id ( full_name, phone ),
  address:address_id ( ${addressCols}, zone:zone_id ( name ) ),
  service:service_id ( name_en, name_te ),
  technician:technician_id ( full_name )${extra}`;
const LIST_SELECT = selectBooking("village");
const DETAIL_SELECT = selectBooking("village, mandal, landmark",
  ", technician_id, items:booking_item ( description, quantity, unit_price_paise )");

interface ListRow {
  id: string; status: Status; scheduled_for: string | null; created_at: string;
  price_paise: number; travel_fee_paise: number;
  customer: Rel<{ full_name: string; phone: string }>;
  address: Rel<{ village: string; zone: Rel<{ name: string }> }>;
  service: Rel<{ name_en: string; name_te: string }>;
  technician: Rel<{ full_name: string }>;
}

function toRow(r: ListRow, totals: Map<string, { due: number; paid: number }>, completed: Map<string, string> = new Map()): BookingRow {
  const cust = one(r.customer), addr = one(r.address), svc = one(r.service), tech = one(r.technician);
  const t = totals.get(r.id);
  return {
    id: r.id, status: r.status,
    customerName: cust?.full_name ?? "?", customerPhone: cust?.phone ?? "",
    village: addr?.village ?? null, zoneName: one(addr?.zone ?? null)?.name ?? null,
    serviceNameEn: svc?.name_en ?? "?", serviceNameTe: svc?.name_te ?? "?",
    scheduledFor: r.scheduled_for, createdAt: r.created_at, technicianName: tech?.full_name ?? null,
    totalPaise: t?.due ?? r.price_paise + r.travel_fee_paise, paidPaise: t?.paid ?? 0,
    completedAt: completed.get(r.id) ?? null,
  };
}

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(error.message);
}

export function supabaseRepo(sb: SupabaseClient): Repo {
  const totalsFor = async (ids?: string[]) => {
    let q = sb.from("booking_total").select("booking_id, due_paise, paid_paise");
    if (ids) q = q.in("booking_id", ids);
    const { data, error } = await q;
    fail(error);
    return new Map((data ?? []).map((x) => [x.booking_id as string, { due: x.due_paise as number, paid: x.paid_paise as number }]));
  };

  return {
    async me(): Promise<Me | null> {
      const { data: { user } } = await sb.auth.getUser();
      if (!user) return null;
      const { data } = await sb.from("profile").select("role, full_name").eq("id", user.id).maybeSingle();
      return data ? { role: data.role, name: data.full_name ?? user.email ?? "" } : null;
    },

    async listBookings() {
      const { data, error } = await sb.from("booking").select(LIST_SELECT).order("created_at", { ascending: false }).limit(300);
      fail(error);
      const totals = await totalsFor();
      const { data: done, error: e2 } = await sb.from("booking_funnel").select("booking_id, completed_at").not("completed_at", "is", null);
      fail(e2);
      const completed = new Map((done ?? []).map((x) => [x.booking_id as string, x.completed_at as string]));
      return ((data ?? []) as unknown as ListRow[]).map((r) => toRow(r, totals, completed));
    },

    async getBooking(id) {
      const { data, error } = await sb.from("booking").select(DETAIL_SELECT).eq("id", id).maybeSingle();
      fail(error);
      if (!data) return null;
      const raw = data as unknown as Omit<ListRow, "address"> & {
        technician_id: string | null;
        address: Rel<{ village: string; mandal: string | null; landmark: string | null; zone: Rel<{ name: string }> }>;
        items: { description: string; quantity: number; unit_price_paise: number }[];
      };
      const { data: ev, error: e2 } = await sb.from("booking_event")
        .select("from_status, to_status, note, actor_role, created_at").eq("booking_id", id).order("id");
      fail(e2);
      const totals = await totalsFor([id]);
      const base = toRow(raw as unknown as ListRow, totals);
      const a = one(raw.address);
      return {
        ...base, technicianId: raw.technician_id, pricePaise: raw.price_paise, travelFeePaise: raw.travel_fee_paise,
        address: a ? { village: a.village, mandal: a.mandal, landmark: a.landmark } : null,
        items: (raw.items ?? []).map((i) => ({ description: i.description, quantity: i.quantity, unitPricePaise: i.unit_price_paise })),
        events: (ev ?? []).map((e) => ({ fromStatus: e.from_status, toStatus: e.to_status, note: e.note, actorRole: e.actor_role, createdAt: e.created_at })),
      } satisfies BookingDetail;
    },

    async catalog(): Promise<Catalog> {
      const [s, z, t] = await Promise.all([
        sb.from("service").select("id, name_en, name_te, category, base_price_paise").eq("active", true).order("name_en"),
        sb.from("zone").select("id, name, travel_fee_paise").order("name"),
        sb.from("technician").select("id, full_name, active, kyc_verified").order("full_name"),
      ]);
      fail(s.error); fail(z.error); fail(t.error);
      return {
        services: (s.data ?? []).map((x) => ({ id: x.id, nameEn: x.name_en, nameTe: x.name_te, category: x.category, basePricePaise: x.base_price_paise })),
        zones: (z.data ?? []).map((x) => ({ id: x.id, name: x.name, travelFeePaise: x.travel_fee_paise })),
        technicians: (t.data ?? []).map((x) => ({ id: x.id, fullName: x.full_name, active: x.active, kycVerified: x.kyc_verified })),
      };
    },

    async createBooking(i: NewBooking) {
      const { data, error } = await sb.rpc("create_phone_booking", {
        p_name: i.customerName, p_phone: i.phone, p_language: i.language, p_service: i.serviceId,
        p_zone: i.zoneId ?? null, p_village: i.village ?? null, p_mandal: null, p_landmark: i.landmark ?? null,
        p_scheduled: i.scheduledForIso ?? null, p_consent: true,
      });
      fail(error);
      return { id: (data as { id: string }).id };
    },

    async transition(id, to, note) {
      const { error } = await sb.rpc("transition_booking", { p_booking: id, p_to: to, p_note: note ?? null });
      fail(error);
    },

    async assign(id, technicianId) {
      const { error } = await sb.rpc("assign_booking", { p_booking: id, p_technician: technicianId });
      fail(error);
    },

    async reschedule(id, whenIso) {
      const { error } = await sb.rpc("reschedule_booking", { p_booking: id, p_when: whenIso });
      fail(error);
    },

    async recordPayment(bookingId, method: PayMethod, amountPaise, utr) {
      const { error } = await sb.rpc("record_payment", { p_booking: bookingId, p_method: method, p_amount_paise: amountPaise, p_utr: utr ?? null });
      fail(error);
    },

    async listPayments(): Promise<PaymentRow[]> {
      const { data, error } = await sb.from("payment")
        .select(`id, booking_id, method, amount_paise, utr, created_at, reconciled_at,
          booking:booking_id ( customer:customer_id ( full_name ) ), recorder:recorded_by ( full_name )`)
        .order("created_at", { ascending: false }).limit(300);
      fail(error);
      type PRow = { id: string; booking_id: string; method: PayMethod; amount_paise: number; utr: string | null; created_at: string; reconciled_at: string | null;
        booking: Rel<{ customer: Rel<{ full_name: string }> }>; recorder: Rel<{ full_name: string }> };
      return ((data ?? []) as unknown as PRow[]).map((p) => ({
        id: p.id, bookingId: p.booking_id, method: p.method, amountPaise: p.amount_paise, utr: p.utr,
        customerName: one(one(p.booking)?.customer ?? null)?.full_name ?? "?", recordedByName: one(p.recorder)?.full_name ?? null,
        createdAt: p.created_at, reconciledAt: p.reconciled_at,
      }));
    },

    async reconcilePayment(id) {
      const { error } = await sb.rpc("reconcile_payment", { p_payment: id });
      fail(error);
    },

    async cashBalances() {
      const [b, p] = await Promise.all([
        sb.from("technician_cash_balance").select("technician_id, full_name, collected_paise, handed_over_paise").order("full_name"),
        sb.from("provider").select("cash_hold_limit_paise").limit(1).maybeSingle(),
      ]);
      fail(b.error); fail(p.error);
      const balances: CashBalance[] = (b.data ?? []).map((x) => ({
        technicianId: x.technician_id, fullName: x.full_name, collectedPaise: Number(x.collected_paise), handedOverPaise: Number(x.handed_over_paise),
      }));
      return { balances, holdLimitPaise: p.data?.cash_hold_limit_paise ?? 500000 };
    },

    async recordHandover(technicianId, amountPaise) {
      const { error } = await sb.rpc("record_cash_handover", { p_technician: technicianId, p_amount_paise: amountPaise });
      fail(error);
    },
  };
}

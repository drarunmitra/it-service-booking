import type { Status } from "../domain/booking";

export interface BookingRow {
  id: string;
  status: Status;
  customerName: string;
  customerPhone: string;
  village: string | null;      // null for remote support
  zoneName: string | null;
  serviceNameEn: string;
  serviceNameTe: string;
  scheduledFor: string | null; // ISO
  createdAt: string;           // ISO
  technicianName: string | null;
  totalPaise: number;
  paidPaise: number;
  completedAt: string | null;  // ISO, first time the work was marked done
}

export interface BookingDetail extends BookingRow {
  technicianId: string | null;
  pricePaise: number;
  travelFeePaise: number;
  address: { village: string; mandal: string | null; landmark: string | null } | null;
  items: { description: string; quantity: number; unitPricePaise: number }[];
  events: { fromStatus: Status | null; toStatus: Status; note: string | null; actorRole: string | null; createdAt: string }[];
}

export interface Catalog {
  services: { id: string; nameEn: string; nameTe: string; category: "onsite" | "remote" | "install"; basePricePaise: number }[];
  zones: { id: string; name: string; travelFeePaise: number }[];
  technicians: { id: string; fullName: string; active: boolean; kycVerified: boolean }[];
}

export type PayMethod = "upi_qr" | "cash" | "razorpay";

export interface PaymentRow {
  id: string; bookingId: string; customerName: string; method: PayMethod; amountPaise: number;
  utr: string | null; recordedByName: string | null; createdAt: string; reconciledAt: string | null;
}

export interface CashBalance {
  technicianId: string; fullName: string; collectedPaise: number; handedOverPaise: number;
}

export interface Me { name: string; role: "admin" | "technician" | "customer" }

export interface NewBooking {
  customerName: string; phone: string; language: "te" | "en"; serviceId: string;
  zoneId?: string; village?: string; landmark?: string; scheduledForIso?: string;
}

/** Everything the admin UI needs. Authoritative rules live in the database; implementations
 *  must surface its errors rather than re-deciding. */
export interface Repo {
  me(): Promise<Me | null>;
  listBookings(): Promise<BookingRow[]>;
  getBooking(id: string): Promise<BookingDetail | null>;
  catalog(): Promise<Catalog>;
  createBooking(input: NewBooking): Promise<{ id: string }>;
  transition(id: string, to: Status, note?: string): Promise<void>;
  assign(id: string, technicianId: string): Promise<void>;
  reschedule(id: string, whenIso: string): Promise<void>;
  recordPayment(bookingId: string, method: PayMethod, amountPaise: number, utr?: string): Promise<void>;
  listPayments(): Promise<PaymentRow[]>;
  reconcilePayment(id: string): Promise<void>;
  cashBalances(): Promise<{ balances: CashBalance[]; holdLimitPaise: number }>;
  recordHandover(technicianId: string, amountPaise: number): Promise<void>;
}

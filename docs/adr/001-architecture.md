# ADR-001: Rural-first IT service booking platform

Status: Proposed (revised after systems review) · Date: 2026-12-08

## Context
A friend's small IT services business (on-site repair, remote support, installs) in rural
Telangana (Yadadri Bhuvanagiri, Warangal). ~10 jobs/week, 3–4 technicians with Android
phones, fixed price menu, ~80% UPI / 20% cash, Telugu-first customers. Success = bookings
completed and payments collected. Marketplace of outside providers is a possible later phase.

## Decision
Modular monolith on Supabase (Postgres, phone-OTP auth, RLS, storage) with a Next.js PWA:
admin web + technician app. Customers book through WhatsApp / phone / a one-page Telugu form.
No customer app in v1. Business rules live in the database (transition table, guarded
functions, RLS); TypeScript mirrors them for UI and offline checks, with a parity test.
Payments v1: direct UPI QR + UTR entry, manual reconcile; Razorpay later behind the same interface.

## Systems review (stocks, flows, loops, delays, leverage)

| Finding | Why it matters | Response |
|---|---|---|
| **Cash is a stock nobody was tracking.** 20% of money sits in technicians' pockets between visits. | Unrecorded cash is the cheapest way to lose "payments collected". | `cash_handover` + `technician_cash_balance`; handover cannot exceed cash held (migration 0002). |
| **Manual UTR is a weak signal with a long delay.** Typo or false UTR is only caught when someone checks the bank statement. | A reinforcing distrust loop: leakage -> disputes -> less trust. | `reconcile_payment` plus `reconciled_at`; admin daily checklist of unreconciled UPI; Razorpay/bank webhook later. |
| **Success is invisible unless measured.** | You cannot improve what the event log does not summarise. | `booking_funnel` view from the append-only log: request→confirm→assign→complete→paid lags. |
| **Travel is the hidden cost loop.** Scattered villages -> low utilisation -> higher fees -> less demand. | Biggest lever on margin in rural service. | Dispatch view grouped by zone/day ("village days"); zone travel fee already modelled. Slice 3. |
| **Offline delay creates conflicts.** A technician offline can replay a move the admin has since cancelled. | Silent loss or double-moves. | Server state machine is authoritative; the PWA must show "rejected on sync" and let the technician resolve; idempotency keys on every write. Slice 4. |
| **Admin is a single bottleneck** for confirm, assign, reconcile. | Balancing loop caps growth at ~tens of jobs/week. | Fine at 10/week. Next lever: auto-confirm standard in-zone jobs, suggest technician. Not before data shows the queue. |
| **Goodhart risk.** "Completed" can be tapped without work. | Metrics can be gamed by whoever is measured. | Start OTP (customer-held) + photo evidence + customer WhatsApp confirm; rating prompt after completion. |
| **Platform dependencies.** WhatsApp provider/Meta policy, Supabase free-tier limits. | Single points of failure for a business. | Production on a paid Supabase plan in the Mumbai region with backups (verify current limits); WhatsApp is notification only, never the system of record. |
| **Knowledge lives in one head (and a session).** | Ephemeral dev sessions lose context. | Decisions in ADRs, conventions in CLAUDE.md, behaviour in tests, CI on every push. |

Leverage points (highest first): the information flow (event log -> funnel), the rules
(DB-enforced state machine, RLS), then the goals (completed-to-paid within 48h, cash held
under an agreed limit). Parameters (prices, fees) are the weakest lever.

## Consequences
- Rules cannot be bypassed by a buggy client: the DB rejects them (45+ tests incl. RLS).
- Two copies of the transition table exist by design; the parity test fails on drift.
- Telugu strings, WhatsApp templates and DPDP consent text need human review before launch.

## Roadmap (vertical slices, each tested)
1. Schema, RLS, transitions, cash ledger, funnel (done)
2. Next.js shell, auth, admin bookings, Telugu i18n (done)
3. Zone/day dispatch, reconcile + cash screens, UTR-once and overpayment guards, alerts (done)
4. Technician PWA with offline queue and sync-conflict UI; test on real phones
5. WhatsApp notifications, public booking form
6. Pilot, then DPDP notice/consent flow, then Razorpay if volume justifies

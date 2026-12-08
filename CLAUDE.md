# it-service-booking — project memory

Rural-first IT service booking platform (Supabase + Next.js PWA). See docs/adr/001-architecture.md.

## Non-negotiables
- Money is integer paise. Never floats.
- Booking status changes only via SQL functions (`transition_booking`, `assign_booking`,
  `record_payment`); never edit `status` directly. Every move is logged in `booking_event`.
- Every table is RLS-protected; admin write policies must include `app_role() = 'admin'`
  in `WITH CHECK` (permissive policies are OR-ed — a missed check lets technicians write).
- The transition table exists in SQL and `src/domain/booking.ts`; keep both identical
  (`booking.parity.test.ts` enforces it).
- Migrations are forward-only once merged. Synthetic seed data only; no real customer data in git.
- Telugu strings are drafts until a native speaker reviews them.

## Commands
- `npm test` — unit tests; `npm run typecheck`
- `npm run test:db` — spins up a throwaway local Postgres, runs migrations, seed and SQL tests

## Workflow
Vertical slices, each with tests; report a checkpoint summary after each slice.

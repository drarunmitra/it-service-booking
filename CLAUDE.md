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

## App layer
- Next.js 16 (App Router). `middleware` is now `src/proxy.ts`. `params`/`searchParams` are Promises.
- Locale is the first path segment (`/te`, `/en`); strings in `src/i18n/{te,en}.json` — keep keys identical (tested).
- Data goes through `src/data/types.ts` `Repo`. `supabase-repo.ts` is real; `demo-repo.ts` is an in-memory stand-in
  (`DEMO_MODE=1`, refused in production builds). The DATABASE is authoritative; never re-decide rules in the UI.
- Forms use `startTransition` submit, not `<form action>`: React 19 resets the form after an action and blanked dropdowns.
- `npm run e2e` drives the demo app in Chromium on a 390px phone viewport (needs Playwright).

## Money controls (slice 3)
- A UPI reference (UTR) can be recorded once (unique index, case/space-insensitive); payments cannot exceed the balance.
- Cash is tracked per technician (`technician_cash_balance`); handovers cannot exceed cash held; the cap is `provider.cash_hold_limit_paise`.
- Alerts (old unreconciled UPI, cash over cap, unpaid > 48h) are pure functions in `src/domain/alerts.ts`.
- `supabase/tests/50_repo_contract.sql` fails if `supabase-repo.ts` selects a column, FK or RPC argument that does not exist.
  Update it whenever the repo's selects change.

## Commands
- `npm test` — unit tests; `npm run typecheck`
- `npm run test:db` — spins up a throwaway local Postgres, runs migrations, seed and SQL tests

## Workflow
Vertical slices, each with tests; report a checkpoint summary after each slice.

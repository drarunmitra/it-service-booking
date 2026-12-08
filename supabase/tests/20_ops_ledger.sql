-- Runs after 10_*.sql in the same database (reuses its test helpers and data).
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
\o /dev/null
\set admin  '00000000-0000-0000-0000-0000000000a1'
\set tech1  '00000000-0000-0000-0000-0000000000b1'
\set tech2  '00000000-0000-0000-0000-0000000000b2'
\set tech1_id '20000000-0000-0000-0000-000000000001'

-- tech1 collected 25000 paise cash on the paid job in file 10.
select test.become(:'tech1');
select test.eq((select collected_paise from technician_cash_balance)::int, 25000, 'technician sees cash collected');
select test.eq((select count(*) from technician_cash_balance)::int, 1, 'technician sees only own balance');
select test.fails(format('select record_cash_handover(%L, 100)', :'tech1_id'), 'admin only', 'technician cannot record a handover');

select test.become(:'admin');
select record_cash_handover(:'tech1_id', 10000);
select test.eq((select handed_over_paise from technician_cash_balance where technician_id = :'tech1_id')::int, 10000, 'handover recorded');
select test.fails(format('select record_cash_handover(%L, 20000)', :'tech1_id'),
                  'exceeds cash held', 'cannot take more cash than the technician holds');

select test.become(:'tech2');
select test.eq((select count(*) from cash_handover)::int, 0, 'other technician cannot see handovers');

-- funnel
select test.become(:'admin');
select test.eq((select count(*) from booking_funnel where paid_at is not null and assigned_at <= paid_at)::int, 1,
               'funnel shows the paid booking with ordered timestamps');
select test.eq((select count(*) from booking_funnel where status = 'cancelled' and assigned_at is null)::int, 1,
               'funnel shows the cancelled booking never assigned');

-- reconcile
select id as pay_id from payment where method = 'upi_qr' limit 1 \gset
select test.eq((select reconciled_at is null from payment where id = :'pay_id'), true, 'payment starts unreconciled');
select reconcile_payment(:'pay_id');
select test.eq((select reconciled_at is not null from payment where id = :'pay_id'), true, 'admin can reconcile a payment');
select test.become(:'tech1');
select test.fails(format('select reconcile_payment(%L)', :'pay_id'), 'admin only', 'technician cannot reconcile');

reset role;
\o
\echo 'OPS LEDGER TESTS PASSED'

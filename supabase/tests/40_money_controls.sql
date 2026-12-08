\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
\o /dev/null
\set admin  '00000000-0000-0000-0000-0000000000a1'
\set tech1  '00000000-0000-0000-0000-0000000000b1'
\set tech1_id '20000000-0000-0000-0000-000000000001'
\set svc_laptop '60000000-0000-0000-0000-000000000001'
\set zone_bhu '40000000-0000-0000-0000-000000000001'

select test.become(:'admin');
select test.eq((select cash_hold_limit_paise from provider where id = '10000000-0000-0000-0000-000000000001')::int, 500000, 'default cash hold limit is Rs 5,000');

-- Build two completed bookings (price 35000, no travel in Bhuvanagiri) through the real flow.
create temp table made (n int, id uuid);
grant all on made to authenticated;
do $$
declare
  n int; b booking; otp text;
begin
  for n in 1..2 loop
    select * into b from create_phone_booking('Pay Test ' || n, '90000001' || (10 + n), 'te',
      '60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'V', null, null, null, true);
    perform transition_booking(b.id, 'confirmed');
    perform assign_booking(b.id, '20000000-0000-0000-0000-000000000001');
    select code into otp from booking_otp where booking_id = b.id;
    perform test.become('00000000-0000-0000-0000-0000000000b1');
    perform transition_booking(b.id, 'en_route');
    perform verify_start_otp(b.id, otp);
    perform transition_booking(b.id, 'in_progress');
    perform transition_booking(b.id, 'completed');
    perform test.become('00000000-0000-0000-0000-0000000000a1');
    insert into made values (n, b.id);
  end loop;
end $$;
select id as b1 from made where n = 1 \gset
select id as b2 from made where n = 2 \gset

-- overpayment
select test.fails(format('select record_payment(%L, ''cash'', 99999, null)', :'b1'),
                  'exceeds balance due', 'cannot record more than the balance');

-- UTR may be used once, case/space-insensitively, across bookings
select record_payment(:'b1', 'upi_qr', 20000, '  utr4444444444 ');
select test.fails(format('select record_payment(%L, ''upi_qr'', 10000, ''UTR4444444444'')', :'b2'),
                  'already recorded', 'the same UTR cannot pay a second booking');
select test.fails(format('select record_payment(%L, ''upi_qr'', 10000, ''utr4444444444'')', :'b1'),
                  'already recorded', 'the same UTR cannot be entered twice on one booking');
select test.eq((select utr from payment where booking_id = :'b1'), 'utr4444444444', 'UTR is stored trimmed');
select record_payment(:'b1', 'cash', 15000);
select test.eq((select status::text from booking where id = :'b1'), 'paid', 'exact balance moves to paid');
select test.eq((select count(*) from payment p join profile pr on pr.id = p.recorded_by where p.booking_id = :'b1')::int, 2,
               'recorder is a real profile (joinable for display)');

-- reschedule
select id as b3 from create_phone_booking('Resched', '9000000130', 'te', :'svc_laptop', :'zone_bhu', 'V', null, null, null, true) \gset
select reschedule_booking(:'b3', '2026-12-20 04:30:00+00');
select test.eq((select scheduled_for from booking where id = :'b3'), '2026-12-20 04:30:00+00'::timestamptz, 'scheduled time updated');
select test.eq((select note from booking_event where booking_id = :'b3' order by id desc limit 1), 'rescheduled to 2026-12-20 10:00', 'change logged in IST');
select test.eq((select status::text from booking where id = :'b3'), 'requested', 'rescheduling does not change status');
select test.fails(format('select reschedule_booking(%L, now())', :'b1'), 'cannot reschedule a paid', 'paid booking cannot be rescheduled');
select test.become(:'tech1');
select test.fails(format('select reschedule_booking(%L, now())', :'b3'), 'admin only', 'technician cannot reschedule');

reset role;
\o
\echo 'MONEY CONTROLS TESTS PASSED'

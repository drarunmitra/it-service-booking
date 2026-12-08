-- Behavioural tests for RLS, the transition rules and the payment flow.
-- Runs in one session as the superuser, switching identity with test.become().
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
\o /dev/null
\set admin  '00000000-0000-0000-0000-0000000000a1'
\set tech1  '00000000-0000-0000-0000-0000000000b1'
\set tech2  '00000000-0000-0000-0000-0000000000b2'
\set custA  '00000000-0000-0000-0000-0000000000c1'
\set custB  '00000000-0000-0000-0000-0000000000c2'
\set tech1_id '20000000-0000-0000-0000-000000000001'
\set tech2_id '20000000-0000-0000-0000-000000000002'
\set tech3_id '20000000-0000-0000-0000-000000000003'
\set prov1 '10000000-0000-0000-0000-000000000001'
\set prov2 '10000000-0000-0000-0000-000000000002'
\set svc_laptop '60000000-0000-0000-0000-000000000001'
\set custA_id '30000000-0000-0000-0000-000000000001'
\set custB_id '30000000-0000-0000-0000-000000000002'
\set addrA '50000000-0000-0000-0000-000000000001'
\set addrB '50000000-0000-0000-0000-000000000002'

create schema test;
grant usage on schema test to authenticated;

create function test.become(u uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
  if u is not null then set role authenticated; end if;
end $$;

create function test.eq(actual anyelement, expected anyelement, msg text) returns void
language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', msg, expected, actual;
  end if;
  raise notice 'ok  - %', msg;
end $$;

-- Runs sql and requires it to fail with a message containing `pattern`.
create function test.fails(sql text, pattern text, msg text) returns void
language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    if sqlerrm like '%' || pattern || '%' then
      raise notice 'ok  - % (%)', msg, sqlerrm;
      return;
    end if;
    raise exception 'FAIL: % (wrong error: %)', msg, sqlerrm;
  end;
  raise exception 'FAIL: % (statement succeeded)', msg;
end $$;

grant execute on all functions in schema test to authenticated;

-- A second provider, to prove tenant isolation.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'admin2@example.test');
insert into profile (id, role, provider_id, full_name)
values ('00000000-0000-0000-0000-0000000000d1', 'admin', :'prov2', 'Other Admin');

-- ============================================================ create booking
select test.become(:'admin');
insert into booking (provider_id, customer_id, address_id, service_id, price_paise, travel_fee_paise)
values (:'prov1', :'custA_id', :'addrA', :'svc_laptop', 35000, 0)
returning id as b1 \gset
select test.eq((select count(*) from booking_event where booking_id = :'b1')::int, 1, 'creation logs one event');
select test.fails(format('update booking set status = ''paid'' where id = %L', :'b1'),
                  'status can only change via transition functions', 'direct status edit is blocked');
select test.fails(format('insert into booking (provider_id, customer_id, service_id, price_paise, status) values (%L, %L, %L, 100, ''paid'')',
                         :'prov1', :'custA_id', :'svc_laptop'),
                  'must start as requested', 'cannot insert a booking already paid');

-- ============================================================ visibility
select test.become(:'custA');
select test.eq((select count(*) from booking)::int, 1, 'customer A sees own booking');
select test.become(:'custB');
select test.eq((select count(*) from booking)::int, 0, 'customer B cannot see customer A booking');
select test.become(:'tech1');
select test.eq((select count(*) from booking)::int, 0, 'technician sees nothing before assignment');
select test.become('00000000-0000-0000-0000-0000000000d1');
select test.eq((select count(*) from booking)::int, 0, 'other provider admin sees nothing');
select test.eq((select count(*) from customer)::int, 0, 'other provider admin sees no customers');

-- ============================================================ write isolation
select test.become(:'tech1');
select test.fails(format('insert into booking (provider_id, customer_id, service_id, price_paise) values (%L, %L, %L, 1)', :'prov1', :'custA_id', :'svc_laptop'),
                  'row-level security', 'technician cannot create bookings');
select test.fails(format('insert into service (provider_id, name_en, name_te, category, base_price_paise) values (%L, ''x'', ''x'', ''onsite'', 1)', :'prov1'),
                  'row-level security', 'technician cannot create services');
select test.fails(format('insert into technician (provider_id, full_name, phone) values (%L, ''x'', ''1'')', :'prov1'),
                  'row-level security', 'technician cannot create technicians');
select test.become(:'custA');
select test.fails(format('insert into booking (provider_id, customer_id, service_id, price_paise) values (%L, %L, %L, 1)', :'prov1', :'custA_id', :'svc_laptop'),
                  'row-level security', 'customer cannot create bookings directly');
select test.fails(format('insert into zone (provider_id, name, travel_fee_paise) values (%L, ''free'', 0)', :'prov1'),
                  'row-level security', 'customer cannot create zones');
select test.become('00000000-0000-0000-0000-0000000000d1');
select test.fails(format('insert into booking (provider_id, customer_id, service_id, price_paise) values (%L, %L, %L, 1)', :'prov1', :'custA_id', :'svc_laptop'),
                  'row-level security', 'other provider admin cannot write into this provider');

-- ============================================================ role rules
select test.become(:'tech1');
select test.fails(format('select transition_booking(%L, ''confirmed'')', :'b1'),
                  'not your booking', 'technician cannot touch an unassigned booking');
select test.become(:'admin');
select test.fails(format('select assign_booking(%L, %L)', :'b1', :'tech1_id'),
                  'not allowed for admin', 'cannot assign before confirming');
select transition_booking(:'b1', 'confirmed');
select test.fails(format('select assign_booking(%L, %L)', :'b1', :'tech3_id'),
                  'KYC verified', 'cannot assign a technician without KYC');
select test.fails(format('select transition_booking(%L, ''assigned'')', :'b1'),
                  'use assign_booking', 'assigned only via assign_booking');
select assign_booking(:'b1', :'tech1_id');
select test.eq((select technician_id from booking where id = :'b1'), :'tech1_id'::uuid, 'technician attached');

select test.become(:'tech2');
select test.eq((select count(*) from booking)::int, 0, 'other technician cannot see the job');
select test.fails(format('select transition_booking(%L, ''en_route'')', :'b1'),
                  'not your booking', 'other technician cannot move the job');
select test.become(:'tech1');
select test.eq((select count(*) from booking)::int, 1, 'assigned technician sees the job');
select test.eq((select count(*) from booking_otp)::int, 0, 'technician cannot read the start OTP');
select test.eq((select count(*) from customer)::int, 1, 'technician sees the customer on their job');
select test.become(:'custA');
select test.eq((select count(*) from booking_otp)::int, 1, 'customer can read their start OTP');
select code as otp from booking_otp where booking_id = :'b1' \gset

-- ============================================================ job flow
select test.become(:'tech1');
select transition_booking(:'b1', 'en_route');
select test.fails(format('select transition_booking(%L, ''in_progress'')', :'b1'),
                  'start OTP not verified', 'cannot start without OTP');
select test.eq(verify_start_otp(:'b1', case when :'otp' = '0000' then '1111' else '0000' end), false, 'wrong OTP rejected');
select test.eq(verify_start_otp(:'b1', :'otp'), true, 'correct OTP accepted');
select transition_booking(:'b1', 'in_progress');
insert into booking_item (booking_id, description, quantity, unit_price_paise)
values (:'b1', 'Laptop SSD 256GB', 1, 20000);
select transition_booking(:'b1', 'completed');
select test.fails(format('insert into booking_item (booking_id, description, unit_price_paise) values (%L, ''late add'', 100)', :'b1'),
                  'row-level security', 'cannot add items after completion');

-- ============================================================ payments
select test.fails(format('select record_payment(%L, ''upi_qr'', 30000, null)', :'b1'),
                  'payment_check', 'UPI payment needs a UTR reference');
select record_payment(:'b1', 'upi_qr', 30000, 'UTR1234567890');
select test.eq((select status::text from booking where id = :'b1'), 'completed', 'part payment leaves it completed');
select test.fails(format('select transition_booking(%L, ''paid'')', :'b1'),
                  'payment incomplete', 'cannot mark paid while short');
select record_payment(:'b1', 'cash', 25000);
select test.eq((select status::text from booking where id = :'b1'), 'paid', 'full payment moves to paid');
select test.eq((select due_paise from booking_total where booking_id = :'b1')::int, 55000, 'total due = price + parts');

select test.become(:'admin');
select test.eq((select array_agg(to_status::text order by id) from booking_event where booking_id = :'b1'),
               array['requested','confirmed','assigned','en_route','in_progress','completed','paid'],
               'event log records the full lifecycle in order');
select test.fails(format('select transition_booking(%L, ''cancelled'')', :'b1'),
                  'not allowed', 'paid bookings are terminal');

-- ============================================================ cancellation and unassign
insert into booking (provider_id, customer_id, address_id, service_id, price_paise, travel_fee_paise)
values (:'prov1', :'custB_id', :'addrB', :'svc_laptop', 35000, 15000)
returning id as b2 \gset
select test.become(:'custB');
select test.fails(format('select transition_booking(%L, ''confirmed'')', :'b2'),
                  'not allowed for customer', 'customer cannot confirm');
select transition_booking(:'b2', 'cancelled', 'changed my mind');
select test.eq((select status::text from booking where id = :'b2'), 'cancelled', 'customer can cancel own requested booking');
select test.become(:'custA');
select test.fails(format('select transition_booking(%L, ''cancelled'')', :'b2'),
                  'not your booking', 'customer A cannot cancel customer B booking');

select test.become(:'admin');
insert into booking (provider_id, customer_id, address_id, service_id, price_paise)
values (:'prov1', :'custA_id', :'addrA', :'svc_laptop', 35000)
returning id as b3 \gset
select transition_booking(:'b3', 'confirmed');
select assign_booking(:'b3', :'tech2_id');
select transition_booking(:'b3', 'confirmed', 'tech unavailable');
select test.eq((select technician_id from booking where id = :'b3'), null::uuid, 'unassign clears the technician');

reset role;
\o
\echo 'RLS AND TRANSITION TESTS PASSED'

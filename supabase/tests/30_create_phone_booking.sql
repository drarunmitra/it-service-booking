\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
\o /dev/null
\set admin  '00000000-0000-0000-0000-0000000000a1'
\set tech1  '00000000-0000-0000-0000-0000000000b1'
\set svc_laptop '60000000-0000-0000-0000-000000000001'
\set svc_remote '60000000-0000-0000-0000-000000000003'
\set zone_alair '40000000-0000-0000-0000-000000000002'

select test.become(:'admin');
select count(*) as n_customers_before from customer \gset

-- on-site, new customer: price from catalogue, travel from zone
select * from create_phone_booking('New Person', '9000000099', 'te', :'svc_laptop', :'zone_alair',
                                   'Test Village', 'Alair', 'Near the well', null, true) \gset new_
select test.eq(:new_price_paise::int, 35000, 'price comes from the service catalogue');
select test.eq(:new_travel_fee_paise::int, 15000, 'travel fee comes from the zone');
select test.eq((select status::text from booking where id = :'new_id'), 'requested', 'new booking is requested');
select test.eq((select consent_at is not null from customer where phone = '9000000099'), true, 'consent timestamp stored');
select test.eq((select count(*) from address where customer_id = :'new_customer_id')::int, 1, 'address created');

-- same phone again reuses the customer
select create_phone_booking('Someone Else', '9000000099', 'en', :'svc_laptop', :'zone_alair', 'Other Village', null, null, null, true);
select test.eq((select count(*) from customer where phone = '9000000099')::int, 1, 'same phone reuses the customer');
select test.eq((select full_name from customer where phone = '9000000099'), 'New Person', 'existing name is not overwritten');

-- remote support: no address, no travel fee
select * from create_phone_booking('Remote Person', '9000000098', 'en', :'svc_remote', null, null, null, null, null, true) \gset rem_
select test.eq(:rem_travel_fee_paise::int, 0, 'remote booking has no travel fee');
select test.eq((select address_id is null from booking where id = :'rem_id'), true, 'remote booking has no address');

-- validation
select test.fails(format('select create_phone_booking(''A'', ''9000000097'', ''te'', %L, %L, ''V'', null, null, null, false)', :'svc_laptop', :'zone_alair'),
                  'consent is required', 'consent is mandatory');
select test.fails(format('select create_phone_booking(''A'', ''12345'', ''te'', %L, %L, ''V'', null, null, null, true)', :'svc_laptop', :'zone_alair'),
                  'invalid phone', 'bad phone rejected');
select test.fails(format('select create_phone_booking(''A'', ''9000000097'', ''te'', %L, null, ''V'', null, null, null, true)', :'svc_laptop'),
                  'zone is required', 'on-site needs a zone');
select test.fails(format('select create_phone_booking(''A'', ''9000000097'', ''te'', %L, %L, '' '', null, null, null, true)', :'svc_laptop', :'zone_alair'),
                  'village is required', 'on-site needs a village');
select test.eq((select count(*) from customer where phone = '9000000097')::int, 0, 'failed validation leaves no customer behind');

select test.become(:'tech1');
select test.fails(format('select create_phone_booking(''A'', ''9000000097'', ''te'', %L, %L, ''V'', null, null, null, true)', :'svc_laptop', :'zone_alair'),
                  'admin only', 'technician cannot create bookings through the function');

reset role;
\o
\echo 'CREATE PHONE BOOKING TESTS PASSED'

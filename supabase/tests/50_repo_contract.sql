-- Guards against typos between src/data/supabase-repo.ts and the schema: every column the
-- repo selects must exist, and every RPC it calls must exist with the argument names it uses.
-- (PostgREST embedding itself cannot run here; the foreign keys it needs are asserted below.)
\set ON_ERROR_STOP on
\pset tuples_only on
\o /dev/null
select test.become('00000000-0000-0000-0000-0000000000a1');

select id, status, scheduled_for, created_at, price_paise, travel_fee_paise, technician_id from booking limit 1;
select full_name, phone from customer limit 1;
select village, mandal, landmark from address limit 1;
select name_en, name_te, category, base_price_paise, active from service limit 1;
select id, name, travel_fee_paise from zone limit 1;
select id, full_name, active, kyc_verified from technician limit 1;
select description, quantity, unit_price_paise from booking_item limit 1;
select from_status, to_status, note, actor_role, created_at from booking_event limit 1;
select booking_id, due_paise, paid_paise from booking_total limit 1;
select booking_id, completed_at from booking_funnel limit 1;
select id, booking_id, method, amount_paise, utr, created_at, reconciled_at, recorded_by from payment limit 1;
select technician_id, full_name, collected_paise, handed_over_paise from technician_cash_balance limit 1;
select cash_hold_limit_paise from provider limit 1;
select role, full_name from profile limit 1;

-- Foreign keys PostgREST needs for the embedded selects.
do $$
declare want text[] := array[
  'booking.customer_id>customer', 'booking.address_id>address', 'booking.service_id>service', 'booking.technician_id>technician',
  'address.zone_id>zone', 'payment.booking_id>booking', 'payment.recorded_by>profile', 'booking_item.booking_id>booking'];
declare w text; found int;
begin
  foreach w in array want loop
    select count(*) into found
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid join pg_class r on r.oid = c.confrelid
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and t.relname || '.' || a.attname || '>' || r.relname = w;
    if found = 0 then raise exception 'FAIL: missing foreign key %', w; end if;
  end loop;
  raise notice 'ok  - all embed foreign keys exist';
end $$;

-- RPCs and the argument names the repo passes (named-argument calls fail on any mismatch).
do $$
declare want text[] := array[
  'create_phone_booking:p_name,p_phone,p_language,p_service,p_zone,p_village,p_mandal,p_landmark,p_scheduled,p_consent',
  'transition_booking:p_booking,p_to,p_note', 'assign_booking:p_booking,p_technician',
  'reschedule_booking:p_booking,p_when', 'record_payment:p_booking,p_method,p_amount_paise,p_utr',
  'reconcile_payment:p_payment', 'record_cash_handover:p_technician,p_amount_paise'];
declare w text; fn text; args text[]; have text[];
begin
  foreach w in array want loop
    fn := split_part(w, ':', 1); args := string_to_array(split_part(w, ':', 2), ',');
    select proargnames into have from pg_proc where proname = fn and pronamespace = 'public'::regnamespace;
    if have is null then raise exception 'FAIL: function % missing', fn; end if;
    if not (have @> args) then raise exception 'FAIL: % arguments differ (have %, repo uses %)', fn, have, args; end if;
  end loop;
  raise notice 'ok  - all RPC names and argument names match the repo';
end $$;
reset role;
\o
\echo 'REPO CONTRACT TESTS PASSED'

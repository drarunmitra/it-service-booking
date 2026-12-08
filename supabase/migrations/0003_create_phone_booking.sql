-- 0003_create_phone_booking.sql
-- Atomic booking entry for the admin (phone / WhatsApp bookings).
-- Price and travel fee are computed here, never trusted from the client.
-- Consent (DPDP) must be affirmed by the caller and is timestamped on the customer.

create function create_phone_booking(
  p_name text, p_phone text, p_language text,
  p_service uuid, p_zone uuid,
  p_village text, p_mandal text, p_landmark text,
  p_scheduled timestamptz, p_consent boolean
) returns booking
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := app_provider();
  s service;
  z zone;
  c uuid;
  a uuid;
  b booking;
begin
  if app_role() is distinct from 'admin' then raise exception 'admin only'; end if;
  if p_consent is not true then raise exception 'customer consent is required'; end if;
  if p_phone !~ '^[6-9][0-9]{9}$' then raise exception 'invalid phone number'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'customer name is required'; end if;
  if p_language not in ('te', 'en') then raise exception 'invalid language'; end if;

  select * into s from service where id = p_service and provider_id = v_prov and active;
  if not found then raise exception 'service not found'; end if;

  insert into customer (provider_id, full_name, phone, language, consent_at)
  values (v_prov, trim(p_name), p_phone, p_language, now())
  on conflict (provider_id, phone) do update
    set consent_at = coalesce(customer.consent_at, now()),
        language   = excluded.language
  returning id into c;

  if s.category <> 'remote' then
    select * into z from zone where id = p_zone and provider_id = v_prov;
    if not found then raise exception 'zone is required for on-site services'; end if;
    if coalesce(trim(p_village), '') = '' then raise exception 'village is required for on-site services'; end if;
    insert into address (customer_id, zone_id, village, mandal, landmark)
    values (c, z.id, trim(p_village), nullif(trim(p_mandal), ''), nullif(trim(p_landmark), ''))
    returning id into a;
  end if;

  insert into booking (provider_id, customer_id, address_id, service_id,
                       price_paise, travel_fee_paise, scheduled_for)
  values (v_prov, c, a, s.id, s.base_price_paise, coalesce(z.travel_fee_paise, 0), p_scheduled)
  returning * into b;
  return b;
end $$;

revoke all on function create_phone_booking(text, text, text, uuid, uuid, text, text, text, timestamptz, boolean) from public;
grant execute on function create_phone_booking(text, text, text, uuid, uuid, text, text, text, timestamptz, boolean) to authenticated;

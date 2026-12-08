-- 0001_core_schema.sql
-- Core schema for a rural-first IT service booking platform.
-- Conventions: money is integer paise; every business row carries provider_id
-- (marketplace-ready); booking status changes ONLY through the functions below,
-- which also append to booking_event (the source of the funnel metrics).

create type user_role as enum ('admin', 'technician', 'customer');
create type booking_status as enum (
  'requested', 'confirmed', 'assigned', 'en_route',
  'in_progress', 'completed', 'paid', 'cancelled'
);
create type payment_method as enum ('upi_qr', 'cash', 'razorpay');

-- ---------------------------------------------------------------- tenancy
create table provider (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  upi_vpa    text,                       -- business UPI id shown as QR to customers
  created_at timestamptz not null default now()
);

create table profile (
  id                 uuid primary key references auth.users (id) on delete cascade,
  role               user_role not null,
  provider_id        uuid not null references provider (id),
  full_name          text,
  phone              text,
  preferred_language text not null default 'te' check (preferred_language in ('te', 'en'))
);

create table technician (
  id           uuid primary key default gen_random_uuid(),
  provider_id  uuid not null references provider (id),
  profile_id   uuid unique references profile (id),
  full_name    text not null,
  phone        text not null,
  active       boolean not null default true,
  kyc_verified boolean not null default false,
  created_at   timestamptz not null default now()
);

create table customer (
  id          uuid primary key default gen_random_uuid(),
  provider_id uuid not null references provider (id),
  profile_id  uuid unique references profile (id),   -- null until they log in
  full_name   text not null,
  phone       text not null,
  language    text not null default 'te' check (language in ('te', 'en')),
  consent_at  timestamptz,                            -- DPDP: when consent was recorded
  created_at  timestamptz not null default now(),
  unique (provider_id, phone)
);

-- ---------------------------------------------------------------- catalogue
create table zone (                                   -- travel-fee zone, e.g. a mandal
  id                uuid primary key default gen_random_uuid(),
  provider_id       uuid not null references provider (id),
  name              text not null,
  travel_fee_paise  integer not null check (travel_fee_paise >= 0),
  unique (provider_id, name)
);

create table address (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customer (id) on delete cascade,
  zone_id     uuid not null references zone (id),
  village     text not null,
  mandal      text,
  landmark    text,
  map_url     text                                    -- customer-shared maps pin
);

create table service (
  id               uuid primary key default gen_random_uuid(),
  provider_id      uuid not null references provider (id),
  name_en          text not null,
  name_te          text not null,
  category         text not null check (category in ('onsite', 'remote', 'install')),
  base_price_paise integer not null check (base_price_paise > 0),
  active           boolean not null default true
);

-- ---------------------------------------------------------------- bookings
create table booking (
  id               uuid primary key default gen_random_uuid(),
  provider_id      uuid not null references provider (id),
  customer_id      uuid not null references customer (id),
  address_id       uuid references address (id),      -- null for remote support
  service_id       uuid not null references service (id),
  technician_id    uuid references technician (id),
  status           booking_status not null default 'requested',
  scheduled_for    timestamptz,
  price_paise      integer not null check (price_paise >= 0),
  travel_fee_paise integer not null default 0 check (travel_fee_paise >= 0),
  otp_verified_at  timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index booking_tech_idx on booking (technician_id) where technician_id is not null;
create index booking_status_idx on booking (provider_id, status);

-- Start-of-job OTP lives apart so technicians can never read it by RLS.
create table booking_otp (
  booking_id uuid primary key references booking (id) on delete cascade,
  code       text not null
);

create table booking_item (                           -- spare parts / extras
  id               uuid primary key default gen_random_uuid(),
  booking_id       uuid not null references booking (id) on delete cascade,
  description      text not null,
  quantity         integer not null default 1 check (quantity > 0),
  unit_price_paise integer not null check (unit_price_paise >= 0)
);

create table booking_event (                          -- append-only audit trail
  id          bigint generated always as identity primary key,
  booking_id  uuid not null references booking (id) on delete cascade,
  from_status booking_status,
  to_status   booking_status not null,
  actor_id    uuid,
  actor_role  user_role,
  note        text,
  created_at  timestamptz not null default now()
);
create index booking_event_booking_idx on booking_event (booking_id, id);

create table payment (
  id            uuid primary key default gen_random_uuid(),
  booking_id    uuid not null references booking (id),
  method        payment_method not null,
  amount_paise  integer not null check (amount_paise > 0),
  utr           text,                                 -- UPI reference for manual reconciliation
  recorded_by   uuid,
  reconciled_at timestamptz,
  created_at    timestamptz not null default now(),
  check (method <> 'upi_qr' or (utr is not null and length(trim(utr)) >= 6))
);

create view booking_total with (security_invoker = true) as
select b.id as booking_id,
       b.price_paise + b.travel_fee_paise
         + coalesce((select sum(i.quantity * i.unit_price_paise) from booking_item i
                     where i.booking_id = b.id), 0) as due_paise,
       coalesce((select sum(p.amount_paise) from payment p
                 where p.booking_id = b.id), 0)     as paid_paise
from booking b;

-- ---------------------------------------------------------------- transition rules
-- Single source of truth for who may move a booking where. The TypeScript module
-- mirrors it, and a test fails if the two diverge (keep one row per line below).
create table booking_transition (
  from_status booking_status not null,
  to_status   booking_status not null,
  actor_role  user_role not null,
  primary key (from_status, to_status, actor_role)
);

insert into booking_transition (from_status, to_status, actor_role) values
('requested', 'confirmed', 'admin'),
('requested', 'cancelled', 'admin'),
('requested', 'cancelled', 'customer'),
('confirmed', 'assigned', 'admin'),
('confirmed', 'cancelled', 'admin'),
('confirmed', 'cancelled', 'customer'),
('assigned', 'confirmed', 'admin'),
('assigned', 'en_route', 'technician'),
('assigned', 'cancelled', 'admin'),
('assigned', 'cancelled', 'customer'),
('en_route', 'in_progress', 'technician'),
('en_route', 'cancelled', 'admin'),
('in_progress', 'completed', 'technician'),
('completed', 'paid', 'admin'),
('completed', 'paid', 'technician');

-- ---------------------------------------------------------------- identity helpers
create function app_role() returns user_role
language sql stable security definer set search_path = public as
$$ select role from profile where id = auth.uid() $$;

create function app_provider() returns uuid
language sql stable security definer set search_path = public as
$$ select provider_id from profile where id = auth.uid() $$;

create function app_technician_id() returns uuid
language sql stable security definer set search_path = public as
$$ select id from technician where profile_id = auth.uid() $$;

create function app_customer_id() returns uuid
language sql stable security definer set search_path = public as
$$ select id from customer where profile_id = auth.uid() $$;

-- ---------------------------------------------------------------- guards (triggers)
-- Direct status edits are blocked; only _move() sets this flag.
create function booking_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'requested' then
      raise exception 'new bookings must start as requested';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status
     and coalesce(current_setting('app.in_transition', true), '') <> 'on' then
    raise exception 'status can only change via transition functions';
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger booking_guard_trg before insert or update on booking
for each row execute function booking_guard();

create function booking_event_on_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into booking_event (booking_id, from_status, to_status, actor_id, actor_role, note)
  values (new.id, null, new.status, auth.uid(), app_role(), 'created');
  return new;
end $$;

create trigger booking_event_on_insert_trg after insert on booking
for each row execute function booking_event_on_insert();

-- ---------------------------------------------------------------- transition functions
-- Internal: performs a validated move and logs it. Not exposed to clients.
create function _move(p_booking uuid, p_to booking_status, p_note text default null)
returns booking
language plpgsql security definer set search_path = public as $$
declare
  v_role  user_role := app_role();
  v_tech  uuid := app_technician_id();
  v_cust  uuid := app_customer_id();
  b       booking;
  due     integer;
  paid    integer;
  v_prev  booking_status;
begin
  if v_role is null then raise exception 'not authenticated'; end if;

  select * into b from booking where id = p_booking for update;
  if not found or b.provider_id <> app_provider() then
    raise exception 'booking not found';
  end if;

  if v_role = 'technician' and b.technician_id is distinct from v_tech then
    raise exception 'not your booking';
  elsif v_role = 'customer' and b.customer_id is distinct from v_cust then
    raise exception 'not your booking';
  end if;

  if not exists (select 1 from booking_transition
                 where from_status = b.status and to_status = p_to and actor_role = v_role) then
    raise exception 'transition % -> % not allowed for %', b.status, p_to, v_role;
  end if;

  if p_to = 'in_progress' and b.otp_verified_at is null then
    raise exception 'start OTP not verified';
  end if;

  if p_to = 'paid' then
    select due_paise, paid_paise into due, paid from booking_total where booking_id = b.id;
    if paid < due then raise exception 'payment incomplete: % of % paise', paid, due; end if;
  end if;

  v_prev := b.status;
  perform set_config('app.in_transition', 'on', true);
  update booking
     set status = p_to,
         technician_id = case when p_to = 'confirmed' then null else technician_id end,
         otp_verified_at = case when p_to = 'confirmed' then null else otp_verified_at end
   where id = b.id
   returning * into b;
  perform set_config('app.in_transition', 'off', true);

  insert into booking_event (booking_id, from_status, to_status, actor_id, actor_role, note)
  values (b.id, v_prev, p_to, auth.uid(), v_role, p_note);

  return b;
end $$;

create function transition_booking(p_booking uuid, p_to booking_status, p_note text default null)
returns booking
language plpgsql security definer set search_path = public as $$
begin
  if p_to = 'assigned' then
    raise exception 'use assign_booking to assign a technician';
  end if;
  return _move(p_booking, p_to, p_note);
end $$;

create function assign_booking(p_booking uuid, p_technician uuid)
returns booking
language plpgsql security definer set search_path = public as $$
declare
  t technician;
  b booking;
begin
  if app_role() is distinct from 'admin' then raise exception 'admin only'; end if;
  select * into t from technician where id = p_technician and provider_id = app_provider();
  if not found or not t.active or not t.kyc_verified then
    raise exception 'technician not active and KYC verified';
  end if;

  -- _move validates confirmed -> assigned for admin; then we attach the technician.
  b := _move(p_booking, 'assigned', 'assigned to ' || t.full_name);
  perform set_config('app.in_transition', 'on', true);
  update booking set technician_id = t.id where id = b.id returning * into b;
  perform set_config('app.in_transition', 'off', true);

  insert into booking_otp (booking_id, code)
  values (b.id, lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int) % 10000)::text, 4, '0'))
  on conflict (booking_id) do update set code = excluded.code;
  return b;
end $$;

-- Technician types the code the customer reads out at the door.
create function verify_start_otp(p_booking uuid, p_code text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  b booking;
  ok boolean;
begin
  if app_role() is distinct from 'technician' then raise exception 'technician only'; end if;
  select * into b from booking where id = p_booking and technician_id = app_technician_id();
  if not found or b.status <> 'en_route' then raise exception 'booking not en route'; end if;
  select code = p_code into ok from booking_otp where booking_id = b.id;
  if coalesce(ok, false) then
    perform set_config('app.in_transition', 'on', true);
    update booking set otp_verified_at = now() where id = b.id;
    perform set_config('app.in_transition', 'off', true);
  end if;
  return coalesce(ok, false);
end $$;

-- Records a payment; moves the booking to 'paid' automatically when fully covered.
create function record_payment(p_booking uuid, p_method payment_method,
                               p_amount_paise integer, p_utr text default null)
returns payment
language plpgsql security definer set search_path = public as $$
declare
  v_role user_role := app_role();
  b      booking;
  pay    payment;
  due    integer;
  paid   integer;
begin
  if v_role not in ('admin', 'technician') then raise exception 'not allowed'; end if;
  select * into b from booking where id = p_booking and provider_id = app_provider() for update;
  if not found then raise exception 'booking not found'; end if;
  if v_role = 'technician' and b.technician_id is distinct from app_technician_id() then
    raise exception 'not your booking';
  end if;
  if b.status <> 'completed' then raise exception 'payments are taken after completion'; end if;

  insert into payment (booking_id, method, amount_paise, utr, recorded_by)
  values (b.id, p_method, p_amount_paise, p_utr, auth.uid())
  returning * into pay;

  select due_paise, paid_paise into due, paid from booking_total where booking_id = b.id;
  if paid >= due then perform _move(b.id, 'paid', 'payment complete'); end if;
  return pay;
end $$;

revoke all on function _move(uuid, booking_status, text) from public;
revoke all on function transition_booking(uuid, booking_status, text) from public;
revoke all on function assign_booking(uuid, uuid) from public;
revoke all on function verify_start_otp(uuid, text) from public;
revoke all on function record_payment(uuid, payment_method, integer, text) from public;
grant execute on function transition_booking(uuid, booking_status, text) to authenticated;
grant execute on function assign_booking(uuid, uuid) to authenticated;
grant execute on function verify_start_otp(uuid, text) to authenticated;
grant execute on function record_payment(uuid, payment_method, integer, text) to authenticated;

-- ---------------------------------------------------------------- row-level security
alter table provider           enable row level security;
alter table profile            enable row level security;
alter table technician         enable row level security;
alter table customer           enable row level security;
alter table zone               enable row level security;
alter table address            enable row level security;
alter table service            enable row level security;
alter table booking            enable row level security;
alter table booking_otp        enable row level security;
alter table booking_item       enable row level security;
alter table booking_event      enable row level security;
alter table payment            enable row level security;
alter table booking_transition enable row level security;

create policy provider_read on provider for select to authenticated using (id = app_provider());
create policy provider_admin on provider for update to authenticated
  using (id = app_provider() and app_role() = 'admin') with check (id = app_provider() and app_role() = 'admin');

create policy profile_self on profile for select to authenticated
  using (id = auth.uid() or (provider_id = app_provider() and app_role() = 'admin'));

create policy technician_admin on technician for all to authenticated
  using (provider_id = app_provider() and app_role() = 'admin')
  with check (provider_id = app_provider() and app_role() = 'admin');
create policy technician_self on technician for select to authenticated
  using (profile_id = auth.uid());

create policy customer_admin on customer for all to authenticated
  using (provider_id = app_provider() and app_role() = 'admin')
  with check (provider_id = app_provider() and app_role() = 'admin');
create policy customer_self on customer for select to authenticated
  using (profile_id = auth.uid());
create policy customer_for_tech on customer for select to authenticated
  using (exists (select 1 from booking b
                 where b.customer_id = customer.id and b.technician_id = app_technician_id()));

create policy zone_read on zone for select to authenticated using (provider_id = app_provider());
create policy zone_admin on zone for all to authenticated
  using (provider_id = app_provider() and app_role() = 'admin')
  with check (provider_id = app_provider() and app_role() = 'admin');

create policy service_read on service for select to authenticated using (provider_id = app_provider());
create policy service_admin on service for all to authenticated
  using (provider_id = app_provider() and app_role() = 'admin')
  with check (provider_id = app_provider() and app_role() = 'admin');

create policy address_admin on address for all to authenticated
  using (app_role() = 'admin' and exists (select 1 from customer c
         where c.id = address.customer_id and c.provider_id = app_provider()))
  with check (app_role() = 'admin' and exists (select 1 from customer c
         where c.id = address.customer_id and c.provider_id = app_provider()));
create policy address_customer on address for select to authenticated
  using (customer_id = app_customer_id());
create policy address_tech on address for select to authenticated
  using (exists (select 1 from booking b
                 where b.address_id = address.id and b.technician_id = app_technician_id()));

create policy booking_admin on booking for all to authenticated
  using (provider_id = app_provider() and app_role() = 'admin')
  with check (provider_id = app_provider() and app_role() = 'admin');
create policy booking_tech on booking for select to authenticated
  using (technician_id = app_technician_id());
create policy booking_customer on booking for select to authenticated
  using (customer_id = app_customer_id());

create policy otp_customer on booking_otp for select to authenticated
  using (exists (select 1 from booking b
                 where b.id = booking_otp.booking_id and b.customer_id = app_customer_id()));
create policy otp_admin on booking_otp for select to authenticated
  using (app_role() = 'admin' and exists (select 1 from booking b
         where b.id = booking_otp.booking_id and b.provider_id = app_provider()));

create policy item_admin on booking_item for all to authenticated
  using (app_role() = 'admin' and exists (select 1 from booking b
         where b.id = booking_item.booking_id and b.provider_id = app_provider()))
  with check (app_role() = 'admin' and exists (select 1 from booking b
         where b.id = booking_item.booking_id and b.provider_id = app_provider()));
create policy item_tech_read on booking_item for select to authenticated
  using (exists (select 1 from booking b
         where b.id = booking_item.booking_id and b.technician_id = app_technician_id()));
create policy item_tech_add on booking_item for insert to authenticated
  with check (exists (select 1 from booking b
         where b.id = booking_item.booking_id and b.technician_id = app_technician_id()
           and b.status = 'in_progress'));
create policy item_customer on booking_item for select to authenticated
  using (exists (select 1 from booking b
         where b.id = booking_item.booking_id and b.customer_id = app_customer_id()));

create policy event_read on booking_event for select to authenticated
  using (exists (select 1 from booking b where b.id = booking_event.booking_id));
create policy payment_read on payment for select to authenticated
  using (exists (select 1 from booking b where b.id = payment.booking_id));
create policy transition_read on booking_transition for select to authenticated using (true);

-- ---------------------------------------------------------------- grants
revoke all on all tables in schema public from anon, authenticated;
grant select on provider, profile, technician, customer, zone, address, service,
                booking, booking_otp, booking_item, booking_event, payment,
                booking_transition, booking_total to authenticated;
grant insert, update, delete on technician, customer, zone, address, service,
                booking, booking_item to authenticated;
grant update on provider to authenticated;

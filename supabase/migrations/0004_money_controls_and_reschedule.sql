-- 0004_money_controls_and_reschedule.sql
-- Slice 3: controls for the two money risks in the systems review, and rescheduling.
--  * a UPI reference (UTR) can be recorded once only (blocks reuse of one real payment)
--  * a payment cannot exceed the balance due
--  * who recorded a payment is a real foreign key (so the UI can show a name)
--  * each provider has an agreed cap on cash a technician may hold
--  * admins can reschedule open bookings, with the change logged

alter table provider add column cash_hold_limit_paise integer not null default 500000
  check (cash_hold_limit_paise > 0);

alter table payment add constraint payment_recorded_by_fk
  foreign key (recorded_by) references profile (id);

create unique index payment_utr_unique on payment (lower(btrim(utr))) where method = 'upi_qr';

create or replace function record_payment(p_booking uuid, p_method payment_method,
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

  select due_paise, paid_paise into due, paid from booking_total where booking_id = b.id;
  if p_amount_paise > due - paid then
    raise exception 'amount exceeds balance due (% paise)', due - paid;
  end if;
  if p_method = 'upi_qr' and exists (
       select 1 from payment where method = 'upi_qr' and lower(btrim(utr)) = lower(btrim(p_utr))) then
    raise exception 'this UTR was already recorded';
  end if;

  insert into payment (booking_id, method, amount_paise, utr, recorded_by)
  values (b.id, p_method, p_amount_paise, btrim(p_utr), auth.uid())
  returning * into pay;

  select due_paise, paid_paise into due, paid from booking_total where booking_id = b.id;
  if paid >= due then perform _move(b.id, 'paid', 'payment complete'); end if;
  return pay;
end $$;

create function reschedule_booking(p_booking uuid, p_when timestamptz)
returns booking
language plpgsql security definer set search_path = public as $$
declare b booking;
begin
  if app_role() is distinct from 'admin' then raise exception 'admin only'; end if;
  select * into b from booking where id = p_booking and provider_id = app_provider() for update;
  if not found then raise exception 'booking not found'; end if;
  if b.status not in ('requested', 'confirmed', 'assigned') then
    raise exception 'cannot reschedule a % booking', b.status;
  end if;
  update booking set scheduled_for = p_when where id = b.id returning * into b;
  insert into booking_event (booking_id, from_status, to_status, actor_id, actor_role, note)
  values (b.id, b.status, b.status, auth.uid(), 'admin',
          'rescheduled to ' || to_char(p_when at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI'));
  return b;
end $$;

revoke all on function reschedule_booking(uuid, timestamptz) from public;
grant execute on function reschedule_booking(uuid, timestamptz) to authenticated;

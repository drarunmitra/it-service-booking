-- 0002_ops_ledger.sql
-- Closes gaps found in the systems review (docs/adr/001-architecture.md):
--  * cash sits in technicians' pockets between visits -> a ledger and balance
--  * "bookings done, payments collected" needs measuring -> a funnel view
--  * manual UTR entry can be wrong or false -> an explicit reconcile step

create table cash_handover (
  id            uuid primary key default gen_random_uuid(),
  provider_id   uuid not null references provider (id),
  technician_id uuid not null references technician (id),
  amount_paise  integer not null check (amount_paise > 0),
  received_by   uuid not null,
  created_at    timestamptz not null default now()
);
alter table cash_handover enable row level security;
create policy handover_admin on cash_handover for select to authenticated
  using (provider_id = app_provider() and app_role() = 'admin');
create policy handover_tech on cash_handover for select to authenticated
  using (technician_id = app_technician_id());
grant select on cash_handover to authenticated;

create view technician_cash_balance with (security_invoker = true) as
select t.id as technician_id, t.provider_id, t.full_name,
       coalesce((select sum(p.amount_paise) from payment p
                 where p.method = 'cash' and p.recorded_by = t.profile_id), 0) as collected_paise,
       coalesce((select sum(h.amount_paise) from cash_handover h
                 where h.technician_id = t.id), 0)                              as handed_over_paise
from technician t;
grant select on technician_cash_balance to authenticated;

create function record_cash_handover(p_technician uuid, p_amount_paise integer)
returns cash_handover
language plpgsql security definer set search_path = public as $$
declare
  v_collected bigint;
  v_handed    bigint;
  h cash_handover;
begin
  if app_role() is distinct from 'admin' then raise exception 'admin only'; end if;
  if not exists (select 1 from technician where id = p_technician and provider_id = app_provider()) then
    raise exception 'technician not found';
  end if;
  select coalesce(sum(p.amount_paise), 0) into v_collected
    from payment p join technician t on t.profile_id = p.recorded_by
   where t.id = p_technician and p.method = 'cash';
  select coalesce(sum(amount_paise), 0) into v_handed from cash_handover where technician_id = p_technician;
  if p_amount_paise > v_collected - v_handed then
    raise exception 'handover exceeds cash held (% paise)', v_collected - v_handed;
  end if;
  insert into cash_handover (provider_id, technician_id, amount_paise, received_by)
  values (app_provider(), p_technician, p_amount_paise, auth.uid()) returning * into h;
  return h;
end $$;

create function reconcile_payment(p_payment uuid) returns payment
language plpgsql security definer set search_path = public as $$
declare pay payment;
begin
  if app_role() is distinct from 'admin' then raise exception 'admin only'; end if;
  update payment p set reconciled_at = coalesce(p.reconciled_at, now())
   from booking b
   where p.id = p_payment and b.id = p.booking_id and b.provider_id = app_provider()
   returning p.* into pay;
  if not found then raise exception 'payment not found'; end if;
  return pay;
end $$;

revoke all on function record_cash_handover(uuid, integer) from public;
revoke all on function reconcile_payment(uuid) from public;
grant execute on function record_cash_handover(uuid, integer) to authenticated;
grant execute on function reconcile_payment(uuid) to authenticated;

-- First time each stage was reached, straight from the append-only event log.
create view booking_funnel with (security_invoker = true) as
select b.id as booking_id, b.provider_id, b.status,
       b.created_at as requested_at,
       min(e.created_at) filter (where e.to_status = 'confirmed') as confirmed_at,
       min(e.created_at) filter (where e.to_status = 'assigned')  as assigned_at,
       min(e.created_at) filter (where e.to_status = 'completed') as completed_at,
       min(e.created_at) filter (where e.to_status = 'paid')      as paid_at
from booking b left join booking_event e on e.booking_id = b.id
group by b.id;
grant select on booking_funnel to authenticated;

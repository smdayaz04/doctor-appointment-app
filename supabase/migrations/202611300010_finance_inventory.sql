begin;

create table public.clinic_invoices (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.clinic_patients(id),
  items jsonb not null,
  subtotal bigint not null check (subtotal > 0),
  discount bigint not null default 0 check (discount >= 0 and discount <= subtotal),
  discount_reason text check (length(discount_reason) <= 300),
  shared boolean not null default false,
  created_at timestamptz not null default now(),
  check (discount = 0 or nullif(trim(discount_reason),'') is not null)
);
create index clinic_invoice_patient on public.clinic_invoices(patient_id,created_at desc);
create table public.clinic_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.clinic_invoices(id),
  amount bigint not null check (amount > 0),
  method text not null check (method in ('Cash','UPI','Bank transfer','Card')),
  created_at timestamptz not null default now()
);
create index clinic_payment_invoice on public.clinic_payments(invoice_id);
create table public.clinic_expenses (
  id uuid primary key default gen_random_uuid(),
  description text not null check (length(trim(description)) between 1 and 200),
  amount bigint not null check (amount between 1 and 100000000),
  spent_on date not null
);

alter table public.clinic_invoices enable row level security;
alter table public.clinic_payments enable row level security;
alter table public.clinic_expenses enable row level security;
revoke all on public.clinic_invoices,public.clinic_payments,public.clinic_expenses from public,anon,authenticated;
grant select on public.clinic_invoices,public.clinic_payments,public.clinic_expenses to authenticated;
grant insert on public.clinic_expenses to authenticated;
grant update (shared) on public.clinic_invoices to authenticated;
create policy clinic_invoice_read on public.clinic_invoices for select to authenticated using (
  (select public.is_clinic_admin()) or (shared and exists (
    select 1 from public.clinic_patients p where p.id = patient_id and p.account_id = (select auth.uid()))));
create policy clinic_invoice_share on public.clinic_invoices for update to authenticated
  using ((select public.is_clinic_admin())) with check ((select public.is_clinic_admin()));
create policy clinic_payment_read on public.clinic_payments for select to authenticated
  using (exists (select 1 from public.clinic_invoices i where i.id = invoice_id));
create policy clinic_expenses_doctor on public.clinic_expenses for all to authenticated
  using ((select public.is_clinic_admin())) with check ((select public.is_clinic_admin()));

create function public.issue_clinic_invoice(p_patient uuid,p_items jsonb,p_discount bigint,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare item jsonb; total bigint := 0; result uuid;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Enter invoice items'; end if;
  if jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Enter between 1 and 30 items'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if coalesce(length(trim(item->>'label')),0) not between 1 and 150
      or coalesce(item->>'amount','') !~ '^[0-9]{1,9}$'
      or (item->>'amount')::bigint not between 1 and 100000000
      or pg_column_size(item) > 1000 then raise exception 'Invalid invoice item'; end if;
    total := total + (item->>'amount')::bigint;
  end loop;
  insert into public.clinic_invoices(patient_id,items,subtotal,discount,discount_reason)
    values (p_patient,p_items,total,p_discount,nullif(trim(p_reason),'')) returning id into result;
  return result;
end;
$$;

create function public.record_clinic_payment(p_invoice uuid,p_amount bigint,p_method text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare due bigint; result uuid;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  select subtotal - discount into strict due from public.clinic_invoices where id = p_invoice for update;
  select due - coalesce(sum(amount),0) into due from public.clinic_payments where invoice_id = p_invoice;
  if p_amount is null or p_amount not between 1 and due then raise exception 'Payment exceeds the balance or is invalid'; end if;
  insert into public.clinic_payments(invoice_id,amount,method) values (p_invoice,p_amount,p_method) returning id into result;
  return result;
end;
$$;
revoke all on function public.issue_clinic_invoice(uuid,jsonb,bigint,text), public.record_clinic_payment(uuid,bigint,text)
from public,anon,authenticated;
grant execute on function public.issue_clinic_invoice(uuid,jsonb,bigint,text), public.record_clinic_payment(uuid,bigint,text)
to authenticated;

create function public.guard_clinic_invoice_share() returns trigger
language plpgsql security definer set search_path = '' as $$
declare portal_account uuid;
begin
  select account_id into portal_account from public.clinic_patients where id = new.patient_id for share;
  if new.shared and portal_account is null then raise exception 'Verify and link a patient portal account first'; end if;
  return new;
end;
$$;
revoke all on function public.guard_clinic_invoice_share() from public,anon,authenticated;
create trigger clinic_invoice_guard before update of shared on public.clinic_invoices
for each row when (new.shared) execute function public.guard_clinic_invoice_share();

create or replace function public.reset_clinic_record_sharing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is distinct from old.account_id then
    update public.clinic_records set shared = false where patient_id = new.id and shared;
    update public.clinic_invoices set shared = false where patient_id = new.id and shared;
  end if;
  return null;
end;
$$;

create trigger clinic_invoice_audit after insert or update on public.clinic_invoices
for each row execute function public.audit_clinic_change();
create trigger clinic_payment_audit after insert on public.clinic_payments
for each row execute function public.audit_clinic_change();
create trigger clinic_expense_audit after insert on public.clinic_expenses
for each row execute function public.audit_clinic_change();

create table public.clinic_inventory (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 150),
  category text check (length(category) <= 100),
  quantity integer not null default 0 check (quantity >= 0),
  minimum integer not null default 0 check (minimum >= 0),
  purchased_on date,
  expires_on date,
  supplier text check (length(supplier) <= 200)
);
create table public.clinic_stock_log (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.clinic_inventory(id),
  adjustment integer not null check (adjustment <> 0),
  reason text not null check (length(trim(reason)) between 1 and 200),
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index clinic_stock_item on public.clinic_stock_log(item_id,created_at desc);
alter table public.clinic_inventory enable row level security;
alter table public.clinic_stock_log enable row level security;
revoke all on public.clinic_inventory,public.clinic_stock_log from public,anon,authenticated;
grant select on public.clinic_inventory,public.clinic_stock_log to authenticated;
grant insert (name,category,minimum,purchased_on,expires_on,supplier),
 update (name,category,minimum,purchased_on,expires_on,supplier) on public.clinic_inventory to authenticated;
create policy clinic_inventory_doctor on public.clinic_inventory for all to authenticated
  using ((select public.is_clinic_admin())) with check ((select public.is_clinic_admin()));
create policy clinic_stock_doctor on public.clinic_stock_log for select to authenticated using ((select public.is_clinic_admin()));

create function public.adjust_clinic_stock(p_item uuid,p_adjustment integer,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  update public.clinic_inventory set quantity = quantity + p_adjustment
    where id = p_item and quantity + p_adjustment >= 0;
  if not found then raise exception 'Invalid item or insufficient stock'; end if;
  insert into public.clinic_stock_log(item_id,adjustment,reason,actor_id)
    values (p_item,p_adjustment,trim(p_reason),auth.uid());
end;
$$;
revoke all on function public.adjust_clinic_stock(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.adjust_clinic_stock(uuid,integer,text) to authenticated;
create trigger clinic_supply_audit after insert or update on public.clinic_inventory
for each row execute function public.audit_clinic_change();

create function public.clinic_period_report(p_start date,p_end date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  from_time timestamptz := p_start::timestamp at time zone 'Asia/Kolkata';
  until_time timestamptz := (p_end + 1)::timestamp at time zone 'Asia/Kolkata';
  today date := (now() at time zone 'Asia/Kolkata')::date;
  result jsonb;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  if p_start is null or p_end is null or p_end - p_start not between 0 and 365 then raise exception 'Invalid report range'; end if;
  with visits as (
    select * from public.clinic_appointments where starts_at >= from_time and starts_at < until_time
  ), attendance as (
    select count(*) as total,
      count(*) filter (where visit_status = 'completed') as completed,
      count(*) filter (where visit_status = 'cancelled') as cancelled,
      count(*) filter (where visit_status = 'no-show') as no_show
    from visits
  ), booking_accounts as (
    select patient_id, exists (select 1 from public.clinic_appointments previous
      where previous.patient_id = v.patient_id and previous.starts_at < from_time and previous.cancelled_at is null) as is_returning
    from visits v where patient_id is not null and cancelled_at is null group by patient_id
  ), balances as (
    select i.subtotal - i.discount - coalesce(sum(p.amount),0) as due from public.clinic_invoices i
    left join public.clinic_payments p on p.invoice_id = i.id group by i.id
  )
  select jsonb_build_object(
    'appointments',total,
    'attendance', coalesce(round(100.0 * completed / nullif(completed + no_show,0),1),0),
    'cancellation', coalesce(round(100.0 * cancelled / nullif(total,0),1),0),
    'no_show', coalesce(round(100.0 * no_show / nullif(total,0),1),0),
    'new_accounts',(select count(*) from public.clinic_profiles p join auth.users u on u.id = p.user_id
      where p.age is not null and u.created_at >= from_time and u.created_at < until_time),
    'new_patients',(select count(*) from booking_accounts where not is_returning),
    'returning',(select count(*) from booking_accounts where is_returning),
    'revenue',(select coalesce(sum(amount),0) from public.clinic_payments where created_at >= from_time and created_at < until_time),
    'expenses',(select coalesce(sum(amount),0) from public.clinic_expenses where spent_on between p_start and p_end),
    'outstanding',(select coalesce(sum(due),0) from balances),
    'unpaid',(select count(*) from balances where due > 0),
    'followups',coalesce((select jsonb_agg(x) from (
      select r.id,p.name as patient,r.title from public.clinic_records r join public.clinic_patients p on p.id = r.patient_id
      where r.finalized and r.follow_up = today and r.kind in ('consultation','treatment','session')
      order by p.name,r.id limit 100) x),'[]'::jsonb),
    'treatments',coalesce((select jsonb_agg(x) from (
      select title,count(*) from public.clinic_records where kind = 'treatment' and finalized and event_date between p_start and p_end
      group by title order by count(*) desc,title limit 10) x),'[]'::jsonb),
    'feedback',coalesce((select jsonb_agg(x) from (
      select id,rating,comments from public.clinic_feedback order by created_at desc limit 10) x),'[]'::jsonb)
  ) into result from attendance;
  return result;
end;
$$;
revoke all on function public.clinic_period_report(date,date) from public,anon,authenticated;
grant execute on function public.clinic_period_report(date,date) to authenticated;
commit;

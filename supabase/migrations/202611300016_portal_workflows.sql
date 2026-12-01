begin;

create function public.clinic_doctor_account_status() returns text
language sql stable security definer set search_path = '' as $$
  select case when is_primary then 'primary' else 'doctor' end
  from public.clinic_admins where user_id = auth.uid();
$$;

create function public.activate_clinic_doctor(p_email text,p_primary boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare target uuid; existing_count integer; actor uuid := auth.uid();
begin
  lock table public.clinic_admins in share row exclusive mode;
  if not exists (select 1 from public.clinic_admins where user_id = actor and is_primary) then
    raise exception 'Primary doctor access is required';
  end if;
  if p_primary is null or nullif(trim(p_email),'') is null then raise exception 'Enter a verified email'; end if;
  select u.id into strict target from auth.users u
  where lower(u.email) = lower(trim(p_email)) and u.email_confirmed_at is not null
    and exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'google');
  select count(*) into existing_count from public.clinic_admins;
  if target = actor then raise exception 'Your account is already the primary doctor'; end if;
  if existing_count >= 2 and not exists (select 1 from public.clinic_admins where user_id = target) then
    raise exception 'Both doctor account slots are already assigned';
  end if;
  if p_primary then update public.clinic_admins set is_primary = false where is_primary; end if;
  insert into public.clinic_admins(user_id,is_primary) values(target,p_primary)
  on conflict (user_id) do update set is_primary = excluded.is_primary;
  insert into public.clinic_audit(actor_id,action,entity,record_id)
  values(actor,case when p_primary then 'designate primary doctor' else 'grant doctor access' end,'clinic_admins',target::text);
exception when no_data_found then
  raise exception 'This account must sign in with Google and verify its email first';
when too_many_rows then
  raise exception 'More than one account matches this email';
end;
$$;

create function public.clinic_patient_overview() returns jsonb
language sql stable security definer set search_path = '' as $$
  with own_charts as (
    select id from public.clinic_patients where account_id = auth.uid()
  ), bills as (
    select i.id,i.subtotal-i.discount-coalesce(sum(p.amount),0) as balance
    from public.clinic_invoices i join own_charts c on c.id = i.patient_id
    left join public.clinic_payments p on p.invoice_id = i.id
    where i.shared group by i.id
  )
  select jsonb_build_object(
    'prescriptions',(select count(*) from public.clinic_records r join own_charts c on c.id = r.patient_id
      where r.finalized and r.shared and r.kind = 'prescription'),
    'treatment_updates',(select count(*) from public.clinic_records r join own_charts c on c.id = r.patient_id
      where r.finalized and r.shared and r.kind in ('session','treatment')),
    'outstanding_bills',(select count(*) from bills where balance > 0),
    'outstanding',(select coalesce(sum(balance),0) from bills)
  );
$$;

create function public.clinic_collection_trend(p_start date,p_end date)
returns table(day date,appointments bigint,collections numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 365 then
    raise exception 'Choose a period of up to 366 days';
  end if;
  return query
  with visits as (
    select (a.starts_at at time zone 'Asia/Kolkata')::date as local_day,count(*) as total
    from public.clinic_appointments a
    where a.starts_at >= (p_start::timestamp at time zone 'Asia/Kolkata')
      and a.starts_at < ((p_end + 1)::timestamp at time zone 'Asia/Kolkata')
    group by 1
  ), payments as (
    select (p.created_at at time zone 'Asia/Kolkata')::date as local_day,sum(p.amount) as total
    from public.clinic_payments p
    where p.created_at >= (p_start::timestamp at time zone 'Asia/Kolkata')
      and p.created_at < ((p_end + 1)::timestamp at time zone 'Asia/Kolkata')
    group by 1
  )
  select p_start + d.offset_days,coalesce(v.total,0),coalesce(p.total,0)
  from generate_series(0,p_end-p_start) d(offset_days)
  left join visits v on v.local_day = p_start + d.offset_days
  left join payments p on p.local_day = p_start + d.offset_days
  order by 1;
end;
$$;

revoke all on function public.clinic_doctor_account_status(), public.activate_clinic_doctor(text,boolean),
  public.clinic_patient_overview(), public.clinic_collection_trend(date,date) from public,anon,authenticated;
grant execute on function public.clinic_doctor_account_status(), public.activate_clinic_doctor(text,boolean),
  public.clinic_patient_overview(), public.clinic_collection_trend(date,date) to authenticated;

alter table public.clinic_inventory add column unit text not null default 'items'
  check (length(trim(unit)) between 1 and 30);
grant insert(unit), update(unit) on public.clinic_inventory to authenticated;

alter table public.clinic_notices add column invoice_id uuid references public.clinic_invoices(id) on delete cascade;
alter table public.clinic_notices drop constraint clinic_notice_source;
alter table public.clinic_notices add constraint clinic_notice_source check (num_nonnulls(appointment_id,record_id,invoice_id) = 1);
alter table public.clinic_notices drop constraint clinic_notices_kind_check;
alter table public.clinic_notices add constraint clinic_notices_kind_check check (
  kind in ('booked','rescheduled','cancelled','reminder','confirmed','rejected','change requested','change declined',
    'prescription available','follow-up reminder','payment recorded')
);

create function public.notify_clinic_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.clinic_notices(recipient_id,invoice_id,for_doctor,kind,starts_at)
  select c.account_id,i.id,false,'payment recorded',new.created_at
  from public.clinic_invoices i join public.clinic_patients c on c.id = i.patient_id
  where i.id = new.invoice_id and i.shared and c.account_id is not null;
  return null;
end;
$$;
revoke all on function public.notify_clinic_payment() from public,anon,authenticated;
create trigger clinic_payment_notice after insert on public.clinic_payments
for each row execute function public.notify_clinic_payment();

alter table public.clinic_records
  add column finalized_by uuid references auth.users(id) on delete set null,
  add column finalized_at timestamptz;

create function public.attribute_clinic_finalization() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.finalized and (tg_op = 'INSERT' or not old.finalized) then
    new.finalized_by := auth.uid();
    new.finalized_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.attribute_clinic_finalization() from public,anon,authenticated;
create trigger clinic_record_finalize before insert or update of finalized on public.clinic_records
for each row execute function public.attribute_clinic_finalization();

create function public.clinic_treatment_progress(p_plan uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('completed', count(s.id),
    'planned', case when plan.details->>'sessions' ~ '^[0-9]{1,3}$' then (plan.details->>'sessions')::integer end)
  from public.clinic_records plan
  join public.clinic_patients p on p.id = plan.patient_id
  left join public.clinic_records s on s.parent_id = plan.id and s.kind = 'session' and s.finalized
    and s.details->>'stage' = 'Completed' and s.title <> 'Treatment progress update'
    and (public.is_clinic_admin() or s.shared)
  where plan.id = p_plan and plan.kind = 'treatment'
    and (public.is_clinic_admin() or (plan.finalized and plan.shared and p.account_id = auth.uid()))
  group by plan.id;
$$;
revoke all on function public.clinic_treatment_progress(uuid) from public,anon,authenticated;
grant execute on function public.clinic_treatment_progress(uuid) to authenticated;

create function public.read_clinic_records(p_patient uuid,p_offset integer,p_kind text)
returns setof public.clinic_records language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_clinic_admin() and not exists (
    select 1 from public.clinic_patients p where p.id = p_patient and p.account_id = auth.uid()
  ) then raise exception 'Patient record unavailable'; end if;
  insert into public.clinic_audit(actor_id,action,entity,record_id)
    values(auth.uid(),'read','clinic_records',p_patient::text);
  return query
    select r.* from public.clinic_records r join public.clinic_patients p on p.id = r.patient_id
    where r.patient_id = p_patient and (p_kind is null or r.kind = p_kind)
      and (public.is_clinic_admin() or
        (p.account_id = auth.uid() and r.finalized and r.shared and (r.kind <> 'amendment' or
          exists (select 1 from public.clinic_records original where original.id = r.parent_id and original.shared))))
    order by r.event_date desc,r.created_at desc,r.id limit 50 offset greatest(p_offset,0);
end;
$$;
revoke all on function public.read_clinic_records(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.read_clinic_records(uuid,integer,text) to authenticated;

create or replace function public.read_clinic_records(p_patient uuid,p_offset integer default 0)
returns setof public.clinic_records language sql security definer set search_path = '' as $$
  select * from public.read_clinic_records(p_patient,p_offset,null);
$$;

commit;

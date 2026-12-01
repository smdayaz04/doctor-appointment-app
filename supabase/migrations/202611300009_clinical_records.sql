begin;

create table public.clinic_audit (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  record_id text not null,
  occurred_at timestamptz not null default now()
);
alter table public.clinic_audit enable row level security;
revoke all on public.clinic_audit from anon, authenticated;
grant select on public.clinic_audit to authenticated;
create policy clinic_audit_doctor on public.clinic_audit for select to authenticated
  using ((select public.is_clinic_admin()));

create function public.audit_clinic_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare row_data jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.clinic_audit(actor_id,action,entity,record_id)
  values (auth.uid(), lower(tg_op), tg_table_name,
    coalesce(row_data->>'id', row_data->>'user_id', row_data->>'day', row_data->>'weekday'));
  return null;
end;
$$;
revoke all on function public.audit_clinic_change() from public, anon, authenticated;
create trigger clinic_appointment_audit after insert or update on public.clinic_appointments
for each row execute function public.audit_clinic_change();
create trigger clinic_hours_audit after insert or update or delete on public.clinic_hours
for each row execute function public.audit_clinic_change();
create trigger clinic_closures_audit after insert or update or delete on public.clinic_closures
for each row execute function public.audit_clinic_change();

-- A chart identifies a person receiving care, separate from the account that booked.
create table public.clinic_patients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  account_id uuid references auth.users(id) on delete set null,
  authorization_note text check (length(trim(authorization_note)) between 1 and 500),
  birth_date date,
  phone text check (length(phone) <= 30),
  created_at timestamptz not null default now(),
  check ((account_id is null) = (authorization_note is null))
);
create index clinic_patients_account on public.clinic_patients(account_id);
alter table public.clinic_patients enable row level security;
revoke all on public.clinic_patients from anon, authenticated;
grant select (id,name,account_id,birth_date,phone,created_at), insert on public.clinic_patients to authenticated;
grant update (name,account_id,authorization_note,birth_date,phone) on public.clinic_patients to authenticated;
create policy clinic_patient_read on public.clinic_patients for select to authenticated
  using (account_id = (select auth.uid()) or (select public.is_clinic_admin()));
create policy clinic_patient_create on public.clinic_patients for insert to authenticated
  with check ((select public.is_clinic_admin()));
create policy clinic_patient_update on public.clinic_patients for update to authenticated
  using ((select public.is_clinic_admin())) with check ((select public.is_clinic_admin()));
create trigger clinic_patient_audit after insert or update on public.clinic_patients
for each row execute function public.audit_clinic_change();

create table public.clinic_account_details (
  user_id uuid primary key default auth.uid() references public.clinic_profiles(user_id) on delete cascade,
  birth_date date,
  phone text check (length(phone) <= 30),
  gender text check (length(gender) <= 60),
  address text check (length(address) <= 500),
  emergency_contact text check (length(emergency_contact) <= 150),
  allergies text check (length(allergies) <= 2500),
  conditions text check (length(conditions) <= 2500),
  medications text check (length(medications) <= 2500)
);
alter table public.clinic_account_details enable row level security;
revoke all on public.clinic_account_details from public, anon, authenticated;
grant select, insert, update on public.clinic_account_details to authenticated;
create policy clinic_account_read on public.clinic_account_details for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_clinic_admin()));
create policy clinic_account_insert on public.clinic_account_details for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy clinic_account_update on public.clinic_account_details for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create trigger clinic_account_audit after insert or update on public.clinic_account_details
for each row execute function public.audit_clinic_change();

create table public.clinic_records (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.clinic_patients(id),
  kind text not null check (kind in ('consultation','amendment','tooth','treatment','session','prescription','history','report')),
  title text not null check (length(trim(title)) between 1 and 150),
  details jsonb not null check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 24000),
  parent_id uuid references public.clinic_records(id),
  event_date date not null,
  follow_up date,
  finalized boolean not null default false,
  shared boolean not null default false check (not shared or finalized),
  author_id uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind in ('amendment','session')) = (parent_id is not null))
);
create index clinic_records_patient on public.clinic_records(patient_id, event_date desc);
alter table public.clinic_records enable row level security;
revoke all on public.clinic_records from public, anon, authenticated;
-- Reads go through the audited RPC below.
grant insert (patient_id,kind,title,details,parent_id,event_date,follow_up,finalized,shared),
  update (title,details,event_date,follow_up,finalized,shared) on public.clinic_records to authenticated;
grant select (id) on public.clinic_records to authenticated;
create policy clinic_record_doctor on public.clinic_records for all to authenticated
  using ((select public.is_clinic_admin())) with check ((select public.is_clinic_admin()));

create function public.guard_clinic_record() returns trigger
language plpgsql security definer set search_path = '' as $$
declare parent public.clinic_records;
begin
  if tg_op = 'UPDATE' and old.finalized and (
    new.title is distinct from old.title or new.details is distinct from old.details or
    new.event_date is distinct from old.event_date or new.follow_up is distinct from old.follow_up or not new.finalized
  ) then raise exception 'Finalized records are locked. Add an amendment.'; end if;
  if new.shared then
    perform 1 from public.clinic_patients p where p.id = new.patient_id and p.account_id is not null for share;
    if not found then raise exception 'Verify and link a patient portal account first'; end if;
  end if;
  if new.parent_id is not null then
    select * into strict parent from public.clinic_records where id = new.parent_id;
    if parent.patient_id <> new.patient_id or (new.kind = 'amendment' and not parent.finalized)
      or (new.kind = 'session' and parent.kind <> 'treatment')
      or (new.kind = 'amendment' and new.shared and not parent.shared)
    then raise exception 'Invalid related record'; end if;
  end if;
  if new.kind = 'tooth' and (new.details->>'tooth' is null or new.details->>'tooth' !~ '^[1-4][1-8]$') then
    raise exception 'Select a permanent tooth';
  end if;
  if new.kind = 'report' and (new.details->>'path' is null
    or new.details->>'path' !~ ('^' || new.patient_id::text || '/[0-9a-f-]{36}\.(pdf|jpg|png)$')) then
    raise exception 'Invalid medical file path';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.guard_clinic_record() from public, anon, authenticated;
create trigger clinic_record_guard before insert or update on public.clinic_records
for each row execute function public.guard_clinic_record();
create trigger clinic_record_audit after insert or update on public.clinic_records
for each row execute function public.audit_clinic_change();

-- Changing the authorized account revokes all previous releases.
create function public.reset_clinic_record_sharing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is distinct from old.account_id then
    update public.clinic_records set shared = false where patient_id = new.id and shared;
  end if;
  return null;
end;
$$;
revoke all on function public.reset_clinic_record_sharing() from public, anon, authenticated;
create trigger clinic_patient_access after update on public.clinic_patients
for each row execute function public.reset_clinic_record_sharing();

create function public.read_clinic_records(p_patient uuid, p_offset integer default 0)
returns setof public.clinic_records language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_clinic_admin() and not exists (
    select 1 from public.clinic_patients p where p.id = p_patient and p.account_id = auth.uid()
  ) then raise exception 'Patient record unavailable'; end if;
  insert into public.clinic_audit(actor_id,action,entity,record_id)
    values (auth.uid(),'read','clinic_records',p_patient::text);
  return query select r.* from public.clinic_records r
    join public.clinic_patients p on p.id = r.patient_id
    where r.patient_id = p_patient and (public.is_clinic_admin() or
      (p.account_id = auth.uid() and r.finalized and r.shared and (r.kind <> 'amendment' or
        exists (select 1 from public.clinic_records original where original.id = r.parent_id and original.shared))))
    order by r.event_date desc,r.created_at desc,r.id limit 50 offset greatest(p_offset,0);
end;
$$;
revoke all on function public.read_clinic_records(uuid,integer) from public, anon, authenticated;
grant execute on function public.read_clinic_records(uuid,integer) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('clinic-reports','clinic-reports',false,10485760,array['application/pdf','image/jpeg','image/png']);

create function public.can_read_clinic_report(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_clinic_admin() or exists (
    select 1 from public.clinic_records r join public.clinic_patients p on p.id = r.patient_id
    where r.kind = 'report' and r.shared and r.finalized and r.details->>'path' = p_path and p.account_id = auth.uid()
  );
$$;
revoke all on function public.can_read_clinic_report(text) from public, anon, authenticated;
grant execute on function public.can_read_clinic_report(text) to authenticated;
create policy clinic_report_read on storage.objects for select to authenticated
  using (bucket_id = 'clinic-reports' and public.can_read_clinic_report(name));
create policy clinic_report_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'clinic-reports' and (select public.is_clinic_admin()) and
    name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png)$' and
    exists (select 1 from public.clinic_patients p where p.id::text = split_part(name,'/',1)));

create function public.can_cleanup_clinic_report(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_clinic_admin() and not exists (
    select 1 from public.clinic_records r where r.kind = 'report' and r.details->>'path' = p_path
  );
$$;
revoke all on function public.can_cleanup_clinic_report(text) from public, anon, authenticated;
grant execute on function public.can_cleanup_clinic_report(text) to authenticated;
create policy clinic_report_cleanup on storage.objects for delete to authenticated
  using (bucket_id = 'clinic-reports' and public.can_cleanup_clinic_report(name));

create table public.clinic_feedback (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.clinic_appointments(id),
  rating integer not null check (rating between 1 and 5),
  comments text not null check (length(comments) <= 1500),
  created_at timestamptz not null default now()
);
alter table public.clinic_feedback enable row level security;
revoke all on public.clinic_feedback from public, anon, authenticated;
grant select, insert on public.clinic_feedback to authenticated;
create policy clinic_feedback_read on public.clinic_feedback for select to authenticated
  using ((select public.is_clinic_admin()) or exists (
    select 1 from public.clinic_appointments a where a.id = appointment_id and a.patient_id = (select auth.uid())
  ));
create policy clinic_feedback_create on public.clinic_feedback for insert to authenticated
  with check (exists (select 1 from public.clinic_appointments a where a.id = appointment_id
    and a.patient_id = (select auth.uid()) and a.visit_status = 'completed'));

alter table public.clinic_appointments alter column patient_id drop not null;
alter table public.clinic_appointments add column chart_id uuid references public.clinic_patients(id),
  add constraint clinic_appointment_person check (patient_id is not null or chart_id is not null);

create function public.book_clinic_walk_in(p_chart uuid,p_time timestamptz,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  insert into public.clinic_appointments (chart_id,starts_at,patient_name,reason,visit_status)
  select id,p_time,name,trim(p_reason),'arrived' from public.clinic_patients where id = p_chart returning id into result;
  if not found then raise exception 'Patient chart unavailable'; end if;
  return result;
end;
$$;
revoke all on function public.book_clinic_walk_in(uuid,timestamptz,text) from public, anon, authenticated;
grant execute on function public.book_clinic_walk_in(uuid,timestamptz,text) to authenticated;

-- Walk-ins have no portal recipient. Notify the doctor in the existing feed.
create or replace function public.deliver_clinic_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare event_kind text;
begin
  if tg_op = 'INSERT' then event_kind := 'booked';
  elsif new.visit_status = 'rejected' and old.visit_status <> 'rejected' then event_kind := 'rejected';
  elsif new.cancelled_at is distinct from old.cancelled_at then event_kind := 'cancelled';
  elsif new.starts_at is distinct from old.starts_at then event_kind := 'rescheduled';
  elsif new.visit_status = 'confirmed' and old.visit_status <> 'confirmed' then event_kind := 'confirmed';
  elsif new.requested_start is distinct from old.requested_start and new.requested_start is not null then event_kind := 'change requested';
  elsif old.requested_start is not null and new.requested_start is null and new.visit_status = old.visit_status
    then event_kind := 'change declined';
  else return new;
  end if;
  insert into public.clinic_notices (recipient_id, appointment_id, for_doctor, kind, starts_at)
  select recipient, new.id, recipient is distinct from new.patient_id, event_kind,
    case when event_kind = 'change requested' then new.requested_start else new.starts_at end
  from (select new.patient_id as recipient union select user_id from public.clinic_admins) recipients
  where recipient is not null;
  return new;
end;
$$;

create function public.read_clinic_tooth_history(p_patient uuid,p_tooth integer)
returns setof public.clinic_records language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  insert into public.clinic_audit(actor_id,action,entity,record_id)
    values (auth.uid(),'read','clinic_tooth_history',p_patient::text);
  return query select r.* from public.clinic_records r where r.patient_id = p_patient
    and r.kind = 'tooth' and r.details->>'tooth' = p_tooth::text
    order by r.event_date desc,r.created_at desc,r.id;
end;
$$;
revoke all on function public.read_clinic_tooth_history(uuid,integer) from public,anon,authenticated;
grant execute on function public.read_clinic_tooth_history(uuid,integer) to authenticated;
commit;

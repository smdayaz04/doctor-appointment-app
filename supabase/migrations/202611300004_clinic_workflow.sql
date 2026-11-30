begin;

create table public.clinic_notices (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  appointment_id uuid not null references public.clinic_appointments(id) on delete cascade,
  for_doctor boolean not null,
  kind text not null check (kind in ('booked', 'rescheduled', 'cancelled')),
  starts_at timestamptz not null,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index clinic_notices_recipient on public.clinic_notices (recipient_id, created_at desc);
alter table public.clinic_notices enable row level security;
revoke all on public.clinic_notices from anon, authenticated;
grant select on public.clinic_notices to authenticated;
grant update (seen_at) on public.clinic_notices to authenticated;
create policy clinic_notices_read on public.clinic_notices for select to authenticated
  using (recipient_id = (select auth.uid()) and (not for_doctor or (select public.is_clinic_admin())));
create policy clinic_notices_seen on public.clinic_notices for update to authenticated
  using (recipient_id = (select auth.uid()) and (not for_doctor or (select public.is_clinic_admin())))
  with check (recipient_id = (select auth.uid()) and (not for_doctor or (select public.is_clinic_admin())));

create function public.deliver_clinic_notices() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  event_kind text;
begin
  if tg_op = 'INSERT' then
    event_kind := 'booked';
  elsif new.cancelled_at is distinct from old.cancelled_at then
    event_kind := 'cancelled';
  elsif new.starts_at is distinct from old.starts_at then
    event_kind := 'rescheduled';
  else
    return new;
  end if;
  insert into public.clinic_notices (recipient_id, appointment_id, for_doctor, kind, starts_at)
  select recipient, new.id, recipient <> new.patient_id, event_kind, new.starts_at
  from (
    select new.patient_id as recipient
    union
    select user_id from public.clinic_admins
  ) recipients;
  return new;
end;
$$;
revoke all on function public.deliver_clinic_notices() from public, anon, authenticated;
create trigger clinic_appointment_notices after insert or update on public.clinic_appointments
for each row execute function public.deliver_clinic_notices();

create function public.clinic_patient_directory()
returns table(patient_id uuid, patient_name text, email text, visit_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  return query
    select a.patient_id, a.patient_name, u.email::text, a.visits
    from (
      select distinct on (b.patient_id) b.patient_id, b.patient_name,
        count(*) over (partition by b.patient_id) as visits
      from public.clinic_appointments b
      order by b.patient_id, b.created_at desc, b.id
    ) a
    join auth.users u on u.id = a.patient_id
    order by lower(a.patient_name), a.patient_id;
end;
$$;

create function public.book_for_clinic_patient(
  p_email text, p_starts_at timestamptz, p_patient_name text, p_reason text
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  patient uuid;
  appointment uuid;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  select id into patient from auth.users
  where lower(email) = lower(trim(p_email)) and email_confirmed_at is not null;
  if patient is null then raise exception 'Ask the patient to sign in once with this email before booking.'; end if;
  if nullif(trim(p_patient_name), '') is null or nullif(trim(p_reason), '') is null then
    raise exception 'Enter the patient name and reason for visit.';
  end if;
  if not exists (
    select 1 from public.clinic_slots((p_starts_at at time zone 'Asia/Kolkata')::date) s
    where s.starts_at = p_starts_at
  ) then raise exception 'That time is unavailable. Choose another slot.'; end if;
  insert into public.clinic_appointments (patient_id, patient_name, reason, starts_at)
  values (patient, trim(p_patient_name), trim(p_reason), p_starts_at)
  returning id into appointment;
  return appointment;
exception when unique_violation then
  raise exception 'That time was just booked. Choose another slot.';
end;
$$;

revoke all on function public.clinic_patient_directory(), public.book_for_clinic_patient(text,timestamptz,text,text)
  from public, anon, authenticated;
grant execute on function public.clinic_patient_directory(), public.book_for_clinic_patient(text,timestamptz,text,text)
  to authenticated;

commit;

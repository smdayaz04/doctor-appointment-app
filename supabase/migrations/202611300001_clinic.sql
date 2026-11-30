begin;

create table public.clinic_status (
  id boolean primary key default true check (id),
  available boolean,
  updated_at timestamptz
);
insert into public.clinic_status (id) values (true);

create table public.clinic_admins (user_id uuid primary key references auth.users(id) on delete cascade);
create table public.clinic_appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  patient_name text not null check (length(trim(patient_name)) between 1 and 100),
  reason text not null check (length(trim(reason)) between 1 and 300),
  starts_at timestamptz not null,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index clinic_one_booking_per_slot on public.clinic_appointments (starts_at)
  where cancelled_at is null;

alter table public.clinic_status enable row level security;
alter table public.clinic_admins enable row level security;
alter table public.clinic_appointments enable row level security;
revoke all on public.clinic_status, public.clinic_admins, public.clinic_appointments from anon, authenticated;
grant select on public.clinic_status to anon, authenticated;
grant select on public.clinic_appointments to authenticated;
create policy clinic_status_read on public.clinic_status for select using (true);

create function public.is_clinic_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.clinic_admins where user_id = auth.uid());
$$;
create policy clinic_appointments_read on public.clinic_appointments for select to authenticated
  using (patient_id = (select auth.uid()) or (select public.is_clinic_admin()));

create function public.set_clinic_availability(p_available boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  if p_available is null then raise exception 'Select an availability status'; end if;
  update public.clinic_status set available = p_available, updated_at = now() where id;
end;
$$;

-- All slot times are defined in Hyderabad local time.
create function public.clinic_slots(p_day date) returns table(starts_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select slot.at from generate_series(
    (p_day + time '16:30') at time zone 'Asia/Kolkata',
    (p_day + time '21:00') at time zone 'Asia/Kolkata',
    interval '30 minutes'
  ) as slot(at)
  where p_day between (now() at time zone 'Asia/Kolkata')::date
    and (now() at time zone 'Asia/Kolkata')::date + 30
    and extract(isodow from p_day) between 1 and 6
    and slot.at > now()
    and not exists (
      select 1 from public.clinic_appointments a
      where a.starts_at = slot.at and a.cancelled_at is null
    )
  order by slot.at;
$$;

create function public.save_clinic_appointment(
  p_starts_at timestamptz, p_appointment_id uuid default null,
  p_patient_name text default null, p_reason text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to book an appointment'; end if;
  if not exists (
    select 1 from public.clinic_slots((p_starts_at at time zone 'Asia/Kolkata')::date) s
    where s.starts_at = p_starts_at
  ) then raise exception 'That time is unavailable. Choose another slot.'; end if;
  if p_appointment_id is null then
    if nullif(trim(p_patient_name), '') is null or nullif(trim(p_reason), '') is null then
      raise exception 'Enter the patient name and reason for visit';
    end if;
    insert into public.clinic_appointments (patient_id, patient_name, reason, starts_at)
    values (auth.uid(), trim(p_patient_name), trim(p_reason), p_starts_at) returning id into v_id;
  else
    update public.clinic_appointments set starts_at = p_starts_at
    where id = p_appointment_id and patient_id = auth.uid() and cancelled_at is null and starts_at > now()
    returning id into v_id;
    if not found then raise exception 'This appointment can no longer be rescheduled'; end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'That time was just booked. Choose another slot.';
end;
$$;

create function public.cancel_clinic_appointment(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.clinic_appointments set cancelled_at = now()
  where id = p_id and patient_id = auth.uid() and cancelled_at is null and starts_at > now();
  if not found then raise exception 'This appointment can no longer be cancelled'; end if;
end;
$$;

revoke all on function public.is_clinic_admin(), public.set_clinic_availability(boolean),
  public.clinic_slots(date), public.save_clinic_appointment(timestamptz, uuid, text, text),
  public.cancel_clinic_appointment(uuid) from public, anon, authenticated;
grant execute on function public.clinic_slots(date) to anon, authenticated;
grant execute on function public.is_clinic_admin(), public.set_clinic_availability(boolean),
  public.save_clinic_appointment(timestamptz, uuid, text, text),
  public.cancel_clinic_appointment(uuid) to authenticated;

commit;

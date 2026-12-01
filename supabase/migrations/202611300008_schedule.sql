begin;

create table public.clinic_hours (
  weekday integer primary key check (weekday between 1 and 7),
  opens time not null,
  closes time not null,
  duration integer not null check (duration in (15,30,45,60)),
  break_start time,
  break_end time,
  check (opens < closes),
  check ((break_start is null and break_end is null) or
    (break_start is not null and break_end is not null and opens <= break_start
      and break_start < break_end and break_end <= closes))
);
insert into public.clinic_hours
select day, time '16:30', time '21:30', 30, null, null from generate_series(1,6) day;

create table public.clinic_closures (
  day date primary key,
  reason text not null check (length(trim(reason)) between 1 and 200)
);
alter table public.clinic_hours enable row level security;
alter table public.clinic_closures enable row level security;
revoke all on public.clinic_hours, public.clinic_closures from anon, authenticated;
grant select on public.clinic_hours to authenticated;
grant all on public.clinic_closures to service_role;
grant insert, update, delete on public.clinic_hours, public.clinic_closures to authenticated;
grant select on public.clinic_closures to authenticated;
create policy clinic_hours_read on public.clinic_hours for select to authenticated using (true);
create policy clinic_hours_manage on public.clinic_hours for all to authenticated
  using ((select public.is_clinic_admin())) with check ((select public.is_clinic_admin()));
create policy clinic_closures_manage on public.clinic_closures for all to authenticated
  using ((select public.is_clinic_admin())) with check ((select public.is_clinic_admin()));

alter table public.clinic_appointments
  add column duration integer not null default 30 check (duration in (15,30,45,60)),
  add column ends_at timestamptz,
  add column visit_status text not null default 'confirmed'
    check (visit_status in ('pending','confirmed','arrived','waiting','in consultation','completed','no-show','rejected','cancelled')),
  add column requested_start timestamptz;
update public.clinic_appointments set ends_at = starts_at + interval '30 minutes',
  visit_status = case when cancelled_at is null then 'confirmed' else 'cancelled' end;
alter table public.clinic_appointments alter column ends_at set not null;
alter table public.clinic_appointments add constraint clinic_no_overlapping_visits
  exclude using gist (tstzrange(starts_at, ends_at, '[)') with &&) where (cancelled_at is null);
create index clinic_appointment_patient_dates on public.clinic_appointments (patient_id, starts_at desc);

create function public.lock_clinic_hours() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(16324, 1);
  return null;
end;
$$;
revoke all on function public.lock_clinic_hours() from public, anon, authenticated;
create trigger clinic_hours_write before insert or update or delete on public.clinic_hours
  for each statement execute function public.lock_clinic_hours();
create trigger clinic_closures_write before insert or update or delete on public.clinic_closures
  for each statement execute function public.lock_clinic_hours();

create or replace function public.clinic_slots(p_day date) returns table(starts_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.slot
  from public.clinic_hours h
  cross join lateral generate_series(
    (p_day + h.opens) at time zone 'Asia/Kolkata',
    ((p_day + h.closes) at time zone 'Asia/Kolkata') - make_interval(mins => h.duration),
    make_interval(mins => h.duration)
  ) s(slot)
  where h.weekday = extract(isodow from p_day)
    and p_day between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date + 30
    and s.slot > now()
    and (h.break_start is null or
      s.slot >= ((p_day + h.break_end) at time zone 'Asia/Kolkata') or
      s.slot + make_interval(mins => h.duration) <= ((p_day + h.break_start) at time zone 'Asia/Kolkata'))
    and not exists (select 1 from public.clinic_closures c where c.day = p_day)
    and not exists (select 1 from public.clinic_appointments a where a.cancelled_at is null and
      tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(s.slot, s.slot + make_interval(mins => h.duration), '[)'))
  order by s.slot;
$$;

create function public.set_clinic_appointment_period() returns trigger
language plpgsql security definer set search_path = '' as $$
declare local_day date;
begin
  if tg_op = 'INSERT' or new.starts_at is distinct from old.starts_at then
    perform pg_catalog.pg_advisory_xact_lock(16324, 1);
    local_day := (new.starts_at at time zone 'Asia/Kolkata')::date;
    if not exists (select 1 from public.clinic_slots(local_day) s where s.starts_at = new.starts_at) then
      raise exception 'That time is unavailable. Choose another slot.';
    end if;
    select duration into strict new.duration from public.clinic_hours where weekday = extract(isodow from local_day);
    new.ends_at := new.starts_at + make_interval(mins => new.duration);
  end if;
  if tg_op = 'INSERT' and not public.is_clinic_admin() then new.visit_status := 'pending'; end if;
  if new.cancelled_at is not null then
    new.requested_start := null;
    if new.visit_status <> 'rejected' then new.visit_status := 'cancelled'; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.set_clinic_appointment_period() from public, anon, authenticated;
create trigger clinic_appointment_period before insert or update on public.clinic_appointments
  for each row execute function public.set_clinic_appointment_period();

create or replace function public.save_clinic_appointment(
  p_starts_at timestamptz, p_appointment_id uuid default null,
  p_patient_name text default null, p_reason text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to book an appointment'; end if;
  if p_appointment_id is null then
    insert into public.clinic_appointments (patient_id, patient_name, reason, starts_at)
    values (auth.uid(), trim(p_patient_name), trim(p_reason), p_starts_at) returning id into result;
  else
    if not exists (select 1 from public.clinic_slots((p_starts_at at time zone 'Asia/Kolkata')::date)
      where starts_at = p_starts_at) then raise exception 'That time is unavailable. Choose another slot.'; end if;
    update public.clinic_appointments set requested_start = p_starts_at
    where id = p_appointment_id and patient_id = auth.uid() and visit_status in ('pending','confirmed')
      and starts_at > now() returning id into result;
    if not found then raise exception 'This appointment can no longer be rescheduled'; end if;
  end if;
  return result;
exception when unique_violation or exclusion_violation then
  raise exception 'That time was just booked. Choose another slot.';
end;
$$;

create or replace function public.cancel_clinic_appointment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.clinic_appointments set cancelled_at = now()
  where id = p_id and patient_id = auth.uid() and visit_status in ('pending','confirmed') and starts_at > now();
  if not found then raise exception 'This appointment can no longer be cancelled'; end if;
end;
$$;

create function public.manage_clinic_visit(p_id uuid, p_action text, p_start timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare visit public.clinic_appointments;
begin
  if not public.is_clinic_admin() then raise exception 'Doctor access required'; end if;
  select * into strict visit from public.clinic_appointments where id = p_id for update;
  if p_action in ('approve change', 'decline change', 'move') then
    if visit.visit_status not in ('pending','confirmed') then raise exception 'This visit cannot be moved'; end if;
    if p_action <> 'move' and visit.requested_start is null then raise exception 'No pending time change'; end if;
    update public.clinic_appointments set
      starts_at = case p_action when 'approve change' then visit.requested_start when 'move' then p_start else starts_at end,
      requested_start = null
    where id = p_id;
  elsif
    (visit.visit_status = 'pending' and p_action in ('confirmed','rejected','cancelled','no-show'))
    or (visit.visit_status = 'confirmed' and p_action in ('arrived','cancelled','no-show'))
    or (visit.visit_status = 'arrived' and p_action in ('waiting','in consultation','cancelled'))
    or (visit.visit_status = 'waiting' and p_action in ('in consultation','cancelled'))
    or (visit.visit_status = 'in consultation' and p_action = 'completed')
  then
    update public.clinic_appointments set visit_status = p_action,
      requested_start = case when p_action = 'confirmed' then requested_start else null end,
      cancelled_at = case when p_action in ('cancelled','rejected') then now() else cancelled_at end
    where id = p_id;
  else raise exception 'Invalid appointment status change';
  end if;
exception when unique_violation or exclusion_violation then
  raise exception 'That time was just booked. Choose another slot.';
end;
$$;
revoke all on function public.manage_clinic_visit(uuid,text,timestamptz) from public, anon, authenticated;
grant execute on function public.manage_clinic_visit(uuid,text,timestamptz) to authenticated;

alter table public.clinic_notices drop constraint clinic_notices_kind_check;
alter table public.clinic_notices add constraint clinic_notices_kind_check
  check (kind in ('booked','rescheduled','cancelled','reminder','confirmed','rejected','change requested','change declined'));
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
  select recipient, new.id, recipient <> new.patient_id, event_kind,
    case when event_kind = 'change requested' then new.requested_start else new.starts_at end
  from (select new.patient_id as recipient union select user_id from public.clinic_admins) recipients
  where recipient is not null;
  return new;
end;
$$;

create or replace function public.enqueue_clinic_push_notice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind not in ('booked','rescheduled','cancelled','reminder') then return new; end if;
  insert into public.clinic_push_jobs(device_id,user_id,appointment_id,starts_at,for_doctor,kind,expires_at)
  select d.id,d.user_id,new.appointment_id,new.starts_at,new.for_doctor,new.kind,
    case when new.kind='reminder' then new.starts_at else now()+interval '2 hours' end
  from public.clinic_push_devices d where d.user_id=new.recipient_id;
  return new;
end;
$$;
create or replace function public.generate_clinic_reminders() returns void
language sql security definer set search_path = '' as $$
  insert into public.clinic_notices (recipient_id,appointment_id,for_doctor,kind,starts_at)
  select a.patient_id,a.id,false,'reminder',a.starts_at from public.clinic_appointments a
  where a.visit_status = 'confirmed' and a.patient_id is not null and a.starts_at > now()+interval '45 minutes'
    and a.starts_at <= now()+interval '1 hour'
  on conflict (appointment_id,starts_at) where kind='reminder' do nothing;
$$;

commit;
